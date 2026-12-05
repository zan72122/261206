// 遊び・レイアウト・難易度（BRIEF3）の E2E テスト（Playwright + Chromium）
//
//   node tools/e2e.cjs [スクリーンショットの出力先]
//   E2E_ONLY=L1,L30,L80,L90,L99,picker node tools/e2e.cjs …  で一部の場面だけ実行
//
// okinawa-puzzle/ を自前の静的サーバーで配信し、iPad 横（1366×1024）で確認する。
//   [L1]   介助いちばん多い。指で全26市町村を遊ぶ:
//          トレイは画面右側の2列×4行（8個）、最初のトレイは大きい市町村8つ。持つと所属地域へ自動ズームし、
//          はめても戻しても選ぶ前の表示に戻る。市町村ごとに 隣の位置×・許容の1.08倍×・0.92倍○。
//          出題は 8,8,8,2。完成で紙吹雪1回、レベル2 に上がって保存（開き直すとレベル2）
//   [L30]  ヒントの光（本島の半分がほんのり光り、時間で消える。ズームはしない）
//   [L80]  境界線なし。持っている間だけ正解と近くの3つの境界線
//   [L90]  境界線なし。持っている間だけ全部の境界線
//   [L99]  介助いちばん少ない。マウスで全26市町村を遊ぶ: 2列×2行（4個）、ズーム・光・境界線なし（持っても出ない）、
//          出題は 4×6+2。完成しても 99 のまま
//   [選ぶ] レベルの表（1〜99）、まだはめていなければすぐ切り替え、途中なら確認「続ける」「レベルを変える」
//   共通: 固定UIは音声とレベルのボタン2個だけ、文字はレベルの数字だけ、コンソールエラーなし
//
// 必要: Playwright と Chromium（npm i -D playwright && npx playwright install chromium）。
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const { chromium } = require('playwright');
const Lv = require(path.join(__dirname, '..', 'difficulty.js'));

const ROOT = path.join(__dirname, '..');
const outDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'okinawa-puzzle-e2e-'));
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg);
  else { failures++; console.log('  NG   ' + msg); }
}

function serve(root) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mp3': 'audio/mpeg', '.geojson': 'application/geo+json', '.json': 'application/json' };
  const server = http.createServer((req, res) => {
    let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const p = path.join(root, rel);
    if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
    const size = fs.statSync(p).size, type = types[path.extname(p)] || 'application/octet-stream';
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) {
      const start = m[1] ? Number(m[1]) : 0, end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
      fs.createReadStream(p, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': size });
      fs.createReadStream(p).pipe(res);
    }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() })));
}

// ---- 許容距離（ゲームと同じ定義を独立に再計算）と、隣の市町村へのずれ ----
function municipalities() {
  const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'okinawa_municipalities_simplified.geojson'), 'utf8'));
  const R = 6371.0088, rad = Math.PI / 180;
  const all = d.features.flatMap((f) => f.geometry.coordinates.flat(2));
  const lon0 = (Math.min(...all.map((c) => c[0])) + Math.max(...all.map((c) => c[0]))) / 2;
  const lat0 = (Math.min(...all.map((c) => c[1])) + Math.max(...all.map((c) => c[1]))) / 2;
  const k = R * Math.cos(lat0 * rad);
  const my = (la) => Math.log(Math.tan(Math.PI / 4 + la * rad / 2));
  const P = (c) => [k * (c[0] - lon0) * rad, -k * (my(c[1]) - my(lat0))];
  const items = d.features.map((f) => {
    let A = 0, X = 0, Y = 0;
    for (const poly of f.geometry.coordinates) {
      poly.forEach((ring, ri) => {
        const p = ring.map(P); let a = 0, x = 0, y = 0;
        for (let i = 0; i < p.length - 1; i++) { const cr = p[i][0] * p[i + 1][1] - p[i + 1][0] * p[i][1]; a += cr; x += (p[i][0] + p[i + 1][0]) * cr; y += (p[i][1] + p[i + 1][1]) * cr; }
        a /= 2; const s = ri === 0 ? 1 : -1; A += s * Math.abs(a); X += s * Math.abs(a) * x / (6 * a); Y += s * Math.abs(a) * y / (6 * a);
      });
    }
    return { id: String(f.properties.id), name: f.properties.name_ja, area: A, cx: X / A, cy: Y / A };
  });
  for (const a of items) {
    let nn = Infinity, nb = null;
    for (const b of items) if (b !== a) { const dd = Math.hypot(a.cx - b.cx, a.cy - b.cy); if (dd < nn) { nn = dd; nb = b; } }
    a.nn = nn; a.nb = nb;
    a.tol = Math.min(Math.max(0.6 * Math.sqrt(a.area), 1.2), 0.55 * nn, 4.0);
  }
  return Object.fromEntries(items.map((i) => [i.id, i]));
}
const T = municipalities();

