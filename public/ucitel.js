'use strict';
const $ = s => document.querySelector(s);
let pw = sessionStorage.getItem('pw') || '';
let lastSig = null, timer = null, S = null;
const el = H; // pomocník z charts.js
const sign = n => (n > 0 ? '+' : '') + n;

async function api(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw, ...(body || {}) }) });
  const j = await r.json().catch(() => ({ error: 'Chyba spojení.' }));
  if (!r.ok) { const e = new Error(j.error || 'Chyba.'); e.status = r.status; throw e; }
  return j;
}

// ---- formulář nového kola ----
const FORM = [
  { title: '1. událost (zápas): výhra / remíza / prohra' },
  { title: '2. událost: ano / ne' },
  { title: '3. událost: ano / ne' },
  { title: '4. událost: ano / ne' }
];
const formInputs = FORM.map(f => {
  const text = el('input', { placeholder: 'Text události', maxLength: 200 });
  $('#form').append(el('div', { className: 'market' }, el('div', { className: 'mtext', textContent: f.title }), text));
  return text;
});
$('#createBtn').onclick = async () => {
  $('#createErr').textContent = '';
  try {
    await api('/api/teacher/round', { markets: formInputs.map(t => ({ text: t.value })) });
    formInputs.forEach(t => t.value = '');
    poll();
  } catch (e) { $('#createErr').textContent = e.message; }
};

// ---- přihlášení ----
$('#pwBtn').onclick = () => { pw = $('#pw').value; sessionStorage.setItem('pw', pw); poll(); };
$('#pw').addEventListener('keydown', e => { if (e.key === 'Enter') $('#pwBtn').click(); });

async function poll() {
  try {
    S = await api('/api/teacher/state');
    $('#login').classList.add('hidden');
    $('#main').classList.remove('hidden');
    render();
    if (!timer) timer = setInterval(poll, 3000);
  } catch (e) {
    if (e.status === 401) {
      clearInterval(timer); timer = null;
      $('#main').classList.add('hidden'); $('#login').classList.remove('hidden');
      $('#pwErr').textContent = pw ? e.message : '';
    }
  }
}

async function act(url, body, confirmText) {
  if (confirmText && !confirm(confirmText)) return;
  try { await api(url, body); lastSig = null; poll(); } catch (e) { alert(e.message); }
}

function render() {
  const r = S.round;
  $('#newRound').classList.toggle('hidden', !!r && r.status !== 'evaluated');
  const sig = r ? r.id + ':' + r.status : 'none';
  if (sig !== lastSig) { lastSig = sig; buildCtl(); buildCharts(); }
  $('#roundCtl').classList.toggle('hidden', !r);
  $('#charts').classList.toggle('hidden', !(r && r.status === 'collected'));
  $('#stats').classList.toggle('hidden', !r || r.status === 'collected');
  if (r) buildStats();
  buildPlayers();
}

function buildCharts() {
  const r = S.round, box = $('#charts');
  box.innerHTML = '';
  if (!r || !r.est) return;
  box.append(el('h2', { textContent: 'Odhady žáků' }),
    el('p', { className: 'muted', textContent: `Odhadovalo ${r.est.n} žáků. Modré body jsou jednotlivé odhady, červená čára je průměr.` }));
  r.markets.forEach((mk, mi) => box.append(el('div', { className: 'mtext', textContent: mk.text }), drawChart(mk, mi, r.est)));
}

