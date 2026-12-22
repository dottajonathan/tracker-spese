/* Tracker spese - PWA v1.2 */
'use strict';

const APP_VERSION = '1.18.3';
const LS = { cfg: 'ts_cfg', cache: 'ts_cache', outbox: 'ts_outbox' };
const TAG_PRESET = ['straordinaria', 'da rimborsare', 'da reintegrare'];
const DEFAULT_CONTO = 'Revolut Cointestato';

// icona Material Symbols + colore per categoria (colori presi dalle categorie Cashew)
const CAT = {
  'Abitazione':['home','#00897B'],'Beneficenza':['favorite','#EF5350'],'Conto personale':['person','#AB47BC'],
  'Cura personale':['content_cut','#EC407A'],'Emilia':['child_care','#26C6DA'],'Entrate Straordinarie':['savings','#26A69A'],
  'Famiglia':['family_restroom','#5C6BC0'],'Finanziamenti / Debiti':['account_balance','#78909C'],'Fuori casa':['restaurant','#FF7043'],
  'Istruzione / Formazione':['school','#FBC02D'],'Lavoro':['work','#8D6E63'],'Milù':['pets','#A1887F'],'Polizze':['shield','#42A5F5'],
  'Prestito':['swap_horiz','#7E57C2'],'Reddito':['payments','#9575CD'],'Regali':['redeem','#F44336'],
  'Risparmio e Investimenti':['trending_up','#AB47BC'],'Salute':['medical_services','#FFA726'],'Shopping e Svago':['shopping_bag','#FF8A65'],
  'Spesa':['shopping_cart','#66BB6A'],'Trasporti':['directions_car','#F9A825'],'Utenze':['bolt','#3F51B5'],'Vacanze e uscite':['beach_access','#2196F3']
};
const TIPO_CAT = { trasferimento:['swap_horiz','#64748B'], rettifica:['tune','#64748B'] };
const CONTO_COL = ['#4F7DF3','#2BA88A','#E0A100','#E2574C','#8E6CEF','#E86AA6','#14A3C7','#64748B'];
function svgIcon(name, size=22) {
  const d = ICONS[name] || ICONS.category; if (!d) return '';
  return `<svg class="mi" width="${size}" height="${size}" viewBox="${d[0]}" aria-hidden="true">${d[1].map(p=>`<path d="${p}"/>`).join('')}</svg>`;
}
const catDef = c => CAT[c] || ['category','#90A4AE'];
function bolla(icon, color, size=40) {
  return `<span class="bolla" style="--c:${color};width:${size}px;height:${size}px">${svgIcon(icon, Math.round(size*0.55))}</span>`;
}
const contoColor = nome => { const i = contiAttivi().findIndex(c => c.nome === nome); return CONTO_COL[(i < 0 ? 7 : i) % CONTO_COL.length]; };

let S = { conti:[], categorie:[], movimenti:[], config:[] };
let tab = 'home';
let filtro = { q:'', conto:'', mese:'' };

/* ---------------- utility ---------------- */
const $ = (s, el=document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const eur = n => (n < 0 ? '−' : '') + Math.abs(n).toLocaleString('it-IT',{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:'always'}) + ' €';
const r2 = n => Math.round(n * 100) / 100;
const pad = n => String(n).padStart(2,'0');
const nowStr = (d=new Date()) => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const parseD = s => new Date(String(s).replace(' ','T'));
const meseKey = s => String(s).slice(0,7);
const meseLabel = k => { const [y,m] = k.split('-'); return new Date(+y, +m-1, 1).toLocaleDateString('it-IT',{month:'short',year:'2-digit'}); };
const parseImporto = v => { const n = Number(String(v).trim().replace(/\./g,'').replace(',','.')); return isFinite(n) ? r2(n) : NaN; };
function toast(msg, ms=2200){ const t=$('#toast'); t.textContent=msg; t.classList.remove('hidden'); clearTimeout(t._h); t._h=setTimeout(()=>t.classList.add('hidden'),ms); }
const getCfg = () => { try { return JSON.parse(localStorage.getItem(LS.cfg)) || null; } catch { return null; } };
const getOutbox = () => { try { return JSON.parse(localStorage.getItem(LS.outbox)) || []; } catch { return []; } };
const setOutbox = o => localStorage.setItem(LS.outbox, JSON.stringify(o));

/* ---------------- API ---------------- */
async function api(action, payload={}) {
  const cfg = getCfg();
  if (!cfg) throw new Error('App non configurata');
  const res = await fetch(cfg.url, {
    method:'POST', redirect:'follow',
    headers:{ 'Content-Type':'text/plain;charset=utf-8' },
    body: JSON.stringify({ token: cfg.token, action, ...payload })
  });
  const j = await res.json();
  if (!j.ok) { const e = new Error(j.errore || 'Errore server'); e.server = true; throw e; }
  return j;
}

async function caricaDati() {
  setSync('⏳ sync…');
  try {
    const j = await api('bootstrap');
    S = { conti:j.conti, categorie:j.categorie, movimenti:j.movimenti, config:j.config, operazioni: Array.isArray(j.operazioni) ? j.operazioni : undefined, desideri: Array.isArray(j.desideri) ? j.desideri : undefined, backend: String(j.versione || '1.0') };
    localStorage.setItem(LS.cache, JSON.stringify({ ...S, ts: Date.now() }));
    await svuotaOutbox();
    await svuotaOpsLocali();
    setSync('');
  } catch (e) {
    setSync(e.server ? '⚠️ ' + e.message : '📴 offline');
  }
  render();
}

async function svuotaOutbox() {
  let ob = getOutbox();
  if (!ob.length) return;
  const rest = [];
  for (const it of ob) {
    try {
      const j = await api('add', { movimento: it.movimento });
      S.movimenti = S.movimenti.filter(m => m.id !== it.tempId).concat(j.movimento);
    } catch (e) {
      if (e.server) toast('Movimento in coda scartato: ' + e.message, 4000);
      else rest.push(it);
    }
  }
  setOutbox(rest);
}

function setSync(t) {
  const n = getOutbox().length;
  $('#sync').textContent = t || (n ? `⏳ ${n} in coda` : '');
}

/* ---------------- calcoli ---------------- */
const contiAttivi = () => S.conti.filter(c => c.attivo === true || c.attivo === 'TRUE').sort((a,b)=>a.ordine-b.ordine);
const contiReali = () => contiAttivi().filter(c => c.tipo !== 'esterno');
function catInfo(cat, sub, tipo) {
  return S.categorie.find(c => c.categoria === cat && String(c.sottocategoria||'') === String(sub||'') && c.tipo === tipo);
}
const natura = m => { const c = catInfo(m.categoria, m.sottocategoria, 'spesa'); return (c && c.natura) || 'variabile'; };
const passaNatura = m => !filtro.natura || natura(m) === filtro.natura;
const isConsumo = m => { if (m.tipo !== 'spesa') return false; const c = catInfo(m.categoria, m.sottocategoria, 'spesa'); return c ? (c.consumo === true || c.consumo === 'TRUE') : true; };
function tuttiMov() {
  const pend = getOutbox().map(o => ({ ...o.movimento, id:o.tempId, _pending:true }));
  return S.movimenti.concat(pend);
}
function effetto(m, conto) {
  const i = Number(m.importo);
  if (m.tipo === 'trasferimento') return (m.conto === conto ? -i : 0) + (m.conto_dest === conto ? i : 0);
  if (m.conto !== conto) return 0;
  return m.tipo === 'spesa' ? -i : i;
}
function saldi(fino) {
  const out = {}; S.conti.forEach(c => out[c.nome] = 0);
  for (const m of tuttiMov()) {
    if (fino && m.data > fino) continue;
    if (m.tipo === 'trasferimento') { out[m.conto] = (out[m.conto]||0) - +m.importo; out[m.conto_dest] = (out[m.conto_dest]||0) + +m.importo; }
    else out[m.conto] = (out[m.conto]||0) + (m.tipo === 'spesa' ? -m.importo : +m.importo);
  }
  Object.keys(out).forEach(k => out[k] = r2(out[k]));
  return out;
}
const affidabileDa = () => (S.config.find(c => c.chiave === 'storico_affidabile_da') || {}).valore || '2026-08-01';
// Parametri del report letti dal foglio Config (chiave, valore): li aggiorna Claude nello Sheet, senza rilasciare l'app.
// Se una chiave manca o non è valida vale il valore scritto qui (v1.16).
const cfgVal = k => { const r = (S.config || []).find(c => c.chiave === k); return r && String(r.valore).trim() !== '' ? r.valore : null; };
function parNum(k, def) {
  const v = cfgVal(k); if (v === null) return def;
  const t = String(v).trim(), n = typeof v === 'number' ? v : parseFloat(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return isFinite(n) ? n : def;
}
function parJson(k, def) { const v = cfgVal(k); if (v === null) return def; try { return JSON.parse(v); } catch { return def; } }
function mesiDisponibili() {
  const set = new Set(tuttiMov().map(m => meseKey(m.data)));
  return [...set].sort().reverse();
}
function freqCategorie(tipo) {
  const lim = nowStr(new Date(Date.now() - 90*864e5));
  const f = {};
  tuttiMov().filter(m => m.tipo === tipo && m.data >= lim).forEach(m => { const k = m.categoria + '||' + (m.sottocategoria||''); f[k] = (f[k]||0) + 1; });
  return f;
}

/* ---------------- render ---------------- */
function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  const v = $('#view');
  if (!getCfg()) { v.innerHTML = vistaSetup(); bindSetup(); $('#fab').classList.add('hidden'); return; }
  $('#fab').classList.remove('hidden');
  const nuova = homeNuova();   // v1.18: Home nuova (in prova) o classica, scelta in Impostazioni
  $('#title').textContent = ({ home:'Spiccioli', movimenti:'Movimenti', grafici:'Grafici', mesi: nuova ? 'Conti' : 'Confronto mesi', desideri:'Desideri' })[tab];
  const movNuova = () => (!filtro.q && !filtro.conto && !filtro.mese && rimborsiAperti().length ? `<div style="margin:-12px 0 16px">${cardRimborsi()}</div>` : '') + vistaMovimenti();
  v.innerHTML = ({ home: nuova ? vistaHomeNuova : vistaHome, movimenti: nuova ? movNuova : vistaMovimenti, grafici:vistaGrafici, mesi: nuova ? vistaConti : vistaMesi, desideri:vistaDesideri })[tab]();
  aggiornaTabs();
  bindVista();
}

function vistaSetup() {
  return `<div class="card"><h2>Configurazione</h2>
  <p class="muted">Inserisci l'URL dell'applicazione web Apps Script (finisce con /exec) e il token generato con setupToken. Restano salvati solo su questo dispositivo.</p>
  <label>URL backend</label><input id="cfg-url" inputmode="url" autocomplete="off" placeholder="https://script.google.com/macros/s/.../exec">
  <label>Token</label><input id="cfg-token" type="password" autocomplete="off">
  <div class="btns"><button class="btn" id="cfg-save">Collega</button></div></div>`;
}
function bindSetup() {
  $('#cfg-save').onclick = async () => {
    const url = $('#cfg-url').value.trim(), token = $('#cfg-token').value.trim();
    if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(url)) return toast('URL non valido');
    if (!token) return toast('Token mancante');
    localStorage.setItem(LS.cfg, JSON.stringify({ url, token })); chiediPersistenza();
    try { await api('ping'); toast('Collegato ✓'); caricaDati(); }
    catch (e) { localStorage.removeItem(LS.cfg); toast('Errore: ' + e.message, 4000); }
  };
}

function rigaMov(m) {
  let def, t1, cls;
  if (m.tipo === 'trasferimento') { def = TIPO_CAT.trasferimento; t1 = `${m.conto} → ${m.conto_dest}`; cls = 'neutral'; }
  else if (m.tipo === 'rettifica') { def = TIPO_CAT.rettifica; t1 = 'Rettifica'; cls = m.importo < 0 ? 'neg' : 'pos'; }
  else { def = catDef(m.categoria); t1 = m.nota || m.sottocategoria || m.categoria; cls = m.tipo === 'spesa' ? 'neg' : 'pos'; }
  const sub = m.tipo === 'trasferimento' ? (m.nota || 'Trasferimento')
    : m.tipo === 'rettifica' ? [m.conto, m.nota].filter(Boolean).join(' · ')
    : [m.nota ? (m.sottocategoria || m.categoria) : (m.sottocategoria ? m.categoria : ''), m.conto].filter(Boolean).join(' · ');
  const imp = m.tipo === 'spesa' ? -m.importo : +m.importo;
  const txt = m.tipo === 'trasferimento' ? eur(+m.importo) : (imp > 0 ? '+' : '') + eur(imp);
  const tv = tagVisibili(m.tag); const tag = tv ? `<span class="pill">${esc(tv)}</span>` : (String(m.tag||'').includes('des:') ? `<span class="pill">desiderio</span>` : String(m.tag||'').includes('reint:') ? `<span class="pill">reintegro</span>` : String(m.tag||'').includes('rimb:') ? `<span class="pill">rimborso</span>` : String(m.tag||'').includes('ric:') ? `<span class="pill">ricorrente</span>` : '');
  return `<div class="mov ${m._pending?'pending':''}" data-id="${esc(m.id)}">
    ${bolla(def[0], def[1], 42)}
    <div class="bd"><div class="t1">${esc(t1)}</div><div class="t2">${esc(sub)}${tag}</div></div>
    <div class="amt ${cls}">${txt}</div></div>`;
}
function listaPerGiorno(movs) {
  const gruppi = [];
  for (const m of movs) {
    const g = m.data.slice(0,10);
    if (!gruppi.length || gruppi[gruppi.length-1].g !== g) gruppi.push({ g, items: [] });
    gruppi[gruppi.length-1].items.push(m);
  }
  const oggi = nowStr().slice(0,10), ieri = nowStr(new Date(Date.now()-864e5)).slice(0,10);
  return gruppi.map(({ g, items }) => {
    const lab = g === oggi ? 'Oggi' : g === ieri ? 'Ieri' : parseD(g+' 00:00:00').toLocaleDateString('it-IT',{weekday:'long',day:'numeric',month:'long'});
    const net = r2(items.reduce((a,m) => a + (m.tipo==='spesa' ? -m.importo : m.tipo==='entrata' ? +m.importo : 0), 0));
    return `<div class="day"><span>${lab}</span>${net ? `<span class="${net<0?'neg':'pos'}">${net>0?'+':''}${eur(net)}</span>` : ''}</div>
      <div class="card list">${items.map(rigaMov).join('')}</div>`;
  }).join('');
}

function vistaHome() {
  const s = saldi();
  const reali = contiReali();
  const tot = r2(reali.filter(c => c.nel_totale === true || c.nel_totale === 'TRUE').reduce((a,c) => a + s[c.nome], 0));
  const mk = nowStr().slice(0,7);
  const delMese = tuttiMov().filter(m => meseKey(m.data) === mk);
  const usc = r2(delMese.filter(isConsumo).reduce((a,m) => a + +m.importo, 0));
  const ent = r2(delMese.filter(m => m.tipo === 'entrata').reduce((a,m) => a + +m.importo, 0));
  const recenti = tuttiMov().slice().sort((a,b) => b.data.localeCompare(a.data)).slice(0, 10);
  const meseNome = new Date().toLocaleDateString('it-IT',{month:'long'});
  const blocchi = {
    ieri: cardIeri, settimana: cardSettimana, online: cardOnline, agenda: cardAgenda, ricorrenti: cardRicorrenti,
    verifica: cardVerifica, rimborsi: cardRimborsi, anticipi: cardAnticipi, desideri: cardDesideri,
    conti: () => `<div class="sec-h"><h2>Conti e Pocket</h2></div>
  <div class="accs">
  ${reali.map(c => { const col = contoColor(c.nome); return `<button class="acc-card" data-conto="${esc(c.nome)}" style="--c:${col}">
      <span class="acc-ic">${svgIcon(c.tipo==='pocket'?'savings':c.tipo==='deposito'?'account_balance':'account_balance_wallet',20)}</span>
      <span class="acc-name">${esc(c.nome)}</span>
      <span class="acc-bal ${s[c.nome]<0?'neg':''}">${eur(s[c.nome])}</span>
      <span class="acc-sub">${esc(c.tipo)}${c.banca?' · '+esc(c.banca):''}</span></button>`; }).join('')}
  </div>`,
    ultimi: () => `<div class="sec-h"><h2>Ultimi movimenti</h2><button class="link" id="vedi-tutti">Vedi tutti</button></div>
  ${listaPerGiorno(recenti)}`
  };
  const L = layoutHome();
  return `<section class="hero">
    <div class="hero-lab">Totale disponibile</div>
    <div class="hero-tot">${eur(tot)}</div>
    <div class="hero-row">
      <div class="hero-chip"><span class="dot pos">${svgIcon('arrow_downward',16)}</span><div><div class="hc-lab">Entrate di ${meseNome}</div><div class="hc-val">${eur(ent)}</div></div></div>
      <div class="hero-chip"><span class="dot neg">${svgIcon('arrow_upward',16)}</span><div><div class="hc-lab">Spese di ${meseNome}</div><div class="hc-val">${eur(usc)}</div></div></div>
    </div>
  </section>
  ${L.ordine.filter(id => !L.nascoste.includes(id)).map(id => blocchi[id]()).join('\n')}
  <p class="muted small" style="text-align:center;margin:18px 0 4px">Spiccioli v${APP_VERSION}</p>`;
}

/* ---------------- Home nuova (v1.18, in prova) ---------------- */
// Home riorganizzata: totale con spese del periodo da stipendio e riepilogo di ieri, una sola lista "Da fare", budget unito.
// Conti e Pocket passano nella scheda Conti (ex Mesi), i rimborsi in cima a Movimenti, i desideri restano nella loro scheda;
// un pallino sulla scheda segnala rimborsi aperti e desideri da decidere. Le card riusate sono quelle di sempre, senza modifiche.
// L'interruttore in Impostazioni riporta alla Home classica (vistaHome, invariata). La scelta resta sul telefono.
const LS_HOMEV = 'ts_home_v';
const homeNuova = () => { try { return localStorage.getItem(LS_HOMEV) !== 'classica'; } catch { return true; } };
const nelTotale = c => c.nel_totale === true || c.nel_totale === 'TRUE';
const dfStato = {};   // sezioni del "Da fare" aperte o chiuse a mano: valgono finché l'app resta aperta
function heroNuovo() {
  const s = saldi(), tot = r2(contiReali().filter(nelTotale).reduce((a,c) => a + s[c.nome], 0));
  let R = null; try { R = riepilogo(); } catch (e) {}
  let chips = '';
  if (R) {
    const per = r2(R.cur.f + R.cur.v), prec = r2(R.prev.f + R.prev.v), n = R.movIeri.length;
    const conf = R.P && prec > 0 ? (Math.abs(pct(per, prec)) < 1 ? 'come il periodo prima' : `${segnoPct(pct(per, prec))} sul periodo prima`) : 'nessun confronto';
    const gg = parseD(R.ieri + ' 12:00:00').toLocaleDateString('it-IT', { weekday:'long', day:'numeric' });
    chips = `<div class="hero-row">
      <div class="hero-chip hn-chip"><div><div class="hc-lab">Spese dal ${esc(ggMese(R.S))} a ieri</div><div class="hc-val">${eur(per)}</div><div class="hn-sub">${conf}</div></div></div>
      <button class="hero-chip hn-chip" id="rp-open"><div><div class="hc-lab">Ieri, ${esc(gg)} ›</div><div class="hc-val">${eur(R.spesi)}</div>
        <div class="hn-sub">${n} moviment${n === 1 ? 'o' : 'i'}${R.avvisi.length ? ` · ${R.avvisi.length} avvis${R.avvisi.length === 1 ? 'o' : 'i'}` : ''}</div></div></button>
    </div>`;
  }
  return `<section class="hero"><div class="hero-lab">Totale disponibile</div><div class="hero-tot">${eur(tot)}</div>${chips}</section>`;
}
function sezDaFare(id, ic, col, titolo, sotto, n, corpo, aperta) {
  const open = id in dfStato ? dfStato[id] : aperta;
  return `<details class="card df" data-df="${id}" ${open ? 'open' : ''}><summary class="df-sum">${bolla(ic, col, 38)}
    <span class="bd"><span class="t1">${esc(titolo)}</span><span class="t2">${esc(sotto)}</span></span>
    ${n ? `<span class="df-n">${n}</span>` : ''}<span class="df-chev">${svgIcon('chevron_right', 20)}</span></summary>
    <div class="df-body">${corpo}</div></details>`;
}
function listaDaFare() {
  const oggi = nowStr().slice(0,10), mk = oggi.slice(0,7), gg = +oggi.slice(8,10), out = []; let tot = 0;
  const voci = vociRicorrenti();
  if (voci.length) {
    const sc = voci.filter(v => v.stato === 'scaduta').length, arr = voci.length - sc; tot += voci.length;
    out.push(sezDaFare('ricorrenti', 'sync', '#3F51B5', 'Addebiti da confermare',
      [sc ? `${sc} scadut${sc === 1 ? 'o' : 'i'}` : '', arr ? `${arr} in arrivo` : ''].filter(Boolean).join(' · '), voci.length, cardRicorrenti(), sc > 0));
  }
  if (mk >= AGENDA_DAL) {
    const va = vociAgenda(mk), ora = va.filter(o => !o.fatta && o.g <= gg + 3).length, fatte = va.filter(o => o.fatta).length;
    const meseNome = new Date().toLocaleDateString('it-IT', { month:'long' }); tot += ora;
    out.push(sezDaFare('agenda', 'edit_calendar', '#B7791F', `Agenda di ${meseNome}`,
      `${ora ? `${ora} da fare ora` : 'niente da fare ora'} · ${fatte}/${va.length} fatte`, ora, cardAgenda(), ora > 0));
  }
  const vf = cardVerifica();
  if (vf) { const n = (vf.match(/data-vf=/g) || []).length; tot += n;
    out.push(sezDaFare('verifica', 'check', '#2BA88A', 'Verifica dei saldi', `${n} cont${n === 1 ? 'o' : 'i'} da controllare con la banca`, n, vf, true)); }
  const ap = anticipiAperti();
  if (ap.length) { const t = r2(ap.reduce((a,m) => a + m.residuo, 0)); tot += ap.length;
    out.push(sezDaFare('anticipi', 'redeem', '#E2574C', 'Da reintegrare', `${ap.length} spes${ap.length === 1 ? 'a' : 'e'} · ${eur(t)} · di regola il 22/12`, ap.length, cardAnticipi(), oggi.slice(5,10) >= REINTEGRO.mmdd)); }
  return `<div class="sec-h"><h2>Da fare</h2><span class="muted small">${tot ? `${tot} cos${tot === 1 ? 'a' : 'e'}` : 'tutto in ordine'}</span></div>${out.join('')}`;
}
function cardBudget() {
  const w = settimana(), o = meseOnline();
  const colore = (resto, p, soglia) => resto < 0 ? 'var(--neg)' : p > soglia ? 'var(--warn)' : 'var(--pos)';
  const pw = w.budget > 0 ? Math.min(100, w.speso / w.budget * 100) : 100, po = Math.min(100, o.speso / ONLINE.budget * 100);
  const cw = colore(w.resto, pw, 80), co = colore(o.resto, po, 85);
  const fine = new Date(o.fin); fine.setDate(fine.getDate() - 1);
  const f = d => d.toLocaleDateString('it-IT', { day:'numeric', month:'short' });
  const riga = (tit, sub, speso, budget, p, col, resto, nota) => `<div class="row"><span><b>${tit}</b> <span class="muted small">· ${sub}</span></span><span class="amt">${eur(speso)} <span class="muted small">di ${eur(budget)}</span></span></div>
    <div class="barwrap big" style="margin-top:8px"><div class="bar" style="width:${p.toFixed(1)}%;background:${col}"></div></div>
    <div class="small" style="margin-top:6px;color:${col};font-weight:700">${resto >= 0 ? 'restano' : 'sforati'} ${eur(Math.abs(resto))}${nota ? `<span class="muted" style="font-weight:600"> · ${nota}</span>` : ''}</div>`;
  return `<div class="sec-h"><h2>Budget</h2></div>
  <div class="card bud">
    <button class="bud-r" id="week">${riga('Vita quotidiana', 'settimana', w.speso, w.budget, pw, cw, w.resto, w.recupero ? `ridotto di ${eur(w.recupero)} per recuperare` : '')}</button>
    <div class="bud-r">${riga('Spesa online', `fino al ${f(fine)}`, o.speso, ONLINE.budget, po, co, o.resto, `${o.ordini.length} ordin${o.ordini.length === 1 ? 'e' : 'i'}`)}</div>
  </div>`;
}
function vistaHomeNuova() {
  return `${heroNuovo()}${listaDaFare()}${cardBudget()}
  <p class="muted small" style="text-align:center;margin:18px 0 4px">Spiccioli v${APP_VERSION} · Home nuova in prova</p>`;
}
// scheda Conti (ex Mesi) con la Home nuova: saldi di conti e Pocket sopra la tabella dei saldi a fine mese
function vistaConti() {
  const s = saldi(), reali = contiReali(), tot = r2(reali.filter(nelTotale).reduce((a,c) => a + s[c.nome], 0));
  const carta = c => { const col = contoColor(c.nome); return `<button class="acc-card hn-acc" data-conto="${esc(c.nome)}" style="--c:${col}">
      <span class="acc-name">${esc(c.nome)}</span><span class="acc-bal ${s[c.nome] < 0 ? 'neg' : ''}">${eur(s[c.nome])}</span>
      <span class="acc-sub">${esc(c.tipo)}${c.banca ? ' · ' + esc(c.banca) : ''}</span></button>`; };
  const conti = reali.filter(c => c.tipo !== 'pocket'), pocket = reali.filter(c => c.tipo === 'pocket');
  return `<div class="card"><div class="muted small">Totale disponibile</div><div class="hero-tot" style="margin:2px 0 4px">${eur(tot)}</div>
    <div class="muted small">Tocca un conto per vederne i movimenti o allineare il saldo</div></div>
  ${conti.length ? `<div class="sec-h"><h2>Conti</h2></div><div class="hn-accs">${conti.map(carta).join('')}</div>` : ''}
  ${pocket.length ? `<div class="sec-h"><h2>Pocket</h2><span class="muted small">${eur(r2(pocket.reduce((a,c) => a + s[c.nome], 0)))}</span></div><div class="hn-accs">${pocket.map(carta).join('')}</div>` : ''}
  <div style="height:12px"></div>
  ${vistaMesi()}`;
}
// etichetta della scheda Mesi/Conti e pallini su Movimenti (rimborsi aperti) e Desideri (da decidere)
function aggiornaTabs() {
  const nuova = !!getCfg() && homeNuova();
  const bm = $('#tabs [data-tab="mesi"]');
  if (bm) { const ni = bm.querySelector('.ni'), ic = nuova ? 'account_balance_wallet' : 'calendar_month';
    if (ni && ni.dataset.i !== ic) { ni.dataset.i = ic; ni.innerHTML = svgIcon(ic, 24); }
    if (bm.lastChild && bm.lastChild.nodeType === 3) bm.lastChild.textContent = nuova ? 'Conti' : 'Mesi'; }
  const dot = (t, on) => { const n = $(`#tabs [data-tab="${t}"] .ni`); if (n) n.classList.toggle('tab-dot', !!on); };
  let rb = false, ds = false;
  if (nuova) { try { rb = rimborsiAperti().length > 0; } catch (e) {} try { ds = desOk() && S.desideri.some(d => statoDes(d).k === 'decidibile'); } catch (e) {} }
  dot('movimenti', rb); dot('desideri', ds);
}