async function open(browser, url, { mode = 'touch', level = null } = {}) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 1024 }, hasTouch: mode === 'touch', deviceScaleFactor: 1 });
  if (level != null) await context.addInitScript((n) => { if (!sessionStorage.getItem('lv-set')) { localStorage.setItem('okinawa-puzzle-level', String(n)); sessionStorage.setItem('lv-set', '1'); } }, level);
  await context.addInitScript(() => {
    window.__confettiCount = 0;
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.classList && n.classList.contains('confetti')) window.__confettiCount++; })))
      .observe(document, { childList: true, subtree: true });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(url + 'index.html');
  await page.waitForSelector('.slot[data-id] .tp');
  await sleep(700);
  const cdp = await context.newCDPSession(page);
  return { context, page, cdp, errors, mode };
}

function driver(h) {
  const { page, cdp, mode } = h;
  const tp = (x, y, id = 1) => ({ x, y, id });
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  let at = [0, 0];
  async function down(x, y) { at = [x, y]; if (mode === 'touch') await touch('touchStart', [tp(x, y)]); else { await page.mouse.move(x, y); await page.mouse.down(); } }
  async function moveTo(x, y, steps = 12, stepMs = 16) {
    const [x0, y0] = at;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, px = x0 + (x - x0) * t, py = y0 + (y - y0) * t;
      if (mode === 'touch') await touch('touchMove', [tp(px, py)]); else await page.mouse.move(px, py);
      await sleep(stepMs);
    }
    at = [x, y];
  }
  async function up() { if (mode === 'touch') await touch('touchEnd', []); else await page.mouse.up(); }
  async function gesture(from, to, steps = 14, stepMs = 18, holdMs = 80) { await down(from[0], from[1]); await moveTo(to[0], to[1], steps, stepMs); await sleep(holdMs); await up(); }
  const dbg = (fn, arg) => page.evaluate(([fn, arg]) => window.OkinawaPuzzle.debug[fn](arg), [fn, arg]);
  const state = () => page.evaluate(() => {
    const m = document.getElementById('world').getAttribute('transform').match(/matrix\(([^)]+)\)/)[1].split(/[ ,]+/).map(Number);
    const tray = document.getElementById('tray');
    const slots = [...document.querySelectorAll('.slot')].filter((s) => s.style.display !== 'none' && s.dataset.id).map((s) => {
      const t = s.querySelector('.tp'), r = t.getBoundingClientRect(), sr = s.getBoundingClientRect();
      return { id: s.dataset.id, cx: r.x + r.width / 2, cy: r.y + r.height / 2, slot: { x: sr.x, y: sr.y, w: sr.width, h: sr.height }, piece: { x: r.x, y: r.y, w: r.width, h: r.height }, scale: r.width / t.viewBox.baseVal.width };
    });
    return {
      s: m[0], tx: m[4], ty: m[5], slots, W: innerWidth, H: innerHeight,
      trayLeft: tray.offsetLeft, trayW: tray.offsetWidth, trayH: tray.offsetHeight,
      mapH: innerHeight - document.getElementById('band').offsetHeight,
      trayAway: tray.classList.contains('away'),
      placed: [...document.querySelectorAll('#world path.placed')].map((p) => p.dataset.id),
      floats: document.querySelectorAll('.float').length,
      btn: document.getElementById('level-toggle').innerText.replace(/\s/g, ''),
    };
  });
  const target = (id) => page.evaluate((id) => { const r = document.querySelector(`#world path[data-id="${id}"]`).getBoundingClientRect(); return { cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; }, id);
  // 地図をドラッグして目標点を、地図が見えている領域（トレイの左）の中央へ（ズームしないレベル用）
  async function panTo(id) {
    for (let iter = 0; iter < 8; iter++) {
      const st = await state(), t = await target(id);
      const dx = st.trayLeft / 2 - t.cx, dy = st.mapH / 2 - t.cy;
      if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      const lim = Math.min(st.trayLeft, st.mapH) - 120;
      const sx = Math.max(-lim, Math.min(lim, dx)), sy = Math.max(-lim, Math.min(lim, dy));
      const x0 = Math.abs(sx) < 1 ? st.trayLeft / 2 : (sx > 0 ? 60 : st.trayLeft - 60), y0 = Math.abs(sy) < 1 ? st.mapH / 2 : (sy > 0 ? 60 : st.mapH - 60);
      await gesture([x0, y0], [x0 + sx, y0 + sy], 12, 16, 120);
      await sleep(60);
      const st2 = await state();
      if (Math.abs(st2.tx - st.tx) < 0.5 && Math.abs(st2.ty - st.ty) < 0.5) return; // 端で止まった
    }
  }
  // トレイのピース id を、その中心をつまんで持ち、wait ms 待ってから（持ち上げ・自動ズームが終わってから）
  // 正しい位置から (ox, oy) km ずらした所で離す。onHeld(ずらす前の状態) で持っている間の様子を調べられる。
  // at = [x, y] を渡すと、その画面上の点で離す。指の位置は画面の中に収める。
  async function drop(id, ox, oy, { wait = 250, settle = 420, onHeld = null, at: atPt = null } = {}) {
    const cur = (await state()).slots.find((x) => x.id === id);
    await down(cur.cx, cur.cy);
    await moveTo(cur.cx - 40, cur.cy + 10, 4, 16);
    await sleep(wait);
    if (onHeld) await onHeld();
    const v = await dbg('view'), tg = await target(id);
    const fx = atPt ? atPt[0] : tg.cx + ox * v.s, fy = atPt ? atPt[1] : tg.cy + oy * v.s;
    await moveTo(Math.max(2, Math.min(v.W - 2, fx)), Math.max(2, Math.min(v.mapH - 2, fy)), 12, 16);
    await sleep(80);
    await up();
    await sleep(settle);
    return (await state()).placed.includes(id);
  }
  return { tp, touch, down, moveTo, up, gesture, state, target, panTo, drop, dbg };
}

