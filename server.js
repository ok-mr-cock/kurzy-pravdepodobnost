'use strict';
// Sázky na kurzy – bez externích závislostí (jen vestavěné moduly Node.js)
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const TEACHER_PASSWORD = process.env.TEACHER_PASSWORD || 'ucitel';
const DATA_FILE = path.join(process.env.DATA_DIR || __dirname, 'data.json');
const START_BALANCE = 1000;
const PUBLIC = path.join(__dirname, 'public');

// Struktura kola: 1. událost má 3 kurzy (výhra/remíza/prohra), další tři mají 2 kurzy (ano/ne)
const LABELS = [
  ['Výhra', 'Remíza', 'Prohra'],
  ['Ano', 'Ne'],
  ['Ano', 'Ne'],
  ['Ano', 'Ne']
];

let state = { players: {}, round: null, roundCounter: 0 };
try { state = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch (e) { /* nový start */ }

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => fs.writeFile(DATA_FILE, JSON.stringify(state), () => {}), 200);
}

class HttpError extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}

const normName = n => String(n || '').trim().replace(/\s+/g, ' ').slice(0, 20);
const keyOf = n => n.toLocaleLowerCase('cs');

function auth(b) {
  const name = normName(b.name);
  const k = keyOf(name);
  const p = state.players[k];
  if (!p || p.pin !== String(b.pin || '')) throw new HttpError(401, 'Nesprávné jméno nebo PIN.');
  return { p, k };
}
function teacherAuth(b) {
  if (String(b.password || '') !== TEACHER_PASSWORD) throw new HttpError(401, 'Špatné heslo.');
}

function leaderboard() {
  return Object.values(state.players)
    .map(p => ({ name: p.name, balance: p.balance }))
    .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name, 'cs'));
}

const round2 = x => Math.round(x * 100) / 100;

// Průměr odhadů pravděpodobností (v %) a anonymní seřazené hodnoty pro grafy
function computeStats(r) {
  const est = r.estimates || {};
  const keys = Object.keys(est).filter(k => state.players[k]);
  const n = keys.length;
  const values = r.markets.map((mk, mi) => mk.labels.map((_, oi) =>
    keys.map(k => est[k][mi][oi]).sort((a, b) => a - b)));
  const mean = values.map(m => m.map(arr => n ? round2(arr.reduce((s, x) => s + x, 0) / n) : 0));
  return { n, values, mean };
}

function roundView(k) {
  const r = state.round;
  if (!r) return null;
  const v = { id: r.id, status: r.status, markets: r.markets, margin: r.margin || null,
    myEstimate: (r.estimates && r.estimates[k]) || null, myBets: r.bets[k] || [] };
  if (r.status !== 'estimating') v.est = computeStats(r);
  if (r.status === 'evaluated') {
    v.winners = r.winners;
    v.myResult = r.results[k] || null;
  }
  return v;
}

function playerView(p, k) {
  return {
    name: p.name,
    balance: p.balance,
    history: p.history.slice(-10),
    round: roundView(k),
    leaderboard: leaderboard()
  };
}

function parseOdds(x) {
  const n = Number(String(x).replace(',', '.').replace(/\s/g, ''));
  if (!isFinite(n) || n < 1.01 || n > 1000) return null;
  return Math.round(n * 100) / 100;
}

