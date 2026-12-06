// はまる感触（BRIEF7 世界版）の E2E テスト（Playwright + Chromium、file://）。
// 都道府県版 pref-puzzle/tools/e2e-snap.cjs と同じ観点に、世界版の差分（複数ポリゴンの国・地図の反対の端に分かれた部分・
// 最低サイズ化で拡大した国）を足した。
//
//   node tools/e2e-snap.cjs [スクリーンショットの出力先]
//
// 時計: ページの時計は止めない（実時間）。動きと光は、game.js が描いたフレームごとに残す記録（WorldPuzzle.debug.snapTrace:
//   描いた時刻・吸い込まれる途中の位置と沈んだ比と影・戻りの大きさ・光の強さ、debug.traceSnap で指定した点と横1列の #fx の画素）で
//   確かめる。描画の遅い環境（ソフトウェア描画）でフレームの間隔が空いても、記録は実際に描いた中身なので判定の基準は変わらない
//   （時計を止める方法は e2e-icon.cjs で NG を増やしたので使わない）。
//
//   A. 音（iPad Safari の再生制限を再現、指で操作、レベル40）
//      - はまった瞬間にカチッ（audio/snap.mp3）を、声と同じ1個の <audio> で、声より小さい音量（WorldVoice の snapVolume）で鳴らす
//      - カチッは途中で切らない。placed はカチッが鳴り終わってから音量 1 で。すぐ次のピースを持ったときの hold も待ち、待っていた placed はやめる
//      - 間違えた場所で離したとき・タップしたときは、カチッも光も出ない
//      - 音声 OFF の間はカチッも鳴らない（吸い込まれる動き・戻り・光は出る）。ON に戻すとまた鳴る
//   B. 動きと光（レベル50: 自動ズーム・ヒントの光なし、マウス、トレイでいちばん大きく見える国）
//      - 離すと正解位置へだんだん速く吸い込まれ、少し小さく沈み、浮いていた影が消える（0.17秒）
//      - はまった瞬間（同じフレーム）に、戻り・光・カチッ（と placed の要求）が始まる
//      - 沈んだピースがほんの少しふくらんで元の大きさへ戻る。光ははまった瞬間がいちばん強く、すぐ弱まり 0.4秒以内に消える
//      - 画素: はまった瞬間に国が白く光る、ふちの光が国の線の外まで広がる、消えると #fx に何も残らず地図ははまった色
//   C. 世界版の差分（レベル40 の固定順、マウス）
//      - 複数ポリゴンの国（ロシア・アメリカ・インドネシア）: はまった瞬間、全ポリゴン（地図の反対の端に分かれた部分も）が同じフレームで
//        白く光る。戻りの途中（元の大きさ以上に戻って、まだ薄れていない間）は、全ポリゴンにピースが描かれている
//      - 最低サイズ化で拡大した国（韓国）: 光と戻りは拡大後の表示の形の幅で出る（実寸の形に戻らない）
//   D. 全モード共通: レベル1（自動ズームあり）・34・67・99 で同じ動き・光・音。1回分（40か国）を通して、はまるたびに必ず出る。
//      最後の国はカチッの後に完成の音（カチッは切らない）
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const URL_ = pathToFileURL(path.join(ROOT, 'index.html')).href;
const outDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'world-puzzle-snap-'));
fs.mkdirSync(outDir, { recursive: true });
const FILES = (() => {
  const text = fs.readFileSync(path.join(ROOT, 'data', 'voice_files.js'), 'utf8');
  return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
})();
const SNAP = 'snap.mp3';
const KEY = 'world-puzzle-level';
const NAME = {};
JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'world_countries_simplified.geojson'), 'utf8')).features.forEach((f) => {
  const p = f.properties;
  if (p.is_target === true) NAME[p.order] = p.name_ja;
});

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg);
  else { failures++; console.log('  NG   ' + msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
const lum = (q) => (q[0] + q[1] + q[2]) / 3;
// #fx の画素: 白く光っている／ピース（緑）が不透明に描かれている
const isWhite = (q) => !!q && q[3] > 200 && lum(q) > 175;
const isPiece = (q) => !!q && q[3] >= 250 && q[1] > q[0] + 20 && q[1] > q[2] + 20;
// 地図の画素: はまった色（緑 #52ab17）
const isPlacedRGB = (q) => !!q && q[1] > q[0] + 60 && q[1] > q[2] + 60;
// 横1列 row の中で、位置 i を含み cond を満たす連続区間の長さ[px]
function runAt(row, i, cond) {
  if (!row || !cond(row[i])) return 0;
  let a = i, b = i;
  while (a > 0 && cond(row[a - 1])) a--;
  while (b < row.length - 1 && cond(row[b + 1])) b++;
  return b - a + 1;
}

// --- ページに仕込む計測と iPad Safari の再生制限の再現（tools/e2e-voice.cjs と同じ。vol = 鳴らすときの音量） ---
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
    window.__plays.push({ src: name, allowed: true, gesture, t: performance.now(), vol: this.volume });
    return play.apply(this, arguments);
  };
  window.__mediaState = () => window.__media.map((m) => ({ src: (m.src || '').startsWith('data:') ? 'silent' : (m.src || '').split('/').pop(), paused: m.paused, time: m.currentTime, ended: m.ended, vol: m.volume }));
}

