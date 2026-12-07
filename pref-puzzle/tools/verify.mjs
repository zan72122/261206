// データと吸着判定の検証（Node だけで動く。依存パッケージなし）
//
//   node tools/verify.mjs
//
// 確認すること:
//   - geojson が 47 feature で、id 1〜47 が重複なく揃い、座標がすべて有効
//   - data/prefectures_simplified.js が geojson と同一内容（包んでいるだけ）
//   - js/geo.js の判定で、全47県が全体表示〜最大拡大の各倍率で
//       正解位置ではまる／許容内のずれではまる／県1つ分ずれるとはまらない／他県の位置ではまらない
//   - 音声: data/voice_files.js が audio/ の中身と一致し、全47県の hold/placed・励まし5本・完成2本・
//       はまったときのカチッ（snap.mp3、BRIEF7）が揃っていて、どれも空でない MP3 である
//   - 難易度（js/difficulty.js）: 大きさの順位・地方の分け方が付録どおりで、L1〜99 のどの軸も
//       レベルが上がって易しくならない（単調）、ズームと光が同時に効かない、出題順の偏りがレベルどおり
//   - 音フック（BRIEF4）: hooks/ に hook_01〜47.mp3 がちょうど揃い、どれも空でない MP3。hooks_manifest.md が
//       47県を1行ずつ（県名も一致）載せ、ライセンスは CC0 か CC-BY。data/hook_credits.js が manifest の
//       CC-BY 素材と一致する
//   - お助けアイコン（BRIEF5、提示は BRIEF5R の自動提示）: hint_icons/icon_01〜47.svg が揃い、data/hint_icons.js が一致する。
//       ペースはどのレベルも同じ固定（1秒で1つ目、1.5秒ごと、最後のアイコンから2秒で次のピースへ）。レベル帯（前半 L1〜33・
//       中盤 L34〜66・後半 L67〜99）で、近づきの数（2・5・6）と、4隅の囲みまで行くのがそのピースの何巡目からか（毎回・2巡目・
//       3巡目）が決まり、囲みまで行かない巡では近づきの最後（正解に接する県は出ない）で止まる。全47県 × 全体表示・拡大の各表示 ×
//       乱数 × 巡で、正解の県には絶対に重ならない・正解の県のアイコンは出ない・近づきは遠い → 近いの順で正解に接する県を使わない・
//       4隅は別々の県でそれぞれの隅の側にある・アイコン同士が大きく重ならない・大きさが上限と下限の間
//   - 県名のひらがな（BRIEF6）: js/kana.js の表が BRIEF6.md「ひらがな表記」と47県すべて一致し、ひらがなだけで、
//       接尾辞（けん・ふ・と）が付いていない（県名の漢字から「県・府・都」を除いた読みの表をそのまま使う）。
//       index.html が kana.js を game.js より前に読み、「あ」ボタンと帯を置いている
//   - やさしいモード（BRIEF8）: 介助がレベル1と同じ最強側（ズーム・トレイの数・並び・顔ぶれ・境界線・アイコン）で、
//       どのレベル（1〜99）の設定にもやさしいモードの印が付いていない。吸着の範囲は全47県 × 全体表示〜最大拡大のどの倍率でも
//       通常のちょうど EASY.snap 倍（2.5〜3倍）で、範囲のすぐ内側ではまり・すぐ外側ではまらない。固定UIはボタン3個のまま
//   - 回答済みを隠す（BRIEF9）: 率はズーム・光・選択肢・境界線の4フェーズそれぞれで最初 0%・最後 100%、その間は
//       フェーズ内の位置から線形（整数の %）で、フェーズの中では必ず上がる（ノコギリ型。フェーズの境目でだけ 0% に戻る）。
//       フェーズの区切りが params().phase・level.js の表と一致。やさしいモードは 0%。隠す数は round(はまった数 × 率) で、
//       選ぶ県ははまった県の中から重複なく、乱数で選び直される。L99 は全部隠す
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { build as buildHookCredits, parseManifest, MANIFEST as HOOK_MANIFEST } from './build-hook-credits.mjs';
import { build as buildHintData, DIR as HINT_DIR, fileOf as hintFile } from './build-hint-data.mjs';