// トレイの並びの検査: 画面右側・2列グリッド・行数 = ⌈個数/2⌉・ピースはマスの中・ボタンと重ならない
async function gridOk(page, st, n) {
  const xs = [...new Set(st.slots.map((s) => Math.round(s.slot.x)))].sort((a, b) => a - b);
  const ys = [...new Set(st.slots.map((s) => Math.round(s.slot.y)))].sort((a, b) => a - b);
  const btnBottom = Math.max(...(await page.evaluate(() => ['voice-toggle', 'level-toggle'].map((id) => document.getElementById(id).getBoundingClientRect().bottom))));
  const order = st.slots.every((s, i) => Math.round(s.slot.x) === xs[i % 2] && Math.round(s.slot.y) === ys[Math.floor(i / 2)]);
  const inTray = st.slots.every((s) => s.slot.x >= st.trayLeft - 0.5 && s.slot.x + s.slot.w <= st.W + 0.5 && s.slot.y >= -0.5 && s.slot.y + s.slot.h <= st.mapH + 0.5);
  const inSlot = st.slots.every((s) => s.piece.x >= s.slot.x - 0.5 && s.piece.x + s.piece.w <= s.slot.x + s.slot.w + 0.5 && s.piece.y >= s.slot.y - 0.5 && s.piece.y + s.piece.h <= s.slot.y + s.slot.h + 0.5);
  const noBtn = st.slots.every((s) => s.slot.y >= btnBottom - 0.5);
  return { ok: st.slots.length === n && xs.length === Math.min(2, n) && ys.length === Math.ceil(n / 2) && order && inTray && inSlot && noBtn, cols: xs.length, rows: ys.length };
}

async function fixedUi(page) {
  return page.evaluate(() => ({
    ids: [...document.querySelectorAll('button, input, select, a')].map((e) => e.id).join(),
    text: document.body.innerText.replace(/\s/g, ''),
    svgText: document.querySelectorAll('svg text').length,
  }));
}

const same = (a, b, e = 0.5) => Math.abs(a.s - b.s) < 1e-6 * Math.max(1, a.s) + 1e-3 && Math.abs(a.tx - b.tx) < e && Math.abs(a.ty - b.ty) < e;
const names = (ids) => ids.map((id) => T[String(id)].name).join(' ');

// 全市町村を遊ぶ。check3 = 市町村ごとに 隣の位置×・許容1.08倍×・0.92倍○ を確かめる（false なら正しい位置へ1回）
async function playAll(h, d, { zoom, check3 = true, perPiece = null }) {
  const batches = [], per = [];
  let gridAll = true, homeAll = true;
  while (true) {
    const st = await d.state();
    if (!st.slots.length) break;
    batches.push(st.slots.map((s) => s.id));
    const g = await gridOk(h.page, st, st.slots.length);
    if (!g.ok) gridAll = false;
    for (const id of st.slots.map((s) => s.id)) {
      const info = T[id];
      if (!zoom) await d.panTo(id);
      const home = await d.dbg('view');
      const opt = zoom ? { wait: 480, settle: 720 } : { wait: 220, settle: 420 };
      const r = { name: info.name };
      const ang = Math.random() * Math.PI * 2;
      if (check3) {
        r.neighbour = !(await d.drop(id, info.nb.cx - info.cx, info.nb.cy - info.cy, opt));
        r.outside = !(await d.drop(id, Math.cos(ang) * info.tol * 1.08, Math.sin(ang) * info.tol * 1.08, opt));
        r.inside = await d.drop(id, Math.cos(ang) * info.tol * 0.92, Math.sin(ang) * info.tol * 0.92, opt);
        r.ok = r.neighbour && r.outside && r.inside;
      } else {
        r.ok = await d.drop(id, 0, 0, opt);
      }
      const after = await d.dbg('view');
      // 完成した瞬間はトレイが退いて表示の基準が変わるので、最後の1つは数えない
      if (zoom && (await d.state()).placed.length < 26 && !same(after, home)) { homeAll = false; console.log('        表示が戻っていない', info.name, home, after); }
      if (!r.ok) console.log('       ', r);
      per.push(r);
      if (perPiece) await perPiece(id);
    }
  }
  return { batches, per, gridAll, homeAll };
}

