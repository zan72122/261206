// お助けアイコン（BRIEF5 世界版。提示のしかたは BRIEF5R の自動提示）の E2E テスト（Playwright + Chromium、iPad 横 1366×1024 相当）
//
//   node tools/e2e-icon.cjs [スクリーンショットの出力先]
//
// 公開ページと同じ HTTP 配信（このスクリプトの中の静的サーバー）で開き、ページの時計を Playwright の clock で早送りして確かめる
// （file:// で開くと、SVG を描いた #hint は「汚染」されて画素を読めないため。file:// でも動くことは [G] で確かめる）。
// 都道府県版 pref-puzzle/tools/e2e-hint.cjs と同じ組み立て。
// 時刻の実測: [A]〜[D] の終わりに「---- 時刻の実測」として、実装の記録（game.js の debug.hintLog: 提示開始・アイコンを描いたフレーム・
// 消去・次の提示・タイマーの発火の時刻）と、watchOne が読んだ時刻（狙い・実際・その間の実時間）を BRIEF5R の規定と突き合わせて出し、
// 出力先に timing_{節}.json を残す。OK/NG の判定には使わない（NG の原因が実装のタイミングかテストの待機かを切り分けるため）。
// watchOne は見ている提示を「始めた時刻 t0・ピース・巡」で特定し、待ち時間は待つ直前にページの時計を読み直して t0 からの経過時間で決める。
//   [A] 自動で始まる（前半 L1）: 何もしなくても、回の始めからトレイの左端のピースの提示が始まり、1秒で1つ目、1.5秒ごとに1つ
//       （輪1 遠い国 → 輪5 隣接する国 → 4隅の囲み）。最後のアイコンから2秒見せて消し、右隣のピースへ。右端まで行ったら左端へ（2巡目）。
//       前半は毎回囲みまで行く。出たアイコンは #hint に描かれていて、正解の国（表示上の形）の内側に #hint の画素がない。
//       正解の国・日本・パキスタン・ナイジェリアのアイコンは出ない
//   [B] 囲みまで行く巡（中盤 L50・後半 L80）: 中盤は1巡目は輪5まで（囲みの一歩手前）で止めて2秒で次へ、2巡目から囲む。
//       後半は2巡目まで止めて、3巡目から囲む。ペースはどのレベルも同じ
//   [C] ピースを持っても止めず切り替えない（L1、自動ズームで寄る）: 別のピース・提示中のピースを持っても同じ提示が同じ時刻のまま進む。
//       寄っている間もアイコンは地図と一緒に動き、正解の国には重ならず、地図の上で全体表示より大きくならない（52px まで）。
//       離しても・タップしても変わらない
//   [D] はまったとき・配り直し（L1）: 提示中のピースがはまると打ち切って右隣へ（1秒で1つ目）。ほかのピースがはまっても続ける。
//       はまったピースはとばす。トレイが空になって配り直すと左端から（1巡目）。新しい回は巡の数も数え直す
//   [E] 全40か国（L1）: 囲みまで出るのを待ち、正解の国の内側に画素がない・描かれている、を見てから指ではめる（打ち切って次へ）。
//       完成したら提示は止まる
//   [F] 音声 OFF・ひらがな OFF でも同じように出る。固定UIは3個のまま（画面の文字・画像要素も増えない）。38枚の SVG を hint_icons/ から
//       読み込み（それ以外の画像・外部通信なし）、大きさは 30〜52px。画面の大きさが変わっても同じ提示が続き、正解の国に重ならない
//   [G] file:// で開いても（#hint は読めなくても）提示が進み、#map・#fx の画素は今まで通り読める（ほかの E2E を邪魔しない）。
//       検証用の autoHints(false) で止められる
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { performance: perf } = require('node:perf_hooks');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const outDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'world-puzzle-icon-'));
fs.mkdirSync(outDir, { recursive: true });
const KEY = 'world-puzzle-level';
const NAMES = {};
JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'world_countries_simplified.geojson'), 'utf8')).features.forEach((f) => {
  const p = f.properties;
  if (p.is_target) NAMES[p.order] = p.name_ja;
});
const nm = (o) => NAMES[o] || String(o);
const PACE = { start: 1000, step: 1500, hold: 2000 };
const ICON_ORDERS = Array.from({ length: 40 }, (_, i) => i + 1).filter((o) => o !== 18 && o !== 34);
const ICON_FILES = new Set(ICON_ORDERS.map((o) => `icon_${String(o).padStart(2, '0')}.svg`));

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg);
  else { failures++; console.log('  NG   ' + msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- 公開ページ相当の静的サーバー ---
function serve(root) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mp3': 'audio/mpeg', '.geojson': 'application/geo+json', '.svg': 'image/svg+xml' };
  const server = http.createServer((req, res) => {
    const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream', 'Content-Length': fs.statSync(p).size });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() })));
}

async function open(browser, base, { level = 1, viewport = { width: 1366, height: 1024 }, clock = true, file = false } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true });
  await context.addInitScript(([k, v]) => { localStorage.setItem(k, String(v)); }, [KEY, level]);
  const page = await context.newPage();
  const errors = [], outside = [], iconReqs = [], otherImages = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const u = (m.location() || {}).url || '';
    if (/Failed to load resource/.test(m.text()) && /\/audio\//.test(u)) return; // まだ audio/ に無い音声（BRIEF2: 無音で続行）
    errors.push(m.text() + (u ? ' @' + u : ''));
  });
  page.on('request', (r) => {
    const u = r.url();
    if (u.includes('/hint_icons/')) iconReqs.push(decodeURIComponent(u.split('/').pop()));
    else if (r.resourceType() === 'image' && !/favicon/.test(u)) otherImages.push(u);
    if (!u.startsWith(base) && !u.startsWith('data:')) outside.push(u);
  });
  if (clock) await page.clock.install();
  await page.goto(file ? pathToFileURL(path.join(ROOT, 'index.html')).href : base + 'index.html');
  await page.evaluate(() => WorldPuzzle.ready);
  const api = (fn, arg) => page.evaluate(fn, arg);
  const h = {
    page, context, errors, outside, iconReqs, otherImages, api,
    run: (ms) => (clock ? page.clock.runFor(Math.max(0, Math.round(ms))) : sleep(ms)),
    hints: () => api(() => WorldPuzzle.debug.hints()),
    cur: () => api(() => WorldPuzzle.debug.hints().current),
    layout: () => api(() => WorldPuzzle.debug.layout()),
    view: () => api(() => WorldPuzzle.debug.view()),
    status: () => api(() => WorldPuzzle.status()),
    // 38枚の SVG が読み込まれるまで（読み込みは実時間で進む）
    async iconsLoaded() {
      let st = [];
      for (let i = 0; i < 100; i++) {
        st = await api(() => WorldPuzzle.debug.hintIcons());
        if (st.length && st.every((x) => x.ok || x.bad)) break;
        await sleep(50);
        await h.run(20);
      }
      return st;
    },
    async start(n) {
      await api((v) => WorldPuzzle.startRound(v), n);
      return h.trayReady();
    },
    async trayReady() {
      for (let i = 0; i < 100; i++) {
        const ok = await api(() => WorldPuzzle.debug.isIdle() && WorldPuzzle.debug.trayPieces().every((p) => p.state !== 'tray' || p.ready));
        if (ok) break;
        await h.run(100);
      }
      return (await api(() => WorldPuzzle.debug.trayPieces())).filter((p) => p.state === 'tray');
    },
    // マウスでピースを（中心で）持ってドラッグを始め、トレイの上（地図の外）で止めて持ったままにする
    async hold(p) {
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      await page.mouse.move(p.x + 15, p.y - 10, { steps: 2 });
      const L = await h.layout();
      await page.mouse.move(Math.min(L.W - 40, Math.max(40, p.x)), L.mapH + L.lineH + 20, { steps: 3 });
      await h.run(500); // 自動ズームが終わるまで
    },
    async release() { await page.mouse.up(); await h.run(400); },
    // 持っているピースを正解の位置へ運んではめる（中心で持っているので、指の位置 = ピースの中心）
    async placeHeld(order) {
      const t = await api((i) => WorldPuzzle.debug.target(i), order);
      await page.mouse.move(t.x, t.y, { steps: 4 });
      await h.run(60);
      await page.mouse.up();
      await h.run(700);
    },
    async place(order) {
      const p = (await h.trayReady()).find((x) => x.order === order);
      if (!p) return false;
      await h.hold(p);
      await h.placeHeld(order);
      return (await api((o) => WorldPuzzle.debug.target(o).placed, order));
    },
    // (x, y) のまわり（半径 r）の #hint の不透明度の最大（読めないときは -1）
    alphaAround: (x, y, r) => api(([x, y, r]) => {
      let m = -1;
      for (let dy = -r; dy <= r; dy += Math.max(1, r / 2)) {
        for (let dx = -r; dx <= r; dx += Math.max(1, r / 2)) {
          const p = WorldPuzzle.debug.hintPixel(x + dx, y + dy);
          m = Math.max(m, p ? p[3] : -1);
        }
      }
      return m;
    }, [x, y, r]),
    // 正解の国（表示上の形）の内側の点での #hint の不透明度（最大 500 点。読めないときは -1）
    paintedOnTarget: (order) => api((o) => {
      const L = WorldPuzzle.debug.layout();
      const pts = WorldPuzzle.debug.countryPoints(o).filter((q) => q.x >= 1 && q.y >= 1 && q.x < L.W - 1 && q.y < L.mapH - 1);
      const step = Math.max(1, Math.ceil(pts.length / 500)), out = [];
      for (let i = 0; i < pts.length; i += step) {
        const a = WorldPuzzle.debug.hintPixel(pts[i].x, pts[i].y);
        out.push({ x: pts[i].x, y: pts[i].y, a: a ? a[3] : -1 });
      }
      return out;
    }, order),
    shot: (name) => page.screenshot({ path: path.join(outDir, name) })
  };
  return h;
}

