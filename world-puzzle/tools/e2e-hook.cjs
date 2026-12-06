// 音フック（BRIEF4）の E2E テスト（Playwright + Chromium）。都道府県版 pref-puzzle/tools/e2e-hook.cjs と同じ組み立て
//
//   node tools/e2e-hook.cjs [スクリーンショットの出力先]
//
//   [A] iPad Safari の再生制限を再現（file://、指で操作）
//       レベル1: 指を置いただけでは何も鳴らない／最初の操作がタップでも、指を離した瞬間にその国の音フックが鳴る／
//       小さなぶれはタップ／続けてタップできる／指を動かすとドラッグで hold（音フックは止まる）・自動ズームは今まで通り／
//       はめても音フックは鳴らない（カチッ（BRIEF7）と placed だけ）／動かしてから元の場所で離すのはドラッグ／違う場所で離すと励まし／
//       OFF で鳴っている音フックが止まり、OFF の間は鳴らない
//       レベル40（自動ズームなし）: 全40か国をタップしてどれもその国の音フック、指で運んではめて完成させても音フックは鳴らない
//   [B] ふつうの Chromium・HTTP 配信（公開ページ相当、マウス、レベル70）: 40本がブラウザで読み込め長さが台帳どおり、
//       クリック・小さなぶれ・長押しはタップ、動かすとドラッグ
//   [C] タップでは難易度の介助（自動ズーム・ヒントの光・持っている間の国境）を始めない。ドラッグでは今まで通り
//   [D] 固定UIは増えない（音声・「あ」・レベルの3個）。CC-BY 素材のクレジット（hooks_manifest.md の表記のまま26件）が
//       レベルを選ぶ表の下に小さく出る。26件すべてが表の中（表のスクロールで届く範囲）にあり、表に入りきらない分は
//       表の中を指でなぞってスクロールし、最後の件まで届く（スクロールなしで収まることは求めない。iPad では入りきらない設計）
//   [E] 音フックが1本も読めない（hooks/ への通信を遮断）: タップしてもゲームは止まらず、最後まで進む
//
// audio/ には今、励まし5本だけがあり、hold/placed/complete の82本は後日追加される（BRIEF2）。hold・placed・complete は
// 「鳴らそうとした（再生の要求と <audio> の src）」で確かめ、実際に鳴っているかは audio/ にあるときだけ見る。
// 音フック40本は hooks/ にそろっているので、実際に鳴る（<audio> が止まっていない・再生位置が進む）ことまで確かめる。
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const AUDIO = path.join(ROOT, 'audio');
const outDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'world-puzzle-hook-'));
fs.mkdirSync(outDir, { recursive: true });
const FILES = (() => {
  const text = fs.readFileSync(path.join(ROOT, 'data', 'voice_files.js'), 'utf8');
  return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
})();
const VOICE_NAMES = new Set([...Object.values(FILES.hold), ...Object.values(FILES.placed), ...FILES.enc, ...FILES.complete]);
const audible = (f) => fs.existsSync(path.join(AUDIO, f));
const KEY = 'world-puzzle-level';