// ===================================================================================
async function scenarioL1(browser, url) {
  console.log('\n[L1] 介助いちばん多い（指）  iPad 横 1366×1024');
  const h = await open(browser, url, { mode: 'touch' }); // 保存なし → レベル1
  const { page } = h, d = driver(h);
  let st = await d.state();
  const v0 = await d.dbg('view');

  check(st.btn === 'Lv1', `はじめて開くとレベル1（ボタン「${st.btn}」）`);
  const ui = await fixedUi(page);
  check(ui.ids === 'voice-toggle,level-toggle' && ui.text === 'Lv1' && ui.svgText === 0, `固定UIは音声とレベルのボタン2個だけ、画面の文字はレベルの数字だけ（「${ui.text}」）`);
  check(st.trayLeft + st.trayW === st.W && st.trayH === st.mapH && st.trayLeft < st.mapH, `地図は左側の縦長の領域（${st.trayLeft}×${st.mapH}）、トレイは右側（x ${st.trayLeft}〜${st.W}）`);
  let g = await gridOk(page, st, 8);
  check(g.ok, `トレイの8個は2列×4行（${g.cols}列×${g.rows}行）、ピースはマスの中、ボタンと重ならない`);
  const sc = st.slots.map((s) => s.scale);
  check(Math.max(...sc) - Math.min(...sc) < 0.01, `トレイのピースは共通縮尺（${sc[0].toFixed(2)} px/km）`);
  const top8 = Lv.RANK.slice(0, 8).map(String).sort().join();
  check(st.slots.map((s) => s.id).sort().join() === top8, '最初のトレイは大きくて特徴的な8つ（' + names(Lv.RANK.slice(0, 8)) + '）');
  check(Math.abs(v0.s - v0.s0) < 1e-6, `初めの表示は初期縮尺（${v0.s.toFixed(1)} px/km）`);
  await page.screenshot({ path: path.join(outDir, 'L1-start.png') });

  // 持つと自動ズーム（所属地域が画面に収まる）。2本目の指で地図は動かない。戻すと選ぶ前の表示へ
  const first = st.slots.find((s) => Lv.REGION_OF[s.id] === 'south') || st.slots[0];
  const info = T[first.id];
  await d.down(first.cx, first.cy);
  await d.moveTo(first.cx - 300, first.cy + 40, 8, 16);
  await sleep(520);
  const zt = await d.dbg('zoomTarget', Number(first.id)), vz = await d.dbg('view'), box = await d.dbg('zoomBox', Number(first.id)), zh = await d.dbg('zoomHome');
  const region = Lv.REGION_OF[first.id];
  const fl = await page.evaluate(() => { const f = document.querySelector('.float'); return f.getBoundingClientRect().width / f.viewBox.baseVal.width; });
  const onScreen = box[0] * vz.s + vz.tx >= -1 && box[2] * vz.s + vz.tx <= vz.W + 1 && box[1] * vz.s + vz.ty >= -1 && box[3] * vz.s + vz.ty <= vz.mapH + 1;
  check(Math.abs(vz.s - zt.s) < 1e-6 && !vz.animating && vz.s > v0.s * 1.4, `持つと自動ズーム: ${info.name}（${{ north: '北部', central: '中部', south: '南部' }[region]}）→ ${vz.s.toFixed(1)} px/km（初期の ${(vz.s / v0.s).toFixed(2)} 倍）`);
  check(onScreen, '所属地域が画面に収まって映る');
  check(Math.abs(fl - vz.s) / vz.s < 0.01 && (await d.state()).trayAway, `持っているピースは地図と同じ縮尺（${fl.toFixed(2)} px/km）、トレイは右へ退く`);
  check(zh && same(zh, v0), '選ぶ前の表示を覚えている');
  await page.screenshot({ path: path.join(outDir, 'L1-hold.png') });
  const before2 = await d.dbg('view');
  await d.touch('touchStart', [d.tp(first.cx - 300, first.cy + 40, 1), d.tp(300, 300, 2)]);
  for (let i = 1; i <= 8; i++) { await d.touch('touchMove', [d.tp(first.cx - 300, first.cy + 40, 1), d.tp(300 + 30 * i, 300 + 20 * i, 2)]); await sleep(16); }
  check(same(await d.dbg('view'), before2), 'ピースを持っている間、2本目の指で地図は動かない');
  await d.touch('touchEnd', []);
  await sleep(650);
  const vb = await d.dbg('view');
  check(same(vb, v0) && !(await d.dbg('zoomHome')) && !(await d.state()).trayAway, '違う場所で離すと、ピースはトレイへ、表示は選ぶ前に戻る');

  // パンしてから持っても、戻る先はパンした表示
  await d.gesture([450, 500], [450, 300], 10, 16, 120);
  await sleep(150);
  const vp = await d.dbg('view');
  await d.drop(first.id, 0, 0, { wait: 480, settle: 600, at: [80, 80] });
  check(same(await d.dbg('view'), vp) && !same(vp, v0), '地図を動かしてから選んでも、戻る先は選ぶ前（動かした後）の表示');
  // 戻る途中で地図を触ると、そこで止めて戻すのをやめる（ピースがトレイに戻り終わった後、表示が戻り終わる前）
  await d.drop(first.id, 0, 0, { wait: 480, settle: 0, at: [80, 80] });
  await sleep(300);
  await d.gesture([450, 500], [450, 480], 4, 16, 40);
  await sleep(500);
  const vstop = await d.dbg('view');
  check(!vstop.animating && !(await d.dbg('zoomHome')) && !same(vstop, vp, 2), '戻る途中で地図を触ると、そこで止まる（地図の操作が優先）');
  await page.evaluate(([s, cx, cy]) => window.OkinawaPuzzle.debug.setView(s, cx, cy), [v0.s, (v0.trayLeft / 2 - v0.tx) / v0.s, (v0.mapH / 2 - v0.ty) / v0.s]);
  check(same(await d.dbg('view'), v0), '（初めの表示に戻して続ける）');

  // ピンチで拡大縮小（ズームのレベルでも地図の操作はいつもどおり）
  const pinch = async (a0, b0x, a1, b1) => {
    await d.touch('touchStart', [d.tp(a0, 500, 1), d.tp(b0x, 500, 2)]);
    for (let i = 1; i <= 10; i++) await d.touch('touchMove', [d.tp(a0 + (a1 - a0) * i / 10, 500, 1), d.tp(b0x + (b1 - b0x) * i / 10, 500, 2)]), await sleep(16);
    await d.touch('touchEnd', []); await sleep(150);
  };
  await pinch(351, 551, 251, 651);
  const p1 = await d.dbg('view');
  check(p1.s > v0.s * 1.9 && p1.s < v0.s * 2.1, `ピンチで拡大（${v0.s.toFixed(2)} → ${p1.s.toFixed(2)}）`);
  await page.evaluate(([s, cx, cy]) => window.OkinawaPuzzle.debug.setView(s, cx, cy), [v0.s, (v0.trayLeft / 2 - v0.tx) / v0.s, (v0.mapH / 2 - v0.ty) / v0.s]);

  // 全26市町村
  const r = await playAll(h, d, { zoom: true });
  st = await d.state();
  check(JSON.stringify(r.batches.map((b) => b.length)) === '[8,8,8,2]' && new Set(r.batches.flat()).size === 26, '出題は 8,8,8,2 で26市町村が一度ずつ');
  check(r.gridAll, '毎回トレイは右側の2列グリッド（8個 = 2列×4行、最後の2個 = 2列×1行）');
  check(st.placed.length === 26, `26市町村すべてはまった（${st.placed.length}）`);
  check(r.per.every((x) => x.ok), `全市町村で 隣の位置×・許容の1.08倍×・0.92倍○（自動ズームした表示で。${r.per.filter((x) => x.ok).length}/26）`);
  check(r.homeAll, 'はめても戻しても、毎回 選ぶ前の表示に戻る');
  await sleep(700);
  await page.screenshot({ path: path.join(outDir, 'L1-complete.png') });
  check((await page.evaluate(() => window.__confettiCount)) === 1, '完成で紙吹雪');
  const info2 = await page.evaluate(() => window.OkinawaPuzzle.level());
  st = await d.state();
  check(info2.done && info2.round === 1 && info2.saved === 2 && st.btn === 'Lv2' && (await page.evaluate(() => localStorage.getItem('okinawa-puzzle-level'))) === '2', `クリアでレベル2に上がって保存（ボタン「${st.btn}」）`);
  check(h.errors.length === 0, 'コンソールエラー・警告なし' + (h.errors.length ? ': ' + h.errors.join(' | ') : ''));
  await page.reload();
  await page.waitForSelector('.slot[data-id] .tp');
  await sleep(600);
  const info3 = await page.evaluate(() => ({ lv: window.OkinawaPuzzle.level(), st: window.OkinawaPuzzle.debug.status() }));
  check(info3.lv.round === 2 && info3.st.placed === 0 && info3.st.batch === 8 && (await d.state()).btn === 'Lv2', '開き直すとレベル2から（続きから）');
  await h.context.close();
}

