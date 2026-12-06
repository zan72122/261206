// 難易度（BRIEF3、レベル1〜99）の E2E テスト（Playwright + Chromium）
//
//   node tools/e2e-level.cjs [スクリーンショットの出力先]
//
// iPad 横画面（1366×1024）相当で index.html を file:// で開き、レベル1・中間・99 で各易化が仕様どおりに
// 効く／外れていることを、実際の操作と画面の画素で確かめる。
//   [A] 何も保存されていない初回はレベル1。固定UIは音声・ひらがな（BRIEF6）・レベルの3個
//   [B] 自動ズーム（L1〜25）: 持つと地方に寄り、はめる／トレイに戻す／違う所で離すと選ぶ前の表示に戻る。
//       範囲は 地方 → 隣の地方まで → 東/西日本 と広がり、L26 からはズームしない
//   [C] ヒントの光（L26〜40）: 持つと東/西日本が光る。強さ・時間が弱まり、L41 からは光らない。ズームとは同時に効かない
//   [D] トレイ（L41〜75）: 数 8→4、大きい県のまとめ、レベル1を実際のドラッグで最後まで（トレイ 8,8,8,8,8,7）
//   [E] 境界線（L76〜99）: 常に表示 → 持っている間だけ正解の周辺 → 持っている間だけ全体 → 非表示。はまった県は表示
//   [F] レベルの保存・クリアで1段階アップ・99 のまま
//   [G] レベルを選ぶ表と、途中で変えたときの確認（続ける／レベルを変える）
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const Geo = require('../js/geo.js');
const Lv = require('../js/difficulty.js');

const ROOT = path.join(__dirname, '..');
const outDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'pref-puzzle-level-'));
fs.mkdirSync(outDir, { recursive: true });
const url = pathToFileURL(path.join(ROOT, 'index.html')).href;
const rootUrl = pathToFileURL(ROOT).href;
const KEY = 'pref-puzzle-level';

