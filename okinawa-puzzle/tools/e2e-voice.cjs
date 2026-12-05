// 音声（BRIEF2）の E2E テスト（Playwright + Chromium）
//
//   node tools/e2e-voice.cjs [スクリーンショットの出力先]
//
// okinawa-puzzle/ を自前の静的サーバー（Range 対応、公開ページ相当）で配信し、3つの条件で確認する:
//   A. iPad Safari の再生制限を再現し、指（タッチ）で全26市町村を実際に遊ぶ
//      - 指を置いた瞬間は再生許可にならず、離す・クリック・キーで許可になる
//      - <audio> 要素ごとに、許可された操作の中で一度再生するまでプログラムから鳴らせない
//      の2つをテスト側で上乗せして、場面ごとの音・1本ずつ鳴ること・打ち切り・ON/OFF・完成を見る
//   B. ふつうの Chromium（マウス）: 全59本が読み込めて長さが生成記録と合うか、OFF のまま完成させて無音か
//   C. 音声ファイルが1本も読めない（通信を遮断）: それでもゲームが最後まで進むか
//
// 必要: Playwright と Chromium（npm i -D playwright && npx playwright install chromium）。
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const outDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'okinawa-puzzle-voice-'));
fs.mkdirSync(outDir, { recursive: true });
const FILES = (() => {
  const text = fs.readFileSync(path.join(ROOT, 'data', 'voice_files.js'), 'utf8');
  return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
})();
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'voice', 'production_manifest.json'), 'utf8'));
const REPORT = JSON.parse(fs.readFileSync(path.join(ROOT, 'voice', 'verification_report.json'), 'utf8'));
const NAME = Object.fromEntries(MANIFEST.municipalities.map((m) => [String(m.code), m.name]));
const ALL_FILES = [...Object.values(FILES.hold), ...Object.values(FILES.placed), ...FILES.enc, ...FILES.complete];

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg);
  else { failures++; console.log('  NG   ' + msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- 公開ページ相当の静的サーバー（Range 対応） ---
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

// --- ページに仕込む計測（と iPad Safari の制限の再現） ---
function instrument(opts) {
  window.__plays = [];   // play() の呼び出し {src, allowed, gesture, t}
  window.__media = [];   // 作られた <audio>
  window.__confettiAt = [];
  const OrigAudio = window.Audio;
  window.Audio = new Proxy(OrigAudio, { construct(t, a) { const el = new t(...a); window.__media.push(el); return el; } });
  const ce = document.createElement.bind(document);
  document.createElement = function (n, o) { const el = ce(n, o); if (/^(audio|video)$/i.test(n)) window.__media.push(el); return el; };
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
    if (n.classList && n.classList.contains('confetti')) window.__confettiAt.push(performance.now());
  }))).observe(document, { childList: true, subtree: true });
  let gesture = false;
  if (opts.ios) {
    const on = () => { gesture = true; setTimeout(() => { gesture = false; }, 0); };
    for (const t of ['touchend', 'click', 'keydown', 'mousedown']) window.addEventListener(t, on, true);
    window.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') on(); }, true);
    window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') on(); }, true);
  }
  const unlockedEls = new WeakSet();
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    const src = this.src || '';
    const name = src.startsWith('data:') ? 'silent' : src.split('/').pop();
    if (opts.ios && !unlockedEls.has(this) && !gesture) {
      window.__plays.push({ src: name, allowed: false, gesture, t: performance.now() });
      return Promise.reject(new DOMException('iOS emulation: user gesture required', 'NotAllowedError'));
    }
    if (opts.ios) unlockedEls.add(this);
    window.__plays.push({ src: name, allowed: true, gesture, t: performance.now() });
    return play.apply(this, arguments);
  };
}

