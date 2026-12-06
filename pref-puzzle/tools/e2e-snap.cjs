// はまる感触（BRIEF7）の E2E テスト（Playwright + Chromium、file://）
//
//   node tools/e2e-snap.cjs [スクリーンショットの出力先]
//
// 確かめること:
//   A. 音（iPad Safari の再生制限を再現、指で操作、実時間）
//      - はまった瞬間（光が出るのと同じフレーム）に「カチッ」（audio/snap.mp3）を、声と同じ1個の <audio> で鳴らす
//      - カチッは途中で切らない。県名（placed）はカチッが鳴り終わってから続く。すぐ次のピースを持ったときの hold も待つ
//      - 間違えた・トレイに戻した・タップしたときはカチッを鳴らさない
//      - 音声ボタンで OFF の間はカチッも鳴らさない（動きと光はそのまま）。ON に戻すとまた鳴る
//   B. 動き（時計を止めて1フレームずつ進める）
//      - 離すと正解位置へ、だんだん速く吸い込まれる。少し小さく沈み、浮いていた影が消える
//      - はまった瞬間から、沈んだピースが元の大きさへ戻る（ほんの少しふくらんで戻る）
//   C. 光: はまった瞬間に県がぱっと白く光り、ふちの光が外へ広がって、すぐ（0.4秒以内に）消える。後に何も残らない
//   D. 全モード共通: レベル1（自動ズームあり）・34・67・99 のどれでも同じ動き・光・音。1回分（47県）を通して、
//      はまるたびに必ず出る
//   E. 最後の1県: カチッの後に完成の音（カチッは切らない）
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const URL_ = pathToFileURL(path.join(ROOT, 'index.html')).href;
const outDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'pref-puzzle-snap-'));
fs.mkdirSync(outDir, { recursive: true });
const FILES = (() => {
  const text = fs.readFileSync(path.join(ROOT, 'data', 'voice_files.js'), 'utf8');
  return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
})();
const SNAP_SEC = 0.32; // snap.mp3 の長さ（約0.3秒）

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg);
  else { failures++; console.log('  NG   ' + msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r2 = (v) => Math.round(v * 100) / 100;

// --- ページに仕込む計測と iPad Safari の再生制限の再現（tools/e2e-voice.cjs と同じ） ---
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
  window.__mediaState = () => window.__media.map((m) => ({ src: (m.src || '').startsWith('data:') ? 'silent' : (m.src || '').split('/').pop(), paused: m.paused, time: m.currentTime, ended: m.ended }));
}

async function open(browser, { level = 70, ios = false, clock = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 1024 }, deviceScaleFactor: 1, hasTouch: true });
  await context.addInitScript((v) => { localStorage.setItem('pref-puzzle-level', String(v)); }, level);
  await context.addInitScript(instrument, { ios });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  if (clock) await page.clock.install();
  await page.goto(URL_);
  await page.evaluate(() => PrefPuzzle.ready);
  // お助けアイコン（BRIEF5R）が #fx の画素の確認に重ならないように止める
  await page.evaluate(() => PrefPuzzle.debug.autoHints(false));
  const cdp = await context.newCDPSession(page);
  const api = (fn, arg) => page.evaluate(fn, arg);
  const h = {
    page, context, errors, api, level,
    run: (ms) => page.clock.runFor(ms),
    // 時計を止める（以後は run で進めた分だけ進む）
    async pause() { await page.clock.pauseAt(await api(() => Date.now() + 50)); },
    status: () => api(() => PrefPuzzle.status()),
    target: (id) => api((i) => PrefPuzzle.debug.target(i), id),
    active: () => api(() => PrefPuzzle.debug.active()),
    fx: () => api(() => PrefPuzzle.debug.snapFx()),
    view: () => api(() => PrefPuzzle.debug.view()),
    vlog: () => api(() => PrefVoice.debug.log().filter((e) => !/^unlock/.test(e.kind))),
    vstate: () => api(() => PrefVoice.debug.state()),
    plays: () => api(() => window.__plays),
    media: () => api(() => window.__mediaState()),
    fxPixel: (x, y) => api(([a, b]) => PrefPuzzle.debug.fxPixel(a, b), [x, y]),
    mapPixel: (x, y) => api(([a, b]) => PrefPuzzle.debug.mapPixel(a, b), [x, y]),
    async waitIdle() { await page.waitForFunction(() => PrefPuzzle.debug.isIdle(), null, { timeout: 5000 }); await sleep(30); },
    async trayReady() {
      if (clock) {
        for (let i = 0; i < 100; i++) {
          if (await api(() => PrefPuzzle.debug.isIdle() && PrefPuzzle.debug.trayPieces().every((p) => p.state !== 'tray' || p.ready))) break;
          await h.run(50);
        }
      } else {
        await page.waitForFunction(() => PrefPuzzle.debug.isIdle() && PrefPuzzle.debug.trayPieces().every((p) => p.state !== 'tray' || p.ready), null, { timeout: 5000 });
      }
      return (await api(() => PrefPuzzle.debug.trayPieces())).filter((p) => p.state === 'tray');
    },
    // トレイのうち、いまの表示でいちばん大きく見えるピース（画素で確かめやすい）
    async biggest() {
      const tray = await h.trayReady();
      const sizes = await api((ids) => ids.map((i) => PrefPuzzle.debug.target(i).sizePx), tray.map((x) => x.id));
      return tray[sizes.indexOf(Math.max(...sizes))];
    },
    touch: (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i + 1 })) }),
    async touchMoveTo(from, to, steps = 10) {
      for (let i = 1; i <= steps; i++) { await h.touch('touchMove', [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }]); await sleep(16); }
    },
    // 指で運んで、正解位置（to が null のとき）か to で離す（実時間）
    async touchPlace(piece, to) {
      const lift = await api(() => PrefPuzzle.debug.touchLift);
      await h.touch('touchStart', [piece]);
      await h.touchMoveTo(piece, { x: piece.x, y: piece.y - 40 }, 3);
      await page.waitForFunction(() => !PrefPuzzle.debug.viewAnimating(), null, { timeout: 4000 });
      const t = to || (await h.target(piece.id));
      await h.touchMoveTo({ x: piece.x, y: piece.y - 40 }, { x: t.x, y: t.y + lift });
      await sleep(170);
      await h.touch('touchEnd', []);
    },
    // マウスで正解位置の上まで運んで、まだ離さない（時計を止めて使う）
    async mouseHoldOver(piece) {
      await page.mouse.move(piece.x, piece.y);
      await page.mouse.down();
      await h.run(40);
      let t = await h.target(piece.id);
      for (let i = 1; i <= 10; i++) { await page.mouse.move(piece.x + ((t.x - piece.x) * i) / 10, piece.y + ((t.y - piece.y) * i) / 10); await h.run(16); }
      await h.run(700); // 自動ズーム（レベル1）が終わるまで
      t = await h.target(piece.id);
      // 正解位置から、はまる範囲の半分ほどずらして離す（吸い込まれる動きが見えるように）
      const off = Math.max(2, t.tolPx * 0.5);
      await page.mouse.move(t.x + off * 0.8, t.y + off * 0.6);
      await h.run(200);
      return t;
    },
  };
  return h;
}

