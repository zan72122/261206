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
//     読み込み順が data → voice_files → hook_credits → geo → difficulty → hints → kana → voice → game → level。
//     固定UIは音声・「あ」・レベルのボタンの3つだけで（BRIEF3）、重ならない
//   - 難易度（BRIEF3）: js/difficulty.js の地域区分・隣接地域が BRIEF3.md の表と一致し、40か国＋日本を1つずつ含む。
//     半球は面積最大ポリゴンの重心経度で決まる。レベル1〜99 の配分（付録）どおりの値で、どの軸もレベルが上がって易しくならない
//     （ズームは国ごとに倍率が下がる一方、L25 ≥ L26 の光）。出題順は L1–40 が BRIEF.md の固定順そのもの・どのレベルも1〜40 の並べ替え、
//     顔ぶれの偏り。トレイの分け方（最後のトレイだけ少ない）。陸の隣国の一覧が地図にある国だけを指し、島国は海を挟んだ最寄り1か国。
//     海岸線と国境の切り分け（内陸国に海岸線がほぼ無く、島国に国境が無い）
//   - 音声（BRIEF2）: data/voice_files.js が正本の voice/production_manifest.json から作った一覧と同じ。
//     manifest の40か国の order・ISO・声色が voice/VOICE_ASSIGNMENT.md の表と GeoJSON の order と一致し、
//     ファイル名が {order2桁}_{声色}_{hold|placed}。励まし5本・完成2本の声色も表どおり。合計87本。
//     audio/ にあるファイルはすべて一覧に載っている名前の MP3（BRIEF7 のカチッ snap.mp3 は別枠。下の「はまる感触」）。励まし5本は audio/ にあり、pref-puzzle の MP3 と同一。
//     hold/placed/complete の82本は後日追加なので、無くても NG にしない（--strict-audio を付けると87本すべて必須）
//   - 音フック（BRIEF4）: hooks/ に GeoJSON の order 1〜40・iso_a3 で決まる {order2桁}_{ISO}.mp3 がちょうど40本（不足・余分・命名違いなし）、
//     どれも MP3（MPEG1 Layer III・48kHz・モノラル・64kbps）で中身が互いに違い、長さが台帳とほぼ同じ（±0.15秒）。
//     hooks_manifest.md の表が order 1〜40 を1行ずつ持ち、国名が GeoJSON（ひらがな（表記））と一致、ライセンスは CC0 か CC-BY、
//     元URL は作者本人の Freesound の素材ページで重複なし、クレジット表記は CC-BY なら「作者名 / タイトル / URL」・CC0 なら不要の注記、
//     内訳が台帳の「ライセンス内訳」の行と一致。data/hook_credits.js（アプリ内に出すクレジット）が台帳から作ったものと一致し、
//     CC-BY の全件を載せている。コード: 音フックは voice.js が hooks/ から鳴らし、game.js はタップ（release のタップの経路）でだけ鳴らす
//     （はまったとき finishPlace では鳴らさない、hold はドラッグを始めたとき startDrag）。level.js がクレジットを出す（リンクにしない）
//   - お助けアイコン（BRIEF5 世界版・BRIEF5R）: BRIEF5.md の対応表（40行、なし = パキスタン・ナイジェリア）と js/hints.js の題材が一致。
//     hint_icons/ に icon_{order2桁}.svg がちょうど38本（18・34 はなし。余分・命名違いなし）とコンタクトシート。どの SVG も 64×64 で、
//     外部参照・文字・スクリプトなし、タグと引用符が対応し、共通の輪郭色と白いふちがあり、中身が互いに違う。コンタクトシートは38枚を 48×48px で載せる。
//     提示の設定（params().icons）: 固定ペース 1秒・1.5秒・2秒、各輪2か国まで、囲みまで行くのは L1–33 毎回・L34–66 2巡目から・L67–99 3巡目から（単調）。
//     置き場所（js/hints.js の plan を iPad 横の全体表示で全40か国）: アイコンのある国の上だけ（正解の国・日本・パキスタン・ナイジェリア・対象外には出さない）、
//     同じ国は1回だけ、輪1〜5 の分け方が定義どおり（半球・地域・隣接地域・陸の隣国＋海の向こう）、各輪は近い順の2か国まで、出す順は 輪1→5・同じ輪は遠い国から、
//     4隅は方向が別々で重心の方向が合い（代用を除く）隅から遠すぎない、どのアイコンも正解の国に重ならず（拡大しても）、アイコン同士も大きく重ならず、
//     大きさは 30〜52px。時刻の予定（巡と帯）。コード: game.js が #hint に描き、配ったら左端から、はまったら打ち切り、完成で止める
//   - はまる感触（BRIEF7 世界版）: audio/snap.mp3 があり、MP3（MPEG1 Layer III）の短い音（0.6秒以下）で、pref-puzzle/audio/snap.mp3 と同一（流用）。
//     声の一覧（manifest の87本）とは別のファイルとして audio/ に置いてよい。コード: voice.js がカチッを SNAP_VOLUME（声の 1 より小さい）で鳴らし、
//     音声 OFF の間は鳴らさず、カチッの間に頼まれた音（placed など）は鳴り終わるまで待たせ（上限 0.4〜1秒）、OFF にしたら待っている音もやめる。
//     game.js は はまったとき（finishPlace）の1か所で placed より先にカチッを頼み、戻りの動きと光を始める。光と戻りはピース全体（全ポリゴン pathAll）を
//     拡大後の表示の形（view.s × mag）で #fx に描く。時間（吸い込まれる 0.1〜0.25秒・戻る 0.15〜0.4秒・光 0.4秒以下）と沈む大きさ（0.8〜1 倍）
//   - やさしいモード（BRIEF8 世界版）: difficulty.js の easyParams がレベル1（BRIEF3 の L1 設定）そのまま（自動ズームは地域の範囲・光なし・トレイ8個・
//     固定順・境界線は常時・アイコンは前半帯）に easy と吸着の倍率（2.5〜3倍）を足したもので、通常のレベルの値には混ざらない。
//     geo.js の吸着の倍率: 省略時は今までと同じ範囲、倍率つきでちょうどその倍（拡大した国も拡大後の大きさが基準）。全40か国・各倍率・8方向で、
//     通常の範囲の 2.5 倍ずれてもはまり、やさしいモードの範囲の外ではまらない（通常は 2.5 倍ずれるとはまらない）。
//     game.js: ON/OFF の保存先がレベルと別・やさしいモードの回は完成してもレベルを上げない・回の始めの介助と出題順・離したときの判定と
//     正解の光の距離が同じ snapTolerance・光は全ポリゴンを拡大後の形で、ドラッグ中だけ持っているピースより下に。level.js の長押しと「やさしい」・桃色
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { buildVoiceList } from './build-voice-list.mjs';
import { parseManifest as parseHookManifest, creditsFrom as hookCreditsFrom, CC0_NOTE, MANIFEST as HOOK_MANIFEST } from './build-hook-credits.mjs';

