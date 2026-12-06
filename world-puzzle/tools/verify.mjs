// データと吸着判定の検証（Node だけで動く。依存パッケージなし）
//
//   node tools/verify.mjs
//
// 確認すること:
//   - 素材 geojson が 225 feature の FeatureCollection で、座標がすべて有効（経度 -180〜180、緯度 -90〜90）
//   - data/world_countries_simplified.js が geojson と同一内容（包んでいるだけ）
//   - 対象40か国: is_target が40、order 1〜40 が重複なく揃い、BRIEF.md「出題順リスト」の表と国名・順番が一致する
//   - ひらがな名: 全40か国の name_hiragana が BRIEF.md「ひらがな名リスト」と一致し、ひらがな（と長音）だけ
//   - 日本: is_japan が1つだけ、対象国ではなく、name_hiragana は「にほん」
//   - ±180度: 投影後のどのリングにも、地図を横切る（経度差180度超の）辺がない（unwrap していない。
//     緯度 ±80 度のクリップ線の上の辺＝南極の下辺は除く）。
//     ロシア・アメリカ・ニュージーランドは反対の端のポリゴンを持ち、中心（面積最大ポリゴンの重心）は本体側にあり、
//     主要部の経度幅が異常に大きくない。チュクチは左端・アリューシャン西部は右端・チャタムは左端
//   - 緯度クリップ: 投影後の全座標が緯度 ±80 度の範囲内
//   - js/geo.js の判定（iPad 横 1366×1024 の画面割り付けで）: 最低サイズ化で短辺 24px 以上・大きい国は実寸、
//     全40か国が全体表示〜最大拡大の各倍率で 正解位置ではまる／許容内のずれではまる／国1つ分ずれるとはまらない／
//     他の対象国と日本の位置ではまらない
//   - トレイ: 全40か国が4枠の均一表示に収まる
//   - 外部リソース・音: index.html と js/ に外部 URL・音を出す API がない。読み込み順が data → geo → kana → game
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Geo = require('../js/geo.js');

const errors = [];
const ok = (cond, msg) => { if (!cond) errors.push(msg); };
const here = (p) => new URL('../' + p, import.meta.url);

// 1. geojson そのもの
const geoText = readFileSync(here('data/world_countries_simplified.geojson'), 'utf8');
const geojson = JSON.parse(geoText);
const feats = geojson.features || [];
ok(geojson.type === 'FeatureCollection', 'FeatureCollection ではない');
ok(feats.length === 225, `feature 数 ${feats.length}（225 のはず）`);
let points = 0;
for (const f of feats) {
  const g = f.geometry || {};
  const polys = g.type === 'MultiPolygon' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates] : null;
  if (!polys || !polys.length) { errors.push(`${f.properties.iso_a3}: ポリゴンがない`); continue; }
  for (const poly of polys) for (const ring of poly) {
    if (ring.length < 4) errors.push(`${f.properties.iso_a3}: 点が少なすぎるリング`);
    for (const [lon, lat] of ring) {
      points++;
      if (!(lon >= -180 && lon <= 180 && lat >= -90 && lat <= 90)) { errors.push(`${f.properties.iso_a3}: 範囲外の座標 ${lon},${lat}`); break; }
    }
  }
}

// 2. <script> 用ラッパーが同一内容か
const jsText = readFileSync(here('data/world_countries_simplified.js'), 'utf8');
const m = jsText.match(/window\.WORLD_GEOJSON = ([\s\S]*);\s*$/);
if (!m) errors.push('data/world_countries_simplified.js の形式が想定外');
else ok(m[1] === geoText.trim(), 'data/world_countries_simplified.js が geojson と一致しない（node tools/build-data.mjs で作り直す）');