// 国（order 1〜40）の ISO・国名は GeoJSON が正本。音フックのファイル名は {order2桁}_{ISO}.mp3（BRIEF4 で固定）
const COUNTRY = {};
JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'world_countries_simplified.geojson'), 'utf8')).features.forEach((f) => {
  const p = f.properties;
  if (p.is_target === true) COUNTRY[p.order] = { iso: p.iso_a3, name: p.name_ja };
});
const ORDERS = Object.keys(COUNTRY).map(Number).sort((a, b) => a - b);
const hookOf = (order) => `${String(order).padStart(2, '0')}_${COUNTRY[order].iso}.mp3`;
const nameOf = (order) => COUNTRY[order].name;
const HOOK_NAMES = new Set(ORDERS.map(hookOf));

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg);
  else { failures++; console.log('  NG   ' + msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- 公開ページ相当の静的サーバー（Range 対応） ---
function serve(root) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mp3': 'audio/mpeg', '.geojson': 'application/geo+json', '.svg': 'image/svg+xml' };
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
  const ce = document.createElement.bind(document);
  document.createElement = function (n, o) { const el = ce(n, o); if (/^(audio|video)$/i.test(n)) window.__media.push(el); return el; };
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

async function open(browser, { url, ios = false, level = 1, viewport = { width: 1366, height: 1024 }, dpr = 1, blockHooks = false }) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: true });
  await context.addInitScript(([k, v]) => { localStorage.setItem(k, String(v)); }, [KEY, level]);
  await context.addInitScript(instrument, { ios });
  const page = await context.newPage();
  const base = url.replace(/index\.html$/, '');
  const errors = [], soundReqs = [], outside = [];
  let missingAudio = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    // まだ audio/ に無い音声（hold/placed/complete は後日追加）の読み込み失敗だけは除く（BRIEF2: 無音で続行）。hooks/ の失敗は除かない
    const u = (m.location() || {}).url || '';
    const mm = /\/audio\/([^/?#]+)$/.exec(u);
    const name = mm ? decodeURIComponent(mm[1]) : '';
    if (/Failed to load resource/.test(m.text()) && mm && VOICE_NAMES.has(name) && !audible(name)) { missingAudio++; return; }
    if (blockHooks && /Failed to load resource/.test(m.text()) && /\/hooks\//.test(u)) return; // [E] で遮断した分
    errors.push(m.text() + (u ? ' @' + u : ''));
  });
  page.on('request', (r) => {
    const u = r.url();
    if (u.includes('/audio/') || u.includes('/hooks/')) soundReqs.push(decodeURIComponent(u.split('/').pop()));
    if (!u.startsWith(base) && !u.startsWith('data:')) outside.push(u);
  });
  // 音フックの読み込み失敗（次の音で打ち切った分 ERR_ABORTED は除く）
  page.on('requestfailed', (r) => {
    const f = r.failure(), u = r.url();
    if (!blockHooks && u.includes('/hooks/') && !(f && /ABORTED/i.test(f.errorText))) errors.push('音フックの読み込み失敗: ' + u + ' ' + (f ? f.errorText : ''));
  });
  if (blockHooks) await page.route('**/hooks/**', (r) => r.abort());
  await page.goto(url);
  await page.evaluate(() => WorldPuzzle.ready);
  const cdp = await context.newCDPSession(page);
  const api = (fn, arg) => page.evaluate(fn, arg);
  const h = {
    page, context, cdp, errors, soundReqs, outside, api,
    missingAudio: () => missingAudio,
    status: () => api(() => WorldPuzzle.status()),
    view: () => api(() => WorldPuzzle.debug.view()),
    lay: () => api(() => WorldPuzzle.debug.layout()),
    target: (o) => api((i) => WorldPuzzle.debug.target(i), o),
    held: () => api(() => WorldPuzzle.debug.held()),
    fingerFor: (x, y) => api(([a, b]) => WorldPuzzle.debug.fingerFor(a, b), [x, y]),
    vstate: () => api(() => WorldVoice.debug.state()),
    // 再生の要求の記録（解錠の試み・ON/OFF の記録は除く）
    vlog: () => api(() => WorldVoice.debug.log().filter((e) => !/^unlock/.test(e.kind) && e.kind !== 'on' && e.kind !== 'off')),
    clearLog: () => api(() => WorldVoice.debug.clearLog()),
    plays: () => api(() => window.__plays),
    media: () => api(() => window.__mediaState()),
    async start(n) { await api((v) => WorldPuzzle.startRound(v), n); await sleep(50); return h.trayReady(); },
    async waitIdle() { await page.waitForFunction(() => WorldPuzzle.debug.isIdle(), null, { timeout: 8000 }); await sleep(30); },
    async settled() { await page.waitForFunction(() => WorldPuzzle.debug.isIdle() && !WorldPuzzle.debug.viewAnimating(), null, { timeout: 8000 }); await sleep(60); },
    async zoomDone() { await page.waitForFunction(() => !WorldPuzzle.debug.viewAnimating(), null, { timeout: 4000 }); },
    async trayReady() {
      await page.waitForFunction(() => WorldPuzzle.debug.isIdle() && WorldPuzzle.debug.trayPieces().every((p) => p.state !== 'tray' || p.ready), null, { timeout: 8000 });
      return (await api(() => WorldPuzzle.debug.trayPieces())).filter((p) => p.state === 'tray');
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
    // 指でドラッグを始める（離さない）。1歩 15px なので最初の1歩でドラッグになる
    async touchStartDrag(p, dy = -60) {
      await h.touch('touchStart', [p]);
      await h.touchMoveTo(p, { x: p.x, y: p.y + dy }, 4);
      return { x: p.x, y: p.y + dy };
    },
    // 指で運んで、ピースの中心が画面 to に来る所で離す（自動ズームが終わってから。指の位置は fingerFor で求める）
    async touchDropAt(at, to) {
      const f = await h.fingerFor(to.x, to.y);
      if (!f) throw new Error('ピースを持てていない');
      await h.touchMoveTo(at, f);
      await sleep(170);
      await h.touch('touchEnd', []);
    },
    // 指で運んで正解の位置ではめる
    async touchPlace(p) {
      const at = await h.touchStartDrag(p);
      await h.zoomDone();
      await h.touchDropAt(at, await h.target(p.order));
      await h.waitIdle();
    },
    async mouseTap(p, { jitter = 0, hold = 60 } = {}) {
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      if (jitter) await page.mouse.move(p.x + jitter, p.y, { steps: 2 });
      await sleep(hold);
      await page.mouse.up();
    },
    // マウスで運んで正解の位置ではめる（1歩 15px なので最初の1歩でドラッグになる）
    async mousePlace(p) {
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      await page.mouse.move(p.x, p.y - 60, { steps: 4 });
      await h.zoomDone();
      const t = await h.target(p.order);
      const f = await h.fingerFor(t.x, t.y);
      await page.mouse.move(f.x, f.y, { steps: 6 });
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
    }
  };
  return h;
}

const sameView = (a, b) => Math.abs(a.s - b.s) < 1e-9 && Math.abs(a.tx - b.tx) < 0.01 && Math.abs(a.ty - b.ty) < 0.01;
const kinds = (log) => log.map((e) => e.kind + (e.id != null ? ':' + e.id : '') + (e.muted ? '(無音)' : '')).join(' ');
// 共有の <audio> が file を鳴らしている（止まっていない）／再生位置も進んでいる
const playing = (media, file) => media.length === 1 && media[0].src === file && !media[0].paused;
const sounding = (media, file) => playing(media, file) && media[0].time > 0.05;
// file を鳴らそうとした（共有の <audio> の src が file）。audio/ にあるファイルなら、止まっていないことも見る
const requested = (media, file) => media.length === 1 && media[0].src === file && (!audible(file) || !media[0].paused);
const later = (f) => (audible(f) ? '' : '（まだ audio/ に無いので無音で続く）');

(async () => {
  const { parseManifest } = await import(pathToFileURL(path.join(ROOT, 'tools', 'build-hook-credits.mjs')).href);
  const manifest = parseManifest(fs.readFileSync(path.join(ROOT, 'hooks_manifest.md'), 'utf8'));
  const secondsOf = new Map(manifest.map((r) => [r.order, r.seconds]));
  const browser = await chromium.launch();
  const server = await serve(ROOT);
  const fileUrl = pathToFileURL(path.join(ROOT, 'index.html')).href;
  console.log(`音フック ${HOOK_NAMES.size} 本（hooks/ にあるもの ${ORDERS.filter((o) => fs.existsSync(path.join(ROOT, 'hooks', hookOf(o)))).length} 本）、台帳 ${manifest.length} 行`);

  // ================= A =================
  console.log('\n[A] iPad Safari の再生制限を再現（file://、指で操作）');
  {
    const h = await open(browser, { url: fileUrl, ios: true, level: 1 });
    await sleep(800);
    check(h.soundReqs.length === 0 && (await h.plays()).length === 0, 'ページを開いただけでは音フックも音声も読み込まず、鳴らさない');
    const slop = await h.api(() => WorldPuzzle.debug.tapSlop);
    let tray = await h.trayReady();
    const fit = await h.view();

    // 最初の操作がタップ: 指を離したとき（iPad で再生が許される瞬間）に、その国の音フックが鳴る
    let p = tray[0];
    await h.touch('touchStart', [p]);
    await sleep(150);
    const heldNow = await h.held();
    const n0 = (await h.plays()).filter((x) => x.src !== 'silent').length; // 'silent' は iPad 向けの解錠用の無音（BRIEF2）
    check(heldNow && heldNow.order === p.order && heldNow.phase === 'held' && !heldNow.dragging && n0 === 0 && (await h.vlog()).length === 0,
      '指を置いただけでは何も鳴らさない（タップかドラッグか、指が動くか離すまで待つ。ピースは今まで通り指に付いて浮く）');
    await h.touch('touchEnd', []);
    await sleep(300);
    let plays = await h.plays(), media = await h.media(), log = await h.vlog();
    const hp = plays.filter((x) => x.src === hookOf(p.order));
    check(hp.length === 1 && hp[0].allowed && hp[0].gesture && sounding(media, hookOf(p.order)),
      `L1: ${nameOf(p.order)}をタップすると、その国の音フック ${hookOf(p.order)} が鳴る（最初の操作でも、指を離した瞬間に鳴らすので iPad でも鳴る）`);
    check(kinds(log) === `hook:${p.order}` && !plays.some((x) => x.src === FILES.hold[p.order]), `タップでは国名ボイス（hold）も励ましも鳴らさない（要求: ${kinds(log)}）`);
    await h.settled();
    tray = await h.trayReady();
    check((await h.status()).placed === 0 && tray.some((x) => x.order === p.order) && sameView(await h.view(), fit) && (await h.api(() => WorldPuzzle.debug.zoomHome())) === null,
      'タップしたピースはトレイに戻り、地図は動かない（レベル1でも自動ズームしない）');

    // 指の小さなぶれ（8px）はタップのまま
    await h.clearLog();
    p = tray[1];
    await h.tap(p, { jitter: 8 });
    await sleep(200);
    log = await h.vlog();
    check(kinds(log) === `hook:${p.order}`, `指が少しぶれても（8px。ドラッグとみなすのは ${slop.other}px から）タップ: ${nameOf(p.order)}の音フック（要求: ${kinds(log)}）`);
    await h.waitIdle();

    // 続けてタップ: 前のピースが戻り終わるのを待たずに次のピースも鳴る。鳴っているのは常に1本
    await h.clearLog();
    tray = await h.trayReady();
    const seq = [tray[2], tray[3], tray[2], tray[4]];
    for (const q of seq) { await h.tap(q, { hold: 40 }); await sleep(70); }
    await sleep(200);
    log = await h.vlog();
    media = await h.media();
    check(kinds(log) === seq.map((q) => 'hook:' + q.order).join(' ') && playing(media, hookOf(seq[3].order)),
      `素早く続けてタップしても毎回鳴る（${seq.map((q) => nameOf(q.order)).join('→')}、同じピースの2回目も。前の音は止めて最後の1本だけが鳴る）`);
    await h.waitIdle();

    // ドラッグ: 指が動いたら hold（鳴っている音フックは止まる）。自動ズームは今まで通り。はめたら placed だけで音フックは鳴らない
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
    const hd = await h.held();
    check(hd && hd.dragging && plays.length === 1 && plays[0].src === FILES.hold[p.order] && requested(media, FILES.hold[p.order]),
      `指を動かすとドラッグになり、国名ボイス（hold ${FILES.hold[p.order]}）に替わる（鳴っていた音フックは止まる）` + later(FILES.hold[p.order]));
    await h.zoomDone();
    check((await h.view()).s > fit.s * 1.2 && (await h.api(() => WorldPuzzle.debug.zoomHome())) !== null, `ドラッグでは今まで通り自動ズームする（レベル1、全体表示の ${((await h.view()).s / fit.s).toFixed(2)} 倍）`);
    await h.touchDropAt(at, await h.target(p.order));
    await h.settled();
    await h.page.waitForFunction(() => (WorldVoice.debug.state().current || {}).kind === 'placed', null, { timeout: 3000 }).catch(() => {});
    await sleep(100);
    log = await h.vlog();
    media = await h.media();
    // BRIEF7 以降は、はまった瞬間にカチッ（snap）を先に頼み、placed はカチッが鳴り終わってから（音フックは今まで通り鳴らさない）
    check((await h.status()).placed === 1 && kinds(log) === `hook:${p.order} hold:${p.order} snap placed:${p.order}` && requested(media, FILES.placed[p.order]),
      `はめるとカチッ（BRIEF7）の後に知識フレーズ（placed）を鳴らし、音フックは鳴らさない（要求: ${kinds(log)}）` + later(FILES.placed[p.order]));

    // ドラッグしてトレイの元の場所に戻して離す → タップではない（音フックも励ましも鳴らない）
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
    check(kinds(log) === `hold:${p.order}`, `動かしてから元の場所で離すとドラッグ扱い（hold だけ、音フックは鳴らない: ${kinds(log)}）`);

    // 違う場所に運んで離す → 励まし（音フックは鳴らない）
    await h.clearLog();
    tray = await h.trayReady();
    p = tray[0];
    const at2 = await h.touchStartDrag(p);
    await h.zoomDone();
    const own = await h.target(p.order), lay = await h.lay();
    await h.touchDropAt(at2, { x: own.x > lay.W / 2 ? 120 : lay.W - 120, y: Math.round(lay.mapH * 0.4) });
    await h.settled();
    log = await h.vlog();
    check(log.length === 2 && log[0].kind === 'hold' && log[1].kind === 'miss' && (await h.status()).placed === 1, `違う場所で離すと今まで通り励まし（音フックは鳴らない: ${kinds(log)}）`);

    // OFF: 鳴っている音フックがすぐ止まる。OFF の間はタップしても鳴らない。ON に戻すとまた鳴る
    tray = await h.trayReady();
    p = tray[0];
    await h.tap(p);
    await sleep(250);
    check(sounding(await h.media(), hookOf(p.order)), '（OFF の確認の前に音フックが鳴っている）');
    const v0 = await h.view(), s0 = await h.status();
    await h.tapButton();
    media = await h.media();
    check(!(await h.vstate()).enabled && media.every((m) => m.paused), '音声ボタンで OFF にすると、鳴っている音フックがすぐ止まる');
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
    check((await h.vstate()).enabled && playing(await h.media(), hookOf(tray[1].order)), 'もう一度押して ON に戻すと、タップでまた鳴る');
    await h.waitIdle();

    // 全40か国（レベル40: 自動ズームなし。レベルを選び直して最初から）: トレイに出た国を全部タップして音フックを確かめ、
    // 指で運んではめる（はめても音フックは鳴らない）
    await h.start(40);
    const tapped = new Map(), bad = [];
    let placedHooks = 0, rounds = 0;
    while (!(await h.status()).done && rounds < 12) {
      rounds++;
      tray = await h.trayReady();
      for (const q of tray) {
        const k = (await h.plays()).length;
        await h.tap(q, { hold: 50 });
        await sleep(120);
        const pl = (await h.plays()).slice(k);
        const m = await h.media();
        if (pl.length === 1 && pl[0].src === hookOf(q.order) && pl[0].allowed && playing(m, hookOf(q.order))) tapped.set(q.order, pl[0].src);
        else bad.push(`${q.order}:${pl.map((x) => x.src).join('+') || 'なし'}`);
      }
      await h.waitIdle();
      for (const q of tray) {
        await h.clearLog();
        const cur = (await h.trayReady()).find((x) => x.order === q.order);
        if (!cur) { bad.push(`${q.order}:トレイに無い`); continue; }
        await h.touchPlace(cur);
        await h.settled();
        const lg = await h.vlog();
        const done = (await h.status()).done;
        if (lg.some((e) => e.kind === 'hook')) placedHooks++;
        if (!(await h.target(q.order)).placed) bad.push(`${q.order}:はまらない`);
        // 最後の国は placed の代わりに完成の音（BRIEF2 の実装どおり）
        else if (!done && !lg.some((e) => e.kind === 'placed' && e.id === q.order)) bad.push(`${q.order}:placed なし`);
      }
    }
    const st = await h.status();
    check(st.done && st.placed === 40 && bad.length === 0 && placedHooks === 0 && tapped.size === 40,
      `L40: 全40か国で、タップするとその国の音フックが鳴り（${tapped.size}/40）、はめたときは音フックを鳴らさない（はめたときに鳴らした回数 ${placedHooks}）` + (bad.length ? ' NG: ' + bad.join(',') : ''));
    await sleep(600);
    const endLog = await h.vlog();
    check(endLog.filter((e) => e.kind === 'complete').length === 1 && !endLog.some((e) => e.kind === 'hook'), `完成すると完成の音（complete）を鳴らそうとし、音フックは鳴らさない（最後の国をはめてからの要求: ${kinds(endLog)}）`);
    const distinct = [...new Set((await h.plays()).filter((x) => HOOK_NAMES.has(x.src) && x.allowed).map((x) => x.src))];
    check(distinct.length === 40, `鳴った音フックは 40 種類（全か国、国ごとに別の音。名前は {order2桁}_{ISO}.mp3）`);
    await h.page.screenshot({ path: path.join(outDir, 'A-complete.png') });
    check(h.errors.length === 0 && h.outside.length === 0,
      `ページエラー・コンソールエラー・外部通信なし（音フックの読み込み ${h.soundReqs.filter((f) => HOOK_NAMES.has(f)).length} 回。まだ audio/ に無い音声の読み込み失敗 ${h.missingAudio()} 件は除く）` +
      (h.errors.length ? ': ' + h.errors.slice(0, 5).join(' | ') : '') + (h.outside.length ? ' 外部: ' + h.outside.join(' ') : ''));
    await h.context.close();
  }

  // ================= B =================
  console.log('\n[B] ふつうの Chromium・HTTP 配信（公開ページ相当、マウス、レベル70）');
  {
    const h = await open(browser, { url: server.url + 'index.html', level: 70 });
    await sleep(500);
    check(h.soundReqs.length === 0, 'ページを開いただけでは音フックも音声も読み込まない');
    const probe = await h.context.newPage();
    await probe.goto(server.url + 'index.html');
    const names = ORDERS.map(hookOf);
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
    const vals = names.map((f) => durs[f]);
    const off = ORDERS.filter((o, i) => !(vals[i] > 0.3 && Math.abs(vals[i] - secondsOf.get(o)) <= 0.25));
    check(vals.length === 40 && off.length === 0,
      `40本すべてブラウザで読み込め、長さが台帳どおり（${Math.min(...vals).toFixed(2)}〜${Math.max(...vals).toFixed(2)}秒、台帳との差 0.25秒以内）` +
      (off.length ? ' NG: ' + off.map((o) => `${hookOf(o)} ${durs[hookOf(o)]}秒（台帳 ${secondsOf.get(o)}）`).join(', ') : ''));
    let tray = await h.trayReady();
    let p = tray[0];
    await h.mouseTap(p);
    await sleep(300);
    check(sounding(await h.media(), hookOf(p.order)), `マウスでクリック（動かさずに離す）すると${nameOf(p.order)}の音フック ${hookOf(p.order)} が鳴る`);
    await h.waitIdle();
    await h.clearLog();
    p = tray[1];
    await h.mouseTap(p, { jitter: 3 });
    await sleep(150);
    check(kinds(await h.vlog()) === `hook:${p.order}`, 'マウスが 3px ぶれてもタップ（ドラッグとみなすのは 5px から）');
    await h.waitIdle();
    await h.clearLog();
    p = tray[2];
    await h.mouseTap(p, { hold: 1200 });
    await sleep(150);
    check(kinds(await h.vlog()) === `hook:${p.order}`, '1.2秒押したままでも、動かさずに離せばタップ（音フック）');
    await h.waitIdle();
    await h.clearLog();
    p = tray[3];
    await h.page.mouse.move(p.x, p.y);
    await h.page.mouse.down();
    await h.page.mouse.move(p.x + 12, p.y - 16, { steps: 3 });
    await sleep(250);
    check(kinds(await h.vlog()) === `hold:${p.order}` && requested(await h.media(), FILES.hold[p.order]), `マウスで動かすとドラッグ（hold ${FILES.hold[p.order]}）` + later(FILES.hold[p.order]));
    await h.page.mouse.move(p.x, p.y, { steps: 3 });
    await h.page.mouse.up();
    await h.waitIdle();
    check(kinds(await h.vlog()) === `hold:${p.order}`, 'ドラッグしてトレイに戻しても音フックは鳴らない');
    check(h.errors.length === 0 && h.outside.length === 0, 'ページエラー・外部通信なし' + (h.errors.length ? ': ' + h.errors.slice(0, 5).join(' | ') : ''));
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
    check(sameView(await h.view(), fit) && !(await h.api(() => WorldPuzzle.debug.viewAnimating())), 'L1: タップでは自動ズームしない');
    await h.waitIdle();
    // 自動ズームから戻っている途中のタップでは、戻る動きを止めない
    await h.mousePlace(tray[0]);
    await h.page.waitForFunction(() => WorldPuzzle.debug.viewAnimating(), null, { timeout: 3000 }).catch(() => {});
    tray = (await h.api(() => WorldPuzzle.debug.trayPieces())).filter((x) => x.state === 'tray' && x.ready);
    await h.mouseTap(tray[0], { hold: 30 });
    const midAnim = await h.api(() => WorldPuzzle.debug.viewAnimating());
    await h.settled();
    check((await h.status()).placed === 1 && midAnim && sameView(await h.view(), fit) && (await h.api(() => WorldPuzzle.debug.zoomHome())) === null,
      'L1: 自動ズームから戻る途中にタップしても、最後まで元の表示に戻る');
    // L26 ヒントの光
    tray = await h.start(26);
    await h.page.mouse.move(tray[0].x, tray[0].y);
    await h.page.mouse.down();
    await sleep(200);
    const g0 = await h.api(() => WorldPuzzle.debug.glow());
    await h.page.mouse.up();
    const g1 = await h.api(() => WorldPuzzle.debug.glow());
    await h.waitIdle();
    await h.page.mouse.move(tray[1].x, tray[1].y);
    await h.page.mouse.down();
    await h.page.mouse.move(200, 150, { steps: 4 });
    await sleep(100);
    const g2 = await h.api(() => WorldPuzzle.debug.glow());
    await h.page.mouse.up();
    await h.settled();
    check(g0 === null && g1 === null && g2 && g2.order === tray[1].order, 'L26: タップ（押している間も）ではヒントの光を出さない（ドラッグでは光る）');
    // L80 周辺の境界線 / L90 全体の境界線
    for (const [Lvl, want] of [[80, 'near'], [90, 'all']]) {
      tray = await h.start(Lvl);
      await h.page.mouse.move(tray[0].x, tray[0].y);
      await h.page.mouse.down();
      await sleep(200);
      const b1 = await h.api(() => WorldPuzzle.debug.borders());
      await h.page.mouse.up();
      await h.waitIdle();
      await h.page.mouse.move(tray[0].x, tray[0].y);
      await h.page.mouse.down();
      await h.page.mouse.move(200, 150, { steps: 4 });
      await sleep(100);
      const b2 = await h.api(() => WorldPuzzle.debug.borders());
      await h.page.mouse.up();
      await h.settled();
      const ok2 = want === 'all' ? b2.selected === 'all' : Array.isArray(b2.selected) && b2.selected.includes(tray[0].iso);
      check(b1.selected === null && ok2, `L${Lvl}: タップ（押している間も）では境界線を出さない（ドラッグでは${want === 'all' ? '全世界' : '正解と周辺の国'}に出る）`);
    }
    check(h.errors.length === 0, 'ページエラーなし' + (h.errors.length ? ': ' + h.errors.slice(0, 5).join(' | ') : ''));
    await h.context.close();
  }

  // ================= D =================
  console.log('\n[D] 固定UIとクレジット');
  {
    const ccby = manifest.filter((x) => x.license === 'CC-BY');
    const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
    for (const vp of [{ width: 1366, height: 1024, dpr: 2, label: 'iPad 横 1366×1024' }, { width: 1133, height: 744, dpr: 1, label: 'iPad mini 横 1133×744' }]) {
      const h = await open(browser, { url: fileUrl, level: 1, viewport: { width: vp.width, height: vp.height }, dpr: vp.dpr });
      const ui = await h.api(() => ({ buttons: Array.from(document.querySelectorAll('button')).map((b) => b.id), text: document.body.innerText.replace(/\s+/g, '') }));
      check(ui.buttons.join() === 'voice-toggle,kana-toggle,level-toggle' && ui.text === 'あLv1', `${vp.label}: 固定UIは音声・「あ」・レベルのボタンの3個のまま（クレジットは常時は出さない）`);
      const v0 = await h.view();
      await h.page.click('#level-toggle');
      await sleep(150);
      const geom = () => h.api(() => {
        const panel = document.querySelector('.level-panel'), box = document.querySelector('.level-credits'), grid = document.querySelector('.level-grid');
        if (!panel || !box || !grid) return null;
        const pr = panel.getBoundingClientRect(), gr = grid.getBoundingClientRect();
        // 表（パネル）の中で今見えている範囲（枠線・スクロールバーを除く）
        const vt = pr.y + panel.clientTop, vl = pr.x + panel.clientLeft;
        const items = Array.from(box.querySelectorAll('.credits-item')).map((li) => {
          const r = li.getBoundingClientRect();
          return {
            order: Number(li.getAttribute('data-order')), text: li.innerText,
            inPanel: panel.contains(li), font: parseFloat(getComputedStyle(li).fontSize), w: r.width, h: r.height,
            x: r.x, r: r.right, y: r.y, b: r.bottom,
            // 表の中身の中での位置（スクロール 0 の上端から）。0〜scrollHeight に入っていれば、表をスクロールして見られる
            top: r.y - vt + panel.scrollTop, bottom: r.bottom - vt + panel.scrollTop
          };
        });
        return {
          panel: {
            x: pr.x, y: pr.y, r: pr.right, b: pr.bottom, top: panel.scrollTop, max: panel.scrollHeight - panel.clientHeight,
            sh: panel.scrollHeight, vt, vb: vt + panel.clientHeight, vl, vr: vl + panel.clientWidth
          },
          grid: { y: gr.y, b: gr.bottom, w: gr.width },
          boxW: box.getBoundingClientRect().width,
          last: items.length ? items[items.length - 1] : null,
          font: parseFloat(getComputedStyle(box).fontSize),
          head: box.querySelector('.credits-head').innerText,
          items,
          links: box.querySelectorAll('a').length,
          vw: innerWidth, vh: innerHeight
        };
      });
      const c = await geom();
      const textOk = c && c.items.length === ccby.length &&
        ccby.every((m, i) => c.items[i].order === m.order && norm(c.items[i].text).includes(m.nameJa) && norm(c.items[i].text).includes(norm(m.credit)));
      check(textOk && /CC BY/.test(c.head) && /Freesound/.test(c.head),
        `${vp.label}: レベルの表の下に CC-BY の ${ccby.length} 件を、台帳の「クレジット表記」のまま（作者名 / タイトル / URL）国名を添えて載せる（見出し「${c && c.head}」）`);
      check(c && c.font <= 11 && c.links === 0 && c.boxW <= c.grid.w + 0.5 && c.panel.x >= 0 && c.panel.y >= 0 && c.panel.r <= c.vw && c.panel.b <= c.vh,
        `${vp.label}: 文字は小さく（${c && c.font}px、リンクにしない）、表の幅を広げず、表ごと画面に収まる（高さ ${c && (c.panel.b - c.panel.y).toFixed(0)}px / ${c && c.vh}px）`);
      check(c && c.panel.top === 0 && c.grid.y >= c.panel.y && c.grid.b <= c.panel.b, `${vp.label}: 開いた直後は 1〜99 の表がそのまま見える（クレジットはその下）`);
      // 全件が表（パネル）の中にある: どの件も描かれていて（幅・高さがあり、文字は小さいまま）、横は表の見える幅からはみ出さず、
      // 縦は表のスクロールで動かせる範囲（0〜scrollHeight）に入り、1件が表の見える高さより高くない。＝ 表の外に切れて見られない件がない。
      // （CC-BY 26件は iPad では表に入りきらないので、表の中をスクロールして見る設計。スクロールなしで収まることは求めない）
      const lost = c ? c.items.filter((it) => !(it.inPanel && it.w > 0 && it.h > 0 && it.font <= 11 &&
        it.x >= c.panel.vl - 0.5 && it.r <= c.panel.vr + 0.5 && it.top >= -0.5 && it.bottom <= c.panel.sh + 0.5 && it.h <= c.panel.vb - c.panel.vt)) : [];
      check(c && c.items.length === ccby.length && lost.length === 0,
        `${vp.label}: クレジット ${c && c.items.length} 件はすべて表の中にあり、横にはみ出さず、表をスクロールして届く範囲に収まる（文字はどれも小さいまま）` +
        (lost.length ? ' NG: ' + lost.map((it) => `${it.order}（中身の ${it.top.toFixed(0)}〜${it.bottom.toFixed(0)}px / ${c.panel.sh}px、横 ${it.x.toFixed(0)}〜${it.r.toFixed(0)} / ${c.panel.vl.toFixed(0)}〜${c.panel.vr.toFixed(0)}）`).join(', ') : ''));
      await h.page.screenshot({ path: path.join(outDir, `credits-${vp.width}.png`) });
      // 入りきらない分は、表の中を指でなぞってスクロールして見る（背景の地図は動かない・表は閉じない・レベルは変わらない）。
      // いちばん下に着くまで（動かなくなるまで、最大8回）指でなぞり、最後のクレジットまで届くことを確かめる
      let g = c, swipes = 0, first = null;
      if (c) {
        const x = (c.panel.x + c.panel.r) / 2, y0 = c.panel.b - 30, y1 = Math.max(c.panel.y + 60, y0 - 360);
        while (g && swipes < 8 && g.panel.top < g.panel.max - 1) {
          const before = g.panel.top;
          await h.touch('touchStart', [{ x, y: y0 }]);
          await h.touchMoveTo({ x, y: y0 }, { x, y: y1 }, 12);
          await h.touch('touchEnd', []);
          await sleep(400);
          g = await geom();
          swipes++;
          if (first === null) first = g ? g.panel.top : 0;
          if (!g || g.panel.top <= before + 0.5) break; // もう動かない
        }
      }
      const open1 = await h.api(() => !!document.querySelector('.level-overlay') && WorldPuzzle.level().round === 1);
      if (c && c.panel.max > 1) {
        check(first > 0 && open1 && sameView(v0, await h.view()),
          `${vp.label}: クレジットが表に入りきらない分（${c.panel.max.toFixed(0)}px）は、表の中を指でなぞるとスクロールする（1回目で ${first == null ? '-' : first.toFixed(0)}px 動いた。地図は動かず、表も閉じず、レベルも変わらない）`);
      } else {
        console.log(`  info ${vp.label}: クレジットまで表に収まっていて、スクロールする分がない`);
      }
      const reached = g && g.last && g.last.order === ccby[ccby.length - 1].order && g.last.y >= g.panel.vt - 0.5 && g.last.b <= g.panel.vb + 0.5;
      check(reached && open1,
        `${vp.label}: 表を指でなぞってスクロールすると、いちばん下の最後のクレジット（${ccby[ccby.length - 1].nameJa}）まで届いて、その件が全部見える` +
        `（${swipes} 回なぞって ${g ? g.panel.top.toFixed(0) : '-'}px / ${g ? g.panel.max.toFixed(0) : '-'}px）`);
      await h.page.screenshot({ path: path.join(outDir, `credits-${vp.width}-bottom.png`) });
      await h.page.mouse.click(10, 10);
      await sleep(100);
      check(!(await h.api(() => !!document.querySelector('.level-overlay'))) && (await h.api(() => WorldPuzzle.level().round)) === 1, `${vp.label}: 表の外を押すと閉じる（レベルは変わらない）`);
      check(h.errors.length === 0, `${vp.label}: ページエラーなし`);
      await h.context.close();
    }
    console.log('  info クレジットに載せた素材（hooks_manifest.md の CC-BY）:');
    ccby.forEach((m) => console.log(`         ${m.orderText} ${m.nameJa}: ${m.credit}`));
  }

  // ================= E =================
  console.log('\n[E] 音フックが1本も読めない（hooks/ への通信を遮断、HTTP 配信、レベル40）');
  {
    const h = await open(browser, { url: server.url + 'index.html', level: 40, blockHooks: true });
    let tray = await h.trayReady();
    for (const q of tray.slice(0, 3)) { await h.tap(q, { hold: 50 }); await sleep(250); }
    await h.waitIdle();
    const log = await h.vlog();
    await h.page.waitForFunction(() => WorldVoice.debug.state().errors > 0, null, { timeout: 3000 }).catch(() => {});
    const vs = await h.vstate();
    check(log.length === 3 && log.every((e) => e.kind === 'hook') && vs.errors > 0 && (await h.status()).placed === 0,
      `タップすると音フックを鳴らそうとし、読み込めなくても無音で続く（読み込み失敗 ${vs.errors} 件）`);
    tray = await h.trayReady();
    await h.touchPlace(tray[0]);
    await h.api(() => WorldPuzzle.autoSolve(0));
    await sleep(600);
    const st = await h.status();
    check(st.done && st.placed === 40 && (await h.api(() => WorldPuzzle.debug.confettiCount())) === 1, '音フックが読めなくても、ピースをはめられ、最後まで進み紙吹雪も出る');
    check(h.errors.length === 0, 'ページエラーなし（遮断した音フックの読み込み失敗は除く）' + (h.errors.length ? ': ' + h.errors.slice(0, 5).join(' | ') : ''));
    await h.context.close();
  }

  server.close();
  await browser.close();
  console.log(`\nスクリーンショット: ${outDir}`);
  console.log(failures ? `NG ${failures} 件` : 'すべて OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
