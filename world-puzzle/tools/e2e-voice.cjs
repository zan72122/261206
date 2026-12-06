// 音声（BRIEF2）の E2E テスト（Playwright + Chromium）
//
//   node tools/e2e-voice.cjs [スクリーンショットの出力先]
//
// レベル（BRIEF3）は 40 を保存した状態で開く（自動ズームなし。open() を参照）。
//
// audio/ には今、励まし5本（pref-puzzle の流用）だけが入っていて、hold/placed/complete の82本は後日追加される。
// 再生ファイル一覧（data/voice_files.js）は正本の manifest から作った87本。audio/ にあるかどうかはここで調べ、
// あるファイルは「実際に鳴る」、まだ無いファイルは「鳴らそうとして、読み込めずに無音で続く」ことを確かめる
// （82本を置けば、同じテストがそのまま「全部鳴る」の確認になる）。4つの条件で確かめる:
//   A. iPad Safari の再生制限を再現（file://、いまの audio/、指で操作）
//      - 指を置いた瞬間は再生許可にならず、離す・クリック・キーで許可になる
//      - <audio> 要素ごとに、許可された操作の中で一度再生するまでプログラムから鳴らせない
//      の2つをテスト側で上乗せし、指で全40か国を実際にドラッグして、場面ごとの音・励まし・停止・ON/OFF・
//      「あ」ボタンとの独立・完成を見る
//   B. 87本がそろった後の再現（HTTP 配信。まだ無い名前には、テスト用サーバーが励ましの MP3 を代わりに返す）:
//      持つ・はまる・間違える・完成のすべてで実際に音が鳴る。placed の途中で次を持つと hold が打ち切る。
//      完成の音は紙吹雪と同時（頼んだ時刻。最後の国のカチッがまだ鳴っていれば、鳴るのはその後）
//      BRIEF7 以降: はまるとまずカチッ（audio/snap.mp3、声より小さい音量）、placed はカチッが鳴り終わってから。
//      カチッの細かい確認（すぐ次を持つ・間違い・タップ・OFF・最後の国）は tools/e2e-snap.cjs
//   C. ふつうの Chromium・HTTP 配信（公開ページ相当、いまの audio/）: audio/ にある MP3 はブラウザで読める、
//      無いファイルは無音で続行、マウス操作、OFF のまま完成
//   D. 音声ファイルが1本も読めない（通信を遮断）: それでもゲームが最後まで進む
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const AUDIO = path.join(ROOT, 'audio');
const outDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'world-puzzle-voice-'));
fs.mkdirSync(outDir, { recursive: true });
const FILES = (() => {
  const text = fs.readFileSync(path.join(ROOT, 'data', 'voice_files.js'), 'utf8');
  return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
})();
const NAMES = [...Object.values(FILES.hold), ...Object.values(FILES.placed), ...FILES.enc, ...FILES.complete];
const NAME_SET = new Set(NAMES);
const present = NAMES.filter((f) => fs.existsSync(path.join(AUDIO, f)));
const missing = NAMES.filter((f) => !fs.existsSync(path.join(AUDIO, f)));
const audible = (f) => present.includes(f);
const SCENES = ['hold', 'placed', 'miss', 'complete'];
const isEnc = (f) => FILES.enc.includes(f);
const lastOf = (log, kinds) => log.filter((e) => kinds.includes(e.kind)).slice(-1)[0] || {};

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg);
  else { failures++; console.log('  NG   ' + msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 共有の <audio> が file を鳴らしている（再生位置が進んでいる）
const sounding = (media, file) => media.length === 1 && media[0].src === file && !media[0].paused && media[0].time > 0.05;

// --- 公開ページ相当の静的サーバー（Range 対応）。fill: 一覧にあって audio/ に無い名前には、励ましの MP3 を代わりに返す ---
function serve(root, { fill = false } = {}) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mp3': 'audio/mpeg', '.geojson': 'application/geo+json', '.svg': 'image/svg+xml' };
  // 代わりに返すのは、いちばん長い励まし（placed の途中で次を持つ確認のため）
  const stand = FILES.enc.filter(audible).map((f) => path.join(AUDIO, f)).sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0] || null;
  const filled = new Set();
  const server = http.createServer((req, res) => {
    let p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(root)) { res.writeHead(404); res.end(); return; }
    if (fill && stand && path.dirname(p) === AUDIO && NAME_SET.has(path.basename(p)) && !fs.existsSync(p)) { filled.add(path.basename(p)); p = stand; }
    if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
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
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}/`, filled, close: () => server.close() })));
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
      window.__plays.push({ src: name, allowed: false, gesture, t: performance.now(), vol: this.volume });
      return Promise.reject(new DOMException('iOS emulation: user gesture required', 'NotAllowedError'));
    }
    if (opts.ios) unlockedEls.add(this);
    window.__plays.push({ src: name, allowed: true, gesture, t: performance.now(), vol: this.volume }); // vol: 鳴らすときの音量（BRIEF7 のカチッは声より小さい）
    return play.apply(this, arguments);
  };
  window.__mediaState = () => window.__media.map((m) => ({ src: (m.src || '').startsWith('data:') ? 'silent' : (m.src || '').split('/').pop(), paused: m.paused, time: m.currentTime }));
}

async function open(browser, { url, base, ios = false, blockAudio = false }) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 1024 }, deviceScaleFactor: 1, hasTouch: true });
  // 難易度（BRIEF3）はレベル 40 で開く（自動ズームなし・出題順は BRIEF.md の固定順。レベル1 の自動ズームは持った後に
  // 地図が動くので、ここでの「正解の位置まで運ぶ」操作と合わない。難易度ごとの確認は tools/e2e-level.cjs）
  await context.addInitScript(() => { localStorage.setItem('world-puzzle-level', '40'); });
  await context.addInitScript(instrument, { ios });
  const page = await context.newPage();
  const errors = [], audioReqs = [], outside = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    const u = r.url();
    if (u.includes('/audio/')) audioReqs.push(u.split('/').pop());
    if (!u.startsWith(base) && !u.startsWith('data:')) outside.push(u);
  });
  if (blockAudio) await page.route('**/audio/**', (r) => r.abort());
  await page.goto(url);
  await page.evaluate(() => WorldPuzzle.ready);
  const cdp = await context.newCDPSession(page);
  const api = (fn, arg) => page.evaluate(fn, arg);
  const h = {
    page, context, errors, audioReqs, outside, api,
    status: () => api(() => WorldPuzzle.status()),
    view: () => api(() => WorldPuzzle.debug.view()),
    target: (o) => api((i) => WorldPuzzle.debug.target(i), o),
    vstate: () => api(() => WorldVoice.debug.state()),
    vlog: () => api(() => WorldVoice.debug.log()),
    plays: () => api(() => window.__plays),
    media: () => api(() => window.__mediaState()),
    async waitIdle() { await page.waitForFunction(() => WorldPuzzle.debug.isIdle(), null, { timeout: 5000 }); await sleep(30); },
    async trayReady() {
      await page.waitForFunction(() => WorldPuzzle.debug.isIdle() && WorldPuzzle.debug.trayPieces().every((p) => p.state !== 'tray' || p.ready), null, { timeout: 5000 });
      return (await api(() => WorldPuzzle.debug.trayPieces())).filter((p) => p.state === 'tray');
    },
    // 鳴らそうとした（play() を呼んだ）のを待つ
    async playOf(test, arg) {
      await page.waitForFunction(([src, re]) => window.__plays.some((x) => (re ? new RegExp(re).test(x.src) : x.src === src)), test === 're' ? [null, arg] : [arg, null], { timeout: 3000 }).catch(() => {});
    },
    touch: (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i + 1 })) }),
    // ピースを持って少し持ち上げる（BRIEF4 以降、hold は指が動いてドラッグになった瞬間。ここでは 20px 動かすので必ずドラッグ。
    // 動かさずに離すタップの音フックは tools/e2e-hook.cjs）
    async holdStart(piece, method = 'touch') {
      h.method = method;
      h.at = { x: piece.x, y: piece.y - 20 };
      if (method === 'touch') {
        await h.touch('touchStart', [{ x: piece.x, y: piece.y }]);
        await sleep(30);
        for (let i = 1; i <= 3; i++) { await h.touch('touchMove', [{ x: piece.x, y: piece.y - (20 * i) / 3 }]); await sleep(12); }
      } else {
        await page.mouse.move(piece.x, piece.y);
        await page.mouse.down();
        await sleep(30);
        await page.mouse.move(piece.x, piece.y - 20, { steps: 3 });
      }
    },
    // 持っているピースの中心が画面 to に来るように運んで離す
    async holdEnd(to) {
      const f = await api(([x, y]) => WorldPuzzle.debug.fingerFor(x, y), [to.x, to.y]);
      if (!f) throw new Error('ピースを持てていない');
      if (h.method === 'touch') {
        const from = h.at;
        for (let i = 1; i <= 10; i++) { await h.touch('touchMove', [{ x: from.x + ((f.x - from.x) * i) / 10, y: from.y + ((f.y - from.y) * i) / 10 }]); await sleep(16); }
        await sleep(170);
        await h.touch('touchEnd', []);
      } else {
        await page.mouse.move(f.x, f.y, { steps: 10 });
        await sleep(170);
        await page.mouse.up();
      }
    },
    async drag(piece, to, method = 'touch') { await h.holdStart(piece, method); await h.holdEnd(to); },
    // 固定ボタンを指でタップ
    async tap(sel) {
      const b = await api((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
      await h.touch('touchStart', [b]);
      await sleep(40);
      await h.touch('touchEnd', []);
      await sleep(120);
    },
    // そのピースの正解位置からいちばん遠い、地図上の別の国の位置（そこで離すと間違い）
    async wrongSpot(order) {
      const L = await api(() => WorldPuzzle.debug.layout());
      const own = await h.target(order);
      const all = await api(() => WorldPuzzle.status().order.map((i) => WorldPuzzle.debug.target(i)));
      return all
        .filter((o) => o.order !== order && o.inMap && o.x > 60 && o.x < L.W - 60 && o.y > 80 && o.y < L.mapH - 60)
        .sort((a, b) => Math.hypot(b.x - own.x, b.y - own.y) - Math.hypot(a.x - own.x, a.y - own.y))[0];
    }
  };
  return h;
}

(async () => {
  const browser = await chromium.launch();
  const plain = await serve(ROOT);
  const filledSrv = await serve(ROOT, { fill: true });
  const rootUrl = pathToFileURL(ROOT).href + '/';
  console.log(`再生ファイル一覧 ${NAMES.length} 本（hold ${Object.keys(FILES.hold).length}・placed ${Object.keys(FILES.placed).length}・励まし ${FILES.enc.length}・完成 ${FILES.complete.length}）、` +
    `audio/ にあるもの ${present.length} 本、まだ無いもの ${missing.length} 本`);
  check(NAMES.length === 87 && NAME_SET.size === 87, '再生ファイル一覧は重複なしの87本');

  // ================= A =================
  console.log('\n[A] iPad Safari の再生制限を再現（file://、いまの audio/、指で操作）');
  {
    const h = await open(browser, { url: rootUrl + 'index.html', base: rootUrl, ios: true });
    await sleep(1200);
    check(h.audioReqs.length === 0 && (await h.plays()).length === 0 && !(await h.vstate()).unlocked, 'ページを開いただけでは音声を読み込まず、再生もしない');
    check((await h.vstate()).enabled && (await h.api(() => document.getElementById('voice-toggle').getAttribute('aria-pressed'))) === 'true', '既定は音声 ON');
    await h.page.screenshot({ path: path.join(outDir, 'voice-on.png'), clip: { x: 1366 - 130, y: 0, width: 130, height: 64 } });

    // 1か国目: 指を置いた瞬間はまだ鳴らせない → 離したときに解錠 → はまった音から鳴らせる
    let tray = await h.trayReady();
    const p1 = tray[0];
    await h.holdStart(p1);
    await sleep(100);
    let plays = await h.plays();
    const firstHold = plays.find((x) => x.src === FILES.hold[p1.order]);
    check(firstHold && !firstHold.allowed && (await h.media()).every((m) => m.paused), `最初に指を置いた瞬間は鳴らない（iPad の制限どおり hold ${FILES.hold[p1.order]} は再生拒否）`);
    await h.holdEnd(await h.target(p1.order));
    await h.waitIdle();
    await h.playOf('src', FILES.placed[p1.order]);
    await sleep(250);
    const log1 = await h.vlog();
    check((await h.vstate()).unlocked && log1.some((e) => e.kind === 'unlocked'), `指を離したときに解錠（${log1.filter((e) => e.kind === 'unlocked').map((e) => e.by).join()}）`);
    plays = await h.plays();
    const placed1 = plays.filter((x) => x.src === FILES.placed[p1.order]).slice(-1)[0];
    let media = await h.media();
    check((await h.status()).placed === 1 && placed1 && placed1.allowed && !placed1.gesture && (!audible(placed1.src) || sounding(media, placed1.src)),
      `はまったとき placed（${FILES.placed[p1.order]}）を鳴らす（操作の外のタイミングでも解錠済みなので再生できる）` + (audible(FILES.placed[p1.order]) ? '' : '。まだ無いファイルなので無音で続く'));

    // 2か国目: 持つと hold、違う場所で離すと励まし（励ましは audio/ にあるので実際に鳴る）
    tray = await h.trayReady();
    const p2 = tray[0];
    await h.holdStart(p2);
    await sleep(200);
    plays = await h.plays();
    media = await h.media();
    const hold2 = plays.slice(-1)[0];
    check(hold2.src === FILES.hold[p2.order] && hold2.allowed && media.length === 1 && media[0].src === FILES.hold[p2.order] && (!audible(hold2.src) || sounding(media, hold2.src)),
      `持ったとき hold（${FILES.hold[p2.order]}）を鳴らす。<audio> は1個だけで、それまでの音は止まる`);
    const wrong = await h.wrongSpot(p2.order);
    await h.holdEnd(wrong);
    await sleep(300);
    media = await h.media();
    let last = lastOf(await h.vlog(), SCENES);
    check((await h.status()).placed === 1 && last.kind === 'miss' && isEnc(last.file) && sounding(media, last.file), `違う場所（${wrong.name}の位置）で離すと励ましが鳴る（${last.file}）`);
    // 励ましが鳴っている途中で持つと、励ましを止めて hold（重ねない・最新を優先）
    await h.waitIdle();
    const encPlaying = sounding(await h.media(), last.file);
    tray = await h.trayReady();
    await h.holdStart(tray.find((x) => x.order === p2.order));
    await sleep(150);
    media = await h.media();
    check(encPlaying && media.length === 1 && media[0].src === FILES.hold[p2.order], '励ましが鳴っている途中で次に持つと、励ましは止まって hold に替わる（鳴るのは常に1本）');
    await h.holdEnd(wrong);
    await h.waitIdle();
    // 続けて間違える: 毎回鳴り、同じ励ましは2回続かない
    const encs = [lastOf(await h.vlog(), SCENES).file];
    for (let i = 0; i < 9; i++) {
      tray = await h.trayReady();
      await h.drag(tray.find((x) => x.order === p2.order), wrong);
      await h.waitIdle();
      last = lastOf(await h.vlog(), SCENES);
      encs.push(last.kind === 'miss' ? last.file : 'なし');
    }
    const repeats = encs.filter((f, i) => i > 0 && f === encs[i - 1]).length;
    check(encs.length === 10 && encs.every(isEnc) && repeats === 0 && new Set(encs).size >= 3, `10回続けて間違えても毎回鳴り、同じ励ましが2回続かない（${encs.map((f) => f.slice(0, 5)).join(' ')}）`);
    // トレイの上で離した（戻しただけ）ときは励まさない
    tray = await h.trayReady();
    let p = tray.find((x) => x.order === p2.order);
    await h.page.mouse.move(p.x, p.y);
    await h.page.mouse.down();
    await h.page.mouse.move(p.x + 40, p.y - 10, { steps: 4 });
    await sleep(100);
    await h.page.mouse.up();
    await h.waitIdle();
    last = lastOf(await h.vlog(), SCENES);
    check(last.kind === 'hold' && last.id === p2.order, 'トレイの上で離した（戻しただけ）ときは励まさない');

    // OFF: 鳴っている音がすぐ止まり、以後どの場面でも鳴らない。ボタンでゲームは動かない
    tray = await h.trayReady();
    await h.drag(tray.find((x) => x.order === p2.order), wrong);
    await h.waitIdle();
    check(sounding(await h.media(), lastOf(await h.vlog(), SCENES).file), '（OFF の確認の前に励ましが鳴っている）');
    const v0 = await h.view(), s0 = await h.status();
    await h.tap('#voice-toggle');
    media = await h.media();
    const v1 = await h.view(), s1 = await h.status();
    check(!(await h.vstate()).enabled && media.every((m) => m.paused) && (await h.api(() => document.getElementById('voice-toggle').getAttribute('aria-pressed'))) === 'false', 'ボタンで OFF にすると鳴っている音がすぐ止まる');
    check(v0.s === v1.s && v0.tx === v1.tx && v0.ty === v1.ty && s0.placed === s1.placed && JSON.stringify(s0.tray) === JSON.stringify(s1.tray), 'ボタンを押しても地図・トレイは動かない');
    await h.page.screenshot({ path: path.join(outDir, 'voice-off.png'), clip: { x: 1366 - 130, y: 0, width: 130, height: 64 } });
    const playsAtOff = (await h.plays()).length;
    tray = await h.trayReady();
    await h.drag(tray.find((x) => x.order === p2.order), wrong); // 持つ＋間違える
    await h.waitIdle();
    tray = await h.trayReady();
    await h.drag(tray.find((x) => x.order === p2.order), await h.target(p2.order)); // 持つ＋はまる
    await h.waitIdle();
    await sleep(200);
    const offLog = (await h.vlog()).filter((e) => SCENES.includes(e.kind)).slice(-4);
    check((await h.status()).placed === 2 && (await h.plays()).length === playsAtOff && (await h.media()).every((m) => m.paused) && offLog.length === 4 && offLog.every((e) => e.muted) &&
      offLog.map((e) => e.kind).join() === 'hold,miss,hold,placed',
      `OFF の間は持つ・間違える・はまるのどれでも鳴らない（${offLog.map((e) => e.kind + (e.muted ? ':無音' : ':鳴った')).join(' ')}）`);
    // 「あ」（ひらがな）と音声の ON/OFF は互いに影響しない
    const both = () => h.api(() => ({ kana: WorldKana.isEnabled(), voice: WorldVoice.isEnabled(), band: WorldKana.debug.state().visible }));
    await h.tap('#kana-toggle');
    const b1 = await both();
    await h.tap('#voice-toggle');
    const b2 = await both();
    await h.tap('#kana-toggle');
    const b3 = await both();
    check(!b1.kana && !b1.band && !b1.voice && !b2.kana && b2.voice && b3.kana && b3.band && b3.voice,
      '「あ」は従来どおり帯を消す／出す。「あ」と音声ボタンは互いの ON/OFF に影響しない');
    check((await h.plays()).length === playsAtOff, 'もう一度押すと ON（ボタンを押しただけでは何も鳴らない）');

    // 残り全部を指でドラッグ: 毎回その国の hold と placed（最後の国は完成の音）を鳴らす
    const bad = [];
    let count = 0;
    while (!(await h.status()).done) {
      tray = await h.trayReady();
      p = tray[0];
      const t = await h.target(p.order);
      await h.holdStart(p);
      await sleep(80);
      const hp = (await h.plays()).slice(-1)[0];
      const n0 = (await h.plays()).length;
      await h.holdEnd(t);
      await h.waitIdle();
      const done = (await h.status()).done;
      if (done) await h.playOf('re', '^complete_');
      else await h.playOf('src', FILES.placed[p.order]);
      const after = (await h.plays()).slice(n0);
      const pl = after.filter((x) => (done ? FILES.complete.includes(x.src) : x.src === FILES.placed[p.order])).slice(-1)[0];
      if (!(hp && hp.src === FILES.hold[p.order] && hp.allowed)) bad.push(`${p.order}:hold`);
      if (!(pl && pl.allowed)) bad.push(`${p.order}:${done ? 'complete' : 'placed'}[${after.map((x) => x.src + (x.allowed ? '' : '(拒否)')).join('+')}]`);
      count++;
      if (count > 45) break;
    }
    check((await h.status()).placed === 40 && bad.length === 0, `残り ${count} か国すべてで、その国の hold（持って動かし始めた瞬間）と placed（はまった時。最後の国は完成の音）を鳴らす` + (bad.length ? ' NG: ' + bad.join(',') : ''));

    // 完成: 紙吹雪と同時に完成の音
    await sleep(400);
    const clog = (await h.vlog()).filter((e) => e.kind === 'complete');
    const cAt = await h.api(() => WorldPuzzle.debug.confettiAt());
    const lastPlay = (await h.plays()).slice(-1)[0];
    media = await h.media();
    check(clog.length === 1 && FILES.complete.includes(clog[0].file) && lastPlay.src === clog[0].file && lastPlay.allowed && (!audible(clog[0].file) || sounding(media, clog[0].file)),
      `完成すると完成の音（${clog[0] && clog[0].file}、2本からランダム）を1回鳴らす`);
    check(clog[0] && cAt > 0 && Math.abs(clog[0].t - cAt) < 40 && (await h.api(() => WorldPuzzle.debug.confettiCount())) === 1,
      `完成の音は紙吹雪が出るのと同時（差 ${clog[0] ? Math.abs(clog[0].t - cAt).toFixed(1) : '?'}ms）`);
    const st = await h.vstate();
    check(h.errors.length === 0 && h.outside.length === 0 && (missing.length === 0 ? st.errors === 0 : st.errors > 0),
      `ページエラー・外部通信なし（まだ無い音声の読み込み失敗 ${st.errors} 件は無音で続行）`);
    await h.context.close();
  }

  // ================= B =================
  console.log('\n[B] 87本がそろった後の再現（HTTP 配信、まだ無い名前にはテスト用サーバーが励ましの MP3 を代わりに返す、マウス操作）');
  {
    const h = await open(browser, { url: filledSrv.url + 'index.html', base: filledSrv.url });
    await sleep(800);
    check(h.audioReqs.length === 0 && (await h.plays()).length === 0, 'ページを開いただけでは音声を読み込まず、鳴らさない');
    let tray = await h.trayReady();
    const p1 = tray[0];
    await h.holdStart(p1, 'mouse');
    await sleep(400);
    check(sounding(await h.media(), FILES.hold[p1.order]), `持つと hold が鳴る（${FILES.hold[p1.order]}、マウスでは最初の1回目から）`);
    await h.holdEnd(await h.target(p1.order));
    await h.waitIdle();
    // BRIEF7: はまった瞬間にまずカチッ（audio/snap.mp3、約0.37秒）、placed はカチッが鳴り終わってから。placed を頼んだ（play した）のを待ってから見る
    await h.playOf('src', FILES.placed[p1.order]);
    await sleep(250);
    const placedPlaying = await h.media();
    check((await h.status()).placed === 1 && sounding(placedPlaying, FILES.placed[p1.order]), `はまると placed が鳴る（${FILES.placed[p1.order]}）`);
    {
      const pl = await h.plays(), lg = await h.vlog(), vs = await h.vstate();
      const sp = pl.filter((x) => x.src === 'snap.mp3').slice(-1)[0], pp = pl.filter((x) => x.src === FILES.placed[p1.order]).slice(-1)[0];
      const pe = lg.filter((e) => e.kind === 'placed' && e.id === p1.order).slice(-1)[0];
      check(sp && pp && sp.t < pp.t && pe && pe.queued && pe.after === 'ended' && sp.vol === vs.snapVolume && vs.snapVolume < 1 && pp.vol === 1,
        `はまるとまずカチッ（snap.mp3、音量 ${sp ? sp.vol : '?'}）、placed はカチッが鳴り終わってから音量 1 で（${sp && pp ? Math.round(pp.t - sp.t) : '?'}ms 後、${pe && pe.after}）。` +
        '同じ <audio> 1個で重ねない（BRIEF7: カチッを先に、placed を妨げない音量で）');
    }
    // placed の途中で次のピースを持つ → hold が placed を打ち切る
    tray = await h.trayReady();
    const p2 = tray[0];
    await h.holdStart(p2, 'mouse');
    await sleep(300);
    check(sounding(placedPlaying, FILES.placed[p1.order]) && sounding(await h.media(), FILES.hold[p2.order]),
      `placed が鳴っている途中で次のピースを持つと、placed を止めて hold（${FILES.hold[p2.order]}）が鳴る（重ねない・最新を優先）`);
    await h.holdEnd(await h.wrongSpot(p2.order));
    await sleep(300);
    const lm = lastOf(await h.vlog(), SCENES);
    check(lm.kind === 'miss' && isEnc(lm.file) && sounding(await h.media(), lm.file), `違う場所で離すと励ましが鳴る（${lm.file}）`);
    await h.waitIdle();
    // 残りをはめて完成
    await h.api(() => WorldPuzzle.autoSolve(0));
    await h.playOf('re', '^complete_');
    await sleep(300);
    const clog = (await h.vlog()).filter((e) => e.kind === 'complete');
    const cAt = await h.api(() => WorldPuzzle.debug.confettiAt());
    check(clog.length === 1 && FILES.complete.includes(clog[0].file) && sounding(await h.media(), clog[0].file), `完成すると完成の音が鳴る（${clog[0] && clog[0].file}）`);
    check(clog[0] && cAt > 0 && Math.abs(clog[0].t - cAt) < 40, `完成の音は紙吹雪が出るのと同時（差 ${clog[0] ? Math.abs(clog[0].t - cAt).toFixed(1) : '?'}ms）`);
    const st = await h.vstate();
    check(st.errors === 0 && h.errors.length === 0 && h.outside.length === 0,
      `読み込みエラー・ページエラー・外部通信なし（テスト用に代わりを返した名前 ${filledSrv.filled.size} 種）`);
    await h.context.close();
  }

  // ================= C =================
  console.log('\n[C] ふつうの Chromium・HTTP 配信（公開ページ相当、いまの audio/、マウス操作）');
  {
    const h = await open(browser, { url: plain.url + 'index.html', base: plain.url });
    // 一覧の87本: audio/ にあるものはブラウザで読める。まだ無いものは読み込みに失敗する（→ その場面だけ無音）
    const probe = await h.context.newPage();
    await probe.goto(plain.url + 'index.html');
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
    }, NAMES);
    await probe.close();
    const pd = present.map((f) => durs[f]);
    check(present.every((f) => durs[f] > 0.2) && missing.every((f) => durs[f] === -1) && FILES.enc.every(audible),
      `audio/ にある ${present.length} 本はブラウザで読める（${pd.length ? Math.min(...pd).toFixed(1) + '〜' + Math.max(...pd).toFixed(1) + 's' : '-'}、励まし5本を含む）、` +
      `まだ無い ${missing.length} 本は読み込みに失敗する`);

    await sleep(800);
    check(h.audioReqs.length === 0 && (await h.plays()).length === 0, 'ページを開いただけでは音声を読み込まず、鳴らさない');
    const tray = await h.trayReady();
    const p = tray[0];
    await h.holdStart(p, 'mouse');
    const holdFile = FILES.hold[p.order];
    if (!audible(holdFile)) await h.page.waitForFunction(() => WorldVoice.debug.state().errors > 0, null, { timeout: 3000 }).catch(() => {});
    else await sleep(300);
    const lh = lastOf(await h.vlog(), SCENES);
    check(lh.kind === 'hold' && lh.id === p.order && lh.file === holdFile && (audible(holdFile) ? sounding(await h.media(), holdFile) : (await h.vstate()).errors >= 1),
      audible(holdFile) ? `持つと hold が鳴る（${holdFile}）` : `持つと hold（${holdFile}）を鳴らそうとし、まだ無いので読み込みに失敗して無音で続く`);
    await h.holdEnd(await h.wrongSpot(p.order));
    await sleep(300);
    const lm = lastOf(await h.vlog(), SCENES);
    check(lm.kind === 'miss' && isEnc(lm.file) && sounding(await h.media(), lm.file), `違う場所で離すと励まし（${lm.file}）が鳴る`);
    await h.waitIdle();
    // マウスでボタンを押して OFF → OFF のまま完成させる
    await h.page.click('#voice-toggle');
    await sleep(100);
    check(!(await h.vstate()).enabled && (await h.media()).every((m) => m.paused), 'マウスでボタンを押すと OFF になり、鳴っている音が止まる');
    const n0 = (await h.plays()).length;
    await h.api(() => WorldPuzzle.autoSolve(0));
    await sleep(700);
    const st = await h.status();
    const clog = (await h.vlog()).filter((e) => e.kind === 'complete');
    check(st.done && st.placed === 40 && (await h.api(() => WorldPuzzle.debug.confettiCount())) === 1 && (await h.plays()).length === n0 && clog.length === 1 && clog[0].muted,
      'OFF のまま完成させると、紙吹雪は出て音は何も鳴らない（完成の音も鳴らさない）');
    check(h.errors.length === 0 && h.outside.length === 0, 'ページエラー・外部通信なし');
    await h.context.close();
  }

  // ================= D =================
  console.log('\n[D] 音声ファイルが1本も読めない（通信を遮断）');
  {
    const h = await open(browser, { url: plain.url + 'index.html', base: plain.url, blockAudio: true });
    let tray = await h.trayReady();
    let p = tray[0];
    await h.drag(p, await h.target(p.order));
    await h.waitIdle();
    tray = await h.trayReady();
    p = tray[0];
    await h.drag(p, await h.wrongSpot(p.order));
    await h.waitIdle();
    await h.api(() => WorldPuzzle.autoSolve(0));
    await sleep(600);
    const st = await h.status();
    const vs = await h.vstate();
    check(st.done && st.placed === 40 && (await h.api(() => WorldPuzzle.debug.confettiCount())) === 1, '音声が1本も読めなくても、ゲームは最後まで進み紙吹雪も出る');
    check(h.errors.length === 0 && vs.errors > 0, `ページエラーなし（音声の読み込み失敗 ${vs.errors} 件は無視して無音で続行）`);
    await h.context.close();
  }

  plain.close();
  filledSrv.close();
  await browser.close();
  console.log(`\nスクリーンショット: ${outDir}`);
  console.log(failures ? `NG ${failures} 件` : 'すべて OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