const handlers = {
  '/api/login': b => {
    const name = normName(b.name);
    const pin = String(b.pin || '');
    if (!name) throw new HttpError(400, 'Zadej jméno.');
    if (!/^\d{4}$/.test(pin)) throw new HttpError(400, 'PIN musí mít přesně 4 číslice.');
    const k = keyOf(name);
    let p = state.players[k];
    if (!p) {
      p = state.players[k] = { name, pin, balance: START_BALANCE, history: [] };
      save();
    } else if (p.pin !== pin) {
      throw new HttpError(401, 'Toto jméno už někdo používá a PIN nesedí.');
    }
    return { ok: true, name: p.name };
  },

  '/api/me': b => {
    const { p, k } = auth(b);
    return playerView(p, k);
  },

  '/api/estimate': b => {
    const { p, k } = auth(b);
    const r = state.round;
    if (!r || r.status !== 'estimating') throw new HttpError(400, 'Sběr odhadů teď neprobíhá.');
    const est = Array.isArray(b.est) ? b.est : [];
    if (est.length !== r.markets.length) throw new HttpError(400, 'Vyplň odhady u všech událostí.');
    const clean = est.map((row, mi) => {
      const n = r.markets[mi].labels.length;
      if (!Array.isArray(row) || row.length !== n) throw new HttpError(400, 'Vyplň odhady u všech událostí.');
      const vals = row.map(x => {
        const v = Number(String(x).replace(',', '.'));
        if (String(x).trim() === '' || !isFinite(v) || v < 0 || v > 100)
          throw new HttpError(400, `Událost ${mi + 1}: pravděpodobnost musí být číslo od 0 do 100.`);
        return round2(v);
      });
      const sum = round2(vals.reduce((a, c) => a + c, 0));
      if (Math.abs(sum - 100) > 0.01) throw new HttpError(400, `Událost ${mi + 1}: součet musí být 100 % (teď je ${sum}).`);
      return vals;
    });
    if (!r.estimates) r.estimates = {};
    r.estimates[k] = clean;
    save();
    return { ok: true };
  },

  '/api/bet': b => {
    const { p, k } = auth(b);
    const r = state.round;
    if (!r || r.status !== 'open') throw new HttpError(400, 'Sázení teď není otevřené.');
    const list = Array.isArray(b.bets) ? b.bets : [];
    const used = new Set();
    let sum = 0;
    const clean = [];
    for (const x of list) {
      const m = Number(x.m), o = Number(x.o), stake = Number(x.stake);
      if (!Number.isInteger(m) || !r.markets[m]) throw new HttpError(400, 'Neplatná událost.');
      if (!Number.isInteger(o) || o < 0 || o >= r.markets[m].odds.length) throw new HttpError(400, 'Neplatný kurz.');
      if (!Number.isInteger(stake) || stake < 1) throw new HttpError(400, 'Sázka musí být celé číslo od 1.');
      if (used.has(m)) throw new HttpError(400, 'U jedné události lze vsadit jen na jeden kurz.');
      used.add(m);
      sum += stake;
      clean.push({ m, o, stake });
    }
    if (sum > p.balance) throw new HttpError(400, `Vsázíš ${sum} bodů, ale máš jen ${p.balance}.`);
    if (clean.length) r.bets[k] = clean; else delete r.bets[k];
    save();
    return { ok: true, total: sum };
  },

  // ---------- učitel ----------
  '/api/teacher/state': b => {
    teacherAuth(b);
    const r = state.round;
    const out = { round: null, players: [], stats: [] };
    if (r) {
      out.round = { id: r.id, status: r.status, markets: r.markets, winners: r.winners || null,
        margin: r.margin || null, estimateCount: Object.keys(r.estimates || {}).filter(k => state.players[k]).length };
      if (r.status !== 'estimating') out.round.est = computeStats(r);
      out.stats = r.markets.map((mk, mi) => mk.labels.map((_, oi) => {
        let count = 0, sum = 0;
        for (const k of Object.keys(r.bets)) {
          for (const bet of r.bets[k]) if (bet.m === mi && bet.o === oi) { count++; sum += bet.stake; }
        }
        return { count, sum };
      }));
    }
    out.players = Object.entries(state.players).map(([k, p]) => ({
      name: p.name,
      balance: p.balance,
      estimated: !!(r && r.estimates && r.estimates[k]),
      bets: r && r.bets[k] ? r.bets[k].length : 0,
      staked: r && r.bets[k] ? r.bets[k].reduce((s, x) => s + x.stake, 0) : 0,
      delta: r && r.status === 'evaluated' && r.results[k] ? r.results[k].delta : null
    })).sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name, 'cs'));
    return out;
  },

  '/api/teacher/round': b => {
    teacherAuth(b);
    if (state.round && state.round.status !== 'evaluated') throw new HttpError(400, 'Nejdřív vyhodnoť nebo zruš běžící kolo.');
    const input = Array.isArray(b.markets) ? b.markets : [];
    const markets = [];
    for (let i = 0; i < LABELS.length; i++) {
      const text = String((input[i] && input[i].text) || '').trim().slice(0, 200);
      if (!text) continue;
      markets.push({ text, labels: LABELS[i] });
    }
    if (!markets.length) throw new HttpError(400, 'Napiš alespoň jednu událost.');
    state.roundCounter = (state.roundCounter || 0) + 1;
    state.round = { id: state.roundCounter, status: 'estimating', markets, estimates: {}, bets: {}, results: {}, winners: null, margin: null };
    save();
    return { ok: true };
  },

  // p' = průměr + marže (procentní body), kurz = 1 / p'
  '/api/teacher/publish': b => {
    teacherAuth(b);
    const r = state.round;
    if (!r || r.status !== 'collected') throw new HttpError(400, 'Nejdřív ukonči sběr odhadů.');
    const st = computeStats(r);
    if (!st.n) throw new HttpError(400, 'Nikdo zatím neodevzdal odhad.');
    const margin = Number(String(b.margin).replace(',', '.'));
    if (!isFinite(margin) || margin < 0 || margin > 50) throw new HttpError(400, 'Marže musí být číslo od 0 do 50 (%).');
    r.margin = margin;
    r.markets.forEach((mk, mi) => {
      mk.mean = st.mean[mi];
      mk.pm = st.mean[mi].map(m => round2(m + margin));
      mk.odds = st.mean[mi].map(m => {
        const p = (m + margin) / 100;
        return Math.min(1000, Math.max(1.01, Math.round(100 / p) / 100));
      });
    });
    r.status = 'open';
    save();
    return { ok: true };
  },

  '/api/teacher/status': b => {
    teacherAuth(b);
    const r = state.round;
    if (!r || r.status === 'evaluated') throw new HttpError(400, 'Není co měnit.');
    const allowed = { estimating: ['collected'], collected: ['estimating'], open: ['closed'], closed: ['open'] };
    if (!(allowed[r.status] || []).includes(b.status)) throw new HttpError(400, 'Tento přechod není možný.');
    r.status = b.status;
    save();
    return { ok: true };
  },

  '/api/teacher/cancel': b => {
    teacherAuth(b);
    if (!state.round || state.round.status === 'evaluated') throw new HttpError(400, 'Není co rušit.');
    state.round = null;
    save();
    return { ok: true };
  },

  '/api/teacher/evaluate': b => {
    teacherAuth(b);
    const r = state.round;
    if (!r || r.status === 'evaluated') throw new HttpError(400, 'Není co vyhodnotit.');
    const res = b.results;
    if (!Array.isArray(res) || res.length !== r.markets.length) throw new HttpError(400, 'Vyber výsledek u každé události.');
    res.forEach((w, i) => {
      if (!Number.isInteger(w) || w < -1 || w >= r.markets[i].odds.length) throw new HttpError(400, 'Vyber výsledek u každé události.');
    });
    r.results = {};
    for (const k of Object.keys(r.bets)) {
      const p = state.players[k];
      if (!p) continue;
      let delta = 0;
      const details = r.bets[k].map(bet => {
        const w = res[bet.m];
        let d, st;
        if (w === -1) { d = 0; st = 'void'; }
        else if (w === bet.o) { d = Math.round(bet.stake * (r.markets[bet.m].odds[bet.o] - 1)); st = 'won'; }
        else { d = -bet.stake; st = 'lost'; }
        delta += d;
        return { m: bet.m, o: bet.o, stake: bet.stake, status: st, delta: d };
      });
      p.balance += delta;
      p.history.push({ round: r.id, delta });
      r.results[k] = { delta, details };
    }
    r.winners = res;
    r.status = 'evaluated';
    save();
    return { ok: true };
  },

  '/api/teacher/remove-player': b => {
    teacherAuth(b);
    const k = keyOf(normName(b.name));
    delete state.players[k];
    if (state.round) { delete state.round.bets[k]; delete state.round.results[k]; if (state.round.estimates) delete state.round.estimates[k]; }
    save();
    return { ok: true };
  },

  '/api/teacher/reset': b => {
    teacherAuth(b);
    if (b.what === 'all') {
      state = { players: {}, round: null, roundCounter: 0 };
    } else {
      for (const p of Object.values(state.players)) { p.balance = START_BALANCE; p.history = []; }
      state.round = null;
      state.roundCounter = 0;
    }
    save();
    return { ok: true };
  }
};

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];

  if (req.method === 'POST' && handlers[url]) {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => {
      try {
        const b = data ? JSON.parse(data) : {};
        send(res, 200, handlers[url](b));
      } catch (e) {
        if (e instanceof HttpError) send(res, e.status, { error: e.message });
        else if (e instanceof SyntaxError) send(res, 400, { error: 'Neplatná data.' });
        else { console.error(e); send(res, 500, { error: 'Chyba serveru.' }); }
      }
    });
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }

  let rel = url === '/' ? '/index.html' : url === '/ucitel' ? '/ucitel.html' : url;
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Nenalezeno'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
});

server.listen(PORT, () => console.log(`Server běží na portu ${PORT}`));
