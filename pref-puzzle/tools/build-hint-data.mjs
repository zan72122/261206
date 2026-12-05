// お助けアイコン（BRIEF5）の素材 hint_icons/icon_{県コード2桁}.svg（47枚）を、ゲームが読む data/hint_icons.js に包む。
// file:// で開いても読めるように（fetch を使わない）、また Canvas に描いても汚染されないように（data: URL で読む）、
// SVG の中身をそのまま文字列で持たせる。SVG を差し替えたら作り直す（tools/verify.mjs が食い違いを検出する）。
//
//   node tools/build-hint-data.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const DIR = new URL('../hint_icons/', import.meta.url);
export const OUT = new URL('../data/hint_icons.js', import.meta.url);
export const fileOf = (id) => `icon_${String(id).padStart(2, '0')}.svg`;

export function build() {
  const icons = {};
  for (let id = 1; id <= 47; id++) icons[id] = readFileSync(new URL(fileOf(id), DIR), 'utf8').trim();
  return '/* hint_icons/icon_{県コード2桁}.svg から tools/build-hint-data.mjs で生成。直接編集しない。 */\n' +
    'window.PREF_HINT_ICONS = ' + JSON.stringify(icons, null, 1) + ';\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const text = build();
  writeFileSync(OUT, text);
  console.log(`wrote ${OUT.pathname}: 47 icons, ${(text.length / 1024).toFixed(0)} KB`);
}
