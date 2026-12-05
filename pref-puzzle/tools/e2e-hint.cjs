// お助けアイコン（BRIEF5）の E2E テスト（Playwright + Chromium、iPad 横 1366×1024 相当、file://）
//
//   node tools/e2e-hint.cjs [スクリーンショットの出力先]
//
// ページの時計を Playwright の clock で早送りして、実際にピースをドラッグしたまま待つ。
//   [A] レベル帯ごとの出方（付録）: 前半 L1（自動ズーム）・L30（光）は 2秒から2秒ごと、12秒で4隅／中盤 L50 は 8秒から3秒ごと、
//       4隅は23秒から、32秒でそろう／後半 L99 は 15秒から4秒ごと、近づきの後は60秒まで止まり、正解に接する県は60秒まで出ない。
//       出す順は遠い県 → 近い県 → 4隅。アイコンは決まった時刻に1つずつ増え、実際に #fx に描かれている
//   [B] 全47県（L1 = 自動ズーム、L50 = 全体表示）: ドラッグしたまま全部出るまで待ち、正解の県の内側にはアイコンの画素がない・
//       正解の県のアイコンは出ない・出たアイコンは描かれている。そのまま正解の位置ではめると消える
//   [C] 消えるとき: 離す（トレイに戻る）・はめる・持ち直す（別のピースを持つと最初から）・レベルの表を開く で消える。
//       タップ（動かさずに離す）では出ない
//   [D] 音声 OFF でもアイコンは同じように出る
//   [E] 大きさ: 34〜64px。自動ズームでは県の大きさに合わせて変わり、全体表示では下限
//   [F] 固定UIは音声・ひらがな（BRIEF6）・レベルのボタンの3個のまま。ページエラーなし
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

const shownIds = (H) => (H ? H.icons.filter((i) => i.shown).map((i) => i.id) : []);
const fmt = (H) => (H ? H.icons.filter((i) => i.shown).map((i) => (i.kind === 'corner' ? i.dir + ':' : '') + nm(i.id).replace(/[都道府県]$/, '')).join(' ') : '-');

// 時刻 ms（持ってから）ちょうどの前後で、出ているアイコンの数を確かめる
async function countAt(h, t0, ms) {
  const H0 = await h.hints();
  await h.run(Math.max(0, t0 + ms - H0.elapsed));
  return h.hints();
}

