// やさしいモード（BRIEF8 世界版）の E2E テスト（Playwright + Chromium、file://、iPad 横 1366×1024 相当）。
// 都道府県版 pref-puzzle/tools/e2e-easy.cjs と同じ観点に、世界版の差分（BRIEF3 の L1 設定・複数ポリゴンの国・
// 地図の反対の端に分かれた部分・最低サイズ化で拡大した国）を足した。
//
//   node tools/e2e-easy.cjs [スクリーンショットの出力先]
//
// 確かめること:
//   A. 入口: Lv ボタンの長押し（マウス・指）で ON/OFF。短く押すと今まで通り表が開き、長押しでは表は開かない。
//      押している間はボタンが塗られていき、指が動いたら長押しをやめる。モード中のボタンは桃色で「やさしい」。
//      固定UIは3個のまま。ON/OFF は保存され、開き直してもそのまま。1か国もはめていなければ、その場で新しい回
//   B. 介助はレベル1相当（BRIEF3 の L1 設定そのまま）: 自動ズーム（地域の範囲 = 通常のレベル1と同じ寄り先）・トレイ8個・
//      BRIEF.md の固定順・境界線は常時・お助けアイコンは前半帯（毎回4隅の囲みまで）・ヒントの光（半球）は使わない。
//      音声（hold）・ひらがな・お助けアイコンは通常通り
//   C. 正解の光: ドラッグ中のピースが正解の位置に近づくほど、その位置が強く光る（遠いと光らない）。
//      離せばはまる範囲に入ると最も強く、ゆっくり脈打つ。画素でも正解の国が黄色く光っている
//   D. 強い吸着: 通常の範囲の 2.5 倍ずれて離してもはまる（通常のレベル1でははまらず、光も出ない）。
//      やさしいモードの範囲の外でははまらない
//   E. レベルとは独立: やさしいモードで完成してもレベルは上がらず、保存も変わらない。完成後に OFF にすると保存してあるレベルで新しい回。
//      途中で ON にすると、はめた国・いまのトレイはそのままで、まだ配っていない国は固定順に・次のトレイから8個。
//      途中で OFF に戻すと元のレベルの介助・次のトレイから元の数に戻り、その回は完成してもレベルを上げない。ふつうの回は今まで通り上がる
//   F. 表: モード中は「やさしいモードで最初から」があり、数字を選ぶとやさしいモードを終えてそのレベルで始める
//   G. 世界版の差分: 複数ポリゴンの国（ロシア・アメリカ・インドネシア）は全ポリゴン（地図の反対の端に分かれた部分も）が光る。
//      最低サイズ化で拡大した国（韓国）は拡大後の表示の形で光り、はまる距離も拡大後の大きさが基準（通常の吸着と同じ）
//   H. 画面の大きさ: 幅の広い「やさしい」ボタンと国名の帯（ひらがな）が重ならない
//
// 光の画素は、game.js が光を塗った直後（持っているピースを重ねる前）に読む記録（WorldPuzzle.debug.traceEasyGlow → easyGlow().px）で見る
// （ピースに隠れる所の光も確かめられるように。BRIEF7 の traceSnap と同じ読み方）。
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const URL_ = pathToFileURL(path.join(ROOT, 'index.html')).href;
const rootUrl = pathToFileURL(ROOT).href;
const outDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'world-puzzle-easy-'));
fs.mkdirSync(outDir, { recursive: true });
const LEVEL_KEY = 'world-puzzle-level', EASY_KEY = 'world-puzzle-easy';
const NAME = {};
JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'world_countries_simplified.geojson'), 'utf8')).features.forEach((f) => {
  const p = f.properties;
  if (p.is_target === true) NAME[p.order] = p.name_ja;
});
const IDENT = Array.from({ length: 40 }, (_, i) => i + 1);

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg);
  else { failures++; console.log('  NG   ' + msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r2 = (v) => Math.round(v * 100) / 100;
// 正解の光の画素（#fx）: 黄色の塗り #ffd84d か、ふちの橙色 #ff9f1a（どちらも 不透明度 0.5 以上で塗る）
const isGlow = (q) => !!q && q[3] > 80 && q[0] > 230 && q[1] > 140 && q[2] < 150;
// 横1列 row の中で、位置 i を含み cond を満たす連続区間の長さ[px]
function runAt(row, i, cond) {
  if (!row || !cond(row[i])) return 0;
  let a = i, b = i;
  while (a > 0 && cond(row[a - 1])) a--;
  while (b < row.length - 1 && cond(row[b + 1])) b++;
  return b - a + 1;
}

async function open(browser, { level = 70, easy = null, viewport = { width: 1366, height: 1024 }, hints = false } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true });
  // 最初の読み込みのときだけ保存値を入れる（読み込み直したときは、ページが保存したものを使う）
  await context.addInitScript(([k, v, ek, e]) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.setItem(k, String(v));
    if (e != null) localStorage.setItem(ek, e ? '1' : '0');
  }, [LEVEL_KEY, level, EASY_KEY, easy]);
  const page = await context.newPage();
  const errors = [], outside = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (/Failed to load resource/.test(m.text()) && /\/audio\//.test((m.location() || {}).url || '')) return; // まだ audio/ に無い声（BRIEF2: 無音で続行）
    errors.push(m.text());
  });
  page.on('request', (r) => { if (!r.url().startsWith(rootUrl) && !r.url().startsWith('data:')) outside.push(r.url()); });
  await page.goto(URL_);
  await page.evaluate(() => WorldPuzzle.ready);
  // お助けアイコンの自動提示は、確かめる観点（B）以外では止めておく（描画の間隔が乱れないように）
  if (!hints) await page.evaluate(() => WorldPuzzle.debug.autoHints(false));
  const cdp = await context.newCDPSession(page);
  const api = (fn, arg) => page.evaluate(fn, arg);
  const h = {
    page, context, errors, outside, api,
    level: () => api(() => WorldPuzzle.level()),
    status: () => api(() => WorldPuzzle.status()),
    params: () => api(() => WorldPuzzle.debug.levelParams()),
    target: (o) => api((i) => WorldPuzzle.debug.target(i), o),
    view: () => api(() => WorldPuzzle.debug.view()),
    lay: () => api(() => WorldPuzzle.debug.layout()),
    glow: () => api(() => WorldPuzzle.debug.easyGlow()),
    stored: () => api(([a, b]) => ({ level: localStorage.getItem(a), easy: localStorage.getItem(b) }), [LEVEL_KEY, EASY_KEY]),
    btn: () => api(() => {
      const b = document.getElementById('level-toggle'), r = b.getBoundingClientRect(), cs = getComputedStyle(b);
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, text: b.innerText.replace(/\s+/g, ''), easy: b.classList.contains('easy'), bg: cs.backgroundColor, color: cs.color, pressing: b.classList.contains('pressing'), label: b.getAttribute('aria-label') };
    }),
    overlay: () => api(() => !!document.querySelector('.level-overlay')),
    async closeOverlay() { await api(() => { const o = document.querySelector('.level-overlay'); if (o) o.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); await sleep(50); },
    async waitIdle() { await page.waitForFunction(() => WorldPuzzle.debug.isIdle(), null, { timeout: 8000 }); await sleep(30); },
    async settled() { await page.waitForFunction(() => WorldPuzzle.debug.isIdle() && !WorldPuzzle.debug.viewAnimating(), null, { timeout: 8000 }); await sleep(80); },
    async trayReady() {
      await page.waitForFunction(() => WorldPuzzle.debug.isIdle() && WorldPuzzle.debug.trayPieces().every((p) => p.state !== 'tray' || p.ready), null, { timeout: 8000 });
      return (await api(() => WorldPuzzle.debug.trayPieces())).filter((p) => p.state === 'tray');
    },
    // Lv ボタンをマウスで押し続ける（ms）
    async mouseLong(ms = 1000) {
      const b = await h.btn();
      await page.mouse.move(b.x, b.y);
      await page.mouse.down();
      await sleep(ms);
      await page.mouse.up();
      await sleep(200);
    },
    touch: (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i + 1 })) }),
    async touchLong(ms = 1000, move = null) {
      const b = await h.btn();
      await h.touch('touchStart', [b]);
      if (move) { await sleep(200); await h.touch('touchMove', [{ x: b.x + move, y: b.y }]); await sleep(ms - 200); } else await sleep(ms);
      await h.touch('touchEnd', []);
      await sleep(200);
    },
    // マウスでピースの中心を持って少し動かし（ドラッグの始まり）、自動ズームが終わるまで待つ
    async hold(piece) {
      await page.mouse.move(piece.x, piece.y);
      await page.mouse.down();
      await page.mouse.move(piece.x, piece.y - 40, { steps: 4 });
      await page.waitForFunction(() => !WorldPuzzle.debug.viewAnimating(), null, { timeout: 4000 }).catch(() => {});
      await sleep(80);
    },
    // 持っているピースの中心を画面 (x, y) へ運ぶ（地図への近さで倍率とずれが変わるので、指の位置は game.js の fingerFor で求めて2回合わせる）
    async moveCenter(x, y) {
      for (let i = 0; i < 2; i++) {
        const f = await api(([a, b]) => WorldPuzzle.debug.fingerFor(a, b), [x, y]);
        if (!f) throw new Error('ピースを持てていない');
        await page.mouse.move(f.x, f.y, { steps: i ? 2 : 6 });
        await sleep(i ? 100 : 50);
      }
    },
    // 正解の位置から画面上で dist[px] 離れた、地図の中の点（いくつかの向きを試す。指の位置も画面の中に収まるもの）
    spot: (order, dist) => api(([o, dd]) => {
      const D = WorldPuzzle.debug, t = D.target(o), L = D.layout();
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2 + 0.3, x = t.x + Math.cos(a) * dd, y = t.y + Math.sin(a) * dd;
        if (x < 20 || x > L.W - 20 || y < 20 || y > L.mapH - 20) continue;
        const f = D.fingerFor(x, y);
        if (f && f.x > 5 && f.x < L.W - 5 && f.y > 5 && f.y < L.H - 5) return { x, y };
      }
      return null;
    }, [order, dist]),
    // 持って運び、正解の位置で離してはめる
    async place(piece) {
      await h.hold(piece);
      const t = await h.target(piece.order);
      await h.moveCenter(t.x, t.y);
      await page.mouse.up();
      await h.waitIdle();
    },
    shot: (name) => page.screenshot({ path: path.join(outDir, name) })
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
    const st0 = await h.status();
    check(!(await h.level()).easy && !b.easy && b.text === 'Lv70' && (await h.stored()).easy === null && st0.batchSize === 4,
      `はじめは OFF（Lv ボタンは「${b.text}」、レベル70 のトレイは ${st0.batchSize} 個）`);
    // 短く押す: 今まで通り表が開く（切り替わらない）
    await h.page.click('#level-toggle');
    await sleep(150);
    check((await h.overlay()) && !(await h.level()).easy, '短く押すと今まで通りレベルの表が開く（やさしいモードにはならない）');
    await h.closeOverlay();
    // 長押し（マウス）: 押している間は塗られていき、0.8秒で切り替わる。表は開かない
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
    check(/255, 122, 162/.test(b.bg) && /255, 255, 255/.test(b.color), `モード中のボタンは桃色に白い文字（${b.bg} / ${b.color}）`);
    await h.page.screenshot({ path: path.join(outDir, 'easy-button.png'), clip: { x: 1100, y: 0, width: 266, height: 60 } });
    const fixed = await h.api(() => ({ n: document.querySelectorAll('button').length, ids: Array.from(document.querySelectorAll('button')).map((x) => x.id).join(','), others: document.querySelectorAll('img,audio,video,input,iframe,select,a').length }));
    check(fixed.n === 3 && fixed.others === 0, `固定UIはボタン3個のまま（${fixed.ids}）`);
    const stored = await h.stored();
    check(info.round === 70 && info.saved === 70 && stored.level === '70' && stored.easy === '1', 'レベル（70）と保存値はそのまま。やさしいモードの ON は別に保存（world-puzzle-easy）');
    const st1 = await h.status();
    check(info.placed === 0 && st1.order.join() === IDENT.join() && st1.batchSize === 8 && st1.tray.join() === IDENT.slice(0, 8).join(),
      `1か国もはめていないときは、その場でやさしいモードの新しい回（固定順・トレイ8個: ${st1.tray.join(',')}）`);
    // 開き直してもそのまま
    // （保存の直後に読み込み直すと、マシンが重いときに Chromium の file:// の localStorage の書き込みが
    //   新しいページにまだ届かないことがある（e2e-level と同じ）。待ってから、届いていなければ読み込み直す）
    await h.page.waitForFunction(() => localStorage.getItem('world-puzzle-easy') === '1', null, { timeout: 3000 });
    let re, rs, tries = 0;
    for (;;) {
      await sleep(1000 + tries * 1500);
      tries++;
      await h.page.reload();
      await h.api(() => WorldPuzzle.ready);
      await h.api(() => WorldPuzzle.debug.autoHints(false));
      await sleep(300);
      re = await h.level(); rs = await h.stored();
      if (re.easy || tries >= 3) break;
      console.log(`  ..   読み込み直した直後は保存値（${rs.easy}）がまだ届いていない。もう一度読み込み直す`);
    }
    b = await h.btn();
    check(re.easy && b.text === 'やさしい' && re.round === 70 && (await h.status()).batchSize === 8,
      `開き直しても やさしいモードのまま（easy=${re.easy} 保存=${rs.easy} ボタン「${b.text}」、読み込み ${tries} 回）`);
    // 指で長押し → OFF。途中で指が動いたら切り替えない
    await h.touchLong(1000, 30);
    check((await h.level()).easy, '長押しの途中で指が動いたら切り替えない');
    await h.closeOverlay();
    await h.touchLong(1000);
    b = await h.btn();
    const off = await h.level(), st2 = await h.status();
    check(!off.easy && b.text === 'Lv70' && !(await h.overlay()) && (await h.stored()).easy === '0',
      `指の長押しでも切り替わる（OFF に戻ると「${b.text}」、表は開かない）`);
    check(off.round === 70 && off.placed === 0 && st2.batchSize === 4, `OFF に戻すと（1か国もはめていないので）レベル70 の新しい回（トレイ ${st2.batchSize} 個）`);
    // 短い指のタップは表
    const bb = await h.btn();
    await h.touch('touchStart', [bb]);
    await sleep(80);
    await h.touch('touchEnd', []);
    await sleep(200);
    check(await h.overlay(), '指で短く押すと表が開く');
    const hint = await h.api(() => (document.querySelector('.level-easy-hint') || {}).textContent || '');
    const wide = await h.api(() => { const p = document.querySelector('.level-easy-hint'), g = document.querySelector('.level-grid'); return p && g ? p.getBoundingClientRect().width - g.getBoundingClientRect().width : 999; });
    check(/長押し/.test(hint) && /やさしいモード/.test(hint) && wide <= 0.5, `ふだんの表の下に長押しの案内（「${hint}」。表の幅は広げない）`);
    check(h.errors.length === 0, 'ページエラーなし' + (h.errors.length ? ': ' + h.errors.slice(0, 3).join(' | ') : ''));
    await h.context.close();
  }

  // ================= B =================
  console.log('\n[B] 介助はレベル1相当（BRIEF3 の L1 設定。音声・ひらがな・お助けアイコンは通常通り）');
  {
    // 比べる相手: 通常のレベル1（同じ画面の大きさ）での、中国（東アジア）の自動ズームの寄り先
    const h1 = await open(browser, { level: 1 });
    const z1 = await h1.api(() => WorldPuzzle.debug.zoomTarget(4));
    await h1.context.close();

    const h = await open(browser, { level: 85, easy: true, hints: true });
    await sleep(400);
    const P = await h.params(), info = await h.level(), st = await h.status();
    const P1 = await h.api(() => WorldLevel.params(1));
    const same = ['zoom', 'glow', 'fixed', 'batch', 'bias', 'border', 'icons'].every((k) => JSON.stringify(P[k]) === JSON.stringify(P1[k]));
    check(P.easy && same && P.zoom === 0 && P.glow === null && P.border.mode === 'always' && P.icons.band === 'early' && P.icons.surroundFrom === 1,
      `介助はレベル1と同じ（ズーム段階 ${P.zoom} = 地域の範囲・光 ${P.glow}・トレイ ${P.batch}個・境界線 ${P.border.mode}・アイコン ${P.icons.band}（${P.icons.surroundFrom}巡目から囲み））`);
    check(P.snap >= 2.5 && P.snap <= 3, `吸着は通常の ${P.snap} 倍（BRIEF8 の目安 2.5〜3倍）`);
    check(info.round === 85 && info.saved === 85 && st.batchSize === 8 && st.order.join() === IDENT.join() && st.tray.join() === IDENT.slice(0, 8).join(),
      `保存してあるレベル（85）のままで、トレイは8個・BRIEF.md の固定順（${st.tray.join(',')}）`);
    const b0 = await h.api(() => WorldPuzzle.debug.borders());
    check(b0.mode === 'all', `境界線は常時表示（レベル85 なら持っている間だけ周辺。いまは ${b0.mode}）`);
    await sleep(1600);
    const hc = await h.api(() => WorldPuzzle.debug.hints().current);
    check(hc && hc.cfg.band === 'early' && hc.icons.some((i) => i.shown), `お助けアイコンの自動提示も出る（前半帯、${hc ? hc.icons.filter((i) => i.shown).length : 0}個）`);
    const tray = await h.trayReady();
    const p = tray.find((x) => x.order === 4) || tray[0]; // 中国（東アジア）
    const v0 = await h.view();
    await h.hold(p);
    const v1 = await h.view(), z = await h.api((o) => WorldPuzzle.debug.zoomTarget(o), p.order);
    const tg = await h.target(p.order);
    const vlog = await h.api(() => WorldVoice.debug.log().filter((e) => e.kind === 'hold').map((e) => e.id));
    const kana = await h.api(() => WorldKana.debug.state());
    const sameZ = z && z1 && Math.abs(z.s / z1.s - 1) < 1e-6 && Math.abs(z.tx - z1.tx) < 0.5 && Math.abs(z.ty - z1.ty) < 0.5;
    check(v1.s > v0.s * 1.3 && Math.abs(v1.s / z.s - 1) < 1e-3 && sameZ,
      `持つと自動ズームする（${NAME[p.order]}: ${(v1.s / v0.s).toFixed(2)}倍。寄り先は通常のレベル1と同じ = 地域の範囲）`);
    const g = await h.api(() => WorldPuzzle.debug.glow()), b1 = await h.api(() => WorldPuzzle.debug.borders());
    check(g === null && b1.mode === 'all', 'ヒントの光（半球）は使わず、持っている間も境界線はいつもの全体表示');
    check(vlog.includes(p.order) && kana.text === tg.kana, `国名の音声（hold）とひらがな（${kana.text}）も通常通り`);
    await h.page.mouse.up();
    await h.settled();
    check(h.errors.length === 0, 'ページエラーなし' + (h.errors.length ? ': ' + h.errors.slice(0, 3).join(' | ') : ''));
    await h.context.close();
  }
  {
    // ヒントの光の期間（L26–40）のレベルでも、やさしいモードでは半球の光を使わない（強い介助は自動ズーム）
    const h = await open(browser, { level: 30, easy: true });
    await sleep(300);
    const tray = await h.trayReady();
    const v0 = await h.view();
    await h.hold(tray[0]);
    const g = await h.api(() => WorldPuzzle.debug.glow()), tr = await h.api(() => WorldPuzzle.debug.glowTrace()), v1 = await h.view();
    check(g === null && tr === null && v1.s > v0.s, 'レベル30（ふだんは半球が光る）でも、やさしいモードでは光らずに自動ズームする');
    await h.page.mouse.up();
    await h.settled();
    await h.context.close();
  }

  // ================= C / D =================
  console.log('\n[C] 正解の光（近いほど強く） ／ [D] 強い吸着（通常の約2.75倍）');
  {
    const h = await open(browser, { level: 70, easy: true });
    await sleep(400);
    let tray = await h.trayReady();
    // 光りはじめる距離（r0）の外の点が地図の中にとれるピースを選ぶ。地図の反対の端に分かれた部分のある国（ロシア・アメリカ）は、
    // 持っているピースの分かれた部分が別の所に描かれるので、ここでは使わない（G で確かめる）
    const plain = [];
    for (const x of tray) if (!(await h.api((o) => WorldPuzzle.debug.wrappedParts(o).length, x.order))) plain.push(x);
    let p = null, t = null, g0 = null;
    for (const cand of plain) {
      await h.hold(cand);
      t = await h.target(cand.order);
      g0 = await h.glow();
      if (g0 && (await h.spot(cand.order, g0.r0 * 1.15))) { p = cand; break; }
      await h.page.mouse.up();
      await h.settled();
      await h.trayReady();
    }
    check(!!p, `光りはじめる距離の外から試せるピースがある（${p ? NAME[p.order] : 'なし'}）`);
    if (p) {
      check(Math.abs(t.nowTolPx / t.tolPx - 2.75) < 0.01 && Math.abs(t.easyTolPx - t.nowTolPx) < 1e-6 && Math.abs(g0.r1 - t.nowTolPx) < 0.5,
        `はまる範囲は通常の 2.75 倍（${t.tolPx.toFixed(0)}px → ${t.nowTolPx.toFixed(0)}px）で、光の「いちばん強い距離」と同じ`);
      // 遠く（光りはじめる距離の外）から近づける。f は「はまる範囲」を 1 とした距離
      const r0f = g0.r0 / t.nowTolPx;
      const fs_ = [r0f * 1.15, r0f * 0.8, Math.max(1.6, r0f * 0.5), 1.3, 0.9, 0.5, 0.1];
      const rows = [];
      for (const [i, f] of fs_.entries()) {
        const sp = await h.spot(p.order, t.nowTolPx * f);
        if (!sp) continue;
        await h.moveCenter(sp.x, sp.y);
        const g = await h.glow();
        rows.push({ f, k: g ? g.k : -1, a: g ? g.alpha : -1, ready: !!(g && g.ready), d: g ? g.d : -1, want: t.nowTolPx * f });
        if (i === 2) await h.shot('glow-near.png');
        if (f === 0.5) await h.shot('glow-ready.png');
      }
      const ks = rows.map((r) => r.k);
      check(rows.length >= 6 && rows.every((r) => Math.abs(r.d - r.want) < 2), `光の距離はピースの中心と正解の位置の距離（${rows.map((r) => `${r.d.toFixed(0)}/${r.want.toFixed(0)}`).join(' ')} px）`);
      check(rows.length >= 6 && rows[0].k === 0 && ks.every((k, i) => !i || k >= ks[i - 1] - 1e-9) && ks[ks.length - 1] === 1,
        `ピースが近づくほど正解の位置が強く光る（遠いと 0 → ${rows.map((r) => r.k.toFixed(2)).join(' → ')}）`);
      check(rows.filter((r) => r.f <= 0.9).every((r) => r.ready) && rows.filter((r) => r.f >= 1.3).every((r) => !r.ready), '離せばはまる範囲に入ったら「はまる」状態（いちばん強い光）');
      // 画素: 正解の国の内側の点（拡大後の表示の形の点）が黄色く光る（光を塗った直後に読む。ピースに隠れる所も）
      const pts = (await h.api((o) => WorldPuzzle.debug.countryPoints(o), p.order)).filter((q) => q.x > 0 && q.x < 1366 && q.y > 0).slice(0, 60);
      await h.api((ps) => WorldPuzzle.debug.traceEasyGlow({ points: ps.map((q) => [q.x, q.y]) }), pts);
      await sleep(150);
      const gp = await h.glow();
      await h.api(() => WorldPuzzle.debug.traceEasyGlow(null));
      const px = gp && gp.px ? gp.px.points : [];
      const lay = await h.lay();
      const inMap = pts.map((q, i) => ({ q, c: px[i] })).filter((o) => o.q.y < lay.mapH);
      const yellow = inMap.filter((o) => isGlow(o.c));
      check(inMap.length > 0 && yellow.length >= inMap.length * 0.95,
        `正解の国が黄色く光っている（${yellow.length}/${inMap.length} 点。色の例 ${inMap.slice(0, 3).map((o) => (o.c || []).join(',')).join(' / ')}）`);
      // じっとしていても脈打つ
      const al = [];
      for (let i = 0; i < 8; i++) { al.push((await h.glow()).alpha); await sleep(90); }
      check(Math.max(...al) - Math.min(...al) > 0.05, `はまる範囲でじっとしていると、光がゆっくり脈打つ（${Math.min(...al).toFixed(2)}〜${Math.max(...al).toFixed(2)}）`);
      // 通常の 2.5 倍ずれた所で離す → はまる
      const sp = await h.spot(p.order, t.tolPx * 2.5);
      check(!!sp, `通常の範囲の 2.5 倍（${(t.tolPx * 2.5).toFixed(0)}px）ずれた点が地図の中にとれる`);
      if (sp) await h.moveCenter(sp.x, sp.y);
      await h.page.mouse.up();
      await h.waitIdle();
      const st = await h.status();
      check(st.placed === 1 && !(await h.glow()), `通常の範囲の 2.5 倍ずれて離してもはまる。離すと光は消える（はまった数 ${st.placed}）`);
      await h.settled();
      // やさしいモードの範囲のすぐ外 → はまらない（光ってはいる）
      tray = await h.trayReady();
      let done = false;
      for (const q of tray) {
        if (await h.api((o) => WorldPuzzle.debug.wrappedParts(o).length, q.order)) continue;
        await h.hold(q);
        const tq = await h.target(q.order);
        const so = await h.spot(q.order, tq.nowTolPx * 1.12);
        if (!so) { await h.page.mouse.up(); await h.settled(); await h.trayReady(); continue; }
        await h.moveCenter(so.x, so.y);
        const gOut = await h.glow();
        await h.page.mouse.up();
        await h.waitIdle();
        const st2 = await h.status();
        check(st2.placed === 1 && gOut && !gOut.ready && gOut.k > 0.8,
          `やさしいモードの範囲の外（${(tq.nowTolPx * 1.12).toFixed(0)}px、${NAME[q.order]}）では、光ってはいても（${gOut ? gOut.k.toFixed(2) : '-'}）はまらない`);
        done = true;
        break;
      }
      check(done, 'やさしいモードの範囲のすぐ外の点がとれるピースがある');
    }
    check(h.errors.length === 0, 'ページエラーなし' + (h.errors.length ? ': ' + h.errors.slice(0, 3).join(' | ') : ''));
    await h.context.close();
  }
  {
    // 比べる: 通常のレベル1では、同じ 2.5 倍ずれではまらない・正解の光も出ない
    const h = await open(browser, { level: 1 });
    await sleep(400);
    const tray = await h.trayReady();
    let tested = false;
    for (const p of tray) {
      if (await h.api((o) => WorldPuzzle.debug.wrappedParts(o).length, p.order)) continue;
      await h.hold(p);
      const t = await h.target(p.order);
      const sp = await h.spot(p.order, t.tolPx * 2.5);
      if (!sp) { await h.page.mouse.up(); await h.settled(); await h.trayReady(); continue; }
      await h.moveCenter(sp.x, sp.y);
      const g = await h.glow();
      await h.page.mouse.up();
      await h.waitIdle();
      check((await h.status()).placed === 0 && g === null && Math.abs(t.nowTolPx - t.tolPx) < 1e-6,
        `通常のレベル1では、2.5 倍ずれて離すとはまらず、正解の光も出ない（${NAME[p.order]}）`);
      tested = true;
      break;
    }
    check(tested, '通常のレベル1で 2.5 倍ずれた点がとれるピースがある');
    await h.context.close();
  }

  // ================= E =================
  console.log('\n[E] レベルとは独立（進み・保存に影響しない）');
  {
    const h = await open(browser, { level: 40, easy: true });
    await sleep(400);
    await h.api(() => WorldPuzzle.autoSolve(0));
    await sleep(500);
    let info = await h.level(), stored = await h.stored();
    check(info.done && info.easyRound && info.saved === 40 && stored.level === '40' && (await h.btn()).text === 'やさしい',
      `やさしいモードで完成してもレベルは上がらず、保存も 40 のまま（完成後の info.saved ${info.saved}）`);
    // 完成後に OFF → その場で保存してあるレベルの新しい回
    await h.mouseLong();
    info = await h.level();
    let st = await h.status();
    check(!info.easy && !info.done && !info.easyRound && info.round === 40 && st.placed === 0 && st.batchSize === (await h.api(() => WorldLevel.params(40).batch)) && (await h.btn()).text === 'Lv40',
      '完成後に長押しで OFF にすると、その場でレベル 40 の新しい回が始まる');
    // ふつうの回はいつも通りレベルが上がる
    await h.api(() => WorldPuzzle.autoSolve(0));
    await sleep(500);
    info = await h.level();
    check(info.done && !info.easyRound && info.saved === 41 && (await h.stored()).level === '41', 'やさしいモードを使わない回は、今まで通り完成でレベルが上がる（40 → 41）');
    check(h.errors.length === 0, 'ページエラーなし' + (h.errors.length ? ': ' + h.errors.slice(0, 3).join(' | ') : ''));
    await h.context.close();
  }
  {
    // 途中で切り替える（レベル70: ふだんはトレイ4個・ランダムな出題順）
    const h = await open(browser, { level: 70 });
    await sleep(400);
    let tray = await h.trayReady();
    await h.place(tray[0]);
    await h.settled();
    const mid0 = await h.status();
    await h.mouseLong();
    let info = await h.level();
    const mid1 = await h.status(), P = await h.params();
    const rest0 = mid0.order.slice(mid0.dealt), rest1 = mid1.order.slice(mid1.dealt);
    check(info.easy && info.easyRound && mid1.placed === 1 && mid1.dealt === mid0.dealt && JSON.stringify(mid1.tray) === JSON.stringify(mid0.tray) &&
      mid1.order.slice(0, mid1.dealt).join() === mid0.order.slice(0, mid0.dealt).join() && P.easy && P.zoom === 0,
      '途中で ON にすると、はめた国・いまのトレイ・配った分の出題順はそのままで、介助がやさしいモードに変わる');
    check(rest1.join() === rest0.slice().sort((a, b) => a - b).join(),
      `まだ配っていない国は BRIEF.md の固定順に並べ直す（${rest1.slice(0, 8).join(',')}…）`);
    // いまのトレイ（4個）を全部はめると、次のトレイから8個
    await h.api((n) => WorldPuzzle.autoSolve(0, n), mid1.dealt);
    await sleep(500);
    tray = await h.trayReady();
    let st = await h.status();
    check(st.batchSize === 8 && st.tray.join() === rest1.slice(0, 8).join(), `次のトレイから8個・固定順（${st.tray.join(',')}）`);
    // 途中で OFF に戻す
    const before = await h.status();
    await h.mouseLong();
    info = await h.level();
    const P2 = await h.params(), after = await h.status();
    check(!info.easy && info.easyRound && P2.level === 70 && !P2.easy && P2.zoom === null && P2.batch === 4,
      '途中で OFF に戻すと、介助はレベル 70 に戻る（ズームなし・トレイは次から4個）');
    check(after.order.slice(after.dealt).slice().sort((a, b) => a - b).join() === before.order.slice(before.dealt).slice().sort((a, b) => a - b).join() &&
      JSON.stringify(after.tray) === JSON.stringify(before.tray), 'OFF に戻しても、いまのトレイはそのまま・まだ配っていない国は同じ顔ぶれ');
    await h.api((n) => WorldPuzzle.autoSolve(0, n), after.dealt);
    await sleep(500);
    await h.trayReady();
    st = await h.status();
    check(st.batchSize === 4 && st.tray.length === 4, `OFF に戻した後は、次のトレイから元の数（${st.tray.length}個）`);
    // 途中で一度でもやさしいモードにした回は、完成してもレベルを上げない
    await h.api(() => WorldPuzzle.autoSolve(0));
    await sleep(500);
    info = await h.level();
    check(info.done && info.easyRound && info.saved === 70 && (await h.stored()).level === '70', '途中で一度でもやさしいモードにした回は、完成してもレベルを上げない（70 のまま）');
    check(h.errors.length === 0, 'ページエラーなし' + (h.errors.length ? ': ' + h.errors.slice(0, 3).join(' | ') : ''));
    await h.context.close();
  }

  // ================= F =================
  console.log('\n[F] モード中の表');
  {
    const h = await open(browser, { level: 55, easy: true });
    await sleep(400);
    const tray = await h.trayReady();
    await h.place(tray[0]);
    await h.settled();
    await h.page.click('#level-toggle');
    await sleep(200);
    const box = await h.api(() => {
      const b = document.querySelector('.level-easy'), g = document.querySelector('.level-grid');
      return b && { text: b.innerText.replace(/\s+/g, ' '), start: !!b.querySelector('[data-choice="easy-restart"]'), wide: b.getBoundingClientRect().width - g.getBoundingClientRect().width, pending: document.querySelectorAll('.level-cell.pending').length };
    });
    await h.shot('easy-picker.png');
    check(box && box.start && /やさしいモード/.test(box.text) && box.wide <= 0.5, `モード中は表の上に「やさしいモードで最初から」（${box && box.text}。表の幅は広げない）`);
    await h.page.click('[data-choice="easy-restart"]');
    await sleep(300);
    let info = await h.level();
    check(info.easy && info.placed === 0 && !(await h.overlay()) && info.saved === 55 && (await h.status()).batchSize === 8, '「やさしいモードで最初から」で、やさしいモードのまま新しい回（レベルは 55 のまま）');
    await h.page.click('#level-toggle');
    await sleep(200);
    await h.page.click('.level-cell[data-level="30"]');
    await sleep(300);
    info = await h.level();
    const b = await h.btn();
    check(!info.easy && info.round === 30 && info.saved === 30 && info.placed === 0 && b.text === 'Lv30' && (await h.stored()).easy === '0',
      '数字を選ぶと、やさしいモードを終えてそのレベル（30）で始める');
    check(h.errors.length === 0, 'ページエラーなし' + (h.errors.length ? ': ' + h.errors.slice(0, 3).join(' | ') : ''));
    await h.context.close();
  }

  // ================= G =================
  console.log('\n[G] 世界版の差分: 複数ポリゴンの国・地図の反対の端に分かれた部分・最低サイズ化で拡大した国');
  {
    const h = await open(browser, { level: 40, easy: true });
    await sleep(400);
    // ロシア（チュクチが左端）・アメリカ（アラスカ・ハワイ、アリューシャン西部が右端）・インドネシア（多くの島）
    for (const order of [1, 3, 11]) {
      const st = await h.status();
      if (st.placed < order - 1) { await h.api((n) => WorldPuzzle.autoSolve(0, n), order - 1); await sleep(500); }
      const tray = await h.trayReady();
      const p = tray.find((x) => x.order === order);
      if (!p) { check(false, `${NAME[order]}がトレイに出ない`); continue; }
      await h.hold(p);
      // 全ポリゴンを画面に入れるため、持ったまま全体表示にする（検証用の操作。自動ズームで寄った範囲には分かれた部分が入らない）
      await h.api(() => WorldPuzzle.debug.fit());
      await sleep(200);
      const parts = (await h.api((o) => WorldPuzzle.debug.partPoints(o), order)).filter((q) => q.inMap).sort((a, b) => b.area - a.area).slice(0, 40);
      const t = await h.target(order);
      await h.moveCenter(t.x, t.y);
      await h.api((ps) => WorldPuzzle.debug.traceEasyGlow({ points: ps.map((q) => [q.x, q.y]) }), parts);
      await sleep(150);
      const g = await h.glow();
      await h.api(() => WorldPuzzle.debug.traceEasyGlow(null));
      if (order === 1) await h.shot('glow-russia.png');
      const px = g && g.px ? g.px.points : [];
      const dark = parts.filter((q, i) => !isGlow(px[i]));
      const wrapped = parts.filter((q) => q.wrapped);
      check(g && g.ready && g.k === 1 && parts.length > 0 && dark.length === 0 && (order === 11 || wrapped.length > 0),
        `${NAME[order]}: 正解の位置で、全ポリゴン ${parts.length} か所（地図の反対の端に分かれた部分 ${wrapped.length}）が光る` +
        (dark.length ? `（光らない ${dark.length} か所: ${dark.slice(0, 5).map((q) => `#${q.part}${q.wrapped ? '(分)' : ''}@${Math.round(q.x)},${Math.round(q.y)}`).join(' ')}）` : ''));
      if (order === 1) {
        // ロシアは面積最大ポリゴンが広いが、そのまま全体を光らせる（範囲を絞らない）
        const box = await h.api(() => { const D = WorldPuzzle.debug, pp = D.partPoints(1); return { minX: Math.min(...pp.map((q) => q.x)), maxX: Math.max(...pp.map((q) => q.x)) }; });
        check(box.maxX - box.minX > 1366 * 0.6, `ロシアは地図の端から端まで（${Math.round(box.minX)}〜${Math.round(box.maxX)}px）全体が光る（範囲を絞らない）`);
      }
      await h.page.mouse.up();
      await h.waitIdle();
      check((await h.status()).placed === order, `${NAME[order]}: 正解の位置で離すとはまる`);
      await h.settled();
    }
    // 韓国（最低サイズ化で拡大）: 拡大後の表示の形で光り、はまる距離も拡大後の大きさが基準
    {
      const order = 35;
      await h.api((n) => WorldPuzzle.autoSolve(0, n), order - 1);
      await sleep(600);
      const tray = await h.trayReady();
      const p = tray.find((x) => x.order === order);
      if (!p) check(false, `${NAME[order]}がトレイに出ない`);
      else {
        await h.hold(p);
        const t = await h.target(order);
        const ip = await h.api(() => WorldPuzzle.debug.insidePoint('KOR'));
        const row = { x0: Math.round(ip.x - ip.wPx / 2 - 40), x1: Math.round(ip.x + ip.wPx / 2 + 40), y: Math.round(ip.y) };
        const pts = (await h.api((o) => WorldPuzzle.debug.countryPoints(o), order)).slice(0, 60);
        await h.moveCenter(t.x, t.y);
        await h.api(([ps, r]) => WorldPuzzle.debug.traceEasyGlow({ points: ps.map((q) => [q.x, q.y]), rows: [r] }), [pts, row]);
        await sleep(150);
        const g = await h.glow();
        await h.api(() => WorldPuzzle.debug.traceEasyGlow(null));
        await h.shot('glow-korea.png');
        const rowPx = g && g.px ? g.px.rows[0] : null;
        const run = runAt(rowPx, Math.round(ip.x) - row.x0, isGlow);
        const yellow = g && g.px ? g.px.points.filter(isGlow).length : 0;
        check(t.mag > 1.2 && run >= ip.wPx * 0.9 && run <= ip.wPx + 20 && yellow >= pts.length * 0.95,
          `${NAME[order]}（最低サイズ化 ×${r2(t.mag)}）: 拡大後の表示の形で光る（中心を通る横の幅: 光 ${run}px・拡大後の形 ${Math.round(ip.wPx)}px。` +
          `実寸の形なら約 ${Math.round(ip.wPx / t.mag)}px。形の内側の点 ${yellow}/${pts.length} が光る）`);
        check(g && Math.abs(g.r1 - t.nowTolPx) < 0.5 && Math.abs(t.nowTolPx / t.tolPx - 2.75) < 0.01,
          `${NAME[order]}: はまる距離（${t.nowTolPx.toFixed(0)}px）は、拡大後の大きさで決まる通常の範囲（${t.tolPx.toFixed(0)}px）の 2.75 倍`);
        const sp = await h.spot(order, t.nowTolPx * 0.95);
        if (sp) await h.moveCenter(sp.x, sp.y);
        await h.page.mouse.up();
        await h.waitIdle();
        check(!!sp && (await h.status()).placed === order, `${NAME[order]}: はまる距離の 0.95 倍ずれて離してもはまる`);
      }
    }
    check(h.errors.length === 0, 'ページエラーなし' + (h.errors.length ? ': ' + h.errors.slice(0, 3).join(' | ') : ''));
    check(h.outside.length === 0, '外部リソースへのアクセスなし' + (h.outside.length ? ': ' + h.outside.slice(0, 3).join(' ') : ''));
    await h.context.close();
  }

  // ================= H =================
  console.log('\n[H] 画面の大きさ: 幅の広い「やさしい」ボタンと国名の帯が重ならない');
  for (const vp of [{ width: 1366, height: 1024 }, { width: 1133, height: 744 }, { width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
    const h = await open(browser, { level: 70, easy: true, viewport: vp });
    await sleep(300);
    const tray = await h.trayReady();
    // 最初のトレイでいちばん長い国名（オーストラリア）を持って帯を出す（タップ: 動かさずに離す）
    const p = tray.find((x) => x.order === 6) || tray[0];
    await h.page.mouse.move(p.x, p.y);
    await h.page.mouse.down();
    await sleep(200);
    await h.page.mouse.up();
    await sleep(400);
    const r = await h.api(() => {
      const band = document.getElementById('kana-band'), br = band.getBoundingClientRect();
      const bs = Array.from(document.querySelectorAll('#voice-toggle, #kana-toggle, #level-toggle')).map((b) => b.getBoundingClientRect());
      const hit = bs.some((q) => br.left < q.right && br.right > q.left && br.top < q.bottom && br.bottom > q.top);
      const lv = document.getElementById('level-toggle');
      return { hit, text: band.innerText, visible: !band.hidden, lvW: lv.getBoundingClientRect().width, lvText: lv.innerText.replace(/\s+/g, '') };
    });
    check(r.visible && !r.hit && r.lvText === 'やさしい', `${vp.width}×${vp.height}: 帯「${r.text}」とボタン（「やさしい」幅 ${Math.round(r.lvW)}px）が重ならない`);
    if (vp.width === 390) await h.shot('easy-phone.png');
    await h.context.close();
  }

  await browser.close();
  console.log(`\nスクリーンショット: ${outDir}`);
  console.log(failures ? `NG ${failures} 件` : 'すべて OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