const shownOf = (C) => (C ? C.icons.filter((i) => i.shown) : []);
const fmt = (C) => (C ? shownOf(C).map((i) => (i.kind === 'corner' ? i.dir + ':' : '輪' + i.ring + ':') + nm(i.order)).join(' ') : '-');

// 条件 pred(hints) が成り立つまで時計を step ずつ進める（最大 maxMs）。成り立ったときの hints を返す
async function until(h, pred, maxMs = 60000, step = 50) {
  for (let t = 0; t <= maxMs; t += step) {
    const H = await h.hints();
    if (pred(H)) return H;
    await h.run(step);
  }
  return null;
}

// アイコンの並びの確かめ: 出すのはアイコンのある国だけ（正解の国・18・34 なし）。輪は 1 → 5 の順、4隅は最後
// 輪の順の結果は ringOrder（order という名前にすると、watchOne で Object.assign したときに行の order＝正解の国の番号を true/false で上書きしてしまう）
function listOk(C) {
  const icons = C.icons;
  const hosts = icons.every((i) => ICON_ORDERS.includes(i.order) && i.order !== C.order);
  const fc = icons.findIndex((i) => i.kind === 'corner');
  const ring = icons.filter((i) => i.kind === 'ring');
  const ringOrder = ring.every((i, n) => !n || i.ring >= ring[n - 1].ring) && (fc < 0 || icons.slice(fc).every((i) => i.kind === 'corner'));
  return { hosts, ringOrder, unique: new Set(icons.map((i) => i.order)).size === icons.length };
}