function vistaMovimenti() {
  const mesi = mesiDisponibili();
  let movs = tuttiMov().slice().sort((a,b) => b.data.localeCompare(a.data));
  const q = filtro.q.trim().toLowerCase();
  if (filtro.conto) movs = movs.filter(m => m.conto === filtro.conto || m.conto_dest === filtro.conto);
  if (filtro.mese) movs = movs.filter(m => meseKey(m.data) === filtro.mese);
  if (q) {
    const qn = parseImporto(q);
    movs = movs.filter(m => [m.nota,m.categoria,m.sottocategoria,m.tag,m.conto,m.conto_dest].join(' ').toLowerCase().includes(q) || (isFinite(qn) && Math.abs(+m.importo - qn) < 0.005));
  }
  const tot = r2(movs.reduce((a,m) => a + (m.tipo==='spesa' ? -m.importo : m.tipo==='entrata' ? +m.importo : 0), 0));
  return `<div class="search">${svgIcon('search',20)}<input id="f-q" type="search" placeholder="Cerca nota, categoria, importo…" value="${esc(filtro.q)}"></div>
  <div class="filters">
    <select id="f-conto" class="pill-select"><option value="">Tutti i conti</option>${contiAttivi().map(c=>`<option ${filtro.conto===c.nome?'selected':''}>${esc(c.nome)}</option>`).join('')}</select>
    <select id="f-mese" class="pill-select"><option value="">Tutti i mesi</option>${mesi.map(k=>`<option value="${k}" ${filtro.mese===k?'selected':''}>${meseLabel(k)}</option>`).join('')}</select>
  </div>
  <div class="muted small" style="margin:2px 6px 0">${movs.length} movimenti · entrate − spese ${eur(tot)}</div>
  ${listaPerGiorno(movs.slice(0, 300))}
  ${movs.length > 300 ? '<p class="muted" style="text-align:center">Mostrati i primi 300: restringi i filtri</p>' : ''}`;
}

function vistaGrafici() {
  const mesi = mesiDisponibili();
  const mese = filtro.gmese || mesi[0];
  const spese = tuttiMov().filter(m => meseKey(m.data) === mese && isConsumo(m) && passaNatura(m));
  const perCat = {};
  spese.forEach(m => perCat[m.categoria] = (perCat[m.categoria]||0) + +m.importo);
  const arr = Object.entries(perCat).sort((a,b) => b[1]-a[1]);
  const tot = r2(arr.reduce((a,x) => a+x[1], 0));
  const max = arr.length ? arr[0][1] : 1;
  const warn = mese < affidabileDa().slice(0,7) ? `<div class="warnbox">Mese anteriore a ${affidabileDa()}: dati non affidabili.</div>` : '';
  const ultimi = mesi.slice(0,12).reverse();
  const trend = ultimi.map(k => {
    const ms = tuttiMov().filter(m => meseKey(m.data) === k);
    return { k, spese: r2(ms.filter(m => isConsumo(m) && passaNatura(m)).reduce((a,m)=>a+ +m.importo,0)), entrate: r2(ms.filter(m=>m.tipo==='entrata').reduce((a,m)=>a+ +m.importo,0)) };
  });
  const lab = filtro.natura==='fissa'?'fisse':filtro.natura==='variabile'?'variabili':'di consumo';
  return `<div class="toolbar">
    <select id="g-mese" class="pill-select">${mesi.map(k=>`<option value="${k}" ${k===mese?'selected':''}>${meseLabel(k)}</option>`).join('')}</select>
    <div class="seg" id="g-nat">${[['','Tutte'],['fissa','Fisse'],['variabile','Variabili']].map(([k,l])=>`<button data-n="${k}" class="${(filtro.natura||'')===k?'on':''}">${l}</button>`).join('')}</div>
  </div>
  ${warn}
  <div class="card donut-card">
    ${donut(arr, tot, `Spese ${lab}`)}
  </div>
  <div class="card list">
  ${arr.map(([c,v]) => { const d = catDef(c); return `<div class="catrow" data-cat="${esc(c)}">${bolla(d[0], d[1], 40)}
      <div class="bd"><div class="row"><span class="t1">${esc(c)}</span><span class="amt">${eur(v)}</span></div>
      <div class="row small"><div class="barwrap"><div class="bar" style="width:${(v/max*100).toFixed(1)}%;background:${d[1]}"></div></div><span class="muted pct">${tot?Math.round(v/tot*100):0}%</span></div></div></div>`; }).join('') || '<p class="muted" style="padding:12px 4px">Nessuna spesa</p>'}
  </div>
  <div class="sec-h"><h2>Ultimi 12 mesi</h2></div>
  <div class="card">${svgTrend(trend)}
  <p class="muted small">Barre: spese ${lab} · linea: entrate</p></div>`;
}

function donut(arr, tot, label) {
  const R = 74, C = 2 * Math.PI * R; let off = 0;
  const segs = tot ? arr.map(([c,v]) => { const len = v / tot * C; const gap = arr.length > 1 ? Math.min(3, len/3) : 0;
    const el = `<circle r="${R}" cx="90" cy="90" fill="none" stroke="${catDef(c)[1]}" stroke-width="18" stroke-linecap="butt"
      stroke-dasharray="${Math.max(len-gap,0.01)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 90 90)"/>`; off += len; return el; }).join('')
    : `<circle r="${R}" cx="90" cy="90" fill="none" stroke="var(--line)" stroke-width="18"/>`;
  return `<div class="donut"><svg viewBox="0 0 180 180" width="200" height="200" role="img" aria-label="${esc(label)}">${segs}</svg>
    <div class="donut-c"><div class="muted small">${esc(label)}</div><div class="donut-v">${eur(tot)}</div></div></div>`;
}

function svgTrend(t) {
  if (!t.length) return '';
  const W = 600, H = 200, pl = 8, pb = 22, n = t.length, bw = (W - pl*2) / n;
  const max = Math.max(1, ...t.map(x => Math.max(x.spese, x.entrate)));
  const y = v => H - pb - (v / max) * (H - pb - 10);
  const bars = t.map((x,i) => `<rect x="${pl+i*bw+bw*0.2}" y="${y(x.spese)}" width="${bw*0.6}" height="${H-pb-y(x.spese)}" rx="3" fill="var(--accent)" opacity="0.85"><title>${meseLabel(x.k)}: ${eur(x.spese)}</title></rect>
    <text x="${pl+i*bw+bw/2}" y="${H-6}" text-anchor="middle">${meseLabel(x.k).split(' ')[0]}</text>`).join('');
  const pts = t.map((x,i) => `${pl+i*bw+bw/2},${y(x.entrate)}`).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Trend mensile">${bars}<polyline points="${pts}" fill="none" stroke="var(--pos)" stroke-width="2.5"/></svg>`;
}

function vistaMesi() {
  const mesi = mesiDisponibili().slice(0, 12);
  const reali = contiReali();
  const fine = k => { const [y,m] = k.split('-').map(Number); const d = new Date(y, m, 0); return `${k}-${pad(d.getDate())} 23:59:59`; };
  const tabSaldi = mesi.map(k => ({ k, s: saldi(fine(k)) }));
  return `<div class="card"><h2>Saldo a fine mese</h2>
  <p class="muted">Il mese in corso mostra il saldo attuale.</p>
  <div class="scrollx"><table><thead><tr><th>Conto</th>${tabSaldi.map(x=>`<th>${meseLabel(x.k)}</th>`).join('')}</tr></thead><tbody>
  ${reali.map(c => `<tr><td>${esc(c.nome)}</td>${tabSaldi.map(x=>`<td>${x.s[c.nome].toLocaleString('it-IT',{maximumFractionDigits:0,useGrouping:'always'})}</td>`).join('')}</tr>`).join('')}
  <tr><td><b>Totale</b></td>${tabSaldi.map(x=>`<td><b>${reali.filter(c=>c.nel_totale===true||c.nel_totale==='TRUE').reduce((a,c)=>a+x.s[c.nome],0).toLocaleString('it-IT',{maximumFractionDigits:0,useGrouping:'always'})}</b></td>`).join('')}</tr>
  <tr><td class="muted">Variazione</td>${tabSaldi.map((x,i)=>{ const tot=c=>reali.filter(q=>q.nel_totale===true||q.nel_totale==='TRUE').reduce((a,q)=>a+c.s[q.nome],0); if(i===tabSaldi.length-1) return '<td></td>'; const d=tot(x)-tot(tabSaldi[i+1]); return `<td class="${d<0?'neg':'pos'}">${d>0?'+':''}${d.toLocaleString('it-IT',{maximumFractionDigits:0,useGrouping:'always'})}</td>`; }).join('')}</tr>
  </tbody></table></div></div>`;
}

function bindVista() {
  document.querySelectorAll('.mov[data-id]').forEach(el => el.onclick = () => {
    const m = tuttiMov().find(x => x.id === el.dataset.id);
    if (m && m._pending) return toast('Movimento in coda: modificabile dopo la sincronizzazione');
    if (m) apriForm(m);
  });
  document.querySelectorAll('[data-conto]').forEach(el => el.onclick = () => apriConto(el.dataset.conto));
  if (tab === 'desideri') bindDesideri();
  const vt = $('#vedi-tutti'); if (vt) vt.onclick = () => { tab = 'movimenti'; render(); window.scrollTo(0,0); };
  if (tab === 'movimenti') bindRimborsi();
  document.querySelectorAll('details.df').forEach(d => d.ontoggle = () => { dfStato[d.dataset.df] = d.open; });
  if (tab === 'home') { bindRicorrenti(); bindAgenda(); bindVerifica(); bindRimborsi(); bindAnticipi(); const dh = $('#des-home'); if (dh) dh.onclick = () => { tab = 'desideri'; render(); window.scrollTo(0,0); }; const wk = $('#week'); if (wk) wk.onclick = apriSettimana; const rp = $('#rp-open'); if (rp) rp.onclick = apriRiepilogo; }
  const fq = $('#f-q');
  if (fq) {
    fq.oninput = () => { filtro.q = fq.value; const pos = fq.selectionStart; render(); const n=$('#f-q'); n.focus(); n.setSelectionRange(pos,pos); };
    $('#f-conto').onchange = e => { filtro.conto = e.target.value; render(); };
    $('#f-mese').onchange = e => { filtro.mese = e.target.value; render(); };
  }
  const gm = $('#g-mese');
  if (gm) gm.onchange = e => { filtro.gmese = e.target.value; render(); };
  document.querySelectorAll('#g-nat button').forEach(b => b.onclick = () => { filtro.natura = b.dataset.n; render(); });
  document.querySelectorAll('.catrow').forEach(el => el.onclick = () => { filtro = { q: el.dataset.cat, conto:'', mese: filtro.gmese || mesiDisponibili()[0] }; tab='movimenti'; render(); });
}

/* ---------------- dettaglio conto + allinea saldo ---------------- */
function apriConto(nome) {
  const s = saldi()[nome];
  sheet(`<h2>${esc(nome)}</h2><div class="total">${eur(s)}</div>
  <label>Saldo reale in banca (allinea saldo)</label><input id="al-val" inputmode="decimal" placeholder="es. 523,40">
  <p class="muted">Crea una rettifica pari alla differenza.</p>
  <div class="btns"><button class="btn sec" id="al-mov">Vedi movimenti</button><button class="btn" id="al-ok">Allinea</button></div>`);
  $('#al-mov').onclick = () => { chiudi(); filtro = { q:'', conto:nome, mese:'' }; tab='movimenti'; render(); };
  $('#al-ok').onclick = async () => {
    const v = parseImporto($('#al-val').value);
    if (!isFinite(v)) return toast('Importo non valido');
    const diff = r2(v - s);
    if (diff === 0) { chiudi(); return toast('Saldo già allineato'); }
    const rettifica = () => salva({ tipo:'rettifica', importo:diff, conto:nome, data:nowStr(), nota:'Allineamento saldo', tag:'allinea' });
    if (diff < 0) return rettifica();
    // differenza positiva: può essere un'entrata vera (es. interessi del conto deposito), non un errore
    sheet(`<h2 class="wz-h">${eur(diff)} in più su ${esc(nome)}</h2><p class="muted">Da cosa viene la differenza?</p>
      <div class="card list">
        <button class="set-row" id="al-int"><span>Interessi<br><span class="muted small">Entrata: Entrate Straordinarie → Interessi c/deposito</span></span>${svgIcon('savings',20)}</button>
        <button class="set-row" id="al-ret"><span>Correzione<br><span class="muted small">Rettifica: errore o movimento non registrato</span></span>${svgIcon('tune',20)}</button>
      </div>`);
    $('#al-int').onclick = () => salva({ tipo:'entrata', importo:diff, conto:nome, data:nowStr(), categoria:'Entrate Straordinarie', sottocategoria:'Interessi c/deposito', nota:'Interessi c/deposito', tag:'allinea' });
    $('#al-ret').onclick = rettifica;
  };
}


/* ---------------- ricorrenti, controlli, settimana (v1.5) ---------------- */
// Addebiti e spostamenti ricorrenti. g = giorno del mese (31 = ultimo giorno), dal = primo mese in cui vale (yyyy-mm), al = ultimo mese (facoltativo).
// gruppo '16' = spostamenti automatici del 16 dal conto cointestato. Importi modificabili alla conferma.
const RICORRENTI = [
  { id:'verisure',  g:3,  tipo:'spesa', importo:56.63,  conto:'MPS', categoria:'Utenze', sottocategoria:'Verisure', nota:'Verisure', dal:'2026-12' },
  { id:'allianz-salute', g:4, tipo:'spesa', importo:23.82, conto:'MPS', categoria:'Polizze', sottocategoria:'', nota:'Allianz ULTRA Salute', dal:'2026-12' },
  { id:'msf',       g:4,  tipo:'spesa', importo:10,     conto:'MPS', categoria:'Beneficenza', sottocategoria:'', nota:'MSF', dal:'2026-12' },
  { id:'tim',       g:6,  tipo:'spesa', importo:50.99,  conto:'MPS', categoria:'Utenze', sottocategoria:'Internet', nota:'TIM', dal:'2026-12' },
  { id:'nen-gas',   g:10, tipo:'spesa', importo:196.94, conto:'MPS', categoria:'Utenze', sottocategoria:'Gas', nota:'NeN', dal:'2026-12', al:'2026-12' },
  { id:'nen-luce',  g:10, tipo:'spesa', importo:87.03,  conto:'MPS', categoria:'Utenze', sottocategoria:'Luce', nota:'NeN', dal:'2026-12', al:'2026-12' },
  // NeN da gennaio 2027 (mail del 22/12/2026): fattura dal primo giorno lavorativo dopo il 10, addebito più avanti.
  // Giorno PROVVISORIO 20 (fattura + circa 9 giorni, come a novembre e dicembre 2026): correggere al primo addebito
  { id:'nen-gas-2027', g:20, tipo:'spesa', importo:196.95, conto:'MPS', categoria:'Utenze', sottocategoria:'Gas', nota:'NeN', dal:'2027-01' },
  // rata luce NeN da gennaio 2027: confermata a 143,03 € il 20/12/2026 (azione 43), fissa per 12 mesi
  { id:'nen-luce-2027', g:20, tipo:'spesa', importo:143.03, conto:'MPS', categoria:'Utenze', sottocategoria:'Luce', nota:'NeN', dal:'2027-01' },
  { id:'very',      g:10, tipo:'spesa', importo:5.99,   conto:'MPS', categoria:'Utenze', sottocategoria:'Mobile', nota:'Very Mobile', dal:'2026-12' },
  { id:'agos',      g:16, tipo:'spesa', importo:271.22, conto:'MPS', categoria:'Finanziamenti / Debiti', sottocategoria:'', nota:'Agos', dal:'2026-12' },
  { id:'allianz-casa', g:23, tipo:'spesa', importo:38.85, conto:'MPS', categoria:'Polizze', sottocategoria:'', nota:'Allianz Casa e Patrimonio', dal:'2026-12' },
  { id:'prestito-mps', g:27, tipo:'spesa', importo:445.03, conto:'MPS', categoria:'Finanziamenti / Debiti', sottocategoria:'', nota:'Prestito MPS', dal:'2026-11' },
  { id:'iliad',     g:28, tipo:'spesa', importo:7.99,   conto:'MPS', categoria:'Utenze', sottocategoria:'Mobile', nota:'Iliad', dal:'2026-11', al:'2026-11' }, // Sabri passa a TIM: ultimo addebito 28/11/2026
  // TIM mobile di Sabri (dal 26/11/2026): dicembre gratis, 4,99 € da gennaio 2027. Giorno PROVVISORIO: correggere al primo addebito
  { id:'tim-sabri', g:28, tipo:'spesa', importo:4.99,   conto:'MPS', categoria:'Utenze', sottocategoria:'Mobile', nota:'TIM mobile Sabri', dal:'2027-01' },
  { id:'allianz-premorienza', g:29, tipo:'spesa', importo:12.04, conto:'MPS', categoria:'Polizze', sottocategoria:'', nota:'Allianz premorienza', dal:'2026-12' },
  { id:'mutuo',     g:31, tipo:'spesa', importo:524.47, conto:'MPS', categoria:'Finanziamenti / Debiti', sottocategoria:'', nota:'Mutuo MPS', dal:'2026-11' },
  { id:'a16-scadenze',  g:16, gruppo:'16', tipo:'trasferimento', importo:300, conto:'Revolut Cointestato', conto_dest:'Scadenze', nota:'Automatismo del 16', dal:'2026-12' },
  { id:'a16-manut',     g:16, gruppo:'16', tipo:'trasferimento', importo:90,  conto:'Revolut Cointestato', conto_dest:'Manutenzione', nota:'Automatismo del 16', dal:'2026-12' },
  { id:'a16-casa',      g:16, gruppo:'16', tipo:'trasferimento', importo:200, conto:'Revolut Cointestato', conto_dest:'Casa & Respiro', nota:'Automatismo del 16', dal:'2026-12' },
  { id:'a16-bimbe',     g:16, gruppo:'16', tipo:'trasferimento', importo:200, conto:'Revolut Cointestato', conto_dest:'Fondo Bimbe', nota:'Automatismo del 16', dal:'2026-12' },
  { id:'a16-vacanze',   g:16, gruppo:'16', tipo:'trasferimento', importo:250, conto:'Revolut Cointestato', conto_dest:'Vacanze e Regali', nota:'Automatismo del 16', dal:'2026-12' },
  { id:'a16-tr',        g:16, gruppo:'16', tipo:'spesa', importo:100, conto:'Revolut Cointestato', categoria:'Risparmio e Investimenti', sottocategoria:'PAC', nota:'Trade Republic', dal:'2026-12' },
  { id:'a16-jonny',     g:16, gruppo:'16', tipo:'spesa', importo:170, conto:'Revolut Cointestato', categoria:'Conto personale', sottocategoria:'Jonny', nota:'Conto personale Jonathan', dal:'2026-12' },
  { id:'a16-sabri',     g:16, gruppo:'16', tipo:'spesa', importo:250, conto:'Revolut Cointestato', categoria:'Conto personale', sottocategoria:'Sabri', nota:'Conto personale Sabri', dal:'2026-12' },
  { id:'scalable',  g:19, tipo:'spesa', importo:100, conto:'Revolut Cointestato', categoria:'Risparmio e Investimenti', sottocategoria:'PAC', nota:'Scalable Capital', dal:'2026-12' }
];
// Vita quotidiana divisa (28/11/2026): ordini di spesa online a parte (300 €/mese contabile), il resto 400 €/ciclo ≈ 92 €/settimana.
// La regola del recupero conta solo dalla settimana del 23/11, la prima con la divisione.
const VITA = { dal:'2026-11-23', conto:'Revolut Cointestato', escludiCat:['Conto personale','Risparmio e Investimenti'] };
const ONLINE = { giornoInizio:15 };
Object.defineProperty(VITA, 'budget', { get: () => parNum('budget_vita_settimana', 92) });   // report 6.2
Object.defineProperty(ONLINE, 'budget', { get: () => parNum('budget_spesa_online', 300) });  // report 6.2
const isOrdineOnline = m => m.tipo === 'spesa' && m.categoria === 'Spesa' && (m.sottocategoria === 'Spesa online' || /esselunga\s*online/i.test(m.nota || ''));
// intervallo del controllo del 22 su MPS (decisione 38, aggiornata il 26/11/2026: Iliad 7,99 → TIM 4,99)
// report 5.2 (20/12/2026): con luce NeN confermata a 143,03 € (azione 43); valori letti dal foglio Config
const intervallo22 = mk => mk < '2026-12' ? [1664, 1714] : [parNum('controllo22_min', 1763), parNum('controllo22_max', 1813)];

