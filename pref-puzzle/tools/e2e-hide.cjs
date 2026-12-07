// 回答済みを隠す（BRIEF9）の E2E テスト（Playwright + Chromium、file://）
//
//   node tools/e2e-hide.cjs [スクリーンショットの出力先]
//
// 確かめること:
//   A. 率: フェーズごとに 0%→100%（ノコギリ型）。L1・26・41・76 は 0%、L25・40・75・99 は 100%。やさしいモードは 0%
//   B. タイミングと量（L33 = 光の期の真ん中、50%）: はめた県は次のピースを持つまで緑（時間がたっても）。
//      次のピースを持つ（ドラッグが始まる）と、はまった県全体から round(数 × 率) 県を選び直して灰色に。
//      タップ・トレイに戻すだけでは変わらない。持つたびに選び直す（毎回同じではない）。内部ではまったまま
//   C. 見た目で分からない: 率 100%（L75 境界線あり・L99 境界線なし）で次を持つと、地図の画素が回の始めと全く同じ。
//      L76（境界線期の始め）は 0% に戻り、全部緑
//   D. 完成（L99）: 最後のピースを持つと 46県が灰色、はめると隠しを解いて 47県すべて緑で見せる
//   E. やさしいモード: 率 0%。途中で ON にするとその場で全部緑、OFF に戻すと次に持ったときから隠す
//   F. レベルの表: 各マスの下端に隠す割合の帯、凡例に説明
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const URL_ = pathToFileURL(path.join(ROOT, 'index.html')).href;
const outDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'pref-puzzle-hide-'));
fs.mkdirSync(outDir, { recursive: true });
const LEVEL_KEY = 'pref-puzzle-level', EASY_KEY = 'pref-puzzle-easy';

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg);
  else { failures++; console.log('  NG   ' + msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const sorted = (a) => a.slice().sort((x, y) => x - y);

async function open(browser, { level = 33, easy = null, viewport = { width: 1366, height: 1024 } } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true });
  await context.addInitScript(([k, v, ek, e]) => {
    if (localStorage.getItem('__seeded')) return;
    localStorage.setItem('__seeded', '1');
    localStorage.setItem(k, String(v));
    if (e != null) localStorage.setItem(ek, e ? '1' : '0');
  }, [LEVEL_KEY, level, EASY_KEY, easy]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL_);
  await page.evaluate(() => PrefPuzzle.ready);
  await page.evaluate(() => PrefPuzzle.debug.autoHints(false));
  const api = (fn, arg) => page.evaluate(fn, arg);
  const h = {
    page, context, errors, api,
    level: () => api(() => PrefPuzzle.level()),
    status: () => api(() => PrefPuzzle.status()),
    params: () => api(() => PrefPuzzle.debug.levelParams()),
    hidden: () => api(() => PrefPuzzle.debug.hidden()),
    target: (id) => api((i) => PrefPuzzle.debug.target(i), id),
    tray: () => api(() => PrefPuzzle.debug.trayPieces()),
    async waitIdle() { await page.waitForFunction(() => PrefPuzzle.debug.isIdle(), null, { timeout: 8000 }); await sleep(30); },
    async trayReady() {
      await page.waitForFunction(() => PrefPuzzle.debug.isIdle() && PrefPuzzle.debug.trayPieces().every((p) => p.state !== 'tray' || p.ready), null, { timeout: 8000 });
      return (await api(() => PrefPuzzle.debug.trayPieces())).filter((p) => p.state === 'tray');
    },
    // 地図が今の表示でくっきり描き終わるまで待つ
    async mapSettled() {
      await page.waitForFunction(() => !PrefPuzzle.debug.viewAnimating() && PrefPuzzle.debug.mapState().current, null, { timeout: 8000 });
      await sleep(120);
      await page.waitForFunction(() => PrefPuzzle.debug.mapState().current, null, { timeout: 8000 });
    },
    // ピースを持って少し動かす（ドラッグの始まり）。離さない
    async hold(piece) {
      await page.mouse.move(piece.x, piece.y);
      await page.mouse.down();
      await page.mouse.move(piece.x, piece.y - 50, { steps: 4 });
      await page.waitForFunction(() => !PrefPuzzle.debug.viewAnimating(), null, { timeout: 4000 });
      await sleep(80);
    },
    // 持っているピースをトレイの元の位置に戻して離す
    async cancel(piece) {
      await page.mouse.move(piece.x, piece.y, { steps: 3 });
      await page.mouse.up();
      await h.waitIdle();
    },
    // 持っているピースを正解の位置で離す
    async drop(id) {
      const t = await h.target(id);
      await page.mouse.move(t.x, t.y, { steps: 4 });
      await sleep(40);
      await page.mouse.up();
      await h.waitIdle();
    },
    async place(piece) { await h.hold(piece); await h.drop(piece.id); },
    async tap(piece) {
      await page.mouse.move(piece.x, piece.y);
      await page.mouse.down();
      await sleep(80);
      await page.mouse.up();
      await sleep(400);
      await h.waitIdle();
    },
    async mouseLong(ms = 1000) {
      const b = await api(() => { const r = document.getElementById('level-toggle').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      await page.mouse.move(b.x, b.y);
      await page.mouse.down();
      await sleep(ms);
      await page.mouse.up();
      await sleep(200);
    },
    // 県 id の内側の点の地図の色: green（はまった色）/ gray（まだの色）/ other（線など）の数と、多い方
    colorOf: (id) => api((i) => {
      const D = PrefPuzzle.debug, L = D.layout();
      const pts = D.prefPoints(i).filter((q) => q.x >= 2 && q.y >= 2 && q.x < L.W - 2 && q.y < L.mapH - 2);
      const step = Math.max(1, Math.floor(pts.length / 24));
      const r = { green: 0, gray: 0, other: 0, n: 0 };
      for (let k = 0; k < pts.length; k += step) {
        const c = D.mapPixel(pts[k].x, pts[k].y);
        if (c[1] > c[0] + 60 && c[1] > c[2] + 60) r.green++;
        else if (Math.abs(c[0] - c[1]) < 12 && Math.abs(c[1] - c[2]) < 12 && c[0] >= 190 && c[0] <= 220) r.gray++;
        else r.other++;
        r.n++;
      }
      // 小さな県（全体表示の佐賀・沖縄など）は点の多くが線にかかるので、どちらかの色しかなければその色とする
      r.is = r.green >= r.n * 0.6 || (r.green > 0 && r.gray === 0) ? 'green' : r.gray >= r.n * 0.6 || (r.gray > 0 && r.green === 0) ? 'gray' : 'mixed';
      return r;
    }, id),
    async colors(ids) { const out = {}; for (const id of ids) out[id] = (await h.colorOf(id)).is; return out; },
    // 地図キャンバス全体の画素のハッシュと、描いたときの表示
    mapHash: () => api(() => {
      const c = document.getElementById('map'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let x = 2166136261;
      for (let i = 0; i < d.length; i++) x = Math.imul(x ^ d[i], 16777619);
      const r = PrefPuzzle.debug.mapState().rendered;
      return { hash: x >>> 0, view: [r.s, r.tx, r.ty].map((v) => Math.round(v * 1000) / 1000).join(',') };
    }),
    shot: (name) => page.screenshot({ path: path.join(outDir, name) })
  };
  return h;
}

(async () => {
  const browser = await chromium.launch();

  // ================= A =================
  console.log('\n[A] 率: フェーズごとに 0%→100%（ノコギリ型）、やさしいモードは 0%');
  {
    const h = await open(browser, { level: 33 });
    const r = await h.api(() => {
      const rate = (n) => Math.round(PrefLevel.params(n).hide * 100);
      const all = []; for (let n = 1; n <= 99; n++) all.push(rate(n));
      return { all, easy: PrefLevel.easyParams().hide, phases: PrefLevel.HIDE_PHASES };
    });
    const at = (n) => r.all[n - 1];
    check([1, 26, 41, 76].every((n) => at(n) === 0) && [25, 40, 75, 99].every((n) => at(n) === 100),
      `フェーズの最初で 0%、最後で 100%（L1 ${at(1)}・L25 ${at(25)}・L26 ${at(26)}・L40 ${at(40)}・L41 ${at(41)}・L75 ${at(75)}・L76 ${at(76)}・L99 ${at(99)}）`);
    const inc = r.phases.every((ph) => { for (let n = ph.from + 1; n <= ph.to; n++) if (!(at(n) > at(n - 1))) return false; return true; });
    check(inc, 'フェーズの中ではレベルが進むごとに必ず上がる');
    check(at(2) === 4 && at(13) === 50 && at(33) === 50 && at(77) === 4 && at(88) === 52,
      `刻みはフェーズ内の位置から線形（L2 ${at(2)}%・L13 ${at(13)}%・L33 ${at(33)}%・L77 ${at(77)}%・L88 ${at(88)}%）`);
    check(r.easy === 0, 'やさしいモードは常に 0%');
    check((await h.params()).hide === 0.5, `ゲームの今の回（L33）の率 ${(await h.params()).hide}`);
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  // ================= B =================
  console.log('\n[B] タイミングと量（L33: 50%）');
  {
    const h = await open(browser, { level: 33 });
    let tray = await h.trayReady();
    const P = tray.slice(0, 5);
    await h.hold(P[0]);
    let hd = await h.hidden();
    check(hd.rate === 0.5 && hd.ids.length === 0 && hd.picks === 1, `1つ目を持ったとき: まだはまった県がないので隠す県もない（率 ${hd.rate}）`);
    await h.drop(P[0].id);
    await h.mapSettled();
    let c0 = await h.colorOf(P[0].id);
    check((await h.status()).placed === 1 && c0.is === 'green' && (await h.hidden()).ids.length === 0, `はめた県（${P[0].id}）は緑で見える（緑 ${c0.green}/${c0.n} 点）`);
    await sleep(1500);
    check((await h.colorOf(P[0].id)).is === 'green' && (await h.hidden()).picks === 1, '時間がたっても、次のピースを持つまでは緑のまま');
    for (let i = 1; i <= 3; i++) {
      tray = await h.trayReady();
      await h.place(tray.find((p) => p.id === P[i].id));
    }
    await h.mapSettled();
    hd = await h.hidden();
    let col = await h.colors(hd.placed);
    check(hd.placed.length === 4 && hd.ids.length === 2 && !hd.ids.includes(P[3].id) && col[P[3].id] === 'green',
      `4県はめた後: 直前にはめた県（${P[3].id}）は緑、それより前の3県から round(3×0.5)=2県が灰色（${hd.ids.join(',')}）`);
    check(hd.ids.every((id) => col[id] === 'gray') && hd.shown.every((id) => col[id] === 'green'), `灰色の県はまだの県と同じ色、見せている県は緑（${JSON.stringify(col)}）`);
    // タップでは変わらない
    tray = await h.trayReady();
    const before = hd;
    await h.tap(tray[0]);
    hd = await h.hidden();
    check(same(hd.ids, before.ids) && hd.picks === before.picks, 'タップ（音フックを聞くだけ）では隠す県は変わらない');
    // 持つと選び直す
    tray = await h.trayReady();
    const q = tray[0];
    await h.hold(q);
    await h.mapSettled();
    hd = await h.hidden();
    col = await h.colors(hd.placed);
    check(hd.picks === before.picks + 1 && hd.ids.length === 2 && hd.ids.every((id) => hd.placed.includes(id)),
      `次のピースを持つと、はまった4県全体から round(4×0.5)=2県を選び直す（${hd.ids.join(',')}）`);
    check(hd.ids.every((id) => col[id] === 'gray') && hd.shown.every((id) => col[id] === 'green') && Object.keys(col).length === 4,
      `持った瞬間に地図へ反映（${JSON.stringify(col)}）`);
    await h.shot('hide-L33-held.png');
    const st = await h.status(), tp = await h.tray();
    check(st.placed === 4 && hd.placed.every((id) => tp.find((x) => x.id === id).state === 'placed'), '隠した県も内部ではまったまま（数は4、ピースはトレイに戻らない）');
    await h.cancel(q);
    check(same((await h.hidden()).ids, hd.ids), 'トレイに戻しても、隠す県はそのまま');
    // 持つたびに選び直す
    const sets = new Set([hd.ids.join(',')]);
    let counts = true;
    for (let i = 0; i < 8; i++) {
      tray = await h.trayReady();
      await h.hold(tray[i % tray.length]);
      const x = await h.hidden();
      counts = counts && x.ids.length === 2;
      sets.add(x.ids.join(','));
      await h.cancel(tray[i % tray.length]);
    }
    check(counts && sets.size >= 2, `持つたびに無作為に選び直す（9回で ${sets.size} 通り: ${[...sets].join(' / ')}）。数はいつも2`);
    // 隠れている県でも、ほかのピースのはまる判定は変わらない
    tray = await h.trayReady();
    await h.place(tray[0]);
    check((await h.status()).placed === 5, 'まわりの県が隠れていても、ふつうにはまる');
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  // ================= C =================
  console.log('\n[C] 見た目で分からない（率 100%: 地図の画素が回の始めと同じ）／ L76 は 0% に戻る');
  for (const lvl of [75, 99]) {
    const h = await open(browser, { level: lvl });
    let tray = await h.trayReady();
    await h.mapSettled();
    const h0 = await h.mapHash();
    const P = tray.slice(0, 4);
    for (let i = 0; i < 3; i++) {
      tray = await h.trayReady();
      await h.place(tray.find((p) => p.id === P[i].id));
    }
    await h.mapSettled();
    let col = await h.colors([P[0].id, P[1].id, P[2].id]);
    const h1 = await h.mapHash();
    check(col[P[2].id] === 'green' && col[P[0].id] === 'gray' && col[P[1].id] === 'gray' && h1.hash !== h0.hash,
      `L${lvl}: 3県はめた後、直前の県だけ緑、前の2県は灰色（${JSON.stringify(col)}）`);
    tray = await h.trayReady();
    await h.hold(tray.find((p) => p.id === P[3].id));
    await h.mapSettled();
    const hd = await h.hidden(), h2 = await h.mapHash();
    check(hd.rate === 1 && same(hd.ids, sorted(P.slice(0, 3).map((p) => p.id))), `L${lvl}: 次を持つと、はまった3県すべてを隠す（${hd.ids.join(',')}）`);
    check(h2.hash === h0.hash && h2.view === h0.view, `L${lvl}: 地図の画素が回の始めとまったく同じ（置いたかどうか見た目で分からない。境界線 ${(await h.params()).border.mode}）`);
    if (lvl === 99) await h.shot('hide-L99-held.png');
    await h.cancel(P[3]);
    check(h.errors.length === 0, `L${lvl}: ページエラーなし`);
    await h.context.close();
  }
  {
    const h = await open(browser, { level: 76 });
    let tray = await h.trayReady();
    for (let i = 0; i < 3; i++) { tray = await h.trayReady(); await h.place(tray[0]); }
    tray = await h.trayReady();
    await h.hold(tray[0]);
    await h.mapSettled();
    const hd = await h.hidden(), col = await h.colors(hd.placed);
    check(hd.rate === 0 && hd.ids.length === 0 && Object.values(col).every((c) => c === 'green'), `L76（境界線期の始め）は 0% に戻り、はまった県は全部緑（${JSON.stringify(col)}）`);
    await h.cancel(tray[0]);
    await h.context.close();
  }

  // ================= D =================
  console.log('\n[D] 完成（L99）: 隠しを解いて 47県すべて緑');
  {
    const h = await open(browser, { level: 99 });
    let tray = await h.trayReady();
    await h.mapSettled();
    const h0 = await h.mapHash();
    let n = 0;
    while ((await h.status()).placed < 46) {
      tray = await h.trayReady();
      await h.place(tray[0]);
      if (++n > 60) break;
    }
    tray = await h.trayReady();
    check(tray.length === 1 && (await h.status()).placed === 46, `46県はめて、残り1ピース（${tray.map((p) => p.id)}）`);
    const last = tray[0];
    await h.hold(last);
    await h.mapSettled();
    const hd = await h.hidden(), h1 = await h.mapHash();
    check(hd.ids.length === 46 && h1.hash === h0.hash, `最後のピースを持つと 46県すべてが灰色（地図は回の始めと同じ画素）`);
    await h.drop(last.id);
    await h.page.waitForFunction(() => PrefPuzzle.status().done, null, { timeout: 5000 });
    await sleep(1600);
    await h.mapSettled();
    const fin = await h.hidden();
    const all = await h.api(() => PrefPuzzle.debug.hidden().placed);
    const col = await h.colors(all);
    const gray = Object.keys(col).filter((id) => col[id] !== 'green');
    check(fin.ids.length === 0 && all.length === 47 && gray.length === 0, `完成すると隠しを解き、47県すべて緑（緑でない県: ${gray.join(',') || 'なし'}）`);
    check(await h.api(() => PrefPuzzle.debug.hasConfetti()), 'お祝い（紙吹雪）も出る');
    await h.shot('hide-L99-complete.png');
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  // ================= E =================
  console.log('\n[E] やさしいモード: 率 0%');
  {
    const h = await open(browser, { level: 99, easy: true });
    let tray = await h.trayReady();
    for (let i = 0; i < 3; i++) { tray = await h.trayReady(); await h.place(tray[0]); }
    tray = await h.trayReady();
    await h.hold(tray[0]);
    await h.mapSettled();
    const hd = await h.hidden(), col = await h.colors(hd.placed);
    check(hd.rate === 0 && hd.ids.length === 0 && hd.placed.length === 3 && Object.values(col).every((c) => c === 'green'),
      `保存レベル 99 でも、やさしいモードでは隠さない（${JSON.stringify(col)}）`);
    await h.cancel(tray[0]);
    await h.context.close();
  }
  {
    const h = await open(browser, { level: 99 });
    let tray = await h.trayReady();
    for (let i = 0; i < 3; i++) { tray = await h.trayReady(); await h.place(tray[0]); }
    tray = await h.trayReady();
    await h.hold(tray[0]);
    await h.cancel(tray[0]);
    let hd = await h.hidden();
    check(hd.ids.length === 3, `L99 で3県はめて次を持つと3県とも隠れる（${hd.ids.join(',')}）`);
    await h.mouseLong(1000);
    await h.mapSettled();
    hd = await h.hidden();
    let col = await h.colors(hd.placed);
    check((await h.level()).easy && hd.rate === 0 && hd.ids.length === 0 && Object.values(col).every((c) => c === 'green') && (await h.status()).placed === 3,
      `途中でやさしいモードにすると、その場で全部緑（回はそのまま、${JSON.stringify(col)}）`);
    await h.mouseLong(1000);
    hd = await h.hidden();
    check(!(await h.level()).easy && hd.rate === 1 && hd.ids.length === 0, 'やさしいモードを終えると率は 100% に戻る（次に持つまではそのまま）');
    tray = await h.trayReady();
    await h.hold(tray[0]);
    hd = await h.hidden();
    check(hd.ids.length === 3, `次に持つと、また全部隠す（${hd.ids.join(',')}）`);
    await h.cancel(tray[0]);
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  // ================= F =================
  console.log('\n[F] レベルの表: 各マスの下端に隠す割合の帯');
  {
    const h = await open(browser, { level: 13 });
    await h.page.click('#level-toggle');
    await sleep(200);
    const r = await h.api(() => {
      const out = {};
      for (const n of [1, 13, 25, 26, 40, 41, 75, 76, 99]) {
        const c = document.querySelector(`.level-cell[data-level="${n}"]`), a = getComputedStyle(c, '::after');
        out[n] = Math.round((parseFloat(a.width) / c.getBoundingClientRect().width) * 100);
      }
      const legend = document.querySelector('.level-legend').innerText;
      return { out, legend, buttons: document.querySelectorAll('body > button, #stage ~ button, button#voice-toggle, button#kana-toggle, button#level-toggle').length };
    });
    const o = r.out;
    check(o[1] === 0 && o[26] === 0 && o[41] === 0 && o[76] === 0 && o[25] === 100 && o[40] === 100 && o[75] === 100 && o[99] === 100 && Math.abs(o[13] - 50) <= 2,
      `帯の長さ = 隠す割合（${Object.entries(o).map(([k, v]) => 'L' + k + ' ' + v + '%').join('・')}）`);
    check(/回答済みを隠す/.test(r.legend), `凡例に説明（「${r.legend.split('\n').pop()}」）`);
    await h.shot('hide-picker.png');
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  await browser.close();
  console.log(`\nスクリーンショット: ${outDir}`);
  console.log(failures ? `NG: ${failures} 件` : 'OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