// はめる瞬間を1フレームずつ記録する（時計を止めた状態で、離すところから）
async function recordSnap(h, piece) {
  const t = await h.mouseHoldOver(piece);
  const n0 = (await h.vlog()).length;
  await h.page.mouse.up();
  const t0 = await h.api(() => performance.now());
  const frames = [];
  for (let i = 0; i < 60; i++) {
    const s = await h.api((id) => ({ now: performance.now(), a: PrefPuzzle.debug.active(), fx: PrefPuzzle.debug.snapFx(), v: PrefPuzzle.debug.view(), target: PrefPuzzle.debug.target(id) }), piece.id);
    frames.push(s);
    if (!s.a && !s.fx.settles.length && !s.fx.flashes.length && i > 2) break;
    await h.run(16);
  }
  const vlog = (await h.vlog()).slice(n0);
  return { t, t0, frames, vlog };
}

// 記録から、吸い込まれる動き・戻り・光・音を確かめる
function judgeSnap(rec, id, tag) {
  const { frames, vlog } = rec;
  const snapF = frames.filter((f) => f.a && f.a.phase === 'snap' && f.a.id === id);
  const fxF = frames.filter((f) => f.fx.flashes.some((x) => x.id === id));
  const first = fxF[0];
  const fl0 = first && first.fx.flashes.find((x) => x.id === id);
  const st0 = first && first.fx.settles.find((x) => x.id === id);
  // 吸い込まれる: 正解位置までの距離が縮み、1フレームで進む距離がだんだん大きくなる。大きさは SINK まで小さく、影は消えていく
  const steps = [];
  for (let i = 1; i < snapF.length; i++) steps.push(Math.hypot(snapF[i].a.x - snapF[i - 1].a.x, snapF[i].a.y - snapF[i - 1].a.y));
  // 最後のフレームから、はまった位置（戻りが始まったフレームの正解位置）までの残り
  if (snapF.length && first) steps.push(Math.hypot(first.target.x - snapF[snapF.length - 1].a.x, first.target.y - snapF[snapF.length - 1].a.y));
  const sRatio = snapF.map((f) => f.a.s / f.a.viewS);
  const lifts = snapF.map((f) => f.a.lift);
  const timing = frames[0].fx.timing;
  const accel = steps.length >= 4 && steps[0] > 0 && steps[steps.length - 2] > steps[0] * 2 && steps.slice(0, -1).every((v, i) => !i || v >= steps[i - 1] - 0.05);
  const shrink = sRatio.length >= 3 && sRatio.every((v, i) => !i || v <= sRatio[i - 1] + 1e-6) && sRatio[sRatio.length - 1] < 0.95 && sRatio[sRatio.length - 1] >= timing.sink - 1e-6;
  const shadow = lifts.length >= 3 && lifts[0] > 3 && lifts.every((v, i) => !i || v <= lifts[i - 1] + 1e-6) && lifts[lifts.length - 1] < 1.5;
  const snapDur = first ? first.now - rec.t0 : Infinity;
  // はまった瞬間: 戻りと光が同じ時刻に始まり、カチッ（と続く placed）を同じ時刻に頼んでいる
  const snapLog = vlog.find((e) => e.kind === 'snap');
  const placedLog = vlog.find((e) => e.kind === 'placed' && e.id === id);
  const sameInstant = fl0 && st0 && Math.abs(fl0.t0 - st0.t0) < 1 && snapLog && Math.abs(snapLog.t - fl0.t0) < 1 && placedLog && Math.abs(placedLog.t - fl0.t0) < 1;
  // 沈んだところから元の大きさへ: 最初は SINK 付近、ほんの少しふくらんで（2% 以内）、1.0 に戻る
  const scales = frames.map((f) => f.fx.settles.find((x) => x.id === id)).filter(Boolean).map((x) => x.scale);
  const settleOk = scales.length >= 5 && scales[0] < 0.95 && Math.max(...scales) <= 1.02 && Math.max(...scales) >= 1.0 && Math.abs(scales[scales.length - 1] - 1) < 0.01;
  // 光: はまった瞬間がいちばん強く、だんだん弱まって FLASH_MS で消える
  const alphas = frames.map((f) => f.fx.flashes.find((x) => x.id === id)).filter(Boolean).map((x) => x.alpha);
  const flashOk = alphas.length >= 3 && alphas[0] > 0.7 && alphas.every((v, i) => !i || v <= alphas[i - 1] + 1e-6) && timing.flash <= 400;
  const last = frames[frames.length - 1];
  const gone = !last.a && !last.fx.settles.length && !last.fx.flashes.length;
  const res = { accel, shrink, shadow, snapDur, sameInstant, settleOk, flashOk, gone, steps: steps.map((v) => Math.round(v * 10) / 10), sRatio: sRatio.map(r2), lifts: lifts.map((v) => Math.round(v * 10) / 10), scales: scales.map((v) => Math.round(v * 1000) / 1000), alphas: alphas.map(r2) };
  if (tag) console.log(`       ${tag}: 1フレームの移動 ${res.steps.join('→')}px／大きさ ${res.sRatio.join('→')}／影 ${res.lifts.join('→')}px／戻り ${res.scales.join('→')}／光 ${res.alphas.join('→')}`);
  return res;
}