const LS_SKIP = 'ts_skip';
const getSkip = () => { try { return new Set(JSON.parse(localStorage.getItem(LS_SKIP)) || []); } catch { return new Set(); } };
const setSkip = st => localStorage.setItem(LS_SKIP, JSON.stringify([...st]));
const tagsDi = m => String(m.tag||'').split(',').map(t => t.trim()).filter(Boolean);
const tagVisibili = t => String(t||'').split(',').map(x => x.trim()).filter(x => x && x !== 'allinea' && !x.startsWith('ric:') && !x.startsWith('rimb:') && !x.startsWith('reint:') && !x.startsWith('des:')).join(', ');
const ultimoGiorno = (y, m) => new Date(y, m, 0).getDate();
function scadenza(r, mk) { const [y, m] = mk.split('-').map(Number); return `${mk}-${pad(Math.min(r.g, ultimoGiorno(y, m)))}`; }
// confermato = c'è il movimento col tag, oppure uno registrato a mano entro ±7 giorni dalla scadenza (non nel mese di calendario:
// la rata del 31/10 addebitata il 2/11 non deve nascondere quella del 30/11), con stesso conto, stessa categoria/destinazione
// e importo entro ±15%. Per finanziamenti e polizze la nota deve anche contenere la prima parola della voce, ma da sola non basta
// più (v1.11.2: una sola Allianz registrata a mano nascondeva le altre due).
const FINESTRA_RIC = 7;
const giorniTra = (a, b) => Math.round((Date.UTC(...b.split('-').map((x,i) => i===1 ? x-1 : +x)) - Date.UTC(...a.split('-').map((x,i) => i===1 ? x-1 : +x))) / 864e5);
function confermato(r, mk) {
  const t = `ric:${r.id}:${mk}`, sc = scadenza(r, mk);
  return tuttiMov().some(m => tagsDi(m).includes(t) || (!tagsDi(m).some(x => x.startsWith('ric:')) && m.tipo === r.tipo && m.conto === r.conto
    && Math.abs(giorniTra(m.data.slice(0,10), sc)) <= FINESTRA_RIC
    && (r.tipo === 'trasferimento' ? m.conto_dest === r.conto_dest : m.categoria === r.categoria && (!r.sottocategoria || m.sottocategoria === r.sottocategoria)
        && (r.categoria !== 'Finanziamenti / Debiti' && r.categoria !== 'Polizze' || normNota(m.nota).includes(normNota(r.nota).split(' ')[0])))
    && Math.abs(+m.importo - r.importo) <= r.importo * 0.15));
}
// voci da confermare: scadute nel mese corrente o precedente (dal mese 'dal'), e in arrivo nei prossimi 5 giorni
function vociRicorrenti() {
  const oggi = nowStr().slice(0,10), mkOra = oggi.slice(0,7);
  const d = new Date(); d.setMonth(d.getMonth() - 1); const mkPrima = nowStr(d).slice(0,7);
  const tra5 = nowStr(new Date(Date.now() + 5*864e5)).slice(0,10);
  const skip = getSkip(), out = [];
  for (const mk of [mkPrima, mkOra]) for (const r of RICORRENTI) {
    if (mk < r.dal || (r.al && mk > r.al) || confermato(r, mk) || skip.has(`${r.id}|${mk}`)) continue;
    if (!contiAttivi().some(c => c.nome === r.conto)) continue;
    const sc = scadenza(r, mk);
    if (sc <= oggi) out.push({ r, mk, sc, stato:'scaduta' });
    else if (sc <= tra5) out.push({ r, mk, sc, stato:'arrivo' });
  }
  return out.sort((a,b) => a.sc.localeCompare(b.sc));
}
function movDaRicorrente(v) {
  const r = v.r, adesso = nowStr();
  return { tipo:r.tipo, importo:r.importo, conto:r.conto, conto_dest:r.conto_dest||'', categoria:r.categoria||'', sottocategoria:r.sottocategoria||'',
    nota:r.nota||'', tag:`ric:${r.id}:${v.mk}`, data: v.sc + ' 08:00:00' <= adesso ? v.sc + ' 08:00:00' : adesso };
}
async function aggiungiSilenzioso(mov) {
  try { const j = await api('add', { movimento: mov }); S.movimenti.push(j.movimento); return true; }
  catch (e) { if (e.server) { toast('Errore: ' + e.message, 4000); return false; }
    const ob = getOutbox(); ob.push({ tempId:'tmp'+Date.now()+Math.random().toString(36).slice(2,5), movimento:mov }); setOutbox(ob); return true; }
}
function rigaRic(v) {
  const r = v.r, d = r.tipo === 'trasferimento' ? TIPO_CAT.trasferimento : catDef(r.categoria);
  const quando = v.stato === 'arrivo' ? 'in arrivo ' : '';
  const dt = parseD(v.sc + ' 00:00:00').toLocaleDateString('it-IT',{day:'numeric',month:'short'});
  return `<div class="ric" data-ric="${r.id}|${v.mk}">
    ${bolla(d[0], d[1], 38)}
    <button class="bd ric-open"><span class="t1">${esc(r.tipo === 'trasferimento' ? '→ ' + r.conto_dest : r.nota)}</span><span class="t2">${quando}${dt} · ${esc(r.conto)}</span></button>
    <span class="amt">${eur(r.importo)}</span>
    <button class="icon-btn sm ric-skip" aria-label="Salta">${svgIcon('close',18)}</button>
    <button class="icon-btn sm ok ric-ok" aria-label="Conferma">${svgIcon('check',18)}</button></div>`;
}
function cardRicorrenti() {
  const voci = vociRicorrenti();
  if (!voci.length) return '';
  const g16 = voci.filter(v => v.r.gruppo === '16' && v.stato === 'scaduta');
  const altre = voci.filter(v => !(v.r.gruppo === '16' && v.stato === 'scaduta'));
  const scad = altre.filter(v => v.stato === 'scaduta');
  return `<div class="sec-h"><h2>Da confermare</h2>${scad.length > 1 ? '<button class="link" id="ric-all">Conferma scaduti</button>' : ''}</div>
  ${g16.length ? `<div class="card ric-g"><div class="row"><div><div class="t1">Spostamenti del 16</div><div class="muted small">${g16.length} movimenti · ${eur(r2(g16.reduce((a,v)=>a+v.r.importo,0)))}</div></div>
     <button class="btn mini" id="ric-16">Conferma tutti</button></div>
     <details><summary class="muted small">Vedi o modifica uno per uno</summary>${g16.map(rigaRic).join('')}</details></div>` : ''}
  ${altre.length ? `<div class="card list">${altre.map(rigaRic).join('')}</div>` : ''}
  <p class="muted small" style="margin:4px 8px 0">Tocca il nome per cambiare l'importo prima di confermare.</p>`;
}
function trovaVoce(key) { const [id, mk] = key.split('|'); const r = RICORRENTI.find(x => x.id === id); return { r, mk, sc: scadenza(r, mk) }; }
async function confermaVoci(voci) {
  let n = 0; toast(`Salvataggio di ${voci.length}…`, 60000);
  for (const v of voci) if (await aggiungiSilenzioso(movDaRicorrente(v))) n++;
  persistiCache(); setSync(''); toast(`${n} confermat${n===1?'o':'i'} ✓`); render();
}
function bindRicorrenti() {
  document.querySelectorAll('.ric[data-ric]').forEach(el => {
    const v = trovaVoce(el.dataset.ric);
    el.querySelector('.ric-ok').onclick = () => confermaVoci([v]);
    el.querySelector('.ric-skip').onclick = () => { const st = getSkip(); st.add(`${v.r.id}|${v.mk}`); setSkip(st); toast('Saltato per questo mese'); render(); };
    el.querySelector('.ric-open').onclick = () => { apriForm(null); Object.assign(F, movDaRicorrente(v), { importoTxt: String(v.r.importo).replace('.',','), step:'riepilogo', contoScelto:true, catScelta:true }); renderForm(); };
  });
  const b16 = $('#ric-16'); if (b16) b16.onclick = () => confermaVoci(vociRicorrenti().filter(v => v.r.gruppo === '16' && v.stato === 'scaduta'));
  const ba = $('#ric-all'); if (ba) ba.onclick = () => confermaVoci(vociRicorrenti().filter(v => v.stato === 'scaduta' && v.r.gruppo !== '16'));
}

/* ---------------- disposizione della Home (v1.14) ---------------- */
// Ordine e card nascoste restano sul telefono (localStorage). Il riquadro del totale resta sempre in cima.
const LS_HOME = 'ts_home';
const BLOCCHI_HOME = [
  ['ieri', 'Riepilogo di ieri'], ['settimana', 'Vita quotidiana · settimana'], ['online', 'Spesa online'],
  ['agenda', 'Da fare nel mese'], ['ricorrenti', 'Da confermare'], ['verifica', 'Verifica saldi'],
  ['rimborsi', 'Da rimborsare'], ['anticipi', 'Da reintegrare'], ['desideri', 'Desideri da decidere'], ['conti', 'Conti e Pocket'], ['ultimi', 'Ultimi movimenti']
];
function layoutHome() {
  let c = {}; try { c = JSON.parse(localStorage.getItem(LS_HOME)) || {}; } catch {}
  const ids = BLOCCHI_HOME.map(b => b[0]);
  // le card nuove di versioni future entrano dopo la card che le precede nell'ordine iniziale, quelle sparite si ignorano
  const ordine = Array.isArray(c.ordine) ? c.ordine.filter(id => ids.includes(id)) : [];
  ids.forEach((id, i) => { if (ordine.includes(id)) return; const prima = ids.slice(0, i).reverse().find(x => ordine.includes(x)); ordine.splice(prima ? ordine.indexOf(prima) + 1 : 0, 0, id); });
  return { ordine, nascoste: Array.isArray(c.nascoste) ? c.nascoste.filter(id => ids.includes(id)) : [] };
}
const salvaLayoutHome = l => { try { localStorage.setItem(LS_HOME, JSON.stringify(l)); } catch {} };
function apriLayoutHome() {
  const l = layoutHome(), nome = id => (BLOCCHI_HOME.find(b => b[0] === id) || [id, id])[1];
  sheet(`<div class="wz-top"><button class="icon-btn" id="hl-back" aria-label="Indietro">${svgIcon('arrow_back',22)}</button><h2 class="wz-h" style="margin:0">Card della Home</h2><span style="width:40px"></span></div>
    <p class="muted small" style="margin:4px 2px 12px">Sposta con le frecce, nascondi con l'interruttore. Una card nascosta non avvisa più: l'agenda e "Da confermare" conviene tenerle visibili.</p>
    <div class="card list">${l.ordine.map((id, i) => `<div class="set-row hl-row"><span>${esc(nome(id))}</span><span class="hl-ctl">
      <button class="icon-btn sm" data-hl-up="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Su">${svgIcon('arrow_upward',18)}</button>
      <button class="icon-btn sm" data-hl-down="${i}" ${i === l.ordine.length - 1 ? 'disabled' : ''} aria-label="Giù">${svgIcon('arrow_downward',18)}</button>
      <label class="toggle"><input type="checkbox" data-hl-vis="${id}" ${l.nascoste.includes(id) ? '' : 'checked'}><span></span></label></span></div>`).join('')}</div>
    <button class="btn sec" id="hl-reset" style="margin-top:12px">Ripristina la disposizione iniziale</button>`);
  const sposta = (i, d) => { const o = l.ordine.slice(); [o[i], o[i + d]] = [o[i + d], o[i]]; salvaLayoutHome({ ...l, ordine:o }); render(); apriLayoutHome(); };
  document.querySelectorAll('[data-hl-up]').forEach(b => b.onclick = () => sposta(+b.dataset.hlUp, -1));
  document.querySelectorAll('[data-hl-down]').forEach(b => b.onclick = () => sposta(+b.dataset.hlDown, 1));
  document.querySelectorAll('[data-hl-vis]').forEach(c => c.onchange = () => { const id = c.dataset.hlVis;
    const n = c.checked ? l.nascoste.filter(x => x !== id) : l.nascoste.concat(id); l.nascoste = n; salvaLayoutHome(l); render(); });
  $('#hl-reset').onclick = () => { localStorage.removeItem(LS_HOME); render(); apriLayoutHome(); };
  $('#hl-back').onclick = apriImpostazioni;
}

