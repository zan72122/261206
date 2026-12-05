/*
 * 沖縄本島 市町村パズル（文字なし）
 *
 * 形状データ: data/okinawa_municipalities_simplified.geojson（26市町村）
 *   出典: 国土交通省 国土数値情報 行政区域データ（N03, 2024年1月1日時点, CC BY 4.0）
 *
 * 方針（事実に忠実）:
 *   - 地図は実寸・北が上・一枚。全市町村が同じ縮尺。拡大表示・別枠表示・デフォルメはしない。
 *   - 投影はメルカトル（等角）を本島中央の緯度で km 単位に正規化したもの。
 *     経度方向の縮み（cos 26.5°）が補正され、縦横比は歪まない。
 *   - トレイのピースも全市町村で共通の縮尺（大きさの比が実際と同じ）。
 *     最大のピースがトレイ枠に収まる縮尺で、小さい市町村は小さいまま。
 *   - ピースを持つと地図と同じ縮尺になる。
 *
 * 音声（BRIEF2）は voice.js。ここからは場面ごとに呼ぶだけ:
 *   持った → hold、はまった → placed、地図の違う場所で離した → 励まし、完成 → complete（紙吹雪と同時）。
 *
 * 難易度（BRIEF3、レベル1〜99）の中身は difficulty.js（OkinawaLevel）、レベルの数字ボタンと選ぶ画面は level.js。
 * ここでは各易化を行う: 持ったら自動ズーム（選ぶ前の表示へ戻す）／ヒントの光、トレイの数・出題順、境界線の見せ方。
 * 地図の形・位置・縮尺は変えない（易化は表示と介助の範囲だけ）。
 */
