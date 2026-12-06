// やさしいモード（BRIEF8）の E2E テスト（Playwright + Chromium、file://）
//
//   node tools/e2e-easy.cjs [スクリーンショットの出力先]
//
// 確かめること:
//   A. 入口: Lv ボタンの長押し（マウス・指）で ON/OFF。短く押すと今まで通り表が開き、長押しでは表は開かない。
//      押している間はボタンが塗られていき、指が動いたら長押しをやめる。モード中のボタンは桃色で「やさしい」。
//      固定UIは3個のまま。ON/OFF は保存され、開き直してもそのまま
//   B. 介助はレベル1相当の最強側: トレイ8個・大きい県から・自動ズーム・境界線あり・お助けアイコン（前半）。
//      音声・ひらがな・お助けアイコンは通常通り
//   C. 正解の光: ドラッグ中のピースが正解の位置に近づくほど、その位置が強く光る（遠いと光らない）。
//      離せばはまる範囲に入ると最も強く、ゆっくり脈打つ。画素でも黄色く光っている
//   D. 強い吸着: 通常の範囲の 2.5 倍ずれて離してもはまる（通常のレベル1でははまらない）。やさしいモードの範囲の外でははまらない
//   E. レベルとは独立: やさしいモードで完成してもレベルは上がらず、保存も変わらない。途中で切り替えると今の回はそのままで
//      介助だけ変わる（その回は完成してもレベルを上げない）。1県もはめていない・完成後に切り替えると、その場で新しい回
//   F. 表: モード中は「やさしいモードで最初から」があり、数字を選ぶとやさしいモードを終えてそのレベルで始める
//   G. 画面の大きさ: モード中の幅の広いボタンでも、県名の帯（BRIEF6）とボタンが重ならない
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const URL_ = pathToFileURL(path.join(ROOT, 'index.html')).href;
const outDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'pref-puzzle-easy-'));
fs.mkdirSync(outDir, { recursive: true });
const LEVEL_KEY = 'pref-puzzle-level', EASY_KEY = 'pref-puzzle-easy';

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg);
  else { failures++; console.log('  NG   ' + msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(browser, { level = 70, easy = null, viewport = { width: 1366, height: 1024 }, hints = false } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true });
  // 最初に開いたときだけ保存値を入れる（開き直したときは、ページが保存したものを使う）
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
  if (!hints) await page.evaluate(() => PrefPuzzle.debug.autoHints(false));
  const cdp = await context.newCDPSession(page);
  const api = (fn, arg) => page.evaluate(fn, arg);
  const h = {
    page, context, errors, api,
    level: () => api(() => PrefPuzzle.level()),
    status: () => api(() => PrefPuzzle.status()),
    params: () => api(() => PrefPuzzle.debug.levelParams()),
    target: (id) => api((i) => PrefPuzzle.debug.target(i), id),
    view: () => api(() => PrefPuzzle.debug.view()),
    glow: () => api(() => PrefPuzzle.debug.easyGlow()),
    stored: () => api(([a, b]) => ({ level: localStorage.getItem(a), easy: localStorage.getItem(b) }), [LEVEL_KEY, EASY_KEY]),
    btn: () => api(() => {
      const b = document.getElementById('level-toggle'), r = b.getBoundingClientRect(), cs = getComputedStyle(b);
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, r: { x: r.x, y: r.y, w: r.width, h: r.height }, text: b.innerText.trim(), easy: b.classList.contains('easy'), bg: cs.backgroundColor, color: cs.color, pressing: b.classList.contains('pressing'), label: b.getAttribute('aria-label') };
    }),
    overlay: () => api(() => !!document.querySelector('.level-overlay')),
    async closeOverlay() { await api(() => { const o = document.querySelector('.level-overlay'); if (o) o.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); await sleep(50); },
    async waitIdle() { await page.waitForFunction(() => PrefPuzzle.debug.isIdle(), null, { timeout: 5000 }); await sleep(30); },
    async trayReady() {
      await page.waitForFunction(() => PrefPuzzle.debug.isIdle() && PrefPuzzle.debug.trayPieces().every((p) => p.state !== 'tray' || p.ready), null, { timeout: 5000 });
      return (await api(() => PrefPuzzle.debug.trayPieces())).filter((p) => p.state === 'tray');
    },
    // Lv ボタンをマウスで押し続ける（ms）
    async mouseLong(ms = 1000) {
      const b = await h.btn();
      await page.mouse.move(b.x, b.y);
      await page.mouse.down();
      await sleep(ms);
      await page.mouse.up();
      await sleep(150);
    },
    touch: (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i + 1 })) }),
    async touchLong(ms = 1000, move = null) {
      const b = await h.btn();
      await h.touch('touchStart', [b]);
      if (move) { await sleep(200); await h.touch('touchMove', [{ x: b.x + move, y: b.y }]); await sleep(ms - 200); } else await sleep(ms);
      await h.touch('touchEnd', []);
      await sleep(150);
    },
    // マウスでピースを持って少し動かし、自動ズームが終わるまで待つ
    async hold(piece) {
      await page.mouse.move(piece.x, piece.y);
      await page.mouse.down();
      await page.mouse.move(piece.x, piece.y - 40, { steps: 4 });
      await page.waitForFunction(() => !PrefPuzzle.debug.viewAnimating(), null, { timeout: 4000 });
      await sleep(60);
    },
    // 正解の位置から、画面上で dist[px] 離れた地図の中の点（いくつかの向きを試す）
    async spot(id, dist) {
      const t = await h.target(id);
      const lay = await api(() => PrefPuzzle.debug.layout());
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + 0.3, x = t.x + Math.cos(a) * dist, y = t.y + Math.sin(a) * dist;
        if (x > 20 && x < lay.W - 20 && y > 70 && y < lay.mapH - 20) return { x, y, t };
      }
      return null;
    },
  };
  return h;
}

