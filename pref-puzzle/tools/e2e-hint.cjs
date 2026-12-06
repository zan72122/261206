// お助けアイコン（BRIEF5。提示のしかたは BRIEF5R の自動提示）の E2E テスト（Playwright + Chromium、iPad 横 1366×1024 相当、file://）
//
//   node tools/e2e-hint.cjs [スクリーンショットの出力先]
//
// ページの時計を Playwright の clock で早送りして確かめる。
//   [A] 自動で始まる（前半 L1）: 何もしなくても、回の始めからトレイの左端のピースの提示が始まり、1秒で1つ目、1.5秒ごとに1つ
//       （近づき：遠い県 → 近い県 → 4隅）。形がそろったら2秒見せて消し、右隣のピースへ（1秒で1つ目）。右端まで行ったら左端へ戻る。
//       前半は毎回4隅の囲みまで行く。出たアイコンは #fx に描かれていて、正解の県の内側に画素がない
//   [B] 囲みまで行く巡（中盤 L50・後半 L80）: 中盤は1巡目は近づきの最後（囲みの一歩手前）で止めて2秒で次へ、2巡目から囲む。
//       後半は2巡目まで止めて、3巡目から囲む。止める巡では正解に接する県のアイコンは出ない。ペースはどのレベルも同じ
//   [C] ピースを持っても止めず切り替えない: 別のピース・提示中のピースを持っても（自動ズームしても）、同じピースの提示が
//       同じ時刻のまま進む。離しても・タップしても変わらない。拡大して見ているときもアイコンは置いたときの大きさより大きくしない
//   [D] はまったとき・配り直し: 提示中のピースがはまると打ち切って次のピースへ（1秒で1つ目）。ほかのピースがはまっても続ける。
//       トレイが空になって新しいピースが配られると、左端から数え直す（1巡目から）。新しい回でも左端から
//   [E] 全47県（L1）: 提示が囲みまで行くのを待ち、正解の県の内側にアイコンの画素がない・正解の県のアイコンは出ない・
//       出たアイコンは描かれている。そのピースを正解の位置ではめると打ち切って次へ
//   [F] 音声 OFF・ひらがな OFF でも同じように出る。大きさは 34〜64px。固定UIは音声・ひらがな・レベルの3個のまま。ページエラーなし
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const outDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'pref-puzzle-hint-'));
fs.mkdirSync(outDir, { recursive: true });
const KEY = 'pref-puzzle-level';
const URL_ = pathToFileURL(path.join(ROOT, 'index.html')).href;
const NAMES = {};
JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'prefectures_simplified.geojson'), 'utf8')).features
  .forEach((f) => { NAMES[f.properties.id] = f.properties.name_ja; });
const nm = (id) => NAMES[id] || String(id);

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg);
  else { failures++; console.log('  NG   ' + msg); }
}