const require = createRequire(import.meta.url);
const Geo = require('../js/geo.js');
const Lv = require('../js/difficulty.js');
const Hints = require('../js/hints.js');
const Kana = require('../js/kana.js');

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
  if (voice.snap !== 'snap.mp3') errors.push(`音声: はまったときのカチッ（snap.mp3）が一覧にない（${voice.snap}）`);
  const listed = [...Object.values(voice.hold), ...Object.values(voice.placed), ...voice.enc, ...voice.complete, ...(voice.snap ? [voice.snap] : [])];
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
      icons: `${P.icons.band} 近づき${P.icons.approach} 囲み${P.icons.surroundFrom}巡目から`,
      hide: Math.round(P.hide * 100) + '%',
    });
  }
  // 海岸線と県境の分け方（境界線を隠すときに使う）
  const sb = Geo.splitBorders(world);
  if (!sb.coast.length || !sb.inner.length) errors.push('難易度: 海岸線／県境を分けられない');
}

// 6. お助けアイコン（BRIEF5）
const hintRows = [];
let hintPlans = 0, hintIcons = 0;
{
  // 素材
  for (let id = 1; id <= 47; id++) {
    let svg = '';
    try { svg = readFileSync(new URL(hintFile(id), HINT_DIR), 'utf8'); } catch (_) { errors.push(`お助けアイコン: hint_icons/${hintFile(id)} がない`); continue; }
    if (!/^<svg[^>]*viewBox="0 0 64 64"/.test(svg.trim()) || !svg.trim().endsWith('</svg>')) errors.push(`お助けアイコン: ${hintFile(id)} が 64×64 の SVG でない`);
  }
  let hintData = '';
  try { hintData = readFileSync(new URL('../data/hint_icons.js', import.meta.url), 'utf8'); } catch (_) { /* 下で検出 */ }
  try { if (hintData !== buildHintData()) errors.push('お助けアイコン: data/hint_icons.js が hint_icons/*.svg と一致しない（node tools/build-hint-data.mjs で作り直す）'); } catch (e) { errors.push('お助けアイコン: ' + e.message); }

  // レベル帯とペース（BRIEF5R）: ペースはどのレベルも同じ。囲みまで行く巡がレベル帯で決まる
  for (let L = 1; L <= 99; L++) {
    const c = Lv.params(L).icons, want = L <= 33 ? ['early', 2, 1] : L <= 66 ? ['mid', 5, 2] : ['late', 6, 3];
    if (!c || c.band !== want[0] || c.approach !== want[1] || c.surroundFrom !== want[2]) { errors.push(`お助けアイコン: L${L} のレベル帯・近づきの数・囲みの巡が違う`); continue; }
    if (c.start !== 1000 || c.step !== 1500 || c.hold !== 2000) errors.push(`お助けアイコン: L${L} のペースが固定（1秒・1.5秒ごと・2秒）でない`);
    const sur = [1, 2, 3, 4].map((n) => Hints.surrounds(c, n));
    const wantSur = [1, 2, 3, 4].map((n) => n >= want[2]);
    if (sur.join() !== wantSur.join()) errors.push(`お助けアイコン: L${L} で囲みまで行く巡が違う（${sur.join()}）`);
  }

  // 置き方
  let seed = 4242;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const fitS = Geo.fitScale(world, mapW, mapH, Math.round(Math.min(mapW, mapH) * 0.03));
  const zpad = Math.round(Math.max(24, Math.min(mapW, mapH) * 0.05));
  const viewAt = (s, c) => [c[0] - mapW / 2 / s, c[1] - mapH / 2 / s, c[0] + mapW / 2 / s, c[1] + mapH / 2 / s];
  const fb = world.fitBox, fitC = [(fb[0] + fb[2]) / 2, (fb[1] + fb[3]) / 2];
  const ICON = Hints.ICON, eps = 1e-9;
  const cornersAtFit = {};
  for (const T of world.prefs) {
    const adj = new Set(Hints.adjacent(world, T.id));
    const cases = [];
    // プレイヤーが地方まで寄せて見ているとき（自動ズームと同じ範囲）
    for (const L of [1, 13, 25]) { const z = Lv.zoomView(world, T.id, Lv.params(L).zoom, mapW, mapH, zpad, fitS * 14); cases.push({ L, s: z.s, view: viewAt(z.s, z.c) }); }
    for (const L of [30, 50, 99]) cases.push({ L, s: fitS, view: viewAt(fitS, fitC) });
    cases.push({ L: 60, s: fitS * 2, view: viewAt(fitS * 2, T.center) }, { L: 99, s: fitS * 4, view: viewAt(fitS * 4, T.center) });
    for (const cs of cases) {
      const cfg = Lv.params(cs.L).icons;
      for (let k = 0; k < 3; k++) {
        const pl = Hints.plan(world, T.id, { s: cs.s, view: cs.view, approach: cfg.approach, rnd });
        const pass = k + 1; // 1〜3巡目
        const tl = Hints.timeline(cfg, pl, pass), list = tl.icons;
        hintPlans++;
        hintIcons += list.length;
        const tag = `${T.name} L${cs.L} ×${(cs.s / fitS).toFixed(1)} ${pass}巡目`;
        if (tl.surround !== (pass >= cfg.surroundFrom)) errors.push(`お助けアイコン: ${tag} で囲みまで行くかが違う`);
        // 固定ペース: i 番目を 1 + 1.5i 秒に、最後のアイコンから2秒で次へ
        if (!list.every((i, n) => i.at === cfg.start + n * cfg.step)) errors.push(`お助けアイコン: ${tag} で時刻が固定ペースでない`);
        if (tl.until !== (list.length ? list[list.length - 1].at + cfg.hold : cfg.start)) errors.push(`お助けアイコン: ${tag} で次へ移る時刻が違う`);
        const ids = list.map((i) => i.id);
        if (ids.includes(T.id)) errors.push(`お助けアイコン: ${tag} で正解の県のアイコンを出す`);
        if (new Set(ids).size !== ids.length) errors.push(`お助けアイコン: ${tag} で同じ県のアイコンを2つ出す`);
        list.forEach((i, a) => {
          const px = i.r * 2 * cs.s;
          if (px < ICON.minPx - 1e-6 || px > ICON.maxPx + 1e-6) errors.push(`お助けアイコン: ${tag} の ${world.byId[i.id].name} の大きさ ${px.toFixed(1)}px が範囲外`);
          if (!Hints.squareClear(T, i.x, i.y, i.r * (1 + 1e-6))) errors.push(`お助けアイコン: ${tag} で ${world.byId[i.id].name} のアイコン（正方形）が正解の県に重なる`);
          if (!Hints.inPref(world.byId[i.id], i.x, i.y)) errors.push(`お助けアイコン: ${tag} で ${world.byId[i.id].name} のアイコンの中心がその県の外`);
          list.forEach((j, b) => { if (b > a && Math.hypot(i.x - j.x, i.y - j.y) < 0.8 * (i.r + j.r) - eps) errors.push(`お助けアイコン: ${tag} で ${world.byId[i.id].name} と ${world.byId[j.id].name} のアイコンが重なる`); });
        });
        const ap = list.filter((i) => i.kind === 'approach'), co = list.filter((i) => i.kind === 'corner');
        if (ap.length > cfg.approach) errors.push(`お助けアイコン: ${tag} で近づきが多すぎる`);
        ap.forEach((i, n) => {
          if (adj.has(i.id)) errors.push(`お助けアイコン: ${tag} で近づきに正解に接する ${world.byId[i.id].name} を使う`);
          if (n && !(i.d < ap[n - 1].d)) errors.push(`お助けアイコン: ${tag} で近づきが遠い → 近いの順になっていない`);
          const v = cs.view;
          if (i.x - i.r < v[0] - eps || i.x + i.r > v[2] + eps || i.y - i.r < v[1] - eps || i.y + i.r > v[3] + eps) errors.push(`お助けアイコン: ${tag} で近づきのアイコンが表示範囲から欠ける`);
        });
        if (co.length > 4 || new Set(co.map((i) => i.dir)).size !== co.length) errors.push(`お助けアイコン: ${tag} で4隅の数・向きが不正`);
        const tb = T.coreBox, cx = (tb[0] + tb[2]) / 2, cy = (tb[1] + tb[3]) / 2;
        if (!tl.surround && co.length) errors.push(`お助けアイコン: ${tag} で囲みまで行かない巡なのに4隅を出す`);
        if (tl.surround && pl.corners.length && co.length !== pl.corners.length) errors.push(`お助けアイコン: ${tag} で4隅を全部出さない`);
        if (list.findIndex((i) => i.kind === 'corner') >= 0 && list.findIndex((i) => i.kind === 'corner') < ap.length) errors.push(`お助けアイコン: ${tag} で4隅が近づきより先に出る`);
        co.forEach((i) => {
          const sx = i.dir.includes('e') ? 1 : -1, sy = i.dir.includes('s') ? 1 : -1;
          if ((i.x - cx) * sx < -eps || (i.y - cy) * sy < -eps) errors.push(`お助けアイコン: ${tag} で ${i.dir} の隅のアイコンがその隅の側にない`);
        });
        // 正解に接する県のアイコンは4隅としてだけ出る（囲みまで行かない巡では出ない = 囲みの一歩手前で止まる）
        list.forEach((i) => { if (adj.has(i.id) && i.kind !== 'corner') errors.push(`お助けアイコン: ${tag} で接する県 ${world.byId[i.id].name} が4隅より前に出る`); });
        if (cs.L === 50 && pass === 2) cornersAtFit[T.id] = co;
        if (cs.L === 1 && k === 0) cornersAtFit['z' + T.id] = co;
      }
    }
  }
  for (const T of world.prefs) {
    const fmt = (co) => co.map((i) => ({ nw: '北西', ne: '北東', se: '南東', sw: '南西' })[i.dir] + world.byId[i.id].name.replace(/[都府県]$/, '')).join(' ');
    hintRows.push({ id: T.id, name: T.name, 'corners(L1 zoom)': cornersAtFit['z' + T.id].length, 'L1 zoom': fmt(cornersAtFit['z' + T.id]), 'corners(full)': cornersAtFit[T.id].length, 'full map': fmt(cornersAtFit[T.id]) });
  }
}