// いまの提示を最後まで見届ける: 決まった時刻に1つずつ増え、#hint に描かれ、最後から2秒で消えて次へ移る
// 見ている提示は「始めた時刻 t0・ピース・巡」で特定する（debug.hintLog の begin と同じ鍵）。res.order は正解の国の番号のまま
// （以前は listOk の輪の順の結果 order: true/false で上書きされ、どの読みも「別の提示」と判定されていた）。
// 待ち時間は、待つ直前にページの時計を読み直し、見ている提示の開始境界 t0 からの経過時間で決める
// （画素の読み出しの間にも時計は実時間で進むので、その前に読んだ経過時間から決めると狙いを通り過ぎる）。
// （計測: 読んだ時刻を res.trace に記録する。下の timingReport で使う）
async function watchOne(h) {
  let C = await h.cur();
  const L = await h.layout();
  const res = { order: C.order, pass: C.pass, t0: C.t0, surround: C.surround, n: C.icons.length, stepsOk: true, drawnOk: true, endOk: false, painted: 0, unreadable: 0, list: '', corners: 0, until: C.until };
  Object.assign(res, listOk(C)); // hosts・ringOrder・unique（res.order は上書きしない）
  const same = (X) => !!X && X.t0 === res.t0 && X.order === res.order && X.pass === res.pass; // 見ている提示か
  // 見ている提示の開始 t0 から、いまのページの時計までの経過時間[ms]（game.js の now() と debug.hints() の elapsed と同じ物差し）
  const elNow = async () => (await h.api(() => performance.now())) - res.t0;
  const tr = res.trace = { t0: C.t0, el0: C.elapsed, at: C.icons.map((i) => i.at), real0: perf.now(), probes: [], pix: [] };
  // want = 狙った経過時間（見ている提示の開始から）、base = 待ち時間の計算に使った経過時間、X = 読んだ提示
  const probe = (what, want, base, asked, X) => tr.probes.push({ what, want, base, asked, real: perf.now(),
    got: X ? X.elapsed : null, t0: X ? X.t0 : null, order: X ? X.order : null, pass: X ? X.pass : null, now: X ? X.now : null, shown: X ? shownOf(X).length : null });
  const ask = (ms) => Math.max(0, Math.round(ms)); // h.run が実際に進める量
  for (const [n, it] of C.icons.entries()) {
    if (it.at !== PACE.start + n * PACE.step) res.stepsOk = false;
    let base = await elNow(); // 直前の画素の読み出しの間に進んだ分も含めて読み直す
    await h.run(it.at - 100 - base);
    C = await h.cur();
    probe(`${n + 1}前`, it.at - 100, base, ask(it.at - 100 - base), C);
    if (!same(C)) { res.stepsOk = false; break; }
    const before = shownOf(C).length;
    base = C.elapsed; // いま読んだばかりの経過時間
    await h.run(it.at + 350 - base);
    C = await h.cur();
    probe(`${n + 1}後`, it.at + 350, base, ask(it.at + 350 - base), C);
    if (!same(C) || before !== n || shownOf(C).length !== n + 1) { res.stepsOk = false; break; }
    const i = C.icons[n];
    const r0 = perf.now();
    if (i.x > 4 && i.y > 4 && i.x < L.W - 4 && i.y < L.mapH - 4 && (await h.alphaAround(i.x, i.y, Math.max(2, i.size / 6))) < 200) res.drawnOk = false;
    tr.pix.push({ what: `${n + 1}の画素`, ms: perf.now() - r0 });
  }
  if (C) {
    res.list = fmt(C);
    res.corners = C.icons.filter((i) => i.kind === 'corner').length;
    const r0 = perf.now();
    const px = await h.paintedOnTarget(res.order);
    tr.pix.push({ what: '正解の国の画素', ms: perf.now() - r0 });
    res.painted = px.filter((q) => q.a > 0).length;
    res.unreadable = px.filter((q) => q.a < 0).length;
    // 最後のアイコン（なければ開始）から2秒で次へ。待つのは見ている提示（t0）の終わり。待ち時間は画素を読んだ後に時計を読み直して決める
    tr.endOf = { t0: res.t0, order: res.order, pass: res.pass, until: res.until }; // 終わりを待った提示
    const base = await elNow();
    await h.run(res.until - 100 - base);
    const A = await h.cur();
    probe('消前', res.until - 100, base, ask(res.until - 100 - base), A);
    await h.run(200);
    const B = await h.hints();
    probe('次', null, A ? A.elapsed : null, 200, B.current);
    res.endOk = !!(same(A) && B.current && (B.current.order !== res.order || B.current.pass !== res.pass) && B.current.elapsed < 150);
    res.next = B.current;
  }
  return res;
}

// ================= 時刻の実測（BRIEF5R の規定との突き合わせ） =================
// 実装側: game.js の debug.hintLog()（begin = 提示開始、draw = 出ているアイコンの数が変わって描いたフレーム、end = 消し始め、
//   wake = 次の時刻に掛けたタイマーの発火。どれもページの時計の時刻）。規定: 開始から 1秒で1つ目、以後 1.5秒ごと、
//   最後のアイコンから 2秒で消して同じフレームで次のピースへ。巡の条件: surroundFrom 巡目から囲み（4隅）まで。
// テスト側: watchOne が読んだ時刻（狙った経過時間 want と、実際に読んだ経過時間 got）、画素の読み出しにかかった実時間。
// 判定には使わない（OK/NG は今まで通り）。NG の行の原因が「実装のタイミング」か「テストの待機」かを切り分けるための出力。
const IMPL_TOL = 50; // 実装の遅れの目安[ms]: タイマーの +4ms と描画フレーム（16ms）待ちを見込む。これを超える・規定より早いものに ★
const sec = (ms) => (ms == null ? '-' : (ms / 1000).toFixed(3));
const sgn = (ms) => (ms == null ? '-' : (ms >= 0 ? '+' : '') + Math.round(ms));

// 実装の1回の提示（begin）ごとの実測: 予定・各アイコンを描いた時刻のずれ・消去・次への移行・タイマーの遅れ・巡の条件
// TL = { log: debug.hintLog(), now: 記録を読んだときのページの時計 }
function implPieces(TL, from) {
  const log = TL.log, begins = log.filter((e) => e.ev === 'begin');
  return begins.map((b, k) => {
    const mine = (e) => e.t0 === b.t0 && e.order === b.order && e.pass === b.pass;
    const draws = log.filter((e) => e.ev === 'draw' && mine(e));
    const end = log.find((e) => e.ev === 'end' && mine(e)) || null;
    const next = begins[k + 1] || null;
    // 提示が止まった時刻（消去・次の提示の開始（新しい回は end なしで始まる）・記録を読んだ時刻のうち最初）
    const stop = Math.min(end ? end.t : Infinity, next ? next.t : Infinity, TL.now);
    const dev = b.at.map((at, i) => { const d = draws.find((e) => e.shown >= i + 1); return d ? d.t - b.t0 - at : null; });
    const planOk = b.at.every((at, i) => at === PACE.start + i * PACE.step) && b.until === (b.at.length ? b.at[b.at.length - 1] + PACE.hold : PACE.start);
    const corners = b.kind.filter((x) => x === 'corner').length;
    const ringOk = b.surround === (b.pass >= from) && (b.surround ? corners >= 1 : corners === 0);
    const wakes = log.filter((e) => e.ev === 'wake' && e.t >= b.t0 && e.t <= stop).map((e) => e.t - e.due);
    const endLate = end && end.why === 'until' ? end.el - b.until : null;
    const gap = end && next && end.why === 'until' ? next.t - end.t : null;
    // 描かれなかったアイコンは、その時刻より前に提示が止まっていたときだけ問題なし
    const devBad = dev.some((d, i) => (d == null ? stop - b.t0 > b.at[i] + IMPL_TOL : d < 0 || d > IMPL_TOL));
    const overdue = !end && !next && TL.now - b.t0 > b.until + IMPL_TOL; // 最後から2秒を過ぎても消えていない
    const bad = !planOk || !ringOk || devBad || overdue || (endLate != null && (endLate < 0 || endLate > IMPL_TOL)) || (gap != null && (gap < 0 || gap > IMPL_TOL));
    return { b, end, next, dev, planOk, ringOk, corners, wakes, endLate, gap, overdue, bad };
  });
}