/* ---------------- gestione categorie (v1.14, backend 1.2) ---------------- */
// Le categorie che l'app riconosce per nome (agenda, ricorrenti, vita quotidiana, rimborsi) non si rinominano né si eliminano:
// cambiando nome quei controlli smetterebbero di funzionare senza dare errori. Natura e consumo si possono sempre cambiare.
function catProtette() {
  const coppie = new Set(), cats = new Set(VITA.escludiCat.concat(['Spesa', 'Reddito', 'Finanziamenti / Debiti', RIMB_CAT[0]]));
  const add = (c, s) => { cats.add(c); coppie.add(c + '|' + (s || '')); };
  RICORRENTI.forEach(r => add(r.categoria, r.sottocategoria));
  // anche le regole "da dove pago": rinominando, il conto suggerito smetterebbe di funzionare
  regole().forEach(([c, sub]) => sub === '*' ? cats.add(c) : add(c, sub));
  [['Spesa','Spesa online'], ['Reddito','Stipendio netto'], ['Reddito','Assegno unico'], RIMB_CAT, ['Entrate Straordinarie','Interessi c/deposito'], ['Utenze','Acqua'], ['Finanziamenti / Debiti','']].forEach(([c,s]) => add(c, s));
  return { cat: c => cats.has(c), sub: (c, s) => coppie.has(c + '|' + (s || '')) };
}
const usoCat = (tipo, cat, sub) => S.movimenti.filter(m => m.tipo === tipo && m.categoria === cat && (sub === null || String(m.sottocategoria || '') === String(sub || ''))).length;
let catTipo = 'spesa';
function apriCategorie() {
  const P = catProtette();
  const righe = S.categorie.filter(c => c.tipo === catTipo);
  const nomi = [...new Set(righe.map(c => c.categoria))].sort((a,b) => a.localeCompare(b, 'it'));
  sheet(`<div class="wz-top"><button class="icon-btn" id="cat-back" aria-label="Indietro">${svgIcon('arrow_back',22)}</button><h2 class="wz-h" style="margin:0">Categorie</h2><span style="width:40px"></span></div>
    <div class="seg" id="cat-tipo">${[['spesa','Spese'],['entrata','Entrate']].map(([k,l]) => `<button data-t="${k}" class="${catTipo===k?'on':''}">${l}</button>`).join('')}</div>
    ${catSupportate() ? `<button class="btn sec" id="cat-new" style="margin:12px 0">${svgIcon('add',20)} Nuova categoria</button>`
      : `<div class="hint" style="margin:12px 0">${svgIcon('lock',18)}<span>Per creare o modificare le categorie serve il backend del foglio versione 1.2 (ora: ${esc(S.backend || 'sconosciuta')}). Aggiorna Code.gs in Apps Script e ridistribuisci con "Nuova versione", poi riapri l'app.</span></div>`}
    <div class="card list">${nomi.map(n => { const [ic, col] = catDef(n), subs = righe.filter(c => c.categoria === n).map(c => String(c.sottocategoria || '')).filter(Boolean);
      return `<button class="set-row" data-cat="${esc(n)}"><span style="display:flex;gap:12px;align-items:center;min-width:0">${bolla(ic, col, 34)}<span style="min-width:0"><b>${esc(n)}</b>${P.cat(n) ? ` <span class="muted">${svgIcon('lock',14)}</span>` : ''}<br><span class="muted small">${subs.length ? esc(subs.join(', ')) : 'nessuna sottocategoria'}</span></span></span>${svgIcon('chevron_right',20)}</button>`; }).join('')}</div>
`);
  $('#cat-back').onclick = apriImpostazioni;
  document.querySelectorAll('#cat-tipo button').forEach(b => b.onclick = () => { catTipo = b.dataset.t; apriCategorie(); });
  const cn = $('#cat-new'); if (cn) cn.onclick = () => catForm({ nuova:true });
  document.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => apriCategoria(b.dataset.cat));
}
const catSupportate = () => Array.isArray(S.operazioni) && S.backend >= '1.2';
function apriCategoria(nome) {
  const P = catProtette(), righe = S.categorie.filter(c => c.tipo === catTipo && c.categoria === nome);
  const n = usoCat(catTipo, nome, null), prot = P.cat(nome), ok = catSupportate();
  sheet(`<div class="wz-top"><button class="icon-btn" id="cat-back" aria-label="Indietro">${svgIcon('arrow_back',22)}</button><span></span><span style="width:40px"></span></div>
    <h2 class="wz-h">${esc(nome)}</h2>
    <p class="muted small" style="margin:-6px 2px 12px">${n} movimenti${prot ? ' · usata dalle regole dell\'app: nome bloccato' : ''}</p>
    <div class="set-sec">Sottocategorie</div>
    <div class="card list">${righe.map(r => { const s = String(r.sottocategoria || ''); return `<button class="set-row" data-sub="${esc(s)}"><span>${s ? esc(s) : '<span class="muted">(senza sottocategoria)</span>'}${P.sub(nome, s) ? ` <span class="muted">${svgIcon('lock',14)}</span>` : ''}<br><span class="muted small">${usoCat(catTipo, nome, s)} movimenti${catTipo === 'spesa' ? ' · ' + esc(r.natura || 'variabile') + ((r.consumo === true || r.consumo === 'TRUE') ? ' · consumo' : '') : ''}</span></span>${svgIcon('chevron_right',20)}</button>`; }).join('')}</div>
    ${ok ? `<button class="btn sec" id="cat-addsub" style="margin-top:12px">${svgIcon('add',20)} Aggiungi sottocategoria</button>
    ${prot ? '' : `<button class="btn sec" id="cat-ren" style="margin-top:8px">${svgIcon('tune',20)} Rinomina categoria</button>
    <button class="btn danger" id="cat-del" style="margin-top:8px">${svgIcon('delete',20)} Elimina categoria</button>`}` : ''}`);
  $('#cat-back').onclick = apriCategorie;
  document.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => catForm({ categoria:nome, sottocategoria:b.dataset.sub }));
  const a = $('#cat-addsub'); if (a) a.onclick = () => catForm({ nuova:true, categoria:nome });
  const r = $('#cat-ren'); if (r) r.onclick = () => catRinominaTutta(nome);
  const d = $('#cat-del'); if (d) d.onclick = () => catEliminaForm(nome, null);
}
// form unico: nuova categoria, nuova sottocategoria, modifica di una sottocategoria
function catForm(o) {
  const P = catProtette(), ok = catSupportate();
  const riga = o.nuova ? null : S.categorie.find(c => c.tipo === catTipo && c.categoria === o.categoria && String(c.sottocategoria || '') === o.sottocategoria);
  const bloccata = riga && P.sub(o.categoria, o.sottocategoria);
  const nat = riga ? (riga.natura || 'variabile') : 'variabile', cons = riga ? (riga.consumo === true || riga.consumo === 'TRUE') : catTipo === 'spesa';
  const titolo = o.nuova ? (o.categoria ? 'Nuova sottocategoria' : 'Nuova categoria') : 'Sottocategoria';
  sheet(`<div class="wz-top"><button class="icon-btn" id="cat-back" aria-label="Indietro">${svgIcon('arrow_back',22)}</button><span></span><span style="width:40px"></span></div>
    <h2 class="wz-h">${titolo}</h2>
    ${o.nuova && !o.categoria ? `<label>Nome della categoria</label><input id="c-cat" maxlength="60" autocomplete="off" ${ok ? '' : 'disabled'}>` : `<p class="muted small" style="margin:-6px 2px 10px">in ${esc(o.categoria)}</p>`}
    <label>Sottocategoria${o.nuova && !o.categoria ? ' (facoltativa)' : ''}</label><input id="c-sub" maxlength="60" autocomplete="off" value="${esc(o.sottocategoria || '')}" ${bloccata || !ok ? 'disabled' : ''}>
    ${bloccata ? '<p class="muted small" style="margin:6px 2px 0">Nome bloccato: le regole dell\'app la riconoscono così.</p>' : ''}
    ${catTipo === 'spesa' ? `<label>Natura</label><div class="seg" id="c-nat">${[['variabile','Variabile'],['fissa','Fissa']].map(([k,l]) => `<button data-n="${k}" class="${nat===k?'on':''}">${l}</button>`).join('')}</div>
    <div class="set-row" style="padding:14px 2px"><span>Spesa di consumo<br><span class="muted small">Conta nelle spese del mese e nei grafici</span></span><label class="toggle"><input type="checkbox" id="c-cons" ${cons ? 'checked' : ''} ${ok ? '' : 'disabled'}><span></span></label></div>` : ''}
    ${ok ? `<div class="btns"><button class="btn" id="c-ok">Salva</button></div>
    ${!o.nuova && !bloccata ? `<button class="btn danger" id="c-del" style="margin-top:8px">${svgIcon('delete',20)} Elimina sottocategoria</button>` : ''}` : ''}`);
  let natura = nat;
  document.querySelectorAll('#c-nat button').forEach(b => b.onclick = () => { natura = b.dataset.n; document.querySelectorAll('#c-nat button').forEach(x => x.classList.toggle('on', x === b)); });
  $('#cat-back').onclick = () => o.categoria ? apriCategoria(o.categoria) : apriCategorie();
  const del = $('#c-del'); if (del) del.onclick = () => catEliminaForm(o.categoria, o.sottocategoria);
  const okb = $('#c-ok'); if (okb) okb.onclick = async () => {
    const cat = o.categoria || $('#c-cat').value.trim(), sub = $('#c-sub').value.trim(), consumo = $('#c-cons') ? $('#c-cons').checked : false;
    if (!cat) return toast('Scrivi il nome della categoria');
    okb.disabled = true;
    try {
      const j = o.nuova ? await api('cat_add', { riga:{ tipo:catTipo, categoria:cat, sottocategoria:sub, natura, consumo } })
        : await api('cat_update', { da:{ tipo:catTipo, categoria:o.categoria, sottocategoria:o.sottocategoria }, a:{ sottocategoria:sub, natura, consumo } });
      await dopoCat(j); apriCategoria(cat);
    } catch (e) { okb.disabled = false; toast('Errore: ' + e.message, 4000); }
  };
}
function catRinominaTutta(nome) {
  sheet(`<div class="wz-top"><button class="icon-btn" id="cat-back" aria-label="Indietro">${svgIcon('arrow_back',22)}</button><span></span><span style="width:40px"></span></div>
    <h2 class="wz-h">Rinomina ${esc(nome)}</h2>
    <label>Nuovo nome</label><input id="c-cat" maxlength="60" autocomplete="off" value="${esc(nome)}">
    <p class="muted small" style="margin:8px 2px 0">Cambia anche nei ${usoCat(catTipo, nome, null)} movimenti che la usano. L'icona torna quella generica.</p>
    <div class="btns"><button class="btn" id="c-ok">Rinomina</button></div>`);
  $('#cat-back').onclick = () => apriCategoria(nome);
  $('#c-ok').onclick = async () => { const nuovo = $('#c-cat').value.trim(); if (!nuovo || nuovo === nome) return apriCategoria(nome);
    $('#c-ok').disabled = true;
    try { await dopoCat(await api('cat_update', { da:{ tipo:catTipo, categoria:nome, sottocategoria:null }, a:{ categoria:nuovo } })); apriCategoria(nuovo); }
    catch (e) { $('#c-ok').disabled = false; toast('Errore: ' + e.message, 4000); } };
}
function catEliminaForm(cat, sub) {
  const n = usoCat(catTipo, cat, sub), tutta = sub === null;
  const dest = S.categorie.filter(c => c.tipo === catTipo && !(c.categoria === cat && (tutta || String(c.sottocategoria || '') === sub)));
  const lab = c => c.categoria + (c.sottocategoria ? ' › ' + c.sottocategoria : '');
  sheet(`<div class="wz-top"><button class="icon-btn" id="cat-back" aria-label="Indietro">${svgIcon('arrow_back',22)}</button><span></span><span style="width:40px"></span></div>
    <h2 class="wz-h">Elimina ${esc(tutta ? cat : cat + ' › ' + (sub || '(senza sottocategoria)'))}</h2>
    ${n ? `<p class="muted small" style="margin:-6px 2px 10px">È usata da ${n} movimenti: scegli dove spostarli.</p>
      <label>Sposta i movimenti in</label><select id="c-dest"><option value="">Scegli…</option>${dest.map((c,i) => `<option value="${i}">${esc(lab(c))}</option>`).join('')}</select>`
      : '<p class="muted small" style="margin:-6px 2px 10px">Nessun movimento la usa.</p>'}
    <div class="btns"><button class="btn danger" id="c-ok">Elimina</button></div>`);
  $('#cat-back').onclick = () => tutta ? apriCategoria(cat) : catForm({ categoria:cat, sottocategoria:sub });
  $('#c-ok').onclick = async () => {
    let sposta;
    if (n) { const v = $('#c-dest').value; if (v === '') return toast('Scegli dove spostare i movimenti'); const d = dest[+v]; sposta = { categoria:d.categoria, sottocategoria:String(d.sottocategoria || '') }; }
    $('#c-ok').disabled = true;
    try { await dopoCat(await api('cat_del', { da:{ tipo:catTipo, categoria:cat, sottocategoria:sub }, sposta }));
      if (!tutta && S.categorie.some(c => c.tipo === catTipo && c.categoria === cat)) apriCategoria(cat); else apriCategorie(); }
    catch (e) { $('#c-ok').disabled = false; toast('Errore: ' + e.message, 4000); }
  };
}
async function dopoCat(j) {
  S.categorie = j.categorie;
  if (j.movimenti_aggiornati) { toast(`Aggiornati ${j.movimenti_aggiornati} movimenti`); await caricaDati(); } else { persistiCache(); toast('Salvato ✓'); render(); }
}

/* ---------------- agenda del mese (v1.12) ---------------- */
// Operazioni che il report prevede nel mese. Le spunte si mettono da sole quando l'app vede il movimento,
// altrimenti a mano; finiscono nel foglio "Operazioni" (backend 1.1), che Claude legge per allineare il report.
// Gli importi (bonifico, Assegno Unico, colpi, intervallo del 22) si leggono dal foglio Config (parNum); la logica degli eventi
// e le una tantum restano qui e vanno cambiate insieme al report (sezioni 5.2, 6.2, 7.1, 7.2, azioni 10).
const AGENDA_DAL = '2026-12';
const LS_OPS = 'ts_ops';
const bonificoMps = () => parNum('bonifico_mps', 400);           // decisione 42 (05/12/2026)
const auuAtteso = () => parNum('assegno_unico_atteso', 264.75); // Assegno Unico dal 17/11/2026
const COLPO_DIC = { 2026: 2000 };  // colpo di dicembre: 2026 decisione 21/43, dal 2027 regola base 2.300 €
const BBVA_13A = { 2026: 500 };    // dalla 13ª a BBVA (solo 2026, decisione 21)
const BBVA_MESE_DAL = '2027-01';   // versamento su BBVA deciso mese per mese, senza automatismo (decisione 46, 17/12/2026)
const bbvaRif = () => parNum('bbva_riferimento', 208);          // cifra di riferimento della riga BBVA (5.3)
const colpoGiu = () => parNum('colpo_giugno', 4500);             // giugno: 2.500 € dalla 14ª + 2.000 € dal 730 (4.1, decisione 22)
// Agos si chiude a 05/2028 e il mutuo MPS a 05/2030 (sezione 3, con lo svuotamento da luglio 2027)
const prestitoDi = (y, mm) => y * 100 + mm < 202806 ? 'Agos' : y * 100 + mm < 203006 ? 'mutuo MPS' : null;
function colpoDelMese(y, mm) {
  const prestito = prestitoDi(y, mm); if (!prestito || (mm !== 12 && mm !== 6)) return null;
  return mm === 12
    ? { tipo:'13a', nome:'13ª', importo: COLPO_DIC[y] || parNum('colpo_dicembre', 2300), dal:22, bbva: BBVA_13A[y] || 0, prestito,
        resto: y === 2026 ? 'Vacanze e Regali' : 'Casa & Respiro', entro:'entro il 31/12' }
    : { tipo:'14a', nome:'14ª e del 730', importo: colpoGiu(), dal:12, bbva:0, prestito, resto:'Casa & Respiro', entro:'entro fine giugno' };
}
const estinzione = mk => movMese(mk).find(m => m.tipo === 'spesa' && m.conto === 'MPS' && m.categoria === 'Finanziamenti / Debiti' && /agos|mutuo|estinz/i.test(m.nota || '') && m.importo >= 1000);
function passiColpo(v, mk, c) {
  const g = c.tipo === '13a' ? 22 : 15, k = c.tipo;
  if (c.tipo === '13a') {
    const sab = stipendio(mk, 'MPS', 22), jon = stipendio(mk, 'Revolut Cointestato', 22);
    v({ key:'13a-importi', g, icon:'payments', titolo:'Segna le 13ª nette di entrambi', quando:'il 22, dai cedolini',
        auto: sab && jon ? `Sabri ${eur(sab.importo)} · Jonathan ${eur(jon.importo)}` : null, dett: sab || jon ? `Registrata: ${sab ? 'Sabri ' + eur(sab.importo) : ''}${jon ? ' Jonathan ' + eur(jon.importo) : ''}` : 'Come entrata "Stipendio netto" con data del 22' });
    if (c.bbva) { const b = trasf(mk, 'Revolut Cointestato', 'Esterno', 22).find(m => Math.abs(m.importo - c.bbva) < 1);
      v({ key:'13a-bbva', g, icon:'shield', titolo:`${eur(c.bbva)} dalla 13ª a BBVA`, quando:'il 22, dal cointestato', auto: b ? `il ${giornoDi(b)}` : null,
          azione:{ label:'Registra', prefill:{ tipo:'trasferimento', importoTxt:String(c.bbva), conto:'Revolut Cointestato', conto_dest:'Esterno', nota:'13ª a BBVA (fondo emergenza)' } } }); }
    const aMps = trasf(mk, 'Revolut Cointestato', 'MPS', 22)[0], quota = sab ? r2(Math.max(0, c.importo - sab.importo)) : null;
    v({ key:'13a-mps', g, icon:'swap_horiz', titolo:`A MPS quanto manca per ${eur(c.importo)}`, quando:'il 22, dal cointestato',
        dett: quota !== null ? `${eur(c.importo)} − 13ª di Sabri = ${eur(quota)}` : `${eur(c.importo)} meno la 13ª di Sabri (prima segnala)`, auto: aMps ? `${eur(aMps.importo)} il ${giornoDi(aMps)}` : null,
        azione: quota ? { label:'Registra', prefill:{ tipo:'trasferimento', importoTxt:String(quota), conto:'Revolut Cointestato', conto_dest:'MPS', nota:`Quota 13ª per estinzione ${c.prestito}` } } : null });
  } else {
    v({ key:'14a-importi', g, icon:'payments', titolo:'14ª e rimborso 730: controlla le buste paga', quando:'con gli stipendi di giugno (12-15)',
        dett:'Nella busta di Sabri arrivano 14ª e 730, in quella di Jonathan la 14ª: annota la quota extra di ciascuno', manuale:true });
    const aMps = trasf(mk, 'Revolut Cointestato', 'MPS', 12).find(m => Math.abs(m.importo - bonificoMps()) > 1);
    v({ key:'14a-mps', g, icon:'swap_horiz', titolo:`A MPS quanto manca per ${eur(c.importo)}`, quando:"appena arriva la 14ª di Jonathan, prima dell'avanzo del 16",
        dett:`${eur(c.importo)} meno la parte extra della busta di Sabri (14ª + 730)`, auto: aMps ? `${eur(aMps.importo)} il ${giornoDi(aMps)}` : null,
        azione:{ label:'Registra', prefill:{ tipo:'trasferimento', importoTxt:'', conto:'Revolut Cointestato', conto_dest:'MPS', nota:`Quota 14ª per estinzione ${c.prestito}` } } });
  }
  const reintFatto = movMese(mk).some(m => tagsDi(m).some(t => t.startsWith('reint:'))), apert = anticipiAperti();
  if (reintFatto || apert.length) v({ key:`${k}-reintegro`, g, icon:'redeem', titolo:'Reintegra gli anticipi su Casa & Respiro', quando:'card "Da reintegrare"',
      dett: apert.length ? `${eur(r2(apert.reduce((t,m) => t + m.residuo, 0)))} da reintegrare` : '', auto: !apert.length && reintFatto ? 'fatto' : null });
  const est = estinzione(mk);
  v({ key: k === '13a' ? 'agos-estinzione' : 'colpo-giu-estinzione', g, icon:'account_balance', titolo:`Estinzione parziale ${c.prestito} ${eur(c.importo)} da MPS`, quando:`appena MPS ha i soldi, ${c.entro}`, auto: est ? `${eur(est.importo)} il ${giornoDi(est)}` : null,
      azione:{ label:'Registra', prefill:{ tipo:'spesa', importoTxt:String(c.importo), conto:'MPS', categoria:'Finanziamenti / Debiti', sottocategoria:'', nota:`${c.prestito} estinzione parziale`, catScelta:true, contoScelto:true } } });
  v({ key: k === '13a' ? 'agos-condizioni' : 'colpo-giu-condizioni', g, icon:'edit_calendar', titolo:`${c.prestito[0].toUpperCase() + c.prestito.slice(1)}: riduzione della durata e rimborso dei costi`, quando:"insieme all'estinzione", dett:'Chiedi esplicitamente la riduzione della durata (non della rata) e il rimborso pro quota dei costi', manuale:true });
  // il resto: riconosciuto dal tag; su Vacanze e Regali basta il trasferimento (su Casa & Respiro si confonderebbe con l'avanzo)
  const tagR = `ric:resto-${k}:${mk}`;
  const res = movMese(mk).find(m => tagsDi(m).includes(tagR)) || (c.resto !== 'Casa & Respiro' ? trasf(mk, 'Revolut Cointestato', c.resto, c.dal)[0] : null);
  v({ key: k === '13a' ? '13a-regali' : '14a-resto', g, icon:'redeem', titolo:`Il resto della ${c.nome} su ${c.resto}`, quando:'dopo gli altri passi (decisione 13)',
      auto: res ? `${eur(res.importo)} il ${giornoDi(res)}` : null,
      azione:{ label:'Registra', prefill:{ tipo:'trasferimento', importoTxt:'', conto:'Revolut Cointestato', conto_dest:c.resto, nota:`Resto ${c.nome.split(' ')[0]}`, tag:tagR } } });
}
const getOpsLoc = () => { try { return JSON.parse(localStorage.getItem(LS_OPS)) || {}; } catch { return {}; } };
const opsServer = () => Array.isArray(S.operazioni);
function opRegistrata(id) {
  if (opsServer()) { const o = S.operazioni.find(x => x.id === id); if (o) return o; }
  return getOpsLoc()[id] || null;
}
const movMese = mk => tuttiMov().filter(m => meseKey(m.data) === mk);
const giornoDi = m => +m.data.slice(8,10);
const trasf = (mk, da, a, dal = 1) => movMese(mk).filter(m => m.tipo === 'trasferimento' && m.conto === da && m.conto_dest === a && giornoDi(m) >= dal);
function stipendio(mk, conto, dal = 1) { return movMese(mk).find(m => m.tipo === 'entrata' && m.conto === conto && m.sottocategoria === 'Stipendio netto' && giornoDi(m) >= dal); }

function vociAgenda(mk) {
  const [y, mm] = mk.split('-').map(Number), s = saldi(), out = [];
  const v = (o) => out.push(o);
  const g16ok = !RICORRENTI.some(r => r.gruppo === '16' && mk >= r.dal && !confermato(r, mk));
  // stipendio di Sabri → bonifico manuale verso Revolut
  const bon = trasf(mk, 'MPS', 'Revolut Cointestato', 8).find(m => m.importo >= 300 && m.importo <= 700);
  v({ key:'bonifico-mps', g:12, icon:'swap_horiz', titolo:`Bonifico ${bonificoMps()} € da MPS al cointestato`,
      quando:'appena arriva lo stipendio di Sabri (12-13)', auto: bon ? `${eur(bon.importo)} il ${giornoDi(bon)}` : null,
      azione:{ label:'Registra', prefill:{ tipo:'trasferimento', importoTxt:String(bonificoMps()), conto:'MPS', conto_dest:'Revolut Cointestato', nota:'Bonifico stipendio Sabri' } } });
  if ([3,6,9,12].includes(mm)) {
    const acq = movMese(mk).find(m => m.tipo === 'spesa' && m.conto === 'MPS' && m.categoria === 'Utenze' && m.sottocategoria === 'Acqua');
    v({ key:'acqua', g:12, icon:'receipt_long', titolo:'Bolletta dell\'acqua (circa 70 €, da MPS)', quando:'tra lo stipendio di Sabri e il 21',
        auto: acq ? `${eur(acq.importo)} il ${giornoDi(acq)}` : null,
        azione:{ label:'Registra', prefill:{ tipo:'spesa', importoTxt:'70', conto:'MPS', categoria:'Utenze', sottocategoria:'Acqua', nota:'Acqua', catScelta:true, contoScelto:true } } });
  }
  v({ key:'spostamenti-16', g:16, icon:'savings', titolo:'Spostamenti automatici del 16', quando:'il 16, conferma la card "Da confermare"', auto: g16ok ? 'confermati' : null });
  // BBVA: nessun automatismo, Jonathan decide quanto versare ogni mese (decisione 46). Si riconosce da un trasferimento verso Esterno con "BBVA" nella nota
  if (mk >= BBVA_MESE_DAL) {
    const vb = movMese(mk).filter(m => m.tipo === 'trasferimento' && m.conto_dest === 'Esterno' && /bbva/i.test(m.nota || '') && giornoDi(m) >= 16);
    v({ key:'bbva-mese', g:16, icon:'shield', titolo:'BBVA: quanto versi questo mese?', quando:`dal 16 · riferimento ${eur(bbvaRif())}`,
        dett:'Se non versi niente, spunta a mano: la cifra resta sul cointestato e finisce nell\'avanzo',
        auto: vb.length ? `${eur(r2(vb.reduce((t, m) => t + m.importo, 0)))} il ${giornoDi(vb[0])}` : null,
        azione:{ label:'Registra', prefill:{ tipo:'trasferimento', importoTxt:'', conto:'Revolut Cointestato', conto_dest:'Esterno', nota:'Versamento su BBVA (fondo emergenza)' } } });
  }
  // avanzo del ciclo
  const avMov = movMese(mk).find(m => tagsDi(m).includes(`ric:avanzo:${mk}`))
    || trasf(mk, 'Revolut Cointestato', 'Casa & Respiro', 16).find(m => giornoDi(m) <= 17 && Math.abs(m.importo - 200) > 0.005);
  const av = r2(s['Revolut Cointestato'] - 700);
  v({ key:'avanzo', g:16, icon:'savings', titolo:'Avanzo su Casa & Respiro', quando: mm === 6 ? 'il 16, dopo gli spostamenti e dopo aver spostato la 14ª di Jonathan (6.2)' : 'il 16, come prima operazione, dopo gli spostamenti',
      dett: g16ok && !avMov ? (av > 0 ? `Saldo cointestato − 700 € = ${eur(av)}` : `Saldo sotto 700 € (${eur(av)}): niente da spostare, spunta a mano`) : 'Saldo del cointestato − 700 €',
      auto: avMov ? `${eur(avMov.importo)} il ${giornoDi(avMov)}` : null, manuale: g16ok && av <= 0,
      azione: g16ok && av > 0 ? { label:'Registra', prefill:{ tipo:'trasferimento', importoTxt:String(av), conto:'Revolut Cointestato', conto_dest:'Casa & Respiro', nota:'Avanzo del ciclo', tag:`ric:avanzo:${mk}` } } : null });
  const conti = contiReali().map(c => c.nome), nv = conti.filter(n => verificato(n, mk)).length;
  v({ key:'verifica-saldi', g:16, icon:'check', titolo:'Verifica dei saldi con la banca', quando:'dal 16, card "Verifica saldi"', dett:`${nv}/${conti.length} conti`, auto: nv === conti.length ? 'tutti verificati' : null });
  const auu = movMese(mk).find(m => m.tipo === 'entrata' && m.conto === 'MPS' && m.sottocategoria === 'Assegno unico');
  v({ key:'assegno-unico', g:17, icon:'payments', titolo:'Assegno Unico: controlla l\'importo', quando:`tra il 17 e il 21 · atteso ${eur(auuAtteso())}`,
      dett: auu && Math.abs(auu.importo - auuAtteso()) > 0.5 ? `Arrivati ${eur(auu.importo)}: diverso dall'atteso, è un dato per l'azione 18` : '',
      auto: auu ? `${eur(auu.importo)} il ${giornoDi(auu)}` : null });
  // mensilità extra e colpi (4.1, 7.2): 13ª a dicembre, 14ª + rimborso 730 a giugno
  const cx = colpoDelMese(y, mm);
  if (cx) passiColpo(v, mk, cx);
  // controllo del 22 (dopo l'eventuale colpo)
  const [lo, hi] = intervallo22(mk), integ = movMese(mk).find(m => tagsDi(m).includes(`ric:integra22:${mk}`));
  const oggi = nowStr().slice(0,7) === mk ? +nowStr().slice(8,10) : 31;
  // nei mesi del colpo i soldi passano da MPS: finché l'estinzione non è registrata non contano nel controllo
  const colpoInCorso = !!cx && !estinzione(mk);
  const fondiColpo = !colpoInCorso || mm !== 12 ? 0 : Math.min(cx.importo,
    ((stipendio(mk, 'MPS', 22) || {}).importo || 0) + trasf(mk, 'Revolut Cointestato', 'MPS', 22).reduce((t,m) => t + +m.importo, 0));
  const mps = r2(s['MPS'] - fondiColpo);
  // a giugno la parte extra della busta di Sabri non si separa dallo stipendio: prima il colpo, poi il controllo
  const attesa = colpoInCorso && (mm !== 12 || !stipendio(mk, 'MPS', 22));
  const da22 = oggi >= 22;
  v({ key:'controllo-22', g:22, icon:'account_balance', titolo:'Controllo del 22 su MPS', quando:`il 22 · intervallo ${lo}-${hi} € (+70 € se l'acqua del trimestre non è pagata)`,
      dett: !da22 ? (cx ? `Dopo l'estinzione ${cx.prestito}` : '') : attesa ? `Prima registra l'estinzione ${cx.prestito}: il saldo MPS contiene ancora i soldi del colpo` : `MPS ${fondiColpo ? 'senza i ' + eur(r2(fondiColpo)) + ' per ' + cx.prestito : 'oggi'} ${eur(mps)}${mps < lo ? ` · sotto: integra ${eur(r2(hi - mps))} da Casa & Respiro` : mps > hi ? ' · sopra: nessuna azione' : ' · dentro: nessuna azione'}`,
      auto: integ ? `integrati ${eur(integ.importo)}` : null, manuale:true,
      azione: da22 && !attesa && mps < lo ? { label:'Integra', prefill:{ tipo:'trasferimento', importoTxt:String(r2(hi - mps)), conto:'Casa & Respiro', conto_dest:'MPS', nota:'Integrazione controllo del 22', tag:`ric:integra22:${mk}` } } : null });
  // una tantum dal report (azioni aperte con scadenza nel mese)
  (UNA_TANTUM[mk] || []).concat(eventiAnnuali(y, mm)).forEach(o => v({ ...o, auto: o.trova ? o.trova(mk) : null, manuale: !o.trova || o.manuale }));
  return out.map(o => ({ ...o, id:`${mk}:${o.key}`, reg: opRegistrata(`${mk}:${o.key}`) }))
    .map(o => ({ ...o, fatta: !!(o.auto || (o.reg && o.reg.stato === 'fatto' && o.reg.origine !== 'auto')) }))
    .sort((a,b) => a.g - b.g);
}
// eventi che il report (7.2) ripete ogni anno, più quelli datati una volta sola; si spuntano a mano se non c'è un movimento da riconoscere
function eventiAnnuali(y, mm) {
  const out = [], e = o => out.push(o), ym = y * 100 + mm;
  if (mm === 1) {
    e({ key:'revisione-gennaio', g:10, icon:'edit_calendar', titolo:'Revisione di 30 minuti insieme', quando:'a gennaio (7.2)', dett:'Pocket e inflazione, rinnovo ISEE, tetto BBVA (circa 3 mesi di uscite)' });
    e({ key:'allianz-salute', g:12, icon:'shield', titolo:'Allianz ULTRA Salute: rinnovo del 29 gennaio', quando:'decidi entro il 14 (disdetta almeno 15 giorni prima)', dett:'Se cambia la rata, aggiorna l\'intervallo del 22 e la voce ricorrente' });
  }
  if (mm === 2) {
    e({ key:'rc-auto', g:1, icon:'directions_car', titolo:'RC auto di Sabri: rinnovo e prima rata semestrale (circa 474 €)', quando:'a febbraio, dal Pocket Scadenze',
        trova: mk => { const b = movMese(mk).find(m => m.tipo === 'spesa' && m.conto === 'Scadenze' && /rc|assicuraz|rca/i.test(m.nota || '')); return b ? `${eur(b.importo)} il ${giornoDi(b)}` : null; } });
    if (y === 2027) e({ key:'ricalibrazione', g:16, icon:'tune', titolo:'Ricalibrazione dei Pocket con tre cicli completi', quando:'dopo il 15 febbraio (azione 36, decisione 27)', dett:'Chiedimela: la faccio sui dati di Spiccioli' });
  }
  if (mm === 5) {
    e({ key:'730-controlli', g:15, icon:'receipt_long', titolo:'730 di Sabri: detrazioni da controllare', quando:'maggio-giugno (azione 25, abitudine 9)', dett:'Donazioni a MSF detratte; mensa solo per la parte non rimborsata dal welfare' });
    e({ key:'condizionatori', g:25, icon:'bolt', titolo:'Regole per i condizionatori prima dell\'estate', quando:'fine maggio (abitudine 26)' });
  }
  if (mm === 8) e({ key:'picco-scadenze', g:1, icon:'savings', titolo:'Picco di Scadenze: RC auto, TARI e GRES (circa 1.000 €)', quando:'ad agosto (sezione 13)', dett:'Controlla che il Pocket Scadenze copra tutto; se non basta, è un dato per la revisione' });
  if (ym === 202709) e({ key:'auu-settembre', g:16, icon:'payments', titolo:'Assegno Unico più basso di circa 70 €', quando:'da settembre 2027 (7.2)', dett:'Togli la differenza dalla riga BBVA degli automatismi del 16 e aggiorna l\'importo atteso in Spiccioli' });
  if (mm === 11) e({ key:'welfare', g:15, icon:'work', titolo:'Usa tutto il credito welfare residuo', quando:'entro dicembre (abitudine 29)', dett:'Rimborsando la mensa pagata nello stesso anno' });
  if (ym >= 202707 && [1,4,7,10].includes(mm)) e({ key:'svuotamento-bbva', g:20, icon:'account_balance', titolo:'BBVA oltre 8.500 €: l\'eccedenza va sui prestiti', quando:'ogni trimestre da luglio 2027 (decisione sul tetto BBVA)', dett:`Prima ${prestitoDi(y, mm) || 'i prestiti'}` });
  if (ym === 203012) e({ key:'polizza-salute-2030', g:10, icon:'shield', titolo:'Controllo rapido della polizza salute', quando:'dicembre 2030 (7.2)', dett:'Rifai il confronto solo se nel frattempo non ci sono state nuove diagnosi' });
  return out;
}
const UNA_TANTUM = {
  '2026-12': [
    { key:'azione-42', g:1, icon:'work', titolo:'Paghe Quanture: reddito 2026 e versamento a Fon.Te', quando:'entro metà dicembre (azione 42)', dett:'Reddito di lavoro dipendente 2026 previsto e possibilità di un versamento straordinario sulla busta di dicembre' },
    { key:'bollo-sabri', g:1, icon:'directions_car', titolo:'Bollo dell\'auto di Sabri (circa 297 €)', quando:'a dicembre, dal Pocket Scadenze',
      trova: mk => { const b = movMese(mk).find(m => m.tipo === 'spesa' && m.conto === 'Scadenze' && (/bollo/i.test(m.nota || '') || m.sottocategoria === 'Bolli')); return b ? `${eur(b.importo)} il ${giornoDi(b)}` : null; },
      prefill:null },
    { key:'cashew', g:16, icon:'sync', titolo:'Fine del doppio inserimento su Cashew', quando:'dal 16/12' },
    { key:'azione-43', g:20, icon:'bolt', titolo:'Conferma della rata luce NeN', quando:'quando arriva (azione 43)', dett:'Comunica l\'importo: si aggiornano l\'intervallo del 22 e la voce ricorrente' },
    { key:'azione-6', g:28, icon:'shield', titolo:'Coperture vita: pagina di polizza Allianz e capitale Turtleneck', quando:'entro dicembre (azione 6)' }
  ]
};