// 7. 県名のひらがな（BRIEF6）
const kanaRows = [];
{
  const brief = readFileSync(new URL('../BRIEF6.md', import.meta.url), 'utf8');
  const sec = brief.slice(brief.indexOf('## ひらがな表記'));
  const table = {};
  for (const mm of sec.matchAll(/(\d{2})([ぁ-ゖー]+)/g)) table[Number(mm[1])] = mm[2];
  if (Object.keys(table).length !== 47) errors.push(`ひらがな: BRIEF6.md の表を47県分読めない（${Object.keys(table).length}）`);
  const names = Object.fromEntries(feats.map((f) => [Number(f.properties.id), f.properties.name_ja]));
  for (let id = 1; id <= 47; id++) {
    const k = Kana.name(id);
    kanaRows.push({ id, kana: k });
    if (k !== table[id]) errors.push(`ひらがな: ${id} ${names[id]} が「${k}」（BRIEF6.md は「${table[id]}」）`);
    if (!/^[ぁ-ゖー]+$/.test(k)) errors.push(`ひらがな: ${id} ${names[id]}「${k}」がひらがなだけでない`);
    if (/けん$/.test(k) || (/[府都]$/.test(names[id]) && /(ふ|と)$/.test(k) && k !== 'きょうと')) errors.push(`ひらがな: ${id} ${names[id]}「${k}」に接尾辞が付いている`);
  }
  if (Object.keys(Kana.NAMES).length !== 47) errors.push(`ひらがな: js/kana.js の表が47県でない（${Object.keys(Kana.NAMES).length}）`);
  if (Kana.name(0) !== '' || Kana.name(48) !== '') errors.push('ひらがな: 県コード以外に文字を返す');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const at = (src) => html.indexOf(`<script src="${src}"></script>`);
  if (at('js/kana.js') < 0 || at('js/kana.js') > at('js/game.js')) errors.push('ひらがな: index.html が js/kana.js を game.js より前に読んでいない');
  if (!/<button id="kana-toggle"[^>]*>あ<\/button>/.test(html)) errors.push('ひらがな: index.html に「あ」ボタン（#kana-toggle）がない');
  if (!/<div id="kana-band" hidden>[\s\S]*?<\/div>\s*<canvas id="fx">/.test(html)) errors.push('ひらがな: 帯（#kana-band）が #fx のすぐ前にない');
  if ((html.match(/<button /g) || []).length !== 3) errors.push('ひらがな: 固定UIのボタンが3個でない');
}