// 3. BRIEF.md の出題順リスト・ひらがな名リストと照合
const brief = readFileSync(here('BRIEF.md'), 'utf8');
const briefOrder = [];
for (const line of brief.split('\n')) {
  const r = line.match(/^\|\s*(\d+)\s*\|(.+)\|\s*$/);
  if (!r) continue;
  const names = r[2].split('|').map((s) => s.trim());
  if (names.length !== 4) continue;
  names.forEach((n, i) => briefOrder.push({ order: (Number(r[1]) - 1) * 4 + i + 1, name: n }));
}
ok(briefOrder.length === 40, `BRIEF.md の出題順リストを40か国読めない（${briefOrder.length}）`);
const kanaSection = (brief.split('## ひらがな名リスト')[1] || '').split('\n## ')[0];
const briefKana = {};
for (const r of kanaSection.matchAll(/([ぁ-んー]+)（([^）]+)）/g)) briefKana[r[2]] = r[1];
ok(Object.keys(briefKana).length === 40, `BRIEF.md のひらがな名リストを40か国読めない（${Object.keys(briefKana).length}）`);

const targets = feats.filter((f) => f.properties.is_target === true);
ok(targets.length === 40, `is_target が ${targets.length}（40 のはず）`);
const byOrder = new Map();
for (const f of targets) {
  const p = f.properties;
  if (byOrder.has(p.order)) errors.push(`order 重複: ${p.order}`);
  byOrder.set(p.order, p);
}
for (const b of briefOrder) {
  const p = byOrder.get(b.order);
  if (!p) { errors.push(`order ${b.order}（${b.name}）が素材にない`); continue; }
  ok(p.name_ja === b.name, `order ${b.order}: 素材は ${p.name_ja}、BRIEF は ${b.name}`);
  ok(p.name_hiragana === briefKana[b.name], `${b.name}: ひらがな名が ${p.name_hiragana}（BRIEF は ${briefKana[b.name]}）`);
  ok(/^[ぁ-んー]+$/.test(p.name_hiragana || ''), `${b.name}: ひらがな名にひらがな以外が入っている（${p.name_hiragana}）`);
}
const japans = feats.filter((f) => f.properties.is_japan === true);
ok(japans.length === 1, `is_japan が ${japans.length}（1 のはず）`);
if (japans[0]) {
  ok(japans[0].properties.is_target !== true, '日本が対象国になっている');
  ok(japans[0].properties.name_hiragana === 'にほん', '日本のひらがな名が「にほん」でない');
}

// 4. 形状処理（±180度・緯度クリップ）
const world = Geo.buildWorld(geojson);
ok(world.countries.length === 225, `形のある国が ${world.countries.length}（225 のはず）`);
const yTop = Geo.project(0, 80)[1], yBottom = Geo.project(0, -80)[1];
let crossing = 0, outOfLat = 0;
for (const c of world.countries) {
  for (const part of c.parts) for (const r of part.rings) {
    const n = r.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      // 緯度 ±80 度のクリップ線の上を通る辺（南極の下辺など）は、地図の端から端まで続いても正しい形
      const onClip = (y) => Math.abs(y - yTop) < 1e-9 || Math.abs(y - yBottom) < 1e-9;
      if (Math.abs(r[2 * j] - r[2 * i]) > 180 && !(onClip(r[2 * i + 1]) && onClip(r[2 * j + 1]))) crossing++;
      if (r[2 * i + 1] < yTop - 1e-9 || r[2 * i + 1] > yBottom + 1e-9) outOfLat++;
    }
  }
}
ok(crossing === 0, `地図を横切る辺が ${crossing} 本ある（経度を unwrap している？）`);
ok(outOfLat === 0, `緯度 ±80 度の外の点が ${outOfLat} ある`);
const wrapExpect = { RUS: { side: 'left', centerSign: 1 }, USA: { side: 'right', centerSign: -1 }, NZL: { side: 'left', centerSign: 1 } };
for (const [iso, w] of Object.entries(wrapExpect)) {
  const c = world.byIso[iso];
  const wrapped = c.parts.filter((p) => !c.core.includes(p));
  ok(wrapped.length > 0, `${iso}: 反対の端に分かれたポリゴンがない`);
  ok(wrapped.every((p) => (w.side === 'left' ? p.cx < -150 : p.cx > 150)), `${iso}: 反対の端のポリゴンが${w.side === 'left' ? '左' : '右'}端にない`);
  ok(Math.sign(c.center[0]) === w.centerSign, `${iso}: 中心が本体側にない（${c.center[0].toFixed(1)}）`);
  ok(c.coreBox[2] - c.coreBox[0] < 180, `${iso}: 主要部の経度幅が異常（${(c.coreBox[2] - c.coreBox[0]).toFixed(1)}）`);
}
for (const c of world.targets) {
  if (wrapExpect[c.iso]) continue;
  ok(c.parts.length === c.core.length, `${c.iso}: 想定外の反対の端のポリゴン`);
}