(function () {
  'use strict';

  var DATA_URL = 'data/okinawa_municipalities_simplified.geojson';
  var Lv = window.OkinawaLevel;
  var LEVEL_KEY = 'okinawa-puzzle-level';
  // トレイ（BRIEF.md 13）: 画面右側の縦配列、2列グリッド。個数が変わっても2列のまま行数だけが変わる
  // （8個 = 2列×4行 … 4個 = 2列×2行。一度に出す数はレベルで決まる: L1〜50 は8個、L60〜 は4個）。
  var TRAY_COLS = 2;
  var TRAY_MAX = 8;       // トレイに並ぶ最大数（BRIEF3）。トレイの縮尺はこの最大の格子で決める
  var EARTH_R = 6371.0088; // km
  var ZOOM_IN_MS = 380, ZOOM_BACK_MS = 450;     // 自動ズームで寄る／選ぶ前の表示へ戻る時間
  var GLOW_IN_MS = 150, GLOW_OUT_MS = 150;      // ヒントの光が点く／消える時間
  var SVGNS = 'http://www.w3.org/2000/svg';

  // 吸着の許容距離（km）: 市町村ごとに
  //   min( max(0.6 × √面積, 1.2km), 0.55 × 最も近い市町村の中心までの距離, 4km )
  // → 小さい市町村でも指の誤差程度は許容し、隣の市町村の位置（1つ分のずれ）では吸着しない。
  var TOL_AREA_K = 0.6;
  var TOL_MIN_KM = 1.2;
  var TOL_NN_K = 0.55;
  var TOL_MAX_KM = 4.0;

  // ---------------- DOM ----------------
  var app = document.getElementById('app');
  var stage = document.getElementById('stage');
  var mapSvg = document.getElementById('map');
  var world = document.getElementById('world');
  var G = {};             // 地図の層（buildMap で作る）
  var tray = document.getElementById('tray');
  var band = document.getElementById('band');
  var layer = document.getElementById('drag-layer');

  // ---------------- 状態 ----------------
  var pieces = [];        // 26市町村
  var island = null;      // 全体の外接矩形（km）
  var maxBW = 1, maxBH = 1;
  var order = [];         // シャッフルされた出題順（pieces の添字）
  var batchStart = 0;     // order 内の現在の回の先頭
  var slots = [];         // トレイの枠 {el, piece, tp, ready}
  var placedCount = 0;
  var complete = false;
  var geom = null;        // difficulty.js に渡す形状（km）: { byId: { コード: { id, box, rings, cx, cy } } }
  var indexOf = {};       // 市町村コード → pieces の添字

  // 難易度: round = 今の回のレベル、pending = 途中で「続ける」を選んで予約した次の回のレベル、
  // saved = 保存してあるレベル（次にページを開いたときの回のレベル。クリアすると次のレベルになる）
  var lv = { round: 1, pending: null, saved: 1, P: null };
  var roundBatch = 4;     // 今の回のトレイの数
  var levelListeners = [];
  var viewAnim = null;    // 地図の表示のアニメーション（自動ズーム）
  var zoomHome = null;    // 自動ズームする前の表示（選択が終わったらここへ戻す）
  var glow = null;        // ヒントの光
  var selAll = false;     // 持っている間だけ全体の境界線を出している

  var L = {};             // レイアウト
  var view = { s: 1, tx: 0, ty: 0 }; // 画面座標 = km × s + t
  var trayShown = true;

  var ptrs = new Map();   // 地図上の指
  var gesture = null;     // 地図のパン／ピンチ
  var inertia = null;
  var drag = null;        // 持っているピース
  var renderQueued = false;

  // ---------------- 小道具 ----------------
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
  function easeInOut(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function now() { return performance.now(); }

  // 音声（voice.js）。読み込めていない・失敗してもゲームは止めない
  function voice(kind, id) {
    var V = window.OkinawaVoice;
    if (!V || typeof V[kind] !== 'function') return;
    try { V[kind](id); } catch (err) { /* 無音で続行 */ }
  }

  // ---------------- 形状データ → 平面（km） ----------------
  function mercY(latDeg) {
    var phi = latDeg * Math.PI / 180;
    return Math.log(Math.tan(Math.PI / 4 + phi / 2));
  }

  function buildPieces(geo) {
    var feats = geo.features;
    var lo0 = Infinity, lo1 = -Infinity, la0 = Infinity, la1 = -Infinity;
    feats.forEach(function (f) {
      polygonsOf(f.geometry).forEach(function (poly) {
        poly.forEach(function (ring) {
          ring.forEach(function (c) {
            if (c[0] < lo0) lo0 = c[0]; if (c[0] > lo1) lo1 = c[0];
            if (c[1] < la0) la0 = c[1]; if (c[1] > la1) la1 = c[1];
          });
        });
      });
    });
    var lon0 = (lo0 + lo1) / 2, lat0 = (la0 + la1) / 2;
    var rad = Math.PI / 180;
    var k = EARTH_R * Math.cos(lat0 * rad); // 中央緯度で 1 km = 1 単位
    var my0 = mercY(lat0);
    function proj(c) { return [k * (c[0] - lon0) * rad, -k * (mercY(c[1]) - my0)]; }

    var list = feats.map(function (f) {
      var rings = [];
      var area = 0, cxs = 0, cys = 0;
      polygonsOf(f.geometry).forEach(function (poly) {
        poly.forEach(function (ring, ri) {
          var pts = ring.map(proj);
          rings.push(pts);
          var a = 0, x = 0, y = 0;
          for (var i = 0; i < pts.length - 1; i++) {
            var x0 = pts[i][0], y0 = pts[i][1], x1 = pts[i + 1][0], y1 = pts[i + 1][1];
            var cr = x0 * y1 - x1 * y0;
            a += cr; x += (x0 + x1) * cr; y += (y0 + y1) * cr;
          }
          a /= 2;
          if (a === 0) return;
          var sign = ri === 0 ? 1 : -1; // 外周 − 穴
          var aa = Math.abs(a);
          area += sign * aa;
          cxs += sign * aa * (x / (6 * a));
          cys += sign * aa * (y / (6 * a));
        });
      });
      var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      rings.forEach(function (r) {
        r.forEach(function (p) {
          if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
          if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
        });
      });
      var d = rings.map(function (r) {
        return 'M' + r.map(function (p) { return p[0].toFixed(3) + ' ' + p[1].toFixed(3); }).join('L') + 'Z';
      }).join('');
      return {
        id: f.properties.id,
        d: d,
        rings: rings,
        box: [x0, y0, x1, y1],
        parts: rings.length,
        x0: x0, y0: y0, bw: x1 - x0, bh: y1 - y0,
        bcx: (x0 + x1) / 2, bcy: (y0 + y1) / 2,
        area: area, cx: cxs / area, cy: cys / area,
        tol: 0, nn: 0,
        placed: false, path: null
      };
    });

    list.forEach(function (p) {
      var nn = Infinity;
      list.forEach(function (q) {
        if (q !== p) nn = Math.min(nn, Math.hypot(p.cx - q.cx, p.cy - q.cy));
      });
      p.nn = nn;
      p.tol = Math.min(Math.max(TOL_AREA_K * Math.sqrt(p.area), TOL_MIN_KM), TOL_NN_K * nn, TOL_MAX_KM);
    });
    return list;
  }

  function polygonsOf(g) {
    if (g.type === 'Polygon') return [g.coordinates];
    if (g.type === 'MultiPolygon') return g.coordinates;
    return [];
  }

  // ---------------- レイアウト ----------------
  function layout() {
    L.W = app.clientWidth;
    L.H = app.clientHeight;
    L.bandH = band.getBoundingClientRect().height;
    L.mapH = L.H - L.bandH;           // 地図の描画領域の高さ（下端の帯の上まで）
    // トレイは画面右側の縦長の領域。地図はその左の縦長の領域に見える（地図の描画はトレイの裏まで続く）
    L.trayW = Math.round(clamp(L.W * 0.34, 120, 480));
    app.style.setProperty('--tray-w', L.trayW + 'px');
    L.trayLeft = L.W - L.trayW;
    L.line = 4;                       // トレイ左端の緑の線
    L.padX = clamp(L.trayW * 0.03, 3, 14);
    L.colW = (L.trayW - L.line - 2 * L.padX) / TRAY_COLS;
    // 格子は右上のボタン（音声・レベル）の下から（ボタンとピースが重ならないように）
    var btnBottom = 0;
    ['voice-toggle', 'level-toggle'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) btnBottom = Math.max(btnBottom, b.getBoundingClientRect().bottom);
    });
    var gap = clamp(L.H * 0.01, 4, 10);
    L.gridTop = Math.round(btnBottom + gap);
    L.gridH = Math.max(40, L.mapH - L.gridTop - gap);
    // トレイの共通縮尺（px/km）: 最大数（2列×4行）のマスに最大のピースが収まる大きさ。
    // 並ぶ数が減ってマスが大きくなっても縮尺は変えない（大きさの比が実際と同じまま）。
    var cellH = L.gridH / Math.ceil(TRAY_MAX / TRAY_COLS);
    var innerW = L.colW - 2 * clamp(L.colW * 0.06, 3, 16);
    var innerH = cellH - 2 * clamp(cellH * 0.06, 3, 14);
    L.trayS = Math.min(innerW / maxBW, innerH / maxBH);

    var IW = island.x1 - island.x0, IH = island.y1 - island.y0;
    var visW = L.W - L.trayW;
    // 初期縮尺: 本島の東西幅が地図の領域の幅に収まる（南北は収まりきらないのでスクロールする）
    L.s0 = Math.min(visW * 0.94 / IW, L.mapH * 2.2 / IH);
    // 縮小は本島全体が一画面に見えるところまで、拡大は初期の3.5倍まで
    L.sMin = Math.min(visW / IW, L.mapH / IH) * 0.75;
    L.sMax = L.s0 * 3.5;
  }

  // 地図が見えている領域の幅（トレイが出ているときはその左側だけ）
  function visibleW() { return trayShown ? L.W - L.trayW : L.W; }

  // 画面中央（km）が動ける範囲。本島が画面の3/4以下に収まる縮尺では全体が画面内に残り、
  // それより拡大しているときは本島の端が画面の1/4の位置まで来るところまでスクロールできる。
  function centerRange(min, max, h) {
    var B = Math.max(2 * h - (max - min), h / 2); // 画面が本島の外へはみ出してよい量
    return [min + h - B, max - h + B];
  }

  // 表示 v（{s, tx, ty}）を、幅 vw の見えている領域に対して動ける範囲に収める（v を書き換える）
  function clampViewOf(v, vw) {
    v.s = clamp(v.s, L.sMin, L.sMax);
    var vh = L.mapH;
    var cx = (vw / 2 - v.tx) / v.s;
    var cy = (vh / 2 - v.ty) / v.s;
    var rx = centerRange(island.x0, island.x1, vw / 2 / v.s);
    var ry = centerRange(island.y0, island.y1, vh / 2 / v.s);
    var ccx = clamp(cx, rx[0], rx[1]);
    var ccy = clamp(cy, ry[0], ry[1]);
    v.tx = vw / 2 - ccx * v.s;
    v.ty = vh / 2 - ccy * v.s;
    return { x: ccx !== cx, y: ccy !== cy };
  }

  function clampView() { return clampViewOf(view, visibleW()); }

  function centerView(cx, cy, s) {
    view.s = s;
    view.tx = visibleW() / 2 - cx * s;
    view.ty = L.mapH / 2 - cy * s;
    clampView();
  }

  function applyView() {
    world.setAttribute('transform',
      'matrix(' + view.s + ' 0 0 ' + view.s + ' ' + view.tx + ' ' + view.ty + ')');
  }

  function requestRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(function () {
      renderQueued = false;
      applyView();
    });
  }

  // 表示を target（{s, tx, ty}）へ動かす。倍率は等比で、中心は直線で動かす
  function animateView(target, ms, onDone) {
    var c = function (v) { return [(L.W / 2 - v.tx) / v.s, (L.mapH / 2 - v.ty) / v.s]; };
    viewAnim = {
      s0: view.s, c0: c(view), s1: target.s, c1: c(target),
      target: { s: target.s, tx: target.tx, ty: target.ty },
      t0: now(), ms: ms, onDone: onDone || null
    };
    requestAnimationFrame(stepViewAnim);
  }

  function stepViewAnim() {
    var A = viewAnim;
    if (!A) return;
    var k = clamp((now() - A.t0) / A.ms, 0, 1), e = easeInOut(k);
    view.s = A.s0 * Math.pow(A.s1 / A.s0, e);
    view.tx = L.W / 2 - lerp(A.c0[0], A.c1[0], e) * view.s;
    view.ty = L.mapH / 2 - lerp(A.c0[1], A.c1[1], e) * view.s;
    if (k >= 1) {
      view.s = A.target.s; view.tx = A.target.tx; view.ty = A.target.ty;
      viewAnim = null;
      applyView();
      if (A.onDone) A.onDone();
      return;
    }
    applyView();
    requestAnimationFrame(stepViewAnim);
  }

  // 自動ズームの途中・戻る途中で地図を触ったら、そこで止めて、選ぶ前の表示へは戻さない
  function stopViewAnimByUser() {
    if (!viewAnim) return;
    viewAnim = null;
    zoomHome = null;
  }

  // ---------------- 地図 ----------------
  // 地図の層（下から）:
  //   base   まだはまっていない市町村（グレー。境界線を隠すレベルでは線なし）
  //   seams  境界線を隠すときに、市町村の境（簡略化でできた細い隙間を含む）を陸の色で埋める線
  //   coast  境界線を隠すときの海岸線
  //   placed はまった市町村（緑。どのレベルでも輪郭を描く）
  //   sel    持っている間だけ出す、正解とその近くの市町村の境界線
  //   glow   ヒントの光
  function svgEl(tag, attrs, parent) {
    var el = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    if (parent) parent.appendChild(el);
    return el;
  }

  function buildMap() {
    ['base', 'seams', 'coast', 'placed', 'sel', 'glow'].forEach(function (id) { G[id] = svgEl('g', { id: id }, world); });
    pieces.forEach(function (p) {
      p.path = svgEl('path', { d: p.d, 'fill-rule': 'evenodd', 'vector-effect': 'non-scaling-stroke', 'data-id': p.id }, G.base);
    });
    // ヒントの光で光らせる本島の半分（北部側／南部側）
    G.halves = {};
    Object.keys(Lv.HALVES).forEach(function (h) {
      var g = svgEl('g', { 'data-half': h, opacity: '0' }, G.glow);
      g.style.display = 'none';
      Lv.HALVES[h].forEach(function (id) { svgEl('path', { d: pieces[indexOf[id]].d, 'fill-rule': 'evenodd' }, g); });
      G.halves[h] = g;
    });
  }

  function linesD(lines) {
    return lines.map(function (l) {
      return 'M' + l.map(function (p) { return p[0].toFixed(3) + ' ' + p[1].toFixed(3); }).join('L');
    }).join('');
  }

  // 海岸線と市町村の境の線（境界線を隠すレベルで初めて使うときに作る）
  var bordersBuilt = false;
  function buildBorderLayers() {
    if (bordersBuilt) return;
    bordersBuilt = true;
    var sp = Lv.splitBorders(geom);
    var buckets = {};
    sp.inner.forEach(function (x) { (buckets[x.gap] = buckets[x.gap] || []).push(x.line); });
    // 隙間の幅（km、地図と一緒に拡大縮小）の線と、画面上で 1.5px の線（境目のにじみ消し）
    Object.keys(buckets).forEach(function (gap) {
      svgEl('path', { d: linesD(buckets[gap]), 'stroke-width': String(Number(gap) * 1.2) }, G.seams);
    });
    svgEl('path', { d: linesD(sp.inner.map(function (x) { return x.line; })), class: 'px', 'vector-effect': 'non-scaling-stroke' }, G.seams);
    svgEl('path', { d: linesD(sp.coast), 'vector-effect': 'non-scaling-stroke' }, G.coast);
  }

  // 境界線の見せ方: いつもの地図（全部の境界線）か、境界線を隠した地図か
  function updateBorders() {
    var mode = lv.P ? lv.P.border.mode : 'always';
    var off = !complete && mode !== 'always' && !selAll;
    if (off) buildBorderLayers();
    mapSvg.classList.toggle('borders-off', off);
  }

  // ---------------- トレイ ----------------
  function buildSlots() {
    for (var i = 0; i < TRAY_MAX; i++) {
      var el = document.createElement('div');
      el.className = 'slot';
      tray.appendChild(el);
      var slot = { el: el, piece: -1, tp: null, ready: false, index: i };
      el.addEventListener('pointerdown', onSlotDown.bind(null, slot));
      slots.push(slot);
    }
  }

  function batchSize() { return Math.max(0, Math.min(roundBatch, order.length - batchStart)); }

  // マス i の矩形（トレイ内の座標。トレイは画面の上端から始まるので y は画面座標と同じ）。
  // 2列グリッドで左上から右へ並べ、行数 = ⌈個数 / 2⌉。行はトレイの高さを等分する。
  function slotRect(i) {
    var rows = Math.max(1, Math.ceil(batchSize() / TRAY_COLS));
    var rowH = L.gridH / rows;
    return {
      x: L.line + L.padX + (i % TRAY_COLS) * L.colW,
      y: L.gridTop + Math.floor(i / TRAY_COLS) * rowH,
      w: L.colW, h: rowH
    };
  }

  // トレイ内でのピースの画面上の矩形
  function trayPieceRect(slot) {
    var p = pieces[slot.piece], r = slotRect(slot.index);
    var w = p.bw * L.trayS, h = p.bh * L.trayS;
    return {
      x: L.trayLeft + r.x + (r.w - w) / 2,
      y: r.y + (r.h - h) / 2,
      w: w, h: h
    };
  }

  function pieceSvg(p, w, h, cls) {
    var svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('class', cls);
    svg.setAttribute('viewBox', p.x0 + ' ' + p.y0 + ' ' + p.bw + ' ' + p.bh);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('width', w);
    svg.setAttribute('height', h);
    svg.style.width = w + 'px';
    svg.style.height = h + 'px';
    var path = document.createElementNS(SVGNS, 'path');
    path.setAttribute('d', p.d);
    path.setAttribute('fill-rule', 'evenodd');
    path.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.appendChild(path);
    return svg;
  }

  function layoutSlots() {
    var n = batchSize();
    slots.forEach(function (slot, i) {
      var el = slot.el;
      if (i >= n) { el.style.display = 'none'; return; }
      var r = slotRect(i);
      el.style.display = '';
      el.style.left = r.x + 'px';
      el.style.top = r.y + 'px';
      el.style.width = r.w + 'px';
      el.style.height = r.h + 'px';
      if (slot.piece >= 0 && slot.tp) {
        var p = pieces[slot.piece];
        var w = p.bw * L.trayS, h = p.bh * L.trayS;
        slot.tp.setAttribute('width', w);
        slot.tp.setAttribute('height', h);
        slot.tp.style.width = w + 'px';
        slot.tp.style.height = h + 'px';
        slot.tp.style.left = (r.w - w) / 2 + 'px';
        slot.tp.style.top = (r.h - h) / 2 + 'px';
      }
    });
  }

  function loadBatch(animated) {
    var n = batchSize();
    slots.forEach(function (slot, i) {
      if (slot.tp) { slot.tp.remove(); slot.tp = null; }
      slot.piece = -1;
      slot.ready = false;
      slot.el.removeAttribute('data-id');
      if (i >= n) return;
      var p = pieces[order[batchStart + i]];
      slot.piece = order[batchStart + i];
      slot.el.setAttribute('data-id', p.id);
      var tp = pieceSvg(p, p.bw * L.trayS, p.bh * L.trayS, 'tp');
      if (animated) {
        tp.classList.add('enter');
        tp.style.animationDelay = (i * 0.06) + 's';
      }
      slot.el.appendChild(tp);
      slot.tp = tp;
      slot.ready = true;
    });
    layoutSlots();
  }

  function setTray(shown, instant) {
    trayShown = shown;
    tray.classList.toggle('instant', !!instant);
    tray.classList.toggle('away', !shown);
  }

  // ---------------- 地図のパン／ピンチ／ホイール ----------------
  function onStageDown(e) {
    if (drag) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    stopViewAnimByUser();
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    stopInertia();
    beginGesture();
  }

  function beginGesture() {
    var ids = Array.from(ptrs.keys());
    if (ids.length === 1) {
      var p = ptrs.get(ids[0]);
      gesture = { type: 'pan', id: ids[0], lx: p.x, ly: p.y, samples: [{ t: now(), x: p.x, y: p.y }] };
      stage.classList.add('panning');
    } else if (ids.length >= 2) {
      var a = ptrs.get(ids[0]), b = ptrs.get(ids[1]);
      var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      gesture = {
        type: 'pinch', ids: [ids[0], ids[1]],
        d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        s0: view.s,
        kx: (mx - view.tx) / view.s, ky: (my - view.ty) / view.s
      };
    } else {
      gesture = null;
      stage.classList.remove('panning');
    }
  }

  function onStageMove(e) {
    if (!ptrs.has(e.pointerId)) return;
    var pt = ptrs.get(e.pointerId);
    pt.x = e.clientX; pt.y = e.clientY;
    if (!gesture || drag) return;
    if (gesture.type === 'pan') {
      if (e.pointerId !== gesture.id) return;
      view.tx += pt.x - gesture.lx;
      view.ty += pt.y - gesture.ly;
      gesture.lx = pt.x; gesture.ly = pt.y;
      var t = now();
      gesture.samples.push({ t: t, x: pt.x, y: pt.y });
      while (gesture.samples.length > 2 && t - gesture.samples[0].t > 100) gesture.samples.shift();
      clampView();
      requestRender();
    } else if (gesture.type === 'pinch') {
      var a = ptrs.get(gesture.ids[0]), b = ptrs.get(gesture.ids[1]);
      if (!a || !b) return;
      var d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      view.s = clamp(gesture.s0 * d / gesture.d0, L.sMin, L.sMax);
      view.tx = mx - gesture.kx * view.s;
      view.ty = my - gesture.ky * view.s;
      clampView();
      requestRender();
    }
  }

  function onStageUp(e) {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    var g = gesture;
    if (ptrs.size > 0) {
      beginGesture();
    } else {
      gesture = null;
      stage.classList.remove('panning');
      if (g && g.type === 'pan' && e.type === 'pointerup' && !drag) startInertia(g.samples);
    }
  }

  function startInertia(samples) {
    if (samples.length < 2) return;
    var a = samples[0], b = samples[samples.length - 1];
    var dt = b.t - a.t;
    if (dt <= 0 || now() - b.t > 60) return;
    var vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt; // px/ms
    if (Math.hypot(vx, vy) < 0.08) return;
    inertia = { vx: vx, vy: vy, t: now() };
    requestAnimationFrame(stepInertia);
  }

  function stepInertia(t) {
    if (!inertia) return;
    var dt = Math.min(48, Math.max(0, t - inertia.t));
    inertia.t = t;
    view.tx += inertia.vx * dt;
    view.ty += inertia.vy * dt;
    var hit = clampView();
    if (hit.x) inertia.vx = 0;
    if (hit.y) inertia.vy = 0;
    var decay = Math.exp(-dt / 325);
    inertia.vx *= decay; inertia.vy *= decay;
    requestRender();
    if (Math.hypot(inertia.vx, inertia.vy) < 0.01) { inertia = null; return; }
    requestAnimationFrame(stepInertia);
  }

  function stopInertia() { inertia = null; }

  function onWheel(e) {
    e.preventDefault();
    if (drag) return;
    stopInertia();
    stopViewAnimByUser();
    var dy = e.deltaY * (e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? L.H : 1));
    var s1 = clamp(view.s * Math.exp(-dy * 0.0015), L.sMin, L.sMax);
    var kx = (e.clientX - view.tx) / view.s, ky = (e.clientY - view.ty) / view.s;
    view.s = s1;
    view.tx = e.clientX - kx * s1;
    view.ty = e.clientY - ky * s1;
    clampView();
    requestRender();
  }

  // ---------------- ピースのドラッグ ----------------
  function onSlotDown(slot, e) {
    if (drag || complete || slot.piece < 0 || !slot.ready) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    // ピースを掴んだら地図は動かさない
    ptrs.clear();
    gesture = null;
    stage.classList.remove('panning');
    stopInertia();

    try { slot.el.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }

    var p = pieces[slot.piece];
    var r = trayPieceRect(slot);
    // 自動ズームするレベルでは、寄った先の縮尺でピースを作る（持っている間はいつも地図と同じ縮尺）
    var zt = lv.P.zoom !== null ? zoomTarget(p.id) : null;
    var S = zt ? zt.s : view.s;
    var el = pieceSvg(p, p.bw * S, p.bh * S, 'float');
    layer.appendChild(el);
    slot.tp.classList.add('lifted');

    drag = {
      id: e.pointerId, slot: slot, piece: p, el: el, S: S,
      u: clamp((e.clientX - r.x) / r.w, 0, 1),
      v: clamp((e.clientY - r.y) / r.h, 0, 1),
      fx: e.clientX, fy: e.clientY,
      sx: r.x, sy: r.y, t0: now(),
      X: r.x, Y: r.y, sc: L.trayS,
      state: 'drag'
    };
    setTray(false);
    applyFloat();
    requestAnimationFrame(dragLoop);
    beginSelection(p, zt);
    voice('hold', p.id);
  }

  // 持ち上げ時: トレイの大きさ → 地図と同じ縮尺へ（指の位置を基準に）。自動ズーム中も地図の縮尺に合わせる
  function updateDragPos() {
    var d = drag, p = d.piece;
    var e = easeOut(clamp((now() - d.t0) / 160, 0, 1));
    d.sc = lerp(L.trayS, view.s, e);
    var ax = d.fx - d.u * p.bw * d.sc;
    var ay = d.fy - d.v * p.bh * d.sc;
    d.X = lerp(d.sx, ax, e);
    d.Y = lerp(d.sy, ay, e);
  }

  function applyFloat() {
    var d = drag;
    d.el.style.transform = 'translate3d(' + d.X + 'px,' + d.Y + 'px,0) scale(' + (d.sc / d.S) + ')';
  }

  function dragLoop() {
    if (!drag || drag.state !== 'drag') return;
    updateDragPos();
    applyFloat();
    requestAnimationFrame(dragLoop);
  }

  function onWinMove(e) {
    if (!drag || drag.state !== 'drag' || e.pointerId !== drag.id) return;
    drag.fx = e.clientX;
    drag.fy = e.clientY;
  }

  function onWinUp(e) {
    if (!drag || drag.state !== 'drag' || e.pointerId !== drag.id) return;
    drag.fx = e.clientX;
    drag.fy = e.clientY;
    release(e.type === 'pointerup');
  }

  function release(dropped) {
    var d = drag, p = d.piece;
    d.state = 'settle';
    // 自動ズームの途中で離したら、そこで止める（見えているとおりに判定する）
    if (viewAnim) { viewAnim = null; applyView(); }
    updateDragPos();
    applyFloat();

    var ok = false;
    if (dropped) {
      // 指が示している位置（地図と同じ縮尺で指に付いたピース）での市町村の中心と、
      // 正しい中心との距離（km）。持ち上げ演出の途中で離しても指の位置で判定する。
      var cx = (d.fx + (0.5 - d.u) * p.bw * view.s - view.tx) / view.s;
      var cy = (d.fy + (0.5 - d.v) * p.bh * view.s - view.ty) / view.s;
      ok = Math.hypot(cx - p.bcx, cy - p.bcy) <= p.tol;
    }
    endSelection();

    // 音声: はまった → placed。地図の違う場所で離した → 励まし。
    // トレイの場所（画面右側。持ち上げ中は退いている）で離したのは戻しただけなので励まさない（日本版と同じ）。
    if (ok) voice('placed', p.id);
    else if (dropped && d.fx < L.trayLeft) voice('miss');

    var X0 = d.X, Y0 = d.Y, sc0 = d.sc;
    if (ok) {
      var X1 = p.x0 * view.s + view.tx, Y1 = p.y0 * view.s + view.ty, sc1 = view.s;
      tween(120, easeOut, function (t) {
        d.X = lerp(X0, X1, t); d.Y = lerp(Y0, Y1, t); d.sc = lerp(sc0, sc1, t);
        applyFloat();
      }, function () { place(d); });
    } else {
      setTray(true);
      zoomBack(); // 外してトレイに戻すときも、選ぶ前の表示へ戻す
      var r = trayPieceRect(d.slot);
      tween(240, easeInOut, function (t) {
        d.X = lerp(X0, r.x, t); d.Y = lerp(Y0, r.y, t); d.sc = lerp(sc0, L.trayS, t);
        applyFloat();
      }, function () { backToTray(d); });
    }
  }

  function backToTray(d) {
    d.el.remove();
    d.slot.tp.classList.remove('lifted');
    drag = null;
  }

  function place(d) {
    var p = d.piece;
    p.placed = true;
    p.path.classList.add('placed');
    G.placed.appendChild(p.path); // はまった市町村の層へ（輪郭を手前に）
    d.el.remove();
    var slot = d.slot;
    if (slot.tp) { slot.tp.remove(); slot.tp = null; }
    slot.piece = -1;
    slot.ready = false;
    slot.el.removeAttribute('data-id');
    drag = null;
    placedCount++;

    if (placedCount >= pieces.length) {
      complete = true;
      setTray(false);
      updateBorders();
      if (zoomHome) zoomBack();
      else { clampView(); requestRender(); }
      celebrate();
      finishRound();
      return;
    }
    if (slots.every(function (s) { return s.piece < 0; })) {
      batchStart += roundBatch;
      loadBatch(true);
    }
    setTray(true);
    zoomBack(); // はまったら選ぶ前の表示へ戻す
  }

  function cancelDrag() {
    if (!drag) return;
    var d = drag;
    if (d.state === 'drag') endSelection();
    d.state = 'cancel';
    d.el.remove();
    if (d.slot.tp) d.slot.tp.classList.remove('lifted');
    drag = null;
    setTray(!complete, true);
  }

  // ---------------- 難易度: 選択中の易化（自動ズーム・ヒントの光・境界線） ----------------
  // 自動ズームで寄る先（持っている間はトレイが退くので、画面の幅いっぱいを地図として使う）
  function zoomTarget(id) {
    var W = L.W, H = L.mapH, pad = Math.round(Math.max(24, Math.min(W, H) * 0.05));
    var z = Lv.zoomView(geom, id, lv.P.zoom, W, H, pad, L.sMax);
    var t = { s: z.s, tx: W / 2 - z.c[0] * z.s, ty: H / 2 - z.c[1] * z.s };
    clampViewOf(t, W);
    return t;
  }

  // ピースを持った（選んだ）
  function beginSelection(p, zt) {
    var P = lv.P;
    if (zt) {
      // 自動ズーム: その市町村の地域（レベルが上がるほど広い範囲）が映るように寄る。
      // 前の選択から戻っている途中なら、戻る先（選ぶ前の表示）はそのまま覚えておく
      if (!zoomHome) zoomHome = { s: view.s, tx: view.tx, ty: view.ty };
      stopInertia();
      animateView(zt, ZOOM_IN_MS);
    } else if (P.glow) {
      // ヒントの光: その市町村を含む本島の半分がほんのり光る（ズームとは同時に使わない）
      startGlow(Lv.halfOf(p.id), P.glow, p.id);
    }
    if (P.border.mode === 'held') {
      selAll = true;
      updateBorders();
    } else if (P.border.mode === 'near') {
      [p.id].concat(Lv.nearIds(geom, p.id, P.border.near)).forEach(function (id) {
        svgEl('path', { d: pieces[indexOf[id]].d, 'fill-rule': 'evenodd', 'vector-effect': 'non-scaling-stroke', 'data-sel': id }, G.sel);
      });
    }
  }

  // 選択が終わった（離した）。表示の戻しは、はまったら place、戻すなら release で行う
  function endSelection() {
    if (glow && !glow.end) glow.end = now();
    while (G.sel.firstChild) G.sel.removeChild(G.sel.firstChild);
    if (selAll) {
      selAll = false;
      updateBorders();
    }
  }

  // 自動ズーム前の表示へ戻す
  function zoomBack() {
    if (!zoomHome) return;
    var home = { s: zoomHome.s, tx: zoomHome.tx, ty: zoomHome.ty };
    clampViewOf(home, visibleW());
    animateView(home, ZOOM_BACK_MS, function () { zoomHome = null; });
  }

  function startGlow(half, g, id) {
    if (glow) glow.el.style.display = 'none';
    glow = { el: G.halves[half], half: half, id: id, t0: now(), end: 0, opacity: g.opacity, duration: g.duration };
    glow.el.setAttribute('opacity', '0');
    glow.el.style.display = '';
    requestAnimationFrame(stepGlow);
  }

  function glowAlpha(t) {
    var g = glow, el = t - g.t0, D = g.duration;
    var a = g.opacity * clamp(el / GLOW_IN_MS, 0, 1) * clamp((D - el) / (D * 0.3), 0, 1);
    if (g.end) a *= clamp(1 - (t - g.end) / GLOW_OUT_MS, 0, 1);
    return a;
  }

  function stepGlow() {
    if (!glow) return;
    var t = now();
    if (t - glow.t0 >= glow.duration || (glow.end && t - glow.end >= GLOW_OUT_MS)) { stopGlow(); return; }
    glow.el.setAttribute('opacity', glowAlpha(t).toFixed(3));
    requestAnimationFrame(stepGlow);
  }

  function stopGlow() {
    if (!glow) return;
    glow.el.style.display = 'none';
    glow.el.setAttribute('opacity', '0');
    glow = null;
  }

  // ---------------- 難易度: レベルの保存と回の始まり ----------------
  function loadLevel() {
    try {
      var v = window.localStorage.getItem(LEVEL_KEY);
      return v == null ? Lv.MIN : Lv.clampLevel(v);
    } catch (err) {
      return Lv.MIN;
    }
  }

  function saveLevel(n) {
    try { window.localStorage.setItem(LEVEL_KEY, String(n)); } catch (err) { /* 保存できなくても遊べる */ }
  }

  function levelInfo() {
    return { round: lv.round, pending: lv.pending, saved: lv.saved, done: complete, placed: placedCount, total: pieces.length || 26, started: !!island };
  }

  function emitLevel(reason) {
    var info = levelInfo();
    levelListeners.forEach(function (f) { try { f(info, reason); } catch (err) { /* noop */ } });
  }

  // 1回クリアで1段階アップ（99 は 99 のまま）。途中で「続ける」を選んでいたら、そのレベルを次の回にする
  function finishRound() {
    var next = lv.pending != null ? lv.pending : Math.min(Lv.MAX, lv.round + 1);
    lv.pending = null;
    lv.saved = next;
    saveLevel(next);
    emitLevel('clear');
  }

  // レベル n で最初から始める（地図を全部グレーに戻し、初めの表示にして、出題順を作り直す）
  function startRound(n) {
    cancelDrag();
    viewAnim = null;
    zoomHome = null;
    stopGlow();
    stopInertia();
    ptrs.clear();
    gesture = null;
    stage.classList.remove('panning');
    voice('stop');
    var cv = app.querySelector('.confetti');
    if (cv) cv.remove();
    celebrated = false;

    lv.round = Lv.clampLevel(n);
    lv.pending = null;
    lv.saved = lv.round;
    lv.P = Lv.params(lv.round);
    saveLevel(lv.round);

    pieces.forEach(function (p) {
      p.placed = false;
      p.path.classList.remove('placed');
      G.base.appendChild(p.path);
    });
    placedCount = 0;
    complete = false;
    order = Lv.makeOrder(lv.round).map(function (id) { return indexOf[id]; });
    roundBatch = lv.P.batch;
    batchStart = 0;
    setTray(true, true);
    loadBatch(true);
    centerView((island.x0 + island.x1) / 2, (island.y0 + island.y1) / 2, L.s0);
    applyView();
    updateBorders();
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

  function tween(ms, ease, step, done) {
    var t0 = now();
    var owner = drag;
    function f() {
      if (!owner || drag !== owner) return; // 途中で取り消された
      var t = clamp((now() - t0) / ms, 0, 1);
      step(ease(t));
      if (t < 1) requestAnimationFrame(f); else done();
    }
    requestAnimationFrame(f);
  }

  // ---------------- 完成（紙吹雪・一度だけ） ----------------
  var celebrated = false;
  function celebrate() {
    if (celebrated) return;
    celebrated = true;
    voice('complete');
    var cv = document.createElement('canvas');
    cv.className = 'confetti';
    app.appendChild(cv);
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W = L.W, H = L.H;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    var ctx = cv.getContext('2d');
    ctx.scale(dpr, dpr);
    var colors = ['#4dac0c', '#5dc119', '#f6c300', '#ff6f61', '#3fa9f5', '#ff9f1c', '#b06bff', '#ffffff'];
    var parts = [];
    var count = Math.round(clamp(W * H / 7000, 120, 260));
    for (var i = 0; i < count; i++) {
      parts.push({
        x: Math.random() * W,
        y: -20 - Math.random() * H * 0.6,
        vx: (Math.random() - 0.5) * 0.12,
        vy: 0.12 + Math.random() * 0.18,
        w: 7 + Math.random() * 8,
        h: 4 + Math.random() * 5,
        r: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.012,
        ph: Math.random() * Math.PI * 2,
        c: colors[i % colors.length]
      });
    }
    var T = 5200, t0 = now(), last = t0;
    function frame() {
      var t = now();
      var dt = Math.min(40, t - last);
      last = t;
      var el = t - t0;
      ctx.clearRect(0, 0, W, H);
      ctx.globalAlpha = el > T - 900 ? Math.max(0, (T - el) / 900) : 1;
      for (var i = 0; i < parts.length; i++) {
        var q = parts[i];
        q.vy += 0.00018 * dt;
        q.x += (q.vx + Math.sin(q.ph + el * 0.004) * 0.06) * dt;
        q.y += q.vy * dt;
        q.r += q.vr * dt;
        if (q.y > H + 30) continue;
        ctx.save();
        ctx.translate(q.x, q.y);
        ctx.rotate(q.r);
        ctx.scale(1, Math.abs(Math.cos(q.r * 1.7)) * 0.8 + 0.2);
        ctx.fillStyle = q.c;
        ctx.fillRect(-q.w / 2, -q.h / 2, q.w, q.h);
        ctx.restore();
      }
      if (el < T) requestAnimationFrame(frame);
      else cv.remove();
    }
    requestAnimationFrame(frame);
  }

  // ---------------- 画面サイズの変化 ----------------
  function onResize() {
    if (!island) return;
    cancelDrag();
    viewAnim = null;
    zoomHome = null; // 画面サイズが変わったら、自動ズーム前の表示には戻さない
    var cx = (visibleW() / 2 - view.tx) / view.s;
    var cy = (L.mapH / 2 - view.ty) / view.s;
    var z = view.s / L.s0;
    layout();
    centerView(cx, cy, clamp(L.s0 * z, L.sMin, L.sMax));
    layoutSlots();
    requestRender();
  }

  // ---------------- 起動 ----------------
  function start(geo) {
    pieces = buildPieces(geo);
    if (pieces.length !== 26) console.warn('市町村の数が26ではありません:', pieces.length);
    island = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    pieces.forEach(function (p) {
      island.x0 = Math.min(island.x0, p.x0);
      island.y0 = Math.min(island.y0, p.y0);
      island.x1 = Math.max(island.x1, p.x0 + p.bw);
      island.y1 = Math.max(island.y1, p.y0 + p.bh);
      maxBW = Math.max(maxBW, p.bw);
      maxBH = Math.max(maxBH, p.bh);
    });

    geom = { byId: {} };
    pieces.forEach(function (p, i) {
      indexOf[p.id] = i;
      geom.byId[p.id] = { id: p.id, box: p.box, rings: p.rings, cx: p.cx, cy: p.cy };
    });

    layout();
    buildMap();
    buildSlots();
    startRound(lv.saved);

    stage.addEventListener('pointerdown', onStageDown);
    stage.addEventListener('pointermove', onStageMove);
    stage.addEventListener('pointerup', onStageUp);
    stage.addEventListener('pointercancel', onStageUp);
    stage.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('pointermove', onWinMove);
    window.addEventListener('pointerup', onWinUp);
    window.addEventListener('pointercancel', onWinUp);
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
  }

  // ブラウザ標準のジェスチャ（ページの拡大・スクロール・長押しメニュー）を止める
  document.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
  document.addEventListener('gesturechange', function (e) { e.preventDefault(); });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  tray.addEventListener('wheel', function (e) { e.preventDefault(); }, { passive: false });

  lv.round = lv.saved = loadLevel();
  lv.P = Lv.params(lv.round);

  // ---------------- level.js と検証用 ----------------
  window.OkinawaPuzzle = {
    level: levelInfo,
    // レベル n で最初から始める（保存もする）
    startRound: function (n) { if (island) startRound(n); },
    // 途中で「続ける」: 今の回はそのまま、次の回を n で始める
    setPending: function (n) { if (island) setPending(n); },
    onLevel: function (f) { if (typeof f === 'function') levelListeners.push(f); },
    // 持っているピースをトレイに戻す（レベルを選ぶ画面を開くとき）
    cancelHold: function () { if (drag && drag.state === 'drag') release(false); },
    // 検証用（コンソールから。画面には何も出さない）
    debug: {
      params: function () { return lv.P; },
      status: function () {
        return {
          level: lv.round, placed: placedCount, total: pieces.length, done: complete, batch: roundBatch,
          order: order.map(function (i) { return pieces[i].id; }), batchStart: batchStart,
          tray: slots.filter(function (s) { return s.piece >= 0; }).map(function (s) { return pieces[s.piece].id; })
        };
      },
      view: function () { return { s: view.s, tx: view.tx, ty: view.ty, s0: L.s0, sMin: L.sMin, sMax: L.sMax, animating: !!viewAnim, trayLeft: L.trayLeft, W: L.W, mapH: L.mapH }; },
      // 地図の表示を変える（倍率 s[px/km]、見えている領域の中央に来る点 cx, cy[km]）
      setView: function (s, cx, cy) { if (!island) return; viewAnim = null; zoomHome = null; centerView(cx, cy, s); applyView(); },
      zoomHome: function () { return zoomHome ? { s: zoomHome.s, tx: zoomHome.tx, ty: zoomHome.ty } : null; },
      zoomTarget: function (id) { return lv.P && lv.P.zoom !== null && island ? zoomTarget(id) : null; },
      zoomBox: function (id) { return lv.P && lv.P.zoom !== null && geom ? Lv.zoomView(geom, id, lv.P.zoom, L.W, L.mapH, Math.round(Math.max(24, Math.min(L.W, L.mapH) * 0.05)), L.sMax).box : null; },
      glow: function () { return glow ? { half: glow.half, id: glow.id, opacity: glow.opacity, duration: glow.duration, alpha: Number(glow.el.getAttribute('opacity')), ended: !!glow.end } : null; },
      borders: function () {
        return { off: mapSvg.classList.contains('borders-off'), selAll: selAll, sel: Array.prototype.map.call(G.sel.childNodes, function (n) { return Number(n.getAttribute('data-sel')); }) };
      }
    }
  };

  fetch(DATA_URL)
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(start)
    .catch(function (err) { console.error('形状データを読み込めませんでした:', err); });
})();