function cardAgenda() {
  const mk = nowStr().slice(0,7); if (mk < AGENDA_DAL) return '';
  const voci = vociAgenda(mk), gg = +nowStr().slice(8,10);
  sincronizzaAuto(voci);
  const aperte = voci.filter(o => !o.fatta), fatte = voci.filter(o => o.fatta);
  // in vista solo quello che tocca da oggi in poi entro 3 giorni; il resto del mese sta chiuso sotto "Più avanti"
  const ora = aperte.filter(o => o.g <= gg + 3), dopo = aperte.filter(o => o.g > gg + 3);
  const meseNome = new Date().toLocaleDateString('it-IT',{month:'long'});
  const riga = o => {
    const futura = !o.fatta && o.g > gg;
    const stato = o.fatta ? `<span class="ctl-ic ok">${svgIcon('check',20)}</span>` : `<span class="ctl-ic ${futura ? '' : 'warn'}">${svgIcon(o.icon,20)}</span>`;
    const sotto = o.fatta ? (o.auto || (o.reg && ('spuntata' + (o.reg.data ? ' il ' + String(o.reg.data).slice(8,10) + '/' + String(o.reg.data).slice(5,7) : '')))) : [o.quando, o.dett].filter(Boolean).join(' · ');
    const btnAz = !o.fatta && o.azione ? `<button class="btn mini" data-ag-az="${esc(o.key)}">${esc(o.azione.label)}</button>` : '';
    const puoSpuntare = !o.auto;
    const btnTick = o.fatta ? (!o.auto ? `<button class="icon-btn sm ag-undo" data-ag-undo="${esc(o.id)}" aria-label="Togli la spunta">${svgIcon('close',18)}</button>` : '')
      : puoSpuntare ? `<button class="icon-btn sm ok" data-ag-ok="${esc(o.key)}" aria-label="Fatto">${svgIcon('check',18)}</button>` : '';
    return `<div class="ctl ag ${o.fatta ? 'ag-done' : ''} ${futura ? 'ag-fut' : ''}">${stato}<div class="bd"><div class="t1">${esc(o.titolo)}</div><div class="t2">${esc(sotto)}</div></div>${btnAz}${btnTick}</div>`;
  };
  return `<div class="sec-h"><h2>Da fare ${/^[aeiou]/.test(meseNome) ? 'ad' : 'a'} ${meseNome}</h2><span class="muted small">${fatte.length}/${voci.length}</span></div>
  <div class="card list">${ora.map(riga).join('') || `<div class="ctl"><div class="bd"><div class="t1">${dopo.length ? 'Niente da fare oggi' : 'Tutto fatto per questo mese'}</div>${dopo.length ? `<div class="t2">Prossima: ${esc(dopo[0].titolo)} (dal ${dopo[0].g})</div>` : ''}</div></div>`}
  ${dopo.length ? `<details class="ag-fatte"><summary class="muted small">Più avanti nel mese (${dopo.length})</summary>${dopo.map(riga).join('')}</details>` : ''}
  ${fatte.length ? `<details class="ag-fatte"><summary class="muted small">Fatte (${fatte.length})</summary>${fatte.map(riga).join('')}</details>` : ''}</div>
  ${opsServer() ? '' : '<p class="muted small" style="margin:4px 8px 0">Le spunte restano su questo telefono finché non aggiorni il backend del foglio (versione 1.2).</p>'}`;
}
let opsInVolo = new Set();
async function scriviOp(op) {
  if (opsServer()) {
    try { const j = await api('op_set', { op }); S.operazioni = S.operazioni.filter(x => x.id !== op.id).concat(j.op); persistiCache(); return true; }
    catch (e) { if (e.server) toast('Spunta non salvata: ' + e.message, 4000); }
  }
  const l = getOpsLoc(); l[op.id] = op; localStorage.setItem(LS_OPS, JSON.stringify(l)); return false;
}
function sincronizzaAuto(voci) {
  if (!opsServer()) return;
  voci.forEach(o => {
    if (opsInVolo.has(o.id)) return;
    if (o.auto && !(o.reg && o.reg.stato === 'fatto')) {
      opsInVolo.add(o.id);
      scriviOp({ id:o.id, mese:o.id.slice(0,7), titolo:o.titolo, stato:'fatto', data:nowStr(), origine:'auto', nota:o.auto }).finally(() => opsInVolo.delete(o.id));
    } else if (!o.auto && o.reg && o.reg.origine === 'auto' && S.operazioni.some(x => x.id === o.id)) {
      // il movimento che l'aveva spuntata non c'è più (cancellato o modificato): la spunta automatica si toglie
      opsInVolo.add(o.id);
      api('op_del', { id:o.id }).then(() => { S.operazioni = S.operazioni.filter(x => x.id !== o.id); persistiCache(); }).catch(() => {}).finally(() => opsInVolo.delete(o.id));
    }
  });
}
async function svuotaOpsLocali() {
  if (!opsServer()) return;
  const l = getOpsLoc(), ids = Object.keys(l); if (!ids.length) return;
  for (const id of ids) { try { const j = await api('op_set', { op: l[id] }); S.operazioni = S.operazioni.filter(x => x.id !== id).concat(j.op); delete l[id]; } catch (e) { if (e.server) delete l[id]; } }
  localStorage.setItem(LS_OPS, JSON.stringify(l));
}
function bindAgenda() {
  const mk = nowStr().slice(0,7); if (mk < AGENDA_DAL) return;
  const voci = vociAgenda(mk), trova = k => voci.find(o => o.key === k);
  document.querySelectorAll('[data-ag-az]').forEach(b => b.onclick = () => { const o = trova(b.dataset.agAz); apriForm(null); Object.assign(F, { ...o.azione.prefill, importoTxt:String(o.azione.prefill.importoTxt || '').replace('.',','), step: o.azione.prefill.importoTxt ? 'riepilogo' : 'importo' }); renderForm(); });
  document.querySelectorAll('[data-ag-ok]').forEach(b => b.onclick = async () => { const o = trova(b.dataset.agOk); b.disabled = true;
    const ok = await scriviOp({ id:o.id, mese:mk, titolo:o.titolo, stato:'fatto', data:nowStr(), origine:'manuale', nota:'' });
    toast(ok ? 'Spuntata ✓' : 'Spuntata sul telefono'); render(); });
  document.querySelectorAll('[data-ag-undo]').forEach(b => b.onclick = async () => { const id = b.dataset.agUndo; b.disabled = true;
    const l = getOpsLoc(); if (l[id]) { delete l[id]; localStorage.setItem(LS_OPS, JSON.stringify(l)); }
    if (opsServer() && S.operazioni.some(x => x.id === id)) { try { await api('op_del', { id }); S.operazioni = S.operazioni.filter(x => x.id !== id); persistiCache(); } catch (e) { toast('Errore: ' + e.message, 4000); } }
    render(); });
}

// budget settimanale della vita quotidiana (regola 6.2)
function lunedi(d) { const x = new Date(d); x.setHours(0,0,0,0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
function movVita(da, a) {
  const s0 = nowStr(da).slice(0,10), s1 = nowStr(a).slice(0,10);
  return tuttiMov().filter(m => m.tipo === 'spesa' && m.conto === VITA.conto && !VITA.escludiCat.includes(m.categoria) && !isOrdineOnline(m)
    && !tagsDi(m).some(t => /^ric:a16-/.test(t) || t === 'da rimborsare') && m.data.slice(0,10) >= s0 && m.data.slice(0,10) < s1);
}
const spesaVita = (da, a) => r2(movVita(da, a).reduce((t,m) => t + +m.importo, 0));
function settimana() {
  const l0 = lunedi(new Date()), l1 = new Date(l0), lm1 = new Date(l0), lm2 = new Date(l0);
  l1.setDate(l1.getDate() + 7); lm1.setDate(lm1.getDate() - 7); lm2.setDate(lm2.getDate() - 14);
  const valida = d => nowStr(d).slice(0,10) >= VITA.dal;
  const over1 = valida(lm1) ? Math.max(0, spesaVita(lm1, l0) - VITA.budget) : 0, over2 = valida(lm2) ? Math.max(0, spesaVita(lm2, lm1) - VITA.budget) : 0;
  const recupero = r2((over1 > 80 ? over1 / 2 : over1) + (over2 > 80 ? over2 / 2 : 0));
  const budget = r2(VITA.budget - recupero), speso = spesaVita(l0, l1);
  return { budget, speso, resto: r2(budget - speso), recupero, da: l0, a: l1 };
}
function cardSettimana() {
  const w = settimana(), pct = w.budget > 0 ? Math.min(100, w.speso / w.budget * 100) : 100;
  const col = w.resto < 0 ? 'var(--neg)' : pct > 80 ? 'var(--warn)' : 'var(--pos)';
  return `<button class="card week" id="week"><div class="row"><div><div class="muted small">Vita quotidiana · settimana</div>
    <div class="week-v">${eur(w.speso)} <span class="muted">di ${eur(w.budget)}</span></div></div>
    <div class="week-r" style="color:${col}">${w.resto >= 0 ? 'restano' : 'sforati'}<b>${eur(Math.abs(w.resto))}</b></div></div>
    <div class="barwrap big"><div class="bar" style="width:${pct.toFixed(1)}%;background:${col}"></div></div>
    ${w.recupero ? `<div class="muted small" style="margin-top:6px">Budget ridotto di ${eur(w.recupero)} per recuperare le settimane precedenti</div>` : ''}</button>`;
}

// ordini di spesa online nel mese contabile (dal 15 al 14, come il profilo della spesa)
function meseOnline() {
  const d = new Date(); const ini = new Date(d.getFullYear(), d.getMonth() - (d.getDate() < ONLINE.giornoInizio ? 1 : 0), ONLINE.giornoInizio);
  const fin = new Date(ini.getFullYear(), ini.getMonth() + 1, ONLINE.giornoInizio);
  const s0 = nowStr(ini).slice(0,10), s1 = nowStr(fin).slice(0,10);
  const ordini = tuttiMov().filter(m => isOrdineOnline(m) && m.data.slice(0,10) >= s0 && m.data.slice(0,10) < s1).sort((x,y) => x.data.localeCompare(y.data));
  const speso = r2(ordini.reduce((t,m) => t + +m.importo, 0));
  return { ordini, speso, resto: r2(ONLINE.budget - speso), ini, fin };
}
function cardOnline() {
  const o = meseOnline(), pct = Math.min(100, o.speso / ONLINE.budget * 100);
  const col = o.resto < 0 ? 'var(--neg)' : pct > 85 ? 'var(--warn)' : 'var(--pos)';
  const f = d => d.toLocaleDateString('it-IT', { day:'numeric', month:'short' }), fine = new Date(o.fin); fine.setDate(fine.getDate() - 1);
  return `<div class="card week"><div class="row"><div><div class="muted small">Spesa online · ${f(o.ini)} – ${f(fine)}</div>
    <div class="week-v">${eur(o.speso)} <span class="muted">di ${eur(ONLINE.budget)}</span></div></div>
    <div class="week-r" style="color:${col}">${o.resto >= 0 ? 'restano' : 'sforati'}<b>${eur(Math.abs(o.resto))}</b></div></div>
    <div class="barwrap big"><div class="bar" style="width:${pct.toFixed(1)}%;background:${col}"></div></div>
    <div class="muted small" style="margin-top:6px">${o.ordini.length ? o.ordini.map(m => `${parseD(m.data).toLocaleDateString('it-IT',{day:'numeric',month:'short'})}: ${eur(m.importo)}`).join(' · ') : 'Nessun ordine in questo mese'}</div></div>`;
}

function apriSettimana() {
  const w = settimana(), movs = movVita(w.da, w.a).sort((x,y) => y.data.localeCompare(x.data));
  const fine = new Date(w.a); fine.setDate(fine.getDate() - 1);
  const f = d => d.toLocaleDateString('it-IT', { day:'numeric', month:'short' });
  sheet(`<h2 class="wz-h">Vita quotidiana</h2>
    <p class="muted" style="margin-top:-6px">${f(w.da)} – ${f(fine)} · ${movs.length} spes${movs.length===1?'a':'e'} · ${eur(w.speso)} di ${eur(w.budget)}</p>
    ${movs.length ? listaPerGiorno(movs) : '<p class="muted">Nessuna spesa conteggiata questa settimana.</p>'}
    <p class="muted small" style="margin-top:12px">Contano le spese del Revolut Cointestato. Esclusi: ordini di spesa online (hanno il loro budget), spostamenti del 16, conti personali, PAC, spese da rimborsare e spese registrate sui Pocket.</p>`);
  bindVista();
}

/* ---------------- riepilogo di ieri (v1.7) ---------------- */
// Sostituisce il riepilogo giornaliero pianificato: stessi calcoli, fatti dall'app sui dati già caricati.
// Periodo contabile = dal giorno del primo "Stipendio netto" di ogni mese di calendario.
const RP = { sogliaMPS: 250 };
const isoG = d => nowStr(d).slice(0,10);
const addG = (s, n) => { const d = parseD(s + ' 12:00:00'); d.setDate(d.getDate() + n); return isoG(d); };
const diffG = (a, b) => Math.round((parseD(b + ' 12:00:00') - parseD(a + ' 12:00:00')) / 864e5);
const ggMese = s => parseD(s + ' 12:00:00').toLocaleDateString('it-IT', { day:'numeric', month:'short' });
const isStipendio = m => m.tipo === 'entrata' && m.categoria === 'Reddito' && m.sottocategoria === 'Stipendio netto';
const mediana = a => { const s = a.slice().sort((x,y) => x - y), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k-1] + s[k]) / 2; };

function riepilogo() {
  const dI = new Date(); dI.setDate(dI.getDate() - 1);   // calendario, non -24h (cambio ora legale)
  const ieri = isoG(dI), primaIeri = addG(ieri, -1);
  const movs = tuttiMov(), giorno = m => m.data.slice(0,10);
  // inizi dei periodi
  const perMese = {};
  movs.filter(isStipendio).forEach(m => { const g = giorno(m), k = g.slice(0,7); if (!perMese[k] || g < perMese[k]) perMese[k] = g; });
  const past = Object.values(perMese).sort().filter(g => g <= ieri);
  const S0 = past.length ? past[past.length-1] : ieri.slice(0,8) + '01';
  const P0 = past.length > 1 ? past[past.length-2] : null;
  const N = diffG(S0, ieri) + 1;
  const finestra = (a, b) => {
    let f = 0, v = 0, str = 0; const daily = new Array(diffG(a, b) + 1).fill(0), perCat = {}, varMov = [];
    for (const m of movs) { const g = giorno(m); if (g < a || g > b || !isConsumo(m)) continue;
      if (natura(m) === 'fissa') f += +m.importo; else { v += +m.importo; perCat[m.categoria] = (perCat[m.categoria] || 0) + +m.importo; varMov.push(m); }
      if (tagsDi(m).includes('straordinaria')) str += +m.importo;
      daily[diffG(a, g)] += +m.importo; }
    let c = 0; return { f: r2(f), v: r2(v), str: r2(str), perCat, varMov, cum: daily.map(x => (c += x, r2(c))) };
  };
  const cur = finestra(S0, ieri);
  let prev = { f:0, v:0, str:0, perCat:{}, varMov:[] }, pcum = [], pend = null, fisseDopo = 0;
  if (P0) {
    const fineP = addG(S0, -1);
    pend = addG(P0, N - 1); if (pend > fineP) pend = fineP;
    prev = finestra(P0, pend); pcum = finestra(P0, fineP).cum;
    fisseDopo = r2(movs.filter(m => isConsumo(m) && natura(m) === 'fissa' && giorno(m) > pend && giorno(m) < S0).reduce((a,m) => a + +m.importo, 0));
  }
  // movimenti e saldi
  const movIeri = movs.filter(m => giorno(m) === ieri).sort((a,b) => b.data.localeCompare(a.data));
  const spesi = r2(movIeri.filter(isConsumo).reduce((a,m) => a + +m.importo, 0));
  const s1 = saldi(ieri + ' 23:59:59'), s0 = saldi(primaIeri + ' 23:59:59');
  const reali = contiReali(), nelTot = c => c.nel_totale === true || c.nel_totale === 'TRUE';
  const totale = r2(reali.filter(nelTot).reduce((a,c) => a + s1[c.nome], 0));
  const dTot = r2(totale - reali.filter(nelTot).reduce((a,c) => a + s0[c.nome], 0));
  // avvisi
  const avvisi = [];
  reali.forEach(c => { if (s1[c.nome] < 0) avvisi.push(`Saldo negativo su ${c.nome}: ${eur(s1[c.nome])}`); });
  if ('MPS' in s1 && s1['MPS'] < RP.sogliaMPS) avvisi.push(`MPS sotto il cuscinetto: ${eur(s1['MPS'])} (soglia ${RP.sogliaMPS} €)`);
  const da90 = addG(ieri, -90);
  for (const m of movIeri) {
    if (m.tipo !== 'spesa') continue;
    if (!catInfo(m.categoria, m.sottocategoria, 'spesa')) avvisi.push(`Categoria mancante o sconosciuta: ${eur(+m.importo)} ${m.nota || ''}`.trim());
    // stessa categoria/sottocategoria e stessa nota (es. "Esselunga Online" solo con i suoi ordini, non con i piccoli acquisti)
    const nm = normNota(m.nota);
    const st = movs.filter(x => x !== m && x.tipo === 'spesa' && x.categoria === m.categoria && (x.sottocategoria||'') === (m.sottocategoria||'')
      && normNota(x.nota) === nm && giorno(x) >= da90 && giorno(x) < ieri).map(x => +x.importo);
    if (st.length >= 3 && +m.importo > 3 * mediana(st)) avvisi.push(`Importo insolito: ${eur(+m.importo)} per «${m.nota || m.sottocategoria || m.categoria}» (di solito ${eur(mediana(st))}, mediana 90 gg)`);
  }
  return { ieri, S:S0, P:P0, N, pend, cur, prev, pcum, fisseDopo, movIeri, spesi, s1, s0, reali, totale, dTot, avvisi, evidenza: evidenza(cur, prev, P0) };
}

// Un solo fatto che aiuta a leggere il confronto (regole fisse al posto del commento scritto da Claude).
// Priorità: 1) spese straordinarie  2) categoria che spiega la differenza delle variabili  3) singola spesa che pesa sulle variabili.
const pct = (a, b) => (a - b) / b * 100;
const segnoPct = p => `${p > 0 ? '+' : '−'}${Math.abs(p).toFixed(0)}%`;
function evidenza(cur, prev, P) {
  const tot = cur.f + cur.v, ptot = prev.f + prev.v;
  if (cur.str > 0 || prev.str > 0) {
    const a = tot - cur.str, b = ptot - prev.str;
    return `Spese con tag «straordinaria»: ${eur(cur.str)} in questo periodo${P ? `, ${eur(prev.str)} negli stessi giorni del precedente` : ''}.`
      + (P && b > 0 ? ` Senza queste il periodo è ${eur(r2(a))}, ${segnoPct(pct(a, b))} rispetto al precedente.` : '');
  }
  if (P && prev.v > 0) {
    const dv = cur.v - prev.v;
    if (Math.abs(dv) >= 50 && Math.abs(pct(cur.v, prev.v)) >= 10) {
      const cats = [...new Set([...Object.keys(cur.perCat), ...Object.keys(prev.perCat)])]
        .map(c => [c, (cur.perCat[c] || 0) - (prev.perCat[c] || 0)]).filter(([, d]) => Math.sign(d) === Math.sign(dv)).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]));
      if (cats.length && Math.abs(cats[0][1]) >= Math.abs(dv) * 0.5) {
        const [cat, dc] = cats[0], ad = Math.abs(dc), sg = x => `${x > 0 ? '+' : '−'}${eur(Math.abs(r2(x)))}`;
        const chi = ad > Math.abs(dv) * 1.05 ? `la voce che pesa di più è ${cat} (${sg(dc)}), in parte compensata da altre categorie in ${dv > 0 ? 'calo' : 'aumento'}`
          : `${ad >= Math.abs(dv) * 0.9 ? 'quasi tutta' : 'soprattutto'} da ${cat} (${sg(dc)})`;
        let txt = `Variabili ${sg(dv)} rispetto agli stessi giorni del periodo precedente: ${chi}.`;
        // se l'aumento della categoria è dovuto a una sola spesa, la nomina (tipico caso una tantum)
        const top = dv > 0 && cur.varMov.filter(m => m.categoria === cat).sort((x, y) => y.importo - x.importo)[0];
        if (top && +top.importo >= 100 && +top.importo >= dc * 0.6)
          txt += ` Dentro ${cat} conta soprattutto «${top.nota || top.sottocategoria || cat}» (${eur(+top.importo)}): se è una tantum, segnala con il tag «straordinaria».`;
        return txt;
      }
    }
  }
  const big = cur.varMov.slice().sort((x, y) => y.importo - x.importo)[0];
  if (big && +big.importo >= 100 && cur.v > 0 && +big.importo / cur.v >= 0.2)
    return `La spesa più grande del periodo è «${big.nota || big.sottocategoria || big.categoria}» (${eur(+big.importo)}, ${(+big.importo / cur.v * 100).toFixed(0)}% delle variabili): se è una tantum, falsa il confronto. Puoi segnarla con il tag «straordinaria».`;
  return '';
}

function pillVs(a, b) {
  if (b <= 0) return '<span class="rp-pill neu">nessun confronto</span>';
  const p = (a - b) / b * 100;
  if (Math.abs(p) < 1) return '<span class="rp-pill neu">= vs prec.</span>';
  return `<span class="rp-pill ${p < 0 ? 'down' : 'up'}">${p < 0 ? '▼' : '▲'} ${Math.abs(p).toFixed(0)}% vs prec.</span>`;
}

function cardIeri() {
  let R; try { R = riepilogo(); } catch (e) { return ''; }
  const gg = parseD(R.ieri + ' 12:00:00').toLocaleDateString('it-IT', { weekday:'long', day:'numeric' });
  const n = R.movIeri.length, tot = r2(R.cur.f + R.cur.v), ptot = r2(R.prev.f + R.prev.v);
  return `<button class="card rp-card" id="rp-open"><div class="row"><div><div class="muted small">Riepilogo di ${esc(gg)}</div>
    <div class="week-v">${eur(R.spesi)} <span class="muted">spesi · ${n} moviment${n === 1 ? 'o' : 'i'}</span></div></div>
    ${R.avvisi.length ? `<span class="rp-badge">${svgIcon('lightbulb',16)}${R.avvisi.length}</span>` : svgIcon('chevron_right',22)}</div>
    <div class="rp-line"><span>Periodo dal ${esc(ggMese(R.S))}</span><span class="rp-r"><b>${eur(tot)}</b>${pillVs(tot, ptot)}</span></div></button>`;
}