// 8. やさしいモード（BRIEF8）
let easyStat = '';
{
  const E = Lv.EASY, P1 = Lv.params(1), PE = Lv.easyParams();
  if (!(E.snap >= 2.5 && E.snap <= 3)) errors.push(`やさしい: 吸着の倍率 ${E.snap} が BRIEF8 の目安（2.5〜3倍）の外`);
  if (E.base !== Lv.MIN) errors.push(`やさしい: 介助の元がレベル1でない（${E.base}）`);
  for (const k of ['zoom', 'glow', 'batch', 'group', 'grouped', 'bias', 'border', 'icons']) {
    if (JSON.stringify(PE[k]) !== JSON.stringify(P1[k])) errors.push(`やさしい: ${k} がレベル1と違う（${JSON.stringify(PE[k])} / ${JSON.stringify(P1[k])}）`);
  }
  if (PE.easy !== true || PE.snap !== E.snap) errors.push('やさしい: easyParams() にやさしいモードの印・吸着の倍率がない');
  if (PE.zoom === null || PE.batch !== Math.max(...Array.from({ length: 99 }, (_, i) => Lv.params(i + 1).batch))) errors.push('やさしい: 自動ズームなし、またはトレイの数（選択肢）が最多でない');
  for (let L = 1; L <= 99; L++) { const P = Lv.params(L); if (P.easy || P.snap) errors.push(`やさしい: レベル ${L} の設定にやさしいモードの印が付いている`); }
  const ratios = [], fitPx = [];
  for (const p of world.prefs) {
    for (const sc of scales) {
      const n = Geo.snapTolerance(p, sc), e = Geo.snapTolerance(p, sc, E.snap);
      ratios.push(e / n);
      if (Math.abs(e / n - E.snap) > 1e-9) errors.push(`やさしい: ${p.name} の吸着の範囲が通常の ${E.snap} 倍でない @${sc.toFixed(1)}`);
      for (const ang of [0, 1.1, 2.3, 3.9, 5.2]) {
        const ux = Math.cos(ang), uy = Math.sin(ang);
        if (!Geo.isSnap(p, p.center[0] + ux * e * 0.99, p.center[1] + uy * e * 0.99, sc, E.snap)) errors.push(`やさしい: ${p.name} が範囲のすぐ内側ではまらない @${sc.toFixed(1)}`);
        if (Geo.isSnap(p, p.center[0] + ux * e * 1.01, p.center[1] + uy * e * 1.01, sc, E.snap)) errors.push(`やさしい: ${p.name} が範囲の外ではまる @${sc.toFixed(1)}`);
        if (Geo.isSnap(p, p.center[0] + ux * n * 2.4, p.center[1] + uy * n * 2.4, sc)) errors.push(`やさしい: 通常の吸着が変わっている（${p.name}）`);
      }
    }
    // やさしいモードでは持つと自動ズーム（レベル1と同じ、その県の地方を映す）するので、はめるときの倍率はズーム後
    const z = Lv.zoomView(world, p.id, PE.zoom, mapW, mapH, Math.round(Math.max(24, Math.min(mapW, mapH) * 0.05)), fit * 14);
    fitPx.push({ name: p.name, n: Geo.snapTolerance(p, z.s) * z.s, e: Geo.snapTolerance(p, z.s, E.snap) * z.s });
  }
  fitPx.sort((a, b) => a.e - b.e);
  const md = fitPx[23];
  easyStat = `easy: snap ×${E.snap}（持って自動ズームした表示で ${fitPx[0].e.toFixed(0)}px ${fitPx[0].name}〜${fitPx[46].e.toFixed(0)}px ${fitPx[46].name}、中央 ${md.e.toFixed(0)}px。通常は ${fitPx[0].n.toFixed(0)}〜${fitPx[46].n.toFixed(0)}px） batch=${PE.batch} zoom=${PE.zoom} border=${PE.border.mode} icons=${PE.icons.band}`;
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  if (!/<button id="level-toggle"[^>]*>[\s\S]*?<span class="easy-label"><\/span><\/button>/.test(html)) errors.push('やさしい: Lv ボタンに「やさしい」を出す場所（.easy-label）がない');
  const lvJs = readFileSync(new URL('../js/level.js', import.meta.url), 'utf8');
  if (!/LONG_MS\s*=\s*\d+/.test(lvJs) || !/Game\.setEasy\(/.test(lvJs)) errors.push('やさしい: level.js に Lv ボタンの長押しでの切り替えがない');
}

// 9. 回答済みを隠す（BRIEF9）
let hideStat = '';
{
  const PH = Lv.HIDE_PHASES, pct = (L) => Math.round(Lv.params(L).hide * 100);
  // 4フェーズが 1〜99 を隙間なく覆い、params().phase・level.js の表の区切りと一致する
  const want = [['zoom', 1, 25], ['glow', 26, 40], ['choice', 41, 75], ['border', 76, 99]];
  if (JSON.stringify(PH.map((x) => [x.phase, x.from, x.to])) !== JSON.stringify(want)) errors.push('隠す: フェーズの区切りが ズーム1–25・光26–40・選択肢41–75・境界線76–99 でない');
  const phaseOf = { zoom: ['zoom'], glow: ['glow'], choice: ['group', 'batch', 'faces'], border: ['border'] };
  const lvJs = readFileSync(new URL('../js/level.js', import.meta.url), 'utf8');
  for (const ph of PH) {
    for (let L = ph.from; L <= ph.to; L++) {
      const P = Lv.params(L), h = P.hide, expect = Math.round((100 * (L - ph.from)) / (ph.to - ph.from)) / 100;
      if (!phaseOf[ph.phase].includes(P.phase)) errors.push(`隠す: L${L} のフェーズ（${P.phase}）が ${ph.phase} と合わない`);
      if (Lv.hidePhase(L) !== ph) errors.push(`隠す: hidePhase(${L}) が違う`);
      if (Math.abs(h - expect) > 1e-12 || Math.abs(Math.round(h * 100) - h * 100) > 1e-9 || h < 0 || h > 1) errors.push(`隠す: L${L} の率 ${h} がフェーズ内の線形（${expect}）でない`);
      if (L > ph.from && !(pct(L) > pct(L - 1))) errors.push(`隠す: L${L} で率が上がらない（${pct(L - 1)}% → ${pct(L)}%）`);
    }
    if (pct(ph.from) !== 0 || pct(ph.to) !== 100) errors.push(`隠す: ${ph.phase} の最初が 0%・最後が 100% でない`);
    if (!lvJs.includes(`from: ${ph.from}, to: ${ph.to}`)) errors.push(`隠す: level.js の表の区切りに ${ph.from}–${ph.to} がない`);
  }
  for (let L = 2; L <= 99; L++) if (pct(L) < pct(L - 1) && !PH.some((ph) => ph.from === L)) errors.push(`隠す: L${L} はフェーズの境目でないのに率が下がる`);
  if (Lv.easyParams().hide !== 0) errors.push('隠す: やさしいモードの率が 0% でない');
  // 隠す数と選び方
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let n = 0; n <= 47; n++) {
    const ids = Array.from({ length: n }, (_, i) => i + 1);
    for (let L = 1; L <= 99; L++) {
      const rate = Lv.params(L).hide, k = Math.round(n * rate + 1e-9);
      if (Lv.hideCount(n, rate) !== k) errors.push(`隠す: ${n}県 × ${pct(L)}% の数が round（${k}）でない`);
      const got = Lv.pickHidden(ids, rate, rnd);
      if (got.length !== k || new Set(got).size !== k || !got.every((id) => ids.includes(id))) errors.push(`隠す: ${n}県 × ${pct(L)}% の選び方が違う（${got.join(',')}）`);
    }
  }
  if (Lv.hideCount(1, 0.5) !== 1 || Lv.hideCount(3, 0.5) !== 2 || Lv.hideCount(46, 1) !== 46 || Lv.hideCount(10, 0) !== 0) errors.push('隠す: 四捨五入の例が違う');
  // 乱数で選び直される（10県から5県を200回選ぶと、どの県もだいたい同じくらい選ばれる）
  const ten = Array.from({ length: 10 }, (_, i) => i + 1), freq = new Array(11).fill(0), sets = new Set();
  for (let i = 0; i < 2000; i++) { const g = Lv.pickHidden(ten, 0.5, rnd); g.forEach((id) => freq[id]++); sets.add(g.slice().sort((a, b) => a - b).join()); }
  const fr = freq.slice(1);
  if (Math.min(...fr) < 800 || Math.max(...fr) > 1200 || sets.size < 200) errors.push(`隠す: 選び方が偏っている（${fr.join(',')}、${sets.size} 通り）`);
  const steps = PH.map((ph) => `${ph.phase} ${ph.from}–${ph.to}: ${(100 / (ph.to - ph.from)).toFixed(1)}%刻み`);
  hideStat = `hide: ${steps.join(' / ')}（L99 ${pct(99)}%、やさしい ${Lv.easyParams().hide * 100}%）、10県から5県 ×2000回で各県 ${Math.min(...fr)}〜${Math.max(...fr)} 回・${sets.size}/252 通り`;
}

