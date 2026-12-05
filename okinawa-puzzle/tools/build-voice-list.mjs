// 音声の再生ファイル一覧 data/voice_files.js を作り直す（依存なし）。
//
//   node tools/build-voice-list.mjs
//
// audio/ のファイル名の通し番号（01〜26）は割り当て表の番号で、市町村コードではない。
// そこで voice/production_manifest.json（番号・市町村コード・声色）と audio/ の MP3 を突き合わせ、
// 市町村コード → hold / placed のファイル名、励まし5本、完成2本（案A）を書き出す。
// 突き合わせで食い違い（ファイルが無い、声色が違う、余分なファイルがある等）があれば失敗する。
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('voice/production_manifest.json', root), 'utf8'));
const geo = JSON.parse(readFileSync(new URL('data/okinawa_municipalities_simplified.geojson', root), 'utf8'));
const mp3s = new Set(readdirSync(new URL('audio/', root)).filter((f) => f.endsWith('.mp3')));

const errors = [];
const used = new Set();
const mp3 = (wav) => wav.replace(/\.wav$/, '.mp3');
function take(file, why) {
  if (!mp3s.has(file)) { errors.push(`${why}: audio/${file} が無い`); return null; }
  used.add(file);
  return file;
}

const list = { hold: {}, placed: {}, enc: [], complete: [] };

const codes = new Set(geo.features.map((f) => String(f.properties.id)));
for (const m of manifest.municipalities) {
  const code = String(m.code);
  if (!codes.has(code)) errors.push(`${m.name}(${code}) が形状データに無い`);
  const prefix = String(m.seq).padStart(2, '0') + '_' + m.voice + '_';
  for (const kind of ['hold', 'placed']) {
    const f = mp3(m[kind + '_file']);
    if (f !== prefix + kind + '.mp3') errors.push(`${m.name} の ${kind} のファイル名が番号・声色と合わない: ${f}`);
    const got = take(f, `${m.name} ${kind}`);
    if (got) list[kind][code] = got;
  }
}
for (const code of codes) if (!list.hold[code] || !list.placed[code]) errors.push(`市町村コード ${code} の音声が揃っていない`);

for (const e of manifest.encouragements) {
  const got = take(mp3(e.file), `励まし ${e.id}`);
  if (got) list.enc.push(got);
}
// 完成時は案Aを2声色で（BRIEF2）
for (const c of manifest.complete_candidates.filter((c) => c.label.startsWith('案A'))) {
  const got = take(mp3(c.file), `完成 ${c.voice}`);
  if (got && !list.complete.includes(got)) list.complete.push(got);
}

const extra = [...mp3s].filter((f) => !used.has(f));
if (extra.length) errors.push('割り当てに無いファイル: ' + extra.join(', '));
if (list.enc.length !== 5) errors.push(`励ましが5本ではない: ${list.enc.length}`);
if (list.complete.length !== 2) errors.push(`完成が2本ではない: ${list.complete.length}`);
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}

const text =
  '/* voice/production_manifest.json と audio/ から tools/build-voice-list.mjs で生成。直接編集しない。 */\n' +
  'window.OKINAWA_VOICE_FILES = ' + JSON.stringify(list, null, 1) + ';\n';
writeFileSync(new URL('data/voice_files.js', root), text);
console.log(`data/voice_files.js: hold ${Object.keys(list.hold).length}, placed ${Object.keys(list.placed).length}, enc ${list.enc.length}, complete ${list.complete.length}（audio/ の ${mp3s.size} 本すべて使用）`);
