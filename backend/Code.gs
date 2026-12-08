/**
 * Tracker spese - backend Apps Script
 * Versione 1.3 (schema_version 1)
 *
 * Tutte le chiamate arrivano in POST con Content-Type text/plain
 * (evita il preflight CORS, che Apps Script non gestisce).
 * Corpo: JSON {token, action, ...}
 *
 * Azioni:
 *   ping                          -> {ok, versione}
 *   bootstrap                     -> {ok, conti, categorie, movimenti, config, operazioni}
 *   add     {movimento}           -> {ok, movimento}
 *   update  {movimento}           -> {ok, movimento}    (movimento.id obbligatorio)
 *   delete  {id}                  -> {ok, id}
 *   op_set  {op}                  -> {ok, op}           (1.1: spunta dell'agenda, inserisce o aggiorna per id)
 *   op_del  {id}                  -> {ok, id}           (1.1: toglie la spunta)
 *   cat_add {riga}                -> {ok, categorie}    (1.2: nuova categoria o sottocategoria)
 *   cat_update {da, a}            -> {ok, categorie, movimenti_aggiornati}
 *                                    (1.2: rinomina o cambia natura/consumo; rinominare aggiorna anche i movimenti)
 *   cat_del {da, sposta?}         -> {ok, categorie, movimenti_aggiornati}
 *                                    (1.2: elimina; se ci sono movimenti serve sposta = {categoria, sottocategoria})
 *   In da, sottocategoria null = tutta la categoria (tutte le sue sottocategorie).
 *   des_set {des}                 -> {ok, des}          (1.3: desiderio, inserisce o aggiorna per id)
 *   des_del {id}                  -> {ok, id}           (1.3: elimina un desiderio)
 *
 * I fogli "Operazioni" (registro delle operazioni del mese) e "Desideri" (1.3, lista dei desideri
 * con la regola dei 7 giorni) si creano da soli al primo bootstrap.
 */

const VERSIONE = '1.3';
const SHEET_MOV = 'Movimenti';
const SHEET_CONTI = 'Conti';
const SHEET_CAT = 'Categorie';
const SHEET_CFG = 'Config';
const COLONNE = ['id', 'data', 'tipo', 'importo', 'conto', 'conto_dest',
                 'categoria', 'sottocategoria', 'nota', 'tag', 'origine'];
const SHEET_OPS = 'Operazioni';
const COLONNE_OPS = ['id', 'mese', 'titolo', 'stato', 'data', 'origine', 'nota'];
const STATI_OPS = ['fatto', 'saltato'];
const SHEET_DES = 'Desideri';
const COLONNE_DES = ['id', 'nome', 'prezzo', 'conto', 'data', 'stato', 'data_stato', 'nota'];
const STATI_DES = ['attesa', 'approvato', 'scartato', 'comprato'];
const TIPI = ['spesa', 'entrata', 'trasferimento', 'rettifica'];
const TZ = 'Europe/Rome';

/* ---------- Setup: eseguire UNA volta a mano dall'editor ---------- */

function setupToken() {
  const bytes = Utilities.getUuid() + Utilities.getUuid();
  const token = Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes)
  ).replace(/=+$/, '');
  PropertiesService.getScriptProperties().setProperty('TOKEN', token);
  Logger.log('TOKEN (copialo e conservalo): ' + token);
}

/* ---------- Entry point ---------- */

function doPost(e) {
  let req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return risposta({ ok: false, errore: 'JSON non valido' });
  }
  const tokenAtteso = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!tokenAtteso || req.token !== tokenAtteso) {
    return risposta({ ok: false, errore: 'Non autorizzato' });
  }
  try {
    switch (req.action) {
      case 'ping':      return risposta({ ok: true, versione: VERSIONE });
      case 'bootstrap': return risposta(bootstrap());
      case 'add':       return conLock(() => aggiungi(req.movimento));
      case 'update':    return conLock(() => aggiorna(req.movimento));
      case 'delete':    return conLock(() => elimina(req.id));
      case 'op_set':    return conLock(() => opSalva(req.op));
      case 'op_del':    return conLock(() => opElimina(req.id));
      case 'cat_add':    return conLock(() => catAggiungi(req.riga));
      case 'cat_update': return conLock(() => catAggiorna(req.da, req.a));
      case 'cat_del':    return conLock(() => catElimina(req.da, req.sposta));
      case 'des_set':    return conLock(() => desSalva(req.des));
      case 'des_del':    return conLock(() => desElimina(req.id));
      default:          return risposta({ ok: false, errore: 'Azione sconosciuta: ' + req.action });
    }
  } catch (err) {
    return risposta({ ok: false, errore: String(err && err.message || err) });
  }
}