// レベル帯の出方
async function bandTest(browser, level, shotName) {
  const h = await open(browser, { level });
  const tray = await h.start(level);
  const p = tray[0];
  await h.hold(p);
  let H = await h.hints();
  check(H && H.id === p.id && H.icons.every((i) => !i.shown), `L${level} ${nm(p.id)} を持った: アイコンの予定 ${H ? H.icons.length : 0} 個、まだ出ていない`);
  const cfg = H.cfg, list = H.icons;
  const ap = list.filter((i) => i.kind === 'approach'), co = list.filter((i) => i.kind === 'corner');
  const first = Math.max(cfg.start + cfg.approach * cfg.step, cfg.cornerAt), surround = first + 3 * cfg.step;
  const cornerAt = (n) => first + (4 - co.length + n) * cfg.step; // 隅が3つ以下なら後ろから詰める
  check(!list.some((i) => i.id === p.id), `L${level}: 正解の県（${nm(p.id)}）のアイコンは予定にない`);
  check(ap.every((i, n) => i.at === cfg.start + i.slot * cfg.step && (!n || i.d < ap[n - 1].d)), `L${level}: 近づき ${ap.length} 個は ${cfg.start / 1000}秒から ${cfg.step / 1000}秒ごと、正解から遠い県 → 近い県の順（${ap.map((i) => nm(i.id) + ' ' + i.d.toFixed(2)).join(' > ')}）`);
  check(co.length >= 1 && co.every((i, n) => i.at === cornerAt(n)) && co[co.length - 1].at === surround, `L${level}: 4隅 ${co.length} 個（${co.map((i) => i.dir + ':' + nm(i.id)).join(' ')}）は ${first / 1000}〜${surround / 1000}秒の4つの枠に ${cfg.step / 1000}秒ごと、そろうのは ${surround / 1000}秒`);
  // 決まった時刻に1つずつ増える（時刻の 0.1 秒前にはまだ、0.35 秒後には出て描かれている）
  let stepsOk = true, drawnOk = true;
  const times = [...new Set(list.map((i) => i.at))].sort((a, b) => a - b);
  for (const at of times) {
    let X = await countAt(h, 0, at - 100);
    const before = shownIds(X).length;
    X = await countAt(h, 0, at + 350);
    const after = shownIds(X).length, now = list.filter((i) => i.at <= at).length;
    if (before !== now - 1 || after !== now) stepsOk = false;
    for (const i of X.icons.filter((q) => q.shown && q.at === at)) {
      const inMap = i.x > 4 && i.y > 4 && i.x < 1366 - 4 && i.y < (await h.layout()).mapH - 4;
      if (inMap && (await h.alphaAround(i.x, i.y, Math.max(2, i.size / 6))) < 200) drawnOk = false;
    }
  }
  check(stepsOk, `L${level}: アイコンは決まった時刻に1つずつ増える（${times.map((t) => t / 1000).join(', ')} 秒）`);
  check(drawnOk, `L${level}: 出たアイコンは #fx に描かれている`);
  H = await h.hints();
  check(shownIds(H).length === list.length, `L${level}: ${(H.elapsed / 1000).toFixed(1)}秒で全部出ている: ${fmt(H)}`);
  const painted = (await h.paintedOnTarget(p.id)).filter((q) => q.a > 0);
  check(painted.length === 0, `L${level}: 正解の県（${nm(p.id)}）の内側にアイコンの画素がない`);
  if (shotName) await h.page.screenshot({ path: path.join(outDir, shotName) });
  await h.release();
  check(!(await h.hints()), `L${level}: 離すと消える`);
  check(h.errors.length === 0, `L${level}: ページエラーなし ${h.errors.join(' / ')}`);
  await h.context.close();
  return { cfg, ap, co, surround, first, id: p.id };
}