function svgCumulata(R) {
  const W = 340, H = 150, pl = 34, pr = 8, pt = 12, pb = 20, w = W - pl - pr, h = H - pt - pb;
  const cum = R.cur.cum, pc = R.pcum, xmax = Math.max(pc.length, R.N, 30);
  const top = Math.max(1, ...cum, ...pc) * 1.08;
  const step = [250, 500, 1000, 2500, 5000, 10000, 25000, 50000].find(s => top / s <= 2.2) || 50000;
  const ymax = top <= step * 2 ? step * 2 : step * 3;
  const X = d => pl + (d - 1) / (xmax - 1) * w, Y = v => pt + h - v / ymax * h;
  const k = g => g === 0 ? '0' : g >= 1000 ? (g / 1000).toLocaleString('it-IT') + 'k' : String(g);
  let s = `<svg class="rp-chart" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Spese cumulate del periodo">`;
  for (let g = 0; g <= ymax; g += step) s += `<line x1="${pl}" x2="${W-pr}" y1="${Y(g).toFixed(1)}" y2="${Y(g).toFixed(1)}" class="rp-grid"/><text x="${pl-6}" y="${(Y(g)+3.5).toFixed(1)}" text-anchor="end">${k(g)}</text>`;
  for (const d of [1, 8, 15, 22, xmax]) { const g = addG(R.S, d - 1); s += `<text x="${X(d).toFixed(1)}" y="${H-4}" text-anchor="middle">${+g.slice(8)}/${+g.slice(5,7)}</text>`; }
  if (pc.length) s += `<polyline points="${pc.map((v,i) => `${X(i+1).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}" class="rp-prev"/>`;
  const pts = cum.map((v,i) => `${X(i+1).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
  s += `<polygon points="${X(1).toFixed(1)},${Y(0).toFixed(1)} ${pts} ${X(cum.length).toFixed(1)},${Y(0).toFixed(1)}" class="rp-area"/><polyline points="${pts}" class="rp-cur"/>`;
  const cx = X(cum.length), cy = Y(cum[cum.length-1] || 0), dx = cx > W - 90;
  s += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.5" class="rp-dot"/><text x="${(dx ? cx - 8 : cx + 8).toFixed(1)}" y="${(dx ? cy - 8 : cy + 4).toFixed(1)}" text-anchor="${dx ? 'end' : 'start'}" class="rp-lab">${eur(cum[cum.length-1] || 0)}</text>`;
  return s + '</svg>';
}

function apriRiepilogo() {
  const R = riepilogo();
  const gg = s => parseD(s + ' 12:00:00').toLocaleDateString('it-IT', { weekday:'long', day:'numeric', month:'long' });
  const tot = r2(R.cur.f + R.cur.v), ptot = r2(R.prev.f + R.prev.v);
  let nota = '';
  if (R.prev.f > 0 && Math.abs(R.cur.f - R.prev.f) / R.prev.f > 0.15) {
    nota = `Le fisse dipendono dal calendario degli addebiti: confronto parziale, non necessariamente un ${R.cur.f > R.prev.f ? 'aumento' : 'calo'}.`;
    if (R.fisseDopo > 0) nota += ` Nel periodo precedente, dopo il ${+R.pend.slice(8)}/${+R.pend.slice(5,7)}, arrivarono altre fisse per ${eur(R.fisseDopo)}.`;
  }
  const smax = Math.max(1, ...R.reali.map(c => R.s1[c.nome]));
  const saldiH = R.reali.map(c => { const v = R.s1[c.nome], d = r2(v - R.s0[c.nome]);
    return `<div class="rp-acc"><div><div>${esc(c.nome)}</div><div class="barwrap rp-bar"><div class="bar" style="width:${(Math.max(0, v) / smax * 100).toFixed(0)}%;background:${contoColor(c.nome)}"></div></div></div>
      <div class="rp-accv"><div class="amt ${v < 0 ? 'neg' : ''}">${eur(v)}</div>${d ? `<div class="small ${d < 0 ? 'neg' : 'pos'}">${d > 0 ? '+' : ''}${eur(d)}</div>` : ''}</div></div>`; }).join('');
  const avvH = R.avvisi.length ? R.avvisi.map(a => `<div class="hint warn">${svgIcon('lightbulb',18)}<span>${esc(a)}</span></div>`).join('')
    : `<div class="hint ok">${svgIcon('check',18)}<span>Nessun avviso${'MPS' in R.s1 ? ` · MPS ${eur(R.s1['MPS'])}, sopra il cuscinetto` : ''}</span></div>`;
  sheet(`<h2 class="wz-h">Riepilogo di ${esc(gg(R.ieri))}</h2>
    <p class="muted" style="margin-top:-6px">${eur(R.spesi)} di consumi · ${R.movIeri.length} moviment${R.movIeri.length === 1 ? 'o' : 'i'}</p>
    ${R.movIeri.length ? listaPerGiorno(R.movIeri) : '<p class="muted">Nessun movimento registrato ieri.</p>'}
    <div class="set-sec">Periodo dal ${esc(ggMese(R.S))} · giorno ${R.N}</div>
    <div class="card"><div class="rp-tot"><span class="amt">${eur(tot)}</span>${pillVs(tot, ptot)}</div>
      ${svgCumulata(R)}
      <div class="rp-legend"><span><i style="background:var(--accent)"></i>Periodo attuale</span><span><i class="dash"></i>${R.P ? `Dal ${esc(ggMese(R.P))}` : 'Nessun periodo precedente'}</span></div>
      <div class="rp-fv"><div><div class="muted small">Fisse</div><div class="amt">${eur(R.cur.f)}</div>${pillVs(R.cur.f, R.prev.f)}</div>
        <div><div class="muted small">Variabili</div><div class="amt">${eur(R.cur.v)}</div>${pillVs(R.cur.v, R.prev.v)}</div></div>
      ${R.evidenza ? `<div class="hint ok rp-ev">${svgIcon('lightbulb',18)}<span>${esc(R.evidenza)}</span></div>` : ''}
      ${nota ? `<p class="muted small" style="margin:10px 0 0">${esc(nota)}</p>` : ''}
      <p class="muted small" style="margin:8px 0 0">Spese di consumo confrontate con gli stessi ${R.N} giorni del periodo precedente.</p></div>
    <div class="set-sec">Saldi a fine ${+R.ieri.slice(8)}/${+R.ieri.slice(5,7)}</div>
    <div class="card list">${saldiH}<div class="rp-acc rp-totrow"><b>Totale</b><div class="rp-accv"><b class="amt">${eur(R.totale)}</b>${R.dTot ? `<div class="small ${R.dTot < 0 ? 'neg' : 'pos'}">${R.dTot > 0 ? '+' : ''}${eur(R.dTot)}</div>` : ''}</div></div></div>
    <div class="set-sec">Avvisi</div>${avvH}`);
  bindVista();
}

/* ---------------- blocco con impronta (WebAuthn, verifica sul dispositivo) ---------------- */
// È un blocco dell'interfaccia: i dati in localStorage restano in chiaro. Nessun server verifica la firma:
// basta che l'autenticatore del telefono confermi la persona (flag UV nei dati dell'autenticatore).
const LOCK_KEY = 'ts_lock', LOCK_DOPO_MS = 5 * 60 * 1000;
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')), c => c.charCodeAt(0));
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
const lockCfg = () => { try { return JSON.parse(localStorage.getItem(LOCK_KEY)); } catch { return null; } };
const uvOk = authData => (new Uint8Array(authData)[32] & 0x04) !== 0;
async function impraDisponibile() {
  try { return !!(window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch { return false; }
}
async function registraImpronta() {
  const cred = await navigator.credentials.create({ publicKey: {
    rp: { name: 'Spiccioli', id: location.hostname },
    user: { id: rnd(16), name: 'spiccioli', displayName: 'Spiccioli' },
    challenge: rnd(32),
    pubKeyCredParams: [{ type:'public-key', alg:-7 }, { type:'public-key', alg:-257 }],
    authenticatorSelection: { authenticatorAttachment:'platform', userVerification:'required', residentKey:'preferred' },
    timeout: 60000, attestation: 'none' } });
  localStorage.setItem(LOCK_KEY, JSON.stringify({ id: b64u(cred.rawId), dal: nowStr() }));
}
let sbloccoInCorso = false;
async function sblocca() {
  const cfg = lockCfg(); if (!cfg) return mostraBlocco(false);
  if (sbloccoInCorso) return; sbloccoInCorso = true;
  try {
    const a = await navigator.credentials.get({ publicKey: { challenge: rnd(32), rpId: location.hostname,
      allowCredentials: [{ type:'public-key', id: unb64u(cfg.id) }], userVerification:'required', timeout: 60000 } });
    if (!uvOk(a.response.authenticatorData)) throw new Error('verifica non effettuata');
    mostraBlocco(false);
  } catch (e) {
    $('#lk-msg').textContent = e.name === 'NotAllowedError' ? 'Annullato. Tocca Sblocca per riprovare.' : 'Impronta non riconosciuta (' + (e.message || e.name) + ').';
    $('#lk-reset').classList.remove('hidden');
  } finally { sbloccoInCorso = false; }
}
function mostraBlocco(on) {
  document.documentElement.classList.toggle('locked', on);
  if (on) { $('#lk-msg').textContent = "Usa l'impronta per sbloccare"; sblocca(); }
}
function initBlocco() {
  $('#lk-ic').innerHTML = svgIcon('fingerprint', 44);
  $('#lk-go').innerHTML = svgIcon('fingerprint', 20) + ' Sblocca'; $('#lk-go').onclick = sblocca;
  // se la passkey è stata cancellata dal telefono, se ne registra una nuova: anche questo richiede l'impronta/PIN
  $('#lk-reset').onclick = async () => {
    try { await registraImpronta(); $('#lk-reset').classList.add('hidden'); mostraBlocco(false); toast('Impronta registrata di nuovo'); }
    catch (e) { $('#lk-msg').textContent = 'Registrazione non riuscita: ' + (e.message || e.name); }
  };
  let nascostaDa = 0;
  document.addEventListener('visibilitychange', () => {
    if (!lockCfg()) return;
    if (document.visibilityState === 'hidden') nascostaDa = Date.now();
    else if (nascostaDa && Date.now() - nascostaDa > LOCK_DOPO_MS) mostraBlocco(true);
  });
  if (lockCfg()) mostraBlocco(true);
}

/* ---------------- verifica saldi e rimborsi (v1.9) ---------------- */
// Verifica saldi: dal 16 del mese (dopo gli spostamenti del 16) si conferma conto per conto che il saldo coincide con la banca.
// "Coincide" resta sul telefono (ts_verif); un "Allinea" crea una rettifica nel foglio e vale come verifica.
const LS_VERIF = 'ts_verif', VERIF_DAL = '2026-11';
const getVerif = () => { try { return JSON.parse(localStorage.getItem(LS_VERIF)) || {}; } catch { return {}; } };
function verificato(conto, mk) {
  if ((getVerif()[mk] || {})[conto]) return true;
  return tuttiMov().some(m => m.conto === conto && ((m.tipo === 'rettifica' && m.nota === 'Allineamento saldo') || tagsDi(m).includes('allinea'))
    && m.data.slice(0,10) >= mk + '-16' && m.data.slice(0,7) === mk);
}
function cardVerifica() {
  const oggi = nowStr().slice(0,10), mk = oggi.slice(0,7);
  if (+oggi.slice(8,10) < 16 || mk < VERIF_DAL) return '';
  if (RICORRENTI.some(r => r.gruppo === '16' && mk >= r.dal && !confermato(r, mk))) return '';
  const s = saldi(), conti = contiReali().map(c => c.nome);
  const daFare = conti.filter(n => !verificato(n, mk));
  if (!daFare.length) return '';
  return `<div class="sec-h"><h2>Verifica saldi</h2><span class="muted small">${conti.length - daFare.length}/${conti.length}</span></div>
  <div class="card list">${daFare.map(n => `<div class="ric" data-vf="${esc(n)}">
    <span class="acc-dot" style="background:${contoColor(n)}"></span>
    <div class="bd"><span class="t1 wrap">${esc(n)}</span></div>
    <span class="amt">${eur(s[n])}</span>
    <button class="icon-btn sm vf-no" aria-label="Non coincide, allinea">${svgIcon('tune',18)}</button>
    <button class="icon-btn sm ok vf-ok" aria-label="Coincide">${svgIcon('check',18)}</button></div>`).join('')}</div>
  <p class="muted small" style="margin:4px 8px 0">Coincide con la banca? ✓ se sì, altrimenti il tasto a sinistra per allinearlo.</p>`;
}
function bindVerifica() {
  const mk = nowStr().slice(0,7);
  document.querySelectorAll('[data-vf]').forEach(el => {
    const n = el.dataset.vf;
    el.querySelector('.vf-ok').onclick = () => { const v = getVerif(); v[mk] = v[mk] || {}; v[mk][n] = nowStr(); localStorage.setItem(LS_VERIF, JSON.stringify(v)); render(); };
    el.querySelector('.vf-no').onclick = () => apriConto(n);
  });
}

// Rimborsi: spese con tag "da rimborsare" senza un'entrata collegata (tag rimb:<id spesa>).
const RIMB_CAT = ['Entrate Straordinarie', 'Rimborsi'];
function rimborsiAperti() {
  const tutti = tuttiMov(), chiusi = new Set();
  tutti.forEach(m => tagsDi(m).forEach(t => { if (t.startsWith('rimb:')) chiusi.add(t.slice(5)); }));
  return tutti.filter(m => m.id && !m._pending && m.tipo === 'spesa' && tagsDi(m).includes('da rimborsare') && !chiusi.has(m.id)).sort((x,y) => x.data.localeCompare(y.data));
}
function cardRimborsi() {
  const ap = rimborsiAperti(); if (!ap.length) return '';
  const tot = r2(ap.reduce((t,m) => t + +m.importo, 0));
  return `<div class="sec-h"><h2>Rimborsi da incassare</h2><span class="muted small">${eur(tot)}</span></div>
  <div class="card list">${ap.map(m => { const d = catDef(m.categoria); const gg = Math.floor((Date.now() - parseD(m.data)) / 864e5);
    return `<div class="ric" data-rb="${esc(m.id)}">${bolla(d[0], d[1], 38)}
    <div class="bd"><span class="t1">${esc(m.nota || m.sottocategoria || m.categoria)}</span><span class="t2">${parseD(m.data).toLocaleDateString('it-IT',{day:'numeric',month:'short'})} · ${gg} gg fa</span></div>
    <span class="amt">${eur(m.importo)}</span>
    <button class="icon-btn sm rb-no" aria-label="Non arriverà">${svgIcon('close',18)}</button>
    <button class="icon-btn sm ok rb-ok" aria-label="Incassato">${svgIcon('check',18)}</button></div>`; }).join('')}</div>
  <p class="muted small" style="margin:4px 8px 0">✓ quando arriva il rimborso (puoi cambiare importo e conto). Per aggiungerne uno usa il tag "da rimborsare".</p>`;
}
function bindRimborsi() {
  document.querySelectorAll('[data-rb]').forEach(el => {
    const sp = tuttiMov().find(m => m.id === el.dataset.rb); if (!sp) return;
    el.querySelector('.rb-ok').onclick = () => { apriForm(null); Object.assign(F, { tipo:'entrata', importoTxt:String(sp.importo).replace('.',','), conto:sp.conto, conto_dest:'',
      categoria:RIMB_CAT[0], sottocategoria:RIMB_CAT[1], nota:'Rimborso ' + (sp.nota || sp.sottocategoria || sp.categoria), tag:'rimb:' + sp.id, step:'riepilogo', contoScelto:true, catScelta:true }); renderForm(); };
    el.querySelector('.rb-no').onclick = () => {
      sheet(`<h2 class="wz-h">Rimborso non in arrivo?</h2><p class="muted">"${esc(sp.nota || sp.categoria)}" (${eur(sp.importo)}) esce dall'elenco e resta una spesa normale.</p>
        <div class="btns"><button class="btn sec" id="rn-no">Annulla</button><button class="btn" id="f-ok">Conferma</button></div>`);
      $('#rn-no').onclick = chiudi;
      $('#f-ok').onclick = () => salva({ ...sp, tag: tagsDi(sp).filter(t => t !== 'da rimborsare').join(', ') });
    };
  });
}

// Anticipi da reintegrare: spese pagate da un Pocket "in prestito" (tag "da reintegrare"), da restituire con la 13ª
// (decisione 31: regali di Natale anticipati da Casa & Respiro, restituiti il 22 dicembre con la quota della 13ª per i regali).
const REINTEGRO = { mmdd: '12-22', etichetta: '22 dicembre, con la 13ª' };
// Reintegri (v1.15): il tag di un trasferimento "reint:id1+id2=50.00" chiude id1 per intero e reintegra 50 € di id2.
// Il residuo di ogni spesa "da reintegrare" è l'importo meno quanto già reintegrato; la spesa resta aperta finché il residuo è sopra zero.
function reintegrato() {
  const out = {};
  tuttiMov().forEach(m => tagsDi(m).forEach(t => { if (!t.startsWith('reint:')) return;
    t.slice(6).split('+').forEach(x => { const [id, v] = x.split('='); if (!id) return; out[id] = (out[id] || 0) + (v === undefined ? Infinity : +v || 0); }); }));
  return out;
}
function anticipiAperti() {
  const fatto = reintegrato();
  return tuttiMov().filter(m => m.id && !m._pending && m.tipo === 'spesa' && tagsDi(m).includes('da reintegrare'))
    .map(m => ({ ...m, residuo: r2(Math.max(0, +m.importo - Math.min(+m.importo, fatto[m.id] || 0))) }))
    .filter(m => m.residuo > 0.005);
}
function cardAnticipi() {
  const ap = anticipiAperti(); if (!ap.length) return '';
  const tot = r2(ap.reduce((t,m) => t + m.residuo, 0)), ora = nowStr().slice(5,10) >= REINTEGRO.mmdd;
  return `<div class="sec-h"><h2>Da reintegrare</h2><span class="muted small">${eur(tot)}</span></div>
  <div class="card ${ora ? 'rint-on' : ''}" style="padding:14px 16px">
    <div class="muted small">${ora ? 'È il momento: reintegra con la 13ª' : 'Di regola si reintegra il ' + REINTEGRO.etichetta + ', ma puoi farlo quando vuoi'}</div>
    ${ap.map(m => `<div class="sum-row"><span>${esc(m.nota || m.categoria)} <span class="muted small">· ${esc(m.conto)}${m.residuo < +m.importo - 0.005 ? ' · resta ' + eur(m.residuo) + ' di ' + eur(+m.importo) : ''}</span></span><span class="sum-v">${eur(m.residuo)}</span></div>`).join('')}
    <button class="btn ${ora ? '' : 'sec'}" style="margin-top:12px;width:100%" id="rint-scegli">Reintegra…</button>
  </div>`;
}
function bindAnticipi() { const b = $('#rint-scegli'); if (b) b.onclick = () => apriReintegro(); }
function apriReintegro(soloId) {
  const ap = anticipiAperti(); if (!ap.length) return toast('Niente da reintegrare');
  const scelti = {}; ap.forEach(m => scelti[m.id] = { on: soloId ? m.id === soloId : true, v: m.residuo });
  const conti = contiReali().map(c => c.nome), dest = [...new Set(ap.map(m => m.conto))];
  let origine = 'Revolut Cointestato';
  const html = () => {
    const sel = ap.filter(m => scelti[m.id].on), tot = r2(sel.reduce((t,m) => t + (scelti[m.id].v || 0), 0)), s = saldi();
    const tredicesima = nowStr().slice(5,10) >= REINTEGRO.mmdd;
    const avvisi = [];
    if (sel.some(m => m.conto === origine)) avvisi.push(`Non puoi reintegrare ${esc(origine)} da se stesso: togli quelle spese o cambia conto di origine.`);
    if (tot > 0 && s[origine] - tot < 0) avvisi.push(`Su ${esc(origine)} ci sono ${eur(s[origine])}: non bastano.`);
    else if (origine === 'Revolut Cointestato' && !tredicesima && tot > 0) avvisi.push(`Escono dai soldi della vita quotidiana: l'avanzo del 16 sarà più basso di ${eur(tot)}.`);
    return `<div class="wz-top"><button class="icon-btn" id="ri-back" aria-label="Chiudi">${svgIcon('close',22)}</button><span></span><span style="width:40px"></span></div>
    <h2 class="wz-h">Cosa reintegri?</h2>
    ${dest.map(c => `<div class="set-sec">Su ${esc(c)}</div><div class="card list">${ap.filter(m => m.conto === c).map(m => `<div class="set-row ri-row">
      <label class="ri-l"><input type="checkbox" data-ri-on="${esc(m.id)}" ${scelti[m.id].on ? 'checked' : ''}><span>${esc(m.nota || m.categoria)}<br><span class="muted small">${esc(m.data.slice(8,10) + '/' + m.data.slice(5,7))} · aperti ${eur(m.residuo)}</span></span></label>
      <input class="ri-v" inputmode="decimal" data-ri-v="${esc(m.id)}" value="${String(scelti[m.id].v).replace('.',',')}" ${scelti[m.id].on ? '' : 'disabled'}></div>`).join('')}</div>`).join('')}
    <label>Prendi i soldi da</label><select id="ri-orig">${conti.map(c => `<option ${c === origine ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    ${avvisi.map(a => `<div class="hint warn" style="margin-top:10px">${svgIcon('lightbulb',18)}<span>${a}</span></div>`).join('')}
    <div class="btns"><button class="btn" id="ri-ok" ${tot > 0 && !avvisi.some(a => a.startsWith('Non puoi') || a.endsWith('non bastano.')) ? '' : 'disabled'}>Reintegra ${eur(tot)}</button></div>
    <p class="muted small" style="margin:8px 2px 0">Un trasferimento per ogni Pocket. Se metti meno del residuo, la spesa resta nella card con quello che manca.</p>`;
  };
  const disegna = () => { sheet(html()); bind(); };
  const bind = () => {
    $('#ri-back').onclick = chiudi;
    document.querySelectorAll('[data-ri-on]').forEach(c => c.onchange = () => { scelti[c.dataset.riOn].on = c.checked; disegna(); });
    document.querySelectorAll('[data-ri-v]').forEach(i => i.onchange = () => { const m = ap.find(x => x.id === i.dataset.riV), v = parseImporto(i.value);
      if (!isFinite(v) || v <= 0) { toast('Importo non valido'); } else if (v > m.residuo + 0.005) { toast(`Al massimo ${eur(m.residuo)}`); scelti[m.id].v = m.residuo; } else scelti[m.id].v = r2(v);
      disegna(); });
    $('#ri-orig').onchange = e => { origine = e.target.value; disegna(); };
    $('#ri-ok').onclick = async () => {
      const b = $('#ri-ok'); b.disabled = true; b.textContent = '…';
      const sel = ap.filter(m => scelti[m.id].on && scelti[m.id].v > 0);
      const movs = [...new Set(sel.map(m => m.conto))].map(c => { const g = sel.filter(m => m.conto === c);
        const tag = 'reint:' + g.map(m => scelti[m.id].v >= m.residuo - 0.005 && m.residuo >= +m.importo - 0.005 ? m.id : `${m.id}=${scelti[m.id].v.toFixed(2)}`).join('+');
        return { tipo:'trasferimento', importo: r2(g.reduce((t,m) => t + scelti[m.id].v, 0)), conto: origine, conto_dest: c, data: nowStr(),
          nota: 'Reintegro: ' + g.map(m => m.nota || m.categoria).join(', ').slice(0, 300), tag }; });
      if (movs.some(m => m.tag.length > 200)) { b.disabled = false; b.textContent = 'Reintegra'; return toast('Troppe spese in un colpo solo: dividile in due reintegri', 4000); }
      let ok = 0;
      for (const mov of movs) {
        try { const j = await api('add', { movimento: mov }); S.movimenti.push(j.movimento); ok++; }
        catch (e) { if (!e.server) { const ob = getOutbox(); ob.push({ tempId:'tmp'+Date.now()+ok, movimento:mov }); setOutbox(ob); ok++; } else toast('Errore: ' + e.message, 4000); }
      }
      persistiCache(); chiudi(); render(); if (ok) toast(ok === movs.length ? 'Reintegrato ✓' : `Salvati ${ok} trasferimenti su ${movs.length}`, 3000);
    };
  };
  disegna();
}

/* ---------------- impostazioni ---------------- */
const TEMI = [['auto','Automatico','brightness_auto','linear-gradient(135deg,#F6F7FB 50%,#0F1115 50%)'],['light','Chiaro','light_mode','#F6F7FB'],
  ['dim','Medio','contrast','#2F3540'],['dark','Scuro','dark_mode','#0F1115']];
const temaAttuale = () => { try { return localStorage.getItem('ts_theme') || 'auto'; } catch { return 'auto'; } };
function applicaTema(t) {
  const root = document.documentElement;
  if (t === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', t);
  // colore della barra di stato: con il tema forzato vale una sola meta, senza media query
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.remove());
  const col = { light:'#F6F7FB', dim:'#252A33', dark:'#0F1115' };
  const add = (c, media) => { const m = document.createElement('meta'); m.name = 'theme-color'; m.content = c; if (media) m.media = media; document.head.appendChild(m); };
  if (t === 'auto') { add(col.light, '(prefers-color-scheme: light)'); add(col.dark, '(prefers-color-scheme: dark)'); } else add(col[t]);
}
function apriImpostazioni() {
  const t = temaAttuale(), cfg = getCfg();
  sheet(`<h2 class="wz-h">Impostazioni</h2>
    <div class="set-sec">Tema</div>
    <div class="themes">${TEMI.map(([k,l,ic,bg]) => `<button data-th="${k}" class="${t===k?'on':''}"><span class="sw" style="background:${bg};color:${k==='light'?'#1B1D24':'#E7E9EF'}">${k==='auto'?'':svgIcon(ic,18)}</span>${l}</button>`).join('')}</div>
    <p class="muted small" style="margin:8px 2px 0">Automatico segue il tema chiaro/scuro del telefono.</p>
    <div class="set-sec">Personalizza</div>
    <div class="card list">
      <div class="set-row" style="border-top:0"><span>Home nuova (in prova)<br><span class="muted small">Spenta, torna la Home classica con tutte le card</span></span>
        <label class="toggle"><input type="checkbox" id="set-homev" ${homeNuova() ? 'checked' : ''}><span></span></label></div>
      <button class="set-row" id="set-home"><span>Card della Home<br><span class="muted small">Ordine e card nascoste${homeNuova() ? ' · solo Home classica' : ''}</span></span>${svgIcon('chevron_right',20)}</button>
      <button class="set-row" id="set-cat"><span>Categorie<br><span class="muted small">Crea, rinomina, elimina</span></span>${svgIcon('chevron_right',20)}</button>
    </div>
    <div class="set-sec">App</div>
    <div class="card list">
      <div class="set-row"><span>Versione</span><span class="muted">${APP_VERSION}</span></div>
      <div class="set-row"><span>Collegamento</span><span class="muted">${cfg ? 'configurato' : 'non configurato'}</span></div>
      <div class="set-row"><span>Backend del foglio</span><span class="muted">${esc(S.backend || '—')}</span></div>
      <div class="set-row"><span>Memoria permanente<br><span class="muted small">Se è "no", Chrome può cancellare i dati dell'app</span></span><span class="muted" id="set-persist">…</span></div>
      <button class="set-row" id="set-sync" ><span>Ricarica i dati dal foglio</span>${svgIcon('sync',20)}</button>
    </div>
    <div class="set-sec">Sicurezza</div>
    <div class="card list">
      <div class="set-row"><span>Blocco con impronta<br><span class="muted small">All'apertura e dopo 5 minuti in background</span></span>
        <label class="toggle"><input type="checkbox" id="set-lock" ${lockCfg() ? 'checked' : ''}><span></span></label></div>
    </div>`);
  document.querySelectorAll('[data-th]').forEach(b => b.onclick = () => {
    try { localStorage.setItem('ts_theme', b.dataset.th); } catch {}
    applicaTema(b.dataset.th); document.querySelectorAll('[data-th]').forEach(x => x.classList.toggle('on', x === b));
  });
  (async () => { const el = $('#set-persist'); if (!el) return;
    try { el.textContent = navigator.storage && await navigator.storage.persisted() ? 'sì' : 'no'; } catch { el.textContent = 'n/d'; } })();
  $('#set-sync').onclick = () => { chiudi(); caricaDati(); toast('Aggiornamento…'); };
  $('#set-home').onclick = apriLayoutHome;
  $('#set-homev').onchange = e => { try { localStorage.setItem(LS_HOMEV, e.target.checked ? 'nuova' : 'classica'); } catch {}
    render(); toast(e.target.checked ? 'Home nuova attiva' : 'Home classica attiva'); };
  $('#set-cat').onclick = apriCategorie;
  $('#set-lock').onchange = async e => {
    const cb = e.target;
    if (cb.checked) {
      if (!(await impraDisponibile())) { cb.checked = false; return toast('Impronta non disponibile su questo dispositivo', 4000); }
      try { await registraImpronta(); toast('Blocco attivo ✓'); }
      catch (err) { cb.checked = false; toast(err.name === 'NotAllowedError' ? 'Attivazione annullata' : 'Errore: ' + (err.message || err.name), 4000); }
    } else {
      // per disattivare serve comunque l'impronta, altrimenti chiunque con l'app aperta lo toglierebbe
      try {
        const c = lockCfg();
        const a = await navigator.credentials.get({ publicKey: { challenge: rnd(32), rpId: location.hostname,
          allowCredentials: [{ type:'public-key', id: unb64u(c.id) }], userVerification:'required', timeout: 60000 } });
        if (!uvOk(a.response.authenticatorData)) throw new Error('verifica non effettuata');
        localStorage.removeItem(LOCK_KEY); toast('Blocco disattivato');
      } catch (err) { cb.checked = true; toast('Disattivazione annullata', 3000); }
    }
  };
}

// doppioni: stesso tipo, importo, giorno e categoria (o stessi conti per i trasferimenti)
function possibileDoppione(mov) {
  return tuttiMov().find(m => m.id !== mov.id && m.tipo === mov.tipo && Math.abs(+m.importo - mov.importo) < 0.005 && m.data.slice(0,10) === mov.data.slice(0,10)
    && (mov.tipo === 'trasferimento' ? m.conto === mov.conto && m.conto_dest === mov.conto_dest : m.categoria === mov.categoria && (m.sottocategoria||'') === (mov.sottocategoria||'')));
}

/* ---------------- desideri (v1.17) ---------------- */
// Lista dei desideri con la regola dei 7 giorni (report 6.3): sopra la soglia, con soldi comuni, si decide dopo 7 giorni,
// in due. BBVA non paga mai i desideri (non è tra i conti scelti). Gli acquisti dai conti personali non entrano qui.
// Dati nel foglio "Desideri" (backend 1.3). L'acquisto è il movimento con il tag des:<id>.
const sogliaDesideri = () => parNum('soglia_desideri', 300);
const GIORNI_DES = 7;
const desOk = () => Array.isArray(S.desideri);
const contiDesideri = () => contiReali().filter(c => c.tipo === 'pocket' || c.tipo === 'deposito');
const acquistoDi = d => tuttiMov().find(m => tagsDi(m).includes('des:' + d.id));
const giornoStr = s => String(s).slice(0, 10);
const piuGiorni = (s, n) => { const d = parseD(giornoStr(s) + ' 12:00:00'); d.setDate(d.getDate() + n); return nowStr(d).slice(0, 10); };
const dataBreve = g => parseD(g + ' 12:00:00').toLocaleDateString('it-IT', { day:'numeric', month:'short' });
function statoDes(d) {
  const acq = acquistoDi(d);
  if (acq) return { k:'comprato', acq };
  if (d.stato === 'comprato' || d.stato === 'scartato') return { k:d.stato };
  if (d.stato === 'approvato') return { k:'approvato' };
  const regola = +d.prezzo > sogliaDesideri();
  if (!regola) return { k:'promemoria' };
  const dal = piuGiorni(d.data, GIORNI_DES);
  return nowStr().slice(0, 10) >= dal ? { k:'decidibile', dal } : { k:'attesa', dal };
}
// accantonamento mensile del Pocket dagli automatismi del 16 (RICORRENTI), per stimare quando ci si arriva
function quotaMensile(conto) {
  const mk = nowStr().slice(0, 7);
  return r2(RICORRENTI.filter(r => r.gruppo === '16' && r.conto_dest === conto && mk >= r.dal && (!r.al || mk <= r.al)).reduce((t, r) => t + r.importo, 0));
}
// coda per Pocket: prima gli approvati (in ordine di approvazione), poi i promemoria (in ordine di inserimento).
// Ogni desiderio conta i soldi già impegnati da quelli prima di lui sullo stesso Pocket (v1.17.1).
function codaDes(conto) {
  const xs = (S.desideri || []).filter(d => d.conto === conto).map(d => ({ d, k: statoDes(d).k }));
  const ord = (a, b) => String(a).localeCompare(String(b));
  return xs.filter(x => x.k === 'approvato').sort((a, b) => ord(a.d.data_stato || a.d.data, b.d.data_stato || b.d.data))
    .concat(xs.filter(x => x.k === 'promemoria').sort((a, b) => ord(a.d.data, b.d.data))).map(x => x.d);
}
function copertura(d) {
  const s0 = saldi()[d.conto];
  if (s0 === undefined) return `Conto "${esc(d.conto)}" non trovato`;
  const coda = codaDes(d.conto), i = coda.findIndex(x => x.id === d.id);
  const prima = i > 0 ? coda.slice(0, i) : [], impegnati = r2(prima.reduce((t, x) => t + +x.prezzo, 0));
  const s = r2(s0 - impegnati), p = +d.prezzo;
  const nota = prima.length ? ` (tolti ${eur(impegnati)} per ${prima.length === 1 ? esc(prima[0].nome) : prima.length + ' desideri prima in coda'})` : '';
  if (s >= p) return `Su ${esc(d.conto)} restano ${eur(s)}${nota}: basta già`;
  const q = quotaMensile(d.conto), manca = r2(p - Math.max(s, 0) + Math.max(-s, 0));
  if (q <= 0) return `Su ${esc(d.conto)} restano ${eur(s)}${nota}: mancano ${eur(manca)}`;
  const n = Math.ceil(manca / q), oggi = new Date(), dt = new Date(oggi.getFullYear(), oggi.getMonth() + (oggi.getDate() >= 16 ? 1 : 0) + n - 1, 16);
  return `Mancano ${eur(manca)}${nota}: con i ${eur(q)} al mese del 16 ci arrivi il ${dt.toLocaleDateString('it-IT', { day:'numeric', month:'long', year:'numeric' })}, se dal Pocket non esce altro`;
}
// se l'app vede l'acquisto, segna "comprato" anche nel foglio (una volta sola, in silenzio)
const desInVolo = new Set();
function sincronizzaDesideri() {
  if (!desOk()) return;
  S.desideri.forEach(d => {
    const st = statoDes(d);
    if (st.k === 'comprato' && d.stato !== 'comprato' && !desInVolo.has(d.id)) {
      desInVolo.add(d.id);
      api('des_set', { des: { ...d, stato:'comprato', data_stato: st.acq.data } })
        .then(j => { S.desideri = S.desideri.map(x => x.id === d.id ? j.des : x); persistiCache(); })
        .catch(() => {}).finally(() => desInVolo.delete(d.id));
    }
  });
}
async function salvaDes(des, msg) {
  try {
    const j = await api('des_set', { des });
    S.desideri = S.desideri.filter(x => x.id !== des.id).concat(j.des);
    persistiCache(); chiudi(); toast(msg || 'Salvato ✓'); render(); return true;
  } catch (e) { toast(e.server ? 'Errore: ' + e.message : 'Serve la connessione per salvare i desideri', 4000); return false; }
}
function rigaDes(d) {
  const st = statoDes(d), col = contoColor(d.conto);
  let riga = '', az = '';
  if (st.k === 'attesa') riga = `Regola dei 7 giorni: decidibile dal ${dataBreve(st.dal)}`;
  if (st.k === 'decidibile') { riga = 'Sono passati 7 giorni: lo volete ancora tutti e due?';
    az = `<button class="btn mini sec" data-des-no="${esc(d.id)}">No, scarta</button><button class="btn mini" data-des-si="${esc(d.id)}">Sì, approvato</button>`; }
  if (st.k === 'approvato' || st.k === 'promemoria') { riga = copertura(d);
    az = `<button class="btn mini sec" data-des-no="${esc(d.id)}">Scarta</button><button class="btn mini" data-des-buy="${esc(d.id)}">Comprato…</button>`; }
  if (st.k === 'comprato') riga = `Comprato il ${dataBreve(giornoStr(st.acq.data))} per ${eur(+st.acq.importo)}${st.acq.conto !== d.conto ? ' da ' + esc(st.acq.conto) : ''}`;
  if (st.k === 'scartato') riga = `Scartato il ${dataBreve(giornoStr(d.data_stato || d.data))}`;
  const pill = { attesa:'in attesa', decidibile:'da decidere', approvato:'approvato', promemoria:'promemoria', comprato:'comprato', scartato:'scartato' }[st.k];
  return `<div class="des-item" style="--c:${col}">
    <button class="des-main" data-des-edit="${esc(d.id)}">
      <span class="des-t">${esc(d.nome)}<span class="pill">${pill}</span></span>
      <span class="des-p">${eur(+d.prezzo)}</span>
    </button>
    <div class="muted small">${esc(d.conto)}${d.nota ? ' · ' + esc(d.nota) : ''}</div>
    <div class="small des-r">${riga}</div>
    ${az ? `<div class="des-az">${az}</div>` : ''}
  </div>`;
}
function vistaDesideri() {
  if (!desOk()) return `<div class="card"><h2>Serve il backend 1.3</h2>
    <p class="muted">La lista dei desideri si salva nel foglio "Desideri". Copia <b>backend/Code.gs</b> nell'editor Apps Script e fai una nuova distribuzione della stessa applicazione web, poi riapri l'app.</p></div>`;
  const tutti = S.desideri.map(d => ({ d, st: statoDes(d) }));
  const gruppo = ks => tutti.filter(x => ks.includes(x.st.k)).sort((a, b) => String(a.d.data).localeCompare(String(b.d.data)));
  const sez = (titolo, xs, vuoto) => xs.length ? `<div class="sec-h"><h2>${titolo}</h2><span class="muted small">${eur(r2(xs.reduce((t, x) => t + +x.d.prezzo, 0)))}</span></div><div class="card list">${xs.map(x => rigaDes(x.d)).join('')}</div>` : (vuoto || '');
  const fatti = tutti.filter(x => x.st.k === 'comprato' || x.st.k === 'scartato').sort((a, b) => String(b.d.data_stato || '').localeCompare(String(a.d.data_stato || '')));
  return `<div class="card" style="padding:14px 16px">
      <div class="small">Sopra <b>${eur(sogliaDesideri())}</b> con soldi comuni: si annota, si aspettano 7 giorni e si decide in due. BBVA non paga mai i desideri.</div>
      <button class="btn" id="des-add" style="margin-top:12px">${svgIcon('add', 20)} Aggiungi un desiderio</button>
    </div>
    ${sez('Da decidere', gruppo(['decidibile']))}
    ${sez('In attesa dei 7 giorni', gruppo(['attesa']))}
    ${sez('Approvati', gruppo(['approvato']).sort((a, b) => String(a.d.data_stato || a.d.data).localeCompare(String(b.d.data_stato || b.d.data))))}
    ${sez('Promemoria', gruppo(['promemoria']))}
    ${!tutti.length ? '<p class="muted" style="text-align:center;margin:28px 0">Nessun desiderio annotato.</p>' : ''}
    ${fatti.length ? `<details class="des-storico"><summary class="sec-h"><h2>Comprati e scartati</h2><span class="muted small">${fatti.length}</span></summary><div class="card list">${fatti.map(x => rigaDes(x.d)).join('')}</div></details>` : ''}`;
}
function bindDesideri() {
  sincronizzaDesideri();
  const trova = id => S.desideri.find(d => d.id === id);
  const add = $('#des-add'); if (add) add.onclick = () => apriDesiderio(null);
  document.querySelectorAll('[data-des-edit]').forEach(b => b.onclick = () => apriDesiderio(trova(b.dataset.desEdit)));
  document.querySelectorAll('[data-des-si]').forEach(b => b.onclick = () => salvaDes({ ...trova(b.dataset.desSi), stato:'approvato', data_stato: nowStr() }, 'Approvato ✓'));
  document.querySelectorAll('[data-des-no]').forEach(b => b.onclick = () => salvaDes({ ...trova(b.dataset.desNo), stato:'scartato', data_stato: nowStr() }, 'Scartato'));
  document.querySelectorAll('[data-des-buy]').forEach(b => b.onclick = () => {
    const d = trova(b.dataset.desBuy);
    apriForm(null);
    Object.assign(F, { tipo:'spesa', importoTxt:String(+d.prezzo).replace('.', ','), conto:d.conto, nota:d.nome, tag:'des:' + d.id, contoScelto:true, catScelta:false, step:'categoria' });
    renderForm();
  });
}
function apriDesiderio(d) {
  const nuovo = !d, conti = contiDesideri();
  const x = d ? { ...d } : { id:'des-' + Date.now().toString(36), nome:'', prezzo:'', conto: conti.some(c => c.nome === 'Casa & Respiro') ? 'Casa & Respiro' : (conti[0] || {}).nome || '', data: nowStr(), stato:'attesa', nota:'' };
  const info = () => {
    const p = parseImporto($('#ds-prezzo').value);
    if (!isFinite(p) || p <= 0) return '';
    return p > sogliaDesideri()
      ? `Regola dei 7 giorni: decidibile dal ${dataBreve(piuGiorni(x.data, GIORNI_DES))}.`
      : `Sotto ${eur(sogliaDesideri())}: niente attesa, resta come promemoria.`;
  };
  const acq = d && acquistoDi(d);
  sheet(`<div class="wz-top"><button class="icon-btn" id="ds-x" aria-label="Chiudi">${svgIcon('close', 22)}</button><h2 class="wz-h" style="margin:0">${nuovo ? 'Nuovo desiderio' : 'Desiderio'}</h2><span style="width:40px"></span></div>
    <label>Cosa</label><input id="ds-nome" autocomplete="off" maxlength="120" value="${esc(x.nome)}" placeholder="es. Divano del soggiorno">
    <label>Prezzo</label><input id="ds-prezzo" inputmode="decimal" value="${x.prezzo === '' ? '' : String(x.prezzo).replace('.', ',')}" placeholder="es. 650">
    <label>Pocket che pagherà</label><select id="ds-conto">${conti.map(c => `<option ${c.nome === x.conto ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select>
    <label>Nota (facoltativa)</label><input id="ds-nota" autocomplete="off" maxlength="300" value="${esc(x.nota || '')}" placeholder="link, misure, negozio…">
    <p class="muted small" id="ds-info" style="margin:10px 2px 0">${''}</p>
    ${acq ? `<p class="muted small" style="margin:10px 2px 0">Collegato all'acquisto del ${dataBreve(giornoStr(acq.data))} (${eur(+acq.importo)}).</p>` : ''}
    <div class="btns">${nuovo ? '' : '<button class="btn danger" id="ds-del">Elimina</button>'}<button class="btn" id="ds-ok">Salva</button></div>`);
  const upd = () => { $('#ds-info').textContent = info(); };
  upd(); $('#ds-prezzo').oninput = upd;
  $('#ds-x').onclick = chiudi;
  $('#ds-ok').onclick = async () => {
    const nome = $('#ds-nome').value.trim(), p = parseImporto($('#ds-prezzo').value);
    if (!nome) return toast('Scrivi cosa desiderate');
    if (!isFinite(p) || p <= 0) return toast('Prezzo non valido');
    const b = $('#ds-ok'); b.disabled = true; b.textContent = '…';
    const ok = await salvaDes({ ...x, nome, prezzo: r2(p), conto: $('#ds-conto').value, nota: $('#ds-nota').value.trim() });
    if (!ok) { b.disabled = false; b.textContent = 'Salva'; }
  };
  const del = $('#ds-del');
  if (del) del.onclick = async () => {
    if (del.dataset.conf !== '1') { del.dataset.conf = '1'; del.textContent = 'Tocca ancora per eliminare'; return; }
    try { await api('des_del', { id: x.id }); S.desideri = S.desideri.filter(y => y.id !== x.id); persistiCache(); chiudi(); toast('Eliminato'); render(); }
    catch (e) { toast(e.server ? 'Errore: ' + e.message : 'Serve la connessione', 4000); }
  };
}
// card della Home: compare solo quando un desiderio è da decidere
function cardDesideri() {
  if (!desOk()) return '';
  const xs = S.desideri.filter(d => statoDes(d).k === 'decidibile');
  if (!xs.length) return '';
  return `<div class="sec-h"><h2>Desideri da decidere</h2></div>
  <button class="card des-home" id="des-home" style="width:100%;text-align:left;border:0;color:inherit;font:inherit">
    <div class="small">${xs.length === 1 ? `<b>${esc(xs[0].nome)}</b> (${eur(+xs[0].prezzo)}): sono passati 7 giorni.` : `${xs.length} desideri hanno superato i 7 giorni.`} Lo volete ancora tutti e due?</div>
  </button>`;
}

/* ---------------- form movimento a step ---------------- */
// Regole "da dove pago" (report, sezione 6.1) per categoria/sottocategoria. '*' = tutte le sottocategorie.
// conto: nome del conto atteso; personale: si paga dal conto personale (non tracciato qui).
// Se il foglio Config ha la chiave regole_conto (JSON nello stesso formato) valgono quelle, altrimenti queste (v1.16).
const REGOLE_BASE = [
  ['Spesa','*',{conto:'Revolut Cointestato',why:'vita quotidiana'}],
  ['Fuori casa','Pranzi lavoro',{personale:'di chi pranza',why:'i pranzi di lavoro si pagano dal conto personale (prima i buoni pasto)'}],
  ['Fuori casa','*',{conto:'Revolut Cointestato',why:'vita quotidiana'}],
  ['Abitazione','Articoli per la casa',{conto:'Revolut Cointestato',why:'piccoli acquisti ricorrenti: vita quotidiana'}],
  ['Abitazione','Mobilio',{conto:'Casa & Respiro',why:'mobili e arredo'}],
  ['Abitazione','Manutenzione ordinaria',{conto:'Manutenzione',why:'riparazioni e manutenzione di casa'}],
  ['Abitazione','Manutenzione straordinaria',{conto:'Manutenzione',why:'guasti e riparazioni (se non basta: BBVA)'}],
  ['Salute','Farmaci',{conto:'Revolut Cointestato',why:'farmacia: vita quotidiana'}],
  ['Salute','*',{conto:'Casa & Respiro',why:'visite ed esami degli adulti (per le bimbe: Fondo Bimbe)'}],
  ['Milù','Cibo gatti',{conto:'Revolut Cointestato',why:'vita quotidiana'}],
  ['Milù','Veterinario',{conto:'Casa & Respiro',why:'veterinario oltre il vaccino (il vaccino annuale: vita quotidiana)'}],
  ['Emilia','*',{conto:'Fondo Bimbe',why:'spese per le bimbe'}],
  ['Famiglia','Giocattoli',{conto:'Fondo Bimbe',why:'spese per le bimbe'}],
  ['Istruzione / Formazione','Mensa scolastica',{conto:'Scadenze',why:'la mensa si paga da Scadenze'}],
  ['Istruzione / Formazione','Gres',{conto:'Scadenze',why:'il GRES si paga da Scadenze'}],
  ['Istruzione / Formazione','*',{conto:'Fondo Bimbe',why:'scuola e attività delle bimbe'}],
  ['Regali','*',{conto:'Vacanze e Regali',why:'regali e feste'}],
  ['Vacanze e uscite','*',{conto:'Vacanze e Regali',why:'viaggi, alloggi e uscite in vacanza'}],
  ['Trasporti','Manutenzione auto',{conto:'Manutenzione',why:'tagliando, revisione, gomme'}],
  ['Trasporti','Bolli',{conto:'Scadenze',why:'il bollo auto si paga da Scadenze'}],
  ['Trasporti','*',{personale:'di Sabri',why:'carburante, pedaggi, parcheggi e multe si pagano dal conto personale di Sabri'}],
  ['Lavoro','Spese trasferta',{personale:'di Jonathan',why:'le trasferte si anticipano dal conto personale (rimborso in busta)'}],
  ['Utenze','Tari',{conto:'Scadenze',why:'la TARI si paga da Scadenze'}],
  ['Utenze','*',{conto:'MPS',why:'spese fisse in addebito su MPS'}],
  ['Finanziamenti / Debiti','*',{conto:'MPS',why:'rate in addebito su MPS'}],
  ['Polizze','*',{conto:'MPS',why:'Allianz in addebito su MPS da dicembre 2026'}],
  ['Beneficenza','*',{conto:'MPS',why:'donazione in addebito su MPS'}],
  ['Shopping e Svago','Abbonamenti',{conto:'Revolut Cointestato',why:'abbonamenti piccoli: vita quotidiana'}]
];
function regole() {
  const j = parJson('regole_conto', null);
  return Array.isArray(j) && j.length && j.every(r => Array.isArray(r) && r.length === 3 && r[2] && typeof r[2] === 'object') ? j : REGOLE_BASE;
}
function regolaPer(cat, sub) {
  const R = regole(), r = R.find(([c,s]) => c === cat && s === (sub||'')) || R.find(([c,s]) => c === cat && s === '*');
  if (!r) return null;
  const v = r[2];
  if (v.conto && !contiAttivi().some(c => c.nome === v.conto)) return null;
  return v;
}
const normNota = t => String(t||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9 ]+/g,' ').replace(/\s+/g,' ').trim();
// indice delle note già usate: nota normalizzata -> categoria/sottocategoria/conto più frequenti
function indiceNote(tipo) {
  const idx = {};
  for (const m of tuttiMov()) {
    if (m.tipo !== tipo || !m.nota) continue;
    const k = normNota(m.nota); if (!k) continue;
    const e = idx[k] || (idx[k] = { nota: m.nota, n: 0, last: '', cats: {} });
    e.n++; if (m.data > e.last) { e.last = m.data; e.nota = m.nota; }
    const ck = m.categoria + '||' + (m.sottocategoria||'');
    e.cats[ck] = (e.cats[ck]||0) + 1;
  }
  return idx;
}
function topCat(e) { const [k, n] = Object.entries(e.cats).sort((a,b) => b[1]-a[1])[0]; const [cat, sub] = k.split('||'); return { cat, sub, n, quota: n / e.n }; }
function suggerisci(tipo, nota) {
  const q = normNota(nota); if (!q) return { lista: [], cat: null };
  const idx = indiceNote(tipo);
  const voci = Object.entries(idx).map(([k, e]) => {
    let score = 0;
    if (k === q) score = 100; else if (k.startsWith(q)) score = 60; else if (k.includes(q)) score = 40;
    else { const w = q.split(' ')[0]; if (w.length >= 3 && k.split(' ').includes(w)) score = 25; }
    return { k, e, score: score ? score + Math.min(e.n, 20) : 0 };
  }).filter(v => v.score).sort((a,b) => b.score - a.score || b.e.last.localeCompare(a.e.last));
  const best = voci[0];
  let cat = best && best.score >= 25 ? { ...topCat(best.e), da: best.e.nota, esatta: best.k === q } : null;
  // gli ordini online hanno una sottocategoria propria (budget a parte), anche se lo storico li ha come Supermercati
  if (tipo === 'spesa' && /esselunga\s*online/i.test(nota)) cat = { cat:'Spesa', sub:'Spesa online', n:1, quota:1, da:nota, esatta:true };
  return { lista: voci.slice(0, 5), cat };
}

let F = null;
function apriForm(m) {
  F = m ? { ...m, importoTxt: String(Math.abs(m.importo)).replace('.',','), segnoRett: m.tipo==='rettifica' && m.importo<0 ? -1 : 1, step: 'riepilogo', contoScelto: true, catScelta: true }
        : { tipo:'spesa', importoTxt:'', conto:DEFAULT_CONTO, conto_dest:'', categoria:'', sottocategoria:'', nota:'', tag:'', data:nowStr(), segnoRett:1, step:'importo', contoScelto:false, catScelta:false };
  renderForm();
}
const passiPer = t => t === 'trasferimento' ? ['importo','conti','riepilogo'] : t === 'rettifica' ? ['importo','riepilogo'] : ['importo','nota','categoria','riepilogo'];
function vai(step) { F.step = step; if (step === 'riepilogo') F.daRiep = false; renderForm(); }
// se il passo è stato riaperto dal riepilogo, 'avanti' torna lì invece di ripercorrere tutto il wizard
function avanti() { const p = passiPer(F.tipo); const i = p.indexOf(F.step); if (F.daRiep && p.includes('riepilogo')) return vai('riepilogo'); if (i < p.length - 1) vai(p[i+1]); }
function indietro() { const p = passiPer(F.tipo); const i = p.indexOf(F.step); if (i > 0) vai(p[i-1]); else chiudi(); }

function testataStep(titolo) {
  const p = passiPer(F.tipo), i = p.indexOf(F.step);
  return `<div class="wz-top"><button class="icon-btn" id="wz-back" aria-label="Indietro">${svgIcon(i > 0 ? 'arrow_back' : 'close', 22)}</button>
    <div class="wz-dots">${p.map((_,j) => `<span class="${j<=i?'on':''}"></span>`).join('')}</div><span style="width:40px"></span></div>
    <h2 class="wz-h">${titolo}</h2>`;
}
function importoFmt() { const v = parseImporto(F.importoTxt); return isFinite(v) ? eur(F.tipo==='rettifica' ? v*F.segnoRett : v) : '—'; }

function renderForm() {
  const st = F.step;
  const tipi = [['spesa','Spesa'],['entrata','Entrata'],['trasferimento','Trasf.'],['rettifica','Rettifica']];
  let html = '';
  if (st === 'importo') {
    html = testataStep(F.id ? 'Importo' : 'Quanto?') + `
      <div class="seg" id="f-tipo">${tipi.map(([k,l])=>`<button data-t="${k}" class="${F.tipo===k?'on':''}">${l}</button>`).join('')}</div>
      <div class="wz-amt">${F.tipo==='rettifica'?`<button class="chip" id="f-segno">${F.segnoRett<0?'−':'+'}</button>`:''}
        <input id="f-imp" class="bigamt" inputmode="decimal" enterkeyhint="next" placeholder="0,00" value="${esc(F.importoTxt)}"><span class="wz-eur">€</span></div>
      <div class="btns"><button class="btn" id="wz-next">Avanti</button></div>`;
  } else if (st === 'nota') {
    const sg = suggerisci(F.tipo, F.nota);
    html = testataStep('Che cos\'è?') + `
      <div class="wz-sub">${importoFmt()}</div>
      <input id="f-nota" value="${esc(F.nota)}" placeholder="es. Esselunga, Farmacia, Pannolini" enterkeyhint="next" autocomplete="off">
      <div id="sugg">${listaSugg(sg)}</div>
      <div class="btns"><button class="btn" id="wz-next">${F.nota ? 'Avanti' : 'Salta'}</button></div>`;
  } else if (st === 'categoria') {
    const freq = freqCategorie(F.tipo);
    const cats = [...new Set(S.categorie.filter(c => c.tipo === F.tipo).map(c => c.categoria))]
      .map(c => [c, Object.entries(freq).filter(([k]) => k.startsWith(c+'||')).reduce((a,[,v])=>a+v,0)])
      .sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0])).map(x => x[0]);
    const subs = F.categoria ? S.categorie.filter(c => c.tipo === F.tipo && c.categoria === F.categoria).map(c => String(c.sottocategoria||'')) : [];
    const hasSubs = subs.length > 1 || (subs.length === 1 && subs[0]);
    html = testataStep('Categoria') + `
      <div class="wz-sub">${importoFmt()}${F.nota ? ' · ' + esc(F.nota) : ''}</div>
      ${F.sugg && !F.catScelta ? `<div class="hint ok">${svgIcon('check',18)}<span>Suggerita da «${esc(F.sugg.da)}»: ${esc(F.sugg.cat)}${F.sugg.sub ? ' › ' + esc(F.sugg.sub) : ''}</span></div>` : ''}
      <div class="catgrid">${cats.map(c=>{ const d=catDef(c); return `<button data-cat="${esc(c)}" class="${F.categoria===c?'on':''}">${bolla(d[0], d[1], 46)}<span class="cg-l">${esc(c)}</span></button>`; }).join('')}</div>
      ${hasSubs ? `<label>Sottocategoria</label><div class="chips">${subs.map(x=>`<button class="chip ${String(F.sottocategoria||'')===x?'on':''}" data-sub="${esc(x)}">${x?esc(x):'(nessuna)'}</button>`).join('')}</div>` : ''}
      <div class="btns"><button class="btn" id="wz-next" ${F.categoria?'':'disabled'}>Avanti</button></div>`;
  } else if (st === 'conti') {
    const conti = contiAttivi();
    html = testataStep('Da dove a dove?') + `<div class="wz-sub">${importoFmt()}</div>
      <label>Da</label><div class="chips">${conti.map(c=>`<button class="chip ${F.conto===c.nome?'on':''}" data-da="${esc(c.nome)}">${esc(c.nome)}</button>`).join('')}</div>
      <label>A</label><div class="chips">${conti.map(c=>`<button class="chip ${F.conto_dest===c.nome?'on':''}" data-a="${esc(c.nome)}" ${F.conto===c.nome?'disabled':''}>${esc(c.nome)}</button>`).join('')}</div>
      <div class="btns"><button class="btn" id="wz-next" ${F.conto_dest && F.conto_dest!==F.conto?'':'disabled'}>Avanti</button></div>`;
  } else {
    html = renderRiepilogo();
  }
  sheet(html);
  bindForm();
}

function listaSugg(sg) {
  if (!sg.lista.length) return '';
  return `<div class="sugg-list">${sg.lista.map(v => { const t = topCat(v.e); const d = catDef(t.cat);
    return `<button class="sugg" data-nota="${esc(v.e.nota)}">${bolla(d[0], d[1], 34)}<span class="bd"><span class="t1">${esc(v.e.nota)}</span><span class="t2">${esc(t.sub || t.cat)} · ${v.e.n} volt${v.e.n===1?'a':'e'}</span></span></button>`; }).join('')}</div>`;
}

function controlloConto() {
  if (F.tipo !== 'spesa') return '';
  const r = regolaPer(F.categoria, F.sottocategoria);
  if (!r) return '';
  if (r.personale) return `<div class="hint warn">${svgIcon('lightbulb',18)}<span>Di regola ${esc(r.why)}. Il conto personale non è tracciato qui: se l'hai pagata davvero da ${esc(F.conto)}, va bene così.</span></div>`;
  if (r.conto === F.conto) return `<div class="hint ok">${svgIcon('check',18)}<span>Conto giusto: ${esc(r.why)}.</span></div>`;
  return `<div class="hint warn">${svgIcon('lightbulb',18)}<span>Di regola si paga da <b>${esc(r.conto)}</b> (${esc(r.why)}).</span><button class="link" id="usa-conto" data-c="${esc(r.conto)}">Usa ${esc(r.conto)}</button></div>`;
}

function renderRiepilogo() {
  const conti = contiAttivi();
  const tags = (F.tag||'').split(',').map(t=>t.trim()).filter(Boolean);
  const d = F.tipo==='trasferimento' ? TIPO_CAT.trasferimento : F.tipo==='rettifica' ? TIPO_CAT.rettifica : catDef(F.categoria);
  const usaCat = F.tipo === 'spesa' || F.tipo === 'entrata';
  const riga = (step, lab, val) => `<button class="sum-row" data-go="${step}"><span class="muted small">${lab}</span><span class="sum-v">${val}</span>${svgIcon('chevron_right',20)}</button>`;
  return testataStep(F.id ? 'Modifica movimento' : 'Controlla e salva') + `
    <div class="sum-head">${bolla(d[0], d[1], 52)}<div><div class="sum-amt ${F.tipo==='spesa'?'neg':F.tipo==='entrata'?'pos':''}">${importoFmt()}</div><div class="muted small">${({spesa:'Spesa',entrata:'Entrata',trasferimento:'Trasferimento',rettifica:'Rettifica'})[F.tipo]}</div></div></div>
    <div class="card list sum">
      ${riga('importo','Importo', importoFmt())}
      ${F.tipo!=='rettifica' && F.tipo!=='trasferimento' ? riga('nota','Nota', esc(F.nota||'—')) : ''}
      ${usaCat ? riga('categoria','Categoria', esc(F.categoria ? F.categoria + (F.sottocategoria ? ' › ' + F.sottocategoria : '') : 'da scegliere')) : ''}
      ${F.tipo==='trasferimento' ? riga('conti','Conti', esc(F.conto + ' → ' + (F.conto_dest||'—'))) : ''}
    </div>
    ${F.tipo!=='trasferimento' ? `<label>Conto</label><div class="chips" id="f-conti">${contiReali().map(c=>`<button class="chip ${F.conto===c.nome?'on':''}" data-conto-sel="${esc(c.nome)}">${esc(c.nome)}</button>`).join('')}</div>${controlloConto()}` : ''}
    ${F.tipo==='rettifica' || F.tipo==='trasferimento' ? `<label>Nota</label><input id="f-nota2" value="${esc(F.nota)}" placeholder="facoltativa">` : ''}
    <label>Tag</label><div class="chips">${TAG_PRESET.map(t=>`<button class="chip ${tags.includes(t)?'on':''}" data-tag="${t}">${t}</button>`).join('')}</div>
    <label>Data e ora</label><input id="f-data" type="datetime-local" step="1" value="${esc(F.data.replace(' ','T'))}">
    ${F.id && anticipiAperti().some(m => m.id === F.id) ? `<button class="btn sec" id="f-rint" style="margin-top:12px">${svgIcon('redeem',20)} Reintegra questa spesa</button>` : ''}
    <div class="btns">${F.id?'<button class="btn danger" id="f-del">Elimina</button>':''}<button class="btn" id="f-ok">${F.id?'Salva':'Aggiungi'}</button></div>`;
}

function scegliCategoria(cat, sub) {
  F.categoria = cat;
  const subs = S.categorie.filter(c => c.tipo === F.tipo && c.categoria === cat).map(c => String(c.sottocategoria||''));
  if (sub !== undefined && subs.includes(sub)) F.sottocategoria = sub;
  else { const freq = freqCategorie(F.tipo); F.sottocategoria = subs.slice().sort((a,b) => (freq[cat+'||'+b]||0) - (freq[cat+'||'+a]||0))[0] || ''; }
  // conto proposto dalla regola, finché l'utente non l'ha scelto a mano
  const r = regolaPer(F.categoria, F.sottocategoria);
  if (!F.contoScelto && F.tipo === 'spesa') F.conto = r && r.conto ? r.conto : DEFAULT_CONTO;
}

function bindForm() {
  const back = $('#wz-back'); if (back) back.onclick = indietro;
  const next = $('#wz-next');
  const leggiData = () => { const dv = $('#f-data')?.value; if (dv) F.data = (dv.length === 16 ? dv + ':00' : dv).replace('T',' '); };
  if (F.step === 'importo') {
    const inp = $('#f-imp');
    const go = () => { F.importoTxt = inp.value; const v = parseImporto(F.importoTxt); if (!isFinite(v) || v <= 0) return toast('Importo non valido'); avanti(); };
    next.onclick = go; inp.onkeydown = e => { if (e.key === 'Enter') go(); };
    document.querySelectorAll('#f-tipo button').forEach(b => b.onclick = () => { F.importoTxt = inp.value; if (F.tipo !== b.dataset.t) { F.tipo = b.dataset.t; F.categoria=''; F.sottocategoria=''; F.catScelta=false; F.sugg=null; if (F.tipo==='trasferimento' && !F.conto_dest) F.conto = DEFAULT_CONTO; } renderForm(); });
    const sg = $('#f-segno'); if (sg) sg.onclick = () => { F.importoTxt = inp.value; F.segnoRett *= -1; renderForm(); };
    setTimeout(() => { inp.focus(); inp.select?.(); }, 60);
  }
  if (F.step === 'nota') {
    const inp = $('#f-nota');
    const conferma = () => {
      F.nota = inp.value.trim();
      const sg = suggerisci(F.tipo, F.nota);
      if (sg.cat && !F.catScelta) { F.sugg = sg.cat; scegliCategoria(sg.cat.cat, sg.cat.sub); } else if (!sg.cat) F.sugg = null;
      avanti();
    };
    inp.oninput = () => { F.nota = inp.value; $('#sugg').innerHTML = listaSugg(suggerisci(F.tipo, F.nota)); next.textContent = F.nota ? 'Avanti' : 'Salta'; bindSugg(); };
    inp.onkeydown = e => { if (e.key === 'Enter') conferma(); };
    next.onclick = conferma;
    const bindSugg = () => document.querySelectorAll('.sugg').forEach(b => b.onclick = () => { inp.value = b.dataset.nota; conferma(); });
    bindSugg();
    setTimeout(() => inp.focus(), 60);
  }
  if (F.step === 'categoria') {
    document.querySelectorAll('.catgrid button').forEach(b => b.onclick = () => {
      F.catScelta = true; scegliCategoria(b.dataset.cat);
      const subs = S.categorie.filter(c => c.tipo === F.tipo && c.categoria === F.categoria).map(c => String(c.sottocategoria||''));
      if (subs.length > 1 || (subs.length === 1 && subs[0])) renderForm(); else avanti();
    });
    document.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => { F.catScelta = true; scegliCategoria(F.categoria, b.dataset.sub); avanti(); });
    next.onclick = () => { if (F.categoria) { F.catScelta = true; avanti(); } };
  }
  if (F.step === 'conti') {
    document.querySelectorAll('[data-da]').forEach(b => b.onclick = () => { F.conto = b.dataset.da; if (F.conto_dest === F.conto) F.conto_dest = ''; renderForm(); });
    document.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { F.conto_dest = b.dataset.a; renderForm(); });
    next.onclick = () => { if (F.conto_dest && F.conto_dest !== F.conto) avanti(); };
  }
  if (F.step === 'riepilogo') {
    const leggiNota2 = () => { const n2 = $('#f-nota2'); if (n2) F.nota = n2.value; };
    document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { leggiData(); leggiNota2(); F.daRiep = true; vai(b.dataset.go); });
    document.querySelectorAll('[data-conto-sel]').forEach(b => b.onclick = () => { leggiData(); leggiNota2(); F.conto = b.dataset.contoSel; F.contoScelto = true; renderForm(); });
    const uc = $('#usa-conto'); if (uc) uc.onclick = () => { leggiData(); leggiNota2(); F.conto = uc.dataset.c; F.contoScelto = true; renderForm(); };
    const tags = (F.tag||'').split(',').map(t=>t.trim()).filter(Boolean);
    document.querySelectorAll('[data-tag]').forEach(b => b.onclick = () => { leggiData(); leggiNota2(); const t = new Set(tags); t.has(b.dataset.tag) ? t.delete(b.dataset.tag) : t.add(b.dataset.tag); F.tag = [...t].join(', '); renderForm(); });
    const del = $('#f-del'); if (del) del.onclick = () => confermaElimina(F.id);
    const fr = $('#f-rint'); if (fr) fr.onclick = () => { const id = F.id; chiudi(); apriReintegro(id); };
    $('#f-ok').onclick = async () => {
      leggiData(); leggiNota2();
      let imp = parseImporto(F.importoTxt);
      if (!isFinite(imp) || imp <= 0) return toast('Importo non valido');
      if (F.tipo === 'rettifica') imp *= F.segnoRett;
      if ((F.tipo==='spesa'||F.tipo==='entrata') && !F.categoria) return vai('categoria');
      if (F.tipo==='trasferimento' && (!F.conto_dest || F.conto_dest===F.conto)) return vai('conti');
      const mov = { id:F.id, tipo:F.tipo, importo:imp, conto:F.conto, conto_dest:F.tipo==='trasferimento'?F.conto_dest:'',
        categoria:(F.tipo==='spesa'||F.tipo==='entrata')?F.categoria:'', sottocategoria:(F.tipo==='spesa'||F.tipo==='entrata')?(F.sottocategoria||''):'',
        nota:(F.nota||'').trim(), tag:F.tag||'', data:F.data };
      if (!mov.id && !F.dupOk) { const d = possibileDoppione(mov); if (d) return chiediDoppione(mov, d); }
      await salva(mov);
    };
  }
}
function chiediDoppione(mov, d) {
  sheet(`<h2 class="wz-h">Possibile doppione</h2><p class="muted">C'è già un movimento uguale nello stesso giorno:</p>
    <div class="card list">${rigaMov(d)}</div>
    <div class="btns"><button class="btn sec" id="dp-no">Torna indietro</button><button class="btn" id="dp-si">Salva comunque</button></div>`);
  $('#dp-no').onclick = () => renderForm();
  $('#dp-si').onclick = async () => { F.dupOk = true; await salva(mov); };
}

async function salva(mov) {
  const btn = $('#f-ok') || $('#al-ok'); if (btn) { btn.disabled = true; btn.textContent = '…'; }
  try {
    if (mov.id) {
      const j = await api('update', { movimento: mov });
      S.movimenti = S.movimenti.map(m => m.id === mov.id ? j.movimento : m);
    } else {
      const j = await api('add', { movimento: mov });
      S.movimenti.push(j.movimento);
    }
    persistiCache(); chiudi(); toast('Salvato ✓'); render();
  } catch (e) {
    if (!e.server && !mov.id) {
      const ob = getOutbox(); ob.push({ tempId:'tmp'+Date.now(), movimento:mov }); setOutbox(ob);
      chiudi(); toast('Offline: salvato in coda'); setSync(''); render();
    } else {
      toast('Errore: ' + e.message, 4000);
      if (btn) { btn.disabled = false; btn.textContent = mov.id ? 'Salva' : 'Aggiungi'; }
    }
  }
}

function confermaElimina(id) {
  sheet(`<h2>Eliminare il movimento?</h2><p class="muted">L'operazione non si può annullare.</p>
  <div class="btns"><button class="btn sec" id="d-no">Annulla</button><button class="btn danger" id="d-si">Elimina</button></div>`);
  $('#d-no').onclick = () => renderForm();
  $('#d-si').onclick = async () => {
    try { await api('delete', { id }); S.movimenti = S.movimenti.filter(m => m.id !== id); persistiCache(); chiudi(); toast('Eliminato'); render(); }
    catch (e) { toast('Errore: ' + e.message, 4000); }
  };
}

function persistiCache() { localStorage.setItem(LS.cache, JSON.stringify({ ...S, ts: Date.now() })); }
function sheet(html) { $('#sheet-body').innerHTML = html; $('#sheet').classList.remove('hidden'); }
function chiudi() { $('#sheet').classList.add('hidden'); F = null; }

/* ---------------- avvio ---------------- */
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); window.scrollTo(0,0); });
$('#fab').onclick = () => apriForm(null);
$('#fab').innerHTML = svgIcon('add', 30);
document.querySelectorAll('.ni').forEach(n => n.innerHTML = svgIcon(n.dataset.i, 24));
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') chiudi(); });
window.addEventListener('online', () => caricaDati());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && getCfg()) caricaDati(); });

try { const c = JSON.parse(localStorage.getItem(LS.cache)); if (c) S = c; } catch {}
render();
applicaTema(temaAttuale());
initBlocco();
// chiede a Chrome di non cancellare i dati dell'app (URL, token, cache, movimenti in attesa) quando manca spazio.
// Su Chrome non compare nessuna richiesta: decide il browser (web.dev/articles/persistent-storage).
async function chiediPersistenza() {
  try { if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch {}
}
if (getCfg()) chiediPersistenza();
$('#btn-set').innerHTML = svgIcon('settings', 22); $('#btn-set').onclick = apriImpostazioni;
if (getCfg()) caricaDati();
if (getCfg() && new URLSearchParams(location.search).get('nuovo') === '1') { history.replaceState(null, '', location.pathname); apriForm(null); }
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