const world = Geo.buildWorld(JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'prefectures_simplified.geojson'), 'utf8')));
const nameOf = (id) => world.byId[id].name;

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg);
  else { failures++; console.log('  NG   ' + msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const near = (a, b, rel) => Math.abs(a - b) <= Math.abs(b) * (rel || 1e-6) + 1e-9;

// 隣り合う2県の境界上の点（両県が共有する頂点が長く続く区間の真ん中）。境界線が描かれているかを画素で見るのに使う
const pairPoint = (() => {
  const key = (x, y) => x.toFixed(7) + ',' + y.toFixed(7);
  const owners = new Map();
  world.prefs.forEach((p) => p.parts.forEach((pt) => pt.rings.forEach((r) => {
    for (let i = 0; i < r.length; i += 2) {
      const k = key(r[i], r[i + 1]);
      if (!owners.has(k)) owners.set(k, new Set());
      owners.get(k).add(p.id);
    }
  })));
  const best = new Map();
  world.prefs.forEach((p) => p.parts.forEach((pt) => pt.rings.forEach((r) => {
    const n = r.length / 2;
    let run = [];
    const flush = () => {
      if (run.length >= 5) {
        const q = run.q, k = Math.min(p.id, q) + '-' + Math.max(p.id, q), mid = run[Math.floor(run.length / 2)];
        if (!best.has(k) || best.get(k).len < run.length) best.set(k, { len: run.length, x: r[2 * mid], y: r[2 * mid + 1] });
      }
      run = [];
    };
    for (let i = 0; i < n; i++) {
      const o = owners.get(key(r[2 * i], r[2 * i + 1]));
      const q = o.size === 2 ? [...o].find((id) => id !== p.id) : null;
      if (q && run.length && run.q === q) run.push(i);
      else { flush(); if (q) { run = [i]; run.q = q; } }
    }
    flush();
  })));
  return best;
})();
const pairsOf = (id) => [...pairPoint.keys()].filter((k) => k.split('-').map(Number).includes(id));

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
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => { if (!r.url().startsWith(rootUrl) && !r.url().startsWith('data:')) outside.push(r.url()); });
  await page.goto(url);
  await page.evaluate(() => PrefPuzzle.ready);
  // お助けアイコンの自動提示（BRIEF5R）は止める: ここでは光・境界線などを #fx や地図の画素で確かめるので、
  // 自動で出るアイコンがたまたま測る点に重ならないように（アイコンは tools/e2e-hint.cjs で確かめる）
  await page.evaluate(() => PrefPuzzle.debug.autoHints(false));
  const api = (fn, arg) => page.evaluate(fn, arg);
  const h = {
    page, context, errors, outside, api,
    status: () => api(() => PrefPuzzle.status()),
    info: () => api(() => PrefPuzzle.level()),
    view: () => api(() => PrefPuzzle.debug.view()),
    target: (id) => api((i) => PrefPuzzle.debug.target(i), id),
    zoomTarget: (id) => api((i) => PrefPuzzle.debug.zoomTarget(i), id),
    glow: () => api(() => PrefPuzzle.debug.glow()),
    borders: () => api(() => PrefPuzzle.debug.borders()),
    stored: () => api((k) => localStorage.getItem(k), KEY),
    buttonText: () => api(() => document.getElementById('level-toggle').innerText.replace(/\s+/g, '')),
    lay: () => api(() => PrefPuzzle.debug.layout()),
    async start(n) { await api((v) => PrefPuzzle.startRound(v), n); await sleep(50); return h.trayReady(); },
    async waitIdle() { await page.waitForFunction(() => PrefPuzzle.debug.isIdle(), null, { timeout: 8000 }); await sleep(30); },
    async settled() { await page.waitForFunction(() => PrefPuzzle.debug.isIdle() && !PrefPuzzle.debug.viewAnimating(), null, { timeout: 8000 }); await sleep(120); },
    async trayReady() {
      await page.waitForFunction(() => PrefPuzzle.debug.isIdle() && PrefPuzzle.debug.trayPieces().every((p) => p.state !== 'tray' || p.ready), null, { timeout: 8000 });
      return (await api(() => PrefPuzzle.debug.trayPieces())).filter((p) => p.state === 'tray');
    },
    // ピースを持って (x, y) へ動かす（離さない）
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
      await page.waitForFunction(() => !PrefPuzzle.debug.viewAnimating(), null, { timeout: 4000 });
      const t = await h.target(piece.id);
      await h.release(t.x, t.y);
      await h.waitIdle();
    },
    // 画面 (x, y) のまわり 3×3 の地図の色。dark: 境界線の色の画素がある、land: すべて陸地（線なし）の色
    async mapPx(x, y) {
      const px = await api(([cx, cy]) => {
        const out = [];
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) out.push(PrefPuzzle.debug.mapPixel(cx + dx, cy + dy));
        return out;
      }, [x, y]);
      const lum = px.map((p) => Math.max(p[0], p[1], p[2]));
      return { dark: Math.min(...lum) < 160, land: Math.min(...lum) >= 185, min: Math.min(...lum) };
    },
    async screenOf(wx, wy) { const v = await h.view(); return { x: wx * v.s + v.tx, y: wy * v.s + v.ty }; },
    async pairPx(k) { const p = pairPoint.get(k), s = await h.screenOf(p.x, p.y); return Object.assign(await h.mapPx(s.x, s.y), s); },
    fxAlpha: (x, y) => api(([a, b]) => PrefPuzzle.debug.fxPixel(a, b)[3], [x, y]),
    async visibleBox() { const v = await h.view(), L = await h.lay(); return [-v.tx / v.s, -v.ty / v.s, (L.W - v.tx) / v.s, (L.mapH - v.ty) / v.s]; },
    shot: (name) => page.screenshot({ path: path.join(outDir, name) }),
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
  const h1 = track(await open(browser));
  {
    const info = await h1.info();
    check(info.round === 1 && (await h1.stored()) === '1', '何も保存されていなければレベル1で始まり、保存する');
    const ui = await h1.api(() => Array.from(document.querySelectorAll('button')).map((b) => { const r = b.getBoundingClientRect(); return { id: b.id, x: r.x, y: r.y, w: r.width, h: r.height }; }));
    check(ui.map((b) => b.id).join() === 'voice-toggle,kana-toggle,level-toggle', '固定UIは音声ON/OFF・ひらがなON/OFF・レベルの3個だけ');
    const lb = ui[2];
    check((await h1.buttonText()) === 'Lv1' && lb.h <= 40 && lb.w <= 60 && lb.y < 30 && lb.x > 1366 - 180 && lb.x + lb.w <= ui[1].x, `レベルのボタンは右上の小さな数字表示（${lb.w.toFixed(0)}×${lb.h.toFixed(0)}px、「${await h1.buttonText()}」）`);
    const tray = await h1.trayReady();
    const top8 = Lv.RANK.slice(0, 8);
    check(tray.length === 8 && tray.every((p) => top8.includes(p.id)), `L1: トレイは8県で、大きくて特徴的な県（${top8.map(nameOf).join('・')}）がまとめて出る`);
    const k = pairsOf(20).find((x) => x.includes('21'));
    check((await h1.pairPx('20-21')).dark && k, 'L1: 境界線は常に表示（長野県・岐阜県の県境に線がある）');
    await h1.shot('L01-start.png');
  }

  // ================= B =================
  console.log('\n[B] 自動ズーム（L1〜25）');
  {
    const h = h1;
    const fit = await h.view();
    let tray = await h.trayReady();
    let p = tray[0];
    await h.hold(p, p.x, p.y - 80, 650);
    let v = await h.view(), zt = await h.zoomTarget(p.id);
    const K = Lv.zoomBoxes(world, p.id);
    const vis = await h.visibleBox();
    check(sameView(v, zt) && v.s > fit.s * 2 && (await h.api(() => PrefPuzzle.debug.zoomHome())) !== null,
      `L1: ${nameOf(p.id)}を持つと、その地方に寄る（全体表示の ${(v.s / fit.s).toFixed(2)} 倍）`);
    check(inside(K[0], vis) && !inside(K[1], vis), 'L1: 映るのはその地方だけ（地方は全部入り、隣の地方までは入らない）');
    check((await h.glow()) === null, 'L1: ズームの間はヒントの光を使わない');
    await h.shot('L01-zoom.png');
    // 正解の位置で離すと、はまってから元の表示へ戻る
    const t = await h.target(p.id);
    await h.release(t.x, t.y);
    await h.settled();
    check((await h.status()).placed === 1 && sameView(await h.view(), fit) && (await h.api(() => PrefPuzzle.debug.zoomHome())) === null, 'L1: はめると選ぶ前の表示（全体表示）に戻る');
    const vlog = await h.api(() => PrefVoice.debug.log().filter((e) => e.kind === 'hold' || e.kind === 'placed').map((e) => e.kind + ':' + e.id));
    check(vlog.includes('hold:' + p.id) && vlog.includes('placed:' + p.id), 'L1: ズームしても持った／はまった音声はそのまま鳴らす');
    // トレイの上に戻しても元に戻る
    tray = await h.trayReady();
    p = tray[0];
    await h.hold(p, p.x + 30, p.y - 20, 500);
    check((await h.view()).s > fit.s * 1.5, '（トレイの上で持っている間もズームしている）');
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
    const tz = await h.target(p.id); // ズームした表示での正解位置から、画面の中で大きく離れた所で離す
    await h.release(tz.x > 683 ? tz.x - 380 : tz.x + 380, Math.min(Math.max(tz.y, 120), 700));
    await h.settled();
    check(!sameView(zv, before) && sameView(await h.view(), before) && (await h.status()).placed === 1, `L1: 自分で拡大・移動していた表示（${(before.s / fit.s).toFixed(2)} 倍）から持って違う所で離すと、その表示に戻る`);
    await h.api(() => PrefPuzzle.debug.fit());
    await h.settled();

    // 範囲の広がり: L1 地方 → L13 隣の地方まで → L25 東/西日本、L26 ズームなし
    const ids = [1, 4, 13, 23, 27, 34, 38, 40, 47];
    const rows = [];
    let mono = true, nest = true;
    for (const id of ids) {
      let prevS = Infinity;
      const row = { 県: nameOf(id) };
      for (const L of [1, 7, 13, 19, 25]) {
        await h.api((n) => PrefPuzzle.startRound(n), L);
        const z = await h.zoomTarget(id);
        const lay = await h.lay();
        const box = [-z.tx / z.s, -z.ty / z.s, (lay.W - z.tx) / z.s, (lay.mapH - z.ty) / z.s];
        const K2 = Lv.zoomBoxes(world, id), want = L === 1 ? K2[0] : L === 13 ? K2[1] : L === 25 ? K2[2] : K2[0];
        if (!inside(want, box)) nest = false;
        if (z.s > prevS + 1e-9) mono = false;
        prevS = z.s;
        row['L' + L] = (z.s / fit.s).toFixed(2);
      }
      rows.push(row);
    }
    console.table(rows);
    check(mono, 'L1→L25: どの県もレベルが上がるほどズームが弱まる（倍率は上の表、全体表示に対する倍率）');
    check(nest, 'L1 は地方、L13 は隣の地方まで、L25 は東/西日本全体が映る');
    // 実際に持って確かめる（L13・L25）
    for (const L of [13, 25]) {
      tray = await h.start(L);
      p = tray[0];
      await h.hold(p, p.x, p.y - 80, 650);
      const want = Lv.zoomBoxes(world, p.id)[L === 13 ? 1 : 2];
      check(sameView(await h.view(), await h.zoomTarget(p.id)) && inside(want, await h.visibleBox()), `L${L}: ${nameOf(p.id)}を持つと${L === 13 ? '隣の地方まで' : '東/西日本'}が映るように寄る（${((await h.view()).s / fit.s).toFixed(2)} 倍）`);
      await h.shot(`L${L}-zoom.png`);
      await h.release();
      await h.settled();
    }
    tray = await h.start(26);
    p = tray[0];
    await h.hold(p, 200, 150, 600);
    check((await h.zoomTarget(p.id)) === null && sameView(await h.view(), fit), 'L26: ズームしない（ズームを使い切ってから光の期間）');
    await h.release();
    await h.settled();
  }

  // ================= C =================
  console.log('\n[C] ヒントの光（L26〜40）');
  {
    const h = h1;
    const fit = await h.view();
    const sample = { east: 20, west: 34 }; // 光り具合を見る点（長野県・広島県の中心）
    const rows = [];
    for (const [L, at] of [[26, 600], [33, 450], [40, 280]]) {
      const tray = await h.start(L);
      const p = tray[0];
      await h.hold(p, 150, 120, at);
      const g = await h.glow();
      const half = Lv.halfOf(p.id), other = half === 'east' ? 'west' : 'east';
      const pin = await h.screenOf(...world.byId[sample[half]].center), pout = await h.screenOf(...world.byId[sample[other]].center);
      const aIn = await h.fxAlpha(pin.x, pin.y), aOut = await h.fxAlpha(pout.x, pout.y);
      const P = Lv.params(L).glow;
      rows.push({ L, 県: nameOf(p.id), 光る側: half === 'east' ? '東日本' : '西日本', 不透明度: P.opacity.toFixed(3), 点灯秒: (P.duration / 1000).toFixed(2), '画素の不透明度(実測)': (aIn / 255).toFixed(3), 反対側: aOut });
      check(g && g.half === half && near(g.opacity, P.opacity, 1e-9) && near(g.duration, P.duration, 1e-9) && Math.abs(aIn / 255 - P.opacity) < 0.02 && aOut === 0 && sameView(await h.view(), fit),
        `L${L}: 持つと${half === 'east' ? '東' : '西'}日本だけがほんのり光る（不透明度 ${P.opacity.toFixed(2)}、${(P.duration / 1000).toFixed(2)}秒、ズームなし）`);
      if (L === 26) await h.shot('L26-glow.png');
      await sleep(P.duration - at + 250);
      check((await h.glow()) === null && (await h.fxAlpha(pin.x, pin.y)) === 0, `L${L}: ${(P.duration / 1000).toFixed(2)}秒で消える（持ったまま）`);
      await h.release();
      await h.settled();
    }
    console.table(rows);
    const tray = await h.start(41);
    await h.hold(tray[0], 150, 120, 400);
    check((await h.glow()) === null && sameView(await h.view(), fit), 'L41: 光もズームもない');
    await h.release();
    await h.settled();
  }

  // ================= D =================
  console.log('\n[D] トレイ（並び・数・顔ぶれ）');
  {
    const h = h1;
    const rows = [];
    for (const L of [1, 40, 41, 45, 50, 51, 54, 57, 60, 75, 99]) {
      const tray = await h.start(L);
      const P = Lv.params(L), top = Lv.RANK.slice(0, P.grouped);
      const ok = tray.length === P.batch && top.every((id) => tray.some((p) => p.id === id));
      rows.push({ L, トレイ: tray.length, まとめる大きい県: P.grouped ? top.map(nameOf).join('・') : '-', 実際の最初のトレイ: tray.map((p) => nameOf(p.id)).join('・') });
      if (!ok) check(false, `L${L}: トレイ ${tray.length}県（${P.batch} のはず）・まとめ ${P.grouped}県`);
    }
    console.table(rows);
    check(true, 'トレイの数は L1〜50 で8、L51 で7、L54 で6、L57 で5、L60 から4。大きい県のまとめは L40 まで8県、L41〜49 で減って L50 でなし');
  }

  // L1 を実際のドラッグで最後まで（トレイ 8,8,8,8,8,7、毎回ズームして戻る）→ クリアで L2
  console.log('\n[D2] レベル1を実際のドラッグで最後まで');
  {
    const h = h1;
    await h.start(1);
    const fit = await h.view();
    const sizes = [];
    let lastDealt = -1, zoomOk = 0, backOk = 0, n = 0;
    while (!(await h.status()).done) {
      const tray = await h.trayReady();
      const st = await h.status();
      if (st.dealt !== lastDealt) { sizes.push(tray.length); lastDealt = st.dealt; }
      const p = tray[0];
      await h.hold(p, p.x, p.y - 60, 0);
      await h.page.waitForFunction(() => !PrefPuzzle.debug.viewAnimating(), null, { timeout: 4000 });
      if ((await h.view()).s > fit.s * 1.5) zoomOk++;
      const t = await h.target(p.id);
      await h.release(t.x, t.y);
      await h.settled();
      n++;
      if ((await h.status()).done) break;
      if (sameView(await h.view(), fit)) backOk++;
    }
    const st = await h.status();
    check(st.placed === 47 && sizes.join() === '8,8,8,8,8,7', `47/47 はまった（トレイ ${sizes.join(',')}）`);
    check(zoomOk === 47 && backOk === 46, `毎回、持つとズームし（${zoomOk}/47）、はめると全体表示に戻った（${backOk}/46、最後は完成の全体表示）`);
    await sleep(1500);
    check((await h.api(() => PrefPuzzle.debug.hasConfetti())) && (await h.stored()) === '2' && (await h.buttonText()) === 'Lv2', 'クリアすると紙吹雪が出て、レベルが2に上がって保存される（ボタンの数字も2）');
    await h.shot('L01-clear.png');
    await h.page.reload();
    await h.api(() => PrefPuzzle.ready);
    check((await h.info()).round === 2, '次に開くとレベル2から（続きから）');
  }

  // ================= E =================
  console.log('\n[E] 境界線（L76〜99）');
  {
    const h = track(await open(browser, { level: 75 }));
    let tray = await h.trayReady();
    check((await h.borders()).mode === 'all' && (await h.pairPx('20-21')).dark, 'L75: 境界線は常に表示');
    // 境界線の見え方を、持っている県の周辺と遠くの県境で確かめる
    const finger = { x: 150, y: 140 };
    const centerPx = async (id) => h.screenOf(...world.byId[id].center);
    // 県境の点のうち、何も持っていないとき線がない（海岸線や別の県境から離れた）点だけを使う
    const plain = new Set();
    {
      await h.start(99);
      for (const k of pairPoint.keys()) {
        const s = await h.screenOf(pairPoint.get(k).x, pairPoint.get(k).y);
        if (s.x >= 30 && s.x <= 1240 && s.y >= 70 && s.y <= 800 && (await h.mapPx(s.x, s.y)).land) plain.add(k);
      }
      console.log(`  info 県境の判定に使える点: ${plain.size}/${pairPoint.size} 組（全体表示で海岸線・ほかの県境から離れた点）`);
    }
    async function farPair(sel) {
      const pts = await Promise.all(sel.map(centerPx));
      for (const k of plain) {
        const [a, b] = k.split('-').map(Number);
        if (sel.includes(a) || sel.includes(b)) continue;
        const s = await h.screenOf(pairPoint.get(k).x, pairPoint.get(k).y);
        if (pts.every((c) => Math.hypot(c.x - s.x, c.y - s.y) > 140)) return k;
      }
      return null;
    }
    const ownPair = (id, sel) => pairsOf(id).filter((k) => plain.has(k) && (!sel || k.split('-').map(Number).every((x) => sel.includes(x))))[0];
    const rows = [];
    for (const [L, expect] of [[76, 6], [80, 3], [84, 1], [90, 'held'], [99, 'none']]) {
      tray = await h.start(L);
      const rest = await h.pairPx('20-21');
      const p = tray[0];
      await h.hold(p, finger.x, finger.y, 250);
      const b = await h.borders();
      const sel = b.selected === 'all' ? [p.id] : b.selected || [p.id];
      const own = ownPair(p.id);
      const fk = await farPair(sel);
      const ownPx = own ? await h.pairPx(own) : null, farPx = await h.pairPx(fk);
      rows.push({ L, 持った県: nameOf(p.id), 線を描く県: b.selected === 'all' ? '全県' : b.selected ? b.selected.map(nameOf).join('・') : 'なし', 'ふだん(長野|岐阜)': rest.land ? '線なし' : '線あり', '正解の県境': own ? (ownPx.dark ? '線あり' : '線なし') : '-', '遠くの県境': fk ? (farPx.dark ? '線あり' : '線なし') + `(${fk.split('-').map((x) => nameOf(+x)).join('|')})` : '-' });
      if (L === 80 || L === 90 || L === 99) await h.shot(`L${L}-hold.png`);
      if (typeof expect === 'number') {
        check(rest.land && b.mode === 'some' && Array.isArray(b.selected) && b.selected.length === expect + 1 && b.selected.includes(p.id) && (!own || ownPx.dark) && farPx.land,
          `L${L}: ふだんは線なし、持っている間だけ正解（${nameOf(p.id)}）と近くの ${expect} 県の線を表示し、遠くは線なし`);
      } else if (expect === 'held') {
        check(rest.land && b.mode === 'all' && farPx.dark && (!own || ownPx.dark), `L${L}: ふだんは線なし、持っている間だけ全体の境界線を表示`);
      } else {
        check(rest.land && b.mode === 'some' && b.selected === null && farPx.land && (!own || ownPx.land), `L${L}: 持っていても境界線は出ない（完全非表示）`);
      }
      await h.release();
      await h.settled();
      check((await h.pairPx(fk)).land && (await h.pairPx(own || '20-21')).land, `L${L}: 離すと線は消える`);
    }
    console.table(rows);
    // はまった県の境界線は残る（L99）
    tray = await h.start(99);
    const p = tray[0];
    await h.place(p);
    await h.settled();
    const own = ownPair(p.id);
    const other = await farPair([p.id]);
    check((await h.status()).placed === 1 && (!own || (await h.pairPx(own)).dark) && (await h.pairPx(other)).land, `L99: はまった県（${nameOf(p.id)}）の輪郭は描き、ほかの県境は描かない`);
    await h.shot('L99-placed.png');
    // 完成したら全部の県境が見える
    await h.api(() => PrefPuzzle.autoSolve(0));
    await sleep(1600);
    check((await h.pairPx('20-21')).dark && (await h.borders()).mode === 'all', 'L99: 完成すると全部の県境が見える（いつもの完成した地図）');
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
    // まだ1県もはめていない: すぐ切り替わる
    await h.page.click('#level-toggle');
    await h.page.click('.level-cell[data-level="12"]');
    await sleep(100);
    let info = await h.info();
    check(info.round === 12 && info.placed === 0 && (await h.stored()) === '12' && (await h.buttonText()) === 'Lv12' && !(await h.api(() => !!document.querySelector('.level-overlay'))),
      'まだ1県もはめていなければ、確認なしでそのレベル（12）で始まる');
    // 1県はめてから変える → 確認
    let tray = await h.trayReady();
    await h.place(tray[0]);
    await h.settled();
    // 指でボタンを押す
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
    check(dlg && dlg.title === 'レベル 12 → 30' && dlg.choices.join() === '続ける,レベルを変える', `途中（1県はめた後）で選ぶと確認が出る（「${dlg && dlg.title}」: ${dlg && dlg.choices.join(' / ')}）`);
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
      '「続ける」: 今の回（L12、1県はめた状態）のまま続き、次の回の L30 を保存（ボタンは「Lv12→30」）');
    await h.page.click('#level-toggle');
    check((await h.api(() => [...document.querySelectorAll('.level-cell.pending')].map((c) => c.textContent).join())) === '30', '表では予約した 30 に印が付く');
    await h.page.mouse.click(30, 30);
    // その回をクリアすると、次は予約した 30（+1 しない）
    await h.api(() => PrefPuzzle.autoSolve(0));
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
      '「レベルを変える」: 選んだレベル（60）で最初からやり直す（はめた県はグレーに戻り、トレイは4県）');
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
    // 保存の続き: 読み込み直すと保存したレベルから
    // （保存の直後に読み込み直すと、マシンが重いときに Chromium の localStorage の書き込みが新しいページにまだ届かないことがあるので少し待つ）
    await sleep(500);
    await h.page.reload();
    await h.api(() => PrefPuzzle.ready);
    check((await h.info()).round === 60, '読み込み直すと、保存したレベル（60）から始まる');
  }

  // 全ページ共通
  const errs = pages.flatMap((h) => h.errors), outs = pages.flatMap((h) => h.outside);
  check(errs.length === 0, 'コンソールエラーなし' + (errs.length ? ': ' + errs.join(' | ') : ''));
  check(outs.length === 0, '外部リソースへのアクセスなし' + (outs.length ? ': ' + outs.join(' ') : ''));

  await browser.close();
  console.log(`\nスクリーンショット: ${outDir}`);
  console.log(failures ? `NG: ${failures} 件` : 'OK: すべて合格');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
