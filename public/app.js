'use strict';
const $ = s => document.querySelector(s);
let creds = null;
try { creds = JSON.parse(localStorage.getItem('sazky') || 'null'); } catch (e) {}
let data = null, lastSig = null, sel = {}, est = [], dirty = false, timer = null;

const el = H; // pomocník z charts.js
const fmt = n => String(n).replace('.', ',');
const sign = n => (n > 0 ? '+' : '') + n;
const num = s => { const t = String(s).trim().replace(',', '.'); if (t === '') return null; const v = Number(t); return isFinite(v) ? v : null; };
const fmt2 = v => String(Math.round(v * 100) / 100).replace('.', ',');

async function api(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({ error: 'Chyba spojení.' }));
  if (!r.ok) { const e = new Error(j.error || 'Chyba.'); e.status = r.status; throw e; }
  return j;
}

$('#loginBtn').onclick = async () => {
  $('#loginErr').textContent = '';
  try {
    const name = $('#name').value, pin = $('#pin').value;
    const r = await api('/api/login', { name, pin });
    creds = { name: r.name, pin };
    localStorage.setItem('sazky', JSON.stringify(creds));
    start();
  } catch (e) { $('#loginErr').textContent = e.message; }
};
$('#logout').onclick = () => { localStorage.removeItem('sazky'); creds = null; clearInterval(timer); lastSig = null; sel = {}; est = []; show(); };

function show() {
  $('#login').classList.toggle('hidden', !!creds);
  $('#game').classList.toggle('hidden', !creds);
}
function start() { show(); refresh(); clearInterval(timer); timer = setInterval(refresh, 3000); }

async function refresh() {
  try { data = await api('/api/me', creds); render(); }
  catch (e) {
    if (e.status === 401) { localStorage.removeItem('sazky'); creds = null; clearInterval(timer); show(); $('#loginErr').textContent = e.message; }
  }
}

function render() {
  $('#who').textContent = data.name;
  $('#bal').textContent = data.balance;

  const board = $('#board');
  board.innerHTML = '';
  data.leaderboard.forEach((p, i) => {
    board.append(el('tr', { className: p.name === data.name ? 'me' : '' },
      el('td', { textContent: i + 1 + '.' }), el('td', { textContent: p.name }), el('td', { className: 'n', textContent: p.balance })));
  });

  const h = $('#hist');
  h.innerHTML = '';
  if (!data.history.length) h.textContent = 'Zatím žádné vyhodnocené kolo.';
  data.history.slice().reverse().forEach(x => {
    h.append(el('div', {}, `Kolo ${x.round}: `, el('span', { className: x.delta >= 0 ? 'plus' : 'minus', textContent: sign(x.delta) + ' b.' })));
  });

  const r = data.round;
  const sig = r ? r.id + ':' + r.status : 'none';
  if (sig !== lastSig) {
    lastSig = sig;
    sel = {}; est = []; dirty = false;
    if (r) {
      r.myBets.forEach(b => { sel[b.m] = { o: b.o, stake: String(b.stake) }; });
      est = r.markets.map((mk, mi) => mk.labels.map((_, oi) => r.myEstimate ? fmt2(r.myEstimate[mi][oi]) : ''));
    }
    buildRound();
  }
}

function chartsCard(r, opened) {
  const d = el('details', { className: 'card' });
  d.open = opened;
  d.append(el('summary', { textContent: 'Odhady třídy' + (r.margin !== null && r.status !== 'collected' ? ' a vznik kurzů' : ''), style: 'font-weight:700;cursor:pointer' }),
    el('p', { className: 'muted', textContent: `Odhadovalo ${r.est.n} žáků. Modré body jsou jednotlivé odhady, červená čára je průměr.` }));
  r.markets.forEach((mk, mi) => {
    d.append(el('div', { className: 'mtext', textContent: mk.text }), drawChart(mk, mi, r.est));
    if (mk.odds) d.append(oddsTable(mk, r.margin));
  });
  return d;
}

