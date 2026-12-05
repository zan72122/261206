// ブラウザで実際にドラッグして全47県をはめる E2E テスト（Playwright + Chromium）
//
//   node tools/e2e.cjs [スクリーンショットの出力先]
//
// Playwright が必要（npm i -D playwright && npx playwright install chromium）。
// iPad 横画面（1366×1024、Retina）相当で index.html を file:// で直接開き、次を確認する。
// 基本の遊びを確かめるため、易化の入らないレベル 70（トレイ4県・ヒントなし・境界線あり。BRIEF3 の難易度で
// ズーム・光・まとめ・数の易化を外し終え、境界線はまだ常に見えている）を保存した状態で開く
// （難易度ごとの確認は tools/e2e-level.cjs）:
//   - 外部リソースへのアクセスがない／コンソールエラーがない／画面の文字は「あ」とレベルの数字だけ（県名のひらがなは tools/e2e-kana.cjs）
//   - 固定UIは音声ON/OFF・ひらがなON/OFF・レベルのボタン3個だけ／ページを開いただけでは音を出さない（場面ごとの音声は tools/e2e-voice.cjs）
//   - トレイは 4県ずつ（最後は3県）、順番は毎回ランダム
//   - 違う場所・トレイ上で離すとトレイに戻る、隣の県の位置でもはまらない
//   - ピースを持っている間は地図が動かない（ドラッグ・ホイール・2本目の指）
//   - 地図のパン（マウス・指）、ホイールとピンチでの拡大縮小
//   - 全47県を、マウス／指（タッチ）／拡大した状態など操作を変えながら実際のドラッグではめられる
//   - 完成で紙吹雪が一度だけ出て、終わったあとも地図が見えている
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const outDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'pref-puzzle-e2e-'));
fs.mkdirSync(outDir, { recursive: true });
const url = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
const root = pathToFileURL(path.join(__dirname, '..')).href;

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg);
  else { failures++; console.log('  NG   ' + msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LEVEL = 70;

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1366, height: 1024 }, deviceScaleFactor: 2, hasTouch: true });
  await context.addInitScript((lv) => { localStorage.setItem('pref-puzzle-level', String(lv)); }, LEVEL);
  // 音を出す API が使われたら記録する（ページを開いただけでは 0 のはず）
  await context.addInitScript(() => {
    window.__soundCalls = 0;
    const mark = () => { window.__soundCalls++; };
    for (const k of ['AudioContext', 'webkitAudioContext', 'Audio']) {
      const Orig = window[k];
      if (Orig) window[k] = new Proxy(Orig, { construct(t, a) { mark(); return new t(...a); } });
    }
    if (window.speechSynthesis) window.speechSynthesis.speak = mark;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { mark(); return play.apply(this, arguments); };
  });

  const page = await context.newPage();
  const consoleErrors = [];
  const outside = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push(e.message));
  page.on('request', (r) => { if (!r.url().startsWith(root) && !r.url().startsWith('data:')) outside.push(r.url()); });
  const cdp = await context.newCDPSession(page);

  const api = (fn, arg) => page.evaluate(fn, arg);
  const status = () => api(() => PrefPuzzle.status());
  const view = () => api(() => PrefPuzzle.debug.view());
  const target = (id) => api((i) => PrefPuzzle.debug.target(i), id);
  const lay = () => api(() => PrefPuzzle.debug.layout());
  async function waitIdle() {
    await page.waitForFunction(() => PrefPuzzle.debug.isIdle(), null, { timeout: 5000 });
    await sleep(30);
  }
  async function trayReady() {
    await page.waitForFunction(() => PrefPuzzle.debug.isIdle() && PrefPuzzle.debug.trayPieces().every((p) => p.state !== 'tray' || p.ready), null, { timeout: 5000 });
    return (await api(() => PrefPuzzle.debug.trayPieces())).filter((p) => p.state === 'tray');
  }
  async function mouseDrag(from, to, steps = 12) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps });
    await sleep(170); // 持ち上げアニメーションが終わってから離す
    await page.mouse.up();
  }
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: p.id ?? i + 1 })) });
  async function touchDrag(from, to, steps = 12) {
    await touch('touchStart', [{ x: from.x, y: from.y, id: 1 }]);
    for (let i = 1; i <= steps; i++) {
      await touch('touchMove', [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps, id: 1 }]);
      await sleep(16);
    }
    await sleep(170);
    await touch('touchEnd', []);
  }
  async function pinch(cx, cy, d0, d1, steps = 10) {
    const pts = (d) => [{ x: cx - d / 2, y: cy, id: 1 }, { x: cx + d / 2, y: cy, id: 2 }];
    await touch('touchStart', pts(d0));
    for (let i = 1; i <= steps; i++) { await touch('touchMove', pts(d0 + ((d1 - d0) * i) / steps)); await sleep(16); }
    await touch('touchEnd', []);
  }
  async function zoomWheel(x, y, clicks) {
    await page.mouse.move(x, y);
    const s0 = (await view()).s;
    for (let i = 0; i < Math.abs(clicks); i++) { await page.mouse.wheel(0, clicks > 0 ? -100 : 100); await sleep(20); }
    // mouse.wheel はイベントの処理を待たないので、倍率が変わり終わるまで待つ
    let prev = NaN;
    for (let i = 0; i < 40; i++) {
      await sleep(25);
      const s = (await view()).s;
      if (s !== s0 && s === prev) break;
      prev = s;
    }
  }

  console.log('url: ' + url);
  await page.goto(url);
  await api(() => PrefPuzzle.ready);
  const order1 = (await status()).order;

  console.log('\n[画面と素材]');
  const self = await api(() => { const r = PrefPuzzle.selfTest(); return { ok: r.ok, errors: r.errors, count: r.count, minTol: Math.min(...r.rows.map((x) => x.tolPxAtFit)) }; });
  check(self.ok && self.count === 47, `selfTest: 47県のデータ・判定・全体表示での正解位置 OK（全体表示での最小許容 ${self.minTol}px）` + (self.ok ? '' : ' ' + self.errors.join('; ')));
  check((await api(() => document.body.innerText.replace(/\s+/g, ''))) === 'あLv' + LEVEL && (await status()).level === LEVEL, `画面の文字は「あ」ボタンとレベルの数字（Lv${LEVEL}）だけ（県名のひらがなはピースを持つまで出ない）`);
  check((await api(() => document.querySelectorAll('img,audio,video,input,iframe').length)) === 0, '画像・音声・入力要素がない');
  check((await api(() => Array.from(document.querySelectorAll('button')).map((b) => b.id).join())) === 'voice-toggle,kana-toggle,level-toggle', '固定UIは音声ON/OFF・ひらがなON/OFF・レベルのボタン3個だけ');
  check((await api(() => window.__soundCalls)) === 0, 'ページを開いただけでは音を出さない');
  check(new Set(order1).size === 47 && order1.length === 47, '出題順は47県を1回ずつ');
  let tray = await trayReady();
  check(tray.length === 4, 'トレイに4県');
  await page.screenshot({ path: path.join(outDir, '01-start.png') });

  console.log('\n[戻る・はまらない]');
  {
    const p = tray[0];
    const own = await target(p.id);
    // 正解位置から最も遠い（ただし地図内の）別の県の位置
    const others = await api((id) => PrefPuzzle.status().order.filter((x) => x !== id).map((x) => ({ id: x, ...PrefPuzzle.debug.target(x) })), p.id);
    const far = others.filter((o) => o.inMap).sort((a, b) => Math.hypot(b.x - own.x, b.y - own.y) - Math.hypot(a.x - own.x, a.y - own.y))[0];
    await mouseDrag(p, far);
    await waitIdle();
    let st = await status();
    check(st.placed === 0 && st.tray.includes(p.id), '遠い別の県の位置で離すとトレイに戻る');
    const near = others.sort((a, b) => Math.hypot(a.x - own.x, a.y - own.y) - Math.hypot(b.x - own.x, b.y - own.y))[0];
    await mouseDrag(p, near);
    await waitIdle();
    st = await status();
    check(st.placed === 0 && st.tray.includes(p.id), `いちばん近い県（id ${near.id}）の位置で離してもはまらない`);
    await mouseDrag(p, { x: (await lay()).W / 2, y: (await lay()).trayTop + 60 });
    await waitIdle();
    st = await status();
    check(st.placed === 0 && (await api(() => PrefPuzzle.debug.trayPieces()))[0].state === 'tray', 'トレイの上で離すとトレイに戻る');
    // 許容距離を少し超えた位置
    await mouseDrag(p, { x: own.x + own.tolPx + 3, y: own.y });
    await waitIdle();
    check((await status()).placed === 0, `許容距離（${own.tolPx.toFixed(1)}px）を超えるとはまらない`);
  }

  console.log('\n[地図の操作]');
  {
    const v0 = await view();
    await mouseDrag({ x: 150, y: 150 }, { x: 260, y: 210 }, 6);
    const v1 = await view();
    check(Math.abs(v1.tx - v0.tx - 110) < 1 && Math.abs(v1.ty - v0.ty - 60) < 1, 'マウスで地図をパン');
    await touchDrag({ x: 260, y: 210 }, { x: 150, y: 150 }, 6);
    const v2 = await view();
    check(Math.abs(v2.tx - v0.tx) < 1 && Math.abs(v2.ty - v0.ty) < 1, '指で地図をパン');
    await zoomWheel(700, 400, 4);
    const v3 = await view();
    check(v3.s > v2.s * 1.25, `ホイールで拡大（${(v3.s / v2.s).toFixed(2)}倍）`);
    await zoomWheel(700, 400, -4);
    check(Math.abs((await view()).s / v2.s - 1) < 0.02, 'ホイールで縮小');
    // ピンチ中は描き直さず transform で動かし、指を離したらくっきり描き直す
    const half = (pts) => touch('touchMove', pts);
    await touch('touchStart', [{ x: 640, y: 400, id: 1 }, { x: 760, y: 400, id: 2 }]);
    for (let i = 1; i <= 6; i++) { await half([{ x: 640 - i * 20, y: 400, id: 1 }, { x: 760 + i * 20, y: 400, id: 2 }]); await sleep(16); }
    const mid = await api(() => PrefPuzzle.debug.mapState());
    check(!mid.current && /scale/.test(mid.transform), `ピンチ中は地図を transform で動かす（${mid.transform.slice(0, 40)}…）`);
    await touch('touchEnd', []);
    await sleep(80);
    const v4 = await view();
    check(v4.s > v2.s * 1.9, `ピンチで拡大（${(v4.s / v2.s).toFixed(2)}倍）`);
    const after = await api(() => PrefPuzzle.debug.mapState());
    check(after.current && after.transform === '', '指を離すと地図をその倍率でくっきり描き直す');
    await pinch(700, 400, 360, 120);
    await pinch(700, 400, 360, 120);
    const v5 = await view();
    check(v5.s < v4.s / 2.5, 'ピンチで縮小');
    await api(() => PrefPuzzle.debug.fit());

    // ピースを持っている間は地図が動かない
    tray = await trayReady();
    const p = tray[0];
    const tp = await target(p.id);
    const fx = tp.x < 683 ? 1150 : 220; // 正解位置から遠い場所で操作する
    const vb = await view();
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(fx, 300, { steps: 5 });
    await page.mouse.wheel(0, -300);
    await sleep(50);
    await page.mouse.move(fx + 20, 320, { steps: 3 });
    await page.mouse.up();
    await waitIdle();
    const va = await view();
    check(va.s === vb.s && va.tx === vb.tx && va.ty === vb.ty, 'ピースを持っている間はホイール・ドラッグで地図が動かない');
    // 指でピースを持ち、2本目の指で地図を動かそうとする
    await touch('touchStart', [{ x: p.x, y: p.y, id: 1 }]);
    await touch('touchMove', [{ x: fx, y: 300, id: 1 }]);
    await touch('touchStart', [{ x: fx, y: 300, id: 1 }, { x: 683, y: 200, id: 2 }]);
    await touch('touchMove', [{ x: fx + 20, y: 320, id: 1 }, { x: 783, y: 300, id: 2 }]);
    await touch('touchEnd', []);
    await waitIdle();
    const vc = await view();
    check(vc.s === vb.s && vc.tx === vb.tx && vc.ty === vb.ty, 'ピースを持っている間は2本目の指でも地図が動かない');
    check((await status()).placed === 0, 'ここまで1県もはまっていない');
  }

  console.log('\n[全47県をドラッグではめる]');
  const modes = ['mouse', 'touch', 'mouse-zoomed', 'touch-pinched'];
  const batchSizes = [];
  const placedBy = {};
  let lastDealt = -1;
  let shotHolding = false;
  while (!(await status()).done) {
    tray = await trayReady();
    const st = await status();
    if (st.dealt !== lastDealt) { batchSizes.push(tray.length); lastDealt = st.dealt; }
    const mode = modes[(batchSizes.length - 1) % modes.length];
    const p = tray[0];
    let t = await target(p.id);
    if (mode === 'mouse-zoomed') {
      await zoomWheel(t.x, t.y, 4); // 正解位置のまわりを拡大してから運ぶ
      t = await target(p.id);
    } else if (mode === 'touch-pinched') {
      await pinch(Math.min(Math.max(t.x, 200), 1166), Math.min(Math.max(t.y, 150), 650), 150, 330);
      t = await target(p.id);
    }
    if (!t.inMap || t.y > (await lay()).mapH - 10) { await api(() => PrefPuzzle.debug.fit()); t = await target(p.id); }
    const before = st.placed;
    if (mode.startsWith('touch')) {
      // 指で持つとピースは TOUCH_LIFT だけ上に浮くので、そのぶん下で離す
      const lift = await api(() => PrefPuzzle.debug.touchLift);
      await touchDrag(p, { x: t.x, y: t.y + lift });
    } else if (!shotHolding) {
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      await page.mouse.move(t.x + 30, t.y + 25, { steps: 10 });
      await sleep(200);
      await page.screenshot({ path: path.join(outDir, '02-holding.png') });
      await page.mouse.move(t.x, t.y, { steps: 4 });
      await page.mouse.up();
      shotHolding = true;
    } else {
      await mouseDrag(p, t);
    }
    await waitIdle();
    const after = await status();
    const ok = after.placed === before + 1 && !after.tray.includes(p.id);
    placedBy[p.id] = ok ? mode : 'FAILED';
    if (!ok) { check(false, `id ${p.id} をはめられない（${mode}）`); break; }
    if (mode === 'mouse-zoomed' || mode === 'touch-pinched') await api(() => PrefPuzzle.debug.fit());
    if (after.placed === 24) await page.screenshot({ path: path.join(outDir, '03-half.png') });
  }
  const fin = await status();
  check(fin.placed === 47 && fin.done, `47/47 はまった（マウス ${Object.values(placedBy).filter((m) => m === 'mouse').length}・指 ${Object.values(placedBy).filter((m) => m === 'touch').length}・拡大して ${Object.values(placedBy).filter((m) => m === 'mouse-zoomed').length}・ピンチ後に指で ${Object.values(placedBy).filter((m) => m === 'touch-pinched').length}）`);
  check(batchSizes.length === 12 && batchSizes.slice(0, 11).every((n) => n === 4) && batchSizes[11] === 3, `トレイは4県ずつ、最後は3県（${batchSizes.join(',')}）`);

  console.log('\n[完成]');
  check(await api(() => PrefPuzzle.debug.hasConfetti()), '紙吹雪が出る');
  await sleep(1300);
  await page.screenshot({ path: path.join(outDir, '04-confetti.png') });
  await page.waitForFunction(() => !PrefPuzzle.debug.hasConfetti(), null, { timeout: 15000 });
  await sleep(200);
  check(!(await api(() => PrefPuzzle.debug.hasConfetti())), '紙吹雪は一度で終わる');
  await page.screenshot({ path: path.join(outDir, '05-complete.png') });
  check((await api(() => PrefPuzzle.debug.mapState())).current, '完成後は全体表示に戻り、地図がくっきり描かれている');
  const vEnd = await view();
  await zoomWheel(700, 400, 2);
  check((await view()).s > vEnd.s, '完成後も地図を拡大して見られる');
  const endKana = await api(() => Object.assign(PrefKana.debug.state(), { name: PrefKana.name(PrefKana.debug.state().lastId) }));
  check((await api(() => document.body.innerText.replace(/\s+/g, ''))) === endKana.text + 'あLv' + (LEVEL + 1) && endKana.visible && endKana.text === endKana.name,
    `完成後の文字は最後にはめた県のひらがな（${endKana.text}）・「あ」・次のレベルの数字（Lv${LEVEL + 1}）だけ`);

  console.log('\n[その他]');
  await page.reload();
  await api(() => PrefPuzzle.ready);
  const order2 = (await status()).order;
  check(order2.join() !== order1.join(), '読み込み直すと出題順が変わる（ランダム）');
  const bench = await api(() => PrefPuzzle.debug.benchmark(30));
  console.log(`  info 描画時間（このマシンのヘッドレス Chromium、GPUなし・DPR2）: パン/ピンチ中 ${bench.mapMove.toFixed(2)}ms/フレーム、ピースを動かす ${bench.piece.toFixed(2)}ms/フレーム、地図の描き直し ${bench.mapFull.toFixed(2)}ms/回（指を止めた/離したときのみ）`);
  check(consoleErrors.length === 0, 'コンソールエラーなし' + (consoleErrors.length ? ': ' + consoleErrors.join(' | ') : ''));
  check(outside.length === 0, '外部リソースへのアクセスなし' + (outside.length ? ': ' + outside.join(' ') : ''));

  await browser.close();
  console.log(`\nスクリーンショット: ${outDir}`);
  console.log(failures ? `NG: ${failures} 件` : 'OK: すべて合格');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