(async () => {
  const browser = await chromium.launch();

  // ================= A =================
  console.log('\n[A] レベル帯ごとの出方（付録）');
  {
    const e1 = await bandTest(browser, 1, 'hint_L1_zoom_12s.png');
    check(e1.cfg.band === 'early' && e1.cfg.start === 2000 && e1.cfg.step === 2000 && e1.surround >= 10000 && e1.surround <= 14000, `前半 L1: 2秒から2秒ごと、4隅がそろうのは ${e1.surround / 1000}秒（10〜14秒）`);
    const e2 = await bandTest(browser, 30, 'hint_L30_full_12s.png');
    check(e2.cfg.band === 'early' && e2.surround >= 10000 && e2.surround <= 14000, `前半 L30（光と一緒）: 4隅がそろうのは ${e2.surround / 1000}秒`);
    const m = await bandTest(browser, 50, 'hint_L50_full_32s.png');
    check(m.cfg.band === 'mid' && m.cfg.start === 8000 && m.cfg.step === 3000 && m.first >= 20000 && m.surround >= 30000, `中盤 L50: 8秒から3秒ごと、4隅は ${m.first / 1000}秒から、そろうのは ${m.surround / 1000}秒（30秒以降）`);

    // 後半: 近づきの後は60秒まで止まる。正解に接する県は60秒まで出ない
    const h = await open(browser, { level: 99 });
    const tray = await h.start(99);
    const p = tray[0];
    await h.hold(p);
    let H = await h.hints();
    check(H.cfg.band === 'late' && H.cfg.start === 15000 && H.cfg.step === 4000, `後半 L99（${nm(p.id)}）: 15秒から4秒ごと`);
    H = await countAt(h, 0, 14900);
    check(shownIds(H).length === 0, `後半: 15秒まではアイコンが出ない`);
    H = await countAt(h, 0, 36000);
    const n36 = shownIds(H).length, k36 = H.icons.filter((i) => i.shown).map((i) => i.kind);
    await h.page.screenshot({ path: path.join(outDir, 'hint_L99_full_40s.png') });
    H = await countAt(h, 0, 59800);
    check(shownIds(H).length === n36 && k36.every((k) => k === 'approach') && n36 > 0, `後半: 36秒〜59.8秒は近づきの ${n36} 個のまま止まり、4隅（正解に接する県）は出ない: ${fmt(H)}`);
    const nearest = H.icons.filter((i) => i.shown).map((i) => i.d);
    check(nearest.every((d, n) => !n || d < nearest[n - 1]), `後半: 近づきは遠い → 近いの順（最後は正解に接していない県のうちいちばん近い県）`);
    const co = H.icons.filter((i) => i.kind === 'corner');
    check(co.length >= 1 && co.every((i, n) => i.at === 60000 + (4 - co.length + n) * 4000), `後半: 4隅 ${co.length} 個は 60〜72秒の4つの枠に（${co.map((i) => i.at / 1000).join(', ')} 秒）`);
    H = await countAt(h, 0, 71800);
    check(shownIds(H).length === H.icons.length - 1, `後半: 71.8秒ではまだ囲みが完成していない`);
    H = await countAt(h, 0, 72350);
    check(shownIds(H).length === H.icons.length, `後半: 72秒で4隅（${co.length}個）がそろう: ${fmt(H)}`);
    check((await h.paintedOnTarget(p.id)).every((q) => q.a === 0), `後半: 正解の県（${nm(p.id)}）の内側にアイコンの画素がない`);
    await h.page.screenshot({ path: path.join(outDir, 'hint_L99_full_73s.png') });
    await h.release();
    check(h.errors.length === 0, 'L99: ページエラーなし');
    await h.context.close();
  }

  // ================= B =================
  for (const level of [1, 50]) {
    console.log(`\n[B] 全47県（L${level}${level === 1 ? '・自動ズーム' : '・全体表示'}）: 全部出るまで持ってから、正解の位置ではめる`);
    const h = await open(browser, { level });
    await h.start(level);
    const rows = [], allSizes = [];
    let guard = 0;
    while (guard++ < 60) {
      const tray = await h.trayReady();
      if (!tray.length) break;
      const p = tray[0];
      await h.hold(p);
      let H = await h.hints();
      const last = Math.max(...H.icons.map((i) => i.at), 0);
      await h.run(last + 400 - H.elapsed);
      H = await h.hints();
      const shown = H.icons.filter((i) => i.shown);
      const painted = (await h.paintedOnTarget(p.id)).filter((q) => q.a > 0).length;
      let undrawn = 0;
      const mapH = (await h.layout()).mapH;
      for (const i of shown) {
        if (i.x < 4 || i.y < 4 || i.x > 1362 || i.y > mapH - 4) continue;
        if ((await h.alphaAround(i.x, i.y, Math.max(2, i.size / 6))) < 200) undrawn++;
      }
      const centers = shown.map((i) => [i.x, i.y]);
      await h.placeHeld(p.id);
      const after = await h.hints(), done = (await h.api(() => PrefPuzzle.status().done));
      let left = 0;
      if (!done) for (const [x, y] of centers) if (y < mapH - 4 && (await h.alphaAround(x, y, 2)) > 0) left++; // 完成したら #fx は紙吹雪
      shown.forEach((i) => allSizes.push(i.size));
      rows.push({ id: p.id, n: shown.length, corners: shown.filter((i) => i.kind === 'corner').length, self: shown.some((i) => i.id === p.id), painted, undrawn, after: !!after, left,
        placed: (await h.api(() => PrefPuzzle.status().placed)), list: fmt(H) });
    }
    const st = await h.api(() => PrefPuzzle.status());
    check(rows.length === 47 && new Set(rows.map((r) => r.id)).size === 47 && st.placed === 47, `47県すべてを持って確かめた（はまった ${st.placed}）`);
    check(rows.every((r) => !r.self), '正解の県のアイコンは1度も出ない');
    const bad = rows.filter((r) => r.painted > 0);
    check(bad.length === 0, '正解の県の内側にアイコンの画素がない（47県とも）' + (bad.length ? ': ' + bad.map((r) => nm(r.id) + ' ' + r.painted).join(', ') : ''));
    check(rows.every((r) => r.undrawn === 0), '出たアイコンはどれも描かれている');
    check(rows.every((r) => !r.after && r.left === 0), 'はめるとアイコンは消える（#fx にも残らない）');
    const few = rows.filter((r) => r.corners < 4);
    console.log(`       4隅が4つそろわない県（まわりが海など）: ${few.map((r) => nm(r.id) + r.corners).join(' ')}`);
    check(rows.every((r) => r.corners >= 1), 'どの県でも4隅のアイコンが1つ以上出る');
    const mn = Math.min(...allSizes), mx = Math.max(...allSizes);
    if (level === 1) check(mn >= 34 - 0.01 && mx <= 64 + 0.01 && mx - mn > 10, `自動ズーム: ${allSizes.length} 個の大きさは ${mn.toFixed(0)}〜${mx.toFixed(0)}px（県の大きさに合わせて変わり、上限64px・下限34px）`);
    else check(mn >= 34 - 0.01 && mx <= 64 + 0.01, `全体表示: ${allSizes.length} 個の大きさは ${mn.toFixed(0)}〜${mx.toFixed(0)}px（小さい県は下限 34px で少しはみ出す。北海道など大きい県は大きく）`);
    if (level === 1) rows.slice(0, 6).forEach((r) => console.log(`       ${nm(r.id)}: ${r.list}`));
    check(h.errors.length === 0, 'ページエラーなし ' + h.errors.join(' / '));
    await h.context.close();
  }

  // ================= C =================
  console.log('\n[C] 消えるとき／出ないとき');
  {
    const h = await open(browser, { level: 1 });
    let tray = await h.start(1);
    // タップ
    await h.page.mouse.move(tray[0].x, tray[0].y);
    await h.page.mouse.down();
    await h.run(200);
    await h.page.mouse.up();
    await h.run(5000);
    check(!(await h.hints()), 'タップ（動かさずに離す）ではアイコンを出さない');
    // 離す（トレイに戻る）
    tray = await h.trayReady();
    await h.hold(tray[0]);
    let H = await h.hints();
    const at2 = H.icons.map((i) => i.at).sort((a, b) => a - b)[1];
    await h.run(at2 + 400 - H.elapsed);
    H = await h.hints();
    const centers = H.icons.filter((i) => i.shown).map((i) => [i.x, i.y]);
    check(centers.length >= 2, `持って ${(H.elapsed / 1000).toFixed(1)}秒: ${centers.length} 個出ている`);
    await h.page.mouse.up();
    await h.run(80);
    H = await h.hints();
    check(!H || H.ended, '離すとすぐ消え始める');
    await h.run(300);
    let left = 0;
    for (const [x, y] of centers) if ((await h.alphaAround(x, y, 2)) > 0) left++;
    check(!(await h.hints()) && left === 0, '離して 0.4 秒で消えている（#fx にも残らない）');
    // 持ち直す: 別のピースを持つと、そのピースのアイコンが最初から
    tray = await h.trayReady();
    await h.hold(tray[0]);
    await h.run(6000);
    const A = await h.hints();
    await h.page.mouse.up();
    await h.run(400); // 前のピースがトレイに戻ってから
    await h.hold(tray[1]);
    const B = await h.hints();
    check(A && B && B.id === tray[1].id && B.id !== A.id && B.elapsed < 1000 && B.icons.every((i) => !i.shown), `持ち直すと前のアイコンは消え、${nm(tray[1].id)} のアイコンが最初から（${(B.elapsed / 1000).toFixed(2)}秒）`);
    await h.run(2500);
    check(shownIds(await h.hints()).length === 1, '持ち直して2秒で1つ目が出る');
    // レベルの表を開く（持っているピースはトレイに戻る）
    await h.api(() => PrefPuzzle.cancelHold());
    await h.run(400);
    check(!(await h.hints()), '持っている途中でトレイに戻されたとき（レベルの表を開くなど）も消える');
    await h.page.mouse.up();
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  // ================= D =================
  console.log('\n[D] 音声 OFF でも同じように出る');
  {
    const res = [];
    for (const off of [false, true]) {
      const h = await open(browser, { level: 1 });
      const tray = await h.start(1);
      if (off) {
        await h.page.click('#voice-toggle');
        await h.run(200);
      }
      const voiceOn = await h.api(() => PrefVoice.isEnabled());
      await h.hold(tray[0]);
      await h.run(12000);
      const H = await h.hints();
      res.push({ off, voiceOn, id: tray[0].id, n: shownIds(H).length, all: H.icons.length });
      await h.release();
      await h.context.close();
    }
    check(res[1].voiceOn === false, '音声ボタンで OFF にした');
    check(res.every((r) => r.n === r.all && r.n > 0), `音声 ON でも OFF でも、12.5秒で全部出ている（ON ${res[0].n}/${res[0].all}、OFF ${res[1].n}/${res[1].all}）`);
  }

  // ================= E/F =================
  console.log('\n[E] 大きさ／[F] 固定UI');
  {
    const h = await open(browser, { level: 20 });
    const sizes = [];
    let tray = await h.start(20);
    for (const p of tray.slice(0, 4)) {
      await h.hold(p);
      await h.run(12500);
      const H = await h.hints();
      H.icons.forEach((i) => sizes.push({ id: i.id, size: i.size }));
      if (p === tray[0]) await h.page.screenshot({ path: path.join(outDir, 'hint_L20_zoom_12s.png') });
      await h.release();
      tray = await h.trayReady();
    }
    const big = sizes.filter((x) => x.id === 1 || x.id === 3), small = sizes.filter((x) => [13, 27, 37, 14].includes(x.id));
    console.log(`       L20: ${sizes.map((x) => nm(x.id).replace(/[都道府県]$/, '') + Math.round(x.size)).join(' ')}`);
    check(sizes.every((x) => x.size >= 34 - 0.01 && x.size <= 64 + 0.01), `自動ズーム（L20）: 大きさは 34〜64px`);
    await h.start(50);
    tray = await h.trayReady();
    await h.hold(tray[0]);
    await h.run(33000);
    const H = await h.hints();
    const fs2 = H.icons.map((i) => i.size);
    check(Math.min(...fs2) >= 34 - 0.01 && Math.max(...fs2) <= 64 + 0.01, `全体表示（L50）: 大きさ ${Math.min(...fs2).toFixed(0)}〜${Math.max(...fs2).toFixed(0)}px（小さい県では下限 34px で少しはみ出す）`);
    const ui = await h.api(() => ({ buttons: Array.from(document.querySelectorAll('button')).map((b) => b.id), text: document.body.innerText.replace(/\s+/g, ''), kana: PrefKana.name(PrefPuzzle.debug.held().id) }));
    check(ui.buttons.join() === 'voice-toggle,kana-toggle,level-toggle' && ui.text === ui.kana + 'あLv50', `アイコンが出ていても固定UIは音声・ひらがな・レベルのボタンの3個のまま（${ui.buttons.join(', ')}／文字は県名のひらがな「${ui.kana}」と「あ」とLv50）`);
    await h.release();
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  await browser.close();
  console.log(`\nスクリーンショット: ${outDir}`);
  if (failures) { console.log(`NG: ${failures} 件`); process.exit(1); }
  console.log('OK: お助けアイコンの E2E テストがすべて通りました');
})().catch((e) => { console.error(e); process.exit(1); });