function fillEstimate(card, r) {
  card.append(el('p', { className: 'muted', textContent: 'Odhadni v procentech, s jakou pravděpodobností nastane každý výsledek. U každé události musí být součet 100 %. Odhady ostatních uvidíš až po ukončení sběru.' }));
  r.markets.forEach((mk, mi) => {
    const sumEl = el('div', { className: 'muted' });
    const n = mk.labels.length;
    const inputs = [];
    const updSum = () => {
      const s = est[mi].reduce((a, x) => a + (num(x) || 0), 0);
      const ok = Math.abs(s - 100) < 0.01;
      sumEl.textContent = `Součet: ${fmt2(s)} %`;
      sumEl.style.color = ok ? 'var(--good)' : 'var(--bad)';
    };
    const row = el('div', { className: 'row' });
    mk.labels.forEach((l, oi) => {
      const inp = el('input', { type: 'text', inputMode: 'decimal', placeholder: '%', value: est[mi][oi] });
      inputs.push(inp);
      inp.oninput = () => {
        est[mi][oi] = inp.value; dirty = true;
        if (n === 2) {
          const v = num(inp.value), other = 1 - oi;
          if (v !== null && v >= 0 && v <= 100) est[mi][other] = fmt2(100 - v); else est[mi][other] = '';
          inputs[other].value = est[mi][other];
        } else {
          const empties = est[mi].map((s, i) => (i !== oi && String(s).trim() === '') ? i : -1).filter(i => i >= 0);
          if (empties.length === 1) {
            const others = est[mi].reduce((a, x, i) => i === empties[0] ? a : a + (num(x) || 0), 0);
            if (others <= 100) { est[mi][empties[0]] = fmt2(100 - others); inputs[empties[0]].value = est[mi][empties[0]]; }
          }
        }
        updSum();
        $('#msg').textContent = '';
      };
      row.append(el('div', { className: 'grow' }, el('div', { className: 'muted', textContent: l + ' (%)' }), inp));
    });
    updSum();
    card.append(el('div', { className: 'market' }, el('div', { className: 'mtext', textContent: mk.text }), row, sumEl));
  });
  const msg = el('p', { id: 'msg', className: r.myEstimate ? 'ok' : 'err', textContent: r.myEstimate ? 'Odhad máš odeslaný. Do ukončení sběru ho můžeš změnit.' : '' });
  card.append(msg, el('button', { textContent: 'Odeslat odhad', onclick: sendEstimate }));
}

async function sendEstimate() {
  const msg = $('#msg');
  msg.className = 'err'; msg.textContent = '';
  for (let mi = 0; mi < est.length; mi++) {
    const vals = est[mi].map(num);
    if (vals.some(v => v === null || v < 0 || v > 100)) { msg.textContent = `Událost ${mi + 1}: vyplň všechna pole čísly od 0 do 100.`; return; }
    const s = vals.reduce((a, x) => a + x, 0);
    if (Math.abs(s - 100) > 0.01) { msg.textContent = `Událost ${mi + 1}: součet musí být 100 % (teď je ${fmt2(s)}).`; return; }
  }
  try {
    await api('/api/estimate', { ...creds, est });
    dirty = false;
    msg.className = 'ok';
    msg.textContent = 'Odesláno ✓ (do ukončení sběru můžeš odhad změnit)';
  } catch (e) { msg.textContent = e.message; }
}