function buildCtl() {
  const r = S.round, box = $('#roundCtl');
  box.innerHTML = '';
  if (!r) return;
  const names = {
    estimating: ['b-closed', 'Sběr odhadů'], collected: ['b-ev', 'Sběr ukončen'],
    open: ['b-open', 'Sázení otevřeno'], closed: ['b-closed', 'Sázení uzavřeno'], evaluated: ['b-ev', 'Vyhodnoceno']
  }[r.status];
  box.append(el('div', { className: 'top' }, el('h2', { textContent: 'Kolo ' + r.id }), el('span', { className: 'badge ' + names[0], textContent: names[1] })));
  const cancelBtn = (txt) => el('button', { className: 'sec', textContent: 'Zrušit kolo', onclick: () => act('/api/teacher/cancel', {}, txt) });

  if (r.status === 'estimating') {
    box.append(el('p', { className: 'muted', textContent: 'Žáci teď odhadují pravděpodobnosti. Až budou hotovi, ukonči sběr, zobrazí se grafy.' }),
      el('div', { className: 'row' },
        el('button', { textContent: 'Ukončit sběr', onclick: () => act('/api/teacher/status', { status: 'collected' }) }),
        cancelBtn('Opravdu zrušit kolo? Odhady se zahodí.')));
  } else if (r.status === 'collected') {
    box.append(el('p', { className: 'muted', textContent: 'Kurz = 1 / p, kde p je průměr odhadů zvýšený o marži (procentní body přičtené ke každému výsledku).' }));
    const margin = el('input', { value: '3,5', inputMode: 'decimal', style: 'max-width:100px' });
    const prev = el('div');
    const err = el('p', { className: 'err' });
    const renderPrev = () => {
      prev.innerHTML = '';
      const mg = Number(String(margin.value).replace(',', '.'));
      if (!isFinite(mg) || mg < 0 || mg > 50) { prev.append(el('p', { className: 'err', textContent: 'Marže musí být číslo od 0 do 50.' })); return; }
      r.markets.forEach((mk, mi) => {
        const c = calcOdds(r.est.mean[mi], mg);
        prev.append(el('div', { className: 'mtext', style: 'margin-top:10px', textContent: mk.text }),
          oddsTable({ labels: mk.labels, mean: r.est.mean[mi], pm: c.pm, odds: c.odds }, mg));
      });
    };
    margin.oninput = renderPrev;
    renderPrev();
    box.append(el('div', { className: 'row' }, el('label', { textContent: 'Marže (%):' }), margin), prev, err,
      el('div', { className: 'row', style: 'margin-top:10px' },
        el('button', { textContent: 'Vytvořit kurzy a otevřít sázení', onclick: async () => {
          err.textContent = '';
          try { await api('/api/teacher/publish', { margin: margin.value }); lastSig = null; poll(); } catch (e) { err.textContent = e.message; }
        } }),
        el('button', { className: 'sec', textContent: 'Znovu otevřít sběr', onclick: () => act('/api/teacher/status', { status: 'estimating' }) }),
        cancelBtn('Opravdu zrušit kolo?')));
  } else if (r.status === 'open') {
    box.append(el('p', { className: 'muted', textContent: 'Žáci teď mohou sázet. Až budou hotovi, uzavři sázení.' }),
      el('div', { className: 'row' },
        el('button', { textContent: 'Uzavřít sázení', onclick: () => act('/api/teacher/status', { status: 'closed' }) }),
        cancelBtn('Opravdu zrušit kolo? Sázky se zahodí a nikomu se nic nestrhne.')));
  } else if (r.status === 'closed') {
    box.append(el('p', { className: 'muted', textContent: 'U každé události označ, co nastalo.' }));
    const selects = r.markets.map(mk => {
      const s = el('select', {}, el('option', { value: '', textContent: '— vyber výsledek —' }),
        mk.labels.map((l, i) => el('option', { value: String(i), textContent: `${l} (kurz ${fmtOdds(mk.odds[i])})` })),
        el('option', { value: '-1', textContent: 'Zrušeno (vrátit vklady)' }));
      box.append(el('div', { className: 'market' }, el('div', { className: 'mtext', textContent: mk.text }), s));
      return s;
    });
    const err = el('p', { className: 'err' });
    box.append(err, el('div', { className: 'row' },
      el('button', { textContent: 'Vyhodnotit kolo', onclick: () => {
        if (selects.some(s => s.value === '')) { err.textContent = 'Vyber výsledek u všech událostí.'; return; }
        act('/api/teacher/evaluate', { results: selects.map(s => Number(s.value)) }, 'Vyhodnotit? Body se hned přičtou a odečtou, nelze vrátit.');
      } }),
      el('button', { className: 'sec', textContent: 'Znovu otevřít sázení', onclick: () => act('/api/teacher/status', { status: 'open' }) }),
      cancelBtn('Opravdu zrušit kolo? Sázky se zahodí.')));
  } else {
    box.append(el('p', { className: 'muted', textContent: 'Kolo je vyhodnocené. Nahoře můžeš zadat další.' }));
  }
}

function buildStats() {
  const r = S.round, box = $('#stats');
  box.innerHTML = '';
  if (r.status === 'estimating') {
    box.append(el('h2', { textContent: 'Odhady' }), el('p', { textContent: `Odevzdalo ${r.estimateCount} z ${S.players.length} žáků.` }));
    return;
  }
  if (r.status === 'collected') return;
  box.append(el('h2', { textContent: 'Kolik se vsadilo' }));
  r.markets.forEach((mk, mi) => {
    const t = el('table', {}, el('tr', {}, el('th', { textContent: mk.text }), el('th', { className: 'n', textContent: 'Kurz' }), el('th', { className: 'n', textContent: 'Žáků' }), el('th', { className: 'n', textContent: 'Body' })));
    mk.labels.forEach((l, oi) => {
      const st = S.stats[mi][oi];
      const win = r.winners && r.winners[mi] === oi;
      t.append(el('tr', {}, el('td', { textContent: (win ? '✓ ' : '') + l, style: win ? 'font-weight:700;color:var(--good)' : '' }),
        el('td', { className: 'n', textContent: fmtOdds(mk.odds[oi]) }), el('td', { className: 'n', textContent: st.count }), el('td', { className: 'n', textContent: st.sum })));
    });
    box.append(t, el('div', { style: 'height:10px' }));
  });
}

function buildPlayers() {
  const t = $('#players');
  t.innerHTML = '';
  const r = S.round;
  const est = r && (r.status === 'estimating' || r.status === 'collected');
  const ev = r && r.status === 'evaluated';
  t.append(el('tr', {}, el('th', { textContent: 'Jméno' }), el('th', { className: 'n', textContent: 'Body' }),
    el('th', { className: 'n', textContent: est ? 'Odhad' : ev ? 'Poslední kolo' : 'Vsazeno' }), el('th')));
  S.players.forEach(p => {
    let last;
    if (est) last = p.estimated ? '✓' : '–';
    else if (ev) last = p.delta === null ? '–' : el('span', { className: p.delta >= 0 ? 'plus' : 'minus', textContent: sign(p.delta) });
    else last = p.bets ? p.staked + ' (' + p.bets + '×)' : '–';
    t.append(el('tr', {}, el('td', { textContent: p.name }), el('td', { className: 'n', textContent: p.balance }),
      el('td', { className: 'n' }, last),
      el('td', { className: 'n' }, el('button', { className: 'sec', textContent: '✕', title: 'Odstranit žáka', onclick: () => act('/api/teacher/remove-player', { name: p.name }, `Odstranit žáka ${p.name}?`) }))));
  });
  $('#noPlayers').textContent = S.players.length ? '' : 'Zatím se nikdo nepřihlásil.';
}

$('#resetPts').onclick = () => act('/api/teacher/reset', { what: 'points' }, 'Vrátit všem 1000 bodů a zrušit běžící kolo?');
$('#resetAll').onclick = () => act('/api/teacher/reset', { what: 'all' }, 'Smazat všechny žáky i kolo?');

if (pw) poll();
