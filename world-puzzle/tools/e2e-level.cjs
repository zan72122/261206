// 難易度（BRIEF3、レベル1〜99）の E2E テスト（Playwright + Chromium）
//
//   node tools/e2e-level.cjs [スクリーンショットの出力先]
//
// iPad 横画面（1366×1024）相当で index.html を file:// で開き、各易化が仕様どおりに効く／外れていることを、
// 実際の操作と画面の画素で確かめる（都道府県版 pref-puzzle/tools/e2e-level.cjs と同じ組み立て）。
//   [A] 何も保存されていない初回はレベル1。固定UIは音声・「あ」・レベルの3個。L1 のトレイは BRIEF.md の固定順で8か国
//   [B] 自動ズーム（L1〜25）: 持つと地域に寄り、はめる／トレイに戻す／違う所で離すと選ぶ前の表示に戻る。
//       戻る途中で地図を自分で動かすと、その回の自動ズームと復元をやめる。範囲は 地域 → 隣接地域まで → 半球 → ほぼ全世界、
//       L26 からはズームしない
//   [C] ヒントの光（L26〜40）: 持つとその国のある半球（東/西）が光る。強さ・時間が弱まり、L41 からは光らない。
//       強さは、ゲームが光を描いたフレームの記録（塗った不透明度・範囲と、塗った直後の #fx の画素）で見る（読む時刻に左右されないように）
//   [D] トレイ（L41〜75）: 数 8→4、固定順の崩し方。レベル1を実際のドラッグで最後まで（トレイ 8×5、毎回ズームして戻る）
//   [E] 境界線（L76〜99）: 常に表示 → 持っている間だけ正解の周辺 → 持っている間だけ全体 → 非表示（対象国の輪郭だけごく薄く）。
//       海岸線・はまった国の輪郭は常に表示。99 をクリアしても 99
//   [G] レベルを選ぶ表と、途中で変えたときの確認（続ける／レベルを変える）・保存
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const Geo = require('../js/geo.js');
const Lv = require('../js/difficulty.js');

const ROOT = path.join(__dirname, '..');
const outDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'world-puzzle-level-'));
fs.mkdirSync(outDir, { recursive: true });
const url = pathToFileURL(path.join(ROOT, 'index.html')).href;
const rootUrl = pathToFileURL(ROOT).href;
const KEY = 'world-puzzle-level';

