// ルート index.html のカードに使う世界地図のサムネイル thumb.svg を素材から作る。
// （japan.svg・okinawa.svg と同じ見た目: 緑の陸地に白い境界線。ゲームと同じ大西洋中心・メルカトル・緯度±80度クリップ）
//
//   node tools/build-thumb.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Geo = require('../js/geo.js');

const W = 1000;          // 出力の幅[px]
const TOL = 1.6;         // 簡略化の許容誤差[px]（カードでは幅 300〜600px 程度に縮小表示される）
const MIN_AREA = 14;     // これより小さい島は描かない[px²]

const geojson = JSON.parse(readFileSync(new URL('../data/world_countries_simplified.geojson', import.meta.url), 'utf8'));
const world = Geo.buildWorld(geojson);
const b = world.fitBox; // 南極以外の全陸地（ゲームの初期の全体表示と同じ範囲）
const s = W / (b[2] - b[0]);
const H = Math.round((b[3] - b[1]) * s);

// Ramer–Douglas–Peucker（閉じたリング、点は [x, y]）
function rdp(pts, tol) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  let far = 0, fd = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
    if (d > fd) { fd = d; far = i; }
  }
  keep[far] = 1;
  const stack = [[0, far], [far, pts.length]];
  while (stack.length) {
    const [a, e] = stack.pop();
    const p0 = pts[a], p1 = pts[e % pts.length];
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dx, dy) || 1e-12;
    let md = -1, mi = -1;
    for (let i = a + 1; i < e; i++) {
      const d = Math.abs((pts[i][0] - p0[0]) * dy - (pts[i][1] - p0[1]) * dx) / L;
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol) { keep[mi] = 1; stack.push([a, mi], [mi, e]); }
  }
  return pts.filter((_, i) => keep[i]);
}

let paths = [], points = 0;
for (const c of world.countries) {
  if (Geo.latOfY(c.center[1]) < -60) continue; // 南極は描かない（ゲームの初期表示と同じ）
  let d = '';
  for (const part of c.parts) {
    if (part.area * s * s < MIN_AREA) continue;
    for (const r of part.rings) {
      const pts = [];
      for (let i = 0; i < r.length; i += 2) pts.push([Math.round((r[i] - b[0]) * s), Math.round((r[i + 1] - b[1]) * s)]);
      const simple = rdp(pts, TOL).filter((p, i, a) => i === 0 || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]);
      if (simple.length < 3) continue;
      points += simple.length;
      d += 'M' + simple.map((p) => p[0] + ',' + p[1]).join('L') + 'Z';
    }
  }
  if (d) paths.push(`<path d="${d}" fill="#58ae1d" stroke="#ffffff" stroke-width="1.2" stroke-linejoin="round" fill-rule="evenodd"/>`);
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img">${paths.join('')}</svg>\n`;
const out = new URL('../thumb.svg', import.meta.url);
writeFileSync(out, svg);
console.log('wrote', out.pathname, svg.length + ' bytes', paths.length + ' countries', points + ' points', `${W}×${H}`);