async function scenarioGlow(browser, url) {
  console.log('\n[L30] ヒントの光（指）');
  const h = await open(browser, url, { mode: 'touch', level: 30 });
  const { page } = h, d = driver(h);
  const st = await d.state(), v0 = await d.dbg('view');
  const P = Lv.params(30);
  const north = st.slots.find((s) => Lv.REGION_OF[s.id] === 'north'), south = st.slots.find((s) => Lv.REGION_OF[s.id] !== 'north');
  await d.down(north.cx, north.cy);
  await d.moveTo(north.cx - 200, north.cy, 6, 16);
  await sleep(250);
  let gl = await d.dbg('glow');
  check(gl && gl.half === 'north' && gl.alpha > 0.1 && Math.abs(gl.opacity - P.glow.opacity) < 1e-9, `北部の市町村（${T[north.id].name}）を持つと本島の北半分がほんのり光る（不透明度 ${gl && gl.alpha.toFixed(2)} / 最大 ${P.glow.opacity.toFixed(2)}、${Math.round(P.glow.duration)}ms）`);
  check(same(await d.dbg('view'), v0), 'ズームはしない（光と同時に使わない）');
  await page.screenshot({ path: path.join(outDir, 'L30-glow.png') });
  await sleep(P.glow.duration + 100);
  check(!(await d.dbg('glow')), '持ったままでも、時間がたつと光は消える');
  await d.up();
  await sleep(400);
  await d.down(south.cx, south.cy);
  await d.moveTo(south.cx - 200, south.cy, 6, 16);
  await sleep(250);
  gl = await d.dbg('glow');
  check(gl && gl.half === 'south', `中部・南部の市町村（${T[south.id].name}）を持つと南半分（中部＋南部）が光る`);
  await page.screenshot({ path: path.join(outDir, 'L30-glow-south.png') });
  await d.up();
  await sleep(250);
  check(!(await d.dbg('glow')), '離すと光は消える');
  check(h.errors.length === 0, 'コンソールエラー・警告なし' + (h.errors.length ? ': ' + h.errors.join(' | ') : ''));
  await h.context.close();
}