const world = Geo.buildWorld(JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'world_countries_simplified.geojson'), 'utf8')));
const nameOf = (iso) => (world.byIso[iso] ? world.byIso[iso].nameJa || world.byIso[iso].nameEn : iso);
const isoOf = (order) => world.byOrder[order].iso;

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg);
  else { failures++; console.log('  NG   ' + msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const near = (a, b, rel) => Math.abs(a - b) <= Math.abs(b) * (rel || 1e-6) + 1e-9;

// 隣り合う2国の国境上の点（両国が共有する頂点が長く続く区間の真ん中）。国境が描かれているかを画素で見るのに使う。キーは 'ISO-ISO'（ABC順）
const pairPoint = (() => {
  const key = (x, y) => x.toFixed(6) + ',' + y.toFixed(6);
  const owners = new Map();
  world.countries.forEach((c) => c.parts.forEach((pt) => pt.rings.forEach((r) => {
    for (let i = 0; i < r.length; i += 2) {
      const k = key(r[i], r[i + 1]);
      if (!owners.has(k)) owners.set(k, new Set());
      owners.get(k).add(c.iso);
    }
  })));
  const best = new Map();
  world.countries.forEach((c) => c.parts.forEach((pt) => pt.rings.forEach((r) => {
    const n = r.length / 2;
    let run = [];
    const flush = () => {
      if (run.length >= 5) {
        const q = run.q, k = [c.iso, q].sort().join('-'), mid = run[Math.floor(run.length / 2)];
        if (!best.has(k) || best.get(k).len < run.length) best.set(k, { len: run.length, x: r[2 * mid], y: r[2 * mid + 1] });
      }
      run = [];
    };
    for (let i = 0; i < n; i++) {
      const o = owners.get(key(r[2 * i], r[2 * i + 1]));
      const q = o.size === 2 ? [...o].find((id) => id !== c.iso) : null;
      if (q && run.length && run.q === q) run.push(i);
      else { flush(); if (q) { run = [i]; run.q = q; } }
    }
    flush();
  })));
  return best;
})();
const isTargetIso = (iso) => !!(world.byIso[iso] && world.byIso[iso].isTarget);

async function open(browser, { level = null, dpr = 1 } = {}) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 1024 }, deviceScaleFactor: dpr, hasTouch: true });
  // 保存してあるレベル（最初の読み込みのときだけ入れる。読み込み直しでは保存されたものを使う）
  if (level != null) {
    await context.addInitScript(([k, v]) => {
      if (!sessionStorage.getItem('__lv')) { localStorage.setItem(k, String(v)); sessionStorage.setItem('__lv', '1'); }
    }, [KEY, level]);
  }
  const page = await context.newPage();
  const errors = [], outside = [];
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (/Failed to load resource/.test(m.text()) && /\/audio\//.test((m.location() || {}).url || '')) return; // まだ audio/ に無い音声（BRIEF2: 無音で続行）
    errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => { if (!r.url().startsWith(rootUrl) && !r.url().startsWith('data:')) outside.push(r.url()); });
  await page.goto(url);
  await page.evaluate(() => WorldPuzzle.ready);
  const api = (fn, arg) => page.evaluate(fn, arg);
  const h = {
    page, context, errors, outside, api,
    status: () => api(() => WorldPuzzle.status()),
    info: () => api(() => WorldPuzzle.level()),
    view: () => api(() => WorldPuzzle.debug.view()),
    lay: () => api(() => WorldPuzzle.debug.layout()),
    target: (o) => api((i) => WorldPuzzle.debug.target(i), o),
    zoomTarget: (o) => api((i) => WorldPuzzle.debug.zoomTarget(i), o),
    glow: () => api(() => WorldPuzzle.debug.glow()),
    borders: () => api(() => WorldPuzzle.debug.borders()),
    near: (o, k) => api(([i, n]) => WorldPuzzle.debug.near(i, n), [o, k]),
    stored: () => api((k) => localStorage.getItem(k), KEY),
    buttonText: () => api(() => document.getElementById('level-toggle').innerText.replace(/\s+/g, '')),
    async start(n) { await api((v) => WorldPuzzle.startRound(v), n); await sleep(50); return h.trayReady(); },
    async waitIdle() { await page.waitForFunction(() => WorldPuzzle.debug.isIdle(), null, { timeout: 8000 }); await sleep(30); },
    async settled() { await page.waitForFunction(() => WorldPuzzle.debug.isIdle() && !WorldPuzzle.debug.viewAnimating(), null, { timeout: 8000 }); await sleep(120); },
    async mapCurrent() { await page.waitForFunction(() => WorldPuzzle.debug.mapState().current, null, { timeout: 8000 }); },
    async trayReady() {
      await page.waitForFunction(() => WorldPuzzle.debug.isIdle() && WorldPuzzle.debug.trayPieces().every((p) => p.state !== 'tray' || p.ready), null, { timeout: 8000 });
      return (await api(() => WorldPuzzle.debug.trayPieces())).filter((p) => p.state === 'tray');
    },
    // ピースを（中心で）持って (x, y) へ動かす（離さない）
    async hold(piece, x, y, wait = 0) {
      await page.mouse.move(piece.x, piece.y);
      await page.mouse.down();
      await page.mouse.move(x, y, { steps: 6 });
      if (wait) await sleep(wait);
    },
    async release(x, y) {
      if (x != null) await page.mouse.move(x, y, { steps: 4 });
      await sleep(60);
      await page.mouse.up();
    },
    // 持って、自動ズームが終わってから、そのときの表示での正解位置で離す
    async place(piece) {
      await h.hold(piece, piece.x, piece.y - 60, 0);
      await page.waitForFunction(() => !WorldPuzzle.debug.viewAnimating(), null, { timeout: 4000 });
      const t = await h.target(piece.order);
      await h.release(t.x, t.y);
      await h.waitIdle();
    },
    async screenOf(wx, wy) { const v = await h.view(); return { x: wx * v.s + v.tx, y: wy * v.s + v.ty }; },
    // 画面の点のまわり 3×3（CSS px）の地図の色。dark: 国境の線の色の画素がある、land: すべて陸地（線なし）の色
    async mapPxMany(pts) {
      await h.mapCurrent();
      return api((list) => list.map(([cx, cy]) => {
        const lum = [];
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const p = WorldPuzzle.debug.mapPixel(cx + dx, cy + dy); lum.push(Math.max(p[0], p[1], p[2])); }
        const min = Math.min(...lum);
        return { dark: min < 160, land: min >= 185, min };
      }), pts);
    },
    async pairPx(k) {
      const p = pairPoint.get(k), s = await h.screenOf(p.x, p.y);
      return Object.assign((await h.mapPxMany([[s.x, s.y]]))[0], s);
    },
    fxAlpha: (x, y) => api(([a, b]) => WorldPuzzle.debug.fxPixel(a, b)[3], [x, y]),
    async visibleBox() { const v = await h.view(), L = await h.lay(); return [-v.tx / v.s, -v.ty / v.s, (L.W - v.tx) / v.s, (L.mapH - v.ty) / v.s]; },
    shot: (name) => page.screenshot({ path: path.join(outDir, name) })
  };
  return h;
}

const inside = (a, b) => a[0] >= b[0] - 1e-6 && a[1] >= b[1] - 1e-6 && a[2] <= b[2] + 1e-6 && a[3] <= b[3] + 1e-6;
const sameView = (a, b) => near(a.s, b.s, 1e-6) && Math.abs(a.tx - b.tx) < 0.01 && Math.abs(a.ty - b.ty) < 0.01;