async function open(browser, { level = 1, viewport = { width: 1366, height: 1024 } } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true });
  await context.addInitScript(([k, v]) => { localStorage.setItem(k, String(v)); }, [KEY, level]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.install();
  await page.goto(URL_);
  await page.evaluate(() => PrefPuzzle.ready);
  const api = (fn, arg) => page.evaluate(fn, arg);
  const h = {
    page, context, errors, api,
    run: (ms) => page.clock.runFor(ms),
    hints: () => api(() => PrefPuzzle.debug.hints()),
    cur: () => api(() => PrefPuzzle.debug.hints().current),
    tray: () => api(() => PrefPuzzle.debug.trayPieces()),
    held: () => api(() => PrefPuzzle.debug.held()),
    layout: () => api(() => PrefPuzzle.debug.layout()),
    async start(n) {
      await api((v) => PrefPuzzle.startRound(v), n);
      return h.trayReady();
    },
    async trayReady() {
      for (let i = 0; i < 100; i++) {
        const ok = await api(() => PrefPuzzle.debug.isIdle() && PrefPuzzle.debug.trayPieces().every((p) => p.state !== 'tray' || p.ready));
        if (ok) break;
        await h.run(100);
      }
      return (await api(() => PrefPuzzle.debug.trayPieces())).filter((p) => p.state === 'tray');
    },
    // マウスでピースを持ってドラッグを始め、トレイの上（地図の外）で止めて持ったままにする
    async hold(p) {
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      await page.mouse.move(p.x + 15, p.y - 10, { steps: 2 });
      const L = await h.layout();
      await page.mouse.move(Math.min(L.W - 40, Math.max(40, p.x)), L.mapH + L.lineH + 20, { steps: 3 });
      await h.run(500); // 自動ズームが終わるまで
    },
    async release() { await page.mouse.up(); await h.run(400); },
    // 持っているピースを正解の位置へ運んではめる
    async placeHeld(id) {
      const t = await api((i) => PrefPuzzle.debug.target(i), id);
      await page.mouse.move(t.x, t.y, { steps: 4 });
      await page.mouse.up();
      await h.run(700);
    },
    // (x, y) のまわり（半径 r）の #fx の不透明度の最大
    alphaAround: (x, y, r) => api(([x, y, r]) => {
      let m = 0;
      for (let dy = -r; dy <= r; dy += Math.max(1, r / 2)) for (let dx = -r; dx <= r; dx += Math.max(1, r / 2)) m = Math.max(m, PrefPuzzle.debug.fxPixel(x + dx, y + dy)[3]);
      return m;
    }, [x, y, r]),
    // 正解の県の内側の点で、#fx に何か描かれている点（持っているピースの範囲は除く）
    paintedOnTarget: (id) => api((i) => {
      const L = PrefPuzzle.debug.layout(), held = PrefPuzzle.debug.held(), b = held && held.box;
      return PrefPuzzle.debug.prefPoints(i).filter((q) => q.x >= 1 && q.y >= 1 && q.x < L.W - 1 && q.y < L.mapH - 1 &&
        !(b && q.x >= b[0] - 4 && q.x <= b[2] + 4 && q.y >= b[1] - 4 && q.y <= b[3] + 14))
        .map((q) => ({ x: q.x, y: q.y, a: PrefPuzzle.debug.fxPixel(q.x, q.y)[3] }));
    }, id),
  };
  return h;
}


const shownOf = (C) => (C ? C.icons.filter((i) => i.shown) : []);
const fmt = (C) => (C ? shownOf(C).map((i) => (i.kind === 'corner' ? i.dir + ':' : '') + nm(i.id).replace(/[都道府県]$/, '')).join(' ') : '-');
const PACE = { start: 1000, step: 1500, hold: 2000 };

// 条件 pred(hints) が成り立つまで時計を step ずつ進める（最大 maxMs）。成り立ったときの hints を返す
async function until(h, pred, maxMs = 60000, step = 50) {
  for (let t = 0; t <= maxMs; t += step) {
    const H = await h.hints();
    if (pred(H)) return H;
    await h.run(step);
  }
  return null;
}
// いまの提示が始まった直後（elapsed が小さい）まで進める
const nextPresentation = (h, prevId, prevPass, maxMs) => until(h, (H) => H.current && (H.current.id !== prevId || H.current.pass !== prevPass), maxMs);

// いまの提示を最後まで見届ける: 決まった時刻に1つずつ増え、#fx に描かれ、最後から2秒で消えて次へ移る
async function watchOne(h, label) {
  let C = await h.cur();
  const res = { id: C.id, pass: C.pass, surround: C.surround, n: C.icons.length, stepsOk: true, drawnOk: true, endOk: false, painted: 0, self: false, order: true, list: '' };
  const mapH = (await h.layout()).mapH;
  for (const [n, it] of C.icons.entries()) {
    if (it.at !== PACE.start + n * PACE.step) res.stepsOk = false;
    await h.run(Math.max(0, it.at - 100 - C.elapsed));
    C = await h.cur();
    const before = shownOf(C).length;
    await h.run(Math.max(0, it.at + 350 - C.elapsed));
    C = await h.cur();
    if (before !== n || shownOf(C).length !== n + 1) res.stepsOk = false;
    const i = C.icons[n];
    if (i.x > 4 && i.y > 4 && i.x < 1362 && i.y < mapH - 4 && (await h.alphaAround(i.x, i.y, Math.max(2, i.size / 6))) < 200) res.drawnOk = false;
  }
  res.list = fmt(C);
  res.self = C.icons.some((i) => i.id === C.id);
  const ap = C.icons.filter((i) => i.kind === 'approach'), co = C.icons.filter((i) => i.kind === 'corner');
  const fc = C.icons.findIndex((i) => i.kind === 'corner');
  res.order = ap.every((i, n) => !n || i.d < ap[n - 1].d) && (fc < 0 || C.icons.slice(fc).every((i) => i.kind === 'corner'));
  res.corners = co.length;
  res.painted = (await h.paintedOnTarget(C.id)).filter((q) => q.a > 0).length;
  res.until = C.until;
  // 最後のアイコン（なければ開始）から2秒で次へ
  await h.run(Math.max(0, C.until - 100 - C.elapsed));
  const A = await h.cur();
  await h.run(200);
  const B = await h.hints();
  res.endOk = A && A.id === res.id && A.pass === res.pass && B.current && (B.current.id !== res.id || B.current.pass !== res.pass) && B.current.elapsed < 150;
  res.next = B.current;
  return res;
}