function doGet() {
  // Nessun dato esposto in GET: serve solo a verificare che il deploy risponda.
  return risposta({ ok: true, servizio: 'Tracker spese', versione: VERSIONE });
}

/* ---------- Azioni ---------- */

function bootstrap() {
  return {
    ok: true,
    versione: VERSIONE,
    conti: leggiTabella(SHEET_CONTI),
    categorie: leggiTabella(SHEET_CAT),
    config: leggiTabella(SHEET_CFG),
    movimenti: leggiTabella(SHEET_MOV).map(normalizzaLetto),
    operazioni: leggiTabellaSh(foglioOps()).map(normalizzaOp),
    desideri: leggiTabellaSh(foglioDes()).map(normalizzaDes)
  };
}

/* ---------- Registro delle operazioni (1.1) ---------- */

function foglioOps() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_OPS);
  if (!sh) {
    sh = ss.insertSheet(SHEET_OPS);
    sh.getRange(1, 1, 1, COLONNE_OPS.length).setValues([COLONNE_OPS]).setFontWeight('bold');
    sh.getRange('A:G').setNumberFormat('@');   // tutto testo: id, mese e data non vanno convertiti
    sh.setFrozenRows(1);
  }
  return sh;
}

function opSalva(o) {
  if (!o || !/^\d{4}-\d{2}:[a-z0-9-]+$/.test(String(o.id || ''))) throw new Error('id operazione non valido');
  const stato = String(o.stato || 'fatto');
  if (STATI_OPS.indexOf(stato) < 0) throw new Error('stato non valido: ' + stato);
  const op = {
    id: String(o.id),
    mese: String(o.id).slice(0, 7),
    titolo: String(o.titolo || '').slice(0, 200),
    stato: stato,
    data: /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(o.data || '')) ? String(o.data) : Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'),
    origine: o.origine === 'auto' ? 'auto' : 'manuale',
    nota: String(o.nota || '').slice(0, 300)
  };
  const sh = foglioOps();
  const riga = COLONNE_OPS.map(c => op[c]);
  const r = trovaRiga(sh, op.id);
  if (r > 0) sh.getRange(r, 1, 1, COLONNE_OPS.length).setNumberFormat('@').setValues([riga]);
  else { sh.appendRow(riga); sh.getRange(sh.getLastRow(), 1, 1, COLONNE_OPS.length).setNumberFormat('@').setValues([riga]); }
  return { ok: true, op: op };
}

function opElimina(id) {
  if (!id) throw new Error('id mancante');
  const sh = foglioOps();
  const r = trovaRiga(sh, id);
  if (r > 0) sh.deleteRow(r);   // già assente: va bene lo stesso
  return { ok: true, id: id };
}

function normalizzaOp(o) {
  if (o.data instanceof Date) o.data = Utilities.formatDate(o.data, TZ, 'yyyy-MM-dd HH:mm:ss');
  o.id = String(o.id); o.mese = String(o.id).slice(0, 7);
  return o;
}

function aggiungi(m) {
  const mov = valida(m);
  mov.id = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  mov.origine = 'app';
  const sh = foglio(SHEET_MOV);
  const riga = COLONNE.map(c => mov[c] === undefined ? '' : mov[c]);
  sh.appendRow(riga);
  // la data resta testo ISO, non convertita dal locale
  sh.getRange(sh.getLastRow(), 2).setNumberFormat('@').setValue(mov.data);
  return { ok: true, movimento: mov };
}

function aggiorna(m) {
  if (!m || !m.id) throw new Error('id mancante');
  const sh = foglio(SHEET_MOV);
  const r = trovaRiga(sh, m.id);
  if (r < 0) throw new Error('Movimento non trovato: ' + m.id);
  const esistente = sh.getRange(r, 1, 1, COLONNE.length).getValues()[0];
  const mov = valida(m);
  mov.id = m.id;
  mov.origine = esistente[COLONNE.indexOf('origine')] || 'app';
  sh.getRange(r, 1, 1, COLONNE.length).setValues([COLONNE.map(c => mov[c] === undefined ? '' : mov[c])]);
  sh.getRange(r, 2).setNumberFormat('@').setValue(mov.data);
  return { ok: true, movimento: mov };
}

