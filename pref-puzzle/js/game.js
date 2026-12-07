/*
 * game.js — 都道府県パズル本体（文字なし・音なし）。
 *
 * 描画は Canvas 3層:
 *   #map  … 地図（未配置はグレー、配置済みは緑）。画面より一回り大きく描いておき、
 *            パン・ピンチ中は描き直さずに CSS transform（GPU合成）で動かす。
 *            指を止めた／離したとき、ずれが大きくなったときだけ描き直す。
 *   #tray … 下部トレイ（4県ずつ）。配り直し・出し入れのときだけ描き直す
 *   #fx   … 持っているピース、はまった瞬間の光、紙吹雪。前回描いた範囲だけ消して描く
 * 形状と吸着判定は geo.js（PrefGeo）。難易度（レベル1〜99）の中身は difficulty.js（PrefLevel）、
 * レベルの数字ボタンと選ぶ画面は level.js。ここでは各易化（自動ズーム・ヒントの光・トレイの数と出題順・
 * 境界線の表示）をゲームに当てはめ、レベルの保存と、クリアでの1段階アップを行う。
 *
 * タップとドラッグ（BRIEF4）: トレイのピースは触ったらすぐ指に付いて浮く（見た目は今まで通り）。
 *   指が TAP_SLOP 以上動いたらドラッグの始まりで、県名ボイス（hold）と難易度の介助（自動ズーム・光・境界線）を始める。
 *   動かさずに離したらタップで、ピースはトレイに戻り、その県の音フック（hook）を鳴らす（はめる判定・励ましはしない）。
 *
 * お助けアイコン（BRIEF5、提示のしかたは BRIEF5R）: プレイヤーが何もしなくても、回の始めからトレイの左端のピースから順に、
 *   1ピースずつ「その県の正解のまわりの県に、その県自身のアイコン（data/hint_icons.js = hint_icons/icon_{コード}.svg）」を
 *   遠い県 → 近い県 →（囲みまで行く巡なら）正解の4隅 の順に1つずつ #fx に出す（自動提示）。1ピース分が終わったら消して
 *   右隣のピースへ、右端まで行ったら左端に戻って繰り返す。ピースを持っても止めず、持ったピースに切り替えもしない。
 *   ペースは固定（1秒で1つ目、1.5秒ごと、最後のアイコンから2秒見せて次へ）。4隅の囲みまで行くのは、前半は毎回・
 *   中盤はそのピースの2巡目から・後半は3巡目から（difficulty.js の params().icons）。提示中のピースがはまったら打ち切って次へ、
 *   トレイを配り直したら左端から数え直す。どこに・どの順に出すかは hints.js（PrefHints）。音声の ON/OFF とは無関係。
 * - 県名のひらがな表示（BRIEF6）: ピースを持った（トレイのピースに触れた）とき と はまったとき に、kana.js（PrefKana）の
 *   画面上部中央の帯へ県名だけをひらがなで出す。次のピースを持つまで出したまま（間違えて落としても最後に持った県のまま）。
 *   新しい回を始めると消す。難易度とは連動せず、ON/OFF は「あ」ボタン（kana.js）。
 * - やさしいモード（BRIEF8、2歳向け）: レベル1〜99 とは別の独立モード（ON/OFF は level.js の Lv ボタンの長押し、localStorage に保存）。
 *   介助はレベル1と同じ最強側（difficulty.js の easyParams）に、強い吸着（通常の約2.75倍の範囲で、近くで離せばはまる）と、
 *   ドラッグ中のピースが正解の位置に近づくほど、その位置が強く光る介助（正解の光）を足す。やさしいモードで遊んだ回は、
 *   完成してもレベルを上げず、保存してあるレベルも変えない。途中で切り替えたときは、今の回はそのままで介助だけ切り替える
 *  （1県もはめていない・完成した後なら、その場で新しい回を始める）。
 * - はまる感触（BRIEF7、全レベル共通）: 離すと正解位置へだんだん速く吸い込まれ、少し小さく沈みながら影が消える（SNAP_MS）。
 *   はまった瞬間に、カチッ（voice.js の placed がカチッ → 県名の順に鳴らす）・一瞬の光（FLASH_MS: 県全体が白く光り、
 *   ふちの光が外へ広がって消える）・沈んだピースが元の大きさへ戻る動き（SETTLE_MS）を同じフレームで始める。
 * - 回答済みを隠す（BRIEF9、難易度の軸。全フェーズに付く）: 次のピースを持った（ドラッグが始まった）とき、はまった県全体から
 *   round(はまった数 × 率) 県を選び直し、まだの県と同じ灰色（境界線の見せ方も、まだの県と同じ）で描く（hidden）。
 *   内部ではまったまま（ピースはトレイに戻らず、判定・進行・完成には関わらない）。直前にはめた県は次を持つまで緑のまま。
 *   率はレベルのフェーズごとに 0%→100%（difficulty.js の params().hide）。完成したら隠しを解いて全県を緑で見せる。
 *   やさしいモードでは率 0%（途中で ON にしたらその場で全部見せる）。
 */
