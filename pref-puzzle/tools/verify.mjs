// データと吸着判定の検証（Node だけで動く。依存パッケージなし）
//
//   node tools/verify.mjs
//
// 確認すること:
//   - geojson が 47 feature で、id 1〜47 が重複なく揃い、座標がすべて有効
//   - data/prefectures_simplified.js が geojson と同一内容（包んでいるだけ）
//   - js/geo.js の判定で、全47県が全体表示〜最大拡大の各倍率で
//       正解位置ではまる／許容内のずれではまる／県1つ分ずれるとはまらない／他県の位置ではまらない
//   - 音声: data/voice_files.js が audio/ の中身と一致し、全47県の hold/placed・励まし5本・完成2本が
//       揃っていて、どれも空でない MP3 である
//   - 難易度（js/difficulty.js）: 大きさの順位・地方の分け方が付録どおりで、L1〜99 のどの軸も
//       レベルが上がって易しくならない（単調）、ズームと光が同時に効かない、出題順の偏りがレベルどおり
//   - 音フック（BRIEF4）: hooks/ に hook_01〜47.mp3 がちょうど揃い、どれも空でない MP3。hooks_manifest.md が
//       47県を1行ずつ（県名も一致）載せ、ライセンスは CC0 か CC-BY。data/hook_credits.js が manifest の
//       CC-BY 素材と一致する
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { build as buildHookCredits, parseManifest, MANIFEST as HOOK_MANIFEST } from './build-hook-credits.mjs';

const require = createRequire(import.meta.url);
const Geo = require('../js/geo.js');
const Lv = require('../js/difficulty.js');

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

// 4. 音声ファイル一覧（BRIEF2）
const voiceText = readFileSync(new URL('../data/voice_files.js', import.meta.url), 'utf8');
const vm = voiceText.match(/window\.PREF_VOICE_FILES = ([\s\S]*);\s*$/);
let voice = null;
if (!vm) errors.push('data/voice_files.js の形式が想定外');
else voice = JSON.parse(vm[1]);
const audioDir = new URL('../audio/', import.meta.url);
const audioFiles = readdirSync(audioDir).filter((f) => f.endsWith('.mp3')).sort();
let audioBytes = 0;
if (voice) {
  for (let i = 1; i <= 47; i++) {
    for (const k of ['hold', 'placed']) {
      const f = voice[k][i];
      if (!f) errors.push(`音声: 県 ${i} の ${k} がない`);
      else if (!f.startsWith(String(i).padStart(2, '0') + '_')) errors.push(`音声: 県 ${i} の ${k} のファイル名が県コードと合わない（${f}）`);
    }
  }
  if (Object.keys(voice.hold).length !== 47 || Object.keys(voice.placed).length !== 47) errors.push('音声: hold/placed が47県ちょうどでない');
  if (voice.enc.length !== 5) errors.push(`音声: 励ましが ${voice.enc.length} 本（5本のはず）`);
  if (voice.complete.length !== 2) errors.push(`音声: 完成が ${voice.complete.length} 本（2本のはず）`);
  const listed = [...Object.values(voice.hold), ...Object.values(voice.placed), ...voice.enc, ...voice.complete];
  if (new Set(listed).size !== listed.length) errors.push('音声: 同じファイルが2か所で使われている');
  const missing = listed.filter((f) => !audioFiles.includes(f));
  const unused = audioFiles.filter((f) => !listed.includes(f));
  if (missing.length) errors.push('音声: audio/ にないファイル: ' + missing.join(', '));
  if (unused.length) errors.push('音声: 一覧にない audio/ のファイル（node tools/build-voice-list.mjs で作り直す）: ' + unused.join(', '));
  for (const f of listed.filter((x) => audioFiles.includes(x))) {
    const buf = readFileSync(new URL(f, audioDir));
    audioBytes += buf.length;
    const id3 = buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33;
    const frame = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
    if (buf.length < 1024 || !(id3 || frame)) errors.push(`音声: ${f} が MP3 でないか空（${buf.length} bytes）`);
  }
}