const require = createRequire(import.meta.url);
const Geo = require('../js/geo.js');
const Lv = require('../js/difficulty.js');
const Hints = require('../js/hints.js');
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
ok(JSON.stringify(scripts) === JSON.stringify(['data/world_countries_simplified.js', 'data/voice_files.js', 'data/hook_credits.js', 'js/geo.js', 'js/difficulty.js', 'js/hints.js', 'js/kana.js', 'js/voice.js', 'js/game.js', 'js/level.js']), '読み込み順が想定外: ' + scripts.join(', '));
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
// はまったときのカチッ（BRIEF7）は声の一覧の外の素材。voice.js が名前を固定して鳴らす（確かめるのは「12. はまる感触」）
const SNAP_FILE = 'snap.mp3';
const unknownAudio = audioNames.filter((f) => !expectedSet.has(f) && f !== SNAP_FILE);
ok(unknownAudio.length === 0, `audio/ に一覧（manifest）に無いファイルがある（名前の間違い？ WAV は入れない。カチッ ${SNAP_FILE} は除く）: ${unknownAudio.join(', ')}`);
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

// 11. お助けアイコン（BRIEF5 世界版・BRIEF5R）
const iconRows = [];
const iconInfo = { files: 0, bytes: 0, plans: 0, icons: 0, corners: [], subs: 0, sizes: [], prepMs: 0, planMs: 0 };
{
  const fnBody11 = (text, name) => { const i = text.indexOf('function ' + name + '('); if (i < 0) return ''; const j = text.indexOf('\n  function ', i + 1); return text.slice(i, j < 0 ? undefined : j); };
  const pad2 = (o) => String(o).padStart(2, '0');
  const ORDERS = Hints.iconOrders();
  const hostSet = new Set(ORDERS);

  // 11-1. BRIEF5.md の対応表（order 1〜40。なし = 18 パキスタン・34 ナイジェリア）と js/hints.js の題材
  const brief5 = existsSync(here('BRIEF5.md')) ? readFileSync(here('BRIEF5.md'), 'utf8') : '';
  const table5 = (brief5.split('## アイコン対応表')[1] || '').split('\n## ')[0];
  const rows5 = [];
  for (const line of table5.split('\n')) {
    const r = line.match(/^\|\s*(\d+)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|/);
    if (r) rows5.push({ order: Number(r[1]), name: r[2], subject: r[3] });
  }
  ok(rows5.length === 40 && rows5.every((r, i) => r.order === i + 1), `お助けアイコン: BRIEF5.md の対応表を order 1〜40 の40行で読めない（${rows5.length} 行）`);
  const none5 = rows5.filter((r) => /なし/.test(r.subject)).map((r) => r.order);
  ok(JSON.stringify(none5) === '[18,34]', `お助けアイコン: BRIEF5.md の「なし」が パキスタン(18)・ナイジェリア(34) でない: ${none5.join(',')}`);
  for (const r of rows5) {
    const g = byOrder.get(r.order), mine = Hints.SUBJECTS[r.order];
    ok(g && g.name_ja === r.name, `お助けアイコン order ${r.order}: BRIEF5 の国名 ${r.name} が GeoJSON（${g && g.name_ja}）と一致しない`);
    if (none5.includes(r.order)) ok(mine === null && !Hints.hasIcon(r.order), `お助けアイコン order ${r.order}（${r.name}）: アイコンなしのはずが hints.js に題材がある`);
    else ok(mine === r.subject || (mine && Hints.CHANGED[r.order] === r.subject), `お助けアイコン order ${r.order}（${r.name}）: hints.js の題材「${mine}」が対応表の「${r.subject}」と違う（変えたときは CHANGED に記録）`);
  }
  ok(ORDERS.length === 38 && !hostSet.has(18) && !hostSet.has(34), `お助けアイコン: アイコンのある国が38か国（18・34 を除く）でない（${ORDERS.length}）`);

  // 11-2. hint_icons/ のファイル: icon_{order2桁}.svg がちょうど38本（18・34 はなし）＋コンタクトシート
  const dirNames = existsSync(here('hint_icons')) ? readdirSync(here('hint_icons')).filter((f) => !f.startsWith('.')).sort() : [];
  const wantIcons = ORDERS.map((o) => `icon_${pad2(o)}.svg`);
  const missingIcons = wantIcons.filter((f) => !dirNames.includes(f));
  const extraIcons = dirNames.filter((f) => !wantIcons.includes(f) && !/^contact_sheet(@2x)?\.(html|png)$/.test(f));
  ok(missingIcons.length === 0, `お助けアイコン: hint_icons/ に無いアイコン（命名は icon_{order2桁}.svg）: ${missingIcons.join(', ')}`);
  ok(extraIcons.length === 0, `お助けアイコン: hint_icons/ に余分・命名違いのファイルがある（18・34 はアイコンなし）: ${extraIcons.join(', ')}`);
  ok(ORDERS.every((o) => Hints.fileOf(o) === `hint_icons/icon_${pad2(o)}.svg`), 'お助けアイコン: hints.js の fileOf が hint_icons/icon_{order2桁}.svg でない');

  // 11-3. 各 SVG: 64×64、外部参照・文字・スクリプトなし、タグ・引用符の対応、共通の輪郭色と白いふち、中身が互いに違う
  const HEAD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">';
  const shaOf = new Map();
  for (const f of wantIcons) {
    if (!dirNames.includes(f)) continue;
    const t = readFileSync(here('hint_icons/' + f), 'utf8');
    iconInfo.files++;
    iconInfo.bytes += Buffer.byteLength(t);
    const shapes = (t.match(/<(path|circle|ellipse|rect|polygon|polyline|line)\b/g) || []).length;
    const closed = (t.match(/<(path|circle|ellipse|rect|polygon|polyline|line)\b[^>]*\/>/g) || []).length;
    ok(t.startsWith(HEAD) && t.trim().endsWith('</svg>') && (t.match(/<svg\b/g) || []).length === 1, `お助けアイコン: hint_icons/${f} が 64×64 の SVG 1つの形でない`);
    ok(!/<(image|script|text|foreignObject|style|use|a)\b|href|url\(|@import|https?:\/\/(?!www\.w3\.org\/2000\/svg")/i.test(t), `お助けアイコン: hint_icons/${f} に外部参照・文字・スクリプトがある`);
    ok((t.match(/<g\b/g) || []).length === (t.match(/<\/g>/g) || []).length && shapes > 0 && shapes === closed && (t.match(/"/g) || []).length % 2 === 0,
      `お助けアイコン: hint_icons/${f} のタグか引用符の対応が崩れている（図形 ${shapes}・閉じた図形 ${closed}）`);
    ok(/stroke="#2b2320"/.test(t) && /stroke="#ffffff"/.test(t), `お助けアイコン: hint_icons/${f} に共通の輪郭色（#2b2320）か白いふちがない（絵のタッチの統一）`);
    ok(Buffer.byteLength(t) <= 6000, `お助けアイコン: hint_icons/${f} が大きすぎる（${Buffer.byteLength(t)} バイト。細かい描き込みは禁止）`);
    const h = createHash('sha1').update(t).digest('hex');
    if (shaOf.has(h)) errors.push(`お助けアイコン: hint_icons/${f} が ${shaOf.get(h)} と同じ中身`);
    shaOf.set(h, f);
  }

  // 11-4. コンタクトシート（48×48px で38枚。18・34 は載せない。外部 URL なし）
  const sheetPath = here('hint_icons/contact_sheet.html');
  const sheet = existsSync(sheetPath) ? readFileSync(sheetPath, 'utf8') : '';
  ok(sheet !== '', 'お助けアイコン: hint_icons/contact_sheet.html がない');
  const imgs = [...sheet.matchAll(/<img src="([^"]+)" width="(\d+)" height="(\d+)"/g)];
  const at48 = new Set(imgs.filter((m) => m[2] === '48' && m[3] === '48').map((m) => m[1]));
  ok(wantIcons.every((f) => at48.has(f)) && [...at48].every((f) => wantIcons.includes(f)), `お助けアイコン: コンタクトシートが38枚すべてを 48×48px で載せていない（${at48.size} 枚）`);
  ok(!/icon_(18|34)\.svg/.test(sheet) && !/(src|href)\s*=\s*["']?(https?:)?\/\//i.test(sheet), 'お助けアイコン: コンタクトシートにアイコンなしの国の画像か外部 URL がある');

  // 11-5. 提示の設定（difficulty.js の params().icons）: 固定ペース、各輪2か国まで、囲みまで行く巡はレベル帯で決まり、レベルが上がって易しくならない
  ok(LVS.every((n) => { const c = P(n).icons; return c && c.start === 1000 && c.step === 1500 && c.hold === 2000 && c.perRing === 2; }) && Hints.PER_RING === 2,
    'お助けアイコン: ペースが全レベル同じ固定（1秒で1つ目・1.5秒ごと・最後から2秒）・各輪2か国まで、になっていない');
  const sfWant = (n) => (n <= 33 ? 1 : n <= 66 ? 2 : 3), bandWant = (n) => (n <= 33 ? 'early' : n <= 66 ? 'mid' : 'late');
  ok(LVS.every((n) => P(n).icons.surroundFrom === sfWant(n) && P(n).icons.band === bandWant(n)), 'お助けアイコン: 囲みまで行く巡が L1–33 毎回・L34–66 2巡目から・L67–99 3巡目から、になっていない');
  const badIc = LVS.filter((n, i) => i > 0 && assists[i].icons > assists[i - 1].icons + 1e-9);
  ok(badIc.length === 0, `お助けアイコン: レベルが上がって囲みが早くなる所がある: L${badIc.join(', L')}`);

  // 11-6. 置き場所と順番（iPad 横 1366×1024 の全体表示。全40か国をそれぞれ正解として）
  let t0 = Date.now();
  const hdata = Hints.prepare(world);
  iconInfo.prepMs = Date.now() - t0;
  const margin = Hints.MARGIN_PX / fit.s, quadName = ['nw', 'ne', 'se', 'sw'];
  const mainOf = (c) => c.parts.reduce((m, p) => (!m || p.area > m.area ? p : m), null);
  const nameOfIso = (iso) => (world.byIso[iso] ? world.byIso[iso].nameJa || iso : iso);
  for (const T of world.targets) {
    t0 = Date.now();
    let pl = null;
    try { pl = Hints.plan(world, T.order, { s: fit.s }); } catch (e) { errors.push(`お助けアイコン ${T.order} ${T.nameJa}: plan が例外 ${e.message}`); continue; }
    iconInfo.planMs = Math.max(iconInfo.planMs, Date.now() - t0);
    const label = `お助けアイコン ${T.order} ${T.nameJa}`;
    const TD = hdata.byOrder[T.order], all = pl.approach.concat(pl.corners);
    // 誰の上に出すか: アイコンのある国だけ。正解の国・日本・パキスタン・ナイジェリア・対象外の国には出さない。同じ国は1回だけ
    ok(all.every((ic) => hostSet.has(ic.order) && ic.order !== T.order && world.byIso[ic.iso] && world.byIso[ic.iso].isTarget), `${label}: 正解の国・アイコンのない国・対象外の国に出している`);
    ok(new Set(all.map((ic) => ic.iso)).size === all.length, `${label}: 同じ国のアイコンを2回出している`);
    // 輪の作り方: T 以外のアイコンのある国が、輪1〜5 のどれか1つにちょうど1回ずつ。定義どおり
    const members = pl.members.flat();
    ok(members.length === ORDERS.length - (hostSet.has(T.order) ? 1 : 0) && new Set(members).size === members.length && !members.includes(T.iso),
      `${label}: 輪1〜5 の候補が「T 以外のアイコンのある国」ちょうどでない（${members.length}）`);
    const rT = Lv.regionOf(T), nextT = Lv.REGIONS[rT].next, hT = Lv.hemiOf(T);
    const landIcons = (Lv.LAND[T.iso] || []).filter((iso) => world.byIso[iso] && world.byIso[iso].isTarget && hostSet.has(world.byIso[iso].order));
    ok(JSON.stringify(pl.adjacent.land.slice().sort()) === JSON.stringify(landIcons.slice().sort()), `${label}: 輪5 の陸の隣国が difficulty.js の LAND（アイコンのある国）と合わない`);
    ok(landIcons.length >= 2 ? !pl.adjacent.sea : true, `${label}: 陸の隣国が2つ以上あるのに海の向こうの国を足している`);
    if (pl.adjacent.sea) ok(pl.adjacent.sea.gap <= Hints.SEA_MAX + 1e-9 && !landIcons.includes(pl.adjacent.sea.iso) && pl.adjacent.sea.iso !== T.iso, `${label}: 海を挟んで最も近い国（${pl.adjacent.sea.iso}）の選び方が想定外`);
    pl.members.forEach((list, k) => list.forEach((iso) => {
      const q = world.byIso[iso], rq = Lv.regionOf(q);
      const adj = landIcons.includes(iso) || (pl.adjacent.sea && pl.adjacent.sea.iso === iso);
      const want = adj ? 5 : rq === rT ? 4 : nextT.includes(rq) ? 3 : Lv.hemiOf(q) === hT ? 2 : 1;
      ok(k + 1 === want, `${label}: ${q.nameJa} が輪${k + 1}（定義では輪${want}）`);
    }));
    pl.members.forEach((list) => {
      const d = list.map((iso) => Math.hypot(world.byIso[iso].center[0] - T.center[0], world.byIso[iso].center[1] - T.center[1]));
      ok(d.every((x, i) => i === 0 || x >= d[i - 1] - 1e-9), `${label}: 輪の候補が重心距離の近い順に並んでいない`);
    });
    // 各輪: 近い順に2か国まで（囲みに使った国・置けずにとばした国を除く）。出す順は 輪1 → 輪5、同じ輪では遠い国から
    const cornerIsos = new Set(pl.corners.map((c) => c.iso)), skippedIsos = new Set(pl.skipped.map((s) => s.iso));
    pl.rings.forEach((list, k) => {
      const want = pl.members[k].filter((iso) => !cornerIsos.has(iso) && !skippedIsos.has(iso)).slice(0, 2);
      ok(list.length <= 2 && JSON.stringify(list.map((i) => i.iso).sort()) === JSON.stringify(want.slice().sort()),
        `${label}: 輪${k + 1} に出す国が近い順の2か国（${want.join(',')}）でない（${list.map((i) => i.iso).join(',')}）`);
      ok(list.every((i) => i.ring === k + 1 && i.kind === 'ring'), `${label}: 輪${k + 1} のアイコンの印が想定外`);
    });
    ok(pl.approach.every((ic, i) => i === 0 || ic.ring > pl.approach[i - 1].ring || (ic.ring === pl.approach[i - 1].ring && ic.d <= pl.approach[i - 1].d + 1e-9)),
      `${label}: 出す順が 輪1 → 輪5（同じ輪では遠い国から）になっていない: ${pl.approach.map((i) => i.ring + i.iso).join(' ')}`);
    // 4隅: 4つまで、方向は別々で 北西・北東・南東・南西 の順。代用でないものは重心で見てその方向にある。隅から遠すぎない
    ok(pl.corners.length <= 4 && new Set(pl.corners.map((c) => c.dir)).size === pl.corners.length &&
      pl.corners.every((c, i) => i === 0 || quadName.indexOf(c.dir) > quadName.indexOf(pl.corners[i - 1].dir)) && pl.corners.every((c) => c.kind === 'corner' && c.ring === 6),
      `${label}: 4隅の方向が重なるか、順が 北西・北東・南東・南西 でない: ${pl.corners.map((c) => c.dir).join(',')}`);
    pl.corners.forEach((c) => {
      if (!c.sub) ok(quadName[Hints.quadrant(T, world.byIso[c.iso])] === c.dir, `${label}: 4隅 ${c.dir} の ${nameOfIso(c.iso)} が、重心で見てその方向にない`);
      ok(c.cost <= pl.reach + 1e-9, `${label}: 4隅 ${c.dir} の ${nameOfIso(c.iso)} が隅から遠すぎる（${c.cost.toFixed(1)} > ${pl.reach.toFixed(1)}）`);
    });
    // 置き場所: 置く国の表示上の形の内側（±180度の国は面積最大ポリゴン、拡大した国ではほかの対象国・日本の上でない）。日本の上でない。
    // 正解の国に重ならない（hints.js の判定と、別の素朴な確かめの両方）。大きさは 30〜52px。拡大して見ても地図の上で大きくならない
    for (const ic of all) {
      const q = world.byIso[ic.iso], QD = hdata.byOrder[ic.order];
      ok(Hints.inParts(QD.disp, ic.x, ic.y), `${label}: ${q.nameJa} のアイコンの中心がその国の上にない`);
      if (q.wrapped > 0) ok(Hints.inParts(Hints.dispParts(q, [mainOf(q)]), ic.x, ic.y), `${label}: ±180度をまたぐ ${q.nameJa} のアイコンが面積最大ポリゴンの上にない`);
      if (q.mag > 1) ok(!world.targets.some((o) => o !== q && Hints.inParts(o.parts, ic.x, ic.y)), `${label}: 最低サイズ化した ${q.nameJa} のアイコンがほかの対象国の上にある`);
      ok(!world.japan || !Hints.inParts(world.japan.parts, ic.x, ic.y), `${label}: ${q.nameJa} のアイコンが日本（土台）の上にある`);
      ok(Hints.squareClear(TD.disp, ic.x, ic.y, ic.r, margin), `${label}: ${q.nameJa} のアイコンが正解の国に重なる（hints.js の判定）`);
      let vin = 0;
      TD.disp.forEach((p) => p.rings.forEach((r) => { for (let i = 0; i < r.length; i += 2) if (Math.max(Math.abs(r[i] - ic.x), Math.abs(r[i + 1] - ic.y)) < ic.r) vin++; }));
      const probes = [-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => [ic.x + a * ic.r, ic.y + b * ic.r]));
      ok(vin === 0 && !probes.some(([x, y]) => Hints.inParts(TD.disp, x, y)), `${label}: ${q.nameJa} のアイコンの正方形に正解の国の形が入る（素朴な確かめ: 頂点 ${vin}）`);
      ok(ic.px >= Hints.ICON.minPx - 1e-9 && ic.px <= Hints.ICON.maxPx + 1e-9 && Math.abs(ic.r * 2 * fit.s - ic.px) < 1e-6, `${label}: ${q.nameJa} のアイコンの大きさ ${ic.px.toFixed(1)}px が 30〜52px でない`);
      for (const k of [1.5, 2, 4, 10]) {
        const s = fit.s * k, r = Hints.iconPx(ic.c, s) / 2 / s;
        if (r > ic.r + 1e-9) { errors.push(`${label}: ${q.nameJa} のアイコンが ${k} 倍に拡大したとき地図の上で全体表示より大きくなる（正解の国に重なりうる）`); break; }
      }
      iconInfo.sizes.push(ic.px);
    }
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        ok(Math.hypot(all[i].x - all[j].x, all[i].y - all[j].y) >= Hints.OVERLAP * (all[i].r + all[j].r) - 1e-9, `${label}: ${nameOfIso(all[i].iso)} と ${nameOfIso(all[j].iso)} のアイコンが大きく重なる`);
      }
    }
    // 時刻の予定: 1秒で1つ目・1.5秒ごと・最後から2秒。囲みまで行くかはレベル帯と巡で決まり、行かない巡は輪5まで（囲みの一歩手前）
    for (const [lvN, pass, sur] of [[1, 1, true], [33, 1, true], [34, 1, false], [34, 2, true], [66, 3, true], [67, 1, false], [67, 2, false], [67, 3, true], [99, 4, true]]) {
      const tl = Hints.timeline(P(lvN).icons, pl, pass);
      const n = pl.approach.length + (sur ? pl.corners.length : 0);
      ok(tl.surround === sur && tl.icons.length === n && tl.icons.every((ic, i) => ic.at === 1000 + 1500 * i) && tl.until === (n ? 1000 + 1500 * (n - 1) + 2000 : 1000) &&
        (sur || tl.icons.every((ic) => ic.kind === 'ring')) && (!sur || tl.icons.slice(pl.approach.length).every((ic) => ic.kind === 'corner')),
        `${label}: L${lvN} の ${pass} 巡目の予定が想定外（囲み ${tl.surround}、${tl.icons.length} 個、${tl.until}ms）`);
    }
    ok(pl.corners.length >= 1, `${label}: 4隅（囲み）のアイコンが1つも置けない`);
    iconInfo.plans++;
    iconInfo.icons += all.length;
    iconInfo.corners.push(pl.corners.length);
    iconInfo.subs += pl.corners.filter((c) => c.sub).length;
    const nm = (ic) => nameOfIso(ic.iso);
    const row = { order: T.order, name: T.nameJa };
    pl.rings.forEach((list, k) => { row['輪' + (k + 1)] = list.slice().sort((a, b) => b.d - a.d).map(nm).join('・'); });
    row['囲み'] = pl.corners.map((c) => c.dir + ':' + nm(c) + (c.sub ? '(代)' : '')).join(' ');
    row['秒'] = ((1000 + 1500 * (all.length - 1) + 2000) / 1000).toFixed(1);
    iconRows.push(row);
  }
  ok(iconInfo.plans === 40, `お助けアイコン: 40か国の置き場所を計算できていない（${iconInfo.plans}）`);

  // 11-7. コード: hints.js は計算だけ（DOM なし）。game.js は #hint に描き、配ったら左端から、はまったら打ち切り、完成で止める。index.html の層と読み込み
  const hintsJs = existsSync(here('js/hints.js')) ? readFileSync(here('js/hints.js'), 'utf8') : '';
  const gameJs11 = readFileSync(here('js/game.js'), 'utf8');
  ok(!/\bdocument\b|getElementById|\bnew Image\b/.test(hintsJs), 'お助けアイコン: js/hints.js が DOM に触れている（計算だけのはず）');
  ok(/<canvas id="map"><\/canvas>\s*<canvas id="hint"><\/canvas>\s*<canvas id="tray"><\/canvas>/.test(html) && /#hint\s*\{[^}]*pointer-events:\s*none/.test(html),
    'お助けアイコン: index.html の #hint の層が 地図の上・トレイの下 にない、または触れる');
  ok(/hintPlaced\(/.test(fnBody11(gameJs11, 'finishPlace')) && /restartHints\(/.test(fnBody11(gameJs11, 'deal')) && /stopHints\(/.test(fnBody11(gameJs11, 'complete')),
    'お助けアイコン: game.js で はまったら打ち切り（finishPlace）・配ったら左端から（deal）・完成で止める（complete）になっていない');
  ok(/drawImage\(hintBitmap/.test(fnBody11(gameJs11, 'drawHintSet')) && !/hint/i.test(fnBody11(gameJs11, 'drawFx')) && /hctx/.test(fnBody11(gameJs11, 'drawHintLayer')),
    'お助けアイコン: game.js がアイコンを #hint 以外（#fx など）に描いている');
  ok(!/voice\(|kana\(/.test(fnBody11(gameJs11, 'stepHints') + fnBody11(gameJs11, 'beginHints')) && !/grab|startDrag|active\.dragging/.test(fnBody11(gameJs11, 'beginHints')),
    'お助けアイコン: 自動提示が音声・ひらがな・持つ操作に連動している（音声 ON/OFF・持つ操作で止まったり切り替わったりしないはず）');
  ok(/Hints\.fileOf\(/.test(fnBody11(gameJs11, 'hintIcon')), 'お助けアイコン: game.js が hint_icons/ の SVG を読み込んでいない');
}

// 12. はまる感触（BRIEF7 世界版）
const snapInfo = { bytes: 0, sec: NaN, volume: NaN, timing: '' };
{
  const fnBody12 = (text, name) => { const i = text.indexOf('function ' + name + '('); if (i < 0) return ''; const j = text.indexOf('\n  function ', i + 1); return text.slice(i, j < 0 ? undefined : j); };
  // 12-1. 素材: audio/snap.mp3 が MP3 の短い音で、都道府県版と同一（BRIEF7「pref-puzzle/audio/snap.mp3 をコピー」）
  const snapPath = here('audio/' + SNAP_FILE);
  ok(existsSync(snapPath), `はまる感触: audio/${SNAP_FILE} がない`);
  if (existsSync(snapPath)) {
    const b = readFileSync(snapPath);
    const info = b.length > 1000 ? mp3Info(b) : null;
    snapInfo.bytes = b.length;
    snapInfo.sec = info ? info.sec : NaN;
    ok(info && info.mpeg1 && info.layer3, `はまる感触: audio/${SNAP_FILE} が MP3（MPEG1 Layer III）でない`);
    ok(info && info.sec > 0.05 && info.sec <= 0.6, `はまる感触: audio/${SNAP_FILE} の長さ（約 ${info ? info.sec.toFixed(2) : '?'} 秒）が短いカチッ（0.6秒以下）でない`);
    const prefSnap = new URL('../../pref-puzzle/audio/' + SNAP_FILE, import.meta.url);
    if (existsSync(prefSnap)) ok(readFileSync(prefSnap).equals(b), `はまる感触: audio/${SNAP_FILE} が pref-puzzle/audio/${SNAP_FILE} と同一でない（BRIEF7 は流用）`);
  }
  // 12-2. voice.js: カチッの名前・音量（声より小さい）・待たせる上限。OFF の間は鳴らさない。カチッの間に頼まれた音は待たせる。OFF で待っている音もやめる
  const vol = /var SNAP_VOLUME = ([\d.]+);/.exec(voiceJs), maxMs = /var SNAP_MAX_MS = (\d+);/.exec(voiceJs);
  snapInfo.volume = vol ? Number(vol[1]) : NaN;
  ok(new RegExp(`var SNAP_FILE = '${SNAP_FILE.replace('.', '\\.')}';`).test(voiceJs), `はまる感触: voice.js がカチッ（${SNAP_FILE}）を鳴らすようになっていない`);
  ok(vol && Number(vol[1]) > 0 && Number(vol[1]) < 1, `はまる感触: カチッの音量 SNAP_VOLUME が声（1）より小さくない（${vol ? vol[1] : 'なし'}）`);
  ok(maxMs && Number(maxMs[1]) >= 400 && Number(maxMs[1]) <= 1000, `はまる感触: カチッの後に待たせる上限 SNAP_MAX_MS が 0.4〜1秒でない（${maxMs ? maxMs[1] : 'なし'}）`);
  const vSnap = fnBody12(voiceJs, 'snap'), vPlay = fnBody12(voiceJs, 'play'), vStart = fnBody12(voiceJs, 'start'), vEnabled = fnBody12(voiceJs, 'setEnabled');
  ok(/if \(!enabled\) \{ record\(\{ kind: 'snap'[^}]*muted: true/.test(vSnap), 'はまる感触: 音声 OFF の間もカチッを鳴らしている（OFF では muted で記録するだけのはず）');
  ok(/if \(snapping\) \{/.test(vPlay) && /queued = \{/.test(vPlay), 'はまる感触: カチッが鳴っている間に頼まれた音（placed など）を待たせていない（カチッを途中で切ってしまう）');
  ok(/a\.volume = kind === 'snap' \? SNAP_VOLUME : 1/.test(vStart), 'はまる感触: カチッだけ小さく・ほかの音は元の大きさ、になっていない');
  ok(/halt\(\)/.test(vEnabled) && /\bsnap: snap\b/.test(voiceJs) && /\bstop: halt\b/.test(voiceJs), 'はまる感触: WorldVoice.snap がない、または OFF・停止でカチッの後に待たせている音をやめていない');
  // 12-3. game.js: はまったとき（finishPlace）の1か所で placed より先にカチッ、戻りと光を同じ瞬間に始める
  const gameJs12 = readFileSync(here('js/game.js'), 'utf8');
  const fp = fnBody12(gameJs12, 'finishPlace');
  const iSnap = fp.indexOf("voice('snap')"), iPlaced = fp.indexOf("voice('placed'");
  ok((gameJs12.match(/voice\('snap'\)/g) || []).length === 1 && iSnap >= 0 && iPlaced > iSnap,
    'はまる感触: カチッを頼むのが、はまったとき（finishPlace）の1か所・placed より先、になっていない');
  ok(/settles\.push\(/.test(fp) && /flashes\.push\(/.test(fp), 'はまる感触: はまったとき（finishPlace）に戻りの動きと光を始めていない');
  // 光と戻り: ピース全体（全ポリゴン pathAll）を、最低サイズ化した国は拡大後の表示の形（view.s * p.mag）で、#fx（drawFx）に描く
  const gFlash = fnBody12(gameJs12, 'drawFlash'), gSettle = fnBody12(gameJs12, 'drawSettle'), gShape = fnBody12(gameJs12, 'setShapeTransform'), gFx = fnBody12(gameJs12, 'drawFx');
  ok(/view\.s \* p\.mag/.test(gShape) && /setShapeTransform\(c, p\)/.test(gFlash) && /\.fill\(p\.pathAll, 'evenodd'\)/.test(gFlash) && /\.stroke\(p\.pathAll\)/.test(gFlash),
    'はまる感触: 光がピース全体（全ポリゴン）を拡大後の表示の形で光らせていない');
  ok(/setShapeTransform\(c, p\)/.test(gSettle) && /\.fill\(p\.pathAll, 'evenodd'\)/.test(gSettle) && /drawPiece\(c, p, sc\[0\], sc\[1\], view\.s \* p\.mag, 0, 0, 1, /.test(gSettle),
    'はまる感触: 戻りの動きがピース全体（全ポリゴン・拡大後の大きさ）になっていない');
  ok(/drawSettle\(c, /.test(gFx) && /drawFlash\(c, /.test(gFx), 'はまる感触: #fx（drawFx）に戻りと光を描いていない');
  // 時間と沈む大きさ
  const num = (name) => { const m = new RegExp('\\b' + name + ' = ([\\d.]+)').exec(gameJs12); return m ? Number(m[1]) : NaN; };
  const T = { snap: num('SNAP_MS'), settle: num('SETTLE_MS'), flash: num('FLASH_MS'), sink: num('SINK'), sinkPx: num('SINK_PX') };
  snapInfo.timing = `吸い込まれる ${T.snap}ms・戻る ${T.settle}ms・光 ${T.flash}ms・沈む ${T.sink} 倍まで（輪郭は ${T.sinkPx}px まで）`;
  ok(T.snap >= 100 && T.snap <= 250, `はまる感触: 吸い込まれる時間 SNAP_MS ${T.snap}ms が 100〜250ms でない`);
  ok(T.settle >= 150 && T.settle <= 400, `はまる感触: 戻る時間 SETTLE_MS ${T.settle}ms が 150〜400ms でない`);
  ok(T.flash > 0 && T.flash <= 400, `はまる感触: 光の時間 FLASH_MS ${T.flash}ms が「一瞬」（400ms 以下）でない`);
  ok(T.sink >= 0.8 && T.sink < 1 && T.sinkPx > 0, `はまる感触: 沈む大きさ SINK ${T.sink}（0.8〜1 未満）・SINK_PX ${T.sinkPx}（> 0）が想定外`);
}

// 13. やさしいモード（BRIEF8 世界版）
const easyInfo = { snap: NaN, longMs: NaN };
{
  const fnBody13 = (text, name) => { const i = text.indexOf('function ' + name + '('); if (i < 0) return ''; const j = text.indexOf('\n  function ', i + 1); return text.slice(i, j < 0 ? undefined : j); };
  // 13-1. difficulty.js: easyParams はレベル1（BRIEF3 の L1 設定そのまま）に easy・snap を足しただけ。出題順も固定順。通常のレベルの値には混ざらない
  const E = typeof Lv.easyParams === 'function' ? Lv.easyParams() : null, P1 = Lv.params(1);
  ok(E && Lv.EASY && Lv.EASY.base === 1, 'やさしいモード: difficulty.js に easyParams / EASY（base = レベル1）がない');
  if (E) {
    easyInfo.snap = E.snap;
    ok(E.easy === true && E.snap >= 2.5 && E.snap <= 3, `やさしいモード: 吸着の倍率 snap が通常の 2.5〜3倍でない（${E.snap}）`);
    ok(['level', 'zoom', 'glow', 'fixed', 'batch', 'bias', 'border', 'phase', 'icons'].every((k) => JSON.stringify(E[k]) === JSON.stringify(P1[k])),
      'やさしいモード: 介助がレベル1（BRIEF3 の L1 設定）と違う');
    ok(E.zoom === 0 && E.glow === null && E.batch === 8 && E.fixed === 40 && E.bias === 1 && E.border.mode === 'always' && E.icons.band === 'early' && E.icons.surroundFrom === 1,
      'やさしいモード: 自動ズーム（地域の範囲）・ヒントの光なし・トレイ8個・固定順・境界線は常時・お助けアイコンは前半帯（毎回囲み）になっていない');
    ok(JSON.stringify(Lv.makeOrder(Lv.EASY.base)) === JSON.stringify(Array.from({ length: 40 }, (_, i) => i + 1)), 'やさしいモード: 出題順が BRIEF.md の固定順（order 1〜40）でない');
    ok(LVS.every((n) => !Lv.params(n).easy && Lv.params(n).snap === undefined), 'やさしいモード: 通常のレベル（1〜99）の値に easy / snap が混ざっている（レベルとは別のモードのはず）');
  }
  // 13-2. geo.js: 吸着の倍率 factor。省略時は今までと同じ範囲、factor 倍でちょうど factor 倍（最低サイズ化した国も拡大後の大きさ dispSize が基準のまま）。
  //       iPad 横の全体表示〜最大拡大の各倍率・全40か国・8方向で、通常の範囲の 2.5 倍ずれてもはまり、やさしいモードの範囲の 1.05 倍ではまらない。
  //       通常（倍率なし）では 2.5 倍ずれるとはまらない
  if (E) {
    let bad = 0, miss = 0;
    for (const c of world.targets) {
      for (const s of scales) {
        const t1 = Geo.snapTolerance(c, s), tf = Geo.snapTolerance(c, s, E.snap);
        if (Math.abs(tf - t1 * E.snap) > 1e-9 * Math.max(1, tf) || Geo.snapTolerance(c, s, undefined) !== t1) bad++;
        for (let k = 0; k < 8; k++) {
          const a = (2 * Math.PI * k) / 8, ux = Math.cos(a), uy = Math.sin(a), cx = c.center[0], cy = c.center[1];
          if (!Geo.isSnap(c, cx + ux * t1 * 2.5, cy + uy * t1 * 2.5, s, E.snap)) miss++;
          if (Geo.isSnap(c, cx + ux * tf * 1.05, cy + uy * tf * 1.05, s, E.snap)) miss++;
          if (Geo.isSnap(c, cx + ux * t1 * 2.5, cy + uy * t1 * 2.5, s)) miss++;
        }
      }
    }
    ok(bad === 0, `やさしいモード: 吸着の範囲が通常のちょうど ${E.snap} 倍になっていない、または倍率を省いたときの範囲が変わっている（${bad} 件）`);
    ok(miss === 0, `やさしいモード: 通常の範囲の 2.5 倍ずれてはまる／やさしいモードの範囲の外ではまらない／通常は 2.5 倍ずれるとはまらない、のどれかが崩れている（${miss} 件）`);
    ok(world.targets.filter((c) => c.mag > 1).length >= 1 && world.targets.every((c) => Math.abs(c.dispSize - c.size * c.mag) < 1e-9),
      'やさしいモード: 吸着の範囲の基準（dispSize）が最低サイズ化の拡大後の大きさになっていない');
  }
  // 13-3. game.js: 保存先が別・完成でレベルを上げない・介助と出題順・離したときの判定と光の距離が同じ snapTolerance・光は全ポリゴンを拡大後の形で
  const g13 = readFileSync(here('js/game.js'), 'utf8');
  ok(/var EASY_KEY = 'world-puzzle-easy';/.test(g13) && /var LEVEL_KEY = 'world-puzzle-level';/.test(g13), 'やさしいモード: ON/OFF の保存先（world-puzzle-easy）がレベルの保存先と別になっていない');
  const fComplete = fnBody13(g13, 'complete');
  ok(/if \(!game\.easyRound\) \{[\s\S]*saveLevel\(next\)/.test(fComplete) && (fComplete.match(/saveLevel\(/g) || []).length === 1,
    'やさしいモード: やさしいモードの回でも、完成したときにレベルを上げて保存している');
  ok(/function paramsNow\(\) \{ return easy \? Lv\.easyParams\(\) : Lv\.params\(lv\.round\); \}/.test(g13), 'やさしいモード: いまの介助（paramsNow）がやさしいモードのとき easyParams になっていない');
  const fStart = fnBody13(g13, 'startRound');
  ok(/lv\.P = paramsNow\(\)/.test(fStart) && /Lv\.makeOrder\(easy \? Lv\.EASY\.base : lv\.round\)/.test(fStart) && /game\.easyRound = easy/.test(fStart),
    'やさしいモード: 回の始め（startRound）で、介助・出題順をやさしいモードにしていない');
  ok(/Geo\.isSnap\(a\.country, w\[0\], w\[1\], view\.s, lv\.P \? lv\.P\.snap : 1\)/.test(fnBody13(g13, 'release')), 'やさしいモード: 離したときの判定（release）に吸着の倍率を渡していない');
  ok(/Geo\.snapTolerance\(p, view\.s, lv\.P\.snap\)/.test(fnBody13(g13, 'targetGlowState')),
    'やさしいモード: 正解の光の「はまる距離」が、離したときの判定と同じ snapTolerance（拡大後の大きさ・倍率つき）になっていない');
  const fGlow = fnBody13(g13, 'drawTargetGlow'), fFx = fnBody13(g13, 'drawFx');
  ok(/clipMap\(c\)/.test(fGlow) && /setShapeTransform\(c, p\)/.test(fGlow) && /\.fill\(p\.pathAll, 'evenodd'\)/.test(fGlow) && /\.stroke\(p\.pathAll\)/.test(fGlow),
    'やさしいモード: 正解の光が、国の全ポリゴン（pathAll。分かれた部分も）を拡大後の表示の形で光らせていない');
  ok(/active\.dragging && lv\.P && lv\.P\.easy/.test(fFx) && fFx.indexOf('drawTargetGlow(') >= 0 && fFx.indexOf('drawTargetGlow(') < fFx.indexOf('drawPiece('),
    'やさしいモード: ドラッグ中だけ、持っているピースより下に正解の光を描く（drawFx）、になっていない');
  // 13-4. level.js（Lv ボタンの長押し）と index.html（「やさしい」の表示・桃色。固定のボタンは 7. で3個のまま）
  const lv13 = readFileSync(here('js/level.js'), 'utf8');
  const longMs = /var LONG_MS = (\d+);/.exec(lv13);
  easyInfo.longMs = longMs ? Number(longMs[1]) : NaN;
  ok(longMs && Number(longMs[1]) >= 500 && Number(longMs[1]) <= 1500 && /Game\.setEasy\(!Game\.isEasy\(\)\)/.test(lv13) && /'やさしい'/.test(lv13),
    'やさしいモード: Lv ボタンの長押し（0.5〜1.5秒）で切り替え、「やさしい」と出す、になっていない');
  ok(/<button id="level-toggle"[^>]*>[^\n]*<span class="easy-label"><\/span><\/button>/.test(html) && /#level-toggle\.easy\s*\{[^}]*background:\s*#ff7aa2/.test(html),
    'やさしいモード: Lv ボタンに「やさしい」の表示の場所がない、またはモード中のボタンが桃色にならない');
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
console.log(`はまる感触（BRIEF7）: audio/${SNAP_FILE} ${snapInfo.bytes} バイト（約 ${isFinite(snapInfo.sec) ? snapInfo.sec.toFixed(2) : '?'} 秒）、` +
  `カチッの音量 ${snapInfo.volume}（声は 1）、${snapInfo.timing}`);
console.log(`やさしいモード（BRIEF8）: 介助はレベル1と同じ、吸着は通常の ${easyInfo.snap} 倍、Lv ボタンの長押し ${easyInfo.longMs}ms で ON/OFF`);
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
console.log('\nお助けアイコン（BRIEF5・BRIEF5R）');
console.log(`hint_icons/: SVG ${iconInfo.files} 本（${(iconInfo.bytes / 1024).toFixed(1)}KB）。iPad 横の全体表示で全${iconInfo.plans}か国の置き場所: アイコン計 ${iconInfo.icons} 個、` +
  `大きさ ${iconInfo.sizes.length ? Math.min(...iconInfo.sizes).toFixed(0) + '〜' + Math.max(...iconInfo.sizes).toFixed(0) : '-'}px、` +
  `4隅の数 ${[4, 3, 2, 1, 0].map((n) => `${n}個:${iconInfo.corners.filter((x) => x === n).length}か国`).join(' ')}（うち代用 ${iconInfo.subs}）。` +
  `下ごしらえ ${iconInfo.prepMs}ms、1か国の計算 最大 ${iconInfo.planMs}ms`);
console.log('出す順（輪1 遠い → 輪5 隣接 → 囲み。同じ輪は遠い国から。囲みは 前半は毎回・中盤は2巡目から・後半は3巡目から。秒 = 囲みまで行く提示の長さ）:');
console.table(iconRows);
if (errors.length) {
  console.log('NG');
  errors.forEach((e) => console.log('  - ' + e));
  process.exit(1);
}
console.log(`OK: 全${r.count}か国、判定 ${r.rows.reduce((s, x) => s + x.checks, 0)} 件`);
