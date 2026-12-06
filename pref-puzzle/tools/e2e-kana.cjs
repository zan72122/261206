// 県名のひらがな表示（BRIEF6）の E2E テスト（Playwright + Chromium）
//
//   node tools/e2e-kana.cjs [スクリーンショットの出力先]
//
// index.html を file:// で開き、時計を止めて（page.clock）時刻を進めながら確かめる。
//   [A] 初期: 固定UIは 音声・ひらがな「あ」・レベル の3個で、右上の同じ並び。「あ」は小さな丸ボタンで初期は ON。
//       帯はまだ出ていない。帯は #stage の中で #fx（持っているピース・お助けアイコン）の下、触っても地図を邪魔しない
//   [B] 持ったとき: トレイのピースを持つと、画面上部中央の帯に県名だけをひらがなで出す（BRIEF6.md の表どおり、接尾辞なし）。
//       半透明の白に濃い文字、丸ゴシック、40〜56px、字間 0.25em、ピル型。右上のボタンと重ならない
//   [C] 置けたとき: はまると同じ帯に出し直す。次のピースを持つまで（時間がたっても）出したまま
//   [D] 間違えて落とした・トレイに戻した: 最後に持った県のまま。次に持った県（タップ・指で触れたときも）に変わる
//   [E] 地図の視認性: 帯の上からでも地図を動かせる。持って動かしているピースは帯より上に見え、帯にかかる間は帯が薄くなる
//   [F] ON/OFF: 「あ」で OFF にすると帯を消し、持っても出さない。設定は保存され、読み込み直しても OFF のまま。
//       ON に戻すと最後に持った県をすぐ出す。音声の ON/OFF とは互いに影響しない
//   [G] 難易度と連動しない: L1・L30・L50・L80・L99 のどれでも同じに出る。新しい回を始めると帯を消す（ON/OFF はそのまま）
//   [H] 全47県 × 画面サイズ（iPad 横・縦、iPad mini、スマホ縦横）: 表どおりの文字が1行で画面に収まり、ボタンと重ならない
//   ページエラーなし
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const outDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'pref-puzzle-kana-'));
fs.mkdirSync(outDir, { recursive: true });
const LV_KEY = 'pref-puzzle-level';
const KANA_KEY = 'pref-puzzle-kana';
const URL_ = pathToFileURL(path.join(ROOT, 'index.html')).href;
const FIX = 'voice-toggle,kana-toggle,level-toggle';

// BRIEF6.md「ひらがな表記」の表
const BRIEF = (() => {
  const text = fs.readFileSync(path.join(ROOT, 'BRIEF6.md'), 'utf8');
  const sec = text.slice(text.indexOf('## ひらがな表記'));
  const t = {};
  for (const m of sec.matchAll(/(\d{2})([ぁ-ゖー]+)/g)) t[Number(m[1])] = m[2];
  return t;
})();
const NAMES = {};
JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'prefectures_simplified.geojson'), 'utf8')).features
  .forEach((f) => { NAMES[f.properties.id] = f.properties.name_ja; });
