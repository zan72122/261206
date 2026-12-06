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
//   - トレイ: 全40か国が、レベルで決まる 4〜8 枠のどの数でも均一表示に収まる
//   - 外部リソース・音: index.html と js/ に外部 URL がない。音を出すのは js/voice.js の HTMLAudio だけ
//     （BRIEF2 が BRIEF.md の「音なし」を上書き。Web Audio・読み上げは使わない）。
//     読み込み順が data → voice_files → hook_credits → geo → difficulty → kana → voice → game → level。
//     固定UIは音声・「あ」・レベルのボタンの3つだけで（BRIEF3）、重ならない
//   - 難易度（BRIEF3）: js/difficulty.js の地域区分・隣接地域が BRIEF3.md の表と一致し、40か国＋日本を1つずつ含む。
//     半球は面積最大ポリゴンの重心経度で決まる。レベル1〜99 の配分（付録）どおりの値で、どの軸もレベルが上がって易しくならない
//     （ズームは国ごとに倍率が下がる一方、L25 ≥ L26 の光）。出題順は L1–40 が BRIEF.md の固定順そのもの・どのレベルも1〜40 の並べ替え、
//     顔ぶれの偏り。トレイの分け方（最後のトレイだけ少ない）。陸の隣国の一覧が地図にある国だけを指し、島国は海を挟んだ最寄り1か国。
//     海岸線と国境の切り分け（内陸国に海岸線がほぼ無く、島国に国境が無い）
//   - 音声（BRIEF2）: data/voice_files.js が正本の voice/production_manifest.json から作った一覧と同じ。
//     manifest の40か国の order・ISO・声色が voice/VOICE_ASSIGNMENT.md の表と GeoJSON の order と一致し、
//     ファイル名が {order2桁}_{声色}_{hold|placed}。励まし5本・完成2本の声色も表どおり。合計87本。
//     audio/ にあるファイルはすべて一覧に載っている名前の MP3。励まし5本は audio/ にあり、pref-puzzle の MP3 と同一。
//     hold/placed/complete の82本は後日追加なので、無くても NG にしない（--strict-audio を付けると87本すべて必須）
//   - 音フック（BRIEF4）: hooks/ に GeoJSON の order 1〜40・iso_a3 で決まる {order2桁}_{ISO}.mp3 がちょうど40本（不足・余分・命名違いなし）、
//     どれも MP3（MPEG1 Layer III・48kHz・モノラル・64kbps）で中身が互いに違い、長さが台帳とほぼ同じ（±0.15秒）。
//     hooks_manifest.md の表が order 1〜40 を1行ずつ持ち、国名が GeoJSON（ひらがな（表記））と一致、ライセンスは CC0 か CC-BY、
//     元URL は作者本人の Freesound の素材ページで重複なし、クレジット表記は CC-BY なら「作者名 / タイトル / URL」・CC0 なら不要の注記、
//     内訳が台帳の「ライセンス内訳」の行と一致。data/hook_credits.js（アプリ内に出すクレジット）が台帳から作ったものと一致し、
//     CC-BY の全件を載せている。コード: 音フックは voice.js が hooks/ から鳴らし、game.js はタップ（release のタップの経路）でだけ鳴らす
//     （はまったとき finishPlace では鳴らさない、hold はドラッグを始めたとき startDrag）。level.js がクレジットを出す（リンクにしない）
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { buildVoiceList } from './build-voice-list.mjs';
import { parseManifest as parseHookManifest, creditsFrom as hookCreditsFrom, CC0_NOTE, MANIFEST as HOOK_MANIFEST } from './build-hook-credits.mjs';

const require = createRequire(import.meta.url);
const Geo = require('../js/geo.js');
const Lv = require('../js/difficulty.js');
const strictAudio = process.argv.includes('--strict-audio');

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

// 6. トレイの均一表示（game.js の layoutSlots と同じ割り付け。トレイの数はレベルで 8〜4）
for (const batch of [4, 5, 6, 7, 8]) {
  const cellW = Math.min(L.W / batch, 420);
  const boxW = cellW - 2 * Math.min(28, cellW * 0.09), boxH = L.bodyH - 2 * Math.min(16, L.bodyH * 0.1);
  for (const c of world.targets) {
    const b = c.coreBox, w = b[2] - b[0], h = b[3] - b[1];
    const ts = Math.min(boxW / w, boxH / h);
    const fill = Math.max((w * ts) / boxW, (h * ts) / boxH);
    ok(w * ts <= boxW + 1e-6 && h * ts <= boxH + 1e-6 && Math.abs(fill - 1) < 1e-9, `${c.nameJa}: トレイ ${batch} 枠のとき枠に均一に収まらない`);
  }
}