async function open(browser, { level = 50, ios = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 1024 }, deviceScaleFactor: 1, hasTouch: true });
  await context.addInitScript(([k, v]) => { localStorage.setItem(k, String(v)); }, [KEY, level]);
  await context.addInitScript(instrument, { ios });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL_);
  await page.evaluate(() => WorldPuzzle.ready);
  // お助けアイコン（BRIEF5R）は #hint の層で #fx とは別だが、提示のタイマーで描画の間隔が乱れないように止めておく
  await page.evaluate(() => WorldPuzzle.debug.autoHints(false));
  const cdp = await context.newCDPSession(page);
  const api = (fn, arg) => page.evaluate(fn, arg);
  const h = {
    page, context, errors, api, level,
    status: () => api(() => WorldPuzzle.status()),
    target: (o) => api((i) => WorldPuzzle.debug.target(i), o),
    fx: () => api(() => WorldPuzzle.debug.snapFx()),
    trace: () => api(() => WorldPuzzle.debug.snapTrace()),
    vlog: () => api(() => WorldVoice.debug.log().filter((e) => !/^unlock/.test(e.kind))),
    vstate: () => api(() => WorldVoice.debug.state()),
    plays: () => api(() => window.__plays),
    media: () => api(() => window.__mediaState()),
    async waitIdle() { await page.waitForFunction(() => WorldPuzzle.debug.isIdle(), null, { timeout: 8000 }); await sleep(30); },
    async settled() { await page.waitForFunction(() => WorldPuzzle.debug.isIdle() && !WorldPuzzle.debug.viewAnimating(), null, { timeout: 8000 }); await sleep(80); },
    async trayReady() {
      await page.waitForFunction(() => WorldPuzzle.debug.isIdle() && WorldPuzzle.debug.trayPieces().every((p) => p.state !== 'tray' || p.ready), null, { timeout: 8000 });
      return (await api(() => WorldPuzzle.debug.trayPieces())).filter((p) => p.state === 'tray');
    },
    // はまる動き・戻り・光が終わる（記録が閉じる）まで待って、記録を返す
    async traceDone() {
      await page.waitForFunction(() => {
        const f = WorldPuzzle.debug.snapFx(), a = WorldPuzzle.debug.held();
        return !(a && a.phase === 'snap') && !f.settles.length && !f.flashes.length;
      }, null, { timeout: 5000 }).catch(() => {});
      await sleep(50);
      return h.trace();
    },
    touch: (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i + 1 })) }),
    async touchMoveTo(from, to, steps = 8) {
      for (let i = 1; i <= steps; i++) { await h.touch('touchMove', [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }]); await sleep(16); }
    },
    // 指で持って動かし始め（ドラッグ）、ピースの中心が to（省略時は正解位置）に来る所で離す
    async touchPlace(piece, to) {
      await h.touch('touchStart', [piece]);
      await sleep(30);
      const at = { x: piece.x, y: piece.y - 40 };
      await h.touchMoveTo(piece, at, 4);
      await page.waitForFunction(() => !WorldPuzzle.debug.viewAnimating(), null, { timeout: 4000 }).catch(() => {});
      const t = to || (await h.target(piece.order));
      const f = await api(([x, y]) => WorldPuzzle.debug.fingerFor(x, y), [t.x, t.y]);
      if (!f) throw new Error('ピースを持てていない');
      await h.touchMoveTo(at, f, 10);
      await sleep(170);
      await h.touch('touchEnd', []);
    },
    // マウスで持って、ピースの中心が正解位置から「はまる範囲 × frac」だけずれた所まで運び、まだ離さない
    // （吸い込まれる動きが見えるように。自動ズーム（レベル1）は寄り終わってから最後の位置を決める）
    async mouseHoldNear(piece, frac) {
      await page.mouse.move(piece.x, piece.y);
      await page.mouse.down();
      await page.mouse.move(piece.x, piece.y - 40, { steps: 4 }); // ドラッグの始まり（BRIEF4）
      await page.waitForFunction(() => !WorldPuzzle.debug.viewAnimating(), null, { timeout: 4000 }).catch(() => {});
      const t = await h.target(piece.order);
      const off = Math.max(2, t.tolPx * frac);
      const to = { x: t.x + off * 0.8, y: t.y + off * 0.6 };
      for (let i = 0; i < 2; i++) {
        // 地図への近さでピースの倍率とずれが変わるので、2回合わせる
        const f = await api(([x, y]) => WorldPuzzle.debug.fingerFor(x, y), [to.x, to.y]);
        if (!f) throw new Error('ピースを持てていない');
        await page.mouse.move(f.x, f.y, { steps: i ? 2 : 10 });
        await sleep(i ? 120 : 60);
      }
      return { t, to, off };
    }
  };
  return h;
}

