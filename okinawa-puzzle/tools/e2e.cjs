// 遊び・レイアウトの E2E テスト（Playwright + Chromium）
//
//   node tools/e2e.cjs [スクリーンショットの出力先]
//
// okinawa-puzzle/ を自前の静的サーバーで配信し、iPad 横（1366×1024）で確認する:
//   - レイアウト（BRIEF.md 13）: 地図は画面左側の縦長の領域、トレイは画面右側の縦配列・2列グリッド
//     （4個 = 2列×2行、8個 = 2列×4行、最後の2個 = 2列×1行）。トレイの縮尺は個数によらず共通
//   - 指（タッチ）とマウスで全26市町村を実際に遊ぶ: 市町村ごとに
//     隣の市町村の位置（1つ分ずれ）では戻る／許容距離の1.08倍では戻る／0.92倍では吸着する
//   - ピースを持つとトレイが退き、ピースは地図と同じ縮尺。持っている間は2本目の指でも地図は動かない
//   - ピンチ・ホイールで拡大縮小、完成で紙吹雪1回、完成後も地図を動かせる、画面に文字なし
// 8個の格子は、ページ読み込み前に window.OKINAWA_PUZZLE_OPTIONS = { perBatch: 8 } として確認する
// （BRIEF3 の準備。ふだんの遊びは BRIEF.md どおり4個ずつ）。
//
// 必要: Playwright と Chromium（npm i -D playwright && npx playwright install chromium）。
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const { chromium } = require('playwright');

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

async function open(browser, url, { mode, perBatch }) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 1024 }, hasTouch: mode === 'touch', deviceScaleFactor: 1 });
  if (perBatch) await context.addInitScript((n) => { window.OKINAWA_PUZZLE_OPTIONS = { perBatch: n }; }, perBatch);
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
  return { context, page, cdp, errors };
}

function driver(page, cdp, mode) {
  const tp = (x, y, id = 1) => ({ x, y, id });
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  async function gesture(from, to, steps = 14, stepMs = 18, holdMs = 80) {
    if (mode === 'touch') {
      await touch('touchStart', [tp(from[0], from[1])]);
      for (let i = 1; i <= steps; i++) { const t = i / steps; await touch('touchMove', [tp(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t)]); await sleep(stepMs); }
      await sleep(holdMs);
      await touch('touchEnd', []);
    } else {
      await page.mouse.move(from[0], from[1]); await page.mouse.down();
      for (let i = 1; i <= steps; i++) { const t = i / steps; await page.mouse.move(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t); await sleep(stepMs); }
      await sleep(holdMs);
      await page.mouse.up();
    }
  }
  const state = () => page.evaluate(() => {
    const m = document.getElementById('world').getAttribute('transform').match(/matrix\(([^)]+)\)/)[1].split(/[ ,]+/).map(Number);
    const tray = document.getElementById('tray');
    const slots = [...document.querySelectorAll('.slot')].filter((s) => s.style.display !== 'none' && s.dataset.id).map((s) => {
      const t = s.querySelector('.tp'), r = t.getBoundingClientRect(), sr = s.getBoundingClientRect();
      return { id: s.dataset.id, cx: r.x + r.width / 2, cy: r.y + r.height / 2, lifted: t.classList.contains('lifted'), slot: { x: sr.x, y: sr.y, w: sr.width, h: sr.height }, piece: { x: r.x, y: r.y, w: r.width, h: r.height }, scale: r.width / t.viewBox.baseVal.width };
    });
    return {
      s: m[0], tx: m[4], ty: m[5], slots, W: innerWidth, H: innerHeight,
      trayLeft: tray.offsetLeft, trayW: tray.offsetWidth, trayH: tray.offsetHeight,
      mapH: innerHeight - document.getElementById('band').offsetHeight,
      trayAway: tray.classList.contains('away'),
      placed: [...document.querySelectorAll('#world path.placed')].map((p) => p.dataset.id),
      floats: document.querySelectorAll('.float').length,
    };
  });
  const target = (id) => page.evaluate((id) => { const r = document.querySelector(`#world path[data-id="${id}"]`).getBoundingClientRect(); return { cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; }, id);
  // 地図をドラッグして目標点を、地図が見えている領域（トレイの左）の中央へ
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
  return { tp, touch, gesture, state, target, panTo };
}

