// データと吸着判定の検証（Node だけで動く。依存パッケージなし）
//
//   node tools/verify.mjs
//
// 確認すること:
//   - geojson が 47 feature で、id 1〜47 が重複なく揃い、座標がすべて有効
//   - data/prefectures_simplified.js が geojson と同一内容（包んでいるだけ）
//   - js/geo.js の判定で、全47県が全体表示〜最大拡大の各倍率で
//       正解位置ではまる／許容内のずれではまる／県1つ分ずれるとはまらない／他県の位置ではまらない
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Geo = require('../js/geo.js');

const errors = [];
const geoText = readFileSync(new URL('../data/prefectures_simplified.geojson', import.meta.url), 'utf8');
const geojson = JSON.parse(geoText);

// 1. geojson そのもの
const feats = geojson.features || [];
if (geojson.type !== 'FeatureCollection') errors.push('FeatureCollection ではない');
if (feats.length !== 47) errors.push(`feature 数 ${feats.length}（47 のはず）`);
const ids = feats.map((f) => Number(f.properties && f.properties.id)).sort((a, b) => a - b);
for (let i = 1; i <= 47; i++) if (ids[i - 1] !== i) { errors.push(`id が 1〜47 で揃っていない（${ids.join(',')}）`); break; }
let points = 0;
for (const f of feats) {
  const g = f.geometry || {};
  const polys = g.type === 'MultiPolygon' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates] : null;
  if (!polys || !polys.length) { errors.push(`${f.properties.id}: ポリゴンがない`); continue; }
  for (const poly of polys) for (const ring of poly) {
    if (ring.length < 4) errors.push(`${f.properties.id}: 点が少なすぎるリング`);
    for (const [lon, lat] of ring) {
      points++;
      if (!(lon >= 120 && lon <= 155 && lat >= 20 && lat <= 46)) { errors.push(`${f.properties.id}: 範囲外の座標 ${lon},${lat}`); break; }
    }
  }
}

// 2. <script> 用ラッパーが同一内容か
const jsText = readFileSync(new URL('../data/prefectures_simplified.js', import.meta.url), 'utf8');
const m = jsText.match(/window\.PREF_GEOJSON = ([\s\S]*);\s*$/);
if (!m) errors.push('data/prefectures_simplified.js の形式が想定外');
else if (m[1] !== geoText.trim()) errors.push('data/prefectures_simplified.js が geojson と一致しない（node tools/build-data.mjs で作り直す）');

// 3. 判定ロジック（iPad 横 1366×1024 の地図領域で全体表示〜最大14倍）
const world = Geo.buildWorld(geojson);
const mapW = 1366, mapH = 1024 - 192; // game.js のトレイ高さ（安全領域なし）に合わせた地図領域
const fit = Geo.fitScale(world, mapW, mapH, Math.round(Math.min(mapW, mapH) * 0.03));
const scales = [0.85, 1, 2, 4, 8, 14].map((k) => fit * k);
const r = Geo.selfTest(world, scales);
errors.push(...r.errors);

console.table(r.rows.map((x) => ({
  id: x.id, name: x.name, parts: x.parts, pieceParts: x.pieceParts, sizeKm: x.sizeKm,
  'tol km (min〜max)': `${x.tolKmMin}〜${x.tolKmMax}`, checks: x.checks, ok: x.ok,
})));
const totalChecks = r.rows.reduce((s, x) => s + x.checks, 0);
console.log(`features=${feats.length} points=${points} prefs=${r.count} judgeChecks=${totalChecks} scales=${scales.map((s) => s.toFixed(1)).join(',')}`);

if (errors.length) {
  console.error('NG');
  errors.forEach((e) => console.error(' - ' + e));
  process.exit(1);
}
console.log('OK: 全47県のデータと吸着判定を確認しました');
