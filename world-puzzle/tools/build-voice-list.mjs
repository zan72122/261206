// 音声の再生ファイル一覧 data/voice_files.js を、正本の voice/production_manifest.json から作り直す（BRIEF2）。
//
//   node tools/build-voice-list.mjs
//
// ブラウザは audio/ フォルダの中身を一覧できないので、場面ごとのファイル名を <script> で読める形にしておく。
// 一覧は audio/ に今あるファイルではなく manifest から作る（hold/placed/complete の82本は後日 audio/ に置かれる。
// 置かれるまでは読み込みに失敗して無音で続き、置けばコードを変えずに鳴る）。
// manifest のファイル名は 48kHz WAV 原本の名前なので、拡張子を .mp3 に替える（リポジトリに入れるのは MP3 のみ）。
//   hold/placed: {order2桁}_{声色}_{hold|placed}.mp3（order は GeoJSON の order 1〜40）
//   励まし:      enc01〜enc05_{声色}.mp3（pref-puzzle の MP3 を流用）
//   完成:        complete_{声色}.mp3
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const pad2 = (n) => String(n).padStart(2, '0');
const toMp3 = (f) => String(f).replace(/\.wav$/i, '.mp3');

// manifest（JSON）から一覧を作る。規則に合わないところがあれば例外
export function buildVoiceList(manifest) {
  const list = { hold: {}, placed: {}, enc: [], complete: [] };
  const countries = manifest.countries || [];
  if (countries.length !== 40) throw new Error(`manifest の countries が ${countries.length} 件（40 のはず）`);
  for (const c of countries) {
    const o = c.order;
    if (!(Number.isInteger(o) && o >= 1 && o <= 40)) throw new Error(`order が不正: ${o}`);
    for (const kind of ['hold', 'placed']) {
      const file = c[kind + '_file'];
      const want = `${pad2(o)}_${c.voice}_${kind}.wav`;
      if (file !== want) throw new Error(`order ${o} の ${kind}_file が ${file}（${want} のはず）`);
      if (list[kind][o]) throw new Error(`order ${o} の ${kind} が2本ある`);
      list[kind][o] = toMp3(file);
    }
  }
  for (const e of manifest.encouragement || []) {
    if (!/^enc0[1-5]_.+\.wav$/.test(e.file || '')) throw new Error('励ましのファイル名が規則に合わない: ' + e.file);
    list.enc.push(toMp3(e.file));
  }
  for (const e of manifest.completion || []) {
    if (!/^complete_.+\.wav$/.test(e.file || '')) throw new Error('完成のファイル名が規則に合わない: ' + e.file);
    list.complete.push(toMp3(e.file));
  }
  list.enc.sort();
  list.complete.sort();
  return list;
}

export function voiceListText(list) {
  return (
    '/* voice/production_manifest.json から tools/build-voice-list.mjs で生成。直接編集しない。\n' +
    '   audio/ にまだ無いファイルも載っている（読み込めなければ無音で続ける）。 */\n' +
    'window.WORLD_VOICE_FILES = ' + JSON.stringify(list, null, 1) + ';\n'
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const manifest = JSON.parse(readFileSync(new URL('../voice/production_manifest.json', import.meta.url), 'utf8'));
  const list = buildVoiceList(manifest);
  const out = new URL('../data/voice_files.js', import.meta.url);
  writeFileSync(out, voiceListText(list));
  console.log(`wrote ${fileURLToPath(out)}: hold ${Object.keys(list.hold).length}, placed ${Object.keys(list.placed).length}, enc ${list.enc.length}, complete ${list.complete.length}`);
}