// マウスで運んで離し、光が消えるまでの記録を返す。probe(at): 離す直前に #fx の画素を読む点・横1列（{ points, rows }）を返す関数
async function placeTraced(h, piece, { frac = 0.5, probe = null } = {}) {
  const at = await h.mouseHoldNear(piece, frac);
  const spec = probe ? await probe(at) : null;
  await h.api((s) => WorldPuzzle.debug.traceSnap(s), spec);
  const n0 = (await h.vlog()).length;
  await h.page.mouse.up();
  const T = await h.traceDone();
  await h.api(() => WorldPuzzle.debug.traceSnap(null));
  const vlog = (await h.vlog()).slice(n0);
  return { T, vlog, spec, at };
}

// 記録（debug.snapTrace）から、吸い込まれる動き・沈む・影・同じ瞬間・戻り・光・消える を確かめる。
// expectPlaced: placed の声を頼むはず（最後の国以外）
const KEYS = ['accel', 'durOk', 'shrink', 'shadow', 'sameInstant', 'settleOk', 'flashOk', 'goneOk'];
function judge(T, vlog, timing, expectPlaced) {
  const J = { ok: false, snapDur: NaN, speeds: [], arrive: null, sinks: [], lifts: [], scales: [], alphas: [] };
  KEYS.forEach((k) => { J[k] = false; });
  if (!T || !T.placed) return J;
  const fr = T.frames;
  const snapF = fr.filter((f) => f.active), sF = fr.filter((f) => f.settle), fF = fr.filter((f) => f.flash);
  const first = fr.find((f) => f.settle || f.flash);
  // 吸い込まれる: 離した位置 → 描いた各フレーム（吸い込まれる途中）の区間ごとの速さ[px/ms] がだんだん大きくなり、正解位置に着くまで遅くならない（0.17秒）。
  // 最後の途中のフレーム → はまったフレーム の区間（到達区間）は、区間の途中で正解位置に着き（離してから timing.snap 後）、残りは止まっているので、
  // 区間の平均の速さはフレームの切れ目と着く時刻のずれの分だけ必ず下がる（2026-12-06 の実測: ロシア 0.077→…→0.407→0.093px/ms）。
  // そこで到達区間は単調増加の列から外し、代わりに「最後の途中のフレームから着く時刻（離してから timing.snap）までの速さ」が
  // その前の区間より遅くない（着く直前に減速しない）ことを確かめる。着く時刻より後に途中のフレームが描かれていたら NG（timing.snap で着いていない）
  const pts = [{ t: T.released.t, x: T.released.x, y: T.released.y }].concat(snapF.map((f) => ({ t: f.t, x: f.active.x, y: f.active.y })));
  for (let i = 1; i < pts.length; i++) {
    const dt = pts[i].t - pts[i - 1].t;
    if (dt > 0.5) J.speeds.push(Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) / dt);
  }
  const dist = Math.hypot(T.placed.x - T.released.x, T.placed.y - T.released.y);
  J.snapDur = T.placed.t - T.released.t;
  const lastPt = pts[pts.length - 1], rest = Math.hypot(T.placed.x - lastPt.x, T.placed.y - lastPt.y);
  const moveMs = T.released.t + timing.snap - lastPt.t; // 最後の途中のフレームから着く時刻まで
  J.arrive = { rest, moveMs, afterMs: T.placed.t - (T.released.t + timing.snap), v: rest / (T.placed.t - lastPt.t), vMove: moveMs > 0.5 ? rest / moveMs : NaN };
  const vPrev = J.speeds[J.speeds.length - 1];
  // 着く時刻まで 0.5ms 以下なら、残りの距離は他の区間と同じく短すぎて速さを測らない（途中の区間の dt > 0.5 と同じ扱い）
  const tailOk = moveMs > 0.5 ? J.arrive.vMove >= vPrev * 0.97 : moveMs > -0.001;
  J.accel = J.speeds.length >= 2 && dist > 3 && J.speeds.every((v, i) => !i || v >= J.speeds[i - 1] * 0.97) && J.speeds[J.speeds.length - 1] >= J.speeds[0] * 1.5 && tailOk;
  J.durOk = J.snapDur >= timing.snap - 1 && J.snapDur <= timing.snap + 150;
  // 沈む: ピース全体の大きさの比が 1 から T.sink（SINK〜1）へ小さくなっていく
  J.sinks = snapF.map((f) => f.active.sink);
  J.shrink = T.sink < 1 && T.sink >= timing.sink - 1e-9 && J.sinks.length >= 1 &&
    J.sinks.every((v, i) => v <= 1 + 1e-9 && v >= T.sink - 1e-9 && (!i || v <= J.sinks[i - 1] + 1e-9));
  // 影: 持っている間の影のずれ（timing.lift）から、吸い込まれる間に 0 へ
  J.lifts = snapF.map((f) => f.active.lift);
  J.shadow = J.lifts.length >= 1 && J.lifts.every((v, i) => v <= timing.lift + 1e-9 && (!i || v <= J.lifts[i - 1] + 1e-9)) &&
    snapF.every((f) => Math.abs(f.active.lift - timing.lift * (1 - f.active.k)) < 0.01);
  // はまった瞬間: 戻りと光がはまったフレームで始まり（どちらも k = 0）、カチッ（と placed）をそのフレームの中で頼んでいる
  const snapLog = vlog.filter((e) => e.kind === 'snap').slice(-1)[0];
  const placedLog = vlog.filter((e) => e.kind === 'placed' && e.id === T.order).slice(-1)[0];
  const inFrame = (e) => !!e && e.t >= T.placed.t - 0.001 && e.t <= T.drawnAt + 0.001;
  J.sameInstant = !!first && first.t === T.placed.t && !!first.settle && !!first.flash && first.settle.t0 === T.placed.t && first.flash.t0 === T.placed.t &&
    first.settle.k === 0 && first.flash.k === 0 && inFrame(snapLog) && (expectPlaced ? inFrame(placedLog) : !placedLog);
  // 戻り: 沈んだ大きさ（T.sink）から始まり、元の大きさ（1）まで戻る。ふくらみすぎない（行き過ぎは沈んだ分の約 10%）
  J.scales = sF.map((f) => f.settle.scale);
  const peak = J.scales.length ? Math.max(...J.scales) : 0;
  J.settleOk = J.scales.length >= 2 && Math.abs(J.scales[0] - T.sink) < 1e-9 && peak >= 1 - 1e-9 && peak <= 1 + 0.1 * (1 - T.sink) + 1e-5;
  // 光: はまった瞬間がいちばん強く、だんだん弱まる。ふちの光は外へ広がる。0.4秒以下
  J.alphas = fF.map((f) => f.flash.alpha);
  const rings = fF.map((f) => f.flash.ring);
  J.flashOk = J.alphas.length >= 2 && J.alphas[0] >= 0.8 && J.alphas.every((v, i) => !i || v <= J.alphas[i - 1] + 1e-9) &&
    rings.every((v, i) => !i || v >= rings[i - 1] - 1e-9) && timing.flash <= 400;
  // 消える: 光の時間が過ぎたフレームで、はまる感触の描画は終わる
  J.goneOk = T.ended > 0 && T.ended - T.placed.t >= timing.flash - 1 && T.ended - T.placed.t <= timing.flash + 250;
  J.ok = KEYS.every((k) => J[k]);
  return J;
}
// 到達区間の内訳（判定の単調増加の列には入れない）: 区間の平均の速さ・着くまでの時間と速さ・着いてからはまったフレームまで止まっていた時間
const r1 = (v) => Math.round(v * 10) / 10;
const arriveDesc = (A) => A ? `（到達区間 ${r3(A.v)}: 着くまで ${r1(A.moveMs)}ms で ${Number.isNaN(A.vMove) ? '測らない' : r3(A.vMove)}・着いた後 ${r1(A.afterMs)}ms）` : '';
const desc = (J) => `${Math.round(J.snapDur)}ms・速さ ${J.speeds.map(r3).join('→')}px/ms${arriveDesc(J.arrive)}・沈む比 ${J.sinks.map(r3).join('→')}・影 ${J.lifts.map((v) => Math.round(v * 10) / 10).join('→')}px・` +
  `戻り ${J.scales.map(r3).join('→')}・光 ${J.alphas.map(r2).join('→')}` + (J.ok ? '' : `／NG の観点: ${KEYS.filter((k) => !J[k]).join(',')}`);