function elimina(id) {
  if (!id) throw new Error('id mancante');
  const sh = foglio(SHEET_MOV);
  const r = trovaRiga(sh, id);
  if (r < 0) throw new Error('Movimento non trovato: ' + id);
  sh.deleteRow(r);
  return { ok: true, id: id };
}

/* ---------- Categorie (1.2) ---------- */

const COLONNE_CAT = ['categoria', 'sottocategoria', 'tipo', 'consumo', 'natura'];

function catRighe() {
  const sh = foglio(SHEET_CAT);
  const v = sh.getDataRange().getValues();
  const head = v[0];
  const idx = {}; COLONNE_CAT.forEach(c => { idx[c] = head.indexOf(c); if (idx[c] < 0) throw new Error('Colonna mancante in Categorie: ' + c); });
  return { sh: sh, head: head, idx: idx, righe: v.slice(1).map((r, i) => ({ n: i + 2, r: r })) };
}
const testo = x => String(x === undefined || x === null ? '' : x).trim();
function corrisponde(r, idx, da) {
  return testo(r[idx.tipo]) === testo(da.tipo) && testo(r[idx.categoria]) === testo(da.categoria) &&
         (da.sottocategoria === null || da.sottocategoria === undefined || testo(r[idx.sottocategoria]) === testo(da.sottocategoria));
}
function validaNome(n, campo) {
  n = testo(n);
  if (campo === 'categoria' && !n) throw new Error('Il nome della categoria è vuoto');
  if (n.length > 60) throw new Error('Nome troppo lungo');
  return n;
}
function catAggiungi(x) {
  if (!x) throw new Error('riga mancante');
  const tipo = testo(x.tipo); if (tipo !== 'spesa' && tipo !== 'entrata') throw new Error('tipo non valido: ' + tipo);
  const cat = validaNome(x.categoria, 'categoria'), sub = validaNome(x.sottocategoria, 'sottocategoria');
  const C = catRighe();
  if (C.righe.some(o => corrisponde(o.r, C.idx, { tipo: tipo, categoria: cat, sottocategoria: sub }))) throw new Error('Esiste già: ' + cat + (sub ? ' / ' + sub : ''));
  const riga = C.head.map(h => h === 'categoria' ? cat : h === 'sottocategoria' ? sub : h === 'tipo' ? tipo
    : h === 'consumo' ? (x.consumo === false || x.consumo === 'FALSE' ? false : tipo === 'spesa')
    : h === 'natura' ? (tipo === 'spesa' ? (x.natura === 'fissa' ? 'fissa' : 'variabile') : '') : '');
  C.sh.appendRow(riga);
  return { ok: true, categorie: leggiTabella(SHEET_CAT) };
}
// rinomina nei movimenti: categoria (e sottocategoria, se indicata) del tipo dato
function rinominaMovimenti(da, nuovaCat, nuovaSub) {
  const sh = foglio(SHEET_MOV), v = sh.getDataRange().getValues(), head = v[0];
  const iT = head.indexOf('tipo'), iC = head.indexOf('categoria'), iS = head.indexOf('sottocategoria');
  let n = 0;
  for (let i = 1; i < v.length; i++) {
    if (testo(v[i][iT]) !== testo(da.tipo) || testo(v[i][iC]) !== testo(da.categoria)) continue;
    if (da.sottocategoria !== null && da.sottocategoria !== undefined && testo(v[i][iS]) !== testo(da.sottocategoria)) continue;
    if (nuovaCat !== null) sh.getRange(i + 1, iC + 1).setValue(nuovaCat);
    if (nuovaSub !== null) sh.getRange(i + 1, iS + 1).setValue(nuovaSub);
    n++;
  }
  return n;
}
function catAggiorna(da, a) {
  if (!da || !a) throw new Error('dati mancanti');
  const C = catRighe(), colpite = C.righe.filter(o => corrisponde(o.r, C.idx, da));
  if (!colpite.length) throw new Error('Categoria non trovata: ' + da.categoria);
  const tutta = da.sottocategoria === null || da.sottocategoria === undefined;
  const nuovaCat = a.categoria !== undefined ? validaNome(a.categoria, 'categoria') : testo(da.categoria);
  const nuovaSub = !tutta && a.sottocategoria !== undefined ? validaNome(a.sottocategoria, 'sottocategoria') : null;
  // niente doppioni dopo la rinomina
  colpite.forEach(o => {
    const sub = nuovaSub !== null ? nuovaSub : testo(o.r[C.idx.sottocategoria]);
    const doppia = C.righe.some(x => colpite.indexOf(x) < 0 && corrisponde(x.r, C.idx, { tipo: da.tipo, categoria: nuovaCat, sottocategoria: sub }));
    if (doppia) throw new Error('Esiste già: ' + nuovaCat + (sub ? ' / ' + sub : ''));
  });
  colpite.forEach(o => {
    C.sh.getRange(o.n, C.idx.categoria + 1).setValue(nuovaCat);
    if (nuovaSub !== null) C.sh.getRange(o.n, C.idx.sottocategoria + 1).setValue(nuovaSub);
    if (!tutta && a.consumo !== undefined) C.sh.getRange(o.n, C.idx.consumo + 1).setValue(a.consumo === true || a.consumo === 'TRUE');
    if (!tutta && a.natura !== undefined && testo(da.tipo) === 'spesa') C.sh.getRange(o.n, C.idx.natura + 1).setValue(a.natura === 'fissa' ? 'fissa' : 'variabile');
  });
  const cambiaCat = nuovaCat !== testo(da.categoria), cambiaSub = nuovaSub !== null && nuovaSub !== testo(da.sottocategoria);
  const n = cambiaCat || cambiaSub ? rinominaMovimenti(da, cambiaCat ? nuovaCat : null, cambiaSub ? nuovaSub : null) : 0;
  return { ok: true, categorie: leggiTabella(SHEET_CAT), movimenti_aggiornati: n };
}
function catElimina(da, sposta) {
  if (!da) throw new Error('dati mancanti');
  const C = catRighe(), colpite = C.righe.filter(o => corrisponde(o.r, C.idx, da));
  if (!colpite.length) throw new Error('Categoria non trovata: ' + da.categoria);
  const usati = leggiTabella(SHEET_MOV).filter(m => testo(m.tipo) === testo(da.tipo) && testo(m.categoria) === testo(da.categoria) &&
    (da.sottocategoria === null || da.sottocategoria === undefined || testo(m.sottocategoria) === testo(da.sottocategoria))).length;
  let n = 0;
  if (usati) {
    if (!sposta) throw new Error('In uso da ' + usati + ' movimenti: scegli dove spostarli');
    const dest = { tipo: da.tipo, categoria: testo(sposta.categoria), sottocategoria: testo(sposta.sottocategoria) };
    if (!C.righe.some(o => colpite.indexOf(o) < 0 && corrisponde(o.r, C.idx, dest))) throw new Error('Categoria di destinazione non valida');
    n = rinominaMovimenti(da, dest.categoria, dest.sottocategoria);
  }
  colpite.map(o => o.n).sort((x, y) => y - x).forEach(r => C.sh.deleteRow(r));
  return { ok: true, categorie: leggiTabella(SHEET_CAT), movimenti_aggiornati: n };
}

