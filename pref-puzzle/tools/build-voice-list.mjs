// audio/ のファイル名から、場面ごとの再生ファイル一覧 data/voice_files.js を作り直す。
// （ブラウザはフォルダの中身を一覧できないため。ファイル名の規則:
//   {県コード2桁}_{声色}_{hold|placed}.mp3 / enc{01-05}_{声色}.mp3 / complete_{声色}.mp3 /
//   はまったときの効果音 snap.mp3（BRIEF7）
//
//   node tools/build-voice-list.mjs
import { readdirSync, writeFileSync } from 'node:fs';

const dir = new URL('../audio/', import.meta.url);
const out = new URL('../data/voice_files.js', import.meta.url);

const files = readdirSync(dir).filter((f) => f.endsWith('.mp3')).sort();
const list = { hold: {}, placed: {}, enc: [], complete: [], snap: null };
const unknown = [];
for (const f of files) {
  let m;
  if ((m = f.match(/^(\d{2})_.+_(hold|placed)\.mp3$/))) {
    const code = Number(m[1]);
    if (list[m[2]][code]) throw new Error(`県コード ${m[1]} の ${m[2]} が2本ある: ${list[m[2]][code]}, ${f}`);
    list[m[2]][code] = f;
  } else if (/^enc\d{2}_.+\.mp3$/.test(f)) list.enc.push(f);
  else if (/^complete_.+\.mp3$/.test(f)) list.complete.push(f);
  else if (f === 'snap.mp3') list.snap = f;
  else unknown.push(f);
}
if (unknown.length) throw new Error('規則に合わないファイル: ' + unknown.join(', '));

const text =
  '/* audio/ のファイル名から tools/build-voice-list.mjs で生成。直接編集しない。 */\n' +
  'window.PREF_VOICE_FILES = ' + JSON.stringify(list, null, 1) + ';\n';
writeFileSync(out, text);
console.log(`wrote ${out.pathname}: hold ${Object.keys(list.hold).length}, placed ${Object.keys(list.placed).length}, enc ${list.enc.length}, complete ${list.complete.length}, snap ${list.snap || 'なし'}`);
