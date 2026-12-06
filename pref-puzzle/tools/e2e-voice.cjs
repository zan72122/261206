// 音声（BRIEF2）の E2E テスト（Playwright + Chromium）
//
//   node tools/e2e-voice.cjs [スクリーンショットの出力先]
//
// 3つの条件で確認する:
//   A. iPad Safari の再生制限を再現（file://）
//      - 指を置いた瞬間は再生許可にならず、離す・クリック・キーで許可になる
//      - <audio> 要素ごとに、許可された操作の中で一度再生するまでプログラムから鳴らせない
//      の2つをテスト側で上乗せし、指（タッチ）で全47県を実際にドラッグして、場面ごとの音・停止・ON/OFF・完成を見る
//   B. ふつうの Chromium で HTTP 配信（公開ページ相当）: 全102本（声とカチッ）が読み込めるか、マウス操作、OFF のまま完成
//   C. 音声ファイルが1本も読めない（通信を遮断）: それでもゲームが最後まで進むか
// hold（持ったとき）は、指が動いてドラッグが始まった時点で鳴る（BRIEF4: 動かさずに離すタップは音フック。tools/e2e-hook.cjs）
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { pathToFileURL } = require('node:url');
const os = require('node:os');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const outDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'pref-puzzle-voice-'));
fs.mkdirSync(outDir, { recursive: true });
const FILES = (() => {
  const text = fs.readFileSync(path.join(ROOT, 'data', 'voice_files.js'), 'utf8');
  return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
})();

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

// --- ページに仕込む計測（と iPad Safari の制限の再現） ---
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

async function open(browser, { url, ios = false, blockAudio = false }) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 1024 }, deviceScaleFactor: 1, hasTouch: true });
  // 基本の遊び（トレイ4県・ズームやヒントなし）のレベルで確かめる（BRIEF3 の難易度。tools/e2e.cjs と同じ）
  await context.addInitScript(() => { localStorage.setItem('pref-puzzle-level', '70'); });
  await context.addInitScript(instrument, { ios });
  const page = await context.newPage();
  const errors = [], audioReqs = [], outside = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    const u = r.url();
    if (u.includes('/audio/')) audioReqs.push(u.split('/').pop());
    if (!u.startsWith(url.replace(/index\.html$/, '')) && !u.startsWith('data:')) outside.push(u);
  });
  if (blockAudio) await page.route('**/audio/**', (r) => r.abort());
  await page.goto(url);
  await page.evaluate(() => PrefPuzzle.ready);
  const cdp = await context.newCDPSession(page);
  const api = (fn, arg) => page.evaluate(fn, arg);
  const h = {
    page, context, errors, audioReqs, outside, api,
    status: () => api(() => PrefPuzzle.status()),
    view: () => api(() => PrefPuzzle.debug.view()),
    target: (id) => api((i) => PrefPuzzle.debug.target(i), id),
    lay: () => api(() => PrefPuzzle.debug.layout()),
    vstate: () => api(() => PrefVoice.debug.state()),
    vlog: () => api(() => PrefVoice.debug.log()),
    plays: () => api(() => window.__plays),
    media: () => api(() => window.__mediaState()),
    async waitIdle() { await page.waitForFunction(() => PrefPuzzle.debug.isIdle(), null, { timeout: 5000 }); await sleep(30); },
    // はまったときの placed が（カチッが鳴り終わってから）鳴り始めるまで待つ（BRIEF7）
    async placedVoice(id) {
      await page.waitForFunction((f) => window.__plays.some((x) => x.src === f), FILES.placed[id], { timeout: 3000 }).catch(() => {});
    },
    async trayReady() {
      await page.waitForFunction(() => PrefPuzzle.debug.isIdle() && PrefPuzzle.debug.trayPieces().every((p) => p.state !== 'tray' || p.ready), null, { timeout: 5000 });
      return (await api(() => PrefPuzzle.debug.trayPieces())).filter((p) => p.state === 'tray');
    },
    touch: (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i + 1 })) }),
    async touchDown(p) { await h.touch('touchStart', [p]); },
    async touchMoveTo(from, to, steps = 10) {
      for (let i = 1; i <= steps; i++) { await h.touch('touchMove', [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }]); await sleep(16); }
    },
    async touchUp() { await h.touch('touchEnd', []); },
    // 指を置いて少し動かす（ドラッグの始まり。ここで hold が鳴る）
    async touchStartDrag(p) { await h.touchDown(p); await h.touchMoveTo(p, { x: p.x, y: p.y - 30 }, 3); },
    // 指でピースを運んで離す（指で持つとピースは TOUCH_LIFT だけ上に浮くので、そのぶん下で離す）
    async touchDrag(piece, to) {
      const lift = await api(() => PrefPuzzle.debug.touchLift);
      await h.touchDown(piece);
      await h.touchMoveTo(piece, { x: to.x, y: to.y + lift });
      await sleep(170);
      await h.touchUp();
    },
    async mouseDrag(piece, to) {
      await page.mouse.move(piece.x, piece.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 10 });
      await sleep(170);
      await page.mouse.up();
    },
    async tapButton() {
      const b = await api(() => { const r = document.getElementById('voice-toggle').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      await h.touch('touchStart', [b]);
      await sleep(40);
      await h.touchUp();
      await sleep(120);
    },
    // ピースの正解位置から遠い、地図上の別の県の位置
    async wrongSpot(id) {
      const own = await h.target(id);
      const others = await api((i) => PrefPuzzle.status().order.filter((x) => x !== i).map((x) => PrefPuzzle.debug.target(x)), id);
      return others.filter((o) => o.inMap && o.x < 1250 && o.y > 60).sort((a, b) => Math.hypot(b.x - own.x, b.y - own.y) - Math.hypot(a.x - own.x, a.y - own.y))[0];
    },
  };
  return h;
}

