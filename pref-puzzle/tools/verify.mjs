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
import { readFileSync, readdirSync } from 'node:fs';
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

console.table(r.rows.map((x) => ({
  id: x.id, name: x.name, parts: x.parts, pieceParts: x.pieceParts, sizeKm: x.sizeKm,
  'tol km (min〜max)': `${x.tolKmMin}〜${x.tolKmMax}`, checks: x.checks, ok: x.ok,
})));
const totalChecks = r.rows.reduce((s, x) => s + x.checks, 0);
console.log(`features=${feats.length} points=${points} prefs=${r.count} judgeChecks=${totalChecks} scales=${scales.map((s) => s.toFixed(1)).join(',')}`);
if (voice) console.log(`voice: hold=${Object.keys(voice.hold).length} placed=${Object.keys(voice.placed).length} enc=${voice.enc.length} complete=${voice.complete.length} files=${audioFiles.length} (${(audioBytes / 1024 / 1024).toFixed(1)}MB)`);

if (errors.length) {
  console.error('NG');
  errors.forEach((e) => console.error(' - ' + e));
  process.exit(1);
}
console.log('OK: 全47県のデータ・吸着判定・音声ファイルを確認しました');