(async () => {
  const browser = await chromium.launch();

  // ================= A =================
  console.log('\n[A] 自動で始まる・順番とペース（前半 L1）');
  {
    const h = await open(browser, { level: 1 });
    await h.start(1);
    let H = await h.hints();
    const order = H.tray.map((x) => x.id);
    check(H.current && H.current.id === order[0] && H.current.pass === 1 && shownOf(H.current).length === 0, `何もしなくても、回の始めに左端のピース（${nm(order[0])}）の提示が始まる（まだアイコンは出ていない）`);
    check(H.current.cfg.start === 1000 && H.current.cfg.step === 1500 && H.current.cfg.hold === 2000 && H.current.surround, '前半: 固定ペース（1秒・1.5秒ごと・2秒）で、1巡目から囲みまで行く');
    const rows = [];
    for (let k = 0; k < order.length + 1; k++) {
      const r = await watchOne(h);
      rows.push(r);
      if (k === 0) await h.page.screenshot({ path: path.join(outDir, 'hint_L1_auto_first.png') });
    }
    console.log('       ' + rows.map((r) => `${nm(r.id).replace(/[都道府県]$/, '')}#${r.pass}(${r.n})`).join(' → '));
    check(rows.slice(0, order.length).map((r) => r.id).join() === order.join() && rows[order.length].id === order[0] && rows[order.length].pass === 2,
      `トレイの左端から右へ1ピースずつ、右端（${nm(order[order.length - 1])}）の次は左端（${nm(order[0])}、2巡目）に戻る`);
    check(rows.every((r) => r.stepsOk), 'どのピースも 1秒で1つ目、そのあと1.5秒ごとに1つずつ増える');
    check(rows.every((r) => r.endOk), '最後のアイコンから2秒見せて消し、次のピースの提示へ移る');
    check(rows.every((r) => r.surround && r.corners >= 1), `前半は毎回4隅の囲みまで行く（4隅 ${rows.map((r) => r.corners).join(',')} 個）`);
    check(rows.every((r) => r.order), '出す順は 近づき（遠い県 → 近い県）→ 4隅');
    check(rows.every((r) => r.drawnOk), '出たアイコンは #fx に描かれている');
    check(rows.every((r) => !r.self && r.painted === 0), '正解の県のアイコンは出ず、正解の県の内側にアイコンの画素がない');
    const durs = rows.map((r) => r.until / 1000);
    check(rows.every((r) => r.until === PACE.start + (r.n - 1) * PACE.step + PACE.hold), `1ピース分の長さ ${[...new Set(durs)].join('・')} 秒（= 1 + 1.5 ×（数 − 1）+ 2）`);
    // 次の提示の1つ目は、前の提示が消えてから1秒
    const C = await h.cur();
    await h.run(900 - C.elapsed);
    const c1 = shownOf(await h.cur()).length;
    await h.run(350);
    check(c1 === 0 && shownOf(await h.cur()).length === 1, '前のピースのアイコンが消えてから1秒で、次のピースの1つ目が出る');
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  // ================= B =================
  console.log('\n[B] 囲みまで行く巡（中盤 L50・後半 L80）');
  for (const [level, from] of [[50, 2], [80, 3]]) {
    const h = await open(browser, { level });
    await h.start(level);
    let H = await h.hints();
    const order = H.tray.map((x) => x.id), cfg = H.current.cfg;
    check(cfg.surroundFrom === from && cfg.start === 1000 && cfg.step === 1500 && cfg.hold === 2000,
      `L${level}（${cfg.band}）: ペースは前半と同じ固定、囲みまで行くのは ${from} 巡目から（トレイ ${order.length} 個、近づき ${cfg.approach} 個）`);
    const rows = [];
    // 囲みまで行く巡の最初の1ピースを見るまで
    for (let guard = 0; guard < order.length * from + 1; guard++) {
      const r = await watchOne(h);
      rows.push(r);
      if (r.pass === from) break;
    }
    const stop = rows.filter((r) => r.pass < from), sur = rows.filter((r) => r.pass >= from);
    console.log('       ' + rows.map((r) => `${nm(r.id).replace(/[都道府県]$/, '')}#${r.pass}${r.surround ? '囲' : ''}(${r.n})`).join(' → '));
    check(stop.length === order.length * (from - 1) && stop.every((r) => !r.surround && r.corners === 0 && r.n <= cfg.approach && r.n >= 1),
      `L${level}: ${from - 1} 巡目までは近づき（最大 ${cfg.approach} 個）だけで止め、4隅（正解に接する県）は出さない（${stop.length} 回）`);
    check(stop.every((r) => r.endOk && r.stepsOk && r.until === PACE.start + (r.n - 1) * PACE.step + PACE.hold), `L${level}: 止める巡も最後のアイコンから2秒で次へ（${[...new Set(stop.map((r) => r.until / 1000))].join('・')} 秒）`);
    check(sur.length === 1 && sur[0].surround && sur[0].corners >= 1 && sur[0].id === order[0] && sur[0].stepsOk && sur[0].endOk,
      `L${level}: ${from} 巡目（${nm(order[0])}）で4隅の囲みまで行く: ${sur[0] && sur[0].list}`);
    check(rows.every((r) => r.drawnOk && !r.self && r.painted === 0 && r.order), `L${level}: どの提示も描かれていて、正解の県には重ならない`);
    if (level === 80) await h.page.screenshot({ path: path.join(outDir, 'hint_L80_pass3.png') });
    check(h.errors.length === 0, `L${level}: ページエラーなし`);
    await h.context.close();
  }

  // ================= C =================
  console.log('\n[C] ピースを持っても止めず切り替えない（L1・自動ズーム）');
  {
    const h = await open(browser, { level: 1 });
    // 左端のピースのアイコンが5つ以上の回にする（北海道など3つだと 6秒で終わり、下の操作の途中で次へ移ってしまう）
    let tray, C;
    for (let k = 0; k < 20; k++) {
      tray = await h.start(1);
      C = await h.cur();
      if (C.icons.length >= 5) break;
    }
    await h.run(PACE.start + PACE.step + 350 - C.elapsed); // 左端のピースの提示で2つ出たところ
    C = await h.cur();
    const A = C.id, other = tray.find((p) => p.id !== A);
    check(A === tray[0].id && shownOf(C).length === 2, `左端（${nm(A)}）の提示中、${(C.elapsed / 1000).toFixed(1)}秒で2つ`);
    await h.hold(other); // 別のピースを持つ（自動ズームで寄る）
    C = await h.cur();
    check(C.id === A && C.pass === 1 && shownOf(C).length === 2, `別のピース（${nm(other.id)}）を持っても、${nm(A)} の提示のまま止まらない`);
    await h.run(PACE.start + 2 * PACE.step + 350 - C.elapsed);
    C = await h.cur();
    check(C.id === A && shownOf(C).length === 3, '持っている間も同じ時刻で増える（4.35秒で3つ目）');
    const big = C.icons.filter((i) => i.shown && i.size > i.px + 0.01);
    check(big.length === 0, `自動ズームで寄っていても、アイコンは置いたときの大きさ（${C.icons.map((i) => Math.round(i.px)).join('/')}px）より大きくしない`);
    await h.page.screenshot({ path: path.join(outDir, 'hint_L1_hold_other.png') });
    await h.release();
    C = await h.cur();
    check(C.id === A && shownOf(C).length === 3 && !C.ended, '離しても消えず、同じ提示が続く');
    // 提示中のピースそのものを持つ
    tray = await h.trayReady();
    await h.hold(tray.find((p) => p.id === A));
    C = await h.cur();
    check(C.id === A && !C.ended, `提示中のピース（${nm(A)}）を持っても、そのまま続く`);
    await h.release();
    // タップ
    tray = await h.trayReady();
    const before = await h.cur();
    await h.page.mouse.click(tray[2].x, tray[2].y);
    await h.run(300);
    C = await h.cur();
    check(C.id === before.id && C.pass === before.pass && !C.ended, 'タップしても変わらない');
    // 最後まで行って次へ（持っていた・離したことで遅れない）
    const r = await watchOne(h);
    check(r.id === A && r.endOk && r.next && r.next.id === tray[1].id, `${nm(A)} の提示は予定どおり ${(r.until / 1000)} 秒で終わり、右隣（${nm(tray[1].id)}）へ`);
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  // ================= D =================
  console.log('\n[D] はまったとき・配り直し（L1）');
  {
    const h = await open(browser, { level: 1 });
    let tray = await h.start(1);
    const order = tray.map((p) => p.id);
    let C = await h.cur();
    await h.run(4500 - C.elapsed);
    C = await h.cur();
    // ほかのピース（左から3つ目）をはめる → 続ける
    await h.hold(tray[2]);
    await h.placeHeld(tray[2].id);
    let D = await h.cur();
    check((await h.api(() => PrefPuzzle.status().placed)) === 1 && D.id === C.id && D.pass === C.pass && !D.ended, `ほかのピース（${nm(order[2])}）がはまっても、${nm(C.id)} の提示は続く`);
    // 提示中のピース（左端）をはめる → 打ち切って次へ（右隣）
    tray = await h.trayReady();
    await h.hold(tray.find((p) => p.id === order[0]));
    await h.placeHeld(order[0]);
    let H = await h.hints();
    check(H.current && H.current.id === order[1] && H.current.pass === 1 && H.current.elapsed < 1000 && shownOf(H.current).length === 0,
      `提示中のピース（${nm(order[0])}）がはまると打ち切り、右隣（${nm(order[1])}）の提示へ（${(H.current.elapsed / 1000).toFixed(2)}秒）`);
    await h.run(PACE.start - H.current.elapsed + 350);
    check(shownOf(await h.cur()).length === 1, '次のピースは1秒で1つ目');
    // 次の提示（order[1]）を見届けると、はまった左から3つ目をとばして order[3] へ
    const r = await watchOne(h);
    check(r.id === order[1] && r.next && r.next.id === order[3], `はまったピースはとばす（${nm(order[1])} の次は ${nm(order[3])}）`);
    // 残りを全部はめる → 配り直し → 左端から
    tray = await h.trayReady();
    for (const p of tray) {
      const q = (await h.trayReady()).find((x) => x.id === p.id);
      await h.hold(q);
      await h.placeHeld(p.id);
    }
    await h.run(400);
    H = await h.hints();
    const newOrder = H.tray.map((x) => x.id);
    check(newOrder.length === 8 && !newOrder.some((id) => order.includes(id)) && H.current && H.current.id === newOrder[0] && H.current.pass === 1 && H.current.elapsed < 1000,
      `トレイが空になって新しいピースが配られると、左端（${nm(newOrder[0])}）から数え直す`);
    // 途中で別の回を始める → 左端から1巡目
    await h.run(20000);
    tray = await h.start(1);
    H = await h.hints();
    check(H.current && H.current.id === tray[0].id && H.current.pass === 1 && Object.keys(H.passes).length === 1, '新しい回を始めると左端から、巡の数も数え直す');
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  // ================= E =================
  console.log('\n[E] 全47県（L1）: 囲みまで出るのを待ってから、そのピースをはめる');
  {
    const h = await open(browser, { level: 1 });
    await h.start(1);
    const rows = [], sizes = [];
    let guard = 0;
    while (guard++ < 80) {
      if (await h.api(() => PrefPuzzle.status().done)) break;
      let C = await h.cur();
      if (!C) { await h.run(500); continue; }
      const last = Math.max(...C.icons.map((i) => i.at), 0);
      await h.run(last + 400 - C.elapsed);
      C = await h.cur();
      const shown = shownOf(C);
      const painted = (await h.paintedOnTarget(C.id)).filter((q) => q.a > 0).length;
      const mapH = (await h.layout()).mapH;
      let undrawn = 0;
      for (const i of shown) {
        if (i.x < 4 || i.y < 4 || i.x > 1362 || i.y > mapH - 4) continue;
        if ((await h.alphaAround(i.x, i.y, Math.max(2, i.size / 6))) < 200) undrawn++;
      }
      shown.forEach((i) => sizes.push(i.size));
      const id = C.id;
      const q = (await h.trayReady()).find((x) => x.id === id);
      await h.hold(q);
      await h.placeHeld(id);
      const H = await h.hints(), done = await h.api(() => PrefPuzzle.status().done);
      rows.push({ id, n: shown.length, corners: shown.filter((i) => i.kind === 'corner').length, self: shown.some((i) => i.id === id), painted, undrawn,
        cut: done ? !H.current : !!(H.current && H.current.id !== id), list: fmt(C) });
    }
    const st = await h.api(() => PrefPuzzle.status());
    check(rows.length === 47 && new Set(rows.map((r) => r.id)).size === 47 && st.done, `47県すべての提示を確かめて、はめた（はまった ${st.placed}）`);
    check(rows.every((r) => !r.self), '正解の県のアイコンは1度も出ない');
    const bad = rows.filter((r) => r.painted > 0);
    check(bad.length === 0, '正解の県の内側にアイコンの画素がない（47県とも）' + (bad.length ? ': ' + bad.map((r) => nm(r.id) + ' ' + r.painted).join(', ') : ''));
    check(rows.every((r) => r.undrawn === 0), '出たアイコンはどれも描かれている');
    check(rows.every((r) => r.cut), 'はめると、そのピースの提示は打ち切って次へ（完成したら提示は終わり）');
    const few = rows.filter((r) => r.corners < 4);
    console.log(`       4隅が4つそろわない県（まわりが海など）: ${few.map((r) => nm(r.id) + r.corners).join(' ')}`);
    check(rows.every((r) => r.corners >= 1), 'どの県でも4隅のアイコンが1つ以上出る');
    rows.slice(0, 5).forEach((r) => console.log(`       ${nm(r.id)}: ${r.list}`));
    const mn = Math.min(...sizes), mx = Math.max(...sizes);
    check(mn >= 34 - 0.01 && mx <= 64 + 0.01, `全体表示: ${sizes.length} 個の大きさは ${mn.toFixed(0)}〜${mx.toFixed(0)}px（小さい県は下限 34px で少しはみ出す）`);
    await h.run(3000);
    check(!(await h.cur()) && !(await h.hints()).auto, '完成したら提示は止まる');
    check(h.errors.length === 0, 'ページエラーなし ' + h.errors.join(' / '));
    await h.context.close();
  }

  // ================= F =================
  console.log('\n[F] 音声・ひらがなの OFF／大きさ／固定UI');
  {
    const res = [];
    for (const off of [false, true]) {
      const h = await open(browser, { level: 20 });
      const tray = await h.start(20);
      if (off) {
        await h.page.click('#voice-toggle');
        await h.page.click('#kana-toggle');
        await h.run(50);
      }
      const st = await h.api(() => ({ voice: PrefVoice.isEnabled(), kana: PrefKana.isEnabled() }));
      const C0 = await h.cur();
      await h.run(8600 - C0.elapsed); // 6つ目（1 + 5 × 1.5 = 8.5秒）が出たところ。5つ以下ならまだ2秒見せている途中
      const C = await h.cur();
      res.push({ off, st, id: C.id, left: tray[0].id, n: shownOf(C).length, all: C.icons.length, sizes: C.icons.map((i) => i.size) });
      if (!off) {
        await h.page.screenshot({ path: path.join(outDir, 'hint_L20_auto_9s.png') });
        const ui = await h.api(() => ({ buttons: Array.from(document.querySelectorAll('button')).map((b) => b.id), text: document.body.innerText.replace(/\s+/g, '') }));
        check(ui.buttons.join() === 'voice-toggle,kana-toggle,level-toggle' && ui.text === 'あLv20', `アイコンが出ていても固定UIは音声・ひらがな・レベルのボタンの3個のまま（${ui.buttons.join(', ')}）`);
      }
      check(h.errors.length === 0, `ページエラーなし（${off ? 'OFF' : 'ON'}）`);
      await h.context.close();
    }
    check(!res[1].st.voice && !res[1].st.kana && res[0].st.voice && res[0].st.kana, '音声とひらがなのボタンで OFF にした');
    check(res.every((r) => r.n === r.all && r.n > 0 && r.id === r.left), `音声・ひらがなが ON でも OFF でも、8.6秒で左端のピースのアイコンが全部出ている（ON ${res[0].n}/${res[0].all}、OFF ${res[1].n}/${res[1].all}）`);
    check(res.every((r) => r.sizes.every((x) => x >= 34 - 0.01 && x <= 64 + 0.01)), `大きさは 34〜64px（${res[0].sizes.map(Math.round).join(' ')}）`);
  }

  await browser.close();
  console.log(`\nスクリーンショット: ${outDir}`);
  if (failures) { console.log(`NG: ${failures} 件`); process.exit(1); }
  console.log('OK: お助けアイコンの E2E テストがすべて通りました');
})().catch((e) => { console.error(e); process.exit(1); });
