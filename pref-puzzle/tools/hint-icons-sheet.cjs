// ヒントアイコンの確認用コンタクトシート（hint_icons/contact_sheet.html）を PNG にする（Playwright + Chromium）
//
//   node tools/build-hint-icons.mjs    … SVG と contact_sheet.html を作る
//   node tools/hint-icons-sheet.cjs    … contact_sheet.png（48px をそのまま 48 画素で）と
//                                        contact_sheet@2x.png（iPad の Retina と同じ 2 倍の画素）を作る
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const DIR = path.join(__dirname, '..', 'hint_icons');

(async () => {
  const browser = await chromium.launch();
  for (const [dpr, name] of [[1, 'contact_sheet.png'], [2, 'contact_sheet@2x.png']]) {
    const page = await browser.newPage({ viewport: { width: 980, height: 800 }, deviceScaleFactor: dpr });
    await page.goto(pathToFileURL(path.join(DIR, 'contact_sheet.html')).href);
    await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete && i.naturalWidth > 0));
    const bad = await page.evaluate(() => Array.from(document.images).filter((i) => i.getBoundingClientRect().width !== 48).length);
    if (bad) throw new Error(`48px でない画像が ${bad} 枚`);
    await page.screenshot({ path: path.join(DIR, name), fullPage: true });
    await page.close();
    console.log('wrote hint_icons/' + name);
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