// トレイの並びの検査: 画面右側・2列グリッド・行数 = ⌈個数/2⌉・ピースはマスの中・ボタンと重ならない
async function gridOk(page, st, n) {
  const xs = [...new Set(st.slots.map((s) => Math.round(s.slot.x)))].sort((a, b) => a - b);
  const ys = [...new Set(st.slots.map((s) => Math.round(s.slot.y)))].sort((a, b) => a - b);
  const vb = await page.locator('#voice-toggle').boundingBox();
  const order = st.slots.every((s, i) => Math.round(s.slot.x) === xs[i % 2] && Math.round(s.slot.y) === ys[Math.floor(i / 2)]);
  const inTray = st.slots.every((s) => s.slot.x >= st.trayLeft - 0.5 && s.slot.x + s.slot.w <= st.W + 0.5 && s.slot.y >= -0.5 && s.slot.y + s.slot.h <= st.mapH + 0.5);
  const inSlot = st.slots.every((s) => s.piece.x >= s.slot.x - 0.5 && s.piece.x + s.piece.w <= s.slot.x + s.slot.w + 0.5 && s.piece.y >= s.slot.y - 0.5 && s.piece.y + s.piece.h <= s.slot.y + s.slot.h + 0.5);
  const noBtn = st.slots.every((s) => s.slot.y >= vb.y + vb.height - 0.5);
  return { ok: st.slots.length === n && xs.length === Math.min(2, n) && ys.length === Math.ceil(n / 2) && order && inTray && inSlot && noBtn, cols: xs.length, rows: ys.length };
}