async function scenarioBorders(browser, url, level) {
  const P = Lv.params(level);
  console.log(`\n[L${level}] 境界線: ${P.border.mode === 'near' ? '持っている間だけ正解と近くの' + P.border.near + 'つ' : '持っている間だけ全部'}（指）`);
  const h = await open(browser, url, { mode: 'touch', level });
  const { page } = h, d = driver(h);
  const st = await d.state();
  const look = () => page.evaluate(() => ({
    b: window.OkinawaPuzzle.debug.borders(),
    baseStroke: getComputedStyle(document.querySelector('#base path')).stroke,
    coast: document.querySelectorAll('#coast path').length,
    coastShown: getComputedStyle(document.getElementById('coast')).display !== 'none',
  }));
  let lk = await look();
  check(lk.b.off && lk.baseStroke === 'none' && lk.coast === 1 && lk.coastShown, 'ふだんは市町村の境界線なし（海岸線だけ）');
  const s0 = st.slots[0];
  await d.down(s0.cx, s0.cy);
  await d.moveTo(s0.cx - 200, s0.cy, 6, 16);
  await sleep(250);
  lk = await look();
  if (P.border.mode === 'near') {
    const want = [Number(s0.id)].concat(Lv.nearIds(geomForNear(), Number(s0.id), P.border.near));
    check(lk.b.off && JSON.stringify(lk.b.sel) === JSON.stringify(want), `持つと正解と近くの${P.border.near}つだけ境界線が出る（${names(lk.b.sel)}）`);
  } else {
    check(!lk.b.off && lk.b.selAll && lk.baseStroke !== 'none', '持つと全部の境界線が出る');
  }
  await page.screenshot({ path: path.join(outDir, `L${level}-hold.png`) });
  await d.up();
  await sleep(400);
  lk = await look();
  check(lk.b.off && lk.b.sel.length === 0 && !lk.b.selAll, '離すと境界線はまた消える');
  check(h.errors.length === 0, 'コンソールエラー・警告なし' + (h.errors.length ? ': ' + h.errors.join(' | ') : ''));
  await h.context.close();
}

let geomCache = null;
function geomForNear() {
  if (geomCache) return geomCache;
  const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'okinawa_municipalities_simplified.geojson'), 'utf8'));
  const R = 6371.0088, rad = Math.PI / 180, polys = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
  const all = d.features.flatMap((f) => polys(f.geometry).flat(2));
  const lon0 = (Math.min(...all.map((c) => c[0])) + Math.max(...all.map((c) => c[0]))) / 2, lat0 = (Math.min(...all.map((c) => c[1])) + Math.max(...all.map((c) => c[1]))) / 2;
  const k = R * Math.cos(lat0 * rad), my = (la) => Math.log(Math.tan(Math.PI / 4 + la * rad / 2)), P = (c) => [k * (c[0] - lon0) * rad, -k * (my(c[1]) - my(lat0))];
  geomCache = { byId: {} };
  for (const f of d.features) {
    const rings = polys(f.geometry).flat(1).map((r) => r.map(P)), pts = rings.flat();
    geomCache.byId[f.properties.id] = { id: f.properties.id, rings, cx: T[String(f.properties.id)].cx, cy: T[String(f.properties.id)].cy,
      box: [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))] };
  }
  return geomCache;
}