/* ---------- Validazione ---------- */

function valida(m) {
  if (!m) throw new Error('movimento mancante');
  const tipo = String(m.tipo || '');
  if (TIPI.indexOf(tipo) < 0) throw new Error('tipo non valido: ' + tipo);

  const importo = Math.round(Number(m.importo) * 100) / 100;
  if (!isFinite(importo) || importo === 0) throw new Error('importo non valido');
  if (tipo !== 'rettifica' && importo < 0) throw new Error('importo deve essere positivo');

  const conti = leggiTabella(SHEET_CONTI).map(c => c.nome);
  if (conti.indexOf(m.conto) < 0) throw new Error('conto sconosciuto: ' + m.conto);

  let contoDest = '';
  if (tipo === 'trasferimento') {
    if (conti.indexOf(m.conto_dest) < 0) throw new Error('conto destinazione sconosciuto: ' + m.conto_dest);
    if (m.conto_dest === m.conto) throw new Error('origine e destinazione coincidono');
    contoDest = m.conto_dest;
  }

  let categoria = '', sotto = '';
  if (tipo === 'spesa' || tipo === 'entrata') {
    categoria = String(m.categoria || '');
    sotto = String(m.sottocategoria || '');
    const ok = leggiTabella(SHEET_CAT).some(c =>
      c.categoria === categoria && String(c.sottocategoria || '') === sotto && c.tipo === tipo);
    if (!ok) throw new Error('categoria non valida per ' + tipo + ': ' + categoria + ' / ' + sotto);
  }

  const data = String(m.data || '');
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(data)) throw new Error('data non valida (atteso yyyy-MM-dd HH:mm:ss)');

  return {
    data: data,
    tipo: tipo,
    importo: importo,
    conto: m.conto,
    conto_dest: contoDest,
    categoria: categoria,
    sottocategoria: sotto,
    nota: String(m.nota || '').slice(0, 500),
    tag: String(m.tag || '').slice(0, 200)
  };
}