async function run(browser, url, mode) {
  console.log(`\n[${mode === 'touch' ? '指' : 'マウス'}] iPad 横 1366×1024`);
  const { context, page, cdp, errors } = await open(browser, url, { mode });
  const d = driver(page, cdp, mode);
  let st = await d.state();
  const s0 = st.s;

  // ---- レイアウト ----
  check(st.trayLeft + st.trayW === st.W && st.trayH === st.mapH, `トレイは画面右側の縦長の領域（x ${st.trayLeft}〜${st.W}、高さ ${st.trayH}）`);
  check(st.trayLeft < st.mapH, `地図の領域は画面左側の縦長（幅 ${st.trayLeft} × 高さ ${st.mapH}）`);
  let g = await gridOk(page, st, 4);
  check(g.ok, `トレイの4個は2列×2行（${g.cols}列×${g.rows}行）、ピースはマスの中、音声ボタンと重ならない`);
  const ratios = st.slots.map((s) => s.scale);
  check(Math.max(...ratios) - Math.min(...ratios) < 0.01, `トレイのピースは共通縮尺（${ratios.map((r) => r.toFixed(2)).join(', ')} px/km）`);
  const isl = await page.evaluate(() => document.getElementById('world').getBoundingClientRect());
  check(isl.height > st.mapH && isl.width <= st.trayLeft, `初期表示: 本島の東西は地図の領域に収まり、南北は少しはみ出す（スクロールが要る: 島 ${Math.round(isl.width)}×${Math.round(isl.height)}px、縮尺 ${s0.toFixed(1)} px/km）`);
  if (mode === 'touch') await page.screenshot({ path: path.join(outDir, 'layout-4.png') });

  // ---- 画面の決まり ----
  check((await page.evaluate(() => document.body.innerText.trim())) === '' && (await page.evaluate(() => document.querySelectorAll('svg text').length)) === 0, '画面に文字なし');
  check((await page.evaluate(() => [...document.querySelectorAll('button, input, select, a')].map((e) => e.id).join())) === 'voice-toggle', '固定UIは音声ボタン1個だけ');

  if (mode === 'touch') {
    // 持ったらトレイが退く・地図と同じ縮尺・2本目の指で地図は動かない・違う場所で離すと元の位置へ
    const sl = st.slots[0];
    const before = await d.state();
    await d.touch('touchStart', [d.tp(sl.cx, sl.cy, 1)]);
    for (let i = 1; i <= 8; i++) { await d.touch('touchMove', [d.tp(sl.cx - 50 * i, sl.cy, 1)]); await sleep(20); }
    await sleep(250);
    const mid = await d.state();
    const fl = await page.evaluate(() => { const f = document.querySelector('.float'); return f.getBoundingClientRect().width / f.viewBox.baseVal.width; });
    check(mid.trayAway && mid.floats === 1 && Math.abs(fl - mid.s) / mid.s < 0.01, `持つとトレイが右へ退き、ピースは地図と同じ縮尺（${fl.toFixed(2)} / ${mid.s.toFixed(2)} px/km）`);
    await page.screenshot({ path: path.join(outDir, 'dragging.png') });
    await d.touch('touchStart', [d.tp(sl.cx - 400, sl.cy, 1), d.tp(300, 300, 2)]);
    for (let i = 1; i <= 8; i++) { await d.touch('touchMove', [d.tp(sl.cx - 400, sl.cy, 1), d.tp(300 + 30 * i, 300 + 20 * i, 2)]); await sleep(16); }
    const after = await d.state();
    check(after.tx === before.tx && after.ty === before.ty && after.s === before.s, 'ピースを持っている間、2本目の指で地図は動かない');
    await d.touch('touchEnd', []);
    await sleep(500);
    const back = await d.state();
    const b0 = back.slots.find((s) => s.id === sl.id);
    check(!back.trayAway && back.placed.length === 0 && b0 && !b0.lifted && Math.abs(b0.cx - sl.cx) < 0.5 && Math.abs(b0.cy - sl.cy) < 0.5, '違う場所で離すとトレイの元の位置に戻る');

    // ピンチ
    const pinch = async (a0, b0x, a1, b1) => {
      await d.touch('touchStart', [d.tp(a0, 500, 1), d.tp(b0x, 500, 2)]);
      for (let i = 1; i <= 10; i++) await d.touch('touchMove', [d.tp(a0 + (a1 - a0) * i / 10, 500, 1), d.tp(b0x + (b1 - b0x) * i / 10, 500, 2)]), await sleep(16);
      await d.touch('touchEnd', []); await sleep(150);
    };
    const p0 = await d.state();
    await pinch(351, 551, 251, 651);
    const p1 = await d.state();
    check(p1.s > p0.s * 1.9 && p1.s < p0.s * 2.1, `ピンチで拡大（${p0.s.toFixed(2)} → ${p1.s.toFixed(2)}）`);
    await pinch(201, 701, 351, 551);
    const p2 = await d.state();
    await pinch(101, 801, 401, 501);
    const p3 = await d.state();
    const bb = await page.evaluate(() => document.getElementById('world').getBoundingClientRect());
    check(p2.s < p1.s && bb.top >= -1 && bb.bottom <= p3.mapH + 1 && bb.left >= -1 && bb.right <= p3.trayLeft + 1, `縮小すると本島全体が地図の領域（トレイの左）に収まる（${p3.s.toFixed(2)} px/km）`);
    await page.screenshot({ path: path.join(outDir, 'zoomed-out.png') });
    await pinch(401, 501, 451 - 50 * s0 / p3.s, 451 + 50 * s0 / p3.s);
    const p4 = await d.state();
    check(Math.abs(p4.s - s0) / s0 < 0.03, `ピンチで初期縮尺へ戻せる（${p4.s.toFixed(2)}）`);
  } else {
    const w0 = await d.state();
    await page.mouse.move(451, 500); await page.mouse.wheel(0, -300); await sleep(100);
    const w1 = await d.state();
    await page.mouse.wheel(0, 300); await sleep(100);
    const w2 = await d.state();
    check(w1.s > w0.s * 1.3 && Math.abs(w2.s - w0.s) / w0.s < 0.02, `ホイールで拡大・縮小（${w0.s.toFixed(2)} → ${w1.s.toFixed(2)} → ${w2.s.toFixed(2)}）`);
  }

  // ---- 全26市町村 ----
  const batches = [], per = [];
  let gridAll = true;
  while (true) {
    st = await d.state();
    if (!st.slots.length) break;
    batches.push(st.slots.map((s) => s.id));
    g = await gridOk(page, st, st.slots.length);
    if (!g.ok) gridAll = false;
    if (st.slots.length === 2) {
      check(g.ok && g.cols === 2 && g.rows === 1, `最後の回の2個は2列×1行（${g.cols}列×${g.rows}行）`);
      if (mode === 'touch') await page.screenshot({ path: path.join(outDir, 'layout-last2.png') });
    }
    for (const id of st.slots.map((s) => s.id)) {
      const info = T[id];
      await d.panTo(id);
      const tg = await d.target(id);
      let s = await d.state();
      const r = { name: info.name, tolPx: info.tol * s.s };
      const drop = async (ox, oy) => {
        const cur = (await d.state()).slots.find((x) => x.id === id);
        await d.gesture([cur.cx, cur.cy], [tg.cx + ox, tg.cy + oy]);
        await sleep(450);
        return (await d.state()).placed.includes(id);
      };
      const ang = Math.random() * Math.PI * 2;
      r.neighbour = !(await drop((info.nb.cx - info.cx) * s.s, (info.nb.cy - info.cy) * s.s));
      r.outside = !(await drop(Math.cos(ang) * info.tol * 1.08 * s.s, Math.sin(ang) * info.tol * 1.08 * s.s));
      r.inside = await drop(Math.cos(ang) * info.tol * 0.92 * s.s, Math.sin(ang) * info.tol * 0.92 * s.s);
      r.ok = r.neighbour && r.outside && r.inside;
      if (!r.ok) console.log('       ', r);
      per.push(r);
    }
  }
  st = await d.state();
  check(gridAll, `毎回トレイは右側の2列グリッド（${batches.map((b) => b.length).join(',')}個）`);
  check(JSON.stringify(batches.map((b) => b.length)) === '[4,4,4,4,4,4,2]' && new Set(batches.flat()).size === 26, '出題は 4,4,4,4,4,4,2 で26市町村が一度ずつ');
  check(st.placed.length === 26, `26市町村すべてはまった（${st.placed.length}）`);
  check(per.every((r) => r.ok), `全市町村で 隣の位置×・許容の1.08倍×・0.92倍○（${per.filter((r) => r.ok).length}/26、初期縮尺での許容 最小 ${Math.min(...per.map((r) => r.tolPx / st.s * s0)).toFixed(0)}px）`);
  await sleep(600);
  if (mode === 'touch') await page.screenshot({ path: path.join(outDir, 'complete.png') });
  check((await page.evaluate(() => window.__confettiCount)) === 1, '完成で紙吹雪');
  const c0 = await d.state();
  await d.gesture([451, 300], [451, 600], 10, 16, 120);
  await sleep(100);
  const c1 = await d.state();
  check(c1.ty !== c0.ty && c1.trayAway && c1.placed.length === 26, '完成後はトレイが退き、地図を動かせる');
  await sleep(5200);
  check((await page.evaluate(() => [window.__confettiCount, document.querySelectorAll('.confetti').length])).join() === '1,0', '紙吹雪は一度だけで終わる');
  check(errors.length === 0, 'コンソールエラー・警告なし' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await context.close();
}

(async () => {
  const srv = await serve(ROOT);
  const browser = await chromium.launch();
  try {
    // 8個の格子（BRIEF3 の準備）
    console.log('\n[8個] iPad 横 1366×1024、perBatch 8');
    {
      const h = await open(browser, srv.url, { mode: 'touch', perBatch: 8 });
      const st = await driver(h.page, h.cdp, 'touch').state();
      const g = await gridOk(h.page, st, 8);
      check(g.ok && g.cols === 2 && g.rows === 4, `8個は2列×4行（${g.cols}列×${g.rows}行）、ピースはマスの中、音声ボタンと重ならない`);
      const sc = st.slots.map((s) => s.scale);
      check(Math.max(...sc) - Math.min(...sc) < 0.01, `8個でもトレイの縮尺は共通（${sc[0].toFixed(2)} px/km）`);
      await h.page.screenshot({ path: path.join(outDir, 'layout-8.png') });
      await h.context.close();
    }
    await run(browser, srv.url, 'touch');
    await run(browser, srv.url, 'mouse');
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(`\n${failures ? 'NG ' + failures + ' 件' : 'すべて ok'}（スクリーンショット: ${outDir}）`);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