console.table(r.rows.map((x) => ({
  id: x.id, name: x.name, parts: x.parts, pieceParts: x.pieceParts, sizeKm: x.sizeKm,
  'tol km (min〜max)': `${x.tolKmMin}〜${x.tolKmMax}`, checks: x.checks, ok: x.ok,
})));
const totalChecks = r.rows.reduce((s, x) => s + x.checks, 0);
console.log(`features=${feats.length} points=${points} prefs=${r.count} judgeChecks=${totalChecks} scales=${scales.map((s) => s.toFixed(1)).join(',')}`);
console.table(lvRows);
console.table(hintRows);
console.log(`hint icons: plans=${hintPlans} icons=${hintIcons} (47県 × 8表示 × 1〜3巡目)`);
console.log(`kana: ${kanaRows.map((x) => x.id + x.kana).join(' ')}`);
console.log(easyStat);
console.log(hideStat);
console.log(`hooks: files=${hookFiles.length} (${(hookBytes / 1024 / 1024).toFixed(1)}MB) manifest=${hookRows.length} CC0=${hookRows.filter((x) => x.license === 'CC0').length} CC-BY=${hookRows.filter((x) => x.license === 'CC-BY').map((x) => x.pref).join('・')}`);
if (voice) console.log(`voice: hold=${Object.keys(voice.hold).length} placed=${Object.keys(voice.placed).length} enc=${voice.enc.length} complete=${voice.complete.length} snap=${voice.snap} files=${audioFiles.length} (${(audioBytes / 1024 / 1024).toFixed(1)}MB)`);

if (errors.length) {
  console.error('NG');
  errors.forEach((e) => console.error(' - ' + e));
  process.exit(1);
}
console.log('OK: 全47県のデータ・吸着判定・音声ファイル・難易度（L1〜99）・音フック（47本とクレジット）・お助けアイコン（素材と置き方・自動提示のペースと囲みの巡）・県名のひらがな（BRIEF6 の表）・やさしいモード（介助と吸着の範囲）・回答済みを隠す（フェーズごとの率と選び方）を確認しました');