async function scenarioL99(browser, url) {
  console.log('\n[L99] 介助いちばん少ない（マウス）  iPad 横 1366×1024');
  const h = await open(browser, url, { mode: 'mouse', level: 99 });
  const { page } = h, d = driver(h);
  let st = await d.state();
  const v0 = await d.dbg('view');
  check(st.btn === 'Lv99', `レベル99（ボタン「${st.btn}」）`);
  let g = await gridOk(page, st, 4);
  check(g.ok, `トレイの4個は2列×2行（${g.cols}列×${g.rows}行）`);
  const sc = st.slots.map((s) => s.scale);
  check(Math.abs(sc[0] - 7.58) < 0.05 && Math.max(...sc) - Math.min(...sc) < 0.01, `トレイの縮尺は L1 と同じ共通縮尺（${sc[0].toFixed(2)} px/km）`);
  const b0 = await d.dbg('borders');
  check(b0.off, '市町村の境界線なし（海岸線だけ）');
  await page.screenshot({ path: path.join(outDir, 'L99-start.png') });
  // ホイールで拡大縮小
  await page.mouse.move(451, 500); await page.mouse.wheel(0, -300); await sleep(100);
  const w1 = await d.dbg('view');
  await page.mouse.wheel(0, 300); await sleep(100);
  const w2 = await d.dbg('view');
  check(w1.s > v0.s * 1.3 && Math.abs(w2.s - v0.s) / v0.s < 0.02, `ホイールで拡大・縮小（${v0.s.toFixed(2)} → ${w1.s.toFixed(2)} → ${w2.s.toFixed(2)}）`);
  await page.evaluate(([s, cx, cy]) => window.OkinawaPuzzle.debug.setView(s, cx, cy), [v0.s, (v0.trayLeft / 2 - v0.tx) / v0.s, (v0.mapH / 2 - v0.ty) / v0.s]);

  // 持っている間も何も出ない
  const s0 = st.slots[0];
  let heldOk = true;
  const r = await playAll(h, d, {
    zoom: false,
    perPiece: null,
  });
  // 持っている間の様子は1つ目のピース（もう一度回を始めて）で見る
  st = await d.state();
  check(JSON.stringify(r.batches.map((b) => b.length)) === '[4,4,4,4,4,4,2]' && new Set(r.batches.flat()).size === 26, '出題は 4,4,4,4,4,4,2 で26市町村が一度ずつ');
  check(r.gridAll, '毎回トレイは右側の2列グリッド（4個 = 2列×2行、最後の2個 = 2列×1行）');
  check(st.placed.length === 26, `26市町村すべてはまった（${st.placed.length}）`);
  check(r.per.every((x) => x.ok), `全市町村で 隣の位置×・許容の1.08倍×・0.92倍○（初期縮尺での許容 最小 ${Math.min(...Object.values(T).map((t) => t.tol)) * v0.s | 0}px）`);
  await sleep(600);
  const bEnd = await d.dbg('borders');
  check(!bEnd.off, '完成した地図はいつもの見た目（境界線あり）');
  await page.screenshot({ path: path.join(outDir, 'L99-complete.png') });
  check((await page.evaluate(() => window.__confettiCount)) === 1, '完成で紙吹雪');
  const info = await page.evaluate(() => window.OkinawaPuzzle.level());
  check(info.saved === 99 && (await d.state()).btn === 'Lv99' && (await page.evaluate(() => localStorage.getItem('okinawa-puzzle-level'))) === '99', '99 をクリアしても 99 のまま');
  const c0 = await d.dbg('view');
  await d.gesture([451, 300], [451, 600], 10, 16, 120);
  await sleep(100);
  check(!same(await d.dbg('view'), c0), '完成後も地図を動かせる');

  // もう一度 L99 を始めて、持っている間に何も出ないことを確かめる
  await page.evaluate(() => window.OkinawaPuzzle.startRound(99));
  await sleep(500);
  st = await d.state();
  const v1 = await d.dbg('view');
  const sl = st.slots[0];
  await d.down(sl.cx, sl.cy);
  await d.moveTo(sl.cx - 300, sl.cy, 8, 16);
  await sleep(450);
  const bh = await d.dbg('borders');
  heldOk = same(await d.dbg('view'), v1) && !(await d.dbg('glow')) && bh.off && bh.sel.length === 0 && !bh.selAll;
  check(heldOk, '持っても自動ズーム・光・境界線は出ない');
  await page.screenshot({ path: path.join(outDir, 'L99-hold.png') });
  await d.up();
  await sleep(400);
  check(h.errors.length === 0, 'コンソールエラー・警告なし' + (h.errors.length ? ': ' + h.errors.join(' | ') : ''));
  await h.context.close();
}