// watchOne の1行の読みが、それぞれの確かめを満たせる時刻だったか（★ = 満たせない時刻に読んだ）
// real = 直前の読み（行の最初は見始め）からこの読みまでの実時間[ms]（間の画素の読み出し・run・問い合わせを含む）
function probeMarks(r) {
  const at = r.trace.at;
  let prev = r.trace.real0;
  return r.trace.probes.map((p) => {
    const real = p.real - prev;
    prev = p.real;
    const same = p.t0 === r.t0 && p.order === r.order && p.pass === r.pass; // 見ている提示（t0 まで同じ）を読んだか
    const k = parseInt(p.what, 10) - 1;
    let ok = true;
    if (p.what.endsWith('前') && p.what !== '消前') ok = same && p.got < at[k]; // まだ k+1 個目が出ていない時刻
    else if (p.what.endsWith('後')) ok = same && p.got >= at[k] && (k + 1 >= at.length || p.got < at[k + 1]); // k+1 個目が出て、次はまだの時刻
    else if (p.what === '消前') ok = same; // まだ同じ提示（狙いは最後から 1.9秒）
    else if (p.what === '次') ok = !same && p.got != null && p.got < 150; // 次の提示が始まって 0.15秒以内
    return { p, same, ok, real, drift: p.want == null || p.got == null ? null : p.got - p.want };
  });
}