(function () {
  'use strict';

  var Geo = window.PrefGeo;
  var Lv = window.PrefLevel;
  var Hints = window.PrefHints;

  // 音声（voice.js / BRIEF2）。読み込まれていなくても、例外が起きてもゲームは止めない
  function voice(kind, id) {
    var V = window.PrefVoice;
    if (!V || typeof V[kind] !== 'function') return;
    try { V[kind](id); } catch (_) { /* 無音で続行 */ }
  }

  // 県名のひらがな表示（kana.js / BRIEF6）。読み込まれていなくても、例外が起きてもゲームは止めない
  function kana(kind, id) {
    var K = window.PrefKana;
    if (!K || typeof K[kind] !== 'function') return;
    try { K[kind](id); } catch (_) { /* 表示なしで続行 */ }
  }

  var COLORS = {
    sea: '#f2f2f2',
    land: '#cdcdcd',
    border: '#555555',
    placed: '#52ab17',
    piece: '#4aa50e',
    pieceEdge: '#3b8c09',
    shadow: 'rgba(0, 0, 0, 0.2)',
    trayBg: '#e6e6e6',
    trayLine: '#4aa80c'
  };
  var CONFETTI_COLORS = ['#ff4d4d', '#ffb400', '#3fa9f5', '#ff7ac6', '#8e5cf7', '#2ec4b6', '#ff8c1a', '#ffe14d', '#5fd35f'];

  var MAX_DPR = 2;
  var MAX_CANVAS_PX = 16e6;  // iOS Safari の Canvas 1枚あたりの上限（約1677万px）より少し小さく
  var HELD_LIFT = 6;         // 持っているピースの影のずれ[px]（浮いて見える）
  var TOUCH_LIFT = 28;       // 指で持つときはピースを少し上に浮かせ、指で隠れないようにする[px]
  var TAP_SLOP = { mouse: 5, other: 10 }; // 触った所からこれ以上動いたらドラッグ、動かさずに離したらタップ（BRIEF4）[px]
  var LIFT_MS = 150, SNAP_MS = 160, RETURN_MS = 280;
  // はまる感触（BRIEF7）: 離すと正解位置へ吸い込まれ（SNAP_MS、だんだん速く・少し小さく沈みながら影が消える）、
  // はまった瞬間にカチッ（voice.js）と光（FLASH_MS）。沈んだピースは SETTLE_MS で元の大きさへ戻り、地図の県に溶け込む
  var SINK = 0.9;            // 吸い込まれて沈んだときの大きさ（正解の大きさに対する比）
  var SETTLE_MS = 260;       // 沈んだピースが元の大きさへ戻る時間
  var FLASH_MS = 380;        // 一瞬の光（県全体が白く光り、ふちの光が少し外へ広がって消える）
  var FLASH_FILL = 0.85, FLASH_RING = 0.9, FLASH_RING_PX = [3, 12]; // 光の強さ（はまった瞬間）とふちの光の太さ[px]
  var RECESS_ALPHA = 0.3, SINK_DARK = 0.18; // 沈んだところの暗さ（正解の県のくぼみ／ピース）
  var POP_MS = 340, POP_STAGGER = 70, DEAL_DELAY = 260;
  var ZOOM_MIN = 0.85, ZOOM_MAX = 14; // 全体表示の倍率に対する比
  var OVERSCAN = 0.18;       // 地図を画面外にも描いておく幅（画面の長辺に対する比）
  var REST_MS = 120;         // 操作がこの時間止まったら地図をくっきり描き直す
  var STALE_MS = 100;        // 操作中に描き直すときの最短間隔
  var STALE_K = [0.8, 1.3];  // 描いたときとの拡大率の比がこの範囲を外れたら描き直す
  // 難易度（BRIEF3）
  var LEVEL_KEY = 'pref-puzzle-level';
  var EASY_KEY = 'pref-puzzle-easy'; // やさしいモード（BRIEF8）の ON/OFF（'1' / '0'）
  // やさしいモードの「正解の光」: ドラッグ中のピースの中心と正解の位置の距離 d（画面上）で強さを決める。
  //   d ≥ r0 で光なし → 近づくほど強く → d ≤ r1（離せばはまる範囲）でいちばん強く、ゆっくり脈打つ
  //   r1 = やさしいモードの吸着の範囲、r0 = max(r1 × far, 画面の短辺 × farMin)
  var EASY_GLOW = { far: 3, farMin: 0.3, fill: 0.8, line: [2, 7], pulseMs: 700, color: '#ffd84d', edge: '#ff9f1a' };
  var ZOOM_IN_MS = 380, ZOOM_BACK_MS = 450; // 自動ズームで寄る／元の表示へ戻る時間
  var GLOW_COLOR = '#fff7cc', GLOW_IN_MS = 150, GLOW_OUT_MS = 150;
  var HINT_IN_MS = 260, HINT_OUT_MS = 180; // お助けアイコンが出る（ふくらむ）／消える時間

  var stage = document.getElementById('stage');
  var mapCanvas = document.getElementById('map');
  var trayCanvas = document.getElementById('tray');
  var fxCanvas = document.getElementById('fx');
  var probe = document.getElementById('safe-probe');
  var mctx = mapCanvas.getContext('2d');
  var tctx = trayCanvas.getContext('2d');
  var fctx = fxCanvas.getContext('2d');

  var world = null;
  var L = { W: 0, H: 0, dpr: 1, M: 0, mapH: 0, trayTop: 0, trayH: 0, lineH: 6, barH: 12, bodyTop: 0, bodyH: 0 };
  var view = { s: 1, tx: 0, ty: 0, fitS: 0 };
  var mapR = { s: 0, tx: 0, ty: 0, at: 0, transform: '' }; // 地図キャンバスを描いたときの view
  var game = { order: [], next: 0, batch: [], batchSize: 4, placed: 0, done: false, dealAt: 0, easyRound: false };
  var active = null;     // 持っている／動いているピース
  var viewAnim = null;   // 完成時に全体表示へ戻す動き
  var flashes = [];
  var settles = [];      // はまった直後、沈んだところから元の大きさへ戻っているピース（BRIEF7）
  var snapCount = 0;     // 検証用: この回で、はまる感触（戻り・光）を出した回数
  var confetti = null;
  var dirty = { map: true, tray: true, fx: true };
  var newlyPlaced = [];  // 地図に追加で描く県
  var fxPrev = null;     // 前フレームに #fx へ描いた範囲
  var pointers = new Map(); // 地図を動かしている指/マウス
  var gesture = null;
  var lastInputAt = 0;
  var lastPointerType = '';
  var raf = 0;
  // 難易度: round = 今の回のレベル、pending = 途中で「続ける」を選んで予約した次の回のレベル、
  // saved = 保存してあるレベル（次にページを開いたときの回のレベル。クリアすると次のレベルになる）
  var lv = { round: 1, pending: null, saved: 1, P: null };
  var easy = false;       // やさしいモード（BRIEF8）。lv.round / saved はそのまま（レベルとは別）
  var easyGlow = null;    // やさしいモードの正解の光: 最後に描いた状態 { id, d, r0, r1, k, ready, alpha }
  var levelListeners = [];
  var zoomHome = null;    // 自動ズームする前の表示（選択が終わったらここへ戻す）
  var glow = null;        // ヒントの光
  var selBorders = null;  // 持っている間だけ境界線を描く県（{ all: true } または { ids: {id: true} }）
  var mapForce = false;   // 境界線の描き方が変わったので地図を描き直す
  var hidden = {};        // 回答済みを隠す（BRIEF9）: はまっているが、まだの県と同じ灰色で描く県 { id: true }
  var hideCount = 0;      // 隠す県を選び直した回数（検証用）
  var landPath = null, halfPaths = {}, halfBoxes = {};
  var hint = null;        // お助けアイコン: いま提示しているピース { t0, end, id, pass, cfg, list: [出すアイコン], until, surround }
  var hintOld = null;     // 消えている途中の、前のピースの提示
  var auto = null;        // 自動提示の進み { pos: 次に見るトレイの位置（左端 0）, nextAt: 次のピースの提示を始める時刻 }
  var hintPass = {};      // 県 id → この回で何巡目まで提示したか
  var hintsOn = true;     // 検証用: 自動提示を止められる（ほかの易化を #fx の画素で確かめるテストで、アイコンが重ならないように）
  var hintTimer = 0, hintDue = Infinity; // 次のアイコン・次のピースの時刻に描き直すためのタイマー
  var hintAnim = false;   // アイコンがふくらんでいる／消えている途中
  var hintImg = {};       // 県 id → { img, ok, bmp: {大きさ: 描いておいた canvas} }

  var resolveReady;
  var ready = new Promise(function (r) { resolveReady = r; });

  // ---------- utils ----------
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
  function easeInOutCubic(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function easeOutBack(t) { var c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
  // 吸い込まれる動き: 離した直後から動き出し、だんだん速くなって正解位置に吸い付く
  function easeSuck(t) { return 0.3 * t + 0.7 * t * t; }
  function now() { return performance.now(); }
  function toScreen(x, y) { return [x * view.s + view.tx, y * view.s + view.ty]; }
  function toWorld(sx, sy) { return [(sx - view.tx) / view.s, (sy - view.ty) / view.s]; }
  function toWorldWith(v, sx, sy) { return [(sx - v.tx) / v.s, (sy - v.ty) / v.s]; }

  function toPath(parts) {
    var path = new Path2D();
    parts.forEach(function (part) {
      part.rings.forEach(function (r) {
        path.moveTo(r[0], r[1]);
        for (var i = 2; i < r.length; i += 2) path.lineTo(r[i], r[i + 1]);
        path.closePath();
      });
    });
    return path;
  }

  // 矩形 [x0, y0, x1, y1] の和
  function unite(a, b) {
    if (!a) return b;
    if (!b) return a;
    return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
  }

  // ---------- layout ----------
  function readSafeBottom() {
    var v = parseFloat(getComputedStyle(probe).paddingBottom);
    return isFinite(v) ? v : 0;
  }

  function sizeCanvas(c, left, top, w, h) {
    c.width = Math.max(1, Math.round(w * L.dpr));
    c.height = Math.max(1, Math.round(h * L.dpr));
    c.style.width = w + 'px';
    c.style.height = h + 'px';
    c.style.left = left + 'px';
    c.style.top = top + 'px';
  }

  function layout() {
    var W = Math.max(1, window.innerWidth), H = Math.max(1, window.innerHeight);
    L.W = W;
    L.H = H;
    L.dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR, Math.sqrt(MAX_CANVAS_PX / (W * H)));
    L.lineH = 6;
    L.barH = Math.round(12 + readSafeBottom());
    L.bodyH = Math.round(clamp(H * 0.17, 104, 210));
    L.trayH = L.lineH + L.bodyH + L.barH;
    L.mapH = Math.max(1, H - L.trayH);
    L.trayTop = L.mapH;
    L.bodyTop = L.mapH + L.lineH;
    L.M = Math.round(Math.max(W, L.mapH) * OVERSCAN);
    while (L.M > 0 && (W + 2 * L.M) * (L.mapH + 2 * L.M) * L.dpr * L.dpr > MAX_CANVAS_PX) L.M = Math.floor(L.M * 0.8);
    // 地図は四方に M だけはみ出して描く（下側はトレイの裏に隠れる）
    sizeCanvas(mapCanvas, -L.M, -L.M, W + 2 * L.M, L.mapH + 2 * L.M);
    sizeCanvas(trayCanvas, 0, L.mapH, W, L.trayH);
    sizeCanvas(fxCanvas, 0, 0, W, H);
    mapR.s = 0; // 描き直しが必要
    fxPrev = null;
    layoutSlots();
    dirty.map = dirty.tray = dirty.fx = true;
  }

  function layoutSlots() {
    var items = game.batch, n = items.length;
    if (!n) return;
    var cellW = Math.min(L.W / game.batchSize, 360);
    var x0 = (L.W - n * cellW) / 2;
    var padX = Math.min(28, cellW * 0.1), padY = Math.min(16, L.bodyH * 0.1);
    var boxW = cellW - 2 * padX, boxH = L.bodyH - 2 * padY;
    items.forEach(function (it, i) {
      var p = it.pref, b = p.coreBox;
      var ts = Math.min(boxW / (b[2] - b[0]), boxH / (b[3] - b[1]));
      var bx = x0 + (i + 0.5) * cellW, by = L.bodyTop + L.bodyH / 2;
      it.cell = [x0 + i * cellW, L.trayTop, x0 + (i + 1) * cellW, L.H];
      it.ts = ts;
      it.cx = bx + (p.center[0] - (b[0] + b[2]) / 2) * ts; // トレイ上のピース重心の画面位置
      it.cy = by + (p.center[1] - (b[1] + b[3]) / 2) * ts;
    });
  }

  function computeFit() {
    var b = world.fitBox, pad = Math.round(Math.min(L.W, L.mapH) * 0.03);
    var s = Geo.fitScale(world, L.W, L.mapH, pad);
    return { s: s, tx: L.W / 2 - ((b[0] + b[2]) / 2) * s, ty: L.mapH / 2 - ((b[1] + b[3]) / 2) * s };
  }

  // 日本の範囲が画面から完全に外れないようにする
  function clampView() {
    view.s = clamp(view.s, view.fitS * ZOOM_MIN, view.fitS * ZOOM_MAX);
    var b = world.fitBox, s = view.s;
    var kx = Math.min(L.W * 0.35, (b[2] - b[0]) * s), ky = Math.min(L.mapH * 0.35, (b[3] - b[1]) * s);
    view.tx = clamp(view.tx, kx - b[2] * s, L.W - kx - b[0] * s);
    view.ty = clamp(view.ty, ky - b[3] * s, L.mapH - ky - b[1] * s);
  }

  function viewChanged() {
    lastInputAt = now();
    dirty.map = true;
    schedule();
  }

  function zoomAt(sx, sy, f) {
    var w = toWorld(sx, sy);
    view.s = clamp(view.s * f, view.fitS * ZOOM_MIN, view.fitS * ZOOM_MAX);
    view.tx = sx - w[0] * view.s;
    view.ty = sy - w[1] * view.s;
    clampView();
    viewChanged();
  }

  function onResize() {
    if (!world) return;
    var rel = view.s / view.fitS, c = toWorld(L.W / 2, L.mapH / 2);
    settleActive();
    pointers.clear();
    gesture = null;
    layout();
    var fit = computeFit();
    view.fitS = fit.s;
    if (game.done) {
      viewAnim = null;
      view.s = fit.s; view.tx = fit.tx; view.ty = fit.ty;
    } else {
      viewAnim = null;
      zoomHome = null; // 画面サイズが変わったら、自動ズーム前の表示には戻さない
      view.s = fit.s * rel;
      view.tx = L.W / 2 - c[0] * view.s;
      view.ty = L.mapH / 2 - c[1] * view.s;
      clampView();
    }
    lastInputAt = 0;
    schedule();
  }

  // 動いているピースを即座に落ち着かせる（画面サイズ変更・中断時）
  function settleActive() {
    if (!active) return;
    var a = active;
    active = null;
    clearSelection();
    if (a.phase === 'snap') finishPlace(a, now());
    else a.it.state = 'tray';
    dirty.tray = dirty.fx = true;
  }

  // ---------- game flow ----------
  function deal(t) {
    game.batchSize = lv.P.batch; // 途中でやさしいモードを切り替えたら、次に配るトレイから数も変わる
    var ids = game.order.slice(game.next, game.next + game.batchSize);
    game.next += ids.length;
    game.batch = ids.map(function (id, i) {
      return { pref: world.byId[id], state: 'tray', popT0: t + i * POP_STAGGER };
    });
    layoutSlots();
    dirty.tray = true;
    restartHints(t); // お助けアイコンの自動提示は左端のピースから数え直す
  }

  function hitTray(x, y) {
    for (var i = 0; i < game.batch.length; i++) {
      var it = game.batch[i], c = it.cell;
      if (it.state === 'tray' && now() >= it.popT0 && x >= c[0] && x < c[2] && y >= c[1] && y <= c[3]) return it;
    }
    return null;
  }

  function grab(it, e) {
    pointers.clear();
    gesture = null;
    if (e.pointerId >= 0) { try { stage.setPointerCapture(e.pointerId); } catch (_) { /* 合成イベント */ } }
    var p = it.pref, x = e.clientX, y = e.clientY;
    var s1 = view.s, k = s1 / it.ts, b = p.coreBox;
    // 触った場所がピースのどこかを保ったまま地図の縮尺に変える（ただし指がピースの範囲から外れないように）
    var fromDx = it.cx - x, fromDy = it.cy - y;
    var toDx = clamp(fromDx * k, (p.center[0] - b[2]) * s1, (p.center[0] - b[0]) * s1);
    var toDy = clamp(fromDy * k, (p.center[1] - b[3]) * s1, (p.center[1] - b[1]) * s1);
    var lift = e.pointerType === 'touch' ? TOUCH_LIFT : 0;
    it.state = 'held';
    active = {
      it: it, pref: p, pointerId: e.pointerId, phase: 'held', t0: now(), fx: x, fy: y, lift: lift,
      from: { dx: fromDx, dy: fromDy, s: it.ts },
      to: { dx: toDx, dy: toDy, s: s1 },
      x0: x, y0: y, slop: e.pointerType === 'mouse' ? TAP_SLOP.mouse : TAP_SLOP.other,
      dragging: false // 指が動くまではタップかドラッグか決めない
    };
    kana('show', p.id); // 持った（触れて持ち上がった）ときに県名のひらがな。タップで音フックを聞くときも同じ
    dirty.tray = dirty.fx = true;
    schedule();
  }

  // ドラッグが始まった（指が TAP_SLOP 以上動いた）: 県名ボイスと難易度の介助を始める
  function startDrag(a) {
    if (a.dragging) return;
    a.dragging = true;
    viewAnim = null;
    voice('hold', a.pref.id);
    rehide(); // 回答済みを隠す（BRIEF9）: 持つたびに選び直す
    beginSelection(a.pref, now());
  }

  // タップで戻っている途中のピースは、次に触ったときすぐトレイに戻す（続けてタップして音を聞けるように）
  function settleTap() {
    if (!active || active.phase !== 'return' || !active.tap) return;
    active.it.state = 'tray';
    active = null;
    dirty.tray = dirty.fx = true;
    schedule();
  }

  function heldPose(t) {
    var a = active, e = easeOutCubic(clamp((t - a.t0) / LIFT_MS, 0, 1));
    var r = view.s / a.to.s; // 持ってから地図の倍率が変わった（自動ズーム）ぶん、ピースも同じだけ大きくする
    return {
      x: a.fx + lerp(a.from.dx, a.to.dx * r, e),
      y: a.fy + lerp(a.from.dy, a.to.dy * r - a.lift, e),
      s: a.from.s * Math.pow((a.to.s * r) / a.from.s, e)
    };
  }

  // 指を離した: 近ければはめる、違えばトレイに戻す。動かさずに離した（タップ）ときはトレイに戻して音フックを鳴らす
  function release(cancelled) {
    var a = active, t = now(), pose = heldPose(t), ok = false;
    var tap = !cancelled && !a.dragging;
    var overMap = !cancelled && a.dragging && pose.x >= 0 && pose.x <= L.W && pose.y >= 0 && pose.y < L.mapH;
    // やさしいモード（BRIEF8）: 通常の約2.75倍の範囲ではまる。正解の近くなら、少しトレイにかかって離してもはまる
    if (overMap || (!cancelled && a.dragging && lv.P.easy)) {
      var w = toWorld(pose.x, pose.y);
      ok = Geo.isSnap(a.pref, w[0], w[1], view.s, lv.P.snap);
    }
    if (overMap && !ok) voice('miss'); // 地図の違う場所で離した（トレイの上に戻しただけのときは鳴らさない）
    if (tap) voice('hook', a.pref.id); // タップ: その県の音フック（BRIEF4）
    if (a.dragging) endSelection(ok);
    a.tap = tap;
    a.phase = ok ? 'snap' : 'return';
    a.t0 = t;
    a.k = 0;
    pose.lift = HELD_LIFT;
    a.start = pose;
    a.pose = pose;
    dirty.fx = true;
    schedule();
    return ok;
  }

  function updateActive(t) {
    var a = active;
    if (a.phase === 'held') return t - a.t0 < LIFT_MS;
    var dur = a.phase === 'snap' ? SNAP_MS : RETURN_MS;
    var k = clamp((t - a.t0) / dur, 0, 1), e, tx, ty, ts, lift;
    if (a.phase === 'snap') {
      // 正解位置へ吸い込まれる（BRIEF7）: だんだん速く、少し小さく（沈む）、浮いていた影が消えていく
      var sc = toScreen(a.pref.center[0], a.pref.center[1]);
      e = easeSuck(k);
      tx = sc[0]; ty = sc[1]; ts = view.s * SINK; lift = a.start.lift * (1 - k);
    } else {
      e = easeOutCubic(k);
      tx = a.it.cx; ty = a.it.cy; ts = a.it.ts; lift = 4;
    }
    a.k = k;
    a.pose = { x: lerp(a.start.x, tx, e), y: lerp(a.start.y, ty, e), s: a.start.s * Math.pow(ts / a.start.s, e), lift: lift };
    if (k >= 1) {
      active = null;
      if (a.phase === 'snap') finishPlace(a, t);
      else { a.it.state = 'tray'; dirty.tray = true; }
    }
    return true;
  }

  function finishPlace(a, t) {
    if (a.pref.placed) return;
    a.pref.placed = true;
    a.it.state = 'placed';
    game.placed++;
    newlyPlaced.push(a.pref);
    // はまった瞬間（BRIEF7）: 沈んだピースが元の大きさへ戻る動きと、一瞬の光。音はカチッ → 県名（voice.js が続けて鳴らす）
    settles.push({ pref: a.pref, t0: t });
    flashes.push({ pref: a.pref, t0: t });
    snapCount++;
    voice('placed', a.pref.id);
    kana('show', a.pref.id); // はまったときも県名のひらがな（次のピースを持つまで出したまま）
    hintPlaced(a.pref.id, t); // 提示中のピースなら打ち切って次へ
    dirty.map = dirty.tray = dirty.fx = true;
    var batchDone = game.batch.every(function (i) { return i.state === 'placed'; });
    if (batchDone) {
      if (game.next < game.order.length) game.dealAt = t + DEAL_DELAY;
      else complete(t);
    }
    if (!game.done) zoomBack(t); // はまったら自動ズーム前の表示へ戻す（完成したときは全体表示へ）
  }

  function complete(t) {
    game.done = true;
    game.batch = [];
    setHidden({}); // 回答済みを隠す（BRIEF9）は解いて、お祝いでは全県を緑で見せる
    stopHints(t);
    zoomHome = null;
    animateView(computeFit(), 900, true, t + 150);
    confetti = makeConfetti(t + 300);
    dirty.tray = true;
    // 1回クリアで1段階アップ（99 は 99 のまま）。途中で「続ける」を選んでいたら、そのレベルで次の回を始める。
    // やさしいモード（BRIEF8）で遊んだ回（途中で ON にした回も）は、レベルの進み・保存に関わらない
    if (!game.easyRound) {
      var next = lv.pending != null ? lv.pending : Math.min(Lv.MAX, lv.round + 1);
      lv.pending = null;
      lv.saved = next;
      saveLevel(next);
    }
    emitLevel('clear');
  }

  // 表示を target へ動かす。prerender: 先に target の位置で地図を描いておき、そこへ CSS transform で寄せる
  // （全体表示・元の表示へ戻るとき。寄るときは描いてある地図を拡大していき、端が欠けるときだけ描き直す）
  function animateView(target, dur, prerender, t0, onDone) {
    viewAnim = {
      from: { s: view.s, c: toWorld(L.W / 2, L.mapH / 2) },
      to: { s: target.s, c: toWorldWith(target, L.W / 2, L.mapH / 2) },
      target: { s: target.s, tx: target.tx, ty: target.ty },
      t0: t0, dur: dur, prerender: prerender, rendered: false, onDone: onDone || null
    };
    dirty.map = true;
    schedule();
  }

  function stepViewAnim(t) {
    var A = viewAnim, k = clamp((t - A.t0) / A.dur, 0, 1), e = easeInOutCubic(k);
    view.s = A.from.s * Math.pow(A.to.s / A.from.s, e);
    var cx = lerp(A.from.c[0], A.to.c[0], e), cy = lerp(A.from.c[1], A.to.c[1], e);
    view.tx = L.W / 2 - cx * view.s;
    view.ty = L.mapH / 2 - cy * view.s;
    if (k >= 1) {
      view.s = A.target.s; view.tx = A.target.tx; view.ty = A.target.ty;
      viewAnim = null;
      if (A.onDone) A.onDone();
    }
  }

  // ---------- 難易度: 選択中の易化（自動ズーム・ヒントの光・境界線） ----------
  function zoomPad() { return Math.round(Math.max(24, Math.min(L.W, L.mapH) * 0.05)); }

  function zoomTarget(id) {
    var z = Lv.zoomView(world, id, lv.P.zoom, L.W, L.mapH, zoomPad(), view.fitS * ZOOM_MAX);
    return { s: z.s, tx: L.W / 2 - z.c[0] * z.s, ty: L.mapH / 2 - z.c[1] * z.s };
  }

  // ピースを持った（選んだ）
  function beginSelection(p, t) {
    var P = lv.P;
    if (P.zoom !== null) {
      // 自動ズーム: その県の地方（レベルが上がるほど広い範囲）が映るように寄る。
      // 前の選択から戻っている途中なら、戻る先（選ぶ前の表示）はそのまま覚えておく
      if (!zoomHome) zoomHome = { s: view.s, tx: view.tx, ty: view.ty };
      animateView(zoomTarget(p.id), ZOOM_IN_MS, false, t);
    } else if (P.glow) {
      // ヒントの光: その県を含む東/西日本がほんのり光る（ズームとは同時に使わない）
      var half = Lv.halfOf(p.id);
      glow = { t0: t, end: 0, opacity: P.glow.opacity, duration: P.glow.duration, half: half, id: p.id };
    }
    if (P.border.mode === 'near' || P.border.mode === 'held') {
      if (P.border.mode === 'held') selBorders = { all: true };
      else {
        var ids = {};
        [p.id].concat(Lv.nearIds(world, p.id, P.border.near)).forEach(function (id) { ids[id] = true; });
        selBorders = { ids: ids };
      }
      mapForce = true;
      dirty.map = true;
    }
  }

  // 選択が終わった（離した）。はまったときの表示の戻しは、はまり終わってから（finishPlace）
  function endSelection(placedOk) {
    clearSelection();
    if (!placedOk) zoomBack(now());
  }

  function clearSelection() {
    if (glow && !glow.end) glow.end = now();
    if (selBorders) {
      selBorders = null;
      mapForce = true;
      dirty.map = true;
    }
    schedule();
  }

  // 自動ズーム前の表示へ戻す
  function zoomBack(t) {
    if (!zoomHome) return;
    var home = zoomHome;
    // 戻り先の地図を先に描いて寄せる（いま見えている範囲が戻り先の地図に含まれるとき）。含まれなければ動かしながら描き直す
    var M = L.M, a = toWorld(0, 0), b = toWorld(L.W, L.mapH);
    var covered = a[0] >= (-M - home.tx) / home.s && a[1] >= (-M - home.ty) / home.s &&
      b[0] <= (L.W + M - home.tx) / home.s && b[1] <= (L.mapH + M - home.ty) / home.s;
    animateView(home, ZOOM_BACK_MS, covered, t, function () { zoomHome = null; });
  }

  function glowAlpha(t) {
    var g = glow, el = t - g.t0, D = g.duration;
    var a = g.opacity * clamp(el / GLOW_IN_MS, 0, 1) * clamp((D - el) / (D * 0.3), 0, 1);
    if (g.end) a *= clamp(1 - (t - g.end) / GLOW_OUT_MS, 0, 1);
    return a;
  }

  function glowOver(t) {
    return t - glow.t0 >= glow.duration || (glow.end && t - glow.end >= GLOW_OUT_MS);
  }

  // ---------- お助けアイコン（BRIEF5） ----------
  // 県 id のアイコン画像（data: URL の SVG。読み込み済みなら ok）
  function hintIcon(id) {
    var h = hintImg[id];
    if (h) return h;
    h = hintImg[id] = { img: null, ok: false, bmp: {} };
    var svg = window.PREF_HINT_ICONS && window.PREF_HINT_ICONS[id];
    if (!svg || typeof Image !== 'function') return h;
    var img = new Image();
    img.onload = function () { h.ok = true; if (hint) { dirty.fx = true; schedule(); } };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    h.img = img;
    return h;
  }

  // アイコンを画面 px の大きさ dpx（端末 px）で描いておいた canvas（毎フレーム SVG を描き直さないように）
  function hintBitmap(h, dpx) {
    var k = Math.max(16, Math.ceil(dpx / 8) * 8);
    if (!h.bmp[k]) {
      var c = document.createElement('canvas');
      c.width = c.height = k;
      c.getContext('2d').drawImage(h.img, 0, 0, k, k);
      h.bmp[k] = c;
    }
    return h.bmp[k];
  }

  // ---------- 自動提示（BRIEF5R） ----------
  // 新しいトレイを配った（回の始め・補充）: 前の提示を消し、左端のピースから数え直す
  function restartHints(t) {
    endHints(t);
    auto = { pos: 0, nextAt: t };
    dirty.fx = true;
  }

  // 自動提示をやめる（完成したとき・回を始め直すとき）
  function stopHints(t) {
    endHints(t);
    auto = null;
  }

  // いまの提示を消し始める（0.18秒で薄くして消す）
  function endHints(t) {
    if (!hint) return;
    hint.end = t;
    hintOld = hint;
    hint = null;
    dirty.fx = true;
  }

  // プレイヤーが選んでいる表示（自動ズーム中は寄る前の表示、動かしている途中は行き先）。アイコンはこの表示に合わせて置く
  function baseView() {
    var v = zoomHome || (viewAnim ? viewAnim.target : view);
    return { s: v.s, tx: v.tx, ty: v.ty };
  }

  // 提示を進める（毎フレーム）: 1ピース分が終わったら消して次へ。次のピースはトレイの右隣（右端の次は左端）の、まだはまっていないピース
  function stepHints(t) {
    if (hintOld && t - hintOld.end >= HINT_OUT_MS) hintOld = null;
    if (!hintsOn || !auto || game.done || !lv.P || !lv.P.icons || !Hints || !window.PREF_HINT_ICONS) return;
    if (hint && t - hint.t0 >= hint.until) { endHints(t); auto.nextAt = t; }
    if (hint || t < auto.nextAt) return;
    var n = game.batch.length;
    for (var k = 0; k < n; k++) {
      var i = (auto.pos + k) % n, it = game.batch[i];
      if (it.state === 'placed' || (active && active.it === it && active.phase === 'snap')) continue; // はまった・はまる途中
      auto.pos = (i + 1) % n;
      beginHints(it.pref, t);
      return;
    }
    auto.nextAt = Infinity; // 残っていない（次の配り直しを待つ）
  }

  // ピース p の提示を始める: 何巡目かを数え、出すアイコンと時刻を決める
  function beginHints(p, t) {
    var cfg = lv.P.icons, pass = (hintPass[p.id] || 0) + 1, v = baseView();
    hintPass[p.id] = pass;
    var vb = [-v.tx / v.s, -v.ty / v.s, (L.W - v.tx) / v.s, (L.mapH - v.ty) / v.s];
    var tl = Hints.timeline(cfg, Hints.plan(world, p.id, { s: v.s, view: vb, approach: cfg.approach }), pass);
    tl.icons.forEach(function (it) { hintIcon(it.id); });
    hint = { t0: t, end: 0, id: p.id, pass: pass, cfg: cfg, list: tl.icons, until: tl.until, surround: tl.surround };
    dirty.fx = true;
  }

  // 提示中のピースがはまった: 打ち切って次のピースへ
  function hintPlaced(id, t) {
    if (!hint || hint.id !== id) return;
    endHints(t);
    if (auto) auto.nextAt = t;
  }

  // 次に描き直す時刻（次のアイコン・1ピース分の終わり・次のピースの始まり）にタイマーを掛ける
  function wakeHints(t) {
    var at = Infinity;
    if (hint) {
      var el = t - hint.t0;
      for (var i = 0; i < hint.list.length; i++) if (hint.list[i].at > el) at = Math.min(at, hint.t0 + hint.list[i].at);
      at = Math.min(at, hint.t0 + hint.until);
    } else if (auto && auto.nextAt > t) at = auto.nextAt;
    if (!(at < Infinity) || (hintTimer && hintDue <= at)) return;
    if (hintTimer) clearTimeout(hintTimer);
    hintDue = at;
    hintTimer = setTimeout(function () { hintTimer = 0; hintDue = Infinity; dirty.fx = true; schedule(); }, Math.max(0, at - t) + 4);
  }

  function clearHintTimer() {
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = 0;
    hintDue = Infinity;
  }

  // 提示 h のアイコンを #fx に描く。描いた範囲を返す
  function drawHints(c, t, h) {
    // 消えている途中は時刻を止める（消えながら次のアイコンが出てこないように）
    var d = L.dpr, el = (h.end || t) - h.t0, fade = 1, drawn = null;
    if (h.end) {
      fade = 1 - (t - h.end) / HINT_OUT_MS;
      if (fade <= 0) return null;
      hintAnim = true;
    }
    c.save();
    c.setTransform(d, 0, 0, d, 0, 0);
    c.beginPath();
    c.rect(0, 0, L.W, L.mapH);
    c.clip();
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    for (var i = 0; i < h.list.length; i++) {
      var it = h.list[i];
      if (it.at > el) continue;
      var ic = hintIcon(it.id);
      if (!ic.ok) continue;
      var k = clamp((el - it.at) / HINT_IN_MS, 0, 1);
      if (k < 1 && !h.end) hintAnim = true;
      // 地図と一緒に動く。拡大したときは置いたときの大きさより大きくしない（正方形が小さくなるだけなので正解には重ならない）
      var sc = toScreen(it.x, it.y), size = hintSize(it), w = size * (0.4 + 0.6 * easeOutCubic(k));
      c.globalAlpha = fade * clamp(k / 0.6, 0, 1);
      c.drawImage(hintBitmap(ic, size * d), sc[0] - w / 2, sc[1] - w / 2, w, w);
      drawn = unite(drawn, [sc[0] - size / 2 - 1, sc[1] - size / 2 - 1, sc[0] + size / 2 + 1, sc[1] + size / 2 + 1]);
    }
    c.restore();
    if (!drawn) return null;
    return [Math.max(0, drawn[0]), Math.max(0, drawn[1]), Math.min(L.W, drawn[2]), Math.min(L.mapH, drawn[3])];
  }

  // アイコンの画面上の大きさ[px]
  function hintSize(it) { return Math.min(2 * it.r * view.s, it.px); }

  // いまの地図の境界線の描き方: 'all' = 全県（いつもの地図）、'some' = はまった県と、選択中に見せる県だけ
  function borderMode() {
    if (game.done || !lv.P || lv.P.border.mode === 'always' || (selBorders && selBorders.all)) return 'all';
    return 'some';
  }

  function showsBorder(p) {
    return shownPlaced(p) || !!(selBorders && selBorders.ids && selBorders.ids[p.id]);
  }

  // 地図で「はまった県」として緑で見せるか（回答済みを隠す（BRIEF9）で灰色に戻した県は、まだの県と同じに描く）
  function shownPlaced(p) { return p.placed && !hidden[p.id]; }

  // 回答済みを隠す（BRIEF9）: 次のピースを持ったとき、はまった県全体から隠す県を選び直す（率は lv.P.hide）
  function rehide() {
    var ids = world.prefs.filter(function (p) { return p.placed; }).map(function (p) { return p.id; });
    var next = {};
    Lv.pickHidden(ids, game.done ? 0 : lv.P.hide).forEach(function (id) { next[id] = true; });
    hideCount++;
    setHidden(next);
  }

  // 隠す県を入れ替える（変わったときだけ地図を描き直す）
  function setHidden(next) {
    var a = Object.keys(hidden), b = Object.keys(next);
    var same = a.length === b.length && b.every(function (id) { return hidden[id]; });
    hidden = next;
    if (same) return;
    mapForce = true;
    dirty.map = true;
    schedule();
  }

  // 海岸線と県境の線（境界線を隠すレベルで初めて使うときに作る）
  var bpCache = null;
  function borderPaths() {
    if (!bpCache) {
      var sp = Geo.splitBorders(world), toLines = function (lines) {
        var path = new Path2D();
        lines.forEach(function (l) {
          path.moveTo(l[0], l[1]);
          for (var i = 2; i < l.length; i += 2) path.lineTo(l[i], l[i + 1]);
        });
        return path;
      };
      var buckets = {};
      sp.inner.forEach(function (x) { (buckets[x.gap] = buckets[x.gap] || []).push(x.line); });
      bpCache = {
        coast: toLines(sp.coast),
        inner: Object.keys(buckets).map(function (g) { return { gap: Number(g), path: toLines(buckets[g]) }; })
      };
    }
    return bpCache;
  }

  // ---------- 難易度: レベルの保存と回の始まり ----------
  function loadLevel() {
    try {
      var v = window.localStorage.getItem(LEVEL_KEY);
      return v == null ? Lv.MIN : Lv.clampLevel(v);
    } catch (_) {
      return Lv.MIN;
    }
  }

  function saveLevel(n) {
    try { window.localStorage.setItem(LEVEL_KEY, String(n)); } catch (_) { /* 保存できなくても遊べる */ }
  }

  function levelInfo() {
    return { round: lv.round, pending: lv.pending, saved: lv.saved, done: game.done, placed: game.placed, total: world ? world.prefs.length : 47, started: !!world, easy: easy, easyRound: game.easyRound };
  }

  // ---------- やさしいモード（BRIEF8） ----------
  function loadEasy() {
    try { return window.localStorage.getItem(EASY_KEY) === '1'; } catch (_) { return false; }
  }
  function saveEasy() {
    try { window.localStorage.setItem(EASY_KEY, easy ? '1' : '0'); } catch (_) { /* 保存できなくても遊べる */ }
  }
  // いまの介助の強さ: やさしいモードなら最強側（レベル1相当＋強い吸着＋正解の光）、それ以外は今の回のレベル
  function paramsNow() { return easy ? Lv.easyParams() : Lv.params(lv.round); }

  // やさしいモードの ON/OFF。1県もはめていない・完成した後なら、その場で新しい回を（保存してあるレベルのまま）始める。
  // 途中なら今の回はそのままで、介助（ズーム・光・境界線・アイコン・吸着・正解の光）を切り替え、トレイの数は次に配るときから。
  // restart === false: 回を始め直さない（level.js が、この後すぐ選んだレベルで始めるとき）
  function setEasy(on, restart) {
    on = !!on;
    if (on === easy) return easy;
    easy = on;
    saveEasy();
    if (active && active.phase === 'held') release(true);
    if (restart !== false && world && (game.done || game.placed === 0)) {
      startRound(lv.saved);
      return easy;
    }
    lv.P = paramsNow();
    if (easy) game.easyRound = true;
    if (!lv.P.hide) hidden = {}; // やさしいモードは回答済みを隠さない（その場で全部見せる）
    if (!glow || glow.end) glow = null;
    selBorders = null;
    mapForce = true; // 境界線の見せ方が変わることがある
    dirty.map = dirty.tray = dirty.fx = true;
    schedule();
    emitLevel('easy');
    return easy;
  }

  // 正解の光の強さ（pose: 持っているピースの画面上の位置）
  function targetGlowState(p, pose) {
    var sc = toScreen(p.center[0], p.center[1]);
    var r1 = Geo.snapTolerance(p, view.s, lv.P.snap) * view.s;
    var r0 = Math.max(r1 * EASY_GLOW.far, Math.min(L.W, L.mapH) * EASY_GLOW.farMin);
    var d = Math.hypot(pose.x - sc[0], pose.y - sc[1]);
    var k = clamp((r0 - d) / (r0 - r1), 0, 1);
    return { id: p.id, d: d, r0: r0, r1: r1, k: k, ready: d <= r1, alpha: 0 };
  }

  // 正解の位置を光らせる（近いほど濃い黄色と太いふち。離せばはまる範囲に入ったら、ゆっくり脈打つ）
  function drawTargetGlow(c, t, p, g) {
    if (g.k <= 0) return null;
    var d = L.dpr, e = Math.pow(g.k, 1.4);
    var pulse = g.ready ? 0.82 + 0.18 * Math.sin((t / EASY_GLOW.pulseMs) * 2 * Math.PI) : 1;
    var lw = lerp(EASY_GLOW.line[0], EASY_GLOW.line[1], e);
    g.alpha = EASY_GLOW.fill * e * pulse;
    c.save();
    clipMap(c);
    c.setTransform(d * view.s, 0, 0, d * view.s, d * view.tx, d * view.ty);
    c.globalAlpha = g.alpha;
    c.fillStyle = EASY_GLOW.color;
    c.fill(p.pathAll, 'evenodd');
    c.globalAlpha = Math.min(1, 1.4 * g.k) * pulse;
    c.strokeStyle = EASY_GLOW.edge;
    c.lineJoin = 'round';
    c.lineWidth = lw / view.s;
    c.stroke(p.pathAll);
    c.restore();
    return prefScreenBox(p, lw / 2 + 3);
  }

  function emitLevel(reason) {
    var info = levelInfo();
    levelListeners.forEach(function (f) { try { f(info, reason); } catch (_) { /* noop */ } });
  }

  // レベル n で最初から始める（地図を全部グレーに戻し、全体表示にして、出題順を作り直す）
  function startRound(n) {
    var t = now();
    active = null;
    glow = null;
    hint = hintOld = auto = null;
    hintPass = {};
    clearHintTimer();
    selBorders = null;
    zoomHome = null;
    viewAnim = null;
    confetti = null;
    flashes.length = 0;
    settles.length = 0;
    snapCount = 0;
    newlyPlaced.length = 0;
    pointers.clear();
    gesture = null;
    voice('stop');
    kana('clear');
    lv.round = Lv.clampLevel(n);
    lv.pending = null;
    lv.saved = lv.round;
    lv.P = paramsNow();
    saveLevel(lv.round);
    world.prefs.forEach(function (p) { p.placed = false; });
    hidden = {};
    game.order = Lv.makeOrder(easy ? Lv.EASY.base : lv.round); // やさしいモードの出題順はレベル1と同じ（大きい県から）
    game.batchSize = lv.P.batch;
    game.easyRound = easy;
    game.next = 0;
    game.batch = [];
    game.placed = 0;
    game.done = false;
    game.dealAt = 0;
    var fit = computeFit();
    view.s = fit.s; view.tx = fit.tx; view.ty = fit.ty; view.fitS = fit.s;
    lastInputAt = 0;
    mapR.s = 0;
    fxPrev = [0, 0, L.W, L.H];
    deal(t);
    dirty.map = dirty.tray = dirty.fx = true;
    schedule();
    emitLevel('start');
  }

  // 途中で「続ける」: 今の回はそのまま、次の回を n で始める（n が今の回のレベルなら予約の取り消し）
  function setPending(n) {
    n = n == null ? null : Lv.clampLevel(n);
    lv.pending = n === lv.round ? null : n;
    lv.saved = lv.pending != null ? lv.pending : lv.round;
    saveLevel(lv.saved);
    emitLevel('pending');
  }

  // ---------- confetti ----------
  function makeConfetti(t0) {
    var W = L.W, H = L.H, u = Math.max(0.6, Math.min(W, H) / 1024);
    var n = Math.round(clamp((W * H) / 5500, 120, 320));
    var parts = [];
    for (var i = 0; i < n; i++) {
      var kind = i % 3;
      var p = {
        w: (7 + Math.random() * 7) * u, h: (4 + Math.random() * 5) * u,
        rot: Math.random() * 6.283, vr: (Math.random() - 0.5) * 10,
        flip: Math.random() * 6.283, vf: 5 + Math.random() * 8,
        sway: Math.random() * 6.283, swayAmp: 20 + Math.random() * 40,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length]
      };
      if (kind < 2) { // 左右下から打ち上げ
        var left = kind === 0, ang = ((55 + Math.random() * 30) * Math.PI) / 180;
        var v = (950 + Math.random() * 700) * Math.sqrt(H / 1024);
        p.x = left ? W * 0.02 : W * 0.98;
        p.y = L.mapH;
        p.vx = Math.cos(ang) * v * (left ? 1 : -1) * (0.6 + 0.4 * Math.random());
        p.vy = -Math.sin(ang) * v;
        p.delay = Math.random() * 250;
      } else { // 上から降る
        p.x = Math.random() * W;
        p.y = -20 - Math.random() * 60;
        p.vx = (Math.random() - 0.5) * 80;
        p.vy = 80 + Math.random() * 120;
        p.delay = 300 + Math.random() * 1600;
      }
      parts.push(p);
    }
    return { t0: t0, last: t0, parts: parts };
  }

  function stepConfetti(t) {
    var C = confetti, dt = clamp((t - C.last) / 1000, 0, 0.05);
    C.last = t;
    if (!C.voiced && t >= C.t0) { C.voiced = true; voice('complete'); } // 紙吹雪が出るのと同時に
    var g = 1500 * (L.H / 1024), term = 230 * Math.sqrt(L.H / 1024), alive = 0, ts = t / 1000;
    C.parts.forEach(function (p) {
      if (t - C.t0 < p.delay) { alive++; return; }
      p.vy += g * dt;
      if (p.vy > term) p.vy = term + (p.vy - term) * Math.exp(-6 * dt);
      else if (p.vy < 0) p.vy *= Math.exp(-0.8 * dt);
      p.vx *= Math.exp(-1.6 * dt);
      var sway = p.vy > 0 ? Math.sin(ts * 2.5 + p.sway) * p.swayAmp : 0;
      p.x += (p.vx + sway) * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      p.flip += p.vf * dt;
      if (p.y < L.H + 40) alive++;
    });
    if (!alive || t - C.t0 > 12000) confetti = null;
  }

  function drawConfetti(c, t) {
    var d = L.dpr;
    confetti.parts.forEach(function (p) {
      if (t - confetti.t0 < p.delay) return;
      var cr = Math.cos(p.rot), sr = Math.sin(p.rot), f = Math.cos(p.flip);
      c.setTransform(d * cr * f, d * sr * f, -d * sr, d * cr, d * p.x, d * p.y);
      c.fillStyle = p.color;
      c.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    });
  }

  // ---------- map ----------
  function borderPx(s) {
    return clamp(0.9 + 0.35 * Math.log2(s / view.fitS), 0.9, 1.8);
  }

  function mapTransformOf(v) {
    // 地図キャンバス上の点を、描いたときの view から v へ写す（transform-origin は左上）
    var k = v.s / mapR.s;
    return { k: k, x: v.tx - k * mapR.tx - k * L.M + L.M, y: v.ty - k * mapR.ty - k * L.M + L.M };
  }

  function mapIsCurrent() {
    return mapR.s === view.s && mapR.tx === view.tx && mapR.ty === view.ty;
  }

  // 描いてある地図を CSS transform で動かすだけでは足りないか（拡大率の差が大きい・端が欠ける）
  function mapIsStale() {
    if (!mapR.s) return true;
    var T = mapTransformOf(view);
    if (T.k < STALE_K[0] || T.k > STALE_K[1]) return true;
    return mapUncovered();
  }

  // 描いてある地図を今の view へ動かすと、画面の端に地図のない所ができるか
  function mapUncovered() {
    if (!mapR.s) return true;
    var T = mapTransformOf(view);
    var left = -L.M + T.x, top = -L.M + T.y;
    return left > 0.5 || top > 0.5 || left + T.k * (L.W + 2 * L.M) < L.W - 0.5 || top + T.k * (L.mapH + 2 * L.M) < L.mapH - 0.5;
  }

  function setMapTransform(css) {
    if (mapR.transform !== css) {
      mapCanvas.style.transform = css;
      mapR.transform = css;
    }
  }

  function applyMapTransform() {
    var T = mapTransformOf(view);
    setMapTransform(T.k === 1 && T.x === 0 && T.y === 0 ? '' : 'translate(' + T.x + 'px,' + T.y + 'px) scale(' + T.k + ')');
  }

  // 地図全体を v の位置で描く
  function renderMap(v) {
    var c = mctx, d = L.dpr, s = v.s, M = L.M, cw = L.W + 2 * M, ch = L.mapH + 2 * M;
    c.setTransform(d, 0, 0, d, 0, 0);
    c.fillStyle = COLORS.sea;
    c.fillRect(0, 0, cw, ch);
    var x0 = (-M - v.tx) / s, y0 = (-M - v.ty) / s, x1 = (L.W + M - v.tx) / s, y1 = (L.mapH + M - v.ty) / s;
    var vis = world.prefs.filter(function (p) {
      return p.box[2] >= x0 && p.box[0] <= x1 && p.box[3] >= y0 && p.box[1] <= y1;
    });
    c.setTransform(d * s, 0, 0, d * s, d * (v.tx + M), d * (v.ty + M));
    c.lineJoin = 'round';
    c.lineCap = 'round';
    if (borderMode() === 'all') {
      vis.forEach(function (p) {
        c.fillStyle = shownPlaced(p) ? COLORS.placed : COLORS.land;
        c.fill(p.pathAll, 'evenodd');
      });
      c.lineWidth = borderPx(s) / s;
      c.strokeStyle = COLORS.border;
      vis.forEach(function (p) { c.stroke(p.pathAll); });
    } else {
      // 境界線を隠す（難易度）。陸地は全県まとめて1回で塗る（県ごとに塗ると、隣り合う県の継ぎ目が
      // うっすら線になって見えてしまう）。簡略化データのずれでできる県境の細い隙間は、陸地の色の線で埋める。
      // 線は海岸線だけ描く
      var bp = borderPaths();
      c.fillStyle = COLORS.land;
      c.fill(landPath, 'nonzero');
      c.strokeStyle = COLORS.land;
      c.lineCap = 'butt';
      bp.inner.forEach(function (b) {
        c.lineWidth = Math.max(1.5 / s, b.gap * 1.15);
        c.stroke(b.path);
      });
      c.lineCap = 'round';
      c.lineWidth = borderPx(s) / s;
      c.strokeStyle = COLORS.border;
      c.stroke(bp.coast);
      c.fillStyle = COLORS.placed;
      vis.forEach(function (p) { if (shownPlaced(p)) c.fill(p.pathAll, 'evenodd'); });
      c.lineWidth = borderPx(s) / s;
      vis.forEach(function (p) { if (showsBorder(p)) c.stroke(p.pathAll); });
    }
    mapForce = false;
    mapR.s = v.s; mapR.tx = v.tx; mapR.ty = v.ty; mapR.at = now();
    newlyPlaced.length = 0;
    applyMapTransform();
  }

  // はまった県だけを、いま描いてある地図に重ねて描く（共有の境界線は同じ線で上書きされる）
  function drawPlacedOnMap() {
    var c = mctx, d = L.dpr, s = mapR.s;
    c.setTransform(d * s, 0, 0, d * s, d * (mapR.tx + L.M), d * (mapR.ty + L.M));
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.lineWidth = borderPx(s) / s;
    c.strokeStyle = COLORS.border;
    c.fillStyle = COLORS.placed;
    newlyPlaced.forEach(function (p) {
      c.fill(p.pathAll, 'evenodd');
      c.stroke(p.pathAll);
    });
    newlyPlaced.length = 0;
  }

  // 地図の更新。描き直しが必要なら true（次のフレームでもう一度見る）
  function updateMap(t) {
    if (viewAnim && viewAnim.prerender) {
      // 完成時・自動ズームから戻るとき: 最終位置を先に描いておき、そこへ transform で寄せる
      if (!viewAnim.rendered || mapForce) { renderMap(viewAnim.target); viewAnim.rendered = true; }
      else if (newlyPlaced.length) drawPlacedOnMap();
      applyMapTransform();
      return false;
    }
    if (viewAnim) {
      // 自動ズームで寄るとき: 描いてある地図を transform で拡大していき、端が欠けるときだけ描き直す（終わったらくっきり描く）
      if (mapForce || (mapUncovered() && t - mapR.at >= STALE_MS)) renderMap(view);
      else {
        if (newlyPlaced.length) drawPlacedOnMap();
        applyMapTransform();
      }
      return false;
    }
    if (mapForce) {
      renderMap(view);
      return false;
    }
    if (mapIsCurrent()) {
      if (newlyPlaced.length) drawPlacedOnMap();
      applyMapTransform();
      return false;
    }
    var moving = t - lastInputAt < REST_MS;
    if (!moving || newlyPlaced.length || (mapIsStale() && t - mapR.at >= STALE_MS)) {
      renderMap(view);
      return false;
    }
    applyMapTransform();
    return true; // 動きが止まったら描き直す
  }

  // ---------- pieces / tray / fx ----------
  // ピースを、重心が画面 (x, y) に来るよう倍率 s で描く。oy はキャンバスの上端位置。描いた範囲を返す。
  function drawPiece(c, p, x, y, s, shadowPx, oy) {
    var d = L.dpr, ox = x - p.center[0] * s, oyy = y - (oy || 0) - p.center[1] * s;
    if (shadowPx) {
      c.setTransform(d * s, 0, 0, d * s, d * (ox + shadowPx * 0.6), d * (oyy + shadowPx));
      c.fillStyle = COLORS.shadow;
      c.fill(p.pathCore, 'evenodd');
    }
    c.setTransform(d * s, 0, 0, d * s, d * ox, d * oyy);
    c.fillStyle = COLORS.piece;
    c.fill(p.pathCore, 'evenodd');
    c.lineJoin = 'round';
    c.lineWidth = 1 / s;
    c.strokeStyle = COLORS.pieceEdge;
    c.stroke(p.pathCore);
    var b = p.coreBox, m = 2;
    return [ox + b[0] * s - m, oyy + b[1] * s - m, ox + b[2] * s + (shadowPx || 0) + m, oyy + b[3] * s + (shadowPx || 0) + m];
  }

  function drawTray(t) {
    var c = tctx, d = L.dpr, animating = false;
    c.setTransform(d, 0, 0, d, 0, 0);
    c.fillStyle = COLORS.trayBg;
    c.fillRect(0, 0, L.W, L.trayH);
    c.fillStyle = COLORS.trayLine;
    c.fillRect(0, 0, L.W, L.lineH);
    c.fillRect(0, L.trayH - L.barH, L.W, L.barH);
    game.batch.forEach(function (it) {
      if (it.state !== 'tray') return;
      var k = (t - it.popT0) / POP_MS;
      if (k <= 0) { animating = true; return; }
      var sc = 1;
      if (k < 1) { sc = Math.max(0.01, easeOutBack(k)); animating = true; }
      drawPiece(c, it.pref, it.cx, it.cy, it.ts * sc, 3, L.trayTop);
    });
    return animating;
  }

  function drawFx(t) {
    var c = fctx, d = L.dpr, drawn = null;
    // 前のフレームで描いた範囲（紙吹雪のときは全面）だけ消す
    var clear = confetti ? [0, 0, L.W, L.H] : fxPrev;
    if (clear) {
      var x0 = Math.max(0, Math.floor(clear[0] * d) - 1), y0 = Math.max(0, Math.floor(clear[1] * d) - 1);
      var x1 = Math.min(fxCanvas.width, Math.ceil(clear[2] * d) + 1), y1 = Math.min(fxCanvas.height, Math.ceil(clear[3] * d) + 1);
      c.setTransform(1, 0, 0, 1, 0, 0);
      if (x1 > x0 && y1 > y0) c.clearRect(x0, y0, x1 - x0, y1 - y0);
    }
    // はまった直後（BRIEF7）: 沈んだピースが元の大きさへ戻る → その上に一瞬の光
    for (var j = settles.length - 1; j >= 0; j--) {
      var S = settles[j], ks = (t - S.t0) / SETTLE_MS;
      if (ks >= 1) { settles.splice(j, 1); continue; }
      drawn = unite(drawn, drawSettle(c, S.pref, clamp(ks, 0, 1)));
    }
    for (var i = flashes.length - 1; i >= 0; i--) {
      var f = flashes[i], k = (t - f.t0) / FLASH_MS;
      if (k >= 1) { flashes.splice(i, 1); continue; }
      drawn = unite(drawn, drawFlash(c, f.pref, clamp(k, 0, 1)));
    }
    if (glow) {
      // ヒントの光（難易度）: 持っている県を含む東/西日本をほんのり明るくする
      if (glowOver(t)) glow = null;
      else {
        var ga = glowAlpha(t);
        if (ga > 0) {
          c.save();
          c.setTransform(d, 0, 0, d, 0, 0);
          c.beginPath();
          c.rect(0, 0, L.W, L.mapH);
          c.clip();
          c.setTransform(d * view.s, 0, 0, d * view.s, d * view.tx, d * view.ty);
          c.globalAlpha = ga;
          c.fillStyle = GLOW_COLOR;
          c.fill(halfPaths[glow.half], 'nonzero');
          c.restore();
          var hb = halfBoxes[glow.half], g0 = toScreen(hb[0], hb[1]), g1 = toScreen(hb[2], hb[3]);
          drawn = unite(drawn, [Math.max(0, g0[0] - 2), Math.max(0, g0[1] - 2), Math.min(L.W, g1[0] + 2), Math.min(L.mapH, g1[1] + 2)]);
        }
      }
    }
    // やさしいモード（BRIEF8）: ドラッグ中、正解の位置が近さに応じて光る（お助けアイコンと持っているピースより下）
    easyGlow = null;
    if (active && active.phase === 'held' && active.dragging && lv.P.easy) {
      easyGlow = targetGlowState(active.pref, heldPose(t));
      var tg = drawTargetGlow(c, t, active.pref, easyGlow);
      if (tg) drawn = unite(drawn, tg);
    }
    // お助けアイコン（持っているピースより下、地図と光より上）。消えている途中の前の提示も
    [hintOld, hint].forEach(function (h) {
      var hb2 = h && drawHints(c, t, h);
      if (hb2) drawn = unite(drawn, hb2);
    });
    if (active) {
      var pose = active.phase === 'held' ? heldPose(t) : active.pose;
      var lifted = active.phase === 'held' ? HELD_LIFT : pose.lift != null ? pose.lift : active.phase === 'return' ? 4 : 0;
      var pb = drawPiece(c, active.pref, pose.x, pose.y, pose.s, lifted, 0);
      drawn = unite(drawn, pb);
    }
    // 持って動かしているピースが県名の帯（kana.js）にかかる間は、帯を薄くして下の地図を見せる
    kana('dodge', active && active.phase === 'held' && active.dragging ? pb : null);
    if (confetti) { drawConfetti(c, t); drawn = [0, 0, L.W, L.H]; }
    fxPrev = drawn;
  }

  // #fx に地図の範囲だけ描けるようにする（save/restore で囲んで使う）
  function clipMap(c) {
    c.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
    c.beginPath();
    c.rect(0, 0, L.W, L.mapH);
    c.clip();
  }

  // 県 p の画面上の範囲（pad[px] だけ広げ、地図の範囲に収める）
  function prefScreenBox(p, pad) {
    var b = p.box, sc0 = toScreen(b[0], b[1]), sc1 = toScreen(b[2], b[3]);
    return [Math.max(0, sc0[0] - pad), Math.max(0, sc0[1] - pad), Math.min(L.W, sc1[0] + pad), Math.min(L.mapH, sc1[1] + pad)];
  }

  // 沈んだピースが元の大きさへ戻る（k: 0 → 1）。正解の県はくぼみのように暗く、ピースは少し小さく暗い所から、
  // ぷくっと元の大きさに戻って明るくなり、最後は薄れて地図に描いた県（はまった色）に溶け込む
  function settleScale(k) { return SINK + (1 - SINK) * easeOutBack(k); }
  function drawSettle(c, p, k) {
    var d = L.dpr, e = easeOutCubic(k);
    c.save();
    clipMap(c);
    c.setTransform(d * view.s, 0, 0, d * view.s, d * view.tx, d * view.ty);
    c.globalAlpha = RECESS_ALPHA * (1 - e);
    c.fillStyle = '#000000';
    c.fill(p.pathAll, 'evenodd');
    var sc = toScreen(p.center[0], p.center[1]), s = view.s * settleScale(k);
    var fade = k < 0.7 ? 1 : (1 - k) / 0.3;
    c.globalAlpha = fade;
    var pb = drawPiece(c, p, sc[0], sc[1], s, 0, 0);
    c.globalAlpha = fade * SINK_DARK * (1 - e);
    c.fillStyle = '#000000';
    c.fill(p.pathCore, 'evenodd'); // drawPiece の倍率のまま重ねる
    c.restore();
    return unite(prefScreenBox(p, 3), pb);
  }

  // 一瞬の光（k: 0 → 1）。県全体がぱっと白く光り、ふちの光が少し外へ広がりながら消える
  function flashAlpha(k) { return FLASH_FILL * Math.pow(1 - k, 3); }
  function drawFlash(c, p, k) {
    var d = L.dpr, ringPx = lerp(FLASH_RING_PX[0], FLASH_RING_PX[1], easeOutCubic(k));
    c.save();
    clipMap(c);
    c.setTransform(d * view.s, 0, 0, d * view.s, d * view.tx, d * view.ty);
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#ffffff';
    c.globalAlpha = flashAlpha(k);
    c.fill(p.pathAll, 'evenodd');
    c.globalAlpha = FLASH_RING * (1 - k) * (1 - k);
    c.lineJoin = 'round';
    c.lineWidth = ringPx / view.s;
    c.stroke(p.pathAll);
    c.restore();
    return prefScreenBox(p, ringPx / 2 + 3);
  }

  function schedule() {
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function frame() {
    raf = 0;
    if (!world) return;
    var t = now(), more = false;
    if (game.dealAt && t >= game.dealAt) { game.dealAt = 0; deal(t); }
    if (game.dealAt) more = true;
    if (viewAnim) { stepViewAnim(t); dirty.map = true; more = true; }
    if (active) { if (updateActive(t)) more = true; dirty.fx = true; }
    if (flashes.length || settles.length || glow) { dirty.fx = true; more = true; }
    if (easyGlow && easyGlow.ready && active && active.phase === 'held') { dirty.fx = true; more = true; } // 正解の光が脈打つ間
    stepHints(t);
    if (hint || hintOld) dirty.fx = true;
    if (confetti) { stepConfetti(t); dirty.fx = true; more = true; }
    if (dirty.map) { dirty.map = updateMap(t); if (dirty.map) more = true; }
    if (dirty.tray) { dirty.tray = drawTray(t); if (dirty.tray) more = true; }
    hintAnim = false;
    if (dirty.fx) { drawFx(t); dirty.fx = false; }
    wakeHints(t);
    if (more || hintAnim) schedule();
  }

  // ---------- input ----------
  function beginGesture() {
    var pts = Array.from(pointers.values());
    if (!pts.length) { gesture = null; return; }
    if (pts.length === 1) {
      gesture = { mode: 'pan', sx: pts[0].x, sy: pts[0].y, tx: view.tx, ty: view.ty };
    } else {
      var a = pts[0], b = pts[1];
      gesture = {
        mode: 'pinch',
        d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        s: view.s,
        w: toWorld((a.x + b.x) / 2, (a.y + b.y) / 2)
      };
    }
  }

  function applyGesture() {
    if (!gesture) return;
    var pts = Array.from(pointers.values());
    if (gesture.mode === 'pan') {
      view.tx = gesture.tx + pts[0].x - gesture.sx;
      view.ty = gesture.ty + pts[0].y - gesture.sy;
    } else {
      var a = pts[0], b = pts[1], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      view.s = clamp((gesture.s * Math.hypot(a.x - b.x, a.y - b.y)) / gesture.d, view.fitS * ZOOM_MIN, view.fitS * ZOOM_MAX);
      view.tx = mx - gesture.w[0] * view.s;
      view.ty = my - gesture.w[1] * view.s;
    }
    clampView();
    viewChanged();
  }

  function onPointerDown(e) {
    if (!world) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    lastPointerType = e.pointerType;
    // 新しい一連の操作の最初の指なら、ほかに押されている指はない（取りこぼした指を掃除する）
    if (e.isPrimary && pointers.size) { pointers.clear(); gesture = null; }
    var x = e.clientX, y = e.clientY;
    if (y >= L.trayTop) {
      // ピースを掴む（地図を操作中・ほかのピースが動いている間・完成後は掴まない。タップで戻っている途中のピースは待たない）
      settleTap();
      if (active || game.done || pointers.size) return;
      var it = hitTray(x, y);
      if (it) grab(it, e);
      return;
    }
    if (active && active.phase === 'held') return; // ピースを持っている間は地図を動かさない
    try { stage.setPointerCapture(e.pointerId); } catch (_) { /* noop */ }
    pointers.set(e.pointerId, { x: x, y: y });
    if (viewAnim && !game.done) zoomHome = null; // 自動ズームから戻る途中で地図を触ったら、そこで止めて戻すのをやめる
    viewAnim = null;
    beginGesture();
  }

  function onPointerMove(e) {
    if (active && active.phase === 'held' && e.pointerId === active.pointerId) {
      if (!active.dragging && Math.hypot(e.clientX - active.x0, e.clientY - active.y0) >= active.slop) startDrag(active);
      active.fx = e.clientX;
      active.fy = e.clientY;
      dirty.fx = true;
      schedule();
      return;
    }
    var p = pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    applyGesture();
  }

  function onPointerUp(e) {
    if (active && active.phase === 'held' && e.pointerId === active.pointerId) {
      release(e.type === 'pointercancel');
      return;
    }
    if (pointers.delete(e.pointerId)) {
      beginGesture();
      if (!pointers.size) { lastInputAt = 0; dirty.map = true; schedule(); } // 指を離したらすぐくっきり描く
    }
  }

  function onWheel(e) {
    e.preventDefault();
    if (!world || (active && active.phase === 'held') || e.clientY >= L.trayTop) return;
    var dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    else if (e.deltaMode === 2) dy *= L.H;
    if (viewAnim && !game.done) zoomHome = null;
    viewAnim = null;
    zoomAt(e.clientX, e.clientY, Math.exp(-clamp(dy, -300, 300) * (e.ctrlKey ? 0.01 : 0.0018)));
  }

  // macOS Safari のトラックパッドのピンチ（iPad の指のピンチは pointer イベント側で扱う）
  var gestureScale = 1;
  function onGestureStart(e) { e.preventDefault(); gestureScale = 1; }
  function onGestureChange(e) {
    e.preventDefault();
    if (!world || lastPointerType === 'touch' || pointers.size || (active && active.phase === 'held')) return;
    var f = e.scale / gestureScale;
    gestureScale = e.scale;
    if (isFinite(f) && f > 0 && e.clientY < L.trayTop) {
      if (viewAnim && !game.done) zoomHome = null;
      viewAnim = null;
      zoomAt(e.clientX, e.clientY, f);
    }
  }

  function onBlur() {
    if (active && active.phase === 'held') release(true);
    pointers.clear();
    gesture = null;
    lastInputAt = 0;
    dirty.map = true;
    schedule();
  }

  // ---------- init ----------
  function init(geojson) {
    world = Geo.buildWorld(geojson);
    world.prefs.forEach(function (p) {
      p.pathAll = toPath(p.parts);
      p.pathCore = toPath(p.core);
      p.placed = false;
    });
    // 境界線を隠すときの陸地全体と、ヒントの光で光らせる東/西日本（どちらも穴のない同じ向きの輪郭なので nonzero で塗る）
    var partsOf = function (ids) { return ids.reduce(function (a, id) { return a.concat(world.byId[id].parts); }, []); };
    landPath = toPath(partsOf(world.prefs.map(function (p) { return p.id; })));
    ['east', 'west'].forEach(function (h) {
      halfPaths[h] = toPath(partsOf(Lv.HALVES[h]));
      halfBoxes[h] = Lv.HALVES[h].reduce(function (b, id) { return unite(b, world.byId[id].box); }, null);
    });
    layout();
    startRound(lv.saved);

    stage.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    stage.addEventListener('wheel', onWheel, { passive: false });
    stage.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    document.addEventListener('gesturestart', onGestureStart, { passive: false });
    document.addEventListener('gesturechange', onGestureChange, { passive: false });
    document.addEventListener('gestureend', function (e) { e.preventDefault(); }, { passive: false });
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', function () { if (document.hidden) onBlur(); });

    schedule();
    resolveReady(true);
    // お助けアイコンの下ごしらえ（県ごとの内側の点）と画像の読み込みを、最初の描画のあとに済ませておく
    setTimeout(function () {
      if (Hints) Hints.prepare(world);
      if (window.PREF_HINT_ICONS) for (var id = 1; id <= 47; id++) hintIcon(id);
    }, 300);
  }

  function loadData() {
    if (window.PREF_GEOJSON) return Promise.resolve(window.PREF_GEOJSON);
    return fetch('data/prefectures_simplified.geojson').then(function (r) { return r.json(); });
  }

  lv.round = lv.saved = loadLevel();
  easy = loadEasy();
  lv.P = paramsNow();

  loadData().then(init).catch(function (err) {
    console.error('都道府県データを読み込めませんでした', err);
  });

  // ---------- 検証用（コンソールから使う。画面には何も出さない） ----------
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function waitIdle() {
    return new Promise(function (resolve) {
      (function check() {
        if (!active && !game.dealAt) resolve();
        else setTimeout(check, 30);
      })();
    });
  }

  function fitView() {
    var fit = computeFit();
    viewAnim = null;
    view.s = fit.s; view.tx = fit.tx; view.ty = fit.ty;
    lastInputAt = 0;
    dirty.map = true;
    schedule();
  }

  window.PrefPuzzle = {
    ready: ready,

    // 進行状況
    status: function () {
      return {
        placed: game.placed,
        total: world ? world.prefs.length : 0,
        done: game.done,
        tray: game.batch.filter(function (i) { return i.state !== 'placed'; }).map(function (i) { return i.pref.id; }),
        dealt: game.next,
        order: game.order.slice(),
        level: lv.round,
        batchSize: game.batchSize
      };
    },

    // 難易度（level.js から使う）
    level: levelInfo,
    // レベル n で最初から始める（保存もする）
    startRound: function (n) { if (world) startRound(n); },
    // 途中で「続ける」: 今の回はそのまま、次の回を n で始める
    setPending: function (n) { if (world) setPending(n); },
    onLevel: function (f) { if (typeof f === 'function') levelListeners.push(f); },
    // やさしいモード（BRIEF8）: いま ON か／切り替える（restart === false なら回を始め直さない）
    isEasy: function () { return easy; },
    setEasy: function (on, restart) { return world ? setEasy(on, restart) : easy; },
    // 持っているピースをトレイに戻す（レベルを選ぶ画面を開くとき）
    cancelHold: function () { if (active && active.phase === 'held') release(true); },

    // 全47県のデータと吸着判定を検証する（いまの画面サイズで、全体表示〜最大拡大の各倍率）
    selfTest: function () {
      var fit = computeFit();
      var scales = [ZOOM_MIN, 1, 2, 4, 8, ZOOM_MAX].map(function (m) { return fit.s * m; });
      var r = Geo.selfTest(world, scales);
      // 画面上の確認: 全体表示で全県の正解位置が地図領域内にある（＝トレイから運べる）
      world.prefs.forEach(function (p, i) {
        var x = p.center[0] * fit.s + fit.tx, y = p.center[1] * fit.s + fit.ty;
        var inMap = x >= 0 && x <= L.W && y >= 0 && y < L.mapH;
        r.rows[i].tolPxAtFit = Math.round(Geo.snapTolerance(p, fit.s) * fit.s * 10) / 10;
        r.rows[i].targetVisibleAtFit = inMap;
        if (!inMap) { r.ok = false; r.errors.push(p.id + ' ' + p.name + ': 全体表示で正解位置が地図の外'); r.rows[i].ok = false; }
      });
      if (typeof console.table === 'function') console.table(r.rows);
      console.log(r.ok ? '全' + r.count + '県 OK' : 'NG', r.errors);
      return r;
    },

    // 残りの県を、実際のドロップ処理（はめる判定込み）で順番にはめていく
    autoSolve: async function (stepMs) {
      stepMs = stepMs == null ? 160 : stepMs;
      await ready;
      await waitIdle();
      fitView();
      while (!game.done) {
        await waitIdle();
        var it = game.batch.filter(function (i) { return i.state === 'tray' && now() >= i.popT0; })[0];
        if (!it) { await sleep(40); continue; }
        grab(it, { pointerId: -1, clientX: it.cx, clientY: it.cy, pointerType: 'mouse' });
        startDrag(active);
        if (!stepMs && viewAnim) stepViewAnim(viewAnim.t0 + viewAnim.dur); // 待たないときは自動ズームを最後まで進める
        await sleep(stepMs);
        while (viewAnim) await sleep(16); // 自動ズームが終わるまで待つ
        // 自動ズームで地図が動いていても、いまの表示での正解位置で離す
        var tg = toScreen(it.pref.center[0], it.pref.center[1]);
        active.fx = tg[0];
        active.fy = tg[1];
        if (!release(false)) throw new Error('はまらなかった: ' + it.pref.id + ' ' + it.pref.name);
      }
      return window.PrefPuzzle.status();
    },

    // 自動テスト用の座標取得など
    debug: {
      touchLift: TOUCH_LIFT,
      layout: function () { return Object.assign({}, L); },
      view: function () { return Object.assign({}, view); },
      fit: fitView,
      // 地図キャンバスが今の view でくっきり描かれているか
      mapState: function () { return { current: mapIsCurrent(), transform: mapR.transform, rendered: { s: mapR.s, tx: mapR.tx, ty: mapR.ty } }; },
      trayPieces: function () {
        var t = now();
        return game.batch.map(function (it) {
          return { id: it.pref.id, state: it.state, x: it.cx, y: it.cy, ready: t >= it.popT0 + POP_MS };
        });
      },
      target: function (id) {
        var p = world.byId[id], sc = toScreen(p.center[0], p.center[1]);
        return {
          x: sc[0], y: sc[1], inMap: sc[0] >= 0 && sc[0] <= L.W && sc[1] >= 0 && sc[1] < L.mapH, tolPx: Geo.snapTolerance(p, view.s) * view.s, sizePx: p.size * view.s,
          easyTolPx: Geo.snapTolerance(p, view.s, Lv.EASY.snap) * view.s, nowTolPx: Geo.snapTolerance(p, view.s, lv.P.snap) * view.s
        };
      },
      isIdle: function () { return !active && !game.dealAt; },
      // 持っているピース（タップかドラッグかが決まったか）
      held: function () {
        if (!active || active.phase !== 'held') return null;
        var ps = heldPose(now()), p = active.pref, b = p.coreBox;
        return {
          id: p.id, dragging: active.dragging,
          box: [ps.x + (b[0] - p.center[0]) * ps.s, ps.y + (b[1] - p.center[1]) * ps.s, ps.x + (b[2] - p.center[0]) * ps.s, ps.y + (b[3] - p.center[1]) * ps.s]
        };
      },
      // 県 id の内側の点（お助けアイコンの下ごしらえの格子）の画面座標
      prefPoints: function (id) {
        return Hints.prepare(world).pref[id].pts.map(function (pt) { var sc = toScreen(pt.x, pt.y); return { x: sc[0], y: sc[1] }; });
      },
      tapSlop: TAP_SLOP,
      // 難易度の当てはめ状況
      levelParams: function () { return lv.P; },
      zoomTarget: function (id) { return lv.P.zoom === null ? null : zoomTarget(id); },
      zoomHome: function () { return zoomHome ? Object.assign({}, zoomHome) : null; },
      viewAnimating: function () { return !!viewAnim; },
      // お助けアイコン: いま出す予定のアイコン（画面座標・大きさ・出す時刻・出ているか）
      // お助けアイコンの自動提示を止める／また始める（検証用。止めるとすぐ消す）
      autoHints: function (on) {
        hintsOn = !!on;
        if (!hintsOn) { endHints(now()); hintOld = null; clearHintTimer(); }
        dirty.fx = true;
        schedule();
        return hintsOn;
      },
      // お助けアイコンの自動提示: いま提示しているピース（current）、消えている途中の前の提示（fading）、次の順番、巡の数
      hints: function () {
        var t = now();
        function desc(h) {
          if (!h) return null;
          var el = (h.end || t) - h.t0;
          return {
            id: h.id, pass: h.pass, surround: h.surround, band: h.cfg.band, elapsed: t - h.t0, ended: !!h.end, until: h.until,
            cfg: Object.assign({}, h.cfg),
            icons: h.list.map(function (it) {
              var sc = toScreen(it.x, it.y);
              return {
                id: it.id, kind: it.kind, dir: it.dir || null, at: it.at,
                shown: it.at <= el && !h.end, loaded: !!(hintImg[it.id] && hintImg[it.id].ok),
                x: sc[0], y: sc[1], size: hintSize(it), px: it.px, wx: it.x, wy: it.y, r: it.r, d: it.d
              };
            })
          };
        }
        return {
          current: desc(hint),
          fading: hintOld && t - hintOld.end < HINT_OUT_MS ? desc(hintOld) : null,
          auto: auto ? { pos: auto.pos, nextIn: auto.nextAt - t } : null,
          passes: Object.assign({}, hintPass),
          tray: game.batch.map(function (i) { return { id: i.pref.id, state: i.state }; })
        };
      },
      // はまる感触（BRIEF7）: 動いているピース（吸い込まれている途中など）と、はまった直後の戻り・光
      active: function () {
        if (!active) return null;
        var ps = active.phase === 'held' ? heldPose(now()) : active.pose;
        return { id: active.pref.id, phase: active.phase, k: active.k || 0, x: ps.x, y: ps.y, s: ps.s, lift: active.phase === 'held' ? HELD_LIFT : ps.lift, viewS: view.s };
      },
      snapFx: function () {
        var t = now();
        return {
          timing: { snap: SNAP_MS, settle: SETTLE_MS, flash: FLASH_MS, sink: SINK },
          count: snapCount,
          settles: settles.map(function (S) { var k = clamp((t - S.t0) / SETTLE_MS, 0, 1); return { id: S.pref.id, t0: S.t0, k: k, scale: settleScale(k) }; }),
          flashes: flashes.map(function (f) { var k = clamp((t - f.t0) / FLASH_MS, 0, 1); return { id: f.pref.id, t0: f.t0, k: k, alpha: flashAlpha(k) }; })
        };
      },
      // 回答済みを隠す（BRIEF9）: 率・いま灰色で見せている県・はまった県・選び直した回数
      hidden: function () {
        var ids = Object.keys(hidden).map(Number).sort(function (a, b) { return a - b; });
        var placed = world.prefs.filter(function (p) { return p.placed; }).map(function (p) { return p.id; });
        return { rate: lv.P.hide, ids: ids, placed: placed, shown: placed.filter(function (id) { return !hidden[id]; }), picks: hideCount };
      },
      // 隠す県を選び直す（検証用。ドラッグの始まりと同じ処理）
      rehide: function () { rehide(); return Object.keys(hidden).map(Number); },
      // やさしいモードの正解の光（最後に描いた状態。ドラッグ中でなければ null）
      easyGlow: function () { return easyGlow ? Object.assign({}, easyGlow) : null; },
      glow: function () { var t = now(); return glow ? { half: glow.half, id: glow.id, opacity: glow.opacity, duration: glow.duration, alpha: glowAlpha(t), ended: !!glow.end } : null; },
      borders: function () {
        return { mode: borderMode(), selected: selBorders ? (selBorders.all ? 'all' : Object.keys(selBorders.ids).map(Number)) : null };
      },
      halfIds: function (h) { return Lv.HALVES[h].slice(); },
      // 画面座標 (x, y) の地図・#fx の色 [r, g, b, a]（地図がいまの view でくっきり描かれているときに使う）
      mapPixel: function (x, y) {
        var T = mapTransformOf(view), cx = (x + L.M - T.x) / T.k, cy = (y + L.M - T.y) / T.k;
        return Array.from(mctx.getImageData(Math.floor(cx * L.dpr), Math.floor(cy * L.dpr), 1, 1).data);
      },
      fxPixel: function (x, y) { return Array.from(fctx.getImageData(Math.floor(x * L.dpr), Math.floor(y * L.dpr), 1, 1).data); },
      hasConfetti: function () { return !!confetti; },
      confettiStart: function () { return confetti ? confetti.t0 : null; },
      // 描画の負荷計測[ms/回]。ブラウザは描画命令を溜めて後で描くことがあるので、1px 読み出して毎回描き切らせる。
      //   mapFull  … 地図を全部描き直す（指を止めた／離したとき、ずれが大きいときだけ）
      //   mapMove  … パン・ピンチ中の1フレーム（CSS transform の更新のみ）
      //   piece    … ピースを持って動かす1フレーム（#fx の前回範囲を消して描く）
      benchmark: function (n) {
        n = n || 30;
        var t0 = now();
        for (var i = 0; i < n; i++) { renderMap(view); mctx.getImageData(0, 0, 1, 1); }
        var mapFull = (now() - t0) / n;
        var t1 = now(), v0 = Object.assign({}, view);
        for (var j = 0; j < n; j++) { view.tx = v0.tx + (j % 10); applyMapTransform(); mapCanvas.getBoundingClientRect(); }
        var mapMove = (now() - t1) / n;
        view.tx = v0.tx;
        var p = world.byId[1];
        fxPrev = [0, 0, L.W, L.H];
        var t2 = now();
        for (var k = 0; k < n; k++) {
          active = { phase: 'return', pref: p, pose: { x: L.W / 2 + (k % 10), y: L.mapH / 2, s: view.s } };
          drawFx(t2);
          fctx.getImageData(0, 0, 1, 1);
        }
        var piece = (now() - t2) / n;
        active = null;
        drawFx(now());
        renderMap(view);
        schedule();
        return { mapFull: mapFull, mapMove: mapMove, piece: piece };
      }
    }
  };
})();