/* ---------- Desideri (1.3) ---------- */

function foglioDes() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_DES);
  if (!sh) {
    sh = ss.insertSheet(SHEET_DES);
    sh.getRange(1, 1, 1, COLONNE_DES.length).setValues([COLONNE_DES]).setFontWeight('bold');
    sh.getRange('A:H').setNumberFormat('@');   // tutto testo, prezzo compreso (con il punto decimale)
    sh.setFrozenRows(1);
  }
  return sh;
}

function desSalva(d) {
  if (!d || !/^des-[a-z0-9]+$/.test(String(d.id || ''))) throw new Error('id desiderio non valido');
  const nome = String(d.nome || '').trim();
  if (!nome) throw new Error('nome mancante');
  const prezzo = Number(d.prezzo);
  if (!isFinite(prezzo) || prezzo <= 0) throw new Error('prezzo non valido');
  const stato = String(d.stato || 'attesa');
  if (STATI_DES.indexOf(stato) < 0) throw new Error('stato non valido: ' + stato);
  const ora = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
  const isData = x => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(x || ''));
  const des = {
    id: String(d.id),
    nome: nome.slice(0, 120),
    prezzo: String(Math.round(prezzo * 100) / 100),
    conto: String(d.conto || '').slice(0, 60),
    data: isData(d.data) ? String(d.data) : ora,
    stato: stato,
    data_stato: isData(d.data_stato) ? String(d.data_stato) : ora,
    nota: String(d.nota || '').slice(0, 300)
  };
  const sh = foglioDes();
  const riga = COLONNE_DES.map(c => des[c]);
  const r = trovaRiga(sh, des.id);
  if (r > 0) sh.getRange(r, 1, 1, COLONNE_DES.length).setNumberFormat('@').setValues([riga]);
  else { sh.appendRow(riga); sh.getRange(sh.getLastRow(), 1, 1, COLONNE_DES.length).setNumberFormat('@').setValues([riga]); }
  return { ok: true, des: normalizzaDes(des) };
}

function desElimina(id) {
  if (!id) throw new Error('id mancante');
  const sh = foglioDes();
  const r = trovaRiga(sh, id);
  if (r > 0) sh.deleteRow(r);
  return { ok: true, id: id };
}

function normalizzaDes(d) {
  ['data', 'data_stato'].forEach(k => { if (d[k] instanceof Date) d[k] = Utilities.formatDate(d[k], TZ, 'yyyy-MM-dd HH:mm:ss'); });
  d.id = String(d.id); d.prezzo = Number(String(d.prezzo).replace(',', '.'));
  return d;
}

/* ---------- Utility ---------- */

function conLock(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return risposta({ ok: false, errore: 'Occupato, riprova' });
  try { return risposta(fn()); } finally { lock.releaseLock(); }
}

function foglio(nome) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nome);
  if (!sh) throw new Error('Foglio mancante: ' + nome);
  return sh;
}

function leggiTabella(nome) { return leggiTabellaSh(foglio(nome)); }

function leggiTabellaSh(sh) {
  const v = sh.getDataRange().getValues();
  const head = v.shift();
  return v.filter(r => r.some(x => x !== '')).map(r => {
    const o = {};
    head.forEach((h, i) => o[h] = r[i]);
    return o;
  });
}

function normalizzaLetto(m) {
  // se una data fosse stata convertita in Date dal foglio, la riporta a testo
  if (m.data instanceof Date) m.data = Utilities.formatDate(m.data, TZ, 'yyyy-MM-dd HH:mm:ss');
  m.importo = Number(m.importo);
  return m;
}

function trovaRiga(sh, id) {
  const ids = sh.getRange(2, 1, Math.max(sh.getLastRow() - 1, 1), 1).getValues();
  for (let i = 0; i < ids.length; i++) if (ids[i][0] === id) return i + 2;
  return -1;
}

function risposta(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