function timingReport(label, rows, TL, from, all = false) {
  console.log(`  ---- 時刻の実測 ${label}（規定: 開始→1つ目 1.000s、以後 1.500s ごと、最後のアイコン＋2.000s で消去・同じフレームで次へ、囲みは ${from} 巡目から）`);
  const P = implPieces(TL, from);
  if (!P.length) { console.log('       実装の記録なし（debug.hintLog が空）'); return; }
  const T = P[0].b.t;
  console.log(`       実装（debug.hintLog。開始は最初の提示からの秒、ずれは規定の時刻との差[ms]、★ = 規定から外れる／${IMPL_TOL}ms を超えて遅れる）`);
  P.slice(0, 40).forEach((q) => {
    const d = q.dev.filter((x) => x != null), miss = q.dev.length - d.length;
    console.log(`       ${q.bad ? '★' : ' '} ${nm(q.b.order)}#${q.b.pass} 開始 ${sec(q.b.t - T)}s  予定 ${q.planOk ? 'ok' : '★' + q.b.at.join('/') + ' until ' + q.b.until}` +
      `（${q.b.at.length}個・囲み${q.corners}・${q.b.surround ? '囲む' : '止める'}${q.ringOk ? '' : '★巡の条件と不一致'}）` +
      `  描画のずれ ${d.length ? sgn(Math.min(...d)) + '〜' + sgn(Math.max(...d)) : '-'}${miss ? `（描かれず ${miss}）` : ''}` +
      `  消去 ${q.end ? (q.end.why === 'until' ? `until${sgn(q.endLate)}` : `${q.end.why} ${sec(q.end.el)}s`) : q.next ? '（新しい回）' : q.overdue ? '★消えていない' : 'まだ'}` +
      `  次へ ${q.gap == null ? '-' : sgn(q.gap)}  タイマー遅れ ${q.wakes.length ? sgn(Math.max(...q.wakes)) : '-'}`);
  });
  console.log('       テスト（watchOne の読み。数字は 実際−狙い[ms]、(実 n) = 直前の読みからの実時間[ms]、★ = その確かめを満たせない時刻・提示で読んだ、[別] = 別の提示を読んだ）');
  rows.forEach((r, k) => {
    if (!r.trace) return;
    // 提示の途中から見始めた行（[C]・[D]）は、1つ目からの読みは確かめに使われないので、消去と次への移行の読みだけで切り分ける
    const mid = r.trace.el0 > (r.trace.at.length ? r.trace.at[0] : PACE.start) - 100;
    const M = probeMarks(r), bad = M.filter((m) => !m.ok && (!mid || m.p.what === '消前' || m.p.what === '次'));
    if (!all && r.stepsOk && r.endOk) return;
    if (mid) console.log(`       （行${k + 1} は提示の途中から見始めたので、消去と次への移行の読みだけで切り分ける）`);
    const pix = r.trace.pix.reduce((s, x) => s + x.ms, 0), tgt = r.trace.pix.find((x) => x.what === '正解の国の画素');
    console.log(`       行${k + 1} ${nm(r.order)}#${r.pass}（開始から ${sec(r.trace.el0)}s で見始め） stepsOk=${r.stepsOk ? 'ok' : 'NG'} endOk=${r.endOk ? 'ok' : 'NG'}` +
      `  画素の読み出し 計 ${sec(pix)}s（正解の国 ${tgt ? sec(tgt.ms) : '-'}s）` +
      (r.trace.endOf && (r.trace.endOf.t0 !== r.t0 || r.trace.endOf.order !== r.order || r.trace.endOf.pass !== r.pass) ? `  ※終わりを待ったのは別の提示 ${nm(r.trace.endOf.order)}#${r.trace.endOf.pass}` : ''));
    console.log('         ' + M.map((m) => `${m.p.what} ${m.p.what === '次' ? (m.p.order != null ? `${nm(m.p.order)}#${m.p.pass} ${sec(m.p.got)}s` : 'なし') : sgn(m.drift)}(実 ${Math.round(m.real)})${m.same || m.p.what === '次' ? '' : '[別 ' + nm(m.p.order) + '#' + m.p.pass + ']'}${m.ok ? '' : '★'}`).join('  '));
    // 切り分け: この行の提示の実装の記録（begin の t0 で特定。同じピース・巡の提示が新しい回でやり直されても取り違えない）と、読みのずれ
    const q = P.find((x) => x.b.t0 === r.t0 && x.b.order === r.order && x.b.pass === r.pass);
    const implBad = !q || q.bad;
    const worst = M.filter((m) => m.drift != null && m.p.what !== '次' && (!mid || m.p.what === '消前')).reduce((w, m) => Math.max(w, m.drift), -Infinity);
    const why = [];
    if (!q) why.push('実装の記録にこの提示がない（実装側を調べる）');
    else if (q.bad) why.push('実装のタイミングが規定から外れている（上の★の行）');
    if (bad.length && !implBad) why.push(`テストの待機: 実装は規定どおりだが、テストが狙いより最大 ${sgn(worst)}ms ずれた時刻に読んだ（★ ${bad.map((m) => m.p.what).join('・')}）`);
    else if (bad.length) why.push(`テストの読みにも★（${bad.map((m) => m.p.what).join('・')}、最大 ${sgn(worst)}ms）`);
    if (!why.length) why.push('読みも実装も規定どおり（ほかの条件で NG。行の並び・next を見る）');
    console.log('         → ' + why.join(' / '));
  });
  if (!all) {
    const W = rows.filter((r) => r.trace);
    const D = W.flatMap((r) => probeMarks(r).filter((m) => m.drift != null && m.same).map((m) => m.drift));
    const PX = W.map((r) => r.trace.pix.reduce((s, x) => s + x.ms, 0));
    if (D.length) console.log(`       全 ${W.length} 行（OK の行も含む）: 同じ提示を読んだときのずれ（実際−狙い）${sgn(Math.min(...D))}〜${sgn(Math.max(...D))}ms、1行の画素の読み出し 最大 ${sec(Math.max(...PX))}s`);
  }
}

// 実装の記録を読み、突き合わせを出力し、生データを出力先に JSON で残す（行の next はアイコンの一覧を除いた要約だけ）。
// 各節の確かめがすべて終わった後（画面を閉じる直前）に呼ぶので、確かめの時刻には影響しない
async function timing(h, name, label, rows, from, all = false) {
  const TL = await h.api(() => ({ log: WorldPuzzle.debug.hintLog ? WorldPuzzle.debug.hintLog() : [], now: performance.now() }));
  timingReport(label, rows, TL, from, all);
  const slim = rows.map((r) => Object.assign({}, r, { next: r.next ? { order: r.next.order, pass: r.next.pass, elapsed: r.next.elapsed } : null }));
  try { fs.writeFileSync(path.join(outDir, `timing_${name}.json`), JSON.stringify({ rows: slim, log: TL.log, now: TL.now }, null, 1)); } catch (e) { console.log('       （実測の JSON を保存できなかった: ' + e.message + '）'); }
}

(async () => {
  const srv = await serve(ROOT);
  const base = srv.url;
  const browser = await chromium.launch();

  // ================= A =================
  console.log('\n[A] 自動で始まる・順番とペース（前半 L1）');
  {
    const h = await open(browser, base, { level: 1 });
    const st = await h.iconsLoaded();
    check(st.length === 38 && st.every((x) => x.ok), `38枚のアイコンが hint_icons/ から読み込まれる（${st.filter((x) => x.ok).length}/38${st.some((x) => x.bad) ? '、読めない: ' + st.filter((x) => x.bad).map((x) => x.file).join(',') : ''}）`);
    await h.start(1);
    const H = await h.hints();
    const order = H.tray.map((x) => x.order);
    check(H.current && H.current.order === order[0] && H.current.pass === 1 && shownOf(H.current).length === 0,
      `何もしなくても、回の始めに左端のピース（${nm(order[0])}）の提示が始まる（まだアイコンは出ていない）`);
    const cfg = H.current.cfg;
    check(cfg.start === 1000 && cfg.step === 1500 && cfg.hold === 2000 && cfg.surroundFrom === 1 && H.current.surround, '前半: 固定ペース（1秒・1.5秒ごと・2秒）で、1巡目から囲みまで行く');
    const rows = [];
    for (let k = 0; k < order.length + 1; k++) {
      rows.push(await watchOne(h));
      if (k === 0) await h.shot('icon_L1_first.png');
    }
    console.log('       ' + rows.map((r) => `${nm(r.order)}#${r.pass}(${r.n})`).join(' → '));
    rows.slice(0, 2).forEach((r) => console.log(`       ${nm(r.order)}: ${r.list}`));
    check(rows.slice(0, order.length).map((r) => r.order).join() === order.join() && rows[order.length].order === order[0] && rows[order.length].pass === 2,
      `トレイの左端から右へ1ピースずつ、右端（${nm(order[order.length - 1])}）の次は左端（${nm(order[0])}、2巡目）に戻る`);
    check(rows.every((r) => r.stepsOk), 'どのピースも 1秒で1つ目、そのあと1.5秒ごとに1つずつ増える');
    check(rows.every((r) => r.endOk), '最後のアイコンから2秒見せて消し、次のピースの提示へ移る');
    check(rows.every((r) => r.surround && r.corners >= 1), `前半は毎回4隅の囲みまで行く（4隅 ${rows.map((r) => r.corners).join(',')} 個）`);
    check(rows.every((r) => r.ringOrder && r.unique), '出す順は 輪1 → 輪5 → 4隅、同じ国は1回だけ');
    check(rows.every((r) => r.hosts), '正解の国・パキスタン・ナイジェリア・日本のアイコンは出ない（アイコンのある38か国のうち正解以外だけ）');
    check(rows.every((r) => r.drawnOk), '出たアイコンは #hint に描かれている');
    check(rows.every((r) => r.unreadable === 0 && r.painted === 0), `正解の国の内側に #hint の画素がない（${rows.map((r) => r.painted).join(',')}）`);
    check(rows.every((r) => r.until === PACE.start + (r.n - 1) * PACE.step + PACE.hold), `1ピース分の長さ ${[...new Set(rows.map((r) => r.until / 1000))].join('・')} 秒（= 1 + 1.5 ×（数 − 1）+ 2）`);
    const C = await h.cur();
    await h.run(900 - C.elapsed);
    const c1 = shownOf(await h.cur()).length;
    await h.run(350);
    check(c1 === 0 && shownOf(await h.cur()).length === 1, '前のピースのアイコンが消えてから1秒で、次のピースの1つ目が出る');
    check(h.errors.length === 0, 'ページエラーなし ' + h.errors.join(' / '));
    await timing(h, 'A_L1', '[A] L1', rows, 1);
    await h.context.close();
  }

  // ================= B =================
  console.log('\n[B] 囲みまで行く巡（中盤 L50・後半 L80）');
  for (const [level, from] of [[50, 2], [80, 3]]) {
    const h = await open(browser, base, { level });
    await h.iconsLoaded();
    await h.start(level);
    const H = await h.hints();
    const order = H.tray.map((x) => x.order), cfg = H.current.cfg;
    check(cfg.surroundFrom === from && cfg.start === 1000 && cfg.step === 1500 && cfg.hold === 2000,
      `L${level}（${cfg.band}）: ペースは前半と同じ固定、囲みまで行くのは ${from} 巡目から（トレイ ${order.length} 個）`);
    const rows = [];
    for (let guard = 0; guard < order.length * from + 1; guard++) {
      const r = await watchOne(h);
      rows.push(r);
      if (r.pass === from) break;
    }
    const stop = rows.filter((r) => r.pass < from), sur = rows.filter((r) => r.pass >= from);
    console.log('       ' + rows.map((r) => `${nm(r.order)}#${r.pass}${r.surround ? '囲' : ''}(${r.n})`).join(' → '));
    check(stop.length === order.length * (from - 1) && stop.every((r) => !r.surround && r.corners === 0 && r.n >= 1),
      `L${level}: ${from - 1} 巡目までは輪5まで（囲みの一歩手前）で止め、4隅は出さない（${stop.length} 回）`);
    check(stop.every((r) => r.endOk && r.stepsOk && r.until === PACE.start + (r.n - 1) * PACE.step + PACE.hold), `L${level}: 止める巡も最後のアイコンから2秒で次へ`);
    check(sur.length === 1 && sur[0].surround && sur[0].corners >= 1 && sur[0].order === order[0] && sur[0].stepsOk && sur[0].endOk,
      `L${level}: ${from} 巡目（${nm(order[0])}）で4隅の囲みまで行く: ${sur[0] && sur[0].list}`);
    check(rows.every((r) => r.drawnOk && r.hosts && r.ringOrder && r.unreadable === 0 && r.painted === 0), `L${level}: どの提示も描かれていて、正解の国には重ならない`);
    if (level === 80) await h.shot('icon_L80_pass3.png');
    check(h.errors.length === 0, `L${level}: ページエラーなし ` + h.errors.join(' / '));
    await timing(h, `B_L${level}`, `[B] L${level}`, rows, from);
    await h.context.close();
  }

  // ================= C =================
  console.log('\n[C] ピースを持っても止めず切り替えない（L1・自動ズーム）');
  {
    const h = await open(browser, base, { level: 1 });
    await h.iconsLoaded();
    let tray = await h.start(1);
    let C = await h.cur();
    await h.run(PACE.start + PACE.step + 350 - C.elapsed); // 左端のピースの提示で2つ出たところ
    C = await h.cur();
    // 別のピースは中国（L1 の自動ズームで東アジアに寄ると、左端のロシアの南部も画面に入るので、寄った状態で重なりを画素で見られる）
    const A = C.order, other = tray.find((p) => p.order === 4 && p.order !== A) || tray.find((p) => p.order !== A);
    check(A === tray[0].order && shownOf(C).length === 2 && C.icons.length >= 4, `左端（${nm(A)}）の提示中、${(C.elapsed / 1000).toFixed(1)}秒で2つ（全部で ${C.icons.length} 個）`);
    const fit = await h.view();
    await h.hold(other); // 別のピースを持つ（自動ズームで寄る）
    C = await h.cur();
    const v = await h.view();
    check(C.order === A && C.pass === 1 && shownOf(C).length === 2 && v.s > fit.s * 1.2, `別のピース（${nm(other.order)}）を持って地図が寄っても（${(v.s / fit.s).toFixed(1)}倍）、${nm(A)} の提示のまま止まらない`);
    await h.run(PACE.start + 2 * PACE.step + 350 - C.elapsed);
    C = await h.cur();
    check(C.order === A && shownOf(C).length === 3, '持っている間も同じ時刻で増える（4.35秒で3つ目）');
    const sh = shownOf(C);
    const follow = sh.every((i) => Math.abs(i.x - (i.wx * v.s + v.tx)) < 0.01 && Math.abs(i.y - (i.wy * v.s + v.ty)) < 0.01);
    const small = sh.every((i) => i.size <= 52 + 1e-6 && i.size >= 30 - 1e-6 && i.size / (2 * v.s) <= i.r + 1e-9);
    check(follow && small, `寄っている間もアイコンは地図と一緒に動き、大きさは 30〜52px で地図の上では全体表示より大きくならない（${sh.map((i) => Math.round(i.size)).join('/')}px）`);
    const px = await h.paintedOnTarget(A);
    check(px.length > 0 && px.every((q) => q.a === 0), `寄っている間も正解の国（${nm(A)}）の内側に #hint の画素がない（${px.filter((q) => q.a !== 0).length}/${px.length}）`);
    await h.shot('icon_L1_hold_other.png');
    await h.release();
    C = await h.cur();
    check(C.order === A && shownOf(C).length === 3 && !C.ended, '離しても消えず、同じ提示が続く');
    tray = await h.trayReady();
    await h.hold(tray.find((p) => p.order === A));
    C = await h.cur();
    check(C.order === A && !C.ended, `提示中のピース（${nm(A)}）を持っても、そのまま続く`);
    await h.release();
    tray = await h.trayReady();
    const before = await h.cur();
    await h.page.mouse.click(tray[2].x, tray[2].y);
    await h.run(300);
    C = await h.cur();
    check(C.order === before.order && C.pass === before.pass && !C.ended, 'タップしても変わらない');
    const r = await watchOne(h);
    check(r.order === A && r.endOk && r.next && r.next.order === tray[1].order, `${nm(A)} の提示は予定どおり ${(r.until / 1000)} 秒で終わり、右隣（${nm(tray[1].order)}）へ`);
    check(h.errors.length === 0, 'ページエラーなし ' + h.errors.join(' / '));
    await timing(h, 'C_L1', '[C] L1', [r], 1, true);
    await h.context.close();
  }

  // ================= D =================
  console.log('\n[D] はまったとき・配り直し（L1）');
  {
    const h = await open(browser, base, { level: 1 });
    await h.iconsLoaded();
    let tray = await h.start(1);
    const order = tray.map((p) => p.order);
    let C = await h.cur();
    await h.run(4500 - C.elapsed);
    C = await h.cur();
    // ほかのピース（左から3つ目）をはめる → 続ける
    const ok3 = await h.place(order[2]);
    let D = await h.cur();
    check(ok3 && D && D.order === C.order && D.pass === C.pass && !D.ended, `ほかのピース（${nm(order[2])}）がはまっても、${nm(C.order)} の提示は続く`);
    // 提示中のピース（左端）をはめる → 打ち切って次へ（右隣）
    const ok0 = await h.place(order[0]);
    let H = await h.hints();
    check(ok0 && H.current && H.current.order === order[1] && H.current.pass === 1 && H.current.elapsed < 1000 && shownOf(H.current).length === 0,
      `提示中のピース（${nm(order[0])}）がはまると打ち切り、右隣（${nm(order[1])}）の提示へ（${H.current ? (H.current.elapsed / 1000).toFixed(2) : '-'}秒）`);
    await h.run(PACE.start - H.current.elapsed + 350);
    check(shownOf(await h.cur()).length === 1, '次のピースは1秒で1つ目');
    const r = await watchOne(h);
    check(r.order === order[1] && r.next && r.next.order === order[3], `はまったピースはとばす（${nm(order[1])} の次は ${nm(order[3])}）`);
    // 残りを全部はめる → 配り直し → 左端から
    for (const o of order) {
      if (o === order[0] || o === order[2]) continue;
      await h.place(o);
    }
    await h.run(600);
    await h.trayReady();
    H = await h.hints();
    const newOrder = H.tray.map((x) => x.order);
    check(newOrder.length === 8 && !newOrder.some((o) => order.includes(o)) && H.current && H.current.order === newOrder[0] && H.current.pass === 1 && H.current.elapsed < 1500,
      `トレイが空になって新しいピースが配られると、左端（${nm(newOrder[0])}）から数え直す`);
    await h.run(20000);
    tray = await h.start(1);
    H = await h.hints();
    check(H.current && H.current.order === tray[0].order && H.current.pass === 1 && Object.keys(H.passes).length === 1, '新しい回を始めると左端から、巡の数も数え直す');
    check(h.errors.length === 0, 'ページエラーなし ' + h.errors.join(' / '));
    await timing(h, 'D_L1', '[D] L1', [r], 1, true);
    await h.context.close();
  }

  // ================= E =================
  console.log('\n[E] 全40か国（L1）: 囲みまで出るのを待ってから、そのピースをはめる');
  {
    const h = await open(browser, base, { level: 1 });
    await h.iconsLoaded();
    await h.start(1);
    const rows = [], sizes = [];
    let guard = 0;
    while (guard++ < 90) {
      if ((await h.status()).done) break;
      let C = await h.cur();
      if (!C) { await h.run(500); continue; }
      const last = Math.max(PACE.start, ...C.icons.map((i) => i.at));
      await h.run(last + 400 - C.elapsed);
      C = await h.cur();
      if (!C) continue;
      const shown = shownOf(C), L = await h.layout();
      const px = await h.paintedOnTarget(C.order);
      let undrawn = 0;
      for (const i of shown) {
        if (i.x < 4 || i.y < 4 || i.x > L.W - 4 || i.y > L.mapH - 4) continue;
        if ((await h.alphaAround(i.x, i.y, Math.max(2, i.size / 6))) < 200) undrawn++;
      }
      shown.forEach((i) => sizes.push(i.size));
      const o = C.order, lk = listOk(C);
      const placed = await h.place(o);
      const H = await h.hints(), done = (await h.status()).done;
      rows.push({ order: o, n: shown.length, corners: shown.filter((i) => i.kind === 'corner').length, hosts: lk.hosts && lk.unique && lk.ringOrder,
        painted: px.filter((q) => q.a !== 0).length, undrawn, placed, cut: done ? !H.current : !!(H.current && H.current.order !== o), list: fmt(C) });
    }
    const st = await h.status();
    check(rows.length === 40 && new Set(rows.map((r) => r.order)).size === 40 && st.done, `40か国すべての提示を確かめて、はめた（はまった ${st.placed}）`);
    check(rows.every((r) => r.hosts), '正解の国・パキスタン・ナイジェリアのアイコンは1度も出ず、同じ国は1回だけ、輪の順');
    const bad = rows.filter((r) => r.painted > 0);
    check(bad.length === 0, '正解の国の内側に #hint の画素がない（40か国とも）' + (bad.length ? ': ' + bad.map((r) => nm(r.order) + ' ' + r.painted).join(', ') : ''));
    check(rows.every((r) => r.undrawn === 0), '出たアイコンはどれも描かれている');
    check(rows.every((r) => r.placed && r.cut), 'はめると、そのピースの提示は打ち切って次へ（完成したら提示は終わり）');
    const few = rows.filter((r) => r.corners < 4);
    console.log(`       4隅が4つそろわない国（まわりが海・極端に遠い方向）: ${few.map((r) => nm(r.order) + r.corners).join(' ')}`);
    check(rows.every((r) => r.corners >= 1), 'どの国でも4隅のアイコンが1つ以上出る');
    rows.filter((r) => [18, 34, 31, 40].includes(r.order)).forEach((r) => console.log(`       ${nm(r.order)}: ${r.list}`));
    const mn = Math.min(...sizes), mx = Math.max(...sizes);
    check(mn >= 30 - 0.01 && mx <= 52 + 0.01, `${sizes.length} 個の大きさは ${mn.toFixed(0)}〜${mx.toFixed(0)}px（小さい国は下限 30px で少しはみ出す）`);
    await h.run(3000);
    const Hd = await h.hints();
    check(!Hd.current && !Hd.auto, '完成したら提示は止まる');
    await h.shot('icon_L1_complete.png');
    check(h.errors.length === 0, 'ページエラーなし ' + h.errors.join(' / '));
    await h.context.close();
  }

  // ================= F =================
  console.log('\n[F] 音声・ひらがなの OFF／固定UI／読み込み／画面の大きさ');
  {
    const res = [];
    for (const off of [false, true]) {
      const h = await open(browser, base, { level: 20 });
      await h.iconsLoaded();
      const tray = await h.start(20);
      if (off) {
        await h.page.click('#voice-toggle');
        await h.page.click('#kana-toggle');
        await h.run(50);
      }
      const st = await h.api(() => ({ voice: WorldVoice.isEnabled(), kana: WorldKana.isEnabled() }));
      const C0 = await h.cur();
      const n0 = C0.icons.length;
      await h.run(PACE.start + (n0 - 1) * PACE.step + 300 - C0.elapsed); // 全部出たところ
      const C = await h.cur();
      res.push({ off, st, order: C.order, left: tray[0].order, n: shownOf(C).length, all: C.icons.length, sizes: C.icons.map((i) => i.size) });
      if (!off) {
        await h.shot('icon_L20_all.png');
        const ui = await h.api(() => ({
          buttons: Array.from(document.querySelectorAll('button')).map((b) => b.id), text: document.body.innerText.replace(/\s+/g, ''),
          others: document.querySelectorAll('img,audio,video,input,iframe,select,a').length, canvases: Array.from(document.querySelectorAll('#stage canvas')).map((c) => c.id)
        }));
        check(ui.buttons.join() === 'voice-toggle,kana-toggle,level-toggle' && ui.text === 'あLv20' && ui.others === 0,
          `アイコンが出ていても固定UIは音声・ひらがな・レベルのボタンの3個のまま、画面の文字も画像要素も増えない（${ui.buttons.join(', ')}）`);
        check(ui.canvases.join() === 'map,hint,tray,fx', `アイコンは地図の上・トレイと持っているピースの下の層（${ui.canvases.join(' → ')}）`);
        const reqs = [...new Set(h.iconReqs)];
        check(reqs.length === 38 && reqs.every((f) => ICON_FILES.has(f)) && h.otherImages.length === 0 && h.outside.length === 0,
          `画像は hint_icons/ の38枚の SVG だけを読み込み、外部通信なし（${reqs.length} 枚${h.otherImages.length ? '、ほか ' + h.otherImages.join(',') : ''}${h.outside.length ? '、外部 ' + h.outside.join(',') : ''}）`);
        // 画面の大きさが変わる（iPad mini 横）: 同じ提示（ピース・巡・時刻）のまま、置き場所を決め直して正解の国に重ならない
        const before = await h.cur();
        await h.page.setViewportSize({ width: 1133, height: 744 });
        await h.run(300);
        const after = await h.cur();
        const px = await h.paintedOnTarget(after.order);
        check(after.order === before.order && after.pass === before.pass && Math.abs(after.elapsed - before.elapsed - 300) < 60 &&
          px.length > 0 && px.every((q) => q.a === 0) && after.icons.every((i) => i.size >= 30 - 1e-6 && i.size <= 52 + 1e-6),
          `画面の大きさが変わっても同じ提示が続き（${nm(after.order)}・${after.pass} 巡目）、正解の国に重ならない`);
      }
      check(h.errors.length === 0, `ページエラーなし（${off ? 'OFF' : 'ON'}） ` + h.errors.join(' / '));
      await h.context.close();
    }
    check(!res[1].st.voice && !res[1].st.kana && res[0].st.voice && res[0].st.kana, '音声とひらがなのボタンで OFF にした');
    check(res.every((r) => r.n === r.all && r.n > 0 && r.order === r.left) && res[0].all === res[1].all,
      `音声・ひらがなが ON でも OFF でも、左端のピースのアイコンが同じように全部出る（ON ${res[0].n}/${res[0].all}、OFF ${res[1].n}/${res[1].all}）`);
    check(res.every((r) => r.sizes.every((x) => x >= 30 - 0.01 && x <= 52 + 0.01)), `大きさは 30〜52px（${res[0].sizes.map(Math.round).join(' ')}）`);
  }

  // ================= G =================
  console.log('\n[G] file:// で開いたとき（時計は実時間）');
  {
    const h = await open(browser, pathToFileURL(ROOT).href, { level: 40, clock: false, file: true });
    const st = await h.iconsLoaded();
    let H = null;
    for (let i = 0; i < 60; i++) {
      H = await h.hints();
      if (H.current && shownOf(H.current).length >= 1 && H.drawn >= 1) break;
      await sleep(100);
    }
    check(st.every((x) => x.ok) && H.current && shownOf(H.current).length >= 1 && H.drawn >= 1, `file:// でもアイコンを読み込み、提示が進んで描かれる（${H.current ? shownOf(H.current).length : 0} 個）`);
    const reads = await h.api(() => {
      try { return { map: WorldPuzzle.debug.mapPixel(10, 10).length, fx: WorldPuzzle.debug.fxPixel(10, 10).length }; } catch (e) { return { err: e.message }; }
    });
    check(reads.map === 3 && reads.fx === 4, `アイコンが出ていても #map・#fx の画素は今まで通り読める（ほかの E2E の確かめ方を邪魔しない）${reads.err ? ': ' + reads.err : ''}`);
    await h.api(() => WorldPuzzle.debug.autoHints(false));
    await sleep(400);
    H = await h.hints();
    check(!H.current && H.enabled === false, '検証用の autoHints(false) で提示を止められる');
    await h.api(() => WorldPuzzle.debug.autoHints(true));
    await sleep(300);
    check((await h.hints()).current !== null, 'autoHints(true) で左端から再開する');
    check(h.errors.length === 0, 'ページエラーなし ' + h.errors.join(' / '));
    await h.context.close();
  }

  await browser.close();
  srv.close();
  console.log(`\nスクリーンショット: ${outDir}`);
  if (failures) { console.log(`NG: ${failures} 件`); process.exit(1); }
  console.log('OK: お助けアイコンの E2E テストがすべて通りました');
})().catch((e) => { console.error(e); process.exit(1); });
