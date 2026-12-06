// 音フック（BRIEF4）の E2E テスト（Playwright + Chromium）
//
//   node tools/e2e-hook.cjs [スクリーンショットの出力先]
//
//   [A] iPad Safari の再生制限を再現（file://、指で操作、レベル1）
//       タップ（動かさずに離す）でその県の hook が鳴る／ドラッグでは鳴らず hold／はめても鳴らない（placed だけ）／
//       続けてタップできる／OFF で止まり、OFF の間は鳴らない／全47県をタップして、どれもその県の hook
//   [B] ふつうの Chromium・HTTP 配信（公開ページ相当、マウス）: 47本が読み込める、クリック・長押し・小さなぶれはタップ
//   [C] タップでは難易度の介助（自動ズーム・ヒントの光・境界線）を始めない。ドラッグでは今まで通り
//   [D] 固定UIは増えない（音声・ひらがな（BRIEF6）・レベルの3個）。CC-BY 素材のクレジットがレベルを選ぶ表の下に小さく出る（hooks_manifest.md の内容）
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const outDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'pref-puzzle-hook-'));
fs.mkdirSync(outDir, { recursive: true });
const FILES = (() => {
  const text = fs.readFileSync(path.join(ROOT, 'data', 'voice_files.js'), 'utf8');
  return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
})();
const hookOf = (id) => `hook_${String(id).padStart(2, '0')}.mp3`;
const KEY = 'pref-puzzle-level';

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg);
  else { failures++; console.log('  NG   ' + msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- 公開ページ相当の静的サーバー（Range 対応） ---
function serve(root) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mp3': 'audio/mpeg', '.geojson': 'application/geo+json', '.png': 'image/png' };
  const server = http.createServer((req, res) => {
    const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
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

// --- ページに仕込む計測（と iPad Safari の制限の再現。tools/e2e-voice.cjs と同じ） ---
function instrument(opts) {
  window.__plays = [];
  window.__media = [];
  const OrigAudio = window.Audio;
  window.Audio = new Proxy(OrigAudio, { construct(t, a) { const el = new t(...a); window.__media.push(el); return el; } });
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
  window.__mediaState = () => window.__media.map((m) => ({ src: (m.src || '').startsWith('data:') ? 'silent' : (m.src || '').split('/').pop(), paused: m.paused, time: m.currentTime }));
}

async function open(browser, { url, ios = false, level = 1, viewport = { width: 1366, height: 1024 }, dpr = 1 }) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: true });
  await context.addInitScript(([k, v]) => { localStorage.setItem(k, String(v)); }, [KEY, level]);
  await context.addInitScript(instrument, { ios });
  const page = await context.newPage();
  const errors = [], soundReqs = [], outside = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', (r) => {
    const u = r.url();
    if (u.includes('/audio/') || u.includes('/hooks/')) soundReqs.push(u.split('/').pop());
    if (!u.startsWith(url.replace(/index\.html$/, '')) && !u.startsWith('data:')) outside.push(u);
  });
  await page.goto(url);
  await page.evaluate(() => PrefPuzzle.ready);
  const cdp = await context.newCDPSession(page);
  const api = (fn, arg) => page.evaluate(fn, arg);
  const h = {
    page, context, errors, soundReqs, outside, api,
    status: () => api(() => PrefPuzzle.status()),
    view: () => api(() => PrefPuzzle.debug.view()),
    target: (id) => api((i) => PrefPuzzle.debug.target(i), id),
    vstate: () => api(() => PrefVoice.debug.state()),
    vlog: () => api(() => PrefVoice.debug.log().filter((e) => !/^unlock/.test(e.kind))),
    clearLog: () => api(() => PrefVoice.debug.clearLog()),
    plays: () => api(() => window.__plays),
    media: () => api(() => window.__mediaState()),
    held: () => api(() => PrefPuzzle.debug.held()),
    async start(n) { await api((v) => PrefPuzzle.startRound(v), n); await sleep(50); return h.trayReady(); },
    async waitIdle() { await page.waitForFunction(() => PrefPuzzle.debug.isIdle(), null, { timeout: 8000 }); await sleep(30); },
    async settled() { await page.waitForFunction(() => PrefPuzzle.debug.isIdle() && !PrefPuzzle.debug.viewAnimating(), null, { timeout: 8000 }); await sleep(60); },
    async trayReady() {
      await page.waitForFunction(() => PrefPuzzle.debug.isIdle() && PrefPuzzle.debug.trayPieces().every((p) => p.state !== 'tray' || p.ready), null, { timeout: 8000 });
      return (await api(() => PrefPuzzle.debug.trayPieces())).filter((p) => p.state === 'tray');
    },
    touch: (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i + 1 })) }),
    async touchMoveTo(from, to, steps = 8) {
      for (let i = 1; i <= steps; i++) { await h.touch('touchMove', [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }]); await sleep(16); }
    },
    // 指でタップ（jitter: 指を置いてから離すまでのぶれ[px]）
    async tap(p, { jitter = 0, hold = 60 } = {}) {
      await h.touch('touchStart', [p]);
      if (jitter) { await sleep(20); await h.touch('touchMove', [{ x: p.x + jitter * 0.6, y: p.y + jitter * 0.8 }]); }
      await sleep(hold);
      await h.touch('touchEnd', []);
    },
    // 指でドラッグを始める（離さない）
    async touchStartDrag(p, dy = -60) {
      await h.touch('touchStart', [p]);
      await h.touchMoveTo(p, { x: p.x, y: p.y + dy }, 4);
      return { x: p.x, y: p.y + dy };
    },
    // 指で運んで正解の位置ではめる（自動ズームが終わってから、そのときの正解位置へ。ピースは指より TOUCH_LIFT 上に浮く）
    async touchPlace(p) {
      const at = await h.touchStartDrag(p);
      await page.waitForFunction(() => !PrefPuzzle.debug.viewAnimating(), null, { timeout: 4000 });
      const t = await h.target(p.id), lift = await api(() => PrefPuzzle.debug.touchLift);
      await h.touchMoveTo(at, { x: t.x, y: t.y + lift });
      await sleep(120);
      await h.touch('touchEnd', []);
      await h.waitIdle();
    },
    async mouseTap(p, { jitter = 0, hold = 60 } = {}) {
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      if (jitter) await page.mouse.move(p.x + jitter, p.y, { steps: 2 });
      await sleep(hold);
      await page.mouse.up();
    },
    async mousePlace(p) {
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      await page.mouse.move(p.x, p.y - 60, { steps: 4 });
      await page.waitForFunction(() => !PrefPuzzle.debug.viewAnimating(), null, { timeout: 4000 });
      const t = await h.target(p.id);
      await page.mouse.move(t.x, t.y, { steps: 6 });
      await sleep(60);
      await page.mouse.up();
      await h.waitIdle();
    },
    async tapButton() {
      const b = await api(() => { const r = document.getElementById('voice-toggle').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      await h.touch('touchStart', [b]);
      await sleep(40);
      await h.touch('touchEnd', []);
      await sleep(120);
    },
  };
  return h;
}