async function openGame(browser, url, { ios = false, touch = true, block = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 1024 }, hasTouch: touch, deviceScaleFactor: 1 });
  await context.addInitScript(instrument, { ios });
  // 音声の確認は、自動ズーム・ヒントの光がなく、トレイが4個のレベル（BRIEF3 の L60）で行う
  await context.addInitScript(() => { try { localStorage.setItem('okinawa-puzzle-level', '60'); } catch (e) { /* noop */ } });
  const page = await context.newPage();
  const errors = [];
  const audioRequests = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/audio\//.test(m.text()) && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('request', (r) => { if (r.url().includes('/audio/')) audioRequests.push(r.url()); });
  if (block) await page.route('**/audio/**', (r) => r.abort());
  await page.goto(url + 'index.html');
  await page.waitForSelector('.slot[data-id] .tp');
  await sleep(700);
  const cdp = await context.newCDPSession(page);
  return { context, page, cdp, errors, audioRequests };
}

// --- 操作 ---
function driver(h, mode) {
  const { page, cdp } = h;
  const tp = (x, y, id = 1) => ({ x, y, id });
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  async function gesture(from, to, steps = 12, stepMs = 16, holdMs = 80) {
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
  async function tap(x, y) {
    if (mode === 'touch') { await touch('touchStart', [tp(x, y)]); await sleep(40); await touch('touchEnd', []); }
    else await page.mouse.click(x, y);
  }
  const state = () => page.evaluate(() => {
    const m = document.getElementById('world').getAttribute('transform').match(/matrix\(([^)]+)\)/)[1].split(/[ ,]+/).map(Number);
    const tray = document.getElementById('tray');
    const slots = [...document.querySelectorAll('.slot')].filter((s) => s.style.display !== 'none' && s.dataset.id).map((s) => {
      const r = s.querySelector('.tp').getBoundingClientRect();
      return { id: s.dataset.id, cx: r.x + r.width / 2, cy: r.y + r.height / 2, lifted: s.querySelector('.tp').classList.contains('lifted') };
    });
    return {
      s: m[0], tx: m[4], ty: m[5], slots, W: innerWidth,
      // 地図が見えている領域 = トレイ（画面右側）の左、下端の帯の上
      trayLeft: tray.offsetLeft, mapH: innerHeight - document.getElementById('band').offsetHeight,
      trayAway: tray.classList.contains('away'),
      placed: [...document.querySelectorAll('#world path.placed')].map((p) => p.dataset.id),
      busy: document.querySelectorAll('.float').length,
    };
  });
  const target = (id) => page.evaluate((id) => { const r = document.querySelector(`#world path[data-id="${id}"]`).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, id);
  async function panTo(id) {
    for (let i = 0; i < 8; i++) {
      const st = await state(), t = await target(id);
      const dx = st.trayLeft / 2 - t.x, dy = st.mapH / 2 - t.y;
      if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      const lim = Math.min(st.trayLeft, st.mapH) - 120;
      const sx = Math.max(-lim, Math.min(lim, dx)), sy = Math.max(-lim, Math.min(lim, dy));
      const x0 = Math.abs(sx) < 1 ? st.trayLeft / 2 : (sx > 0 ? 60 : st.trayLeft - 60), y0 = Math.abs(sy) < 1 ? st.mapH / 2 : (sy > 0 ? 60 : st.mapH - 60);
      await gesture([x0, y0], [x0 + sx, y0 + sy], 10, 16, 120);
      await sleep(60);
      const st2 = await state();
      if (Math.abs(st2.tx - st.tx) < 0.5 && Math.abs(st2.ty - st.ty) < 0.5) return;
    }
  }
  // トレイのピースを (目標の中心 + 指定のずれ) へ運んで離す
  async function drop(id, dxKm = 0, dyKm = 0) {
    const st = await state(), sl = st.slots.find((s) => s.id === id), t = await target(id);
    await gesture([sl.cx, sl.cy], [t.x + dxKm * st.s, t.y + dyKm * st.s]);
  }
  async function settle() { for (let i = 0; i < 40; i++) { if (!(await state()).busy) { await sleep(80); return; } await sleep(30); } }
  return { gesture, tap, touch, tp, state, target, panTo, drop, settle };
}

const voiceState = (page) => page.evaluate(() => ({
  v: window.OkinawaVoice.debug.state(),
  media: window.__media.map((m) => ({ src: (m.currentSrc || m.src || '').startsWith('data:') ? 'silent' : (m.currentSrc || m.src || '').split('/').pop(), paused: m.paused, time: m.currentTime })),
  plays: window.__plays.slice(),
  log: window.OkinawaVoice.debug.log(),
}));
const realPlays = (plays) => plays.filter((p) => p.src !== 'silent');

// 中心間距離で一番近い市町村（隣の市町村の位置に落とす = 1つ分ずれ）
function neighbourOffsets() {
  const R = 6371.0088, rad = Math.PI / 180;
  const geo = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'okinawa_municipalities_simplified.geojson'), 'utf8'));
  const all = geo.features.flatMap((f) => f.geometry.coordinates.flat(2));
  const lon0 = (Math.min(...all.map((c) => c[0])) + Math.max(...all.map((c) => c[0]))) / 2;
  const lat0 = (Math.min(...all.map((c) => c[1])) + Math.max(...all.map((c) => c[1]))) / 2;
  const k = R * Math.cos(lat0 * rad), my = (la) => Math.log(Math.tan(Math.PI / 4 + la * rad / 2));
  const P = (c) => [k * (c[0] - lon0) * rad, -k * (my(c[1]) - my(lat0))];
  const bbc = geo.features.map((f) => {
    const pts = f.geometry.coordinates.flat(2).map(P);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return { id: String(f.properties.id), x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  });
  const out = {};
  for (const a of bbc) {
    let best = null;
    for (const b of bbc) if (b !== a) { const d = Math.hypot(a.x - b.x, a.y - b.y); if (!best || d < best.d) best = { d, dx: b.x - a.x, dy: b.y - a.y }; }
    out[a.id] = best;
  }
  return out;
}