(async () => {
  const browser = await chromium.launch();

  // ================= A =================
  console.log('\n[A] 音（iPad Safari の再生制限を再現、file://、指で操作、レベル40）');
  {
    // カチッの長さ（別のページで読む。計測を仕込んだページで <audio> を増やさないように）
    const probe = await browser.newPage();
    await probe.goto(URL_);
    const snapSec = await probe.evaluate(() => new Promise((res) => {
      const a = new Audio();
      a.preload = 'metadata';
      a.onloadedmetadata = () => res(a.duration);
      a.onerror = () => res(-1);
      a.src = 'audio/snap.mp3';
    }));
    await probe.close();
    const h = await open(browser, { level: 40, ios: true });
    const st0 = await h.vstate();
    check(st0.files && st0.files.snap === SNAP && fs.existsSync(path.join(ROOT, 'audio', SNAP)) && snapSec > 0.1 && snapSec < 0.6 && st0.snapVolume > 0 && st0.snapVolume < 1,
      `カチッは audio/${SNAP}（約 ${r2(snapSec)} 秒）、音量 ${st0.snapVolume}（声は 1）`);

    // 1か国目: 指を離したときに解錠され、はまった瞬間にカチッ → 鳴り終わってから placed
    let tray = await h.trayReady();
    let p = tray[0];
    await h.touchPlace(p);
    await h.waitIdle();
    await h.page.waitForFunction((f) => window.__plays.some((x) => x.src === f), FILES.placed[p.order], { timeout: 3000 }).catch(() => {});
    let plays = await h.plays(), log = await h.vlog(), media = await h.media(), fx = await h.fx();
    const snapPlay = plays.find((x) => x.src === SNAP), placedPlay = plays.find((x) => x.src === FILES.placed[p.order]);
    const snapLog = log.find((e) => e.kind === 'snap'), placedLog = log.find((e) => e.kind === 'placed' && e.id === p.order);
    check(fx.count === 1 && snapLog && !snapLog.muted && snapPlay && snapPlay.allowed && !snapPlay.gesture && media.length === 1 && snapPlay.vol === st0.snapVolume,
      `${NAME[p.order]}: はまった瞬間にカチッが鳴る（操作の外のタイミングでも、解錠済みの共有 <audio> 1個で。音量 ${snapPlay ? snapPlay.vol : '?'}）`);
    const gap = placedPlay && snapPlay ? placedPlay.t - snapPlay.t : NaN;
    check(placedPlay && placedLog && placedLog.queued && placedLog.after === 'ended' && gap >= snapSec * 1000 * 0.8 && gap < st0.snapMaxMs + 100 && placedPlay.vol === 1,
      `カチッは切らず、鳴り終わってから placed（${FILES.placed[p.order]}）を音量 1 で鳴らす（カチッから ${Math.round(gap)}ms 後、${placedLog && placedLog.after}）`);

    // 2か国目: カチッが鳴っている間にすぐ次のピースを持つ → hold はカチッの後。待っていた placed はやめる（新しい方を鳴らす）
    tray = await h.trayReady();
    p = tray[0];
    await h.touchPlace(p);
    await h.page.waitForFunction(() => WorldVoice.debug.state().snapping, null, { timeout: 3000 }).catch(() => {});
    const n1 = (await h.plays()).length;
    const q = (await h.api(() => WorldPuzzle.debug.trayPieces())).find((x) => x.state === 'tray' && x.ready);
    const qAt = { x: q.x, y: q.y - 40 };
    await h.touch('touchStart', [q]);
    await h.touchMoveTo(q, qAt, 3);
    media = await h.media();
    const midSnap = media.length === 1 && media[0].src === SNAP && !media[0].paused;
    await h.page.waitForFunction((f) => window.__plays.some((x) => x.src === f), FILES.hold[q.order], { timeout: 3000 }).catch(() => {});
    plays = (await h.plays()).slice(n1);
    log = await h.vlog();
    const pl2 = log.filter((e) => e.kind === 'placed' && e.id === p.order).slice(-1)[0];
    const hd2 = log.filter((e) => e.kind === 'hold' && e.id === q.order).slice(-1)[0];
    check(midSnap && plays.length >= 1 && plays[0].src === FILES.hold[q.order] && hd2 && hd2.queued && hd2.after === 'ended' && pl2 && pl2.dropped &&
      !plays.some((x) => x.src === FILES.placed[p.order]),
      `カチッが鳴っている間に次のピース（${NAME[q.order]}）を持つと、その hold はカチッが鳴り終わってから（${hd2 && hd2.waited}ms 待ち。待っていた placed はやめる）`);

    // そのまま違う場所（いちばん遠い国の正解位置）で離す → 励まし。続けてタップ → 音フック。どちらもカチッも光も出ない
    const wrong = await h.api((o) => {
      const L = WorldPuzzle.debug.layout(), own = WorldPuzzle.debug.target(o);
      return WorldPuzzle.status().order.filter((x) => x !== o).map((x) => WorldPuzzle.debug.target(x))
        .filter((t) => t.inMap && t.x > 60 && t.x < L.W - 60 && t.y > 80 && t.y < L.mapH - 60)
        .sort((a, b) => Math.hypot(b.x - own.x, b.y - own.y) - Math.hypot(a.x - own.x, a.y - own.y))[0];
    }, q.order);
    const fw = await h.api(([x, y]) => WorldPuzzle.debug.fingerFor(x, y), [wrong.x, wrong.y]);
    await h.touchMoveTo(qAt, fw || qAt, 8);
    await sleep(150);
    const countBefore = (await h.fx()).count, snapsBefore = (await h.vlog()).filter((e) => e.kind === 'snap').length;
    await h.touch('touchEnd', []);
    await h.waitIdle();
    tray = await h.trayReady();
    const r = tray[0];
    await h.touch('touchStart', [r]);
    await sleep(60);
    await h.touch('touchEnd', []);
    await h.waitIdle();
    await sleep(300);
    log = await h.vlog();
    fx = await h.fx();
    check(fx.count === countBefore && log.filter((e) => e.kind === 'snap').length === snapsBefore && log.some((e) => e.kind === 'miss') && log.some((e) => e.kind === 'hook'),
      '間違えた場所で離したとき・タップしたときは、カチッも光も出ない（励まし・音フックは今まで通り）');

    // OFF: カチッも鳴らない。吸い込まれる動き・戻り・光はそのまま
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
    const T = await h.trace();
    const offSnap = log.filter((e) => e.kind === 'snap').slice(-1)[0];
    check(!(await h.vstate()).enabled && (await h.plays()).length === nOff && offSnap && offSnap.muted && fx.count === countBefore + 1 &&
      T && T.order === p.order && T.frames.some((f) => f.active) && T.frames.some((f) => f.settle) && T.frames.some((f) => f.flash) && (await h.media()).every((m) => m.paused),
      '音声ボタンで OFF の間は、はまってもカチッは鳴らない（吸い込まれる動き・戻り・光は出る）');
    await h.page.click('#voice-toggle');
    await sleep(100);
    tray = await h.trayReady();
    p = tray[0];
    const nOn = (await h.plays()).length;
    await h.touchPlace(p);
    await h.waitIdle();
    await sleep(100);
    plays = (await h.plays()).slice(nOn);
    check((await h.vstate()).enabled && plays.some((x) => x.src === SNAP && x.allowed), 'ON に戻すと、またカチッが鳴る');
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  // ================= B =================
  console.log('\n[B] 吸い込まれる動き・沈んで戻る動き・一瞬の光（レベル50・全体表示、マウス）');
  {
    const h = await open(browser, { level: 50 });
    const timing = (await h.fx()).timing;
    const tray = await h.trayReady();
    const sizes = await h.api((list) => list.map((o) => WorldPuzzle.debug.target(o).sizePx), tray.map((x) => x.order));
    const p = tray[sizes.indexOf(Math.max(...sizes))];
    const info = await h.target(p.order);
    const L = await h.api(() => WorldPuzzle.debug.layout());
    const inner = await h.api((i) => WorldPuzzle.debug.insidePoint(i), info.iso);
    const y = Math.round(inner.y), x0 = Math.round(inner.x), x1 = Math.min(L.W, x0 + 700);
    const { T, vlog } = await placeTraced(h, p, { frac: 0.5, probe: async () => ({ points: [[x0, y]], rows: [{ x0, x1, y }] }) });
    const J = judge(T, vlog, timing, true);
    console.log(`       ${NAME[p.order]}（沈む比 ${T ? r3(T.sink) : '?'}、記録 ${T ? T.frames.length : 0} フレーム）: ${desc(J)}`);
    check(J.accel && J.durOk, `離すと正解位置へだんだん速く吸い込まれる（${Math.round(J.snapDur)}ms、区間ごとの速さ ${J.speeds.map(r3).join('→')}px/ms${arriveDesc(J.arrive)}）`);
    check(J.shrink && J.shadow, `吸い込まれながら、ピース全体が少し小さく沈み（${T ? r3(T.sink) : '?'} 倍まで）、浮いていた影が消える（${J.lifts.map((v) => Math.round(v * 10) / 10).join('→')}px）`);
    check(J.sameInstant, 'はまった瞬間（同じフレーム）に、戻りの動き・光・カチッ（と placed の要求）が始まる');
    check(J.settleOk, `沈んだピースが、ほんの少しふくらんで元の大きさへ戻る（${J.scales.map(r3).join('→')}）`);
    check(J.flashOk, `光ははまった瞬間がいちばん強く、すぐ弱まる（${J.alphas.map(r2).join('→')}、${timing.flash}ms）`);
    check(J.goneOk, `光の時間（${timing.flash}ms）が過ぎると、はまる感触の描画は終わる（${T && T.placed ? Math.round(T.ended - T.placed.t) : '?'}ms で終了）`);
    // 画素: はまった瞬間・ふちの光・消えた後
    await h.settled();
    const mapRow = await h.api(([a, b, yy]) => { const o = []; for (let x = a; x < b; x++) o.push(WorldPuzzle.debug.mapPixel(x, yy)); return o; }, [x0, x1, y]);
    const edge = isPlacedRGB(mapRow[0]) ? mapRow.findIndex((q, i) => i > 0 && !isPlacedRGB(q) && !isPlacedRGB(mapRow[Math.min(i + 3, mapRow.length - 1)])) : -1;
    const pxF = T ? T.frames.filter((f) => f.px) : [];
    const flash0 = pxF[0] ? pxF[0].px.points[0] : null;
    // ふちの光: 光の始め（k 0.08〜0.3。戻りのふくらみがまだ小さい間）に、国の線の 2〜5px 外側が白く光る
    let ring = [0, 0, 0, 0];
    if (edge > 0) {
      pxF.filter((f) => f.flash && f.flash.k >= 0.08 && f.flash.k <= 0.3).forEach((f) => {
        for (let dx = 2; dx <= 5; dx++) { const q = f.px.rows[0][edge + dx]; if (q && q[3] > ring[3]) ring = q; }
      });
    }
    const after = await h.api(([a, b, yy]) => { const o = []; for (let x = a; x < b; x++) o.push(WorldPuzzle.debug.fxPixel(x, yy)[3]); return o; }, [x0, x1, y]);
    check(isWhite(flash0), `はまった瞬間（記録の最初のフレーム）、国が白く光る（#fx の色 ${flash0 ? flash0.join(',') : '-'}）`);
    check(edge > 0 && ring[3] > 60 && lum(ring) > 190, `ふちの光が国の線の外まで広がる（線の外 2〜5px: ${ring.join(',')}${edge > 0 ? '' : '、国のふちが見つからない'}）`);
    check(after.every((a) => a === 0) && isPlacedRGB(mapRow[0]), `光が消えると #fx には何も残らず、地図ははまった色（${mapRow[0] ? mapRow[0].join(',') : '-'}）`);
    // 目で見る用: もう1か国はめて、光っている途中の画面を残す（判定には使わない）
    const tray2 = await h.trayReady();
    if (tray2.length) {
      await h.mouseHoldNear(tray2[0], 0.5);
      await h.page.mouse.up();
      await sleep(timing.snap + 40);
      await h.page.screenshot({ path: path.join(outDir, 'snap-flash.png') });
    }
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  // ================= C =================
  console.log('\n[C] 世界版の差分（レベル40 の固定順、マウス）: 複数ポリゴンの国・地図の反対の端に分かれた部分・最低サイズ化で拡大した国');
  {
    const h = await open(browser, { level: 40 });
    const timing = (await h.fx()).timing;
    // ロシア（チュクチが左端）・アメリカ（アラスカ・ハワイ、アリューシャン西部が右端）・インドネシア（多くの島）・韓国（最低サイズ化で拡大）
    for (const order of [1, 3, 11, 35]) {
      const st = await h.status();
      if (st.placed < order - 1) await h.api((n) => WorldPuzzle.autoSolve(0, n), order - 1); // その国がトレイに出るまで前の国をはめる
      const tray = await h.trayReady();
      const p = tray.find((x) => x.order === order);
      if (!p) { check(false, `${NAME[order]}がトレイに出ない`); continue; }
      const info = await h.target(order);
      // 各ポリゴンの内側の点（地図の部分に見えているもの。大きい順に40か所まで）
      const parts = (await h.api((o) => WorldPuzzle.debug.partPoints(o), order)).filter((q) => q.inMap).sort((a, b) => b.area - a.area).slice(0, 40);
      const main = parts[0];
      const row = info.mag > 1 ? { x0: Math.round(main.x) - 80, x1: Math.round(main.x) + 80, y: Math.round(main.y) } : null;
      const { T, vlog } = await placeTraced(h, p, { frac: 0.5, probe: async () => ({ points: parts.map((q) => [q.x, q.y]), rows: row ? [row] : [] }) });
      const J = judge(T, vlog, timing, true);
      const pxF = T ? T.frames.filter((f) => f.px) : [];
      const f0 = pxF[0];
      const wrapped = parts.filter((q) => q.wrapped);
      // 全ポリゴンが、はまった瞬間（同じフレーム）に白く光る
      const dark = f0 ? parts.filter((q, i) => !isWhite(f0.px.points[i])) : parts;
      check(J.sameInstant && f0 && dark.length === 0,
        `${NAME[order]}: はまった瞬間、全ポリゴン ${parts.length} か所（地図の反対の端に分かれた部分 ${wrapped.length}）が同じフレームで白く光る` +
        (dark.length ? `（光らない ${dark.length} か所: ${dark.slice(0, 5).map((q) => `#${q.part}${q.wrapped ? '(分)' : ''}@${Math.round(q.x)},${Math.round(q.y)}`).join(' ')}）` : ''));
      // 戻りの途中（元の大きさ以上に戻って、まだ薄れていない間: 戻りの k 0.38〜0.69）は、全ポリゴンにピースが描かれている
      const mid = pxF.filter((f) => f.settle && f.settle.k >= 0.38 && f.settle.k <= 0.69);
      const big = parts.map((q, i) => ({ q, i })).filter((o) => o.q.wPx >= 8);
      const missing = big.filter((o) => !mid.some((f) => isPiece(f.px.points[o.i])));
      check(mid.length > 0 && big.length > 0 && missing.length === 0,
        `${NAME[order]}: 戻りの途中、ピースが全ポリゴン（幅 8px 以上の ${big.length} か所${big.some((o) => o.q.wrapped) ? '、分かれた部分を含む' : ''}）に描かれ、1つとして戻る` +
        `（戻りの途中のフレーム ${mid.length}${missing.length ? `、描かれていない ${missing.map((o) => '#' + o.q.part).join(' ')}` : ''}）`);
      check(J.ok, `${NAME[order]}: 吸い込まれる・沈む・影・同じ瞬間のカチッ・戻り・光（${desc(J)}）`);
      if (row) {
        // 最低サイズ化した国: 中心を通る横1列で、地図の型（はまった色）の幅と、光・戻りのピースの幅をくらべる
        await h.settled();
        const mapRow = await h.api(([a, b, yy]) => { const o = []; for (let x = a; x < b; x++) o.push(WorldPuzzle.debug.mapPixel(x, yy)); return o; }, [row.x0, row.x1, row.y]);
        const c = Math.round(main.x) - row.x0;
        const green = runAt(mapRow, c, isPlacedRGB);
        const flashRun = f0 ? runAt(f0.px.rows[0], c, (qq) => !!qq && qq[3] > 200) : 0;
        const pieceRun = Math.max(0, ...mid.map((f) => runAt(f.px.rows[0], c, isPiece)));
        check(green >= 12 && flashRun >= green * 0.9 && flashRun <= green + 16 && pieceRun >= green * 0.85,
          `${NAME[order]}（最低サイズ化 ×${r2(info.mag)}）: 光と戻りは拡大後の表示の形のまま（中心を通る横の幅: 地図の型 ${green}px・光 ${flashRun}px・戻りのピース ${pieceRun}px。` +
          `実寸の形なら約 ${Math.round(green / info.mag)}px）`);
      }
    }
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  // ================= D =================
  console.log('\n[D] 全モード共通（レベル1・34・67・99 のどれでも同じ。1回分を通して、はまるたびに出る）');
  for (const level of [1, 34, 67, 99]) {
    const h = await open(browser, { level });
    const timing = (await h.fx()).timing;
    const tray = await h.trayReady();
    const p = tray[0];
    const zoom = (await h.api(() => WorldPuzzle.debug.levelParams().zoom)) !== null;
    const { T, vlog } = await placeTraced(h, p, { frac: 0.5 });
    const J = judge(T, vlog, timing, true);
    check(J.ok, `L${level}${zoom ? '（自動ズームあり）' : ''}: ${NAME[p.order]}で 吸い込まれる・沈む・影・同じ瞬間のカチッ・戻り・光 が同じように出る（${desc(J)}）`);
    check(h.errors.length === 0, `L${level}: ページエラーなし`);
    await h.context.close();
  }
  {
    // 1回分を自動ではめる（実際のドロップ処理）: 40か国すべてで出る。最後はカチッの後に完成の音
    const h = await open(browser, { level: 1 });
    await h.page.mouse.click(683, 200); // ユーザー操作（音の自動再生の制限を外す。地図の上を押して離すだけなので何も動かない）
    await sleep(100);
    const n0 = (await h.vlog()).length;
    await h.api(() => WorldPuzzle.autoSolve(0));
    await h.page.waitForFunction(() => window.__plays.some((x) => /^complete_/.test(x.src)), null, { timeout: 5000 }).catch(() => {});
    await sleep(300);
    const fx = await h.fx(), log = (await h.vlog()).slice(n0), st = await h.status(), plays = await h.plays();
    const snaps = log.filter((e) => e.kind === 'snap');
    check(st.done && st.placed === 40 && fx.count === 40 && snaps.length === 40 && snaps.every((e) => !e.muted),
      `1回分（40か国）を通して、はまるたびに必ず戻りの動き・光（${fx.count} 回）とカチッ（${snaps.length} 回）が出る`);
    const lastSnap = plays.filter((x) => x.src === SNAP).slice(-1)[0];
    const comp = log.filter((e) => e.kind === 'complete')[0];
    const compPlay = comp && plays.filter((x) => x.src === comp.file).slice(-1)[0];
    check(lastSnap && compPlay && compPlay.t > lastSnap.t && (!comp.queued || comp.after === 'ended'),
      `最後の国: カチッの後に完成の音（カチッは切らない。${compPlay && lastSnap ? Math.round(compPlay.t - lastSnap.t) : '?'}ms 後` +
      `${comp && comp.queued ? '、カチッが鳴り終わるのを待った' : ''}）`);
    await h.page.screenshot({ path: path.join(outDir, 'complete.png') });
    check(h.errors.length === 0, 'ページエラーなし');
    await h.context.close();
  }

  await browser.close();
  console.log(`\nスクリーンショット: ${outDir}`);
  console.log(failures ? `NG ${failures} 件` : 'すべて OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