(async () => {
  const browser = await chromium.launch();

  // ================= A =================
  console.log('\n[A] 入口: Lv ボタンの長押しで ON/OFF（固定UIは増やさない）');
  {
    const h = await open(browser, { level: 70 });
    await sleep(600);
    let b = await h.btn();
    check(!(await h.level()).easy && !b.easy && b.text === 'Lv70' && (await h.stored()).easy === null, `はじめは OFF（Lv ボタンは「${b.text}」）`);
    // 短く押す: 今まで通り表が開く（切り替わらない）
    await h.page.click('#level-toggle');
    await sleep(150);
    check((await h.overlay()) && !(await h.level()).easy, '短く押すと今まで通りレベルの表が開く（やさしいモードにはならない）');
    await h.closeOverlay();
    // 長押し（マウス）: 押している間は塗られていき、0.8秒で切り替わる。表は開かない
    const before = (await h.status()).order.join();
    await h.page.mouse.move(b.x, b.y);
    await h.page.mouse.down();
    await sleep(400);
    const mid = await h.btn(), midEasy = (await h.level()).easy;
    await sleep(600);
    await h.page.mouse.up();
    await sleep(200);
    b = await h.btn();
    const info = await h.level();
    check(mid.pressing && !midEasy, '押している間はボタンが塗られていき、まだ切り替わらない（0.4秒）');
    check(info.easy && b.easy && b.text === 'やさしい' && !(await h.overlay()), `長押し（0.8秒）で ON になり、表は開かない（ボタンは「${b.text}」）`);
    check(/255, 122, 162/.test(b.bg) && /255, 255, 255/.test(b.color), `モード中のボタンは桃色に白い文字（${b.bg}）`);
    await h.page.screenshot({ path: path.join(outDir, 'easy-button.png'), clip: { x: 1100, y: 0, width: 266, height: 60 } });
    const fixed = await h.api(() => ({ n: document.querySelectorAll('button').length, ids: Array.from(document.querySelectorAll('button')).map((x) => x.id).join(',') }));
    check(fixed.n === 3, `固定UIはボタン3個のまま（${fixed.ids}）`);
    check(info.round === 70 && info.saved === 70 && (await h.stored()).level === '70' && (await h.stored()).easy === '1', 'レベル（70）と保存値はそのまま。やさしいモードの ON は別に保存');
    check((await h.status()).order.join() !== before && info.placed === 0, '1県もはめていないときは、その場でやさしいモードの新しい回を始める');
    // 開き直してもそのまま
    // （保存の直後に読み込み直すと、マシンが重いときに Chromium の file:// の localStorage の書き込みが
    //   新しいページにまだ届かないことがある（e2e-level・e2e-kana と同じ）。待ってから、届いていなければ読み込み直す）
    await h.page.waitForFunction(() => localStorage.getItem('pref-puzzle-easy') === '1', null, { timeout: 3000 });
    let re, rs, tries = 0;
    for (;;) {
      await sleep(1000 + tries * 1500);
      tries++;
      await h.page.reload();
      await h.api(() => PrefPuzzle.ready);
      await sleep(300);
      re = await h.level(); rs = await h.stored();
      if (re.easy || tries >= 3) break;
      console.log(`  ..   読み込み直した直後は保存値（${rs.easy}）がまだ届いていない。もう一度読み込み直す`);
    }
    b = await h.btn();
    check(re.easy && b.text === 'やさしい', `開き直しても やさしいモードのまま（easy=${re.easy} 保存=${rs.easy} ボタン「${b.text}」、読み込み ${tries} 回）`);
    // 指で長押し → OFF。途中で指が動いたら切り替えない
    await h.touchLong(1000, 30);
    check((await h.level()).easy && !(await h.overlay()), '長押しの途中で指が動いたら切り替えない');
    await h.closeOverlay();
    await h.touchLong(1000);
    b = await h.btn();
    check(!(await h.level()).easy && b.text === 'Lv70' && !(await h.overlay()) && (await h.stored()).easy === '0', `指の長押しでも切り替わる（OFF に戻ると「${b.text}」、表は開かない）`);
    // 短い指のタップは表
    const bb = await h.btn();
    await h.touch('touchStart', [bb]);
    await sleep(80);
    await h.touch('touchEnd', []);
    await sleep(200);
    check(await h.overlay(), '指で短く押すと表が開く');
    const hint = await h.api(() => (document.querySelector('.level-easy-hint') || {}).textContent || '');
    check(/長押し/.test(hint) && /やさしいモード/.test(hint), `ふだんの表の下に長押しの案内（「${hint}」）`);
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  // ================= B =================
  console.log('\n[B] 介助はレベル1相当の最強側（音声・ひらがな・お助けアイコンは通常通り）');
  {
    const h = await open(browser, { level: 85, easy: true, hints: true });
    await sleep(400);
    const P = await h.params(), info = await h.level(), st = await h.status();
    const P1 = await h.api(() => PrefLevel.params(1));
    const same = ['zoom', 'glow', 'batch', 'group', 'bias', 'border', 'icons'].every((k) => JSON.stringify(P[k]) === JSON.stringify(P1[k]));
    check(P.easy && same && P.snap >= 2.5 && P.snap <= 3, `介助はレベル1と同じ（ズーム ${P.zoom}・トレイ ${P.batch}個・境界線 ${P.border.mode}・アイコン ${P.icons.band}）、吸着は通常の ${P.snap} 倍`);
    check(info.round === 85 && st.tray.length === 8 && st.batchSize === 8, `保存してあるレベル（85）のままで、トレイは8個（${st.tray.length}）`);
    const rank = await h.api(() => PrefLevel.RANK);
    const firstRanks = st.tray.map((id) => rank.indexOf(id) + 1).sort((a, b) => a - b); // RANK は 順位 → 県コード
    check(firstRanks[firstRanks.length - 1] <= 8, `最初のトレイは大きい県から（大きさの順位 ${firstRanks.join(',')}）`);
    await sleep(1600);
    const hc = await h.api(() => PrefPuzzle.debug.hints().current);
    check(hc && hc.band === 'early' && hc.icons.some((i) => i.shown), `お助けアイコンの自動提示も出る（前半の帯、${hc && hc.icons.filter((i) => i.shown).length}個）`);
    const tray = await h.trayReady();
    const p = tray[0];
    const v0 = await h.view();
    await h.hold(p);
    const v1 = await h.view();
    const vlog = await h.api(() => PrefVoice.debug.log().filter((e) => e.kind === 'hold').map((e) => e.id));
    const kana = await h.api(() => PrefKana.debug.state());
    check(v1.s > v0.s * 1.5, `持つと自動ズームする（${(v1.s / v0.s).toFixed(1)}倍）`);
    check(vlog.includes(p.id) && kana.shownId === p.id, '県名の音声（hold）とひらがなも通常通り');
    await h.page.mouse.up();
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  // ================= C / D =================
  console.log('\n[C] 正解の光（近いほど強く） ／ [D] 強い吸着（通常の約2.75倍）');
  {
    const h = await open(browser, { level: 70, easy: true });
    await sleep(400);
    let tray = await h.trayReady();
    // 光りはじめる距離（r0）の外の点が地図の中にとれるピースを選ぶ（大きな県は寄せた表示だと外が画面に入らないことがある）
    let p = null, t = null, g0 = null;
    for (const cand of tray.slice(0, 4)) {
      await h.hold(cand);
      await h.page.mouse.move(cand.x + 6, cand.y - 44, { steps: 2 });
      await sleep(60);
      t = await h.target(cand.id);
      g0 = await h.glow();
      if (g0 && (await h.spot(cand.id, g0.r0 * 1.15))) { p = cand; break; }
      await h.page.mouse.up();
      await h.waitIdle();
      await h.trayReady();
    }
    check(!!p, `光りはじめる距離の外から試せるピースがある（${p ? p.id : 'なし'}）`);
    check(Math.abs(t.nowTolPx / t.tolPx - 2.75) < 0.01, `はまる範囲は通常の 2.75 倍（${t.tolPx.toFixed(0)}px → ${t.nowTolPx.toFixed(0)}px）`);
    // 遠く（光りはじめる距離の外）から近づける。f は「はまる範囲」を 1 とした距離
    const r0f = g0.r0 / t.nowTolPx;
    const fs = [r0f * 1.15, r0f * 0.8, Math.max(1.6, r0f * 0.5), 1.3, 0.9, 0.5, 0.1];
    const rows = [];
    for (const [i, f] of fs.entries()) {
      const sp = await h.spot(p.id, t.nowTolPx * f);
      if (!sp) continue;
      await h.page.mouse.move(sp.x, sp.y, { steps: 3 });
      await sleep(60);
      const g = await h.glow();
      rows.push({ f, k: g ? g.k : -1, a: g ? g.alpha : -1, ready: g && g.ready, d: g && g.d });
      if (i === 2) await h.page.screenshot({ path: path.join(outDir, 'glow-near.png') });
      if (f === 0.5) await h.page.screenshot({ path: path.join(outDir, 'glow-ready.png') });
    }
    const ks = rows.map((r) => r.k);
    check(rows.length >= 6 && rows[0].k === 0 && ks.every((k, i) => !i || k >= ks[i - 1] - 1e-9) && ks[ks.length - 1] === 1,
      `ピースが近づくほど正解の位置が強く光る（遠いと 0 → ${rows.map((r) => r.k.toFixed(2)).join(' → ')}）`);
    check(rows.filter((r) => r.f <= 0.9).every((r) => r.ready) && rows.filter((r) => r.f >= 1.3).every((r) => !r.ready), '離せばはまる範囲に入ったら「はまる」状態（いちばん強い光）');
    // 画素: 正解の県の内側（ピースに隠れていないところ）が黄色く光る
    const px = await h.api((id) => {
      const D = PrefPuzzle.debug, pts = D.prefPoints(id), held = D.held();
      const out = pts.filter((q) => !held || q.x < held.box[0] - 4 || q.x > held.box[2] + 4 || q.y < held.box[1] - 4 || q.y > held.box[3] + 4)
        .map((q) => D.fxPixel(q.x, q.y)).filter((c) => c[3] > 0);
      return out.slice(0, 40);
    }, p.id);
    // 黄色（塗り）か、ふちの橙色（県の線の近くの点）
    const yellow = px.filter((c) => c[0] > 230 && c[1] > 140 && c[2] < 150);
    check(px.length > 0 && yellow.length >= px.length * 0.75, `正解の県が黄色く光っている（#fx の色 ${px.slice(0, 4).map((c) => c.join(',')).join(' / ') || 'なし'}、${yellow.length}/${px.length} 点）`);
    // じっとしていても脈打つ
    const al = [];
    for (let i = 0; i < 8; i++) { al.push((await h.glow()).alpha); await sleep(90); }
    check(Math.max(...al) - Math.min(...al) > 0.05, `はまる範囲でじっとしていると、光がゆっくり脈打つ（${Math.min(...al).toFixed(2)}〜${Math.max(...al).toFixed(2)}）`);
    // 通常の 2.5 倍ずれた所で離す → はまる
    let sp = await h.spot(p.id, t.tolPx * 2.5);
    await h.page.mouse.move(sp.x, sp.y, { steps: 3 });
    await sleep(60);
    await h.page.mouse.up();
    await h.waitIdle();
    let st = await h.status();
    check(st.placed === 1 && !(await h.glow()), `通常の範囲の 2.5 倍（${(t.tolPx * 2.5).toFixed(0)}px）ずれて離してもはまる。離すと光は消える`);
    // やさしいモードの範囲のすぐ外 → はまらない
    tray = await h.trayReady();
    p = tray[0];
    await h.hold(p);
    t = await h.target(p.id);
    sp = await h.spot(p.id, t.nowTolPx * 1.12);
    await h.page.mouse.move(sp.x, sp.y, { steps: 3 });
    await sleep(60);
    const gOut = await h.glow();
    await h.page.mouse.up();
    await h.waitIdle();
    st = await h.status();
    check(st.placed === 1 && gOut && !gOut.ready && gOut.k > 0.8, `やさしいモードの範囲の外（${(t.nowTolPx * 1.12).toFixed(0)}px）では、光ってはいてもはまらない`);
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }
  {
    // 比べる: 通常のレベル1では、同じ 2.5 倍ずれではまらない・正解の光も出ない
    const h = await open(browser, { level: 1 });
    await sleep(400);
    const tray = await h.trayReady();
    const p = tray[0];
    await h.hold(p);
    const t = await h.target(p.id);
    const sp = await h.spot(p.id, t.tolPx * 2.5);
    await h.page.mouse.move(sp.x, sp.y, { steps: 3 });
    await sleep(60);
    const g = await h.glow();
    await h.page.mouse.up();
    await h.waitIdle();
    check((await h.status()).placed === 0 && g === null && Math.abs(t.nowTolPx - t.tolPx) < 1e-6, '通常のレベル1では、2.5 倍ずれて離すとはまらず、正解の光も出ない');
    await h.context.close();
  }

  // ================= E =================
  console.log('\n[E] レベルとは独立（進み・保存に影響しない）');
  {
    const h = await open(browser, { level: 40, easy: true });
    await sleep(400);
    await h.api(() => PrefPuzzle.autoSolve(0));
    await sleep(500);
    let info = await h.level(), stored = await h.stored();
    check(info.done && info.easyRound && info.saved === 40 && stored.level === '40', `やさしいモードで完成してもレベルは上がらず、保存も 40 のまま（完成後の表示 Lv${info.saved}）`);
    // 完成後に OFF → その場で保存してあるレベルの新しい回
    await h.mouseLong();
    info = await h.level();
    const st = await h.status();
    check(!info.easy && !info.done && info.round === 40 && st.placed === 0 && st.batchSize === (await h.api(() => PrefLevel.params(40).batch)), '完成後に長押しで OFF にすると、その場でレベル 40 の新しい回が始まる');
    // 途中で ON（1県はめてから）: 今の回はそのまま、介助だけ変わる。トレイの数は次に配るときから
    let tray = await h.trayReady();
    // マウスで正解へ
    await h.hold(tray[0]);
    let t = await h.target(tray[0].id);
    await h.page.mouse.move(t.x, t.y, { steps: 3 });
    await sleep(60);
    await h.page.mouse.up();
    await h.waitIdle();
    const mid0 = await h.status();
    await h.mouseLong();
    info = await h.level();
    const mid1 = await h.status(), P = await h.params();
    check(info.easy && info.easyRound && mid1.placed === mid0.placed && mid1.placed === 1 && mid1.order.join() === mid0.order.join() && JSON.stringify(mid1.tray) === JSON.stringify(mid0.tray) && P.easy && P.zoom === 0,
      '途中で ON にすると、今の回（はめた県・トレイ・出題順）はそのままで、介助がやさしいモードに変わる');
    // 途中で OFF に戻して完成させても、その回はレベルを上げない
    await h.mouseLong();
    info = await h.level();
    check(!info.easy && info.easyRound && (await h.params()).level === 40 && !(await h.params()).easy, '途中で OFF に戻すと、介助はレベル 40 に戻る');
    await h.api(() => PrefPuzzle.autoSolve(0));
    await sleep(500);
    info = await h.level();
    check(info.done && info.saved === 40 && (await h.stored()).level === '40', '途中で一度でもやさしいモードにした回は、完成してもレベルを上げない');
    // ふつうの回はいつも通りレベルが上がる
    await h.api(() => PrefPuzzle.startRound(40));
    await h.api(() => PrefPuzzle.autoSolve(0));
    await sleep(500);
    info = await h.level();
    check(info.done && !info.easyRound && info.saved === 41 && (await h.stored()).level === '41', 'やさしいモードを使わない回は、今まで通り完成でレベルが上がる（40 → 41）');
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  // ================= F =================
  console.log('\n[F] モード中の表');
  {
    const h = await open(browser, { level: 55, easy: true });
    await sleep(400);
    let tray = await h.trayReady();
    await h.hold(tray[0]);
    let t = await h.target(tray[0].id);
    await h.page.mouse.move(t.x, t.y, { steps: 3 });
    await sleep(60);
    await h.page.mouse.up();
    await h.waitIdle();
    await h.page.click('#level-toggle');
    await sleep(200);
    const box = await h.api(() => {
      const b = document.querySelector('.level-easy');
      return b && { text: b.innerText.replace(/\s+/g, ' '), start: !!b.querySelector('[data-choice="easy-restart"]') };
    });
    await h.page.screenshot({ path: path.join(outDir, 'easy-picker.png') });
    check(box && box.start && /やさしいモード/.test(box.text), `モード中は表の上に「やさしいモードで最初から」（${box && box.text}）`);
    await h.page.click('[data-choice="easy-restart"]');
    await sleep(300);
    let info = await h.level();
    check(info.easy && info.placed === 0 && !(await h.overlay()) && info.saved === 55, '「やさしいモードで最初から」で、やさしいモードのまま新しい回（レベルは 55 のまま）');
    await h.page.click('#level-toggle');
    await sleep(200);
    await h.page.click('.level-cell[data-level="30"]');
    await sleep(300);
    info = await h.level();
    const b = await h.btn();
    check(!info.easy && info.round === 30 && info.saved === 30 && info.placed === 0 && b.text === 'Lv30' && (await h.stored()).easy === '0', '数字を選ぶと、やさしいモードを終えてそのレベル（30）で始める');
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  // ================= G =================
  console.log('\n[G] 画面の大きさ: 幅の広い「やさしい」ボタンと県名の帯が重ならない');
  for (const vp of [{ width: 1366, height: 1024 }, { width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
    const h = await open(browser, { level: 70, easy: true, viewport: vp });
    await sleep(300);
    const tray = await h.trayReady();
    // 北海道（いちばん長い県名）を持って帯を出す
    const ids = tray.map((x) => x.id);
    const p = tray[ids.indexOf(1) >= 0 ? ids.indexOf(1) : 0];
    await h.page.mouse.move(p.x, p.y);
    await h.page.mouse.down();
    await sleep(200);
    await h.page.mouse.up();
    await sleep(400);
    const r = await h.api(() => {
      const band = document.getElementById('kana-band'), br = { x: band.offsetLeft, y: band.offsetTop, w: band.offsetWidth, h: band.offsetHeight };
      const bs = Array.from(document.querySelectorAll('#voice-toggle, #kana-toggle, #level-toggle')).map((b) => b.getBoundingClientRect());
      const hit = bs.some((q) => br.x < q.right && br.x + br.w > q.left && br.y < q.bottom && br.y + br.h > q.top);
      return { hit, text: band.innerText, visible: !band.hidden, lvW: document.getElementById('level-toggle').getBoundingClientRect().width, lvText: document.getElementById('level-toggle').innerText };
    });
    check(r.visible && !r.hit && r.lvText === 'やさしい', `${vp.width}×${vp.height}: 帯「${r.text}」とボタン（「やさしい」幅 ${Math.round(r.lvW)}px）が重ならない`);
    if (vp.width === 390) await h.page.screenshot({ path: path.join(outDir, 'easy-phone.png') });
    await h.context.close();
  }

  await browser.close();
  console.log(`\nスクリーンショット: ${outDir}`);
  console.log(failures ? `NG: ${failures} 件` : 'OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