// 4b. 音フック（BRIEF4）
const hookDir = new URL('../hooks/', import.meta.url);
const hookFiles = readdirSync(hookDir).filter((f) => !f.startsWith('.')).sort();
const hookWant = Array.from({ length: 47 }, (_, i) => `hook_${String(i + 1).padStart(2, '0')}.mp3`);
let hookBytes = 0, hookRows = [];
const hookHashes = new Map();
{
  const missing = hookWant.filter((f) => !hookFiles.includes(f)), extra = hookFiles.filter((f) => !hookWant.includes(f));
  if (missing.length) errors.push('音フック: hooks/ にないファイル: ' + missing.join(', '));
  if (extra.length) errors.push('音フック: hooks/ に余分なファイル: ' + extra.join(', '));
  for (const f of hookWant.filter((x) => hookFiles.includes(x))) {
    const buf = readFileSync(new URL(f, hookDir));
    hookBytes += buf.length;
    const id3 = buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33;
    const frame = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
    if (buf.length < 1024 || !(id3 || frame)) errors.push(`音フック: ${f} が MP3 でないか空（${buf.length} bytes）`);
    const h = createHash('sha1').update(buf).digest('hex');
    if (hookHashes.has(h)) errors.push(`音フック: ${f} が ${hookHashes.get(h)} と同じ中身`);
    hookHashes.set(h, f);
  }
  try {
    hookRows = parseManifest(readFileSync(HOOK_MANIFEST, 'utf8'));
    const codes = hookRows.map((x) => x.code);
    if (codes.join() !== Array.from({ length: 47 }, (_, i) => i + 1).join()) errors.push('音フック: manifest が県コード 1〜47 を1行ずつ並べていない');
    const names = new Map(geojson.features.map((f) => [Number(f.properties.id), f.properties.name_ja || '']));
    for (const x of hookRows) {
      const nm = names.get(x.code);
      if (nm && !(nm === x.pref || nm.startsWith(x.pref) || x.pref.startsWith(nm))) errors.push(`音フック: manifest の県名が違う（${x.codeText} ${x.pref} / データは ${nm}）`);
      if (!/^(CC0|CC-BY)$/.test(x.license)) errors.push(`音フック: ${x.pref} のライセンスが CC0/CC-BY でない（${x.license}）`);
      if (!x.author || !x.title || !/^https:\/\//.test(x.url)) errors.push(`音フック: ${x.pref} の作者・タイトル・URL が欠けている`);
    }
    if (new Set(hookRows.map((x) => x.url)).size !== hookRows.length) errors.push('音フック: 同じ素材が2県で使われている');
    const credits = readFileSync(new URL('../data/hook_credits.js', import.meta.url), 'utf8');
    if (credits !== buildHookCredits()) errors.push('音フック: data/hook_credits.js が manifest と一致しない（node tools/build-hook-credits.mjs で作り直す）');
  } catch (e) {
    errors.push('音フック: ' + e.message);
  }
}

// 5. 難易度（BRIEF3）
const lvRows = [];
{
  const nameOf = (id) => world.byId[id].name;
  // 大きさの順位（付録）
  const RANK_NAMES = '北海道 岩手 青森 福島 長野 新潟 秋田 岐阜 山形 鹿児島 広島 兵庫 静岡 宮崎 熊本 宮城 岡山 高知 島根 栃木 群馬 大分 茨城 山口 三重 愛媛 愛知 千葉 福岡 和歌山 京都 山梨 富山 石川 福井 徳島 滋賀 長崎 埼玉 奈良 鳥取 佐賀 神奈川 沖縄 東京 香川 大阪'.split(' ');
  const got = Lv.RANK.map(nameOf);
  if (Lv.RANK.length !== 47 || new Set(Lv.RANK).size !== 47 || !got.every((n, i) => n.startsWith(RANK_NAMES[i]) && n.length <= RANK_NAMES[i].length + 1)) errors.push('難易度: 大きさの順位が付録と違う: ' + got.join(' '));
  // 地方: 47県をちょうど1回ずつ、隣の地方は同じ東/西日本
  const all = Object.values(Lv.REGIONS).flatMap((r) => r.ids).sort((a, b) => a - b);
  if (all.join() !== Array.from({ length: 47 }, (_, i) => i + 1).join()) errors.push('難易度: 地方の分け方が47県を1回ずつ含まない');
  for (const [k, r] of Object.entries(Lv.REGIONS)) if (Lv.REGIONS[r.next].half !== r.half) errors.push(`難易度: ${k} の隣の地方が別の東/西日本`);
  if (Lv.HALVES.east.length + Lv.HALVES.west.length !== 47) errors.push('難易度: 東/西日本の分け方が47県でない');
  // ズームの3段階は入れ子（地方 ⊂ 隣の地方まで ⊂ 東/西日本）で、県のピースは地方に入る
  const inside = (a, b) => a[0] >= b[0] - 1e-9 && a[1] >= b[1] - 1e-9 && a[2] <= b[2] + 1e-9 && a[3] <= b[3] + 1e-9;
  for (const p of world.prefs) {
    const K = Lv.zoomBoxes(world, p.id);
    if (!inside(p.coreBox, K[0]) || !inside(K[0], K[1]) || !inside(K[1], K[2])) errors.push(`難易度: ${p.name} のズーム範囲が入れ子になっていない`);
  }
  // レベル範囲の外
  if (Lv.clampLevel(0) !== 1 || Lv.clampLevel(100) !== 99 || Lv.clampLevel('x') !== 1 || Lv.clampLevel(' 42 ') !== 42) errors.push('難易度: レベルの範囲外の扱いが違う');

  // 全レベル: 各軸の易化の強さがレベルとともに増えない。ズームと光は同時に効かない
  const zpad = Math.round(Math.max(24, Math.min(mapW, mapH) * 0.05));
  const fitS = Geo.fitScale(world, mapW, mapH, Math.round(Math.min(mapW, mapH) * 0.03));
  let prev = null;
  for (let L = 1; L <= 99; L++) {
    const P = Lv.params(L);
    const A = Lv.assist(L, world, mapW, mapH, zpad, fitS * 14);
    if (P.zoom !== null && P.glow) errors.push(`難易度: L${L} でズームと光が同時に効く`);
    if ((P.zoom !== null) !== (L <= 25) || (!!P.glow) !== (L >= 26 && L <= 40)) errors.push(`難易度: L${L} のズーム／光の期間が付録と違う`);
    if (prev) for (const k of Object.keys(A)) if (A[k] > prev[k] + 1e-9) errors.push(`難易度: L${L} で ${k} が L${L - 1} より易しくなる（${prev[k]} → ${A[k]}）`);
    prev = A;
  }
  // 県ごとのズーム倍率もレベルとともに下がり（広くなり）、どの段階でも県の地方が画面に入る
  for (const p of world.prefs) {
    let ps = Infinity;
    for (let L = 1; L <= 25; L++) {
      const z = Lv.zoomView(world, p.id, Lv.params(L).zoom, mapW, mapH, zpad, fitS * 14);
      if (z.s > ps + 1e-9) errors.push(`難易度: ${p.name} のズームが L${L} で狭くなる`);
      ps = z.s;
      const K0 = Lv.zoomBoxes(world, p.id)[0];
      const vx0 = z.c[0] - mapW / 2 / z.s, vx1 = z.c[0] + mapW / 2 / z.s, vy0 = z.c[1] - mapH / 2 / z.s, vy1 = z.c[1] + mapH / 2 / z.s;
      if (z.s < fitS * 14 - 1e-9 && !inside(K0, [vx0, vy0, vx1, vy1])) errors.push(`難易度: ${p.name} L${L} のズームで地方が画面からはみ出す`);
    }
    // L25（ズームの最後）は東/西日本全体が入る = L26 の光（東/西日本）と同じ手がかり
    const z25 = Lv.zoomView(world, p.id, Lv.params(25).zoom, mapW, mapH, zpad, fitS * 14), K2 = Lv.zoomBoxes(world, p.id)[2];
    if (!inside(K2, [z25.c[0] - mapW / 2 / z25.s, z25.c[1] - mapH / 2 / z25.s, z25.c[0] + mapW / 2 / z25.s, z25.c[1] + mapH / 2 / z25.s])) errors.push(`難易度: ${p.name} の L25 で東/西日本全体が映らない`);
  }
  // 出題順: 47県の並べ替えで、まとめる県が最初のトレイに入る。
  // 先頭8県（トレイの数によらず同じ範囲）の大きさの順位の平均が、レベルとともに上がる（小さい県が先に出るようになる）
  let seed = 12345;
  const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const rankOf = {};
  Lv.RANK.forEach((id, i) => { rankOf[id] = i + 1; });
  const SAMPLE = [1, 25, 40, 41, 43, 45, 47, 49, 50, 51, 54, 57, 60, 62, 63, 66, 69, 72, 75, 76, 80, 84, 88, 96, 99];
  let prevAvg = 0;
  for (const L of SAMPLE) {
    const P = Lv.params(L), N = 4000;
    let sum = 0;
    for (let k = 0; k < N; k++) {
      const o = Lv.makeOrder(L, rnd);
      if (k < 200) {
        if (o.length !== 47 || new Set(o).size !== 47) errors.push(`難易度: L${L} の出題順が47県の並べ替えでない`);
        const first = o.slice(0, P.batch);
        if (!Lv.RANK.slice(0, P.grouped).every((id) => first.includes(id))) errors.push(`難易度: L${L} で大きい県 ${P.grouped} 県が最初のトレイにまとまっていない`);
      }
      const f = o.slice(0, 8);
      sum += f.reduce((a, id) => a + rankOf[id], 0) / f.length;
    }
    const avg = sum / N;
    if (avg < prevAvg - 0.4) errors.push(`難易度: L${L} で先頭8県が前のレベルより大きい県寄りになる（${prevAvg.toFixed(1)} → ${avg.toFixed(1)}）`);
    prevAvg = Math.max(prevAvg, avg);
    lvRows.push({
      L, phase: P.phase,
      zoom: P.zoom === null ? '-' : P.zoom <= 0.5 ? `地方→隣 ${(P.zoom / 0.5).toFixed(2)}` : `隣→東西 ${((P.zoom - 0.5) / 0.5).toFixed(2)}`,
      glow: P.glow ? `${P.glow.opacity.toFixed(2)} / ${(P.glow.duration / 1000).toFixed(2)}s` : '-',
      tray: P.batch, grouped: P.grouped, bias: P.bias.toFixed(2), 'first8 avg rank': avg.toFixed(1),
      border: P.border.mode + (P.border.mode === 'near' ? ' ' + P.border.near : ''),
    });
  }
  // 海岸線と県境の分け方（境界線を隠すときに使う）
  const sb = Geo.splitBorders(world);
  if (!sb.coast.length || !sb.inner.length) errors.push('難易度: 海岸線／県境を分けられない');
}

console.table(r.rows.map((x) => ({
  id: x.id, name: x.name, parts: x.parts, pieceParts: x.pieceParts, sizeKm: x.sizeKm,
  'tol km (min〜max)': `${x.tolKmMin}〜${x.tolKmMax}`, checks: x.checks, ok: x.ok,
})));
const totalChecks = r.rows.reduce((s, x) => s + x.checks, 0);
console.log(`features=${feats.length} points=${points} prefs=${r.count} judgeChecks=${totalChecks} scales=${scales.map((s) => s.toFixed(1)).join(',')}`);
console.table(lvRows);
console.log(`hooks: files=${hookFiles.length} (${(hookBytes / 1024 / 1024).toFixed(1)}MB) manifest=${hookRows.length} CC0=${hookRows.filter((x) => x.license === 'CC0').length} CC-BY=${hookRows.filter((x) => x.license === 'CC-BY').map((x) => x.pref).join('・')}`);
if (voice) console.log(`voice: hold=${Object.keys(voice.hold).length} placed=${Object.keys(voice.placed).length} enc=${voice.enc.length} complete=${voice.complete.length} files=${audioFiles.length} (${(audioBytes / 1024 / 1024).toFixed(1)}MB)`);

if (errors.length) {
  console.error('NG');
  errors.forEach((e) => console.error(' - ' + e));
  process.exit(1);
}
console.log('OK: 全47県のデータ・吸着判定・音声ファイル・難易度（L1〜99）・音フック（47本とクレジット）を確認しました');