// 7. 外部リソース・音・読み込み順・固定UI
const html = readFileSync(here('index.html'), 'utf8');
const jsFiles = readdirSync(here('js')).filter((f) => f.endsWith('.js'));
const code = jsFiles.map((f) => readFileSync(here('js/' + f), 'utf8'));
ok(!/(src|href)\s*=\s*["']?(https?:)?\/\//i.test(html), 'index.html に外部 URL がある');
ok(!/@import|url\(\s*["']?https?:/i.test(html), 'index.html の CSS に外部リソースがある');
for (const [i, t] of code.entries()) {
  ok(!/https?:\/\//.test(t), `js/${jsFiles[i]} に外部 URL がある`);
  ok(!/\b(AudioContext|webkitAudioContext|speechSynthesis|SpeechSynthesis)\b/.test(t), `js/${jsFiles[i]} に Web Audio・読み上げのコードがある`);
  if (jsFiles[i] !== 'voice.js') ok(!/\bnew\s+(window\.)?Audio\b|\.play\(/.test(t), `js/${jsFiles[i]} に音を出すコードがある（音を出すのは voice.js だけ）`);
}
ok(jsFiles.includes('voice.js'), 'js/voice.js がない');
const voiceJs = jsFiles.includes('voice.js') ? readFileSync(here('js/voice.js'), 'utf8') : '';
ok(/var BASE = 'audio\/';/.test(voiceJs), '音声を audio/ の相対パスで読み込んでいない');
const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((x) => x[1]);
ok(JSON.stringify(scripts) === JSON.stringify(['data/world_countries_simplified.js', 'data/voice_files.js', 'data/hook_credits.js', 'js/geo.js', 'js/difficulty.js', 'js/kana.js', 'js/voice.js', 'js/game.js', 'js/level.js']), '読み込み順が想定外: ' + scripts.join(', '));
// 固定UI（BRIEF2 (a)・BRIEF3）: 音声・「あ」・レベルの3つだけ。音声ボタンはアイコンのみ・既定 ON。右上に同じ高さで並び、重ならない
const buttons = [...html.matchAll(/<button\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/button>/g)].map((x) => ({ id: x[1], tag: x[0], text: x[2].replace(/<[^>]*>/g, '').trim() }));
ok((html.match(/<button/g) || []).length === 3 && buttons.length === 3 && ['voice-toggle', 'kana-toggle', 'level-toggle'].every((id) => buttons.some((b) => b.id === id)),
  '固定のボタンが音声・「あ」・レベルの3つになっていない: ' + buttons.map((b) => b.id).join(', '));
const lbtn = buttons.find((b) => b.id === 'level-toggle');
ok(lbtn && /^Lv\d+$/.test(lbtn.text), `レベルのボタンが「Lv＋数字」になっていない（${lbtn && lbtn.text}）`);
const vbtn = buttons.find((b) => b.id === 'voice-toggle');
ok(vbtn && vbtn.text === '' && /<svg/.test(vbtn.tag) && /aria-pressed="true"/.test(vbtn.tag), '音声ボタンがアイコンのみ（文字なし）・既定 ON になっていない');
const kbtn = buttons.find((b) => b.id === 'kana-toggle');
ok(kbtn && kbtn.text === 'あ', '「あ」ボタンの文字が変わっている');
const cssRule = (id) => (html.match(new RegExp('#' + id + '\\s*\\{([^}]*)\\}')) || [])[1] || '';
const cssPx = (rule, prop) => { const m = rule.match(new RegExp('(?:^|[;\\s])' + prop + ':\\s*(?:calc\\([^+]*\\+\\s*)?(\\d+(?:\\.\\d+)?)px')); return m ? Number(m[1]) : NaN; };
const btnBox = (id) => { const r = cssRule(id); return { top: cssPx(r, 'top'), right: cssPx(r, 'right'), w: cssPx(r, 'width'), h: cssPx(r, 'height'), fixed: /position:\s*fixed/.test(r) }; };
const vb = btnBox('voice-toggle'), kb = btnBox('kana-toggle');
const btnGap = Math.abs(kb.right - vb.right) - Math.max(vb.w, kb.w);
ok(vb.fixed && kb.fixed && vb.top === kb.top && vb.w === kb.w && vb.h === kb.h && vb.right < kb.right && btnGap >= 8,
  `右上の2つのボタンの配置が想定外（音声 right ${vb.right}px・「あ」 right ${kb.right}px・幅 ${vb.w}/${kb.w}px・間 ${btnGap}px）`);
{
  const lr = cssRule('level-toggle');
  const lb = { top: cssPx(lr, 'top'), right: cssPx(lr, 'right'), h: cssPx(lr, 'height'), fixed: /position:\s*fixed/.test(lr) };
  const lvGap = lb.right - (kb.right + kb.w);
  ok(lb.fixed && lb.top === kb.top && lb.h === kb.h && lvGap >= 8,
    `レベルのボタンが「あ」の左に同じ高さで並んでいない（right ${lb.right}px・「あ」の左端まで ${lvGap}px）`);
}

// 8. 音声（BRIEF2）: 再生ファイル一覧と正本（manifest・VOICE_ASSIGNMENT.md）・GeoJSON・audio/ の中身
const manifest = JSON.parse(readFileSync(here('voice/production_manifest.json'), 'utf8'));
const assignment = readFileSync(here('voice/VOICE_ASSIGNMENT.md'), 'utf8');
let voiceList = null;
try { voiceList = buildVoiceList(manifest); } catch (e) { errors.push('manifest から再生ファイル一覧を作れない: ' + e.message); }
const vfText = readFileSync(here('data/voice_files.js'), 'utf8');
ok(!/https?:\/\//.test(vfText), 'data/voice_files.js に外部 URL がある');
const vfm = vfText.match(/window\.WORLD_VOICE_FILES = ([\s\S]*);\s*$/);
let voiceFiles = null;
if (!vfm) errors.push('data/voice_files.js の形式が想定外');
else { try { voiceFiles = JSON.parse(vfm[1]); } catch (e) { errors.push('data/voice_files.js を読めない: ' + e.message); } }
if (voiceList && voiceFiles) ok(JSON.stringify(voiceFiles) === JSON.stringify(voiceList), 'data/voice_files.js が manifest と一致しない（node tools/build-voice-list.mjs で作り直す）');
// 声色ロスター（VOICE_ASSIGNMENT.md）: v1〜v7 → ファイル名用表記
const roster = {};
for (const r of assignment.matchAll(/^\|\s*(v\d)\s[^|]*\|\s*(v\d_[a-z_]+)\s*\|/gm)) roster[r[1]] = r[2];
ok(Object.keys(roster).length === 7, `VOICE_ASSIGNMENT.md の声色ロスターを7声色読めない（${Object.keys(roster).length}）`);
ok(JSON.stringify(Object.values(roster).sort()) === JSON.stringify(Object.keys(manifest.voices || {}).sort()), 'VOICE_ASSIGNMENT.md と manifest の声色が一致しない');
// 国別割り当て（order 順の表）
const assign = new Map();
for (const r of assignment.matchAll(/^\|\s*(\d+)\s*\|\s*([A-Z]{3})\s*\|\s*([^|]+?)\s*\|\s*(v\d)\b[^|]*\|\s*$/gm)) {
  if (assign.has(Number(r[1]))) errors.push(`VOICE_ASSIGNMENT.md の order ${r[1]} が重複`);
  assign.set(Number(r[1]), { iso: r[2], name: r[3], voice: roster[r[4]] });
}
ok(assign.size === 40, `VOICE_ASSIGNMENT.md の国別割り当てを40か国読めない（${assign.size}）`);
const mCountries = manifest.countries || [];
ok(mCountries.length === 40 && new Set(mCountries.map((c) => c.order)).size === 40, 'manifest の countries が order 1〜40 の40か国でない');
for (const c of mCountries) {
  const a = assign.get(c.order), g = byOrder.get(c.order);
  ok(a && a.iso === c.iso_a3 && a.name === c.name && a.voice === c.voice, `order ${c.order}: manifest（${c.iso_a3} ${c.name} ${c.voice}）と VOICE_ASSIGNMENT.md（${a ? a.iso + ' ' + a.name + ' ' + a.voice : 'なし'}）が一致しない`);
  ok(g && g.iso_a3 === c.iso_a3 && g.name_hiragana === c.name_hiragana, `order ${c.order}: manifest（${c.iso_a3} ${c.name_hiragana}）と GeoJSON（${g ? g.iso_a3 + ' ' + g.name_hiragana : 'なし'}）が一致しない`);
}
for (let o = 2; o <= 40; o++) {
  const v0 = assign.get(o - 1), v1 = assign.get(o);
  if (v0 && v1) ok(v0.voice !== v1.voice, `order ${o - 1} と ${o} が同じ声色（${v1.voice}）`);
}
// 励まし（enc01=v2 …）と完成（v1・v3）の声色
const encVoices = Object.fromEntries([...assignment.matchAll(/(enc0[1-5])=(v\d)/g)].map((r) => [r[1], roster[r[2]]]));
const mEnc = manifest.encouragement || [];
ok(Object.keys(encVoices).length === 5 && mEnc.length === 5, `励ましが5本でない（表 ${Object.keys(encVoices).length}・manifest ${mEnc.length}）`);
for (const e of mEnc) {
  ok(encVoices[e.id] === e.voice && e.file === `${e.id}_${e.voice}.wav` && e.source === 'reuse', `${e.id}: 声色・ファイル名・流用の指定が表と一致しない（${e.voice} ${e.file} ${e.source}）`);
}
const completeVoices = [...((assignment.match(/完成2本[:：][^\n]*/) || [''])[0].matchAll(/\b(v\d)\b/g))].map((r) => roster[r[1]]).sort();
const mComplete = manifest.completion || [];
ok(completeVoices.length === 2 && JSON.stringify(mComplete.map((e) => e.voice).sort()) === JSON.stringify(completeVoices) &&
  mComplete.every((e) => e.file === `complete_${e.voice}.wav`), '完成2本の声色・ファイル名が表と一致しない');
ok(manifest.total_files === 87 && manifest.generated_files === 82 && manifest.reuse_files === 5, 'manifest の本数が 87（生成82＋流用5）でない');
// audio/ の中身
const audioNames = existsSync(here('audio')) ? readdirSync(here('audio')).filter((f) => !f.startsWith('.')) : [];
const audioSet = new Set(audioNames);
const expected = voiceList ? [...Object.values(voiceList.hold), ...Object.values(voiceList.placed), ...voiceList.enc, ...voiceList.complete] : [];
const expectedSet = new Set(expected);
ok(expected.length === 87 && expectedSet.size === 87, `再生ファイル一覧が87本（重複なし）でない（${expected.length}・重複なし ${expectedSet.size}）`);
const unknownAudio = audioNames.filter((f) => !expectedSet.has(f));
ok(unknownAudio.length === 0, `audio/ に一覧（manifest）に無いファイルがある（名前の間違い？ WAV は入れない）: ${unknownAudio.join(', ')}`);
const presentAudio = expected.filter((f) => audioSet.has(f));
const missingAudio = expected.filter((f) => !audioSet.has(f));
for (const f of presentAudio) {
  const b = readFileSync(here('audio/' + f));
  ok(b.length > 1000 && ((b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)), `audio/${f} が MP3 でない`);
}
if (voiceList) {
  ok(voiceList.enc.every((f) => audioSet.has(f)), '励まし5本が audio/ にそろっていない: ' + voiceList.enc.filter((f) => !audioSet.has(f)).join(', '));
  const prefAudio = new URL('../../pref-puzzle/audio/', import.meta.url);
  if (existsSync(prefAudio)) {
    for (const f of voiceList.enc) {
      if (!audioSet.has(f)) continue;
      const src = new URL(f, prefAudio);
      ok(existsSync(src) && readFileSync(src).equals(readFileSync(here('audio/' + f))), `audio/${f} が pref-puzzle/audio/ の同名ファイルと同一でない（流用のはず）`);
    }
  }
}
if (strictAudio) ok(missingAudio.length === 0, `--strict-audio: audio/ に無いファイルが ${missingAudio.length} 本ある: ${missingAudio.slice(0, 5).join(', ')}${missingAudio.length > 5 ? ' …' : ''}`);

// 9. 難易度（BRIEF3）
const brief3 = readFileSync(here('BRIEF3.md'), 'utf8');
const isoByName = new Map(targets.map((f) => [f.properties.name_ja, f.properties.iso_a3]));
isoByName.set('日本', 'JPN');
const regionKeyByName = new Map(Object.entries(Lv.REGIONS).map(([k, r]) => [r.name, k]));
// 9-1. 地域区分の表（BRIEF3「地域区分」）と js/difficulty.js の対応表
{
  const sec = (brief3.split('## 地域区分')[1] || '').split('\n## ')[0];
  const rows = [];
  for (const line of sec.split('\n')) {
    const r = line.match(/^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*$/);
    if (!r || r[1] === '地域' || /^-+$/.test(r[1])) continue;
    const japan = /日本/.test(r[2]);
    const names = r[2].replace(/（[^）]*）/g, '').split('、').map((s) => s.trim()).filter(Boolean);
    const isos = names.map((n) => isoByName.get(n) || '?' + n);
    if (japan) isos.push('JPN');
    rows.push({ name: r[1], isos });
  }
  ok(rows.length === 10, `BRIEF3.md の地域区分の表を10地域読めない（${rows.length}）`);
  ok(rows.length === Object.keys(Lv.REGIONS).length, 'difficulty.js の地域の数が BRIEF3 と違う');
  for (const row of rows) {
    const k = regionKeyByName.get(row.name);
    const mine = k ? Lv.REGIONS[k].isos.slice().sort() : [];
    ok(k && JSON.stringify(mine) === JSON.stringify(row.isos.slice().sort()), `地域「${row.name}」: BRIEF3 は ${row.isos.join(',')}、difficulty.js は ${mine.join(',')}`);
  }
  const all = Object.values(Lv.REGIONS).flatMap((r) => r.isos);
  ok(all.length === 41 && new Set(all).size === 41 && targets.every((f) => all.includes(f.properties.iso_a3)) && all.includes('JPN'),
    '地域区分が40か国＋日本をちょうど1回ずつ含んでいない');
  // 隣接地域（BRIEF3 の「隣接地域」の一覧。対称）
  const adjText = (sec.split('- 隣接地域')[1] || '').split(/\n- /)[0].replace(/\s+/g, '');
  const adj = {};
  for (const m of adjText.matchAll(/([^／↔:：]+)↔([^／]+)/g)) adj[m[1]] = m[2].replace(/。$/, '').split('・').sort();
  ok(Object.keys(adj).length === 10, `BRIEF3.md の隣接地域を10地域読めない（${Object.keys(adj).length}）`);
  for (const [k, r] of Object.entries(Lv.REGIONS)) {
    const mine = r.next.map((n) => Lv.REGIONS[n] && Lv.REGIONS[n].name).sort();
    ok(JSON.stringify(mine) === JSON.stringify(adj[r.name] || []), `隣接地域「${r.name}」: BRIEF3 は ${(adj[r.name] || []).join('・')}、difficulty.js は ${mine.join('・')}`);
    for (const n of r.next) ok(Lv.REGIONS[n] && Lv.REGIONS[n].next.includes(k), `隣接地域が対称でない: ${r.name} → ${Lv.REGIONS[n] && Lv.REGIONS[n].name}`);
  }
}
// 9-2. 半球（面積最大ポリゴンの重心経度。±180度をまたぐ国も一意）と、地域の範囲に使う国の範囲
const hemiRows = world.targets.map((c) => ({ name: c.nameJa, lon: c.center[0], hemi: Lv.hemiOf(c) }));
ok(hemiRows.every((h) => h.hemi === (h.lon >= 0 ? 'east' : 'west')), '半球の判定が重心経度と合わない');
ok(Lv.hemiOf(world.byIso.RUS) === 'east' && Lv.hemiOf(world.byIso.USA) === 'west' && Lv.hemiOf(world.byIso.NZL) === 'east', '180度をまたぐ国の半球が想定外（ロシア・ニュージーランドは東、アメリカは西）');
for (const iso of ['RUS', 'USA', 'NZL']) {
  const b = Lv.regionBox(world.byIso[iso]);
  ok(b[2] - b[0] < 180, `${iso}: 地域の範囲に使う範囲が面積最大ポリゴンだけになっていない（経度幅 ${(b[2] - b[0]).toFixed(1)}）`);
}
// 9-3. レベルごとの値（付録の配分）
const P = (n) => Lv.params(n);
const LVS = Array.from({ length: 99 }, (_, i) => i + 1);
ok(Lv.clampLevel(0) === 1 && Lv.clampLevel(100) === 99 && Lv.clampLevel('abc') === 1 && Lv.clampLevel('42') === 42, 'レベルが 1〜99 に収まらない');
ok(LVS.every((n) => (P(n).zoom !== null) === (n <= 25)), '自動ズームが L1–25 だけになっていない');
ok(LVS.every((n) => (P(n).glow !== null) === (n >= 26 && n <= 40)), 'ヒントの光が L26–40 だけになっていない');
ok(LVS.every((n) => !(P(n).zoom !== null && P(n).glow)), 'ズームと光を同時に使うレベルがある');
ok(P(1).zoom === 0 && Math.abs(P(12).zoom - 1) < 1e-12 && Math.abs(P(19).zoom - 2) < 1e-12 && P(25).zoom > 2.5 && P(25).zoom < 3,
  `ズームの段階が付録と違う（L1 ${P(1).zoom}・L12 ${P(12).zoom}・L19 ${P(19).zoom}・L25 ${P(25).zoom}）`);
ok(Math.abs(P(26).glow.opacity - 0.35) < 1e-9 && Math.abs(P(26).glow.duration - 2500) < 1e-9 && Math.abs(P(40).glow.opacity - 0.05) < 1e-9 && Math.abs(P(40).glow.duration - 600) < 1e-9,
  '光の強さ・時間が付録（0.35→0.05、2.5秒→0.6秒）と違う');
const batchWant = (n) => (n <= 50 ? 8 : n <= 53 ? 7 : n <= 56 ? 6 : n <= 59 ? 5 : 4);
ok(LVS.every((n) => P(n).batch === batchWant(n)), 'トレイの数が L1–50 で8、L51–62 で 8→7→6→5→4 になっていない');
ok(LVS.every((n) => (n <= 40 ? P(n).fixed === 40 : n >= 50 ? P(n).fixed === 0 : P(n).fixed > 0 && P(n).fixed < 40)), '並び（固定順のまま残す数）が L1–40 で全部・L41–49 で途中・L50 からなし、になっていない');
ok(LVS.every((n) => (n <= 62 ? P(n).bias === 1 : n >= 75 ? P(n).bias === -1 : P(n).bias < 1 && P(n).bias > -1)), '顔ぶれが L63–75 で大きい国中心 → 小さい国中心になっていない');
const modeWant = (n) => (n <= 75 ? 'always' : n <= 87 ? 'near' : n <= 95 ? 'held' : 'none');
ok(LVS.every((n) => P(n).border.mode === modeWant(n)), '境界線の段階が L76–87 周辺・L88–95 全体・L96–99 非表示になっていない');
ok([76, 77, 78, 79].every((n) => P(n).border.near === Lv.NEAR_ALL) && [80, 81, 82, 83].every((n) => P(n).border.near === 3) && [84, 85, 86, 87].every((n) => P(n).border.near === 1),
  '周辺表示の範囲が 隣接国すべて → 3か国 → 1か国 になっていない');
ok([96, 97, 98, 99].every((n, i, a) => P(n).border.faint > 0 && P(n).border.faint < 0.4 && (i === 0 || P(n).border.faint < P(a[i - 1]).border.faint)) && LVS.every((n) => n >= 96 || P(n).border.faint === 0),
  'L96–99 の対象国の輪郭が、ごく薄く・段階的にさらに薄く、になっていない');
// 9-4. 難易度は単調に上がる（どの軸も、レベルが上がって易しくならない。フェーズの移り目も含む）
const zpad = Math.round(Math.max(24, Math.min(L.W, L.mapH) * 0.05));
const assists = LVS.map((n) => Lv.assist(n, world, L.W, L.mapH, zpad, fit.s * 10, fit.s));
for (const key of ['place', 'fixed', 'batch', 'bias', 'border']) {
  const bad = LVS.filter((n, i) => i > 0 && assists[i][key] > assists[i - 1][key] + 1e-9);
  ok(bad.length === 0, `易化「${key}」がレベルが上がって強くなる所がある: L${bad.join(', L')}`);
}
ok(assists[24].place >= 1 && assists[25].place <= 1 + 1e-9, `ズームの最後（L25: ${assists[24].place.toFixed(3)}）が光の最初（L26: ${assists[25].place.toFixed(3)}）より弱い`);
const zoomRows = [];
for (const c of world.targets) {
  let prev = Infinity;
  const row = { name: c.nameJa, region: Lv.REGIONS[Lv.regionOf(c)] ? Lv.REGIONS[Lv.regionOf(c)].name : '?' };
  const K = Lv.zoomBoxes(world, c);
  for (let n = 1; n <= 25; n++) {
    const z = Lv.zoomView(world, c, P(n).zoom, L.W, L.mapH, zpad, fit.s * 10, fit.s);
    const vis = [z.c[0] - L.W / 2 / z.s, z.c[1] - L.mapH / 2 / z.s, z.c[0] + L.W / 2 / z.s, z.c[1] + L.mapH / 2 / z.s];
    const inside = (b) => b[0] >= vis[0] - 1e-6 && b[1] >= vis[1] - 1e-6 && b[2] <= vis[2] + 1e-6 && b[3] <= vis[3] + 1e-6;
    if (z.s > prev + 1e-9) errors.push(`${c.nameJa}: L${n} の自動ズームが L${n - 1} より強い`);
    if (!inside(Lv.regionBox(c))) errors.push(`${c.nameJa}: L${n} の自動ズームで国が画面からはみ出す`);
    if (n === 1 && !inside(K[0])) errors.push(`${c.nameJa}: L1 の自動ズームで地域全体が映らない`);
    if (z.s < fit.s - 1e-9 || z.s > fit.s * 10 + 1e-9) errors.push(`${c.nameJa}: L${n} の自動ズームの倍率が全体表示〜最大拡大の外`);
    prev = z.s;
    if ([1, 7, 13, 19, 25].includes(n)) row['L' + n] = +(z.s / fit.s).toFixed(2);
  }
  zoomRows.push(row);
}
for (let i = 0; i < 3; i++) {
  ok(world.targets.every((c) => { const K = Lv.zoomBoxes(world, c); return K[i][0] >= K[i + 1][0] && K[i][1] >= K[i + 1][1] && K[i][2] <= K[i + 1][2] && K[i][3] <= K[i + 1][3]; }),
    `ズームの範囲が入れ子になっていない（段 ${i} ⊂ 段 ${i + 1}）`);
}
// 9-5. 出題順（L1–40 は BRIEF.md の固定順。どのレベルも 1〜40 の並べ替え。顔ぶれの偏り）とトレイの分け方
{
  let seed = 20261206;
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const ident = Array.from({ length: 40 }, (_, i) => i + 1);
  let bad = 0;
  for (const n of LVS) {
    for (let k = 0; k < (n <= 40 ? 1 : 20); k++) {
      const o = Lv.makeOrder(n, rnd);
      const okPerm = o.length === 40 && JSON.stringify(o.slice().sort((a, b) => a - b)) === JSON.stringify(ident);
      const okFixed = JSON.stringify(o.slice(0, P(n).fixed)) === JSON.stringify(ident.slice(0, P(n).fixed));
      if (!okPerm || !okFixed) bad++;
    }
  }
  ok(bad === 0, `出題順が 1〜40 の並べ替えでない／固定順の部分が崩れている（${bad} 件）`);
  ok(LVS.filter((n) => n <= 40).every((n) => JSON.stringify(Lv.makeOrder(n, rnd)) === JSON.stringify(ident)), 'L1–40 の出題順が BRIEF.md の固定順（order 1〜40）でない');
  const meanPos = (n, from, to) => {
    let s = 0, m = 0;
    for (let k = 0; k < 300; k++) { const o = Lv.makeOrder(n, rnd); for (let x = from; x <= to; x++) { s += o.indexOf(x); m++; } }
    return s / m;
  };
  const big62 = meanPos(62, 1, 8), small62 = meanPos(62, 33, 40), big75 = meanPos(75, 1, 8), small75 = meanPos(75, 33, 40);
  ok(big62 < small62 - 8 && big75 > small75 + 8, `顔ぶれ: L62 は大きい国（order 1〜8）が先に出やすく（平均の位置 ${big62.toFixed(1)} < ${small62.toFixed(1)}）、L75 は小さい国（33〜40）が先に出やすい（${small75.toFixed(1)} < ${big75.toFixed(1)}）、になっていない`);
  const sizes = (b) => Lv.trays(ident, b).map((t) => t.length).join(',');
  ok(sizes(8) === '8,8,8,8,8' && sizes(7) === '7,7,7,7,7,5' && sizes(6) === '6,6,6,6,6,6,4' && sizes(5) === '5,5,5,5,5,5,5,5' && sizes(4) === '4,4,4,4,4,4,4,4,4,4',
    `トレイの分け方が想定外（8: ${sizes(8)} / 7: ${sizes(7)} / 6: ${sizes(6)}）`);
}
// 9-6. 境界線の「周辺」: 陸の隣国の一覧（事実）が地図にある国を指し、島国は海を挟んで最も近い国1つ
const nearRows = [];
{
  const landKeys = Object.keys(Lv.LAND).sort();
  ok(JSON.stringify(landKeys) === JSON.stringify(world.targets.map((c) => c.iso).sort()), '陸の隣国の一覧が対象40か国ちょうどでない');
  const islands = landKeys.filter((k) => !Lv.LAND[k].length).sort();
  ok(JSON.stringify(islands) === JSON.stringify(['AUS', 'CUB', 'NZL', 'PHL']), `陸の隣国が無い国が想定外: ${islands.join(',')}`);
  for (const c of world.targets) {
    const land = Lv.LAND[c.iso];
    const missing = land.filter((iso) => !world.byIso[iso]);
    ok(missing.length === 0 && !land.includes(c.iso), `${c.nameJa}: 陸の隣国に地図に無い国・自分がある: ${missing.join(',')}`);
    // 陸の隣国は地図の上でも接している（範囲が重なるか、ごく近い）
    for (const iso of land) {
      const q = world.byIso[iso];
      if (!q) continue;
      const gap = Math.max(0, c.box[0] - q.box[2], q.box[0] - c.box[2], c.box[1] - q.box[3], q.box[1] - c.box[3]);
      ok(gap < 0.3, `${c.nameJa}: 陸の隣国 ${q.nameEn} と地図の上で離れている（${gap.toFixed(2)}）`);
    }
    const all = Lv.nearIds(world, c, Lv.NEAR_ALL), three = Lv.nearIds(world, c, 3), one = Lv.nearIds(world, c, 1);
    ok(all.length >= 1 && one.length === 1 && three.length === Math.min(3, all.length) && one[0] === all[0] && three.every((x, i) => x === all[i]),
      `${c.nameJa}: 周辺の国が 隣接国すべて ⊇ 3か国 ⊇ 1か国 になっていない（${all.join(',')}）`);
    if (!land.length) ok(all.length === 1 && world.byIso[all[0]] && all[0] !== c.iso, `${c.nameJa}（島国）: 海を挟んで最も近い国が1つに決まらない`);
    nearRows.push({ name: c.nameJa, 周辺: all.map((iso) => (world.byIso[iso] || {}).nameEn || iso).join('・') + (land.length ? '' : '（海を挟んで最寄り）') });
  }
}
// 9-7. 海岸線と国境の切り分け（国境を隠す段階で使う）
let split = null;
{
  split = Geo.splitBorders(world);
  const len = (lines) => (lines || []).reduce((s, l) => { for (let i = 2; i < l.length; i += 2) s += Math.hypot(l[i] - l[i - 2], l[i + 1] - l[i - 1]); return s; }, 0);
  const share = (iso) => { const c = world.byIso[iso], a = len(c.coastLines), b = len(c.innerLines); return { coast: a, inner: b, ratio: a / (a + b) }; };
  ok(split.coastEdges > 0 && split.innerEdges > 0, '海岸線か国境のどちらかが1本もない');
  for (const iso of ['CHE', 'AUT', 'MNG', 'HUN', 'BOL']) {
    const s = share(iso);
    ok(s.ratio < 0.05, `内陸国 ${iso} に海岸線が多すぎる（${(s.ratio * 100).toFixed(1)}%）`);
  }
  for (const iso of ['AUS', 'ISL', 'MDG', 'NZL']) {
    const s = share(iso);
    ok(s.inner === 0 && s.coast > 0, `島国 ${iso} に国境がある（国境 ${s.inner.toFixed(2)}）`);
  }
  for (const iso of ['FRA', 'ESP', 'RUS', 'CHN', 'BRA']) {
    const s = share(iso);
    ok(s.coast > 0 && s.inner > 0, `${iso} に海岸線と国境の両方がない`);
  }
}
// 9-8. ゲーム側: レベルの保存先・最低サイズ化はレベルで変えない
{
  const gameJs = readFileSync(here('js/game.js'), 'utf8');
  ok(/'world-puzzle-level'/.test(gameJs), 'レベルの保存先（localStorage の world-puzzle-level）がない');
  ok((gameJs.match(/setMagnification\(/g) || []).length === 1, '最低サイズ化の拡大率を決め直している（レベルで変えないこと）');
}

// 10. 音フック（BRIEF4）
// MP3 の先頭フレームの形式と、固定ビットレートとして見た長さ[秒]（先頭の Xing/Info フレームや末尾の詰め物も含むので、実際より 0.05秒ほど長く出る）
function mp3Info(b) {
  let p = 0;
  if (b.length > 10 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) {
    // ID3v2 タグ（大きさは syncsafe 整数。フッター付きなら +10）
    p = 10 + (((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f)) + ((b[5] & 0x10) ? 10 : 0);
  }
  while (p + 4 <= b.length && !(b[p] === 0xff && (b[p + 1] & 0xe0) === 0xe0)) p++;
  if (p + 4 > b.length) return null;
  const ver = (b[p + 1] >> 3) & 3, layer = (b[p + 1] >> 1) & 3;
  const bri = b[p + 2] >> 4, sri = (b[p + 2] >> 2) & 3, ch = b[p + 3] >> 6;
  const mpeg1 = ver === 3, layer3 = layer === 1;
  const kbps = mpeg1 && layer3 ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320][bri] || 0 : 0;
  const hz = mpeg1 ? [44100, 48000, 32000][sri] || 0 : 0;
  return { mpeg1, layer3, kbps, hz, mono: ch === 3, sec: kbps ? ((b.length - p) * 8) / (kbps * 1000) : NaN };
}
const hookRows = [];
const hookInfo = { files: 0, bytes: 0, secs: [], credits: 0 };
{
  // 10-1. hooks/ のファイル: GeoJSON の order 1〜40 と iso_a3 で決まる名前がちょうど40本
  const want = [...byOrder.keys()].sort((a, b) => a - b).map((o) => ({ order: o, file: `${String(o).padStart(2, '0')}_${byOrder.get(o).iso_a3}.mp3` }));
  ok(want.length === 40 && want.every((w, i) => w.order === i + 1), '音フック: GeoJSON の order 1〜40 がそろっていない');
  const names = existsSync(here('hooks')) ? readdirSync(here('hooks')).filter((f) => !f.startsWith('.')).sort() : [];
  const wantNames = new Set(want.map((w) => w.file));
  const missing = want.filter((w) => !names.includes(w.file)).map((w) => w.file);
  const extra = names.filter((f) => !wantNames.has(f));
  ok(missing.length === 0, `音フック: hooks/ に無いファイル（命名は {order2桁}_{ISO}.mp3）: ${missing.join(', ')}`);
  ok(extra.length === 0, `音フック: hooks/ に余分・命名違いのファイルがある: ${extra.join(', ')}`);

  // 10-2. 台帳（hooks_manifest.md）
  let manifestText = '', rows = [];
  try {
    manifestText = readFileSync(HOOK_MANIFEST, 'utf8');
    rows = parseHookManifest(manifestText);
  } catch (e) { errors.push('音フック: hooks_manifest.md を読めない: ' + e.message); }
  hookRows.push(...rows);
  ok(rows.length === 40 && rows.every((r, i) => r.order === i + 1 && r.orderText === String(i + 1)), `音フック: hooks_manifest.md の表が order 1〜40 を1行ずつ順に並べていない（${rows.length} 行）`);
  const rowOf = new Map(rows.map((r) => [r.order, r]));
  for (const r of rows) {
    const g = byOrder.get(r.order);
    ok(g && r.country === `${g.name_hiragana}（${g.name_ja}）`, `音フック order ${r.order}: 台帳の国「${r.country}」が GeoJSON（${g ? `${g.name_hiragana}（${g.name_ja}）` : 'なし'}）と一致しない`);
    ok(r.license === 'CC0' || r.license === 'CC-BY', `音フック order ${r.order}: ライセンスが CC0 / CC-BY でない（${r.license}）`);
    const um = /^https:\/\/freesound\.org\/people\/([^/]+)\/sounds\/(\d+)\/$/.exec(r.url);
    ok(um && um[1] === r.author, `音フック order ${r.order}: 元URL が作者（${r.author}）の Freesound の素材ページでない（${r.url}）`);
    ok(r.title !== '' && r.content !== '' && r.author !== '', `音フック order ${r.order}: 音の内容・素材タイトル・作者のどれかが空`);
    if (r.license === 'CC-BY') ok(r.credit === `${r.author} / ${r.title} / ${r.url}`, `音フック order ${r.order}: クレジット表記が「作者名 / タイトル / URL」になっていない（${r.credit}）`);
    else ok(r.credit === CC0_NOTE, `音フック order ${r.order}: CC0 のクレジット表記欄が「${CC0_NOTE}」でない（${r.credit}）`);
    ok(r.seconds > 0.5 && r.seconds <= 4.5 + 1e-9, `音フック order ${r.order}: 台帳の長さ ${r.seconds} 秒が 0.5〜4.5秒の外`);
  }
  ok(new Set(rows.map((r) => r.url)).size === rows.length, '音フック: 同じ素材（元URL）が2か国で使われている');
  const nCC0 = rows.filter((r) => r.license === 'CC0').length, nBY = rows.filter((r) => r.license === 'CC-BY').length;
  hookInfo.cc0 = nCC0;
  hookInfo.ccby = nBY;
  const summary = /ライセンス内訳[:：]\s*CC0\s*(\d+)\s*本\s*\/\s*CC-BY\s*(\d+)\s*本/.exec(manifestText);
  ok(summary && Number(summary[1]) === nCC0 && Number(summary[2]) === nBY,
    `音フック: 表のライセンスの数（CC0 ${nCC0} / CC-BY ${nBY}）が台帳の「ライセンス内訳」の行（${summary ? `CC0 ${summary[1]} / CC-BY ${summary[2]}` : '読めない'}）と一致しない`);

  // 10-3. 各ファイルの中身: MP3（MPEG1 Layer III・48kHz・モノラル・64kbps）、互いに別の中身、長さが台帳とほぼ同じ
  const hashes = new Map();
  for (const w of want) {
    if (!names.includes(w.file)) continue;
    const b = readFileSync(here('hooks/' + w.file));
    hookInfo.files++;
    hookInfo.bytes += b.length;
    const h = createHash('sha1').update(b).digest('hex');
    if (hashes.has(h)) errors.push(`音フック: hooks/${w.file} が ${hashes.get(h)} と同じ中身`);
    hashes.set(h, w.file);
    const info = b.length > 1000 ? mp3Info(b) : null;
    ok(info && info.mpeg1 && info.layer3, `音フック: hooks/${w.file} が MP3（MPEG1 Layer III）でない`);
    if (!info || !info.layer3) continue;
    ok(info.hz === 48000 && info.mono && info.kbps === 64, `音フック: hooks/${w.file} の形式が 48kHz モノラル 64kbps でない（${info.hz}Hz・${info.mono ? 'モノラル' : 'ステレオ'}・${info.kbps}kbps）`);
    hookInfo.secs.push(info.sec);
    const r = rowOf.get(w.order);
    if (r && isFinite(info.sec)) ok(Math.abs(info.sec - r.seconds) <= 0.15, `音フック: hooks/${w.file} の長さ（約 ${info.sec.toFixed(2)} 秒）が台帳の ${r.seconds} 秒と合わない`);
  }

  // 10-4. アプリ内のクレジット（data/hook_credits.js）: 台帳から作ったものと同じで、CC-BY の全件
  const credPath = here('data/hook_credits.js');
  const credText = existsSync(credPath) ? readFileSync(credPath, 'utf8') : '';
  const cm = credText.match(/window\.WORLD_HOOK_CREDITS = ([\s\S]*);\s*$/);
  let credits = null;
  if (!cm) errors.push('音フック: data/hook_credits.js が無いか形式が想定外（node tools/build-hook-credits.mjs で作る）');
  else { try { credits = JSON.parse(cm[1]); } catch (e) { errors.push('音フック: data/hook_credits.js を読めない: ' + e.message); } }
  if (credits && rows.length) {
    ok(JSON.stringify(credits) === JSON.stringify(hookCreditsFrom(rows)), '音フック: data/hook_credits.js が hooks_manifest.md と一致しない（node tools/build-hook-credits.mjs で作り直す）');
    const items = credits.items || [];
    hookInfo.credits = items.length;
    const byRows = rows.filter((r) => r.license === 'CC-BY');
    ok(items.length === byRows.length && byRows.every((r, i) => items[i] && items[i].order === r.order && items[i].credit === r.credit),
      `音フック: アプリ内のクレジットが CC-BY の全 ${byRows.length} 件を台帳の表記のまま載せていない（${items.length} 件）`);
  }

  // 10-5. コードの経路（静的）
  const src = (f) => (existsSync(here(f)) ? readFileSync(here(f), 'utf8') : '');
  const fnBody = (text, name) => { const i = text.indexOf('function ' + name + '('); if (i < 0) return ''; const j = text.indexOf('\n  function ', i + 1); return text.slice(i, j < 0 ? undefined : j); };
  const gameJs = src('js/game.js'), levelJs = src('js/level.js');
  ok(/var HOOK_BASE = 'hooks\/';/.test(voiceJs) && /\bhook: function \(order, iso\)/.test(voiceJs), '音フック: voice.js が hooks/ の相対パスから鳴らしていない（WorldVoice.hook がない）');
  ok((gameJs.match(/voice\('hook'/g) || []).length === 1 && /voice\('hook'/.test(fnBody(gameJs, 'release')) && /\btap\b/.test(fnBody(gameJs, 'release')),
    '音フック: game.js で音フックを鳴らすのが、離したとき（release）のタップの経路の1か所だけになっていない');
  ok(!/hook/.test(fnBody(gameJs, 'finishPlace')), '音フック: はまったとき（finishPlace）に音フックを鳴らしている（placed だけのはず）');
  ok(/voice\('hold'/.test(fnBody(gameJs, 'startDrag')) && !/voice\('hold'/.test(fnBody(gameJs, 'grab')) && (gameJs.match(/voice\('hold'/g) || []).length === 1,
    '音フック: hold がドラッグを始めたとき（startDrag）だけになっていない（タップでは鳴らさない）');
  ok(/WORLD_HOOK_CREDITS/.test(levelJs) && /\.credit\b/.test(levelJs) && !/createElement\(['"]a['"]\)|['"]a['"],/.test(levelJs),
    '音フック: level.js がクレジット（台帳の表記）を表示していない、またはリンクにしている');
}

// 結果
console.log(`geojson: ${feats.length} features, ${points} points / 対象 ${targets.length} か国 / 日本 ${japans.length}`);
console.log(`iPad 横 1366×1024: 地図 ${L.W}×${L.mapH}、全体表示 ${fit.s.toFixed(3)} px/度`);
console.log('最低サイズ化: ' + mags.map((x) => `${x.name}×${x.mag.toFixed(2)}`).join('、'));
console.table(r.rows.map((x) => ({ order: x.order, name: x.name, kana: x.kana, parts: x.parts, wrapped: x.wrapped, mag: x.mag, sidePx: x.sidePxAtFit, tolPxFit: x.tolPxMin, tolPxMax: x.tolPxMax, ok: x.ok })));
console.log(`音声: 一覧 ${expected.length} 本（hold ${voiceList ? Object.keys(voiceList.hold).length : 0}・placed ${voiceList ? Object.keys(voiceList.placed).length : 0}・励まし ${voiceList ? voiceList.enc.length : 0}・完成 ${voiceList ? voiceList.complete.length : 0}）、` +
  `audio/ にあるもの ${presentAudio.length} 本、まだ無いもの ${missingAudio.length} 本` + (missingAudio.length ? (strictAudio ? '' : '（後日追加。無い間はその場面だけ無音で続行）') : ''));
console.log(`音フック（BRIEF4）: hooks/ ${hookInfo.files} 本（${(hookInfo.bytes / 1024 / 1024).toFixed(2)}MB、長さ約 ` +
  (hookInfo.secs.length ? `${Math.min(...hookInfo.secs).toFixed(2)}〜${Math.max(...hookInfo.secs).toFixed(2)} 秒` : '-') +
  `）・台帳 ${hookRows.length} 行（CC0 ${hookInfo.cc0} / CC-BY ${hookInfo.ccby}）・アプリ内のクレジット ${hookInfo.credits} 件`);
console.log('\n難易度（BRIEF3）');
console.log('西半球の国: ' + hemiRows.filter((h) => h.hemi === 'west').map((h) => h.name).join('、'));
console.log('自動ズームの倍率（全体表示に対する倍率。L1 地域 → L7 → L13 → L19 半球 → L25 ほぼ全世界）:');
console.table(zoomRows);
console.log('易化の強さ（強いほど大きい）: ' + [1, 12, 25, 26, 40, 41, 50, 51, 62, 63, 75, 76, 87, 88, 95, 96, 99].map((n) => {
  const a = assists[n - 1];
  return `L${n} 場所${a.place.toFixed(2)}/固定${a.fixed}/数${a.batch}/顔${a.bias.toFixed(2)}/線${a.border.toFixed(2)}`;
}).join('  '));
console.log('境界線の周辺（陸の隣国は近い順）:');
console.table(nearRows);
if (split) console.log(`海岸線と国境の切り分け: 海岸線の辺 ${split.coastEdges}・国境の辺 ${split.innerEdges}（距離 ${split.eps} 度以内を国境）`);
if (errors.length) {
  console.log('NG');
  errors.forEach((e) => console.log('  - ' + e));
  process.exit(1);
}
console.log(`OK: 全${r.count}か国、判定 ${r.rows.reduce((s, x) => s + x.checks, 0)} 件`);