function buildRound() {
  const box = $('#roundBox');
  box.innerHTML = '';
  const r = data.round;
  if (!r) { box.append(el('div', { className: 'card muted', textContent: 'Čekej, až učitel zadá další kolo…' })); return; }

  const badge = {
    estimating: ['b-closed', 'Sběr odhadů'], collected: ['b-ev', 'Sběr odhadů ukončen'],
    open: ['b-open', 'Sázení otevřeno'], closed: ['b-closed', 'Sázení uzavřeno, čeká se na výsledky'], evaluated: ['b-ev', 'Vyhodnoceno']
  }[r.status];
  const card = el('div', { className: 'card' },
    el('div', { className: 'top' }, el('h2', { textContent: 'Kolo ' + r.id }), el('span', { className: 'badge ' + badge[0], textContent: badge[1] })));

  if (r.status === 'estimating') { fillEstimate(card, r); box.append(card); return; }
  if (r.status === 'collected') {
    card.append(el('p', { className: 'muted', textContent: 'Sběr skončil. Učitel z průměru odhadů vytváří kurzy, za chvíli se objeví sázení.' }));
    box.append(card, chartsCard(r, true));
    return;
  }

  const open = r.status === 'open';
  r.markets.forEach((mk, mi) => {
    const m = el('div', { className: 'market' }, el('div', { className: 'mtext', textContent: mk.text }));
    const opts = el('div', { className: 'opts' });
    mk.odds.forEach((odd, oi) => {
      const b = el('button', { className: 'opt' }, el('span', { textContent: mk.labels[oi] }), el('b', { textContent: fmtOdds(odd) }));
      if (sel[mi] && sel[mi].o === oi) b.classList.add('sel');
      if (r.status === 'evaluated' && r.winners[mi] === oi) b.classList.add('win');
      b.disabled = !open;
      b.onclick = () => {
        if (sel[mi] && sel[mi].o === oi) delete sel[mi];
        else sel[mi] = { o: oi, stake: sel[mi] ? sel[mi].stake : '' };
        dirty = true;
        buildRound();
      };
      opts.append(b);
    });
    m.append(opts);

    if (sel[mi]) {
      const odd = mk.odds[sel[mi].o];
      const hint = el('span', { className: 'muted' });
      const upd = () => {
        const s = parseInt(sel[mi].stake, 10);
        hint.textContent = s > 0 ? `při výhře +${Math.round(s * (odd - 1))}` : '';
      };
      const inp = el('input', { type: 'number', min: 1, step: 1, inputMode: 'numeric', placeholder: 'sázka', value: sel[mi].stake, disabled: !open });
      inp.oninput = () => { sel[mi].stake = inp.value; dirty = true; upd(); totals(); };
      upd();
      m.append(el('div', { className: 'stake' }, inp, hint));
    }

    if (r.status === 'evaluated' && r.myResult) {
      const d = r.myResult.details.find(x => x.m === mi);
      if (d) m.append(el('div', { className: d.status === 'won' ? 'plus' : d.status === 'lost' ? 'minus' : 'muted',
        textContent: d.status === 'void' ? `Událost zrušena, vsazeno ${d.stake} se vrací.` : `Vsazeno ${d.stake}: ${sign(d.delta)} b.` }));
    }
    card.append(m);
  });

  if (open) {
    card.append(el('div', { id: 'sum', className: 'muted' }), el('p', { id: 'msg', className: 'err' }),
      el('button', { id: 'saveBtn', textContent: 'Uložit sázky', onclick: saveBets }));
  } else if (r.status === 'evaluated') {
    const d = r.myResult ? r.myResult.delta : 0;
    card.append(el('p', {}, 'Celkem v tomto kole: ', el('span', { className: d >= 0 ? 'plus' : 'minus', textContent: sign(d) + ' bodů' })));
  } else {
    card.append(el('p', { className: 'muted', textContent: 'Tvé uložené sázky platí. Počkej na vyhodnocení.' }));
  }
  box.append(card);
  if (r.est) box.append(chartsCard(r, false));
  if (open) totals();
}

function totals() {
  const sum = Object.values(sel).reduce((s, x) => s + (parseInt(x.stake, 10) > 0 ? parseInt(x.stake, 10) : 0), 0);
  const s = $('#sum');
  if (!s) return;
  s.textContent = `Vsazeno ${sum} z ${data.balance} bodů` + (dirty ? ' (neuloženo!)' : '');
  s.style.color = sum > data.balance ? 'var(--bad)' : '';
  $('#saveBtn').disabled = sum > data.balance;
}

async function saveBets() {
  const msg = $('#msg');
  msg.className = 'err'; msg.textContent = '';
  const bets = [];
  for (const [m, x] of Object.entries(sel)) {
    const stake = Number(x.stake);
    if (!Number.isInteger(stake) || stake < 1) { msg.textContent = 'U každého vybraného kurzu zadej sázku (celé číslo od 1), nebo kurz zruš kliknutím.'; return; }
    bets.push({ m: Number(m), o: x.o, stake });
  }
  try {
    await api('/api/bet', { ...creds, bets });
    dirty = false;
    totals();
    msg.className = 'ok';
    msg.textContent = 'Uloženo ✓';
  } catch (e) { msg.textContent = e.message; }
}

show();
if (creds) start();