const sameView = (a, b) => Math.abs(a.s - b.s) < 1e-9 && Math.abs(a.tx - b.tx) < 0.01 && Math.abs(a.ty - b.ty) < 0.01;
const kinds = (log) => log.map((e) => e.kind + (e.id != null ? ':' + e.id : '') + (e.muted ? '(無音)' : '')).join(' ');
const NAMES = {};

(async () => {
  const geo = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'prefectures_simplified.geojson'), 'utf8'));
  geo.features.forEach((f) => { NAMES[f.properties.id] = f.properties.name_ja; });
  const { parseManifest } = await import(pathToFileURL(path.join(ROOT, 'tools', 'build-hook-credits.mjs')).href);
  const manifest = parseManifest(fs.readFileSync(path.join(ROOT, 'hooks_manifest.md'), 'utf8'));
  const browser = await chromium.launch();
  const server = await serve(ROOT);
  const fileUrl = pathToFileURL(path.join(ROOT, 'index.html')).href;

  // ================= A =================
  console.log('\n[A] iPad Safari の再生制限を再現（file://、指で操作、レベル1）');
  {
    const h = await open(browser, { url: fileUrl, ios: true, level: 1 });
    await sleep(800);
    check(h.soundReqs.length === 0 && (await h.plays()).length === 0, 'ページを開いただけでは音フックも音声も読み込まず、鳴らさない');
    let tray = await h.trayReady();
    const fit = await h.view();

    // 最初の操作がタップ: 指を離したとき（iPad で再生が許される瞬間）に、その県の hook が鳴る
    let p = tray[0];
    await h.touch('touchStart', [p]);
    await sleep(150);
    const heldNow = await h.held();
    const n0 = (await h.plays()).filter((x) => x.src !== 'silent').length; // 'silent' は iPad 向けの解錠用の無音（BRIEF2）
    check(heldNow && heldNow.id === p.id && !heldNow.dragging && n0 === 0 && (await h.vlog()).length === 0, `指を置いただけでは何も鳴らさない（タップかドラッグか、指が動くか離すまで待つ。ピースは今まで通り指に付いて浮く）`);
    await h.touch('touchEnd', []);
    await sleep(300);
    let plays = await h.plays(), media = await h.media(), log = await h.vlog();
    let hp = plays.filter((x) => x.src === hookOf(p.id));
    check(hp.length === 1 && hp[0].allowed && hp[0].gesture && media.length === 1 && media[0].src === hookOf(p.id) && !media[0].paused && media[0].time > 0.05,
      `${NAMES[p.id]}をタップすると、その県の音フック ${hookOf(p.id)} が鳴る（最初の操作でも、指を離した瞬間に鳴らすので iPad でも鳴る）`);
    check(kinds(log) === `hook:${p.id}` && !plays.some((x) => x.src === FILES.hold[p.id]), `タップでは県名ボイス（hold）も励ましも鳴らさない（要求: ${kinds(log)}）`);
    await h.settled();
    tray = await h.trayReady();
    check((await h.status()).placed === 0 && tray.some((x) => x.id === p.id) && sameView(await h.view(), fit) && (await h.api(() => PrefPuzzle.debug.zoomHome())) === null,
      'タップしたピースはトレイに戻り、地図は動かない（レベル1でも自動ズームしない）');

    // 指の小さなぶれ（8px）はタップのまま
    await h.clearLog();
    p = tray[1];
    await h.tap(p, { jitter: 8 });
    await sleep(200);
    log = await h.vlog();
    check(kinds(log) === `hook:${p.id}`, `指が少しぶれても（8px、ドラッグとみなすのは 10px から）タップ: ${NAMES[p.id]}の hook`);
    await h.waitIdle();

    // 続けてタップ: 前のピースが戻り終わるのを待たずに次のピースも鳴る。鳴っているのは常に1本
    await h.clearLog();
    tray = await h.trayReady();
    const seq = [tray[2], tray[3], tray[2], tray[4]];
    for (const q of seq) { await h.tap(q, { hold: 40 }); await sleep(70); }
    await sleep(200);
    log = await h.vlog();
    media = await h.media();
    check(kinds(log) === seq.map((q) => 'hook:' + q.id).join(' ') && media.length === 1 && media[0].src === hookOf(seq[3].id) && !media[0].paused,
      `素早く続けてタップしても毎回鳴る（${seq.map((q) => NAMES[q.id]).join('→')}、同じピースの2回目も。前の音は止めて最後の1本だけが鳴る）`);
    await h.waitIdle();

    // ドラッグ: 指が動いたら hold（鳴っている hook は止まる）。はめたら placed だけで hook は鳴らない
    await h.clearLog();
    tray = await h.trayReady();
    p = tray[0];
    await h.tap(p);
    await sleep(200);
    const before = (await h.plays()).length;
    const at = await h.touchStartDrag(p);
    await sleep(250);
    media = await h.media();
    plays = (await h.plays()).slice(before);
    check((await h.held()).dragging && plays.length === 1 && plays[0].src === FILES.hold[p.id] && media.length === 1 && media[0].src === FILES.hold[p.id] && !media[0].paused,
      `指を動かすとドラッグになり、県名ボイス ${FILES.hold[p.id]} が鳴る（鳴っていた hook は止まる）`);
    check((await h.view()).s > fit.s * 1.5, 'ドラッグでは今まで通り自動ズームする（レベル1）');
    await h.page.waitForFunction(() => !PrefPuzzle.debug.viewAnimating(), null, { timeout: 4000 });
    const t = await h.target(p.id);
    await h.touchMoveTo(at, { x: t.x, y: t.y + 28 });
    await sleep(120);
    await h.touch('touchEnd', []);
    await h.settled();
    await h.page.waitForFunction(() => PrefVoice.debug.state().current && PrefVoice.debug.state().current.kind === 'placed', null, { timeout: 3000 }).catch(() => {});
    await sleep(100);
    log = await h.vlog();
    media = await h.media();
    check((await h.status()).placed === 1 && kinds(log) === `hook:${p.id} hold:${p.id} snap placed:${p.id}` && media[0].src === FILES.placed[p.id] && !media[0].paused,
      `はめるとカチッ（BRIEF7）の後に知識フレーズ（placed）が鳴り、hook は鳴らない（要求: ${kinds(log)}）`);

    // ドラッグしてトレイの元の場所に戻して離す → タップではない（hook も励ましも鳴らない）
    await h.clearLog();
    tray = await h.trayReady();
    p = tray[0];
    await h.touch('touchStart', [p]);
    await h.touchMoveTo(p, { x: p.x + 40, y: p.y - 30 }, 4);
    await h.touchMoveTo({ x: p.x + 40, y: p.y - 30 }, p, 4);
    await sleep(80);
    await h.touch('touchEnd', []);
    await h.settled();
    log = await h.vlog();
    check(kinds(log) === `hold:${p.id}`, `動かしてから元の場所で離すとドラッグ扱い（hold だけ、hook は鳴らない: ${kinds(log)}）`);

    // 違う場所に運んで離す → 励まし（hook は鳴らない）
    await h.clearLog();
    tray = await h.trayReady();
    p = tray[0];
    const far = await h.target(p.id === 47 ? 1 : 47);
    const at2 = await h.touchStartDrag(p);
    await h.page.waitForFunction(() => !PrefPuzzle.debug.viewAnimating(), null, { timeout: 4000 });
    await h.touchMoveTo(at2, { x: 300, y: 200 });
    await sleep(100);
    await h.touch('touchEnd', []);
    await h.settled();
    log = await h.vlog();
    check(log.length === 2 && log[0].kind === 'hold' && log[1].kind === 'miss' && (await h.status()).placed === 1, `違う場所で離すと今まで通り励まし（hook は鳴らない: ${kinds(log)}）`);

    // OFF: 鳴っている hook がすぐ止まる。OFF の間はタップしても鳴らない。ON に戻すとまた鳴る
    tray = await h.trayReady();
    p = tray[0];
    await h.tap(p);
    await sleep(250);
    check(!(await h.media())[0].paused && (await h.media())[0].src === hookOf(p.id), '（OFF の確認の前に hook が鳴っている）');
    const v0 = await h.view(), s0 = await h.status();
    await h.tapButton();
    media = await h.media();
    check(!(await h.vstate()).enabled && media.every((m) => m.paused), '音声ボタンで OFF にすると、鳴っている hook がすぐ止まる');
    check(sameView(v0, await h.view()) && JSON.stringify(s0.tray) === JSON.stringify((await h.status()).tray), 'ボタンを押しても地図・トレイは動かない');
    const nOff = (await h.plays()).length;
    await h.clearLog();
    tray = await h.trayReady();
    await h.tap(tray[1]);
    await sleep(150);
    await h.tap(tray[2], { hold: 400 });
    await sleep(250);
    log = await h.vlog();
    check((await h.plays()).length === nOff && (await h.media()).every((m) => m.paused) && log.length === 2 && log.every((e) => e.kind === 'hook' && e.muted),
      `OFF の間はタップしても鳴らない（${kinds(log)}）`);
    await h.tapButton();
    await h.waitIdle();
    tray = await h.trayReady();
    await h.tap(tray[1]);
    await sleep(250);
    media = await h.media();
    check((await h.vstate()).enabled && media[0].src === hookOf(tray[1].id) && !media[0].paused, 'もう一度押して ON に戻すと、タップでまた鳴る');
    await h.waitIdle();

    // 全47県: トレイに出た県を全部タップして hook を確かめ、指で運んではめる（はめても hook は鳴らない）
    const tapped = new Map(), bad = [];
    let placedHooks = 0;
    const placedBefore = (await h.status()).placed;
    while (!(await h.status()).done) {
      tray = await h.trayReady();
      for (const q of tray) {
        const k = (await h.plays()).length;
        await h.tap(q, { hold: 50 });
        await sleep(120);
        const pl = (await h.plays()).slice(k);
        const m = await h.media();
        if (pl.length === 1 && pl[0].src === hookOf(q.id) && pl[0].allowed && m[0].src === hookOf(q.id) && !m[0].paused) tapped.set(q.id, pl[0].src);
        else bad.push(`${q.id}:${pl.map((x) => x.src).join('+') || 'なし'}`);
      }
      await h.waitIdle();
      for (const q of tray) {
        await h.clearLog();
        const cur = (await h.trayReady()).find((x) => x.id === q.id);
        await h.touchPlace(cur);
        await h.settled();
        const lg = await h.vlog();
        if (lg.some((e) => e.kind === 'hook')) placedHooks++;
        if (!lg.some((e) => e.kind === 'placed' && e.id === q.id)) bad.push(`${q.id}:はまらない`);
      }
    }
    const st = await h.status();
    check(st.done && st.placed === 47 && bad.length === 0 && placedHooks === 0 && tapped.size === 47 - placedBefore,
      `残り ${tapped.size} 県すべてで、タップするとその県の hook が鳴り、はめたときは hook が鳴らない` + (bad.length ? ' NG: ' + bad.join(',') : ''));
    await sleep(600);
    const clog = (await h.vlog()).filter((e) => e.kind === 'complete');
    check(clog.length === 1 && !(await h.vlog()).some((e) => e.kind === 'hook'), '完成すると complete が鳴る（hook は鳴らない）');
    // 上ではめた県も、はめる前にタップしている
    const first = [...new Set([...(await h.plays())].filter((x) => x.src.startsWith('hook_') && x.allowed).map((x) => x.src))];
    check(first.length === 47 && first.every((f) => /^hook_\d{2}\.mp3$/.test(f)), `この回で鳴った hook は 47 種類（全県、重複なし）`);
    const vs = await h.vstate();
    check(vs.errors === 0 && h.errors.length === 0 && h.outside.length === 0, `読み込みエラー・ページエラー・外部通信なし（hook の読み込み ${h.soundReqs.filter((f) => f.startsWith('hook_')).length} 回）`);
    await h.context.close();
  }

  // ================= B =================
  console.log('\n[B] ふつうの Chromium・HTTP 配信（公開ページ相当、マウス、レベル70）');
  {
    const h = await open(browser, { url: server.url + 'index.html', level: 70 });
    const probe = await h.context.newPage();
    await probe.goto(server.url + 'index.html');
    const names = Array.from({ length: 47 }, (_, i) => hookOf(i + 1));
    const durs = await probe.evaluate(async (list) => {
      const out = {};
      for (const f of list) {
        out[f] = await new Promise((res) => {
          const a = new Audio();
          a.preload = 'metadata';
          a.onloadedmetadata = () => res(a.duration);
          a.onerror = () => res(-1);
          a.src = 'hooks/' + f;
        });
      }
      return out;
    }, names);
    await probe.close();
    const vals = Object.values(durs);
    check(vals.length === 47 && vals.every((d) => d > 0.3), `47本すべてブラウザで読み込める（長さ ${Math.min(...vals).toFixed(1)}〜${Math.max(...vals).toFixed(1)}秒）`);
    await sleep(500);
    check(h.soundReqs.length === 0, 'ページを開いただけでは読み込まない');
    let tray = await h.trayReady();
    let p = tray[0];
    await h.mouseTap(p);
    await sleep(300);
    let media = await h.media();
    check(media.length === 1 && media[0].src === hookOf(p.id) && !media[0].paused && media[0].time > 0.05, `マウスでクリック（動かさずに離す）すると ${NAMES[p.id]}の hook が鳴る`);
    await h.waitIdle();
    await h.clearLog();
    p = tray[1];
    await h.mouseTap(p, { jitter: 3 });
    await sleep(150);
    check(kinds(await h.vlog()) === `hook:${p.id}`, 'マウスが 3px ぶれてもタップ（ドラッグとみなすのは 5px から）');
    await h.waitIdle();
    await h.clearLog();
    p = tray[2];
    await h.mouseTap(p, { hold: 1200 });
    await sleep(150);
    check(kinds(await h.vlog()) === `hook:${p.id}`, '1.2秒押したままでも、動かさずに離せばタップ（hook）');
    await h.waitIdle();
    await h.clearLog();
    p = tray[3];
    await h.page.mouse.move(p.x, p.y);
    await h.page.mouse.down();
    await h.page.mouse.move(p.x + 12, p.y - 16, { steps: 3 });
    await sleep(250);
    media = await h.media();
    check(kinds(await h.vlog()) === `hold:${p.id}` && media[0].src === FILES.hold[p.id] && !media[0].paused, `マウスで動かすとドラッグ（hold ${FILES.hold[p.id]}）`);
    await h.page.mouse.move(p.x, p.y, { steps: 3 });
    await h.page.mouse.up();
    await h.waitIdle();
    check(kinds(await h.vlog()) === `hold:${p.id}`, 'ドラッグしてトレイに戻しても hook は鳴らない');
    check(h.errors.length === 0 && h.outside.length === 0, 'ページエラー・外部通信なし');
    await h.context.close();
  }

  // ================= C =================
  console.log('\n[C] タップでは難易度の介助を始めない（ドラッグでは今まで通り）');
  {
    const h = await open(browser, { url: fileUrl, level: 1 });
    let tray = await h.trayReady();
    const fit = await h.view();
    // L1 自動ズーム
    await h.mouseTap(tray[0]);
    await sleep(500);
    check(sameView(await h.view(), fit) && !(await h.api(() => PrefPuzzle.debug.viewAnimating())), 'L1: タップでは自動ズームしない');
    await h.waitIdle();
    // 自動ズームから戻っている途中のタップでは、戻る動きを止めない
    await h.mousePlace(tray[0]);
    await h.page.waitForFunction(() => PrefPuzzle.debug.viewAnimating(), null, { timeout: 3000 });
    tray = (await h.api(() => PrefPuzzle.debug.trayPieces())).filter((x) => x.state === 'tray' && x.ready);
    await h.mouseTap(tray[0], { hold: 30 });
    const midAnim = await h.api(() => PrefPuzzle.debug.viewAnimating());
    await h.settled();
    check(midAnim && sameView(await h.view(), fit) && (await h.api(() => PrefPuzzle.debug.zoomHome())) === null, 'L1: 自動ズームから戻る途中にタップしても、最後まで元の表示に戻る');
    // L26 ヒントの光
    tray = await h.start(26);
    await h.mouseTap(tray[0], { hold: 200 });
    const g1 = await h.api(() => PrefPuzzle.debug.glow());
    await h.waitIdle();
    await h.page.mouse.move(tray[1].x, tray[1].y);
    await h.page.mouse.down();
    await h.page.mouse.move(200, 150, { steps: 4 });
    await sleep(100);
    const g2 = await h.api(() => PrefPuzzle.debug.glow());
    await h.page.mouse.up();
    await h.settled();
    check(g1 === null && g2 && g2.id === tray[1].id, 'L26: タップではヒントの光を出さない（ドラッグでは光る）');
    // L80 周辺の境界線 / L90 全体の境界線
    for (const [L, want] of [[80, 'near'], [90, 'all']]) {
      tray = await h.start(L);
      await h.page.mouse.move(tray[0].x, tray[0].y);
      await h.page.mouse.down();
      await sleep(200);
      const b1 = await h.api(() => PrefPuzzle.debug.borders());
      await h.page.mouse.up();
      await h.waitIdle();
      await h.page.mouse.move(tray[0].x, tray[0].y);
      await h.page.mouse.down();
      await h.page.mouse.move(200, 150, { steps: 4 });
      await sleep(100);
      const b2 = await h.api(() => PrefPuzzle.debug.borders());
      await h.page.mouse.up();
      await h.settled();
      const ok2 = want === 'all' ? b2.selected === 'all' : Array.isArray(b2.selected) && b2.selected.includes(tray[0].id);
      check(b1.selected === null && ok2, `L${L}: タップ（押している間も）では境界線を出さない（ドラッグでは${want === 'all' ? '全体' : '正解の周辺'}に出る）`);
    }
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  // ================= D =================
  console.log('\n[D] 固定UIとクレジット');
  {
    const ccby = manifest.filter((x) => x.license === 'CC-BY');
    for (const vp of [{ width: 1366, height: 1024, dpr: 2, label: 'iPad 横 1366×1024' }, { width: 1133, height: 744, dpr: 1, label: 'iPad mini 横 1133×744' }]) {
      const h = await open(browser, { url: fileUrl, level: 1, viewport: { width: vp.width, height: vp.height }, dpr: vp.dpr });
      const ui = await h.api(() => ({ buttons: Array.from(document.querySelectorAll('button')).map((b) => b.id), text: document.body.innerText.replace(/\s+/g, '') }));
      check(ui.buttons.join() === 'voice-toggle,kana-toggle,level-toggle' && ui.text === 'あLv1', `${vp.label}: 固定UIは音声・ひらがな・レベルのボタンの3個のまま（クレジットは常時は出さない）`);
      await h.page.click('#level-toggle');
      await sleep(150);
      const c = await h.api(() => {
        const panel = document.querySelector('.level-panel'), box = document.querySelector('.level-credits');
        if (!panel || !box) return null;
        const pr = panel.getBoundingClientRect(), br = box.getBoundingClientRect();
        return {
          panel: { x: pr.x, y: pr.y, r: pr.right, b: pr.bottom, scroll: panel.scrollHeight - panel.clientHeight },
          box: { y: br.y, b: br.bottom, w: br.width, h: br.height },
          gridW: document.querySelector('.level-grid').getBoundingClientRect().width,
          font: parseFloat(getComputedStyle(box).fontSize),
          head: box.querySelector('.credits-head').innerText,
          items: Array.from(box.querySelectorAll('.credits-item')).map((li) => ({ code: Number(li.getAttribute('data-code')), text: li.innerText.replace(/\s+/g, ' ') })),
          links: box.querySelectorAll('a').length,
          vw: innerWidth, vh: innerHeight,
        };
      });
      const textOk = c && c.items.length === ccby.length && ccby.every((m, i) => c.items[i].code === m.code && c.items[i].text.includes(m.pref) && c.items[i].text.includes(`${m.author} / ${m.title} / ${m.url}`));
      check(textOk && /CC BY/.test(c.head) && /Freesound/.test(c.head), `${vp.label}: レベルの表の下に CC-BY の ${ccby.length} 件（${ccby.map((m) => m.pref).join('・')}）を「作者名 / タイトル / URL」で載せる`);
      check(c && c.font <= 11 && c.links === 0 && c.box.w <= c.gridW + 0.5 && c.panel.x >= 0 && c.panel.y >= 0 && c.panel.r <= c.vw && c.panel.b <= c.vh && c.panel.scroll <= 1,
        `${vp.label}: 文字は小さく（${c && c.font}px、リンクにしない）、表の幅を広げず、表ごと画面に収まる（高さ ${c && (c.panel.b - c.panel.y).toFixed(0)}px / ${c && c.vh}px）`);
      await h.page.screenshot({ path: path.join(outDir, `credits-${vp.width}.png`) });
      await h.page.mouse.click(10, 10);
      await sleep(100);
      check(!(await h.api(() => !!document.querySelector('.level-overlay'))) && (await h.api(() => PrefPuzzle.level().round)) === 1, `${vp.label}: 表の外を押すと閉じる（レベルは変わらない）`);
      await h.context.close();
    }
    console.log('  info クレジットに載せた素材（hooks_manifest.md の CC-BY）:');
    ccby.forEach((m) => console.log(`         ${m.codeText} ${m.pref}: ${m.author} / ${m.title} / ${m.url}`));
  }

  server.close();
  await browser.close();
  console.log(`\nスクリーンショット: ${outDir}`);
  console.log(failures ? `NG: ${failures} 件` : 'OK: すべて合格');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
