// ブラウザで実際にドラッグして全40か国をはめる E2E テスト（Playwright + Chromium）
//
//   node tools/e2e.cjs [スクリーンショットの出力先]
//
// Playwright が必要（npm i -D playwright && npx playwright install chromium）。
// iPad Pro 横画面（1366×1024、Retina）相当で index.html を file:// で直接開き、次を確認する。
// 基本の遊びを確かめるため、レベル 40（BRIEF3。出題順は BRIEF.md の固定順そのもの・自動ズームなし・境界線は常に表示・
// トレイは8か国ずつ・ヒントの光は最弱の 0.05／0.6秒で地図の画素には影響しない）を保存した状態で開く
// （難易度ごとの確認は tools/e2e-level.cjs）:
//   - 外部リソースへのアクセスがない／コンソールエラーがない（まだ audio/ に置かれていない音声の
//     「Failed to load resource」だけは除く。BRIEF2: 読み込めない音声は無音で続行）
//   - 音（BRIEF2 が BRIEF.md の「音なし」を上書き）: ページを開いただけでは鳴らさない・ユーザーが触った後だけ・
//     audio/ と hooks/（BRIEF4 の音フック）の相対パス（と解錠用の無音）だけ・Web Audio と読み上げは使わない。
//     場面ごとの音は tools/e2e-voice.cjs、タップの音フックは tools/e2e-hook.cjs
//   - 固定UIは右上の音声・「あ」・レベルの3つのボタンだけで、重ならない。画面の文字は「あ」・レベルの数字と、ひらがな帯だけ
//   - 土台: 対象国はグレー、日本は最初から緑。±180度で分かれたチュクチは左上端にある
//   - トレイは order の固定順でレベルの数ずつ（L40 は 8か国ずつ: 1〜8, 9〜16, …, 33〜40）、トレイ内は左から order 順、各ピースは均一表示
//   - 持って地図へ近づくと、トレイの均一表示から地図の実寸へ滑らかに変わる（大きい国は拡大、小さい国は縮小）。
//     トレイへ戻すと均一表示に戻る。反対の端のポリゴンは実寸に近づくと現れる
//   - 違う場所・他の国の位置・トレイ上・許容距離の外で離すとトレイに戻る（はまらない）
//   - ピースを持っている間は地図が動かない（ホイール・2本目の指）。地図のパン（マウス・指）、ホイールとピンチの拡大縮小
//   - ひらがな帯: 持ったら国名、戻しても・はめても次に持つまで残る。「あ」で OFF（帯ごと隠す）→ ON で直前の国名を再表示、保存
//   - 全40か国を、マウス／指（タッチ）／ピースの端を持つ／拡大した状態など操作を変えながら実際のドラッグではめられる。
//     はまった国は地図上で緑になり（最低サイズ化した国は拡大した形で）、パン・ズームに追随する
//   - 完成で紙吹雪が一度だけ出て、終わったあとも地図が見えていて動かせる
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const outDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'world-puzzle-e2e-'));
fs.mkdirSync(outDir, { recursive: true });
// 音声の再生ファイル一覧（data/voice_files.js）と、audio/ にまだ置かれていないファイルか
const AUDIO_DIR = path.join(__dirname, '..', 'audio');
const VOICE_FILES = (() => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'data', 'voice_files.js'), 'utf8');
  return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
})();
const VOICE_NAMES = new Set([...Object.values(VOICE_FILES.hold), ...Object.values(VOICE_FILES.placed), ...VOICE_FILES.enc, ...VOICE_FILES.complete]);
// 音フック（BRIEF4）: hooks/ にある MP3（タップしたときだけ鳴る。中身の確認は tools/verify.mjs と tools/e2e-hook.cjs）
const HOOK_NAMES = new Set(fs.existsSync(path.join(__dirname, '..', 'hooks')) ? fs.readdirSync(path.join(__dirname, '..', 'hooks')).filter((f) => f.endsWith('.mp3')) : []);
const missingAudioUrl = (u) => {
  const m = /\/audio\/([^/?#]+)$/.exec(u || '');
  if (!m) return false;
  const name = decodeURIComponent(m[1]);
  return VOICE_NAMES.has(name) && !fs.existsSync(path.join(AUDIO_DIR, name));
};
// 環境変数 WORLD_E2E_URL に http(s) の URL（例: http://127.0.0.1:8000/world-puzzle/）を渡すと、
// file:// の代わりにそこを開く（GitHub Pages と同じ HTTP 配信での確認用）。外部アクセスの判定はその URL の配下かどうかで行う。
// root はどちらの場合も末尾に / を付ける（pathToFileURL はディレクトリでも / を付けないので、付けないと下の音声の判定の
// root + 'audio/' が「…/world-puzzleaudio/」になり、一覧にある MP3 の再生まで一覧外として NG になる。tools/e2e-voice.cjs と同じ作り方）
const url = process.env.WORLD_E2E_URL || pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
const root = process.env.WORLD_E2E_URL ? new URL('.', process.env.WORLD_E2E_URL).href : pathToFileURL(path.join(__dirname, '..')).href + '/';

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg);
  else { failures++; console.log('  NG   ' + msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LEVEL = 40;             // 基本の遊びを確かめるレベル（上の説明）
const GREEN = [82, 171, 23];  // はまった国・日本（COLORS.placed）
const GRAY = [205, 205, 205]; // 土台（COLORS.land）
const near = (a, b, tol = 6) => Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol && Math.abs(a[2] - b[2]) <= tol;

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1366, height: 1024 }, deviceScaleFactor: 2, hasTouch: true });
  await context.addInitScript((lv) => { localStorage.setItem('world-puzzle-level', String(lv)); }, LEVEL);
  // 音を出す API の使われ方を記録する（Web Audio・読み上げは回数、<audio> の再生は鳴らそうとしたファイルと時刻）。
  // ユーザーが最初に触った時刻も記録し、音がそれより後にしか鳴らないことを確かめる
  await context.addInitScript(() => {
    window.__webAudio = 0;
    window.__plays = [];
    window.__firstInput = null;
    for (const k of ['AudioContext', 'webkitAudioContext']) {
      const Orig = window[k];
      if (Orig) window[k] = new Proxy(Orig, { construct(t, a) { window.__webAudio++; return new t(...a); } });
    }
    if (window.speechSynthesis) window.speechSynthesis.speak = () => { window.__webAudio++; };
    for (const type of ['pointerdown', 'touchstart', 'mousedown', 'keydown']) {
      window.addEventListener(type, () => { if (window.__firstInput == null) window.__firstInput = performance.now(); }, true);
    }
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      const src = this.src || '';
      window.__plays.push({ src: src.startsWith('data:') ? 'silent' : src, t: performance.now() });
      return play.apply(this, arguments);
    };
  });

  const page = await context.newPage();
  const consoleErrors = [];
  const outside = [];
  const audioReqs = [];
  let missingAudioErrors = 0;
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    // まだ audio/ に置かれていない音声（後日追加）の読み込み失敗だけは除く（BRIEF2: 無音で続行）
    if (/Failed to load resource/.test(m.text()) && missingAudioUrl((m.location() || {}).url)) { missingAudioErrors++; return; }
    consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => consoleErrors.push(e.message));
  page.on('request', (r) => {
    if (r.url().includes('/audio/')) audioReqs.push(r.url());
    if (!r.url().startsWith(root) && !r.url().startsWith('data:')) outside.push(r.url());
  });
  const cdp = await context.newCDPSession(page);

  const api = (fn, arg) => page.evaluate(fn, arg);
  const status = () => api(() => WorldPuzzle.status());
  const view = () => api(() => WorldPuzzle.debug.view());
  const target = (o) => api((i) => WorldPuzzle.debug.target(i), o);
  const lay = () => api(() => WorldPuzzle.debug.layout());
  const held = () => api(() => WorldPuzzle.debug.held());
  const kanaState = () => api(() => WorldKana.debug.state());
  const fingerFor = (x, y) => api(([a, b]) => WorldPuzzle.debug.fingerFor(a, b), [x, y]);
  async function waitIdle() {
    await page.waitForFunction(() => WorldPuzzle.debug.isIdle(), null, { timeout: 5000 });
    await sleep(30);
  }
  async function trayReady() {
    await page.waitForFunction(() => WorldPuzzle.debug.isIdle() && WorldPuzzle.debug.trayPieces().every((p) => p.state !== 'tray' || p.ready), null, { timeout: 5000 });
    return (await api(() => WorldPuzzle.debug.trayPieces())).filter((p) => p.state === 'tray');
  }
  async function mapCurrent() {
    await page.waitForFunction(() => WorldPuzzle.debug.mapState().current && WorldPuzzle.debug.isIdle(), null, { timeout: 5000 });
  }
  async function pixelAt(iso, wrapped) {
    await mapCurrent();
    return api(([i, w]) => { const p = WorldPuzzle.debug.insidePoint(i, w); return p && { ...p, rgb: WorldPuzzle.debug.mapPixel(p.x, p.y) }; }, [iso, !!wrapped]);
  }
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: p.id ?? i + 1 })) });

  // 指／マウスでピースを持つ・動かす・離す
  function pointer(method) {
    if (method === 'touch') {
      let last = null;
      return {
        async down(p) { last = p; await touch('touchStart', [{ x: p.x, y: p.y, id: 1 }]); },
        async move(p, steps = 10) {
          for (let i = 1; i <= steps; i++) {
            await touch('touchMove', [{ x: last.x + ((p.x - last.x) * i) / steps, y: last.y + ((p.y - last.y) * i) / steps, id: 1 }]);
            await sleep(12);
          }
          last = p;
        },
        async up() { await touch('touchEnd', []); }
      };
    }
    return {
      async down(p) { await page.mouse.move(p.x, p.y); await page.mouse.down(); },
      async move(p, steps = 10) { await page.mouse.move(p.x, p.y, { steps }); },
      async up() { await page.mouse.up(); }
    };
  }

  // トレイのピース piece を持ち、ピースの中心が画面 (tx, ty) に来るように運んで離す。
  // grabOff: ピースの中心からずらして持つ量[px]。戻り値: 離す直前の持っているピースの姿勢
  async function dragPiece(piece, tx, ty, { method = 'mouse', grabOff = [0, 0], steps = 12 } = {}) {
    const P = pointer(method);
    const g = { x: piece.x + grabOff[0], y: piece.y + grabOff[1] };
    await P.down(g);
    await sleep(30);
    await P.move({ x: g.x, y: g.y - 20 }, 3);
    const f = await fingerFor(tx, ty);
    if (!f) throw new Error('ピースを持てていない: ' + piece.order);
    await P.move(f, steps);
    await sleep(170); // 持ち上げが終わってから離す
    const pose = await held();
    await P.up();
    return pose;
  }

  async function zoomWheel(x, y, clicks) {
    await page.mouse.move(x, y);
    const s0 = (await view()).s;
    for (let i = 0; i < Math.abs(clicks); i++) { await page.mouse.wheel(0, clicks > 0 ? -100 : 100); await sleep(20); }
    let prev = NaN;
    for (let i = 0; i < 40; i++) {
      await sleep(25);
      const s = (await view()).s;
      if (s !== s0 && s === prev) break;
      prev = s;
    }
  }
  async function pinch(cx, cy, d0, d1, steps = 10) {
    const pts = (d) => [{ x: cx - d / 2, y: cy, id: 1 }, { x: cx + d / 2, y: cy, id: 2 }];
    await touch('touchStart', pts(d0));
    for (let i = 1; i <= steps; i++) { await touch('touchMove', pts(d0 + ((d1 - d0) * i) / steps)); await sleep(16); }
    await touch('touchEnd', []);
  }
  const fit = async () => { await api(() => WorldPuzzle.debug.fit()); await mapCurrent(); };

  console.log('url: ' + url);
  await page.goto(url);
  await api(() => WorldPuzzle.ready);
  const L = await lay();

  console.log('\n[画面と素材]');
  const self = await api(() => { const r = WorldPuzzle.selfTest(); return { ok: r.ok, errors: r.errors, count: r.count, minTol: Math.min(...r.rows.map((x) => x.tolPxAtFit)) }; });
  check(self.ok && self.count === 40, `selfTest: 40か国のデータ・判定・全体表示での正解位置 OK（全体表示での最小許容 ${self.minTol}px）` + (self.ok ? '' : ' ' + self.errors.join('; ')));
  check((await api(() => document.body.innerText.replace(/\s+/g, ''))) === 'あLv' + LEVEL && (await status()).level === LEVEL,
    `画面の文字は「あ」ボタンとレベルの数字（Lv${LEVEL}）だけ（タイトル・カウンター・タイマーなし）`);
  {
    // 固定UI（BRIEF2 (a)・BRIEF3）: 右上に音声・「あ」・レベルの3つだけ。音声はアイコンのみで既定 ON。同じ高さで横に並び、重ならない
    const ui = await api(() => {
      const box = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
      const vb = document.getElementById('voice-toggle');
      return {
        ids: Array.from(document.querySelectorAll('button')).map((b) => b.id).join(),
        others: document.querySelectorAll('img,audio,video,input,iframe,select,a').length,
        voiceText: vb.innerText.trim(), voiceIcon: !!vb.querySelector('svg'), voicePressed: vb.getAttribute('aria-pressed'),
        v: box('voice-toggle'), k: box('kana-toggle'), l: box('level-toggle')
      };
    });
    check(ui.ids === 'voice-toggle,kana-toggle,level-toggle' && ui.others === 0, `固定UIは音声・「あ」・レベルのボタン3つだけ（画像・音声要素・ほかのボタンなし）: ${ui.ids}`);
    check(ui.voiceText === '' && ui.voiceIcon && ui.voicePressed === 'true' && (await api(() => WorldVoice.isEnabled())), '音声ボタンはアイコンのみ（文字なし）で、既定は ON');
    const gap = ui.v.x - (ui.k.x + ui.k.w), gapL = ui.k.x - (ui.l.x + ui.l.w);
    check(ui.v.x + ui.v.w <= L.W && ui.v.x > L.W - 70 && ui.v.y < 30 && ui.v.w <= 44 && ui.v.h <= 44 &&
      Math.abs(ui.k.y - ui.v.y) < 0.5 && ui.k.w === ui.v.w && ui.k.h === ui.v.h && gap >= 8 &&
      Math.abs(ui.l.y - ui.v.y) < 0.5 && ui.l.h === ui.v.h && ui.l.w <= 90 && gapL >= 8,
      `右上に小さく、右端に音声・その左に「あ」・さらに左にレベル（${ui.v.w}×${ui.v.h}px、間 ${gap}px・${gapL}px で重ならない）`);
    const early = await api(() => ({ plays: window.__plays.length, log: WorldVoice.debug.log().filter((e) => e.kind !== 'on').length, unlocked: WorldVoice.debug.state().unlocked }));
    check(early.plays === 0 && early.log === 0 && !early.unlocked && audioReqs.length === 0, 'ページを開いただけでは音声を読み込まず、鳴らさない');
  }
  const st0 = await status();
  const B = st0.batchSize;
  check(JSON.stringify(st0.order) === JSON.stringify(Array.from({ length: 40 }, (_, i) => i + 1)), `出題順は order 1〜40 の固定順（L${LEVEL}。BRIEF3 で L1–40 は BRIEF.md の固定順そのもの）`);
  const mags = await api(() => WorldPuzzle.debug.magnified());
  check(mags.length > 0 && mags.every((m) => Math.abs(m.sidePx - 24) < 0.01), '最低サイズ化: ' + mags.map((m) => `${m.iso}×${m.mag.toFixed(2)}`).join(' ') + '（短辺 24px）');
  let tray = await trayReady();
  check(B === 8 && JSON.stringify(tray.map((p) => p.order)) === JSON.stringify(Array.from({ length: B }, (_, i) => i + 1)),
    `トレイに${B}か国（ろしあ・かなだ・あめりか・ちゅうごく・…）が左から order 順に`);
  check(tray.every((p) => p.x > p.cell[0] && p.x < p.cell[2]) && tray.every((p, i) => i === 0 || p.cell[0] >= tray[i - 1].cell[2] - 0.01), 'トレイは横並び（1枠ずつ左から右へ）');
  check(tray.every((p) => Math.abs(Math.max(p.w / p.boxW, p.h / p.boxH) - 1) < 1e-6), 'トレイの各ピースは同じ基準の枠に収まる均一表示: ' + tray.map((p) => `${p.w.toFixed(0)}×${p.h.toFixed(0)}`).join(' '));
  {
    const jp = await pixelAt('JPN');
    check(near(jp.rgb, GREEN), `日本は最初から置いてある土台（緑）: ${jp.rgb}`);
    const ru = await pixelAt('RUS');
    check(near(ru.rgb, GRAY), `はまる前の対象国（ロシア）はほかの国と同じグレー: ${ru.rgb}`);
    const fr = await pixelAt('FRA');
    check(near(fr.rgb, GRAY), `フランスもグレー: ${fr.rgb}`);
    const ch = await api(() => WorldPuzzle.debug.wrappedParts(1));
    check(ch.length > 0 && ch.some((p) => p.x < 80 && p.y < 260), `ロシアのチュクチ（西経側）は地図の左上端に出る: x=${ch.map((p) => p.x.toFixed(0)).join(',')}`);
    const nz = await api(() => WorldPuzzle.debug.wrappedParts(31));
    const nzMain = await target(31);
    check(nz.length > 0 && nz.every((p) => p.x < 100) && nzMain.x > 1250, `ニュージーランドのチャタム諸島は本体（右端）と反対の左端に出る: x=${nz.map((p) => p.x.toFixed(0)).join(',')}`);
    const us = await api(() => WorldPuzzle.debug.wrappedParts(3));
    check(us.length > 0 && us.every((p) => p.x > 1300), `アメリカのアリューシャン西部（東経側）は右端に出る: x=${us.map((p) => p.x.toFixed(0)).join(',')}`);
  }
  await page.screenshot({ path: path.join(outDir, '01-start.png') });

  console.log('\n[持つ・均一表示から実寸へ]');
  {
    const p = tray[0]; // ロシア
    const tg = await target(1);
    const P = pointer('mouse');
    await P.down(p);
    await sleep(170);
    let h = await held();
    check(h && Math.abs(h.s / h.trayS - 1.06) < 0.01 && h.wrap === 0, `持った直前はトレイの均一表示の大きさ（倍率 ${h.s.toFixed(2)}、トレイ ${h.trayS.toFixed(2)}、地図 ${h.mapS.toFixed(2)}）`);
    let ks = await kanaState();
    check(ks.visible && ks.text === 'ろしあ', `持ったら上部中央にひらがな名: 「${ks.text}」`);
    check(ks.rect.x + ks.rect.w / 2 > L.W / 2 - 2 && ks.rect.x + ks.rect.w / 2 < L.W / 2 + 2 && ks.rect.y < 30, '帯は画面上部中央');
    const samples = [];
    for (let i = 1; i <= 12; i++) {
      await P.move({ x: p.x, y: p.y - i * 25 }, 2);
      await sleep(20);
      samples.push(await held());
      if (i === 5) await page.screenshot({ path: path.join(outDir, '02-growing.png') });
    }
    const ss = samples.map((x) => x.s);
    const mono = ss.every((s, i) => i === 0 || s >= ss[i - 1] - 1e-9);
    const mid = samples.filter((x) => x.approach > 0.05 && x.approach < 0.95);
    check(mono && mid.length >= 3 && mid.every((x) => x.s > h.trayS && x.s < x.mapS), `地図へ近づくにつれて滑らかに拡大（${ss.map((s) => s.toFixed(2)).join('→')}）`);
    const last = samples[samples.length - 1];
    check(last.approach === 1 && Math.abs(last.s - last.mapS) < 1e-9 && last.wrap === 1, '地図に入ると地図上の実寸（反対の端のチュクチも現れる）');
    await P.move({ x: tg.x, y: tg.y }, 8);
    await sleep(30);
    await page.screenshot({ path: path.join(outDir, '03-russia-held.png') });
    // トレイへ戻すと均一表示に戻る
    await P.move({ x: p.x, y: p.y }, 10);
    await sleep(30);
    h = await held();
    check(Math.abs(h.s / h.trayS - 1.06) < 0.01 && h.wrap === 0, 'トレイの上へ戻すと均一表示の大きさに戻る');
    await P.up();
    await waitIdle();
    check((await status()).placed === 0 && (await api(() => WorldPuzzle.debug.trayPieces()))[0].state === 'tray', 'トレイの上で離すとトレイに戻る');
    ks = await kanaState();
    check(ks.visible && ks.text === 'ろしあ', 'トレイに戻しても、ひらがな名は次に持つまで残る');
  }

  console.log('\n[戻る・はまらない]');
  {
    tray = await trayReady();
    const p = tray[0];
    const own = await target(1);
    const far = await target(6); // オーストラリアの位置
    await dragPiece(p, far.x, far.y);
    await waitIdle();
    let st = await status();
    check(st.placed === 0 && st.tray.includes(1), '遠い別の国（オーストラリア）の位置で離すとトレイに戻る');
    const mn = await target(13); // モンゴル（ロシアの最寄りの対象国）
    await dragPiece(p, mn.x, mn.y, { method: 'touch' });
    await waitIdle();
    st = await status();
    check(st.placed === 0 && st.tray.includes(1), 'いちばん近い対象国（モンゴル）の位置で離してもはまらない（指）');
    await dragPiece(p, own.x + own.tolPx + 4, own.y);
    await waitIdle();
    check((await status()).placed === 0, `許容距離（${own.tolPx.toFixed(1)}px）を超えるとはまらない`);
    await dragPiece(p, own.x + own.sizePx, own.y + 0);
    await waitIdle();
    check((await status()).placed === 0, '国1つ分ずれた位置でははまらない');
  }

  console.log('\n[地図の操作]');
  {
    let v0 = await view();
    const P = pointer('mouse');
    await P.down({ x: 300, y: 600 });
    await P.move({ x: 340, y: 640 }, 6);
    await P.up();
    let v1 = await view();
    check(Math.abs(v1.tx - v0.tx - 40) < 1 && Math.abs(v1.ty - v0.ty - 40) < 1, 'マウスのドラッグで地図をパン');
    await zoomWheel(700, 400, 3);
    v1 = await view();
    check(v1.s > v0.s * 1.3, `ホイールで拡大（${(v1.s / v0.fitS).toFixed(2)}倍）`);
    await pinch(700, 400, 150, 300);
    const v2 = await view();
    check(v2.s > v1.s * 1.5, `ピンチで拡大（${(v2.s / v0.fitS).toFixed(2)}倍）`);
    await mapCurrent();
    check((await api(() => WorldPuzzle.debug.mapState())).rendered.q === 1, 'ピンチを止めると地図をくっきり描き直す');
    await touch('touchStart', [{ x: 700, y: 400, id: 1 }]);
    await touch('touchMove', [{ x: 650, y: 380, id: 1 }]);
    await touch('touchEnd', []);
    const v3 = await view();
    check(Math.abs(v3.tx - v2.tx + 50) < 1 && Math.abs(v3.ty - v2.ty + 20) < 1, '指のドラッグで地図をパン');
    // はまったピースが地図に追随するかは後で確認する。持っている間は地図が動かない
    tray = await trayReady();
    const p = tray[1];
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(p.x, p.y - 300, { steps: 6 });
    const vh = await view();
    await page.mouse.wheel(0, -300);
    await sleep(150);
    let vh2 = await view();
    check(vh2.s === vh.s && vh2.tx === vh.tx, 'ピースを持っている間はホイールで地図が動かない');
    await page.mouse.up();
    await waitIdle();
    await touch('touchStart', [{ x: p.x, y: p.y, id: 1 }]);
    await touch('touchMove', [{ x: p.x, y: p.y - 200, id: 1 }]);
    await touch('touchStart', [{ x: p.x, y: p.y - 200, id: 1 }, { x: 400, y: 300, id: 2 }]);
    for (let i = 1; i <= 5; i++) { await touch('touchMove', [{ x: p.x, y: p.y - 200, id: 1 }, { x: 400 + i * 30, y: 300 + i * 20, id: 2 }]); await sleep(16); }
    vh2 = await view();
    check(vh2.s === vh.s && vh2.tx === vh.tx && vh2.ty === vh.ty, 'ピースを持っている間は2本目の指で地図が動かない');
    await touch('touchEnd', []);
    await waitIdle();
    check((await status()).placed === 0, '（はまっていない）');
    await fit();
  }

  console.log('\n[ひらがな ON/OFF]');
  {
    tray = await trayReady();
    await page.click('#kana-toggle');
    let ks = await kanaState();
    check(!ks.visible && ks.stored === '0' && (await api(() => document.getElementById('kana-toggle').getAttribute('aria-pressed'))) === 'false', '「あ」で OFF にすると帯ごと隠れる（設定を保存）');
    const p = tray[1]; // カナダ
    await pointer('mouse').down(p);
    await sleep(60);
    ks = await kanaState();
    check(!ks.visible, 'OFF の間はピースを持っても帯は出ない');
    await page.mouse.up();
    await waitIdle();
    await page.click('#kana-toggle');
    ks = await kanaState();
    check(ks.visible && ks.text === 'かなだ' && ks.stored === '1', `ON に戻すと直前の国名を再表示: 「${ks.text}」`);
    check((await status()).placed === 0, '「あ」を押してもピース・地図の操作は起きない');
  }

  console.log('\n[全40か国をはめる]');
  const rounds = [];
  const nRounds = Math.ceil(40 / B);
  let placedOk = 0, methodsUsed = new Set(), pixelOk = 0;
  const kanaOk = [];
  for (let round = 1; round <= nRounds; round++) {
    tray = await trayReady();
    const want = Array.from({ length: Math.min(B, 40 - (round - 1) * B) }, (_, i) => (round - 1) * B + i + 1);
    rounds.push(tray.map((p) => p.order));
    check(JSON.stringify(tray.map((p) => p.order)) === JSON.stringify(want), `${round}回目のトレイ: ${tray.map((p) => p.order).join(',')}`);
    if (want.includes(39)) {
      // 最低サイズ化したオランダ（まだ）を、はめてある隣のドイツの位置で離してもはまらない
      const nl = tray.find((x) => x.order === 39);
      const de = await target(26);
      await dragPiece(nl, de.x, de.y);
      await waitIdle();
      check(!(await target(39)).placed && (await target(26)).placed, '最低サイズ化したオランダを、隣のドイツ（はめてある）の位置で離してもはまらない');
      tray = await trayReady();
    }
    // 並べる順: 奇数回は左から、偶数回は右から
    const seq = round % 2 ? tray.slice() : tray.slice().reverse();
    for (let k = 0; k < seq.length; k++) {
      const p = (await api(() => WorldPuzzle.debug.trayPieces())).find((x) => x.order === seq[k].order);
      const method = (round + k) % 2 ? 'touch' : 'mouse';
      const grabOff = k === 2 ? [Math.min(25, (p.cell[2] - p.cell[0]) * 0.05), 12] : [0, 0];
      // 小さい国（order 33〜40）の一部は、拡大してからはめる
      let zoomed = false;
      if (p.order >= 33 && k % 2 === 1) {
        const t0 = await target(p.order);
        const zx = Math.min(Math.max(t0.x, 200), L.W - 200), zy = Math.min(Math.max(t0.y, 150), L.mapH - 250);
        await zoomWheel(zx, zy, 4);
        zoomed = true;
      }
      let tg = await target(p.order);
      if (!tg.inMap || tg.y > L.mapH - 40) { await fit(); tg = await target(p.order); zoomed = false; }
      const pose = await dragPiece(p, tg.x, tg.y, { method, grabOff });
      const okPose = pose && Math.hypot(pose.x - tg.x, pose.y - tg.y) < 1 && (pose.approach < 1 || Math.abs(pose.s - tg.mapScale) < 1e-6);
      await waitIdle();
      const st = await status();
      const info = await target(p.order);
      const px = await pixelAt(info.iso);
      const isGreen = px && near(px.rgb, GREEN);
      const ks = await kanaState();
      kanaOk.push(ks.text === info.kana);
      if (info.placed && okPose && isGreen) placedOk++;
      if (isGreen) pixelOk++;
      methodsUsed.add(method + (grabOff[0] ? '+端' : '') + (zoomed ? '+拡大' : ''));
      if (!(info.placed && okPose && isGreen)) {
        check(false, `${p.order} ${info.name}: はまらない（placed=${info.placed} pose=${JSON.stringify(pose)} px=${px && px.rgb}）`);
      }
      if (p.order === 40) {
        // スイス: 均一表示（大きい）から実寸（小さい）へ縮む
        check(pose.trayS > pose.mapS && pose.s === pose.mapS, `スイスは持って地図へ近づくと縮む（トレイ ${pose.trayS.toFixed(1)} → 地図 ${pose.mapS.toFixed(1)}、拡大率 ${info.mag.toFixed(2)}）`);
      }
      if (zoomed) await fit();
      if (p.order === 35 && !(await status()).done) {
        // はまったピースはパン・ズームに追随する（拡大した国も拡大した形のまま）
        await api(() => WorldPuzzle.debug.zoomTo(127, 36, 5));
        const kr = await pixelAt('KOR');
        check(near(kr.rgb, GREEN), `拡大表示でも、はまった韓国（最低サイズ化×${(await target(35)).mag.toFixed(2)}）は地図と一緒に動いて緑: ${kr.rgb}`);
        await page.screenshot({ path: path.join(outDir, '06-korea-zoom.png') });
        await fit();
      }
      void st;
    }
    if (round === 1) {
      const ru = await pixelAt('RUS', true);
      check(near(ru.rgb, GREEN), `ロシアがはまると反対の端（左上）のチュクチも緑になる（一体）: ${ru.rgb}`);
      await page.screenshot({ path: path.join(outDir, '04-round1.png') });
    }
    if (want.includes(24) && !(await target(30)).placed && !(await target(40)).placed) {
      // フランスをはめた後、拡大したスイス（まだはまっていない）の範囲に入るフランス東部（ブザンソン付近）も緑のまま
      await mapCurrent();
      const bz = await api(() => { const p = WorldPuzzle.debug.screenOf(6.0, 47.25); return { ...p, rgb: WorldPuzzle.debug.mapPixel(p.x, p.y) }; });
      check(near(bz.rgb, GREEN), `はめたフランスは、拡大したスイスの型に欠けて見えない（ブザンソン付近 ${bz.rgb}）`);
      const it = await api(() => { const p = WorldPuzzle.debug.screenOf(8.6, 45.1); return { ...p, rgb: WorldPuzzle.debug.mapPixel(p.x, p.y) }; });
      check(near(it.rgb, GRAY), `出題前のイタリアの型（トリノ付近）もグレーのまま欠けない: ${it.rgb}`);
      await api(() => WorldPuzzle.debug.zoomTo(5, 45, 4));
      await mapCurrent();
      await page.screenshot({ path: path.join(outDir, '05-europe-france.png') });
      await fit();
    }
    if (round === nRounds) await page.screenshot({ path: path.join(outDir, '07-last.png') });
  }
  check(placedOk === 40, `全40か国を実際のドラッグではめた（地図上で緑 ${pixelOk}/40、操作: ${[...methodsUsed].join('・')}）`);
  check(kanaOk.length === 40 && kanaOk.every(Boolean), 'はめた後もその国のひらがな名が帯に残る（40か国）');
  check(rounds.length === nRounds && rounds.every((r, i) => JSON.stringify(r) === JSON.stringify(Array.from({ length: Math.min(B, 40 - i * B) }, (_, k) => i * B + k + 1))),
    `トレイは ${B}か国ずつ${nRounds}回、全部はまったら次の${B}か国（order 順）`);

  console.log('\n[完成]');
  {
    const st = await status();
    check(st.done && st.placed === 40 && st.tray.length === 0, '40か国すべてはまって完成');
    await sleep(600);
    check(await api(() => WorldPuzzle.debug.hasConfetti()), '紙吹雪が出る');
    const lastKana = (await kanaState()).lastText;
    const shown = (await api(() => document.body.innerText.replace(/\s/g, ''))).replace('あ', '').replace('Lv' + (LEVEL + 1), '');
    check(shown === lastKana, `完成の演出に文字はない（帯は最後にはめた国名「${lastKana}」のまま、ほかは「あ」と次のレベルの数字 Lv${LEVEL + 1} だけ）`);
    check((await status()).level === LEVEL && (await api(() => [WorldPuzzle.level().saved, localStorage.getItem('world-puzzle-level')])).join() === `${LEVEL + 1},${LEVEL + 1}`,
      `40か国はめたら（1回クリア）レベルが1つ上がって保存される（L${LEVEL} → L${LEVEL + 1}）`);
    await page.screenshot({ path: path.join(outDir, '08-complete.png') });
    await page.waitForFunction(() => !WorldPuzzle.debug.hasConfetti(), null, { timeout: 15000 });
    check((await api(() => WorldPuzzle.debug.confettiCount())) === 1, '紙吹雪は一度だけ');
    const v = await view();
    check(Math.abs(v.s - v.fitS) < 1e-6, '完成後は全体表示に戻る');
    const jp = await pixelAt('JPN'), br = await pixelAt('BRA'), ch = await pixelAt('CHE');
    check(near(jp.rgb, GREEN) && near(br.rgb, GREEN) && near(ch.rgb, GREEN), '完成後も地図が見えている（日本・ブラジル・スイスが緑）');
    await zoomWheel(683, 400, 2);
    check((await view()).s > v.s, '完成後も地図を拡大できる');
    await page.screenshot({ path: path.join(outDir, '09-after.png') });
    await fit();
  }

  console.log('\n[画面サイズの変更・性能]');
  {
    await page.setViewportSize({ width: 1024, height: 1366 });
    await sleep(300);
    await page.setViewportSize({ width: 1366, height: 1024 });
    await sleep(300);
    const mags2 = await api(() => WorldPuzzle.debug.magnified());
    check(JSON.stringify(mags2) === JSON.stringify(mags), '画面の向きを変えても最低サイズ化の拡大率は一定');
    const b = await api(() => WorldPuzzle.debug.benchmark(20));
    console.log(`  地図の全描き直し ${b.mapFull.toFixed(1)}ms（指を止めたとき）/ 操作途中の軽い描き直し ${b.mapLow.toFixed(1)}ms / パン1フレーム ${b.mapMove.toFixed(2)}ms / ピース（ロシア）1フレーム ${b.piece.toFixed(1)}ms`);
    check(b.mapMove < 2 && b.piece < 16 && b.mapLow < 25, 'パン・ピンチ・ドラッグの1フレームは軽い（ソフトウェア描画のヘッドレス Chromium で計測）');
  }

  console.log('\n[外部・音・エラー]');
  check(outside.length === 0, '外部リソースへのアクセスなし' + (outside.length ? ': ' + outside.join(', ') : ''));
  {
    const snd = await api(() => ({ webAudio: window.__webAudio, plays: window.__plays, first: window.__firstInput, log: WorldVoice.debug.log() }));
    const audioBase = root + 'audio/', hookBase = root + 'hooks/';
    // 音フック（BRIEF4）: hooks/ の {order2桁}_{ISO}.mp3（実際にあるファイル）。上の「ひらがな ON/OFF」でカナダを動かさずに離すのはタップなので、カナダの音フックが鳴る
    const isHook = (src) => src.startsWith(hookBase) && /^\d{2}_[A-Z]{3}\.mp3$/.test(src.slice(hookBase.length)) && HOOK_NAMES.has(src.slice(hookBase.length));
    // はまったときのカチッ（BRIEF7）: audio/snap.mp3（声の一覧の外の素材。細かい確認は tools/e2e-snap.cjs）
    const isSnap = (src) => src === audioBase + 'snap.mp3';
    const bad = snd.plays.filter((p) => !(p.src === 'silent' || isHook(p.src) || isSnap(p.src) || (p.src.startsWith(audioBase) && VOICE_NAMES.has(decodeURIComponent(p.src.slice(audioBase.length))))));
    check(snd.webAudio === 0, 'Web Audio・読み上げは使わない');
    check(snd.plays.length > 0 && bad.length === 0, `鳴らすのは audio/ の一覧にある MP3・hooks/ の音フック・はまったときのカチッ audio/snap.mp3（と解錠用の無音）だけ（再生 ${snd.plays.length} 回、うち音フック ${snd.plays.filter((p) => isHook(p.src)).length} 回・カチッ ${snd.plays.filter((p) => isSnap(p.src)).length} 回）` + (bad.length ? ': ' + bad.map((p) => p.src).join(', ') : ''));
    check(snd.first != null && snd.plays.length > 0 && snd.plays[0].t >= snd.first, '音はユーザーが最初に触った後にだけ鳴らす');
    // 最後にはめた国（最後の回は右から並べるので order 37）だけは placed の代わりに完成の音
    const holdIds = snd.log.filter((e) => e.kind === 'hold').map((e) => e.id);
    const holds = new Set(holdIds), lastHeld = holdIds[holdIds.length - 1];
    const placeds = new Set(snd.log.filter((e) => e.kind === 'placed').map((e) => e.id));
    const comps = snd.log.filter((e) => e.kind === 'complete');
    check(holds.size === 40 && Array.from({ length: 40 }, (_, i) => i + 1).every((o) => holds.has(o) && (o === lastHeld ? !placeds.has(o) : placeds.has(o))) && comps.length === 1,
      `全40か国で持ったとき hold・はまったとき placed を鳴らそうとした（最後にはめた ${lastHeld} は placed の代わりに完成の音1回。場面ごとの詳細は tools/e2e-voice.cjs）`);
  }
  check(consoleErrors.length === 0, 'コンソールエラーなし' + (missingAudioErrors ? `（まだ audio/ に無い音声の読み込み失敗 ${missingAudioErrors} 件は除く）` : '') + (consoleErrors.length ? ': ' + consoleErrors.join(' / ') : ''));

  await browser.close();
  console.log(`\nスクリーンショット: ${outDir}`);
  console.log(failures ? `NG ${failures} 件` : 'すべて OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
