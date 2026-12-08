'use strict';
// Sdílené funkce pro grafy odhadů a výpočet kurzů (používá žák i učitel)
function H(tag, props, ...kids) {
  const e = document.createElement(tag);
  Object.assign(e, props || {});
  kids.flat().forEach(k => e.append(k));
  return e;
}
function svgEl(tag, attrs, text) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  return e;
}
const fmtN = n => String(Math.round(n * 10) / 10).replace('.', ',');
const fmtOdds = n => (Math.round(n * 100) / 100).toFixed(2).replace('.', ',');

// Stejný vzorec jako na serveru: p' = průměr + marže (procentní body), kurz = 1 / p'
function calcOdds(mean, margin) {
  const pm = mean.map(m => Math.round((m + margin) * 100) / 100);
  const odds = mean.map(m => {
    const p = (m + margin) / 100;
    return Math.min(1000, Math.max(1.01, Math.round(100 / p) / 100));
  });
  return { pm, odds };
}

// Graf jedné události: modré body = odhady žáků, červená čára = průměr
function drawChart(mk, mi, st) {
  const W = 600, L = 80, R = 24, rowH = 70, top = 10;
  const H2 = top + mk.labels.length * rowH + 34;
  const x = p => L + p * (W - L - R) / 100;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H2}`, width: '100%', role: 'img' });
  [0, 25, 50, 75, 100].forEach(t => {
    svg.append(svgEl('line', { x1: x(t), x2: x(t), y1: top, y2: H2 - 30, stroke: '#dde2ee' }));
    svg.append(svgEl('text', { x: x(t), y: H2 - 12, 'text-anchor': 'middle', 'font-size': 12, fill: '#6b7488' }, t + ' %'));
  });
  mk.labels.forEach((lab, oi) => {
    const cy = top + oi * rowH + rowH / 2 + 6;
    svg.append(svgEl('line', { x1: x(0), x2: x(100), y1: cy, y2: cy, stroke: '#eef1f9', 'stroke-width': 2 }));
    svg.append(svgEl('text', { x: L - 8, y: cy + 4, 'text-anchor': 'end', 'font-size': 13, 'font-weight': 700, fill: '#1c2333' }, lab));
    st.values[mi][oi].forEach((v, i) => {
      const jy = ((i * 37) % 23 - 11) * 1.2;
      svg.append(svgEl('circle', { cx: x(v), cy: cy + jy, r: 5, fill: '#2f6df6', 'fill-opacity': 0.35 }));
    });
    const m = st.mean[mi][oi];
    svg.append(svgEl('line', { x1: x(m), x2: x(m), y1: cy - 26, y2: cy + 26, stroke: '#d63a3a', 'stroke-width': 3 }));
    const right = m > 70;
    svg.append(svgEl('text', { x: x(m) + (right ? -6 : 6), y: cy - 28, 'text-anchor': right ? 'end' : 'start', 'font-size': 12, 'font-weight': 700, fill: '#d63a3a' }, 'Ø ' + fmtN(m) + ' %'));
  });
  return svg;
}

// Tabulka: průměr, průměr + marže, kurz
function oddsTable(mk, margin) {
  const t = H('table', {}, H('tr', {},
    H('th', { textContent: 'Výsledek' }), H('th', { className: 'n', textContent: 'Průměr' }),
    H('th', { className: 'n', textContent: '+ marže ' + fmtN(margin) + ' %' }), H('th', { className: 'n', textContent: 'Kurz = 1 / p' })));
  mk.labels.forEach((l, i) => t.append(H('tr', {},
    H('td', { textContent: l }), H('td', { className: 'n', textContent: fmtN(mk.mean[i]) + ' %' }),
    H('td', { className: 'n', textContent: fmtN(mk.pm[i]) + ' %' }), H('td', { className: 'n', textContent: fmtOdds(mk.odds[i]) }))));
  return t;
}
