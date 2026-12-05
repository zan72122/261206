// hooks_manifest.md（音フック素材の一覧）から、アプリ内に出すクレジット data/hook_credits.js を作り直す。
// ライセンスが CC-BY の素材だけを、manifest の「作者名 / タイトル / URL」と県名・切り取り秒数で載せる。
// manifest を書き換えたら作り直す（tools/verify.mjs が食い違いを検出する）。
//
//   node tools/build-hook-credits.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const MANIFEST = new URL('../hooks_manifest.md', import.meta.url);
export const OUT = new URL('../data/hook_credits.js', import.meta.url);

const COLUMNS = ['コード', '県', '対応表の音の内容', '素材タイトル', '作者', 'ライセンス', '元URL', '切り取り秒数'];
const SITES = { 'freesound.org': 'Freesound' };

// manifest の表を読む（1行1県）
export function parseManifest(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().startsWith('|'));
  const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  const head = cells(lines[0] || '');
  if (head.join() !== COLUMNS.join()) throw new Error('hooks_manifest.md の表の列が想定と違う: ' + head.join(' | '));
  return lines.slice(2).map((l, i) => {
    const c = cells(l);
    if (c.length !== COLUMNS.length) throw new Error(`hooks_manifest.md の ${i + 1} 行目の列数が ${c.length}`);
    const [code, pref, content, title, author, license, url, seconds] = c;
    return { code: Number(code), codeText: code, pref, content, title, author, license, url, seconds: Number(seconds) };
  });
}

export function creditsFrom(rows) {
  const items = rows
    .filter((r) => /^CC-BY/i.test(r.license))
    .sort((a, b) => a.code - b.code)
    .map((r) => ({ code: r.code, pref: r.pref, author: r.author, title: r.title, url: r.url, license: r.license, seconds: r.seconds }));
  const hosts = [...new Set(items.map((r) => new URL(r.url).hostname.replace(/^www\./, '')))];
  return { source: hosts.map((h) => SITES[h] || h).join('・'), items };
}

export function renderJs(credits) {
  return '/* hooks_manifest.md から tools/build-hook-credits.mjs で生成。直接編集しない。 */\n' +
    'window.PREF_HOOK_CREDITS = ' + JSON.stringify(credits, null, 1) + ';\n';
}

export function build() {
  return renderJs(creditsFrom(parseManifest(readFileSync(MANIFEST, 'utf8'))));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const text = build();
  writeFileSync(OUT, text);
  const n = (text.match(/"code"/g) || []).length;
  console.log(`wrote ${OUT.pathname}: CC-BY ${n} 件`);
}