const lastOf = (log, kinds) => log.filter((e) => kinds.includes(e.kind)).slice(-1)[0];
const isEnc = (f) => FILES.enc.includes(f);

(async () => {
  const browser = await chromium.launch();
  const server = await serve(ROOT);
  const fileUrl = pathToFileURL(path.join(ROOT, 'index.html')).href;

  // ================= A =================
  console.log('\n[A] iPad Safari の再生制限を再現（file://、指で操作）');
  {
    const h = await open(browser, { url: fileUrl, ios: true });
    await sleep(1500);
    check(h.audioReqs.length === 0 && (await h.plays()).length === 0 && !(await h.vstate()).unlocked, 'ページを開いただけでは音声を読み込まず、再生もしない');
    const btn = await h.api(() => {
      const b = document.querySelectorAll('button'), r = b[0] && b[0].getBoundingClientRect();
      return { n: b.length, id: b[0] && b[0].id, text: b[0] && b[0].innerText.trim(), pressed: b[0] && b[0].getAttribute('aria-pressed'), r: r && { x: r.x, y: r.y, w: r.width, h: r.height }, bodyText: document.body.innerText.replace(/\s+/g, '') };
    });
    check(btn.n === 3 && btn.id === 'voice-toggle' && btn.text === '' && btn.bodyText === 'あLv70', '固定UIは文字なしの音声ボタンと、ひらがなの「あ」ボタン・レベルの数字ボタンの3個だけ');
    check(btn.r.w <= 44 && btn.r.h <= 44 && btn.r.x > 1366 - 70 && btn.r.y < 30, `ボタンは右上の小さなアイコン（${btn.r.w}×${btn.r.h}px）`);
    check(btn.pressed === 'true' && (await h.vstate()).enabled, '既定は音声 ON');
    await h.page.screenshot({ path: path.join(outDir, 'voice-on.png'), clip: { x: 1266, y: 0, width: 100, height: 70 } });

    // 1県目: 指を置いて動かした瞬間（ドラッグの始まり）はまだ鳴らせない → 離したときに解錠 → はまった音は鳴る
    let tray = await h.trayReady();
    const p1 = tray[0];
    const t1 = await h.target(p1.id);
    await h.touchStartDrag(p1);
    await sleep(120);
    let plays = await h.plays();
    const firstHold = plays.find((x) => x.src === FILES.hold[p1.id]);
    check(firstHold && !firstHold.allowed && (await h.media()).every((m) => m.paused), `最初に指を置いて動かした瞬間は鳴らない（iPad の制限どおり hold ${FILES.hold[p1.id]} は再生拒否）`);
    await h.touchMoveTo(p1, { x: t1.x, y: t1.y + 28 });
    await sleep(170);
    await h.touchUp();
    await h.waitIdle();
    await h.placedVoice(p1.id);
    await sleep(250);
    let st = await h.vstate();
    const log1 = await h.vlog();
    check(st.unlocked && log1.some((e) => e.kind === 'unlocked'), `指を離したときに解錠（${log1.filter((e) => e.kind === 'unlocked').map((e) => e.by).join()}）`);
    plays = await h.plays();
    const placed1 = plays.filter((x) => x.src === FILES.placed[p1.id]).slice(-1)[0];
    const snap1 = plays.filter((x) => x.src === FILES.snap).slice(-1)[0];
    let media = await h.media();
    check(snap1 && snap1.allowed && !snap1.gesture && placed1 && snap1.t < placed1.t,
      `はまった瞬間にまずカチッ（${FILES.snap}、BRIEF7）が同じ <audio> で鳴り、その後に placed（${placed1 && snap1 ? Math.round(placed1.t - snap1.t) : '?'}ms 後）`);
    check((await h.status()).placed === 1 && placed1 && placed1.allowed && !placed1.gesture && media.length === 1 && media[0].src === FILES.placed[p1.id] && !media[0].paused && media[0].time > 0.05,
      `はまったとき placed が鳴る（操作の外のタイミングでも解錠済みなので再生、${FILES.placed[p1.id]} ${media[0] && media[0].time.toFixed(2)}s）`);

    // 2県目: 持つと hold（再生中の placed は止まる）
    tray = await h.trayReady();
    const p2 = tray[0];
    await h.touchStartDrag(p2);
    await sleep(250);
    media = await h.media();
    plays = await h.plays();
    const hold2 = plays.slice(-1)[0];
    check(hold2.src === FILES.hold[p2.id] && hold2.allowed && media.length === 1 && media[0].src === FILES.hold[p2.id] && !media[0].paused && media[0].time > 0.05,
      `持ったとき hold が鳴り、再生中の placed は止まる（${FILES.hold[p2.id]}、鳴っているのは常に1本）`);
    // 間違えた場所で離す → 励まし
    const wrong = await h.wrongSpot(p2.id);
    await h.touchMoveTo(p2, { x: wrong.x, y: wrong.y + 28 });
    await sleep(170);
    await h.touchUp();
    await sleep(250);
    media = await h.media();
    let last = lastOf(await h.vlog(), ['hold', 'placed', 'miss', 'complete']);
    check((await h.status()).placed === 1 && last.kind === 'miss' && isEnc(last.file) && media[0].src === last.file && !media[0].paused, `違う場所で離すと励ましが鳴る（${last.file}）`);
    await h.waitIdle();
    // 続けて間違える: 毎回鳴り、同じ励ましは2回続かない
    const encs = [last.file];
    for (let i = 0; i < 9; i++) {
      tray = await h.trayReady();
      const p = tray.find((x) => x.id === p2.id);
      await h.touchDrag(p, wrong);
      await h.waitIdle();
      last = lastOf(await h.vlog(), ['hold', 'placed', 'miss', 'complete']);
      encs.push(last.kind === 'miss' ? last.file : 'なし');
    }
    const repeats = encs.filter((f, i) => i > 0 && f === encs[i - 1]).length;
    check(encs.every(isEnc) && repeats === 0 && new Set(encs).size >= 3, `10回続けて間違えても毎回鳴り、同じ励ましが2回続かない（${encs.map((f) => f.slice(0, 5)).join(' ')}）`);
    // トレイの上に戻しただけでは励まさない
    tray = await h.trayReady();
    let p = tray.find((x) => x.id === p2.id);
    await h.touchDown(p);
    await h.touchMoveTo(p, { x: p.x + 40, y: p.y - 10 }, 4);
    await sleep(100);
    await h.touchUp();
    await h.waitIdle();
    last = lastOf(await h.vlog(), ['hold', 'placed', 'miss', 'complete']);
    check(last.kind === 'hold' && last.id === p2.id, 'トレイの上で離した（戻しただけ）ときは励まさない');

    // OFF: 鳴っている音がすぐ止まり、以後どの場面でも鳴らない。ボタンでゲームは動かない
    tray = await h.trayReady();
    p = tray.find((x) => x.id === p2.id);
    await h.touchDown(p);
    await h.touchMoveTo(p, { x: p.x + 40, y: p.y - 10 }, 4);
    await sleep(150);
    await h.touchUp();
    await h.waitIdle();
    check(!(await h.media())[0].paused, '（OFF の確認の前に hold が鳴っている）');
    const v0 = await h.view(), s0 = await h.status();
    await h.tapButton();
    media = await h.media();
    st = await h.vstate();
    const v1 = await h.view(), s1 = await h.status();
    check(!st.enabled && media.every((m) => m.paused) && (await h.api(() => document.getElementById('voice-toggle').getAttribute('aria-pressed'))) === 'false', 'ボタンで OFF にすると鳴っている音がすぐ止まる');
    check(v0.s === v1.s && v0.tx === v1.tx && v0.ty === v1.ty && s0.placed === s1.placed && JSON.stringify(s0.tray) === JSON.stringify(s1.tray), 'ボタンを押しても地図・トレイは動かない');
    await h.page.screenshot({ path: path.join(outDir, 'voice-off.png'), clip: { x: 1266, y: 0, width: 100, height: 70 } });
    const playsBeforeOff = (await h.plays()).length;
    tray = await h.trayReady();
    p = tray.find((x) => x.id === p2.id);
    await h.touchDrag(p, wrong); // 持つ＋間違える
    await h.waitIdle();
    tray = await h.trayReady();
    p = tray.find((x) => x.id === p2.id);
    await h.touchDrag(p, await h.target(p2.id)); // 持つ＋はまる
    await h.waitIdle();
    await sleep(200);
    const offLog = (await h.vlog()).filter((e) => ['hold', 'placed', 'miss', 'snap'].includes(e.kind)).slice(-5);
    check((await h.status()).placed === 2 && (await h.plays()).length === playsBeforeOff && (await h.media()).every((m) => m.paused) && offLog.length === 5 && offLog.every((e) => e.muted) && offLog.some((e) => e.kind === 'snap'),
      `OFF の間は持つ・間違える・はまる（カチッも）のどれでも鳴らない（${offLog.map((e) => e.kind + (e.muted ? ':無音' : ':鳴った')).join(' ')}）`);
    await h.tapButton();
    check((await h.vstate()).enabled && (await h.plays()).length === playsBeforeOff, 'もう一度押すと ON（押しただけでは何も鳴らない）');

    // 残り全県を指でドラッグ: 毎回その県の hold と placed が鳴る
    const bad = [];
    let count = 0;
    while (!(await h.status()).done) {
      tray = await h.trayReady();
      p = tray[0];
      const t = await h.target(p.id);
      await h.touchStartDrag(p);
      await sleep(80);
      const hp = (await h.plays()).slice(-1)[0];
      await h.touchMoveTo(p, { x: t.x, y: t.y + 28 });
      await sleep(170);
      const n0 = (await h.plays()).length;
      await h.touchUp();
      await h.waitIdle();
      // 最後の1県は、カチッの後に placed ではなく完成の音（紙吹雪と同時に頼まれ、カチッが鳴り終わるのを待って鳴る）
      const last = (await h.status()).done;
      if (last) await h.page.waitForFunction(() => window.__plays.some((x) => /^complete_/.test(x.src)), null, { timeout: 3000 }).catch(() => {});
      else await h.placedVoice(p.id);
      const after = (await h.plays()).slice(n0);
      const pl = after.filter((x) => (last ? FILES.complete.includes(x.src) : x.src === FILES.placed[p.id])).slice(-1)[0];
      const sn = after.find((x) => x.src === FILES.snap);
      const desc = `[${after.map((x) => x.src + (x.allowed ? '' : '(拒否)')).join('+')}]`;
      if (!(hp && hp.src === FILES.hold[p.id] && hp.allowed)) bad.push(`${p.id}:hold`);
      if (!(sn && sn.allowed && pl && sn.t < pl.t)) bad.push(`${p.id}:snap${desc}`);
      if (!(pl && pl.allowed)) bad.push(`${p.id}:${last ? 'complete' : 'placed'}${desc}`);
      count++;
    }
    const total = (await h.status()).placed;
    check(total === 47 && bad.length === 0, `残り ${count} 県すべてで、その県の hold（持った瞬間）と、カチッ → placed（はまった時。最後の1県はカチッ → 完成）が鳴る` + (bad.length ? ' NG: ' + bad.join(',') : ''));

    // 完成: 紙吹雪と同時に complete
    await sleep(500);
    const clog = (await h.vlog()).filter((e) => e.kind === 'complete');
    const cStart = await h.api(() => PrefPuzzle.debug.confettiStart());
    media = await h.media();
    const lastPlay = (await h.plays()).slice(-1)[0];
    check(clog.length === 1 && FILES.complete.includes(clog[0].file) && lastPlay.src === clog[0].file && lastPlay.allowed && media[0].src === clog[0].file && !media[0].paused,
      `完成すると complete が1回鳴る（${clog[0] && clog[0].file}）`);
    check(cStart != null && clog[0] && clog[0].t >= cStart && clog[0].t - cStart < 40 && (clog[0].waited || 0) < 600,
      `complete は紙吹雪が出るのと同時（差 ${clog[0] && cStart != null ? (clog[0].t - cStart).toFixed(0) : '?'}ms。最後の1県のカチッがまだ鳴っていれば、鳴り終わるまで ${clog[0] && clog[0].waited || 0}ms 待つ）`);
    st = await h.vstate();
    check(st.errors === 0 && h.errors.length === 0 && h.outside.length === 0, `読み込みエラー・ページエラー・外部通信なし（音声ファイル要求 ${h.audioReqs.length} 回）`);
    await h.context.close();
  }

  // ================= B =================
  console.log('\n[B] ふつうの Chromium・HTTP 配信（公開ページ相当、マウス操作）');
  {
    const h = await open(browser, { url: server.url + 'index.html' });
    // 全102本（声101本とカチッ）がブラウザで読み込めるか（別ページで長さを読む）
    const probe = await h.context.newPage();
    await probe.goto(server.url + 'index.html');
    const names = [...Object.values(FILES.hold), ...Object.values(FILES.placed), ...FILES.enc, ...FILES.complete, FILES.snap];
    const durs = await probe.evaluate(async (list) => {
      const out = {};
      for (const f of list) {
        out[f] = await new Promise((res) => {
          const a = new Audio();
          a.preload = 'metadata';
          a.onloadedmetadata = () => res(a.duration);
          a.onerror = () => res(-1);
          a.src = 'audio/' + f;
        });
      }
      return out;
    }, names);
    await probe.close();
    const vals = Object.values(durs);
    const range = (pre) => { const v = Object.entries(durs).filter(([f]) => pre(f)).map(([, d]) => d); return `${Math.min(...v).toFixed(1)}〜${Math.max(...v).toFixed(1)}s`; };
    check(names.length === 102 && vals.every((d) => d > 0.2), `全102本がブラウザで読み込める（hold ${range((f) => f.endsWith('_hold.mp3'))}、placed ${range((f) => f.endsWith('_placed.mp3'))}、励まし ${range((f) => f.startsWith('enc'))}、完成 ${range((f) => f.startsWith('complete'))}、カチッ ${range((f) => f === FILES.snap)}）`);

    await sleep(1000);
    check(h.audioReqs.length === 0 && (await h.plays()).length === 0, 'ページを開いただけでは音声を読み込まず、再生もしない');
    let tray = await h.trayReady();
    const p = tray[0];
    await h.page.mouse.move(p.x, p.y);
    await h.page.mouse.down();
    await h.page.mouse.move(p.x, p.y - 30, { steps: 3 });
    await sleep(300);
    let media = await h.media();
    check(media.length === 1 && media[0].src === FILES.hold[p.id] && !media[0].paused && media[0].time > 0.05, `マウスで持って動かすと最初の1回目から hold が鳴る（${FILES.hold[p.id]}）`);
    await h.page.mouse.move(p.x - 300, p.y - 400, { steps: 5 });
    await h.page.mouse.up();
    await h.waitIdle();
    // マウスでボタンを押して OFF → OFF のまま完成させる
    await h.page.click('#voice-toggle');
    await sleep(100);
    check(!(await h.vstate()).enabled && (await h.media()).every((m) => m.paused), 'マウスでボタンを押すと OFF になり音が止まる');
    const n0 = (await h.plays()).length;
    await h.api(() => PrefPuzzle.autoSolve(0));
    await sleep(600);
    const st = await h.status();
    const clog = (await h.vlog()).filter((e) => e.kind === 'complete');
    check(st.done && (await h.api(() => PrefPuzzle.debug.hasConfetti())) && (await h.plays()).length === n0 && clog.length === 1 && clog[0].muted,
      'OFF のまま完成させると、紙吹雪は出て complete は鳴らない');
    check(h.errors.length === 0 && h.outside.length === 0, 'ページエラー・外部通信なし');
    await h.context.close();
  }

  // ================= C =================
  console.log('\n[C] 音声ファイルが1本も読めない（通信遮断）');
  {
    const h = await open(browser, { url: server.url + 'index.html', blockAudio: true });
    let tray = await h.trayReady();
    // 指で1県はめて、1回間違える
    let p = tray[0];
    await h.touchDrag(p, await h.target(p.id));
    await h.waitIdle();
    tray = await h.trayReady();
    p = tray[0];
    await h.touchDrag(p, await h.wrongSpot(p.id));
    await h.waitIdle();
    await h.api(() => PrefPuzzle.autoSolve(0));
    await sleep(500);
    const st = await h.status();
    const vs = await h.vstate();
    check(st.done && st.placed === 47 && (await h.api(() => PrefPuzzle.debug.hasConfetti())), '音声が読めなくてもゲームは最後まで進み、紙吹雪も出る');
    check(h.errors.length === 0 && vs.errors > 0, `ページエラーなし（音声の読み込み失敗 ${vs.errors} 件は無視して無音で続行）`);
    await h.context.close();
  }

  server.close();
  await browser.close();
  console.log(`\nスクリーンショット: ${outDir}`);
  console.log(failures ? `NG: ${failures} 件` : 'OK: すべて合格');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
