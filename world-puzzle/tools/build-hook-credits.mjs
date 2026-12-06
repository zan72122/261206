// hooks_manifest.md（音フック素材の台帳。BRIEF4）から、アプリ内に出すクレジット data/hook_credits.js を作り直す。
// ライセンスが CC-BY の素材だけを、台帳の「クレジット表記」欄の文字列そのままで（作者名 / タイトル / URL）、国名と一緒に載せる。
// 台帳を書き換えたら作り直す（tools/verify.mjs が食い違いを検出する）。
//
//   node tools/build-hook-credits.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const MANIFEST = new URL('../hooks_manifest.md', import.meta.url);
export const OUT = new URL('../data/hook_credits.js', import.meta.url);

export const COLUMNS = ['order', '国', '音の内容（収録したもの）', '素材タイトル', '作者', 'ライセンス', '元URL', 'クレジット表記', '長さ(秒)'];
export const CC0_NOTE = '（CC0のためクレジット不要）';
const SITES = { 'freesound.org': 'Freesound' };

// 台帳の表を読む（1行1か国）。表は1つだけ（ほかの節は箇条書き）
export function parseManifest(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().startsWith('|'));
  const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  const head = cells(lines[0] || '');
  if (head.join() !== COLUMNS.join()) throw new Error('hooks_manifest.md の表の列が想定と違う: ' + head.join(' | '));
  return lines.slice(2).map((l, i) => {
    const c = cells(l);
    if (c.length !== COLUMNS.length) throw new Error(`hooks_manifest.md の表の ${i + 1} 行目の列数が ${c.length}`);
    const [order, country, content, title, author, license, url, credit, seconds] = c;
    // 国は「ひらがな（表記）」。クレジットでは括弧の中（ロシア・中国 など）を使う
    const m = /^(.+)（([^）]+)）$/.exec(country);
    return {
      order: Number(order), orderText: order, country, kana: m ? m[1] : country, nameJa: m ? m[2] : country,
      content, title, author, license, url, credit, seconds: Number(seconds)
    };
  });
}

export function creditsFrom(rows) {
  const by = rows.filter((r) => r.license === 'CC-BY').sort((a, b) => a.order - b.order);
  const hosts = [...new Set(by.map((r) => new URL(r.url).hostname.replace(/^www\./, '')))];
  return {
    source: hosts.map((h) => SITES[h] || h).join('・'),
    items: by.map((r) => ({ order: r.order, country: r.nameJa, license: r.license, credit: r.credit }))
  };
}

export function renderJs(credits) {
  return '/* hooks_manifest.md から tools/build-hook-credits.mjs で生成。直接編集しない。 */\n' +
    'window.WORLD_HOOK_CREDITS = ' + JSON.stringify(credits, null, 1) + ';\n';
}

export function build() {
  return renderJs(creditsFrom(parseManifest(readFileSync(MANIFEST, 'utf8'))));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const text = build();
  writeFileSync(OUT, text);
  const n = (text.match(/"order"/g) || []).length;
  console.log(`wrote ${OUT.pathname}: CC-BY ${n} 件`);
}