(async () => {
  const browser = await chromium.launch();
  const pages = [];
  const track = (h) => { pages.push(h); return h; };

  // ================= A =================
  console.log('\n[A] 初回（保存なし）');
  const h1 = track(await open(browser, { dpr: 2 }));
  {
    const info = await h1.info();
    check(info.round === 1 && (await h1.stored()) === '1', '何も保存されていなければレベル1で始まり、保存する');
    const ui = await h1.api(() => Array.from(document.querySelectorAll('button')).map((b) => { const r = b.getBoundingClientRect(); return { id: b.id, x: r.x, y: r.y, w: r.width, h: r.height }; }));
    check(ui.map((b) => b.id).join() === 'voice-toggle,kana-toggle,level-toggle', '固定UIは音声・「あ」・レベルの3個だけ');
    const lb = ui[2];
    check((await h1.buttonText()) === 'Lv1' && lb.h <= 40 && lb.w <= 70 && lb.y < 30 && lb.x > 1366 - 200 && lb.x + lb.w <= ui[1].x - 8,
      `レベルのボタンは「あ」の左の小さな数字表示（${lb.w.toFixed(0)}×${lb.h.toFixed(0)}px、「${await h1.buttonText()}」）`);
    const tray = await h1.trayReady();
    check(tray.length === 8 && JSON.stringify(tray.map((p) => p.order)) === '[1,2,3,4,5,6,7,8]' && JSON.stringify((await h1.status()).order) === JSON.stringify(Array.from({ length: 40 }, (_, i) => i + 1)),
      `L1: トレイは8か国で、BRIEF.md の固定順（${tray.map((p) => nameOf(isoOf(p.order))).join('・')}）が左から`);
    check((await h1.borders()).mode === 'all' && (await h1.pairPx('DEU-FRA')).dark, 'L1: 国境は常に表示（ドイツ・フランスの国境に線がある）');
    await h1.shot('L01-start.png');
  }

  // ================= B =================
  console.log('\n[B] 自動ズーム（L1〜25）');
  {
    const h = h1;
    const fit = await h.view();
    let tray = await h.trayReady();
    let p = tray[0]; // ロシア
    await h.hold(p, p.x, p.y - 80, 650);
    let v = await h.view();
    const zt = await h.zoomTarget(p.order);
    const c = world.byOrder[p.order];
    const K = Lv.zoomBoxes(world, c);
    const vis = await h.visibleBox();
    check(sameView(v, zt) && v.s > fit.s * 1.5 && (await h.api(() => WorldPuzzle.debug.zoomHome())) !== null,
      `L1: ${c.nameJa}を持つと、その地域（${Lv.REGIONS[Lv.regionOf(c)].name}）に寄る（全体表示の ${(v.s / fit.s).toFixed(2)} 倍）`);
    check(inside(K[0], vis) && !inside(K[1], vis), 'L1: 映るのはその地域だけ（地域は全部入り、隣接地域までは入らない）');
    check((await h.glow()) === null, 'L1: ズームの間はヒントの光を使わない');
    await h.shot('L01-zoom.png');
    // 正解の位置で離すと、はまってから元の表示へ戻る
    const t = await h.target(p.order);
    await h.release(t.x, t.y);
    await h.settled();
    check((await h.status()).placed === 1 && sameView(await h.view(), fit) && (await h.api(() => WorldPuzzle.debug.zoomHome())) === null, 'L1: はめると選ぶ前の表示（全体表示）に戻る');
    const vlog = await h.api(() => WorldVoice.debug.log().filter((e) => e.kind === 'hold' || e.kind === 'placed').map((e) => e.kind + ':' + e.id));
    check(vlog.includes('hold:' + p.order) && vlog.includes('placed:' + p.order), 'L1: ズームしても持った／はまった音声はそのまま鳴らす');
    // トレイの上に戻しても元に戻る
    tray = await h.trayReady();
    p = tray[0];
    await h.hold(p, p.x + 30, p.y - 20, 500);
    check((await h.view()).s > fit.s * 1.2, '（トレイの上で持っている間もズームしている）');
    await h.release();
    await h.settled();
    check(sameView(await h.view(), fit) && (await h.status()).placed === 1, 'L1: トレイに戻したときも選ぶ前の表示に戻る');
    // 自分で拡大・移動した表示から持って、違う所で離すと、その表示に戻る
    for (let i = 0; i < 2; i++) { await h.page.mouse.move(500, 300); await h.page.mouse.wheel(0, -200); await sleep(150); }
    await h.page.mouse.move(600, 500);
    await h.page.mouse.down();
    await h.page.mouse.move(700, 450, { steps: 5 });
    await h.page.mouse.up();
    await h.settled();
    const before = await h.view();
    tray = await h.trayReady();
    p = tray[0];
    await h.hold(p, p.x, p.y - 80, 600);
    const zv = await h.view();
    const tz = await h.target(p.order); // ズームした表示での正解位置から、画面の中で大きく離れた所で離す
    await h.release(tz.x > 683 ? tz.x - 380 : tz.x + 380, Math.min(Math.max(tz.y, 120), 700));
    await h.settled();
    check(!sameView(zv, before) && sameView(await h.view(), before) && (await h.status()).placed === 1,
      `L1: 自分で拡大・移動していた表示（${(before.s / fit.s).toFixed(2)} 倍）から持って違う所で離すと、その表示に戻る`);
    // むぎ決定: 戻る途中で地図を自分で動かしたら、その回の自動ズームと復元はやめる（子どもの操作を奪わない）
    await h.api(() => WorldPuzzle.debug.fit());
    await h.settled();
    tray = await h.trayReady();
    p = tray[0];
    await h.hold(p, p.x, p.y - 80, 600);
    const zv2 = await h.view();
    await h.release(80, 120); // 違う所で離す → 選ぶ前の表示へ戻りはじめる
    await h.page.mouse.move(700, 400);
    await h.page.mouse.down();
    await h.page.mouse.move(640, 360, { steps: 4 }); // すぐに地図を自分でパン
    await h.page.mouse.up();
    await sleep(800);
    await h.settled();
    const vAfter = await h.view();
    check(!sameView(vAfter, fit) && vAfter.s > fit.s * 1.05 && (await h.api(() => WorldPuzzle.debug.zoomHome())) === null && vAfter.s <= zv2.s + 1e-9,
      `L1: 戻る途中で地図を自分でパンしたら、そこで止まって全体表示へは戻さない（${(vAfter.s / fit.s).toFixed(2)} 倍のまま）`);
    await h.api(() => WorldPuzzle.debug.fit());
    await h.settled();

    // 範囲の広がり: L1 地域 → L12 隣接地域まで → L19 半球 → L25 ほぼ全世界、L26 ズームなし
    const orders = [1, 2, 6, 11, 14, 22, 24, 31, 35, 37, 40];
    const rows = [];
    let mono = true, nest = true;
    for (const o of orders) {
      let prevS = Infinity;
      const cc = world.byOrder[o];
      const row = { 国: cc.nameJa };
      const KK = Lv.zoomBoxes(world, cc);
      for (const L of [1, 6, 12, 19, 25]) {
        await h.api((n) => WorldPuzzle.startRound(n), L);
        const z = await h.zoomTarget(o);
        const lay = await h.lay();
        const box = [-z.tx / z.s, -z.ty / z.s, (lay.W - z.tx) / z.s, (lay.mapH - z.ty) / z.s];
        const want = L === 1 ? KK[0] : L === 12 ? KK[1] : L === 19 ? KK[2] : Lv.regionBox(cc);
        if (!inside(want, box)) nest = false;
        if (z.s > prevS + 1e-9 || z.s < fit.s - 1e-9) mono = false;
        prevS = z.s;
        row['L' + L] = (z.s / fit.s).toFixed(2);
      }
      rows.push(row);
    }
    console.table(rows);
    check(mono, 'L1→L25: どの国もレベルが上がるほどズームが弱まり、全体表示より引かない（倍率は上の表、全体表示に対する倍率）');
    check(nest, 'L1 は地域、L12 は隣接地域まで、L19 は半球（とそれまでの範囲）が映る');
    // 実際に持って確かめる（L12・L25）
    for (const L of [12, 25]) {
      tray = await h.start(L);
      p = tray[0];
      await h.hold(p, p.x, p.y - 80, 650);
      const want = Lv.zoomBoxes(world, world.byOrder[p.order])[L === 12 ? 1 : 0];
      check(sameView(await h.view(), await h.zoomTarget(p.order)) && inside(want, await h.visibleBox()),
        `L${L}: ${nameOf(isoOf(p.order))}を持つと${L === 12 ? '隣接地域まで' : 'ほぼ全世界（地域も入る）'}が映るように寄る（${((await h.view()).s / fit.s).toFixed(2)} 倍）`);
      await h.shot(`L${L}-zoom.png`);
      await h.release();
      await h.settled();
    }
    tray = await h.start(26);
    p = tray[0];
    await h.hold(p, 200, 150, 600);
    check((await h.zoomTarget(p.order)) === null && sameView(await h.view(), fit), 'L26: ズームしない（ズームを使い切ってから光の期間）');
    await h.release();
    await h.settled();
  }

  // ================= C =================
  console.log('\n[C] ヒントの光（L26〜40）');
  {
    const h = h1;
    const fit = await h.view();
    const sample = { east: Geo.project(90, 5), west: Geo.project(-100, 5) }; // 光り具合を見る点（ベンガル湾付近・中米の西の太平洋）
    const rows = [];
    // 光は 0.15秒で点き、点灯時間の最後の3割で消えていくので、仕様どおりの強さで光っているのは持ってから 0.15秒〜点灯時間の7割の間だけ
    // （L40 は 0.6秒なので 0.15〜0.42秒の 0.27秒間）。テストの側で時刻を見計らって画素を読むと、描画の遅い環境（ソフトウェア描画）では
    // この窓を外して減衰中・消えた後を読んでしまう。そこで、ゲームが光を描いたフレームごとの記録（debug.glowTrace: 経過時間・塗った不透明度・
    // 範囲と、塗った直後の #fx の画素）で確かめる。判定の基準（不透明度の誤差 0.02 未満・反対側は 0）は変えない
    const inRect = (r, q) => r[0] <= q.x && q.x <= r[2] && r[1] <= q.y && q.y <= r[3];
    for (const [L, at] of [[26, 600], [33, 450], [40, 280]]) {
      const tray = await h.start(L);
      const p = tray[0];
      const half = Lv.hemiOf(world.byOrder[p.order]), other = half === 'east' ? 'west' : 'east';
      const pin = await h.screenOf(...sample[half]), pout = await h.screenOf(...sample[other]);
      await h.api((pts) => WorldPuzzle.debug.traceGlow(pts), [[pin.x, pin.y], [pout.x, pout.y]]);
      await h.hold(p, 150, 120, at);
      const vHeld = await h.view();
      if (L === 26) await h.shot('L26-glow.png');
      const P = Lv.params(L).glow;
      await sleep(P.duration - at + 250);
      // 持ったまま点灯時間が過ぎた: 光の状態は消え、#fx の画素も 0
      const gone = (await h.glow()) === null && (await h.fxAlpha(pin.x, pin.y)) === 0;
      const tr = await h.api(() => WorldPuzzle.debug.glowTrace());
      const fr = tr ? tr.frames : [];
      const full = fr.filter((f) => near(f.alpha, P.opacity, 1e-9)); // 仕様どおりの強さで塗ったフレーム
      const els = full.map((f) => f.el);
      rows.push({ L, 国: nameOf(isoOf(p.order)), 光る側: half === 'east' ? '東半球' : '西半球', 不透明度: P.opacity.toFixed(3), 点灯秒: (P.duration / 1000).toFixed(2),
        '描いたフレーム(うち規定の強さ)': `${fr.length}(${full.length})`, '規定の強さの時間[ms]': full.length ? `${Math.min(...els).toFixed(0)}–${Math.max(...els).toFixed(0)}` : '-',
        '画素の不透明度(実測)': full.length ? (full[0].px[0] / 255).toFixed(3) : '-', 反対側: fr.length ? Math.max(...fr.map((f) => f.px[1])) : '-' });
      // 状態: 持った国の半球・強さ・点灯時間で光を点けた
      const okState = !!tr && tr.half === half && tr.order === p.order && near(tr.opacity, P.opacity, 1e-9) && near(tr.duration, P.duration, 1e-9);
      // 描画内容: 規定の強さで塗ったフレームがあり、どのフレームも規定より強くなく・点灯時間の内で・その半球だけを塗った
      const okDraw = full.length > 0 && fr.every((f) => f.alpha > 0 && f.alpha <= P.opacity + 1e-12 && f.el < P.duration && inRect(f.rect, pin) && !inRect(f.rect, pout));
      // 画素: 規定の強さで塗った直後の #fx が、光る側は不透明度 P.opacity（誤差 0.02 未満）、反対側はどのフレームでも 0
      const okPx = full.length > 0 && full.every((f) => Math.abs(f.px[0] / 255 - P.opacity) < 0.02) && fr.every((f) => f.px[1] === 0);
      check(okState && okDraw && okPx && sameView(vHeld, fit),
        `L${L}: 持つと${half === 'east' ? '東' : '西'}半球だけがほんのり光る（不透明度 ${P.opacity.toFixed(2)}、${(P.duration / 1000).toFixed(2)}秒、ズームなし。` +
        `光を描いたフレーム ${fr.length}、うち規定の強さ ${full.length}${full.length ? `・そのときの画素 ${(full[0].px[0] / 255).toFixed(3)}` : ''}）`);
      check(gone && fr.length > 0 && fr.every((f) => f.el < P.duration), `L${L}: ${(P.duration / 1000).toFixed(2)}秒で消える（持ったまま）`);
      await h.release();
      await h.settled();
    }
    await h.api(() => WorldPuzzle.debug.traceGlow(null));
    console.table(rows);
    // 西半球の国（アメリカ）でも確かめる
    {
      const tray = await h.start(26);
      const p = tray.find((x) => x.order === 3); // アメリカ（L26 は固定順なので最初のトレイにある）
      await h.hold(p, 150, 120, 500);
      const g = await h.glow();
      const aW = await h.fxAlpha(...Object.values(await h.screenOf(...sample.west))), aE = await h.fxAlpha(...Object.values(await h.screenOf(...sample.east)));
      check(g && g.half === 'west' && aW > 0 && aE === 0, `L26: アメリカ（面積最大ポリゴンの重心が西経）を持つと西半球が光る`);
      await h.release();
      await h.settled();
    }
    const tray = await h.start(41);
    await h.hold(tray[0], 150, 120, 400);
    check((await h.glow()) === null && (await h.api(() => WorldPuzzle.debug.glowTrace())) === null && sameView(await h.view(), fit), 'L41: 光もズームもない（光を点けていない）');
    await h.release();
    await h.settled();
  }

  // ================= D =================
  console.log('\n[D] トレイ（並び・数・顔ぶれ）');
  {
    const h = h1;
    const rows = [];
    let allOk = true;
    for (const L of [1, 40, 41, 45, 49, 50, 51, 54, 57, 60, 75, 99]) {
      const tray = await h.start(L);
      const st = await h.status();
      const P = Lv.params(L);
      const ident = Array.from({ length: 40 }, (_, i) => i + 1);
      const okFixed = JSON.stringify(st.order.slice(0, P.fixed)) === JSON.stringify(ident.slice(0, P.fixed));
      const ok = tray.length === P.batch && st.batchSize === P.batch && okFixed && JSON.stringify(tray.map((p) => p.order)) === JSON.stringify(st.order.slice(0, P.batch));
      if (!ok) allOk = false;
      rows.push({ L, トレイ: tray.length, 固定順のまま: P.fixed, 最初のトレイ: tray.map((p) => nameOf(isoOf(p.order))).join('・') });
    }
    console.table(rows);
    check(allOk, 'トレイの数は L1〜50 で8、L51 で7、L54 で6、L57 で5、L60 から4。L1〜40 は固定順そのもの、L41〜49 は先頭だけ固定順、L50 から固定なし');
  }

  // L1 を実際のドラッグで最後まで（トレイ 8×5、毎回ズームして戻る）→ クリアで L2
  console.log('\n[D2] レベル1を実際のドラッグで最後まで');
  {
    const h = h1;
    await h.start(1);
    const fit = await h.view();
    const sizes = [];
    let lastDealt = -1, zoomOk = 0, backOk = 0;
    while (!(await h.status()).done) {
      const tray = await h.trayReady();
      const st = await h.status();
      if (st.dealt !== lastDealt) { sizes.push(tray.length); lastDealt = st.dealt; }
      const p = tray[0];
      await h.hold(p, p.x, p.y - 60, 0);
      await h.page.waitForFunction(() => !WorldPuzzle.debug.viewAnimating(), null, { timeout: 4000 });
      if ((await h.view()).s > fit.s * 1.2) zoomOk++;
      const t = await h.target(p.order);
      await h.release(t.x, t.y);
      await h.settled();
      if ((await h.status()).done) break;
      if (sameView(await h.view(), fit)) backOk++;
    }
    const st = await h.status();
    check(st.placed === 40 && sizes.join() === '8,8,8,8,8', `40/40 はまった（トレイ ${sizes.join(',')}）`);
    check(zoomOk === 40 && backOk === 39, `毎回、持つとズームし（${zoomOk}/40）、はめると全体表示に戻った（${backOk}/39、最後は完成の全体表示）`);
    await sleep(1500);
    check((await h.api(() => WorldPuzzle.debug.hasConfetti())) && (await h.stored()) === '2' && (await h.buttonText()) === 'Lv2', 'クリアすると紙吹雪が出て、レベルが2に上がって保存される（ボタンの数字も2）');
    await h.shot('L01-clear.png');
    await h.page.reload();
    await h.api(() => WorldPuzzle.ready);
    check((await h.info()).round === 2, '次に開くとレベル2から（続きから）');
  }

  // ================= E =================
  console.log('\n[E] 境界線（L76〜99）');
  {
    const h = track(await open(browser, { level: 75, dpr: 2 }));
    let tray = await h.trayReady();
    const L = await h.lay();
    check((await h.borders()).mode === 'all' && (await h.pairPx('DEU-FRA')).dark, 'L75: 国境は常に表示');
    // 最低サイズ化で拡大した国（はまる前はグレーで隣国の上に描く）の範囲に入る点は使わない（拡大した型で国境が隠れるため）
    const magBoxes = (await h.api(() => WorldPuzzle.debug.magnified())).map((m) => {
      const c = world.byIso[m.iso], b = c.coreBox, x = c.center[0], y = c.center[1];
      return [x + (b[0] - x) * m.mag, y + (b[1] - y) * m.mag, x + (b[2] - x) * m.mag, y + (b[3] - y) * m.mag];
    });
    const keys = [...pairPoint.keys()].filter((k) => { const p = pairPoint.get(k); return !magBoxes.some((b) => p.x >= b[0] && p.x <= b[2] && p.y >= b[1] && p.y <= b[3]); });
    const v75 = await h.view();
    const pts = keys.map((k) => { const p = pairPoint.get(k); return [p.x * v75.s + v75.tx, p.y * v75.s + v75.ty]; });
    const px75 = await h.mapPxMany(pts);
    // 国境の点のうち、国境を隠して何も持っていないとき（L95）に線がない（海岸線や別の国境から離れた）点だけを使う
    await h.start(95);
    const px95 = await h.mapPxMany(pts);
    const plain = keys.filter((k, i) => pts[i][0] >= 40 && pts[i][0] <= L.W - 160 && pts[i][1] >= 90 && pts[i][1] <= L.mapH - 30 && px95[i].land);
    const dark75 = px75.filter((x) => x.dark).length, dark95 = px95.filter((x) => x.dark).length;
    console.log(`  info 国境の判定に使える点: ${plain.length}/${keys.length} 組（全体表示で海岸線・ほかの国境から離れた点）`);
    check(plain.length >= 20 && dark95 < dark75 / 3, `L95: 何も持っていないときは国境を描かない（国境の点 ${keys.length} 組で、線が見えるのは L75 の ${dark75} 組 → L95 は海岸線の近くの ${dark95} 組だけ）`);
    // 海岸線はどのレベルでも描く（オーストラリアの海岸の点）
    const aus = world.byIso.AUS.parts.reduce((m, x) => (!m || x.area > m.area ? x : m), null).rings[0];
    const coastPt = await h.screenOf(aus[0], aus[1]);
    check((await h.mapPxMany([[coastPt.x, coastPt.y]]))[0].dark, 'L95: 国境を隠していても海岸線（オーストラリア）は描く');
    await h.shot('L95-rest.png');
    const centerPx = async (iso) => h.screenOf(...world.byIso[iso].center);
    async function farPair(sel, nonTarget) {
      const cs = await Promise.all(sel.map(centerPx));
      for (const k of plain) {
        const [a, b] = k.split('-');
        if (sel.includes(a) || sel.includes(b)) continue;
        if (nonTarget && (isTargetIso(a) || isTargetIso(b))) continue;
        const s = await h.screenOf(pairPoint.get(k).x, pairPoint.get(k).y);
        if (cs.every((c) => Math.hypot(c.x - s.x, c.y - s.y) > 160)) return k;
      }
      return null;
    }
    const ownPairOf = (iso, sel) => plain.filter((k) => { const ab = k.split('-'); return ab.includes(iso) && ab.every((x) => sel.includes(x)); })[0] || null;
    const finger = { x: 150, y: 140 };
    const rows = [];
    for (const [Lvl, expect] of [[76, 'all-near'], [80, 3], [84, 1], [90, 'held'], [99, 'none']]) {
      tray = await h.start(Lvl);
      const P = Lv.params(Lvl);
      // 陸の隣国があって、国境の判定に使える点がある国（最低サイズ化で拡大していない国）を選んで持つ
      let p = null, selWant = null, own = null;
      for (const cand of tray) {
        const iso = isoOf(cand.order);
        if ((await h.target(cand.order)).mag !== 1) continue;
        const sel = P.border.mode === 'near' ? [iso].concat(await h.near(cand.order, P.border.near)) : [iso].concat(await h.near(cand.order, Lv.NEAR_ALL));
        const op = ownPairOf(iso, sel);
        if (op) { p = cand; selWant = sel; own = op; break; }
      }
      if (!p) { p = tray[0]; selWant = [isoOf(p.order)]; }
      const iso = isoOf(p.order);
      const fk = await farPair(selWant, true);
      const rest = fk ? await h.pairPx(fk) : null;
      await h.hold(p, finger.x, finger.y, 250);
      const b = await h.borders();
      const ownPx = own ? await h.pairPx(own) : null, farPx = fk ? await h.pairPx(fk) : null;
      rows.push({ L: Lvl, 持った国: nameOf(iso), 線を描く国: b.selected === 'all' ? '全世界' : b.selected ? b.selected.map(nameOf).join('・') : 'なし',
        'ふだん(遠くの国境)': rest ? (rest.land ? '線なし' : '線あり') : '-', '正解の国境': own ? (ownPx.dark ? '線あり' : '線なし') + `(${own.split('-').map(nameOf).join('|')})` : '-',
        '遠くの国境': fk ? (farPx.dark ? '線あり' : '線なし') + `(${fk.split('-').map(nameOf).join('|')})` : '-' });
      if (Lvl === 80 || Lvl === 90 || Lvl === 99) await h.shot(`L${Lvl}-hold.png`);
      if (typeof expect === 'number' || expect === 'all-near') {
        const n = expect === 'all-near' ? Lv.NEAR_ALL : expect;
        const wantSel = [iso].concat(await h.near(p.order, n));
        check(rest && rest.land && b.mode === 'some' && Array.isArray(b.selected) && b.selected.slice().sort().join() === wantSel.slice().sort().join() && (!own || ownPx.dark) && farPx && farPx.land,
          `L${Lvl}: ふだんは国境なし、持っている間だけ正解（${nameOf(iso)}）と周辺の ${wantSel.length - 1} か国（${expect === 'all-near' ? '隣接国すべて' : expect + 'か国まで'}）の国境を表示し、遠くは線なし`);
      } else if (expect === 'held') {
        check(rest && rest.land && b.mode === 'all' && farPx && farPx.dark && (!own || ownPx.dark), `L${Lvl}: ふだんは国境なし、持っている間だけ全世界の国境を表示`);
      } else {
        check(rest && rest.land && b.mode === 'some' && b.selected === null && b.faint > 0 && farPx && farPx.land && (!own || !ownPx.dark), `L${Lvl}: 持っていても対象外の国の国境は出ない（完全非表示）`);
      }
      await h.release();
      await h.settled();
      if (fk) check((await h.pairPx(fk)).land && (!own || !(await h.pairPx(own)).dark), `L${Lvl}: 離すと線は消える`);
    }
    console.table(rows);
    // 完全非表示（L96–99）: 対象国の輪郭だけ、ごく薄く残し、L96→99 でさらに薄く（ドイツとフランスの国境）
    const faintRows = [];
    for (const Lvl of [95, 96, 99]) {
      await h.start(Lvl);
      faintRows.push((await h.pairPx('DEU-FRA')).min);
    }
    console.log(`  info ドイツ|フランスの国境の点の明るさ（3×3 の最小。陸地 205・国境の線 85）: L95 ${faintRows[0]} / L96 ${faintRows[1]} / L99 ${faintRows[2]}`);
    check(faintRows[0] >= 185 && faintRows[1] < faintRows[0] - 8 && faintRows[1] >= 110 && faintRows[2] > faintRows[1], 'L96–99: 対象国の輪郭だけをごく薄いグレーで残し（いつもの国境の線より明るい）、L99 ではさらに薄い（L95 は持っていなければ線なし）');
    await h.shot('L96-faint.png');
    // はまった国の輪郭は残る（L99）
    tray = await h.start(99);
    let p = null, own = null;
    for (const cand of tray) {
      const iso = isoOf(cand.order);
      if ((await h.target(cand.order)).mag !== 1) continue;
      const op = plain.find((k) => k.split('-').includes(iso) && !k.split('-').every(isTargetIso));
      if (op) { p = cand; own = op; break; }
    }
    p = p || tray[0];
    await h.place(p);
    await h.settled();
    const other = await farPair([isoOf(p.order)], true);
    check((await h.status()).placed === 1 && (!own || (await h.pairPx(own)).dark) && (!other || (await h.pairPx(other)).land),
      `L99: はまった国（${nameOf(isoOf(p.order))}）の輪郭は描き、対象外の国の国境は描かない`);
    await h.shot('L99-placed.png');
    // 完成したら全部の国境が見える（いつもの地図）
    await h.api(() => WorldPuzzle.autoSolve(0));
    await sleep(1600);
    check((await h.pairPx('DEU-FRA')).dark && (await h.borders()).mode === 'all', 'L99: 完成すると全部の国境が見える（いつもの完成した地図）');
    check((await h.stored()) === '99' && (await h.buttonText()) === 'Lv99', 'L99 をクリアしても 99 のまま');
  }

  // ================= G =================
  console.log('\n[G] レベルを選ぶ表と、途中で変えたときの確認');
  {
    const h = track(await open(browser, { level: 5, dpr: 2 }));
    const v0 = await h.view();
    await h.page.click('#level-toggle');
    await sleep(100);
    const pk = await h.api(() => ({
      cells: document.querySelectorAll('.level-cell').length,
      cur: [...document.querySelectorAll('.level-cell.current')].map((c) => c.textContent).join(),
      first: document.querySelector('.level-cell').textContent,
      last: [...document.querySelectorAll('.level-cell')].pop().textContent,
      legend: document.querySelector('.level-legend').innerText.replace(/\s+/g, ' ')
    }));
    check(pk.cells === 99 && pk.first === '1' && pk.last === '99' && pk.cur === '5', `ボタンを押すと 1〜99 の表が開き、今のレベル（5）が分かる（凡例: ${pk.legend}）`);
    await h.shot('picker.png');
    // 表を開いている間は地図を動かせない。表の外を押すと何も変えずに閉じる
    await h.page.mouse.move(60, 500);
    await h.page.mouse.down();
    await h.page.mouse.move(160, 560, { steps: 4 });
    await h.page.mouse.up();
    await sleep(100);
    check(!(await h.api(() => !!document.querySelector('.level-overlay'))) && sameView(await h.view(), v0) && (await h.info()).round === 5, '表の外を押すと閉じ、レベルも地図も変わらない');
    // まだ1か国もはめていない: すぐ切り替わる
    await h.page.click('#level-toggle');
    await h.page.click('.level-cell[data-level="12"]');
    await sleep(100);
    let info = await h.info();
    check(info.round === 12 && info.placed === 0 && (await h.stored()) === '12' && (await h.buttonText()) === 'Lv12' && !(await h.api(() => !!document.querySelector('.level-overlay'))),
      'まだ1か国もはめていなければ、確認なしでそのレベル（12）で始まる');
    // 1か国はめてから変える → 確認（指でボタンを押す）
    let tray = await h.trayReady();
    await h.place(tray[0]);
    await h.settled();
    const cdp = await h.context.newCDPSession(h.page);
    const tap = async (sel) => {
      const r = await h.api((s) => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, sel);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x, y: r.y, id: 1 }] });
      await sleep(50);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(150);
    };
    await tap('#level-toggle');
    await tap('.level-cell[data-level="30"]');
    const dlg = await h.api(() => {
      const p = document.querySelector('.level-confirm');
      return p && { title: p.querySelector('.level-title').textContent, choices: [...p.querySelectorAll('.level-choice .choice-label')].map((e) => e.textContent) };
    });
    check(dlg && dlg.title === 'レベル 12 → 30' && dlg.choices.join() === '続ける,レベルを変える', `途中（1か国はめた後）で選ぶと確認が出る（「${dlg && dlg.title}」: ${dlg && dlg.choices.join(' / ')}）`);
    await h.shot('confirm.png');
    await h.page.mouse.click(30, 30);
    await sleep(100);
    info = await h.info();
    check(info.round === 12 && info.placed === 1 && info.pending === null && (await h.stored()) === '12', '確認の外を押すと何も変わらない');
    // 続ける
    await tap('#level-toggle');
    await tap('.level-cell[data-level="30"]');
    await tap('[data-choice="continue"]');
    info = await h.info();
    check(info.round === 12 && info.placed === 1 && info.pending === 30 && (await h.stored()) === '30' && (await h.buttonText()) === 'Lv12→30' && (await h.status()).batchSize === 8,
      '「続ける」: 今の回（L12、1か国はめた状態）のまま続き、次の回の L30 を保存（ボタンは「Lv12→30」）');
    await h.page.click('#level-toggle');
    check((await h.api(() => [...document.querySelectorAll('.level-cell.pending')].map((c) => c.textContent).join())) === '30', '表では予約した 30 に印が付く');
    await h.page.mouse.click(30, 30);
    // その回をクリアすると、次は予約した 30（+1 しない）
    await h.api(() => WorldPuzzle.autoSolve(0));
    await sleep(300);
    info = await h.info();
    check(info.done && info.saved === 30 && (await h.stored()) === '30' && (await h.buttonText()) === 'Lv30', 'その回をクリアすると、次の回は予約したレベル 30（クリアの +1 はしない）');
    // 完成後に表から選ぶと次の回が始まる
    await h.page.click('#level-toggle');
    check((await h.api(() => document.querySelector('.level-cell.current').textContent)) === '30', '完成後に開くと、次の回のレベル（30）が選ばれている');
    await h.page.click('.level-cell[data-level="30"]');
    await sleep(200);
    info = await h.info();
    let st = await h.status();
    check(info.round === 30 && !info.done && info.placed === 0 && st.batchSize === 8 && sameView(await h.view(), v0), '完成後に表で選ぶと、そのレベル（30）で次の回が始まる（地図はグレーに戻り全体表示）');
    // 途中で「レベルを変える」
    tray = await h.trayReady();
    await h.place(tray[0]);
    await h.settled();
    await h.page.click('#level-toggle');
    await h.page.click('.level-cell[data-level="60"]');
    await h.page.click('[data-choice="restart"]');
    await sleep(200);
    info = await h.info();
    st = await h.status();
    tray = await h.trayReady();
    check(info.round === 60 && info.placed === 0 && info.pending === null && (await h.stored()) === '60' && tray.length === 4 && (await h.buttonText()) === 'Lv60',
      '「レベルを変える」: 選んだレベル（60）で最初からやり直す（はめた国はグレーに戻り、トレイは4か国）');
    // 予約の取り消し: 途中で今の回のレベルを選ぶ
    await h.place(tray[0]);
    await h.settled();
    await h.page.click('#level-toggle');
    await h.page.click('.level-cell[data-level="70"]');
    await h.page.click('[data-choice="continue"]');
    await h.page.click('#level-toggle');
    await h.page.click('.level-cell[data-level="60"]');
    await sleep(100);
    info = await h.info();
    check(info.round === 60 && info.pending === null && (await h.stored()) === '60' && (await h.buttonText()) === 'Lv60', '途中で今の回のレベルを選ぶと、予約を取り消す（確認なし）');
    // 保存の続き: 読み込み直すと保存したレベルから（保存の直後だと書き込みが届かないことがあるので少し待つ）
    await sleep(500);
    await h.page.reload();
    await h.api(() => WorldPuzzle.ready);
    check((await h.info()).round === 60, '読み込み直すと、保存したレベル（60）から始まる');
  }

  // 全ページ共通
  const errs = pages.flatMap((h) => h.errors), outs = pages.flatMap((h) => h.outside);
  check(errs.length === 0, 'コンソールエラーなし' + (errs.length ? ': ' + errs.join(' | ') : ''));
  check(outs.length === 0, '外部リソースへのアクセスなし' + (outs.length ? ': ' + outs.join(' ') : ''));

  await browser.close();
  console.log(`\nスクリーンショット: ${outDir}`);
  console.log(failures ? `NG ${failures} 件` : 'すべて OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