async function scenarioPicker(browser, url) {
  console.log('\n[選ぶ] レベルの表と確認（指）');
  const h = await open(browser, url, { mode: 'touch', level: 5 });
  const { page } = h, d = driver(h);
  const tapBtn = () => page.click('#level-toggle');
  await tapBtn();
  await sleep(200);
  const pk = await page.evaluate(() => ({
    cells: document.querySelectorAll('.level-cell').length,
    cur: [...document.querySelectorAll('.level-cell.current')].map((c) => c.dataset.level).join(),
    legend: document.querySelector('.level-legend') && document.querySelector('.level-legend').innerText.replace(/\s+/g, ' '),
    expanded: document.getElementById('level-toggle').getAttribute('aria-expanded'),
  }));
  check(pk.cells === 99 && pk.cur === '5' && pk.expanded === 'true', `ボタンを押すと 1〜99 の表（今のレベル5に印）: ${pk.legend}`);
  await page.screenshot({ path: path.join(outDir, 'picker.png') });
  await page.mouse.click(20, 20); // 表の外
  await sleep(150);
  check(!(await page.$('.level-overlay')) && (await page.evaluate(() => window.OkinawaPuzzle.level().round)) === 5, '表の外を押すと何も変えずに閉じる');

  await tapBtn(); await sleep(150);
  await page.click('.level-cell[data-level="45"]');
  await sleep(500);
  let info = await page.evaluate(() => ({ lv: window.OkinawaPuzzle.level(), st: window.OkinawaPuzzle.debug.status() }));
  check(!(await page.$('.level-overlay')) && info.lv.round === 45 && info.st.batch === 8 && (await d.state()).btn === 'Lv45', 'まだ1つもはめていなければ、確認なしでそのレベル（45）で始まる');

  // 1つはめてからレベルを変える → 確認
  let st = await d.state();
  await d.panTo(st.slots[0].id);
  check(await d.drop(st.slots[0].id, 0, 0), '（1つはめる）');
  await tapBtn(); await sleep(150);
  await page.click('.level-cell[data-level="60"]');
  await sleep(200);
  const cf = await page.evaluate(() => ({
    title: document.querySelector('.level-confirm .level-title') && document.querySelector('.level-confirm .level-title').innerText,
    choices: [...document.querySelectorAll('.level-choice .choice-label')].map((e) => e.innerText).join('/'),
  }));
  check(cf.title === 'レベル 45 → 60' && cf.choices === '続ける/レベルを変える', `途中で変えると確認が出る（「${cf.title}」: ${cf.choices}）`);
  await page.screenshot({ path: path.join(outDir, 'confirm.png') });
  await page.click('.level-choice[data-choice="continue"]');
  await sleep(200);
  info = await page.evaluate(() => ({ lv: window.OkinawaPuzzle.level(), st: window.OkinawaPuzzle.debug.status() }));
  check(info.lv.round === 45 && info.lv.pending === 60 && info.st.placed === 1 && (await d.state()).btn === 'Lv45→60' && (await page.evaluate(() => localStorage.getItem('okinawa-puzzle-level'))) === '60', '「続ける」: 今の回をそのまま続け、次の回は60（ボタン「Lv45→60」）');

  // 完成させると、予約したレベル（+1 ではなく 60）になる
  while ((await d.state()).slots.length) {
    const id = (await d.state()).slots[0].id;
    await d.panTo(id);
    if (!(await d.drop(id, 0, 0))) { console.log('        はまらない', T[id].name); break; }
  }
  await sleep(400);
  info = await page.evaluate(() => window.OkinawaPuzzle.level());
  check(info.done && info.saved === 60 && (await d.state()).btn === 'Lv60', `完成すると予約したレベル60に（ボタン「${(await d.state()).btn}」）`);
  await tapBtn(); await sleep(150);
  check((await page.evaluate(() => document.querySelector('.level-cell.current').dataset.level)) === '60', '完成後の表は次の回のレベル（60）に印');
  await page.click('.level-cell[data-level="60"]');
  await sleep(500);
  info = await page.evaluate(() => ({ lv: window.OkinawaPuzzle.level(), st: window.OkinawaPuzzle.debug.status() }));
  check(!info.lv.done && info.lv.round === 60 && info.st.placed === 0 && info.st.batch === 4 && (await page.evaluate(() => document.querySelectorAll('#world path.placed').length)) === 0 && !(await page.$('.confetti')), '完成後に表から選ぶと、そのレベルで次の回が始まる（地図はグレーに戻る）');

  // 途中で「レベルを変える」
  st = await d.state();
  await d.panTo(st.slots[0].id);
  await d.drop(st.slots[0].id, 0, 0);
  await tapBtn(); await sleep(150);
  await page.click('.level-cell[data-level="70"]');
  await sleep(200);
  await page.click('.level-choice[data-choice="restart"]');
  await sleep(500);
  info = await page.evaluate(() => ({ lv: window.OkinawaPuzzle.level(), st: window.OkinawaPuzzle.debug.status() }));
  check(info.lv.round === 70 && info.lv.pending === null && info.st.placed === 0 && (await d.state()).btn === 'Lv70' && (await page.evaluate(() => localStorage.getItem('okinawa-puzzle-level'))) === '70', '「レベルを変える」: レベル70で最初からやり直す');
  check(h.errors.length === 0, 'コンソールエラー・警告なし' + (h.errors.length ? ': ' + h.errors.join(' | ') : ''));
  await h.context.close();
}

(async () => {
  const srv = await serve(ROOT);
  const browser = await chromium.launch();
  try {
    // E2E_ONLY=L1,L30,L80,L90,L99,picker で一部だけ実行（指定なしは全部）
    const only = (process.env.E2E_ONLY || '').split(',').filter(Boolean);
    const run = (name) => !only.length || only.includes(name);
    if (run('L1')) await scenarioL1(browser, srv.url);
    if (run('L30')) await scenarioGlow(browser, srv.url);
    if (run('L80')) await scenarioBorders(browser, srv.url, 80);
    if (run('L90')) await scenarioBorders(browser, srv.url, 90);
    if (run('L99')) await scenarioL99(browser, srv.url);
    if (run('picker')) await scenarioPicker(browser, srv.url);
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(`\n${failures ? 'NG ' + failures + ' 件' : 'すべて ok'}（スクリーンショット: ${outDir}）`);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