const nm = (id) => NAMES[id] || String(id);

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg);
  else { failures++; console.log('  NG   ' + msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(browser, { level = 1, kana = null, viewport = { width: 1366, height: 1024 }, context = null } = {}) {
  const ctx = context || await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true });
  if (!context) {
    await ctx.addInitScript(([k, v, kk, kv]) => {
      // 最初に開いたときだけ（読み込み直したときは保存された設定のまま）
      if (!localStorage.getItem('__e2e_seeded')) {
        localStorage.setItem(k, String(v));
        if (kv != null) localStorage.setItem(kk, kv); else localStorage.removeItem(kk);
        localStorage.setItem('__e2e_seeded', '1');
      }
    }, [LV_KEY, level, KANA_KEY, kana]);
  }
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.install();
  await page.goto(URL_);
  await page.evaluate(() => PrefPuzzle.ready);
  const api = (fn, arg) => page.evaluate(fn, arg);
  const cdp = await ctx.newCDPSession(page);
  const h = {
    page, context: ctx, errors, api,
    run: (ms) => page.clock.runFor(ms),
    kana: () => api(() => PrefKana.debug.state()),
    layout: () => api(() => PrefPuzzle.debug.layout()),
    view: () => api(() => PrefPuzzle.debug.view()),
    status: () => api(() => PrefPuzzle.status()),
    text: () => api(() => document.body.innerText.replace(/\s+/g, '')),
    async start(n) {
      await api((v) => PrefPuzzle.startRound(v), n);
      return h.trayReady();
    },
    async trayReady() {
      for (let i = 0; i < 100; i++) {
        const ok = await api(() => PrefPuzzle.debug.isIdle() && PrefPuzzle.debug.trayPieces().every((p) => p.state !== 'tray' || p.ready));
        if (ok) break;
        await h.run(100);
      }
      return (await api(() => PrefPuzzle.debug.trayPieces())).filter((p) => p.state === 'tray');
    },
    // マウスでピースを持ってドラッグを始め、トレイの上で止めて持ったままにする
    async hold(p) {
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      await page.mouse.move(p.x + 15, p.y - 10, { steps: 2 });
      const L = await h.layout();
      await page.mouse.move(Math.min(L.W - 40, Math.max(40, p.x)), L.mapH + L.lineH + 20, { steps: 3 });
      await h.run(500);
    },
    async release() { await page.mouse.up(); await h.run(600); },
    async placeHeld(id) {
      const t = await api((i) => PrefPuzzle.debug.target(i), id);
      await page.mouse.move(t.x, t.y, { steps: 4 });
      await page.mouse.up();
      await h.run(800);
    },
    // 地図の正解から遠い場所で離す（はまらずにトレイへ戻る）
    async missHeld(id) {
      const t = await api((i) => PrefPuzzle.debug.target(i), id), L = await h.layout();
      const x = t.x < L.W / 2 ? L.W - 90 : 90, y = t.y < L.mapH / 2 ? L.mapH - 70 : L.mapH * 0.4;
      await page.mouse.move(x, y, { steps: 4 });
      await page.mouse.up();
      await h.run(800);
    },
    async tapMouse(p) { await page.mouse.click(p.x, p.y); await h.run(600); },
    async tapTouch(p) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
      await h.run(80);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await h.run(600);
    },
    buttons: () => api(() => Array.from(document.querySelectorAll('button')).map((b) => {
      const r = b.getBoundingClientRect(), cs = getComputedStyle(b);
      return { id: b.id, x: r.x, y: r.y, w: r.width, h: r.height, text: b.innerText.trim(), pressed: b.getAttribute('aria-pressed'), radius: cs.borderTopLeftRadius };
    })),
    style: () => api(() => {
      const b = document.getElementById('kana-band'), cs = getComputedStyle(b);
      return {
        fontSize: parseFloat(cs.fontSize), letterSpacing: parseFloat(cs.letterSpacing), fontFamily: cs.fontFamily, fontWeight: cs.fontWeight,
        bg: cs.backgroundColor, color: cs.color, radius: parseFloat(cs.borderTopLeftRadius), pointerEvents: cs.pointerEvents,
        inStage: b.parentElement.id, next: b.nextElementSibling && b.nextElementSibling.id, whiteSpace: cs.whiteSpace
      };
    }),
  };
  return h;
}

const rgba = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); const v = m ? m[1].split(',').map(Number) : [0, 0, 0, 1]; return { r: v[0], g: v[1], b: v[2], a: v.length > 3 ? v[3] : 1 }; };
const overlap = (a, b, gap = 0) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