// 5. 判定ロジック（iPad 横 1366×1024 の画面割り付け）
const L = Geo.layoutFor(1366, 1024, 0);
const fit = Geo.fitView(world, L.W, L.mapH);
const mags = Geo.setMagnification(world, fit.s);
const scales = [1, 1.5, 2, 4, 6, 10].map((k) => fit.s * k);
const r = Geo.selfTest(world, scales);
errors.push(...r.errors);
for (const c of world.targets) {
  const sc = [c.center[0] * fit.s + fit.tx, c.center[1] * fit.s + fit.ty];
  ok(sc[0] >= 0 && sc[0] <= L.W && sc[1] >= 0 && sc[1] < L.mapH - L.mapH * 0.12, `${c.nameJa}: 全体表示で正解位置が地図の外か、トレイに近すぎる（${sc.map((v) => v.toFixed(0))}）`);
}

// 6. トレイの均一表示（game.js の layoutSlots と同じ割り付け）
{
  const cellW = Math.min(L.W / 4, 420);
  const boxW = cellW - 2 * Math.min(28, cellW * 0.09), boxH = L.bodyH - 2 * Math.min(16, L.bodyH * 0.1);
  for (const c of world.targets) {
    const b = c.coreBox, w = b[2] - b[0], h = b[3] - b[1];
    const ts = Math.min(boxW / w, boxH / h);
    const fill = Math.max((w * ts) / boxW, (h * ts) / boxH);
    ok(w * ts <= boxW + 1e-6 && h * ts <= boxH + 1e-6 && Math.abs(fill - 1) < 1e-9, `${c.nameJa}: トレイの枠に均一に収まらない`);
  }
}

// 7. 外部リソース・音・読み込み順
const html = readFileSync(here('index.html'), 'utf8');
const jsFiles = readdirSync(here('js')).filter((f) => f.endsWith('.js'));
const code = jsFiles.map((f) => readFileSync(here('js/' + f), 'utf8'));
ok(!/(src|href)\s*=\s*["']?(https?:)?\/\//i.test(html), 'index.html に外部 URL がある');
ok(!/@import|url\(\s*["']?https?:/i.test(html), 'index.html の CSS に外部リソースがある');
for (const [i, t] of code.entries()) {
  ok(!/https?:\/\//.test(t), `js/${jsFiles[i]} に外部 URL がある`);
  ok(!/\b(AudioContext|webkitAudioContext|new Audio|speechSynthesis|SpeechSynthesis)\b|\.play\(/.test(t), `js/${jsFiles[i]} に音を出すコードがある`);
}
const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((x) => x[1]);
ok(JSON.stringify(scripts) === JSON.stringify(['data/world_countries_simplified.js', 'js/geo.js', 'js/kana.js', 'js/game.js']), '読み込み順が想定外: ' + scripts.join(', '));
ok((html.match(/<button/g) || []).length === 1 && html.includes('id="kana-toggle"'), '固定のボタンが「あ」1つだけになっていない');

// 結果
console.log(`geojson: ${feats.length} features, ${points} points / 対象 ${targets.length} か国 / 日本 ${japans.length}`);
console.log(`iPad 横 1366×1024: 地図 ${L.W}×${L.mapH}、全体表示 ${fit.s.toFixed(3)} px/度`);
console.log('最低サイズ化: ' + mags.map((x) => `${x.name}×${x.mag.toFixed(2)}`).join('、'));
console.table(r.rows.map((x) => ({ order: x.order, name: x.name, kana: x.kana, parts: x.parts, wrapped: x.wrapped, mag: x.mag, sidePx: x.sidePxAtFit, tolPxFit: x.tolPxMin, tolPxMax: x.tolPxMax, ok: x.ok })));
if (errors.length) {
  console.log('NG');
  errors.forEach((e) => console.log('  - ' + e));
  process.exit(1);
}
console.log(`OK: 全${r.count}か国、判定 ${r.rows.reduce((s, x) => s + x.checks, 0)} 件`);
