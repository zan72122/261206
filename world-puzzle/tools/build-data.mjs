// data/world_countries_simplified.geojson を <script> で読めるように包んだ
// data/world_countries_simplified.js を作り直す。
// （fetch は file:// で開いたときにブラウザが拒否するため、同じ JSON を変更せずにそのまま包む）
//
//   node tools/build-data.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const src = new URL('../data/world_countries_simplified.geojson', import.meta.url);
const out = new URL('../data/world_countries_simplified.js', import.meta.url);

const text = readFileSync(src, 'utf8').trim();
JSON.parse(text); // 不正な JSON なら止める

const PREFIX = '/* world_countries_simplified.geojson から tools/build-data.mjs で生成。直接編集しない。 */\nwindow.WORLD_GEOJSON = ';
const SUFFIX = ';\n';

writeFileSync(out, PREFIX + text + SUFFIX);
console.log('wrote', out.pathname, (PREFIX.length + text.length + SUFFIX.length) + ' bytes');