(async () => {
  const browser = await chromium.launch();
  const ids = Object.keys(BRIEF).map(Number);
  check(ids.length === 47 && ids.every((id, i) => id === i + 1), `BRIEF6.md の表を読めた（${ids.length}県）`);

  // ================= A =================
  console.log('\n[A] 初期表示と固定UI（L1、保存なし）');
  const h = await open(browser, { level: 1 });
  {
    const ui = await h.buttons();
    check(ui.map((b) => b.id).join() === FIX, `固定UIは音声・ひらがな・レベルの3個（${ui.map((b) => b.id).join(', ')}）`);
    const [v, k, l] = ui;
    check(k.text === 'あ' && k.w <= 44 && k.h <= 44 && k.radius === '50%', `ひらがなのボタンは「あ」1文字の小さな丸ボタン（${k.w}×${k.h}px）`);
    check(v.y === k.y && k.y === l.y && k.y < 30 && v.x > k.x + k.w && k.x > l.x + l.w, '右上の同じ並び（右から 音声・あ・レベル）で、重ならない');
    check(k.pressed === 'true' && (await api(h, () => PrefKana.isEnabled())) && (await h.kana()).stored === null, '初期は ON（何も保存されていない）');
    const ks = await h.kana();
    check(!ks.visible && (await h.text()) === 'あLv1', `ピースを持つまでは帯を出さない（画面の文字は「${await h.text()}」）`);
    const st = await h.style();
    check(st.inStage === 'stage' && st.next === 'fx' && st.pointerEvents === 'none', '帯は #stage の中で #fx（ピース・お助けアイコン）のすぐ下。触っても地図を邪魔しない（pointer-events: none）');
  }

  // ================= B =================
  console.log('\n[B] 持ったとき');
  let tray = await h.trayReady();
  {
    const p = tray[0];
    await h.page.mouse.move(p.x, p.y);
    await h.page.mouse.down();
    await h.run(16);
    let ks = await h.kana();
    check(ks.visible && ks.text === BRIEF[p.id], `${nm(p.id)}を持った瞬間に帯へ「${ks.text}」（表は「${BRIEF[p.id]}」）`);
    await h.page.mouse.move(p.x + 15, p.y - 10, { steps: 2 });
    const L = await h.layout();
    await h.page.mouse.move(L.W / 2, L.mapH * 0.6, { steps: 3 });
    await h.run(500);
    ks = await h.kana();
    check(ks.visible && ks.text === BRIEF[p.id] && ks.shows === 1, 'ドラッグ中も同じ県名のまま（出し直さない）');
    const st = await h.style();
    const fsz = Math.min(56, Math.max(40, L.W * 0.04));
    check(Math.abs(st.fontSize - fsz) < 0.6 && st.fontSize >= 40 && st.fontSize <= 56, `文字の大きさ ${st.fontSize.toFixed(1)}px（画面幅 ${L.W}px に応じて 40〜56px）`);
    check(Math.abs(st.letterSpacing / st.fontSize - 0.25) < 0.01, `字間 ${(st.letterSpacing / st.fontSize).toFixed(2)}em`);
    check(/^"?Hiragino Maru Gothic ProN/.test(st.fontFamily) && /Zen Maru Gothic|M PLUS Rounded|Kosugi Maru/.test(st.fontFamily), '丸ゴシック系のフォント指定（ヒラギノ丸ゴ → ほかの丸ゴシック → 一般のゴシック）');
    const bg = rgba(st.bg), fg = rgba(st.color);
    check(bg.r === 255 && bg.g === 255 && bg.b === 255 && bg.a > 0.5 && bg.a < 0.95, `背景は半透明の白（不透明度 ${bg.a}）`);
    check(fg.r < 80 && fg.g < 80 && fg.b < 80, `文字は濃い色（${st.color}）`);
    check(st.radius >= ks.rect.h / 2 - 0.5 && st.whiteSpace === 'nowrap', 'ピル型の帯で、1行');
    check(Math.abs(ks.rect.x + ks.rect.w / 2 - L.W / 2) < 1 && ks.rect.y >= 0 && ks.rect.y < 20 && !ks.low, `画面上部中央（中心 x=${(ks.rect.x + ks.rect.w / 2).toFixed(0)} / 画面幅 ${L.W}、上端 y=${ks.rect.y}）`);
    const ui = await h.buttons();
    check(ui.every((b) => !overlap(ks.rect, b, 8)), '右上のボタンと重ならない');
    check((await h.text()) === BRIEF[p.id] + 'あLv1', `画面の文字は県名のひらがなと「あ」とLv1（${await h.text()}）`);
    await h.page.screenshot({ path: path.join(outDir, 'kana_hold.png') });

    // ================= C =================
    console.log('\n[C] 置けたとき・次に持つまで出したまま');
    await h.placeHeld(p.id);
    ks = await h.kana();
    check((await h.status()).placed === 1, `${nm(p.id)}がはまった`);
    check(ks.visible && ks.text === BRIEF[p.id] && ks.shows === 2, `はまったときにも「${ks.text}」を出し直す（出した回数 ${ks.shows}）`);
    await h.page.screenshot({ path: path.join(outDir, 'kana_placed.png') });
    await h.run(120000);
    ks = await h.kana();
    check(ks.visible && ks.text === BRIEF[p.id], '2分たっても、次のピースを持つまで出したまま');
  }

  // ================= D =================
  console.log('\n[D] 間違えて落とした・トレイに戻した・タップ');
  tray = await h.trayReady();
  {
    const [b, c, d, e] = tray;
    await h.hold(b);
    check((await h.kana()).text === BRIEF[b.id], `次のピース（${nm(b.id)}）を持つと「${BRIEF[b.id]}」に変わる`);
    await h.missHeld(b.id);
    let st = await h.status(), ks = await h.kana();
    check(st.tray.includes(b.id) && ks.visible && ks.text === BRIEF[b.id], `地図の違う場所で落としてトレイに戻っても「${ks.text}」のまま`);
    await h.run(60000);
    check((await h.kana()).text === BRIEF[b.id], '時間がたっても最後に持った県のまま');
    tray = await h.trayReady();
    const c2 = tray.find((x) => x.id === c.id);
    await h.hold(c2);
    await h.release(); // トレイの上で離す
    ks = await h.kana();
    check(ks.visible && ks.text === BRIEF[c.id], `持ってトレイの上で離しても「${ks.text}」のまま`);
    tray = await h.trayReady();
    await h.tapMouse(tray.find((x) => x.id === d.id));
    ks = await h.kana();
    check(ks.visible && ks.text === BRIEF[d.id], `タップ（触って持ち上がる）でも「${ks.text}」に変わる`);
    tray = await h.trayReady();
    await h.tapTouch(tray.find((x) => x.id === e.id));
    ks = await h.kana();
    check(ks.visible && ks.text === BRIEF[e.id], `指で触れても「${ks.text}」に変わる`);
  }

  // ================= E =================
  console.log('\n[E] 地図の視認性');
  {
    let ks = await h.kana();
    const L = await h.layout();
    const cx = ks.rect.x + ks.rect.w / 2, cy = ks.rect.y + ks.rect.h / 2;
    const v0 = await h.view();
    await h.page.mouse.move(cx, cy);
    await h.page.mouse.down();
    await h.page.mouse.move(cx + 60, cy + 120, { steps: 5 });
    await h.page.mouse.up();
    await h.run(300);
    const v1 = await h.view();
    check(Math.abs(v1.tx - v0.tx - 60) < 2 && Math.abs(v1.ty - v0.ty - 120) < 2, `帯の上から地図をドラッグして動かせる（${(v1.tx - v0.tx).toFixed(0)}, ${(v1.ty - v0.ty).toFixed(0)}px）`);
    await api(h, () => PrefPuzzle.debug.fit());
    await h.run(300);
    tray = await h.trayReady();
    const p = tray[0];
    await h.hold(p);
    ks = await h.kana();
    check(!ks.dodging, 'トレイの上で持っている間は帯はそのまま');
    await h.page.mouse.move(cx, cy + 10, { steps: 6 });
    await h.run(100);
    await sleep(350); // CSS の transition（実時間）
    ks = await h.kana();
    check(ks.dodging && ks.opacity < 0.3, `持って動かしているピースが帯にかかると、帯を薄くして下の地図を見せる（不透明度 ${ks.opacity}）`);
    // 帯にかかっている部分で、ピースが帯より上に見える（画面の色が #fx に描いたピースの色と同じ）
    const pt = await api(h, ([r]) => {
      for (let y = r.y + 4; y < r.y + r.h - 4; y += 3) for (let x = r.x + 4; x < r.x + r.w - 4; x += 3) {
        const q = PrefPuzzle.debug.fxPixel(x, y);
        if (q[3] === 255) return { x: Math.round(x), y: Math.round(y), c: q };
      }
      return null;
    }, [ks.rect]);
    let seen = null;
    if (pt) {
      const buf = await h.page.screenshot({ clip: { x: pt.x, y: pt.y, width: 1, height: 1 } });
      seen = await api(h, (b64) => new Promise((res) => {
        const img = new Image();
        img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); x.drawImage(img, 0, 0); res(Array.from(x.getImageData(0, 0, 1, 1).data)); };
        img.src = 'data:image/png;base64,' + b64;
      }), buf.toString('base64'));
    }
    check(pt && seen && Math.abs(seen[0] - pt.c[0]) + Math.abs(seen[1] - pt.c[1]) + Math.abs(seen[2] - pt.c[2]) < 12,
      `帯にかかったピースは帯より上に見える（画面 ${seen && seen.slice(0, 3)} ＝ ピース ${pt && pt.c.slice(0, 3)}）`);
    await h.page.screenshot({ path: path.join(outDir, 'kana_dodge.png') });
    await h.page.mouse.move(L.W / 2, L.mapH * 0.7, { steps: 6 });
    await h.run(100);
    await sleep(350);
    ks = await h.kana();
    check(!ks.dodging && ks.opacity === 1, '帯から離れると元の濃さに戻る');
    await h.page.mouse.move(cx, cy + 10, { steps: 6 });
    await h.release();
    await sleep(350);
    ks = await h.kana();
    check(!ks.dodging && ks.opacity === 1 && ks.text === BRIEF[p.id], '離すと元の濃さに戻り、県名はそのまま');
  }

  // ================= F =================
  console.log('\n[F] 「あ」ボタンで ON/OFF（保存する）');
  {
    const before = await h.kana();
    await h.page.click('#kana-toggle');
    await h.run(50);
    let ks = await h.kana();
    let ui = await h.buttons();
    check(!ks.enabled && !ks.visible && ks.stored === '0' && ui[1].pressed === 'false', 'OFF にすると帯をすぐ消し、設定を保存する');
    check((await api(h, () => getComputedStyle(document.getElementById('kana-toggle'), '::after').content)) !== 'none', 'OFF のときは「あ」に斜線');
    check((await h.text()) === 'あLv1', 'OFF の間は画面に県名を出さない');
    check(await api(h, () => PrefVoice.isEnabled()), '音声は ON のまま（互いに影響しない）');
    await h.page.screenshot({ path: path.join(outDir, 'kana_off.png'), clip: { x: 1366 - 220, y: 0, width: 220, height: 64 } });
    tray = await h.trayReady();
    const p = tray[0];
    await h.hold(p);
    ks = await h.kana();
    check(!ks.visible && ks.lastId === p.id, `OFF の間は持っても出さない（${nm(p.id)}）`);
    await h.placeHeld(p.id);
    ks = await h.kana();
    check(!ks.visible && (await h.status()).placed >= 2, 'OFF の間ははまっても出さない');
    await h.page.click('#kana-toggle');
    await h.run(50);
    ks = await h.kana();
    check(ks.enabled && ks.visible && ks.text === BRIEF[p.id] && ks.stored === '1', `ON に戻すと最後の県（${ks.text}）をすぐ出し、設定を保存する`);
    await h.page.click('#voice-toggle');
    await h.run(50);
    tray = await h.trayReady();
    await h.hold(tray[0]);
    ks = await h.kana();
    check(!(await api(h, () => PrefVoice.isEnabled())) && ks.visible && ks.text === BRIEF[tray[0].id], '音声を OFF にしても、ひらがなは出る');
    await h.release();
    await h.page.click('#voice-toggle');
    await h.page.click('#kana-toggle');
    await h.run(50);
    check(!(await h.kana()).enabled && before.enabled, 'もう一度 OFF にする');
    // 読み込み直しても OFF のまま（保存の直後だと、マシンが重いときに Chromium の localStorage の書き込みが
    // 新しいページにまだ届かないことがあるので少し待つ）
    await sleep(500);
    const p2 = await open(browser, { context: h.context });
    ks = await p2.kana();
    ui = await p2.buttons();
    check(!ks.enabled && ks.stored === '0' && ui[1].pressed === 'false', '読み込み直しても OFF のまま（保存した設定）');
    tray = await p2.trayReady();
    await p2.hold(tray[0]);
    check(!(await p2.kana()).visible, '読み込み直したあとも、OFF の間は持っても出さない');
    await p2.release();
    await p2.page.click('#kana-toggle');
    await p2.run(50);
    tray = await p2.trayReady();
    await p2.hold(tray[0]);
    ks = await p2.kana();
    check(ks.enabled && ks.visible && ks.text === BRIEF[tray[0].id] && ks.stored === '1', 'ON にすると、また持ったときに出る');
    await p2.release();
    check(p2.errors.length === 0, 'ページエラーなし（読み込み直したページ）');
    await p2.page.close();
  }

  // ================= G =================
  console.log('\n[G] 難易度と連動しない');
  {
    // このページは [F] の最後で OFF にしたままなので ON に戻す（別のタブで ON にした設定は、このタブには伝わらない）
    if (!(await h.kana()).enabled) { await h.page.click('#kana-toggle'); await h.run(50); }
    const rows = [];
    for (const n of [1, 30, 50, 80, 99]) {
      tray = await h.start(n);
      let ks = await h.kana();
      const cleared = !ks.visible && ks.lastId === null && ks.enabled;
      const p = tray[0];
      await h.hold(p);
      ks = await h.kana();
      const held = ks.visible && ks.text === BRIEF[p.id];
      await h.placeHeld(p.id);
      ks = await h.kana();
      const placed = (await h.status()).placed === 1 && ks.visible && ks.text === BRIEF[p.id];
      rows.push({ n, ok: cleared && held && placed, txt: ks.text });
      if (n === 99) await h.page.screenshot({ path: path.join(outDir, 'kana_L99.png') });
    }
    console.log('       ' + rows.map((r) => `L${r.n}:${r.txt}`).join(' '));
    check(rows.every((r) => r.ok), '新しい回を始めると帯を消し（ON のまま）、どのレベルでも持ったとき・はまったときに出る');
    // レベルを選ぶ画面を開く（持っているピースは戻る）→ 帯はそのまま。別のレベルを選ぶと新しい回で消える
    tray = await h.trayReady();
    await h.hold(tray[0]);
    await api(h, () => document.getElementById('level-toggle').click()); // 大人がもう一方の手で押す（持っているピースはトレイに戻る）
    await h.page.mouse.up();
    await h.run(200);
    let ks = await h.kana();
    check(ks.visible && ks.text === BRIEF[tray[0].id], 'レベルを選ぶ画面を開いても帯はそのまま');
    await h.page.click('.level-cell[data-level="40"]');
    await h.run(200);
    const confirm = await api(h, () => !!document.querySelector('[data-choice="restart"]'));
    if (confirm) await h.page.click('[data-choice="restart"]'); // 途中なので確認が出る →「レベルを変える」
    await h.run(200);
    ks = await h.kana();
    check((await h.status()).level === 40 && !ks.visible && ks.enabled, 'レベルを変えて新しい回を始めると帯を消す（ON/OFF はそのまま）');
  }
  check(h.errors.length === 0, 'ページエラーなし' + (h.errors.length ? ': ' + h.errors.join(' | ') : ''));
  await h.context.close();

  // ================= H =================
  console.log('\n[H] 全47県 × 画面サイズ');
  const VPS = [
    { width: 1366, height: 1024, label: 'iPad Pro 12.9 横' },
    { width: 1024, height: 1366, label: 'iPad Pro 12.9 縦' },
    { width: 1180, height: 820, label: 'iPad Air 横' },
    { width: 1133, height: 744, label: 'iPad mini 横' },
    { width: 744, height: 1133, label: 'iPad mini 縦' },
    { width: 390, height: 844, label: 'スマホ縦' },
    { width: 844, height: 390, label: 'スマホ横' },
  ];
  for (const vp of VPS) {
    const g = await open(browser, { level: 50, viewport: { width: vp.width, height: vp.height } });
    // レベルのボタンがいちばん広い（Lv99→98 の予約表示）ときでも重ならないか確かめる
    for (const wide of [false, true]) {
      if (wide) { await g.start(99); await api(g, () => PrefPuzzle.setPending(98)); await g.run(50); }
      const res = await api(g, () => {
        const out = [], ui = Array.from(document.querySelectorAll('button')).map((b) => b.getBoundingClientRect());
        for (let id = 1; id <= 47; id++) {
          PrefKana.show(id);
          const s = PrefKana.debug.state(), fsz = parseFloat(getComputedStyle(document.getElementById('kana-band')).fontSize);
          const hit = ui.some((q) => s.rect.x < q.right + 8 && q.left < s.rect.x + s.rect.w + 8 && s.rect.y < q.bottom + 8 && q.top < s.rect.y + s.rect.h + 8);
          out.push({ id, text: s.text, x: s.rect.x, w: s.rect.w, h: s.rect.h, y: s.rect.y, low: s.low, fsz, hit });
        }
        PrefKana.clear();
        return { out, W: innerWidth };
      });
      const bad = res.out.filter((r) => r.text !== BRIEF[r.id] || r.x < 0 || r.x + r.w > res.W || r.h > r.fsz * 1.6 || r.hit || r.fsz < 40 || r.fsz > 56);
      const widest = res.out.reduce((a, b) => (b.w > a.w ? b : a));
      const lows = res.out.filter((r) => r.low).length;
      check(bad.length === 0, `${vp.label} ${vp.width}×${vp.height}${wide ? '（Lv99→98）' : ''}: 47県とも表どおり1行で画面内、ボタンと重ならない（${res.out[0].fsz.toFixed(0)}px、最大幅 ${widest.text} ${widest.w.toFixed(0)}px、ボタンの下に下げた県 ${lows}）` +
        (bad.length ? ' NG: ' + bad.map((r) => `${r.id}:${r.text}`).join(' ') : ''));
    }
    if (vp.width === 390) {
      tray = await g.start(50);
      await g.hold(tray[0]);
      await g.page.screenshot({ path: path.join(outDir, 'kana_phone.png') });
      await g.release();
    }
    check(g.errors.length === 0, `${vp.label}: ページエラーなし`);
    await g.context.close();
  }

  await browser.close();
  console.log(`\nスクリーンショット: ${outDir}`);
  console.log(failures ? `NG: ${failures} 件` : 'OK: すべて合格');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

function api(h, fn, arg) { return h.page.evaluate(fn, arg); }