(async () => {
  const srv = await serve(ROOT);
  const browser = await chromium.launch();
  const NB = neighbourOffsets();
  try {
    // ============ A ============
    console.log('\n[A] iPad Safari の再生制限を再現（指で操作、全26市町村）');
    {
      const h = await openGame(browser, srv.url, { ios: true, touch: true });
      const { page } = h;
      const d = driver(h, 'touch');
      let vs = await voiceState(page);
      check(h.audioRequests.length === 0 && vs.plays.length === 0 && vs.media.length === 0, 'ページを開いただけでは音声を読み込まず、鳴らさない');
      check((await page.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.id).join())) === 'voice-toggle,level-toggle' && (await page.evaluate(() => document.body.innerText.replace(/\s/g, ''))) === 'Lv60', '固定UIは音声ボタンとレベルのボタンの2個だけ・文字はレベルの数字だけ');
      check(vs.v.enabled && (await page.getAttribute('#voice-toggle', 'aria-pressed')) === 'true', '既定は ON');
      await page.screenshot({ path: path.join(outDir, 'A-01-initial.png') });

      // 最初の操作: トレイのピースを持ってその場で離す（戻しただけ）
      let st = await d.state();
      const first = st.slots[0];
      await d.gesture([first.cx, first.cy], [first.cx + 4, first.cy - 6], 3, 16, 60);
      await d.settle();
      vs = await voiceState(page);
      const holdTry = vs.plays.find((p) => p.src === FILES.hold[first.id]);
      check(holdTry && !holdTry.allowed, `最初に指を置いた瞬間の hold は iOS では許可されない（再現できている）: ${NAME[first.id]}`);
      check(vs.v.unlocked && vs.plays.some((p) => p.src === 'silent' && p.allowed && p.gesture), '指を離した時点で無音を再生して解錠される');
      check(!vs.log.some((e) => e.kind === 'miss'), 'トレイの上で離した（戻しただけ）ときは励まさない');

      // 以降: 全市町村を遊ぶ。ときどき間違え（隣の位置・連続も）、はまった直後に次を持つ
      const encSeq = [];
      const perPiece = [];
      let holdOk = 0, placedOk = 0, interruptChecked = false, offChecked = false;
      while (true) {
        st = await d.state();
        if (!st.slots.length) break;
        for (const id of st.slots.map((s) => s.id)) {
          await d.panTo(id);
          // 間違え: 2回に1回、うち一部は2連続
          const misses = perPiece.length % 2 === 0 ? (perPiece.length % 3 === 0 ? 2 : 1) : 0;
          for (let i = 0; i < misses; i++) {
            const before = (await voiceState(page)).log.length;
            await d.drop(id, NB[id].dx, NB[id].dy);
            await d.settle();
            vs = await voiceState(page);
            const newLog = vs.log.slice(before);
            const miss = newLog.find((e) => e.kind === 'miss');
            if (miss) encSeq.push(miss.file);
            const m = vs.media[0];
            check(miss && !(await d.state()).placed.includes(id) && m && m.src === miss.file && !m.paused, `間違い → 励まし ${miss ? miss.file : '(なし)'}（${NAME[id]} を隣の位置へ）`);
          }
          // 持つ → hold、はめる → placed
          const before = (await voiceState(page)).plays.length;
          const s0 = await d.state(), sl = s0.slots.find((s) => s.id === id), t = await d.target(id);
          await d.touch('touchStart', [d.tp(sl.cx, sl.cy)]);
          await sleep(30);
          vs = await voiceState(page);
          const hp = realPlays(vs.plays.slice(before));
          const holdGood = hp.length === 1 && hp[0].src === FILES.hold[id] && hp[0].allowed && !hp[0].gesture;
          if (holdGood) holdOk++;
          for (let i = 1; i <= 12; i++) { await d.touch('touchMove', [d.tp(sl.cx + (t.x - sl.cx) * i / 12, sl.cy + (t.y - sl.cy) * i / 12)]); await sleep(16); }
          await sleep(250);
          vs = await voiceState(page);
          const holdPlaying = vs.media.length === 1 && vs.media[0].src === FILES.hold[id] && !vs.media[0].paused && vs.media[0].time > 0.05;
          const mid = vs.plays.length;
          await d.touch('touchEnd', []);
          await sleep(300);
          vs = await voiceState(page);
          const pp = realPlays(vs.plays.slice(mid));
          const placedGood = pp.length >= 1 && pp[0].src === FILES.placed[id] && pp[0].allowed && (await d.state()).placed.includes(id);
          const lastPiece = (await d.state()).placed.length === 26;
          const placedPlaying = lastPiece || (vs.media[0].src === FILES.placed[id] && !vs.media[0].paused && vs.media[0].time > 0.05);
          if (placedGood && placedPlaying) placedOk++;
          perPiece.push({ id, holdGood, holdPlaying, placedGood, placedPlaying });
          if (!holdGood || !holdPlaying || !placedGood || !placedPlaying) console.log('       ', NAME[id], { holdGood, holdPlaying, placedGood, placedPlaying });

          // placed の途中で次のピースを持つ → hold で打ち切り（1回だけ確認）
          if (!interruptChecked && !lastPiece) {
            const nx = (await d.state()).slots.find((s) => s.id !== id);
            if (nx) {
              interruptChecked = true;
              await d.gesture([nx.cx, nx.cy], [nx.cx + 3, nx.cy - 5], 2, 16, 150);
              vs = await voiceState(page);
              const seq = realPlays(vs.plays).slice(-2).map((p) => p.src);
              check(seq[0] === FILES.placed[id] && seq[1] === FILES.hold[nx.id] && vs.media.length === 1 && vs.media[0].src === FILES.hold[nx.id],
                `placed の再生中に次のピースを持つと hold で打ち切る（1本ずつ、<audio> は ${vs.media.length} 個）`);
              await d.settle();
            }
          }
          // ON/OFF（途中で1回）: 鳴っている最中に OFF → すぐ止まる、OFF 中は鳴らない、地図も動かない、ON で戻る
          if (!offChecked && perPiece.length === 9) {
            offChecked = true;
            const b = await page.locator('#voice-toggle').boundingBox();
            const st1 = await d.state();
            await d.tap(b.x + b.width / 2, b.y + b.height / 2);
            await sleep(80);
            vs = await voiceState(page);
            const st2 = await d.state();
            check(!vs.v.enabled && vs.media[0].paused && (await page.getAttribute('#voice-toggle', 'aria-pressed')) === 'false', 'OFF にすると鳴っている音がすぐ止まる');
            check(st1.tx === st2.tx && st1.ty === st2.ty && st1.s === st2.s && !st2.trayAway, 'ボタンを押しても地図・ピースは動かない');
            await page.screenshot({ path: path.join(outDir, 'A-02-voice-off.png') });
            const n0 = vs.plays.length, l0 = vs.log.length;
            const nx = st2.slots[0];
            await d.panTo(nx.id);
            await d.drop(nx.id, NB[nx.id].dx, NB[nx.id].dy); await d.settle();
            await d.drop(nx.id); await d.settle();
            vs = await voiceState(page);
            const muted = vs.log.slice(l0).filter((e) => e.muted).map((e) => e.kind);
            check(realPlays(vs.plays.slice(n0)).length === 0 && vs.media[0].paused && ['hold', 'miss', 'hold', 'placed'].every((k) => muted.includes(k)), `OFF 中は持つ・間違える・はめるで鳴らない（要求は muted: ${muted.join(',')}）`);
            perPiece.push({ id: nx.id, holdGood: true, holdPlaying: true, placedGood: true, placedPlaying: true, off: true });
            await d.tap(b.x + b.width / 2, b.y + b.height / 2);
            await sleep(80);
            check((await voiceState(page)).v.enabled && (await page.getAttribute('#voice-toggle', 'aria-pressed')) === 'true', 'もう一度押すと ON に戻る');
            break; // トレイの並びが変わったので取り直す
          }
        }
      }
      st = await d.state();
      check(st.placed.length === 26, `26市町村すべてはまった（${st.placed.length}）`);
      const played = perPiece.filter((p) => !p.off);
      check(played.every((p) => p.holdGood && p.holdPlaying), `持つたびにその市町村の hold が鳴る（${played.filter((p) => p.holdGood && p.holdPlaying).length}/${played.length}）`);
      check(played.every((p) => p.placedGood && p.placedPlaying), `はまるたびにその市町村の placed が鳴る（${played.filter((p) => p.placedGood && p.placedPlaying).length}/${played.length}）`);
      check(encSeq.length >= 15 && encSeq.every((f, i) => i === 0 || f !== encSeq[i - 1]), `励ましは毎回鳴り、同じものが2回続かない（${encSeq.length}回）`);
      check(new Set(encSeq).size === 5, `励まし5本すべてが使われる（${new Set(encSeq).size}種）`);
      await sleep(400);
      vs = await voiceState(page);
      const comp = realPlays(vs.plays).filter((p) => FILES.complete.includes(p.src));
      const confetti = await page.evaluate(() => window.__confettiAt.slice());
      check(comp.length === 1 && confetti.length === 1 && Math.abs(comp[0].t - confetti[0]) < 50 && comp[0].allowed,
        `完成で紙吹雪と同時に complete が鳴る（${comp[0] && comp[0].src}, 差 ${comp[0] && confetti[0] ? (confetti[0] - comp[0].t).toFixed(1) : '?'}ms）`);
      check(vs.media.length === 1 && FILES.complete.includes(vs.media[0].src) && !vs.media[0].paused, `完成の音が再生中（最後の placed は打ち切られて1本だけ鳴る）`);
      await page.screenshot({ path: path.join(outDir, 'A-03-complete.png') });
      check(h.errors.length === 0, 'コンソールエラーなし' + (h.errors.length ? ': ' + h.errors.join(' | ') : ''));
      await h.context.close();
    }

    // ============ B ============
    console.log('\n[B] ふつうの Chromium（マウス）: 全59本の読み込み、OFF のまま完成');
    {
      const h = await openGame(browser, srv.url, { ios: false, touch: false });
      const { page } = h;
      const d = driver(h, 'mouse');
      const durations = await page.evaluate(async (files) => {
        const out = {};
        await Promise.all(files.map((f) => new Promise((res) => {
          const a = new Audio();
          a.preload = 'metadata';
          a.addEventListener('loadedmetadata', () => { out[f] = a.duration; res(); });
          a.addEventListener('error', () => { out[f] = -1; res(); });
          a.src = 'audio/' + f;
        })));
        return out;
      }, ALL_FILES);
      const wavDur = Object.fromEntries(REPORT.files.map((f) => [f.file.replace(/\.wav$/, '.mp3'), f.duration_sec]));
      const bad = ALL_FILES.filter((f) => !(durations[f] > 0 && Math.abs(durations[f] - wavDur[f]) < 0.15));
      check(ALL_FILES.length === 59 && bad.length === 0, `全59本が読み込めて、長さが生成記録と一致（±0.15秒）${bad.length ? ': ' + bad.join(',') : ''}`);
      await page.evaluate(() => { window.__media.length = 0; }); // 長さ確認用の <audio> は計測から外す（ゲームの <audio> は最初の操作で作られる）
      // マウスで1つ: 持つ → hold、間違える → 励まし、はめる → placed
      let st = await d.state();
      const id = st.slots[0].id;
      await d.panTo(id);
      st = await d.state();
      const sl = st.slots.find((s) => s.id === id), t = await d.target(id);
      await page.mouse.move(sl.cx, sl.cy); await page.mouse.down(); await sleep(300);
      let vs = await voiceState(page);
      check(vs.media.length === 1 && vs.media[0].src === FILES.hold[id] && !vs.media[0].paused && vs.media[0].time > 0.05, `マウスで持つと hold が鳴る（${NAME[id]}）`);
      await page.mouse.move(t.x + NB[id].dx * st.s, t.y + NB[id].dy * st.s, { steps: 8 }); await page.mouse.up(); await d.settle();
      vs = await voiceState(page);
      check(FILES.enc.includes(vs.media[0].src) && !vs.media[0].paused, '違う場所で離すと励まし');
      await d.drop(id); await sleep(300);
      vs = await voiceState(page);
      check(vs.media[0].src === FILES.placed[id] && !vs.media[0].paused && vs.media[0].time > 0.05, 'はまると placed');
      // OFF にして最後まで
      await page.click('#voice-toggle');
      const n0 = vs.plays.length;
      while ((st = await d.state()).slots.length) {
        for (const s of st.slots) { await d.panTo(s.id); await d.drop(s.id); await d.settle(); }
      }
      await sleep(400);
      vs = await voiceState(page);
      check((await d.state()).placed.length === 26 && (await page.evaluate(() => window.__confettiAt.length)) === 1, 'OFF のままでも完成し、紙吹雪が出る');
      check(realPlays(vs.plays.slice(n0)).length === 0 && vs.media[0].paused && vs.log.some((e) => e.kind === 'complete' && e.muted), 'OFF 中は完成の音も含めて何も鳴らない');
      check(h.errors.length === 0, 'コンソールエラーなし' + (h.errors.length ? ': ' + h.errors.join(' | ') : ''));
      await h.context.close();
    }

    // ============ C ============
    console.log('\n[C] 音声ファイルが読めない（audio/ への通信を遮断）');
    {
      const h = await openGame(browser, srv.url, { ios: false, touch: true, block: true });
      const { page } = h;
      const d = driver(h, 'touch');
      let st;
      let k = 0;
      while ((st = await d.state()).slots.length) {
        for (const s of st.slots) {
          await d.panTo(s.id);
          if (k++ % 5 === 0) { await d.drop(s.id, NB[s.id].dx, NB[s.id].dy); await d.settle(); }
          await d.drop(s.id); await d.settle();
        }
      }
      await sleep(400);
      const vs = await voiceState(page);
      check((await d.state()).placed.length === 26 && (await page.evaluate(() => window.__confettiAt.length)) === 1, '音声が1本も読めなくても最後まで遊べて完成する');
      check(vs.v.errors > 0 && h.audioRequests.length > 0, `読み込み失敗は無音で続行（失敗 ${vs.v.errors} 回）`);
      check(h.errors.length === 0, '例外なし' + (h.errors.length ? ': ' + h.errors.join(' | ') : ''));
      await h.context.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(`\n${failures ? 'NG ' + failures + ' 件' : 'すべて ok'}（スクリーンショット: ${outDir}）`);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