(async () => {
  const browser = await chromium.launch();

  // ================= A =================
  console.log('\n[A] 音（iPad Safari の再生制限を再現、file://、指で操作）');
  {
    const h = await open(browser, { level: 70, ios: true });
    const st0 = await h.vstate();
    check(st0.files && st0.files.snap === 'snap.mp3' && FILES.snap === 'snap.mp3', 'カチッは audio/snap.mp3（data/voice_files.js の snap）');
    let tray = await h.trayReady();
    // 1県目: 指を離したときに解錠され、はまった瞬間にカチッ → 鳴り終わってから県名
    let p = tray[0];
    await h.touchPlace(p);
    await h.waitIdle();
    await h.page.waitForFunction((f) => window.__plays.some((x) => x.src === f), FILES.placed[p.id], { timeout: 3000 }).catch(() => {});
    let plays = await h.plays();
    let fx = await h.fx();
    let log = await h.vlog();
    let media = await h.media();
    const snapPlay = plays.find((x) => x.src === FILES.snap);
    const placedPlay = plays.find((x) => x.src === FILES.placed[p.id]);
    const snapLog = log.find((e) => e.kind === 'snap'), placedLog = log.find((e) => e.kind === 'placed');
    check(fx.count === 1 && snapLog && snapPlay && snapPlay.allowed && !snapPlay.gesture && media.length === 1,
      `はまった瞬間にカチッ（${FILES.snap}）が鳴る（操作の外のタイミングでも、解錠済みの共有 <audio> 1個で再生）`);
    check(placedPlay && placedLog && placedLog.queued && placedLog.after === 'ended' && placedPlay.t - snapPlay.t >= SNAP_SEC * 1000 * 0.8 && placedPlay.t - snapPlay.t < 900,
      `カチッは切らず、鳴り終わってから県名（placed）が続く（カチッから ${placedPlay && snapPlay ? Math.round(placedPlay.t - snapPlay.t) : '?'}ms 後、${placedLog && placedLog.after}）`);

    // 2県目: カチッが鳴っている間にすぐ次のピースを持つ → hold はカチッの後。待っていた placed はやめる（新しい方を鳴らす）
    tray = await h.trayReady();
    p = tray[0];
    await h.touchPlace(p);
    await h.page.waitForFunction(() => PrefVoice.debug.state().snapping, null, { timeout: 3000 });
    const n1 = (await h.plays()).length;
    tray = await h.api(() => PrefPuzzle.debug.trayPieces().filter((x) => x.state === 'tray' && x.ready));
    const q = tray[0];
    await h.touch('touchStart', [q]);
    await h.touchMoveTo(q, { x: q.x, y: q.y - 40 }, 3);
    media = await h.media();
    const midSnap = media[0].src === FILES.snap && !media[0].paused;
    await h.page.waitForFunction((f) => window.__plays.some((x) => x.src === f), FILES.hold[q.id], { timeout: 3000 }).catch(() => {});
    plays = (await h.plays()).slice(n1);
    log = await h.vlog();
    const pl2 = log.filter((e) => e.kind === 'placed' && e.id === p.id).slice(-1)[0];
    const hd2 = log.filter((e) => e.kind === 'hold' && e.id === q.id).slice(-1)[0];
    check(midSnap && plays.length >= 1 && plays[0].src === FILES.hold[q.id] && hd2 && hd2.queued && pl2 && pl2.dropped && !plays.some((x) => x.src === FILES.placed[p.id]),
      `カチッが鳴っている間に次のピースを持つと、その hold はカチッが鳴り終わってから（${hd2 && hd2.waited}ms 待ち。待っていた placed はやめる）`);
    // 間違えた場所・トレイに戻す・タップではカチッも光もない
    await h.touch('touchMove', [{ x: 300, y: 150 }]);
    const wrong = await h.api((id) => {
      const own = PrefPuzzle.debug.target(id);
      return PrefPuzzle.status().order.filter((x) => x !== id).map((x) => PrefPuzzle.debug.target(x)).filter((o) => o.inMap && o.y > 80 && o.x < 1250)
        .sort((a, b) => Math.hypot(b.x - own.x, b.y - own.y) - Math.hypot(a.x - own.x, a.y - own.y))[0];
    }, q.id);
    await h.touchMoveTo({ x: 300, y: 150 }, { x: wrong.x, y: wrong.y + 28 }, 6);
    await sleep(120);
    const fxBefore = (await h.fx()).count, snapsBefore = (await h.vlog()).filter((e) => e.kind === 'snap').length;
    await h.touch('touchEnd', []);
    await h.waitIdle();
    tray = await h.trayReady();
    const r = tray[0];
    await h.touch('touchStart', [r]);
    await sleep(60);
    await h.touch('touchEnd', []); // タップ（音フック）
    await h.waitIdle();
    await sleep(300);
    log = await h.vlog();
    fx = await h.fx();
    check(fx.count === fxBefore && log.filter((e) => e.kind === 'snap').length === snapsBefore && log.some((e) => e.kind === 'miss') && log.some((e) => e.kind === 'hook'),
      '間違えた場所で離したとき・タップしたときは、カチッも光も出ない（励まし・音フックは今まで通り）');

    // OFF: カチッも鳴らない。動きと光はそのまま
    await h.page.click('#voice-toggle');
    await sleep(100);
    const nOff = (await h.plays()).length;
    tray = await h.trayReady();
    p = tray[0];
    await h.touchPlace(p);
    await h.waitIdle();
    await sleep(600);
    log = await h.vlog();
    fx = await h.fx();
    const offSnap = log.filter((e) => e.kind === 'snap').slice(-1)[0];
    check(!(await h.vstate()).enabled && (await h.plays()).length === nOff && offSnap && offSnap.muted && fx.count === fxBefore + 1 && (await h.media()).every((m) => m.paused),
      '音声ボタンで OFF の間は、はまってもカチッは鳴らない（はまる動きと光は出る）');
    await h.page.click('#voice-toggle');
    await sleep(100);
    tray = await h.trayReady();
    p = tray[0];
    const nOn = (await h.plays()).length;
    await h.touchPlace(p);
    await h.waitIdle();
    await sleep(100);
    plays = (await h.plays()).slice(nOn);
    check((await h.vstate()).enabled && plays.some((x) => x.src === FILES.snap && x.allowed), 'ON に戻すと、またカチッが鳴る');
    check(h.errors.length === 0 && (await h.vstate()).errors === 0, 'ページエラー・読み込みエラーなし');
    await h.context.close();
  }

  // ================= B / C =================
  console.log('\n[B] 吸い込まれる動き・沈んで戻る動き ／ [C] 一瞬の光（時計を止めて1フレームずつ、レベル99・全体表示）');
  {
    const h = await open(browser, { level: 99, clock: true });
    await h.run(1500);
    const p = await h.biggest();
    await h.pause();
    const rec = await recordSnap(h, p);
    const J = judgeSnap(rec, p.id, `${p.id}`);
    check(J.accel && J.snapDur >= 120 && J.snapDur <= 220, `離すと正解位置へだんだん速く吸い込まれる（${Math.round(J.snapDur)}ms、1フレームの移動 ${J.steps.join('→')}px）`);
    check(J.shrink && J.shadow, `吸い込まれながら少し小さく沈み（正解の大きさの ${J.sRatio[J.sRatio.length - 1]} 倍まで）、浮いていた影が消える（${J.lifts.join('→')}px）`);
    check(J.sameInstant, 'はまった瞬間（同じフレーム）に、戻りの動き・光・カチッ（と続く placed）が始まる');
    check(J.settleOk, `沈んだピースが、ほんの少しふくらんで元の大きさへ戻る（${J.scales.join('→')}）`);
    check(J.flashOk, `光ははまった瞬間がいちばん強く、すぐ弱まる（${J.alphas.join('→')}）`);
    check(J.gone, 'はまる動き・光が終わると、何も残らない');
    await h.context.close();
  }
  {
    // 画素: はまった直後とその後を見る。県の内側の点（重心に近いもの）と、そこから右へたどって県の線を越えた外側
    const h = await open(browser, { level: 99, clock: true });
    await h.run(1500);
    const p = await h.biggest();
    // 内側の点: 重心に近い順に、まわりも陸の色（はまる前）の点
    const inner = await h.api((id) => {
      const t = PrefPuzzle.debug.target(id), D = PrefPuzzle.debug;
      const land = (x, y) => { const q = D.mapPixel(x, y); return q[0] === q[1] && q[1] === q[2] && q[0] > 190 && q[0] < 220; };
      return D.prefPoints(id).map((q) => ({ x: Math.round(q.x), y: Math.round(q.y) }))
        .sort((a, b) => Math.hypot(a.x - t.x, a.y - t.y) - Math.hypot(b.x - t.x, b.y - t.y))
        .find((q) => [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].every(([dx, dy]) => land(q.x + dx, q.y + dy)));
    }, p.id);
    const row = (which, y, x0, x1) => h.api(([w, yy, a, b]) => { const o = []; for (let x = a; x < b; x++) o.push(PrefPuzzle.debug[w](x, yy)); return o; }, [which, y, x0, x1]);
    const y = Math.round(inner.y), x0 = Math.round(inner.x), x1 = Math.min(1366, x0 + 400);
    await h.pause();
    await h.mouseHoldOver(p);
    await h.page.mouse.up();
    let fx = await h.fx();
    for (let i = 0; i < 30 && !fx.flashes.length; i++) { await h.run(16); fx = await h.fx(); }
    const flash0 = await h.fxPixel(inner.x, inner.y);
    await h.page.screenshot({ path: path.join(outDir, 'snap-flash.png'), clip: { x: Math.max(0, inner.x - 120), y: Math.max(0, inner.y - 120), width: 240, height: 240 } });
    // ふちの光は少し外へ広がる: 光の途中で、県のふち（はまった色の範囲の端）のすぐ外側が白く光る
    await h.run(64);
    const fxRow = await row('fxPixel', y, x0, x1);
    await h.page.screenshot({ path: path.join(outDir, 'snap-ring.png'), clip: { x: Math.max(0, inner.x - 120), y: Math.max(0, inner.y - 120), width: 240, height: 240 } });
    await h.run(600);
    const isPlaced = (q) => q[1] > q[0] + 60 && q[1] > q[2] + 60; // はまった色（緑）
    const mapRow = await row('mapPixel', y, x0, x1);
    const edge = isPlaced(mapRow[0]) ? mapRow.findIndex((q, i) => i > 0 && !isPlaced(q) && !isPlaced(mapRow[Math.min(i + 3, mapRow.length - 1)])) : -1;
    // 県の線（境界・海岸）の太さを越えた外側の数 px
    let ring = [0, 0, 0, 0];
    if (edge > 0) for (let dx = 2; dx <= 6; dx++) { const q = fxRow[edge + dx]; if (q && q[3] > ring[3]) ring = q; }
    const afterRow = await row('fxPixel', y, x0, x1);
    const after = afterRow[0], afterRing = edge > 0 ? Math.max(...afterRow.slice(edge, edge + 8).map((q) => q[3])) : -1;
    const mp = mapRow[0];
    const lum = (q) => (q[0] + q[1] + q[2]) / 3;
    check(flash0[3] > 200 && lum(flash0) > 175, `はまった瞬間、県が白く光る（#fx の色 ${flash0.join(',')}）`);
    check(edge > 0 && ring[3] > 60 && lum(ring) > 200, `ふちの光が県の線の外まで広がる（線の外側 ${ring.join(',')}）`);
    check(after[3] === 0 && afterRing === 0 && isPlaced(mp), `光が消えると #fx には何も残らず、地図にはまった色の県（${mp.slice(0, 3).join(',')}）`);
    await h.context.close();
  }

  // ================= D =================
  console.log('\n[D] 全モード共通（レベル1・34・67・99 のどれでも同じ。1回分を通して、はまるたびに出る）');
  for (const level of [1, 34, 67, 99]) {
    const h = await open(browser, { level, clock: true });
    await h.run(1500);
    const tray = await h.trayReady();
    const p = tray[0];
    await h.pause();
    const rec = await recordSnap(h, p);
    const J = judgeSnap(rec, p.id, null);
    const zoom = (await h.api(() => PrefPuzzle.debug.levelParams().zoom)) !== null;
    check(J.accel && J.shrink && J.shadow && J.sameInstant && J.settleOk && J.flashOk && J.gone,
      `L${level}${zoom ? '（自動ズームあり）' : ''}: 吸い込まれる・沈んで戻る・光・カチッが同じように出る（${Math.round(J.snapDur)}ms、戻り ${J.scales[0]}→${J.scales[J.scales.length - 1]}、光 ${J.alphas[0]}→）`);
    if (level === 1) await h.page.screenshot({ path: path.join(outDir, 'snap-L1.png') });
    await h.context.close();
  }
  {
    // 1回分を自動ではめる（実際のドロップ処理）: 47県すべてで出る。最後はカチッの後に完成の音
    const h = await open(browser, { level: 1 });
    await h.api(() => PrefPuzzle.autoSolve(0));
    await sleep(1200);
    const fx = await h.fx(), log = await h.vlog(), st = await h.status();
    const snaps = log.filter((e) => e.kind === 'snap');
    check(st.done && st.placed === 47 && fx.count === 47 && snaps.length === 47 && snaps.every((e) => !e.muted),
      `1回分（47県）を通して、はまるたびに必ず戻りの動き・光（${fx.count}回）とカチッ（${snaps.length}回）が出る`);
    const plays = await h.plays();
    const lastSnap = plays.filter((x) => x.src === FILES.snap).slice(-1)[0];
    const comp = log.filter((e) => e.kind === 'complete')[0];
    const compPlay = comp && plays.filter((x) => x.src === comp.file).slice(-1)[0];
    check(lastSnap && compPlay && compPlay.t > lastSnap.t && (!comp.queued || comp.after === 'ended'),
      `最後の1県: カチッの後に完成の音（カチッは切らない、${compPlay && lastSnap ? Math.round(compPlay.t - lastSnap.t) : '?'}ms 後）`);
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  await browser.close();
  console.log(`\nスクリーンショット: ${outDir}`);
  console.log(failures ? `NG: ${failures} 件` : 'OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
