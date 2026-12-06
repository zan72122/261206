/*
 * hints.js — お助けアイコン（BRIEF5）の計算: どの県のアイコンを、地図のどこに、どの大きさで、どの順に出すか。
 * 描画・DOM には触れない。ブラウザ（window.PrefHints）と Node（require）の両方から使う。
 *
 * トレイのピース（正解の県）1つ分ずつ、まわりの県に「その県自身のアイコン」（hint_icons/icon_{コード}.svg）を
 * 時間とともに1つずつ出していく（自動提示。どのピースをいつ出すかは game.js）。出す順は次の2段。
 *
 *   1. 近づき（approach）: 正解の県から遠い県 → 近い県の順に、正解のまわりの左右上下へ散らしながら出す。
 *      正解に接する県（狭い海峡をはさむ県も含む）は使わない。最後の1つは、接していない県のうち正解にいちばん近い県
 *      （＝正解に隣接する一歩手前）。ここまででは、正解とその隣の県の一帯が空いて見えるだけで、正解は決まらない。
 *   2. 4隅（corner）: 正解の県の外接矩形の4隅（北西・北東・南東・南西）それぞれの方向にある県のアイコンを、
 *      その隅の近くに出す。4つそろうと正解の県を囲む形になる。隅の方向に県がない（海しかない）ときは、その隅には出さない。
 *      4隅は別々の県で作る。
 *
 * どのアイコンも正解の県には重ならない（アイコンを描く正方形が、離島も含めた正解の県の輪郭から離れている）。正解の県の
 * アイコンは出さない。アイコン同士も大きくは重ねない。アイコンは置く県の大きさに合わせて大きくし（上限あり）、小さい県では
 * 少しはみ出してよい。表示範囲（自動ズーム中は寄った先の範囲）に入らない県には、近づきのアイコンを出さない。
 *
 * 出すタイミングは difficulty.js の params().icons: レベル帯と無関係の固定ペース（1秒で1つ目、1.5秒ごと、最後から2秒で次へ）。
 * 4隅（囲み）まで出すのは、そのピースの何巡目の提示からかがレベル帯で決まり（前半は毎回・中盤は2巡目から・後半は3巡目から）、
 * それより前の巡では近づきの最後（正解に接していない県のうちいちばん近い県 = 囲みの一歩手前）で止める。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PrefHints = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  // アイコンの大きさ[画面px]: 置く県に入る円の直径 × FILL を minPx〜maxPx に収める
  var ICON = { minPx: 34, maxPx: 64, fill: 1.2 };
  var SAMPLE_N = 160;      // 県ごとに調べる内側の点の数（格子）
  var ISLAND_KM2 = 100;    // アイコンを置いてよい島の大きさ[km²]（いちばん大きい本体はいつも可）
  var ADJ_GAP = 0.3;       // 正解とこれより近い県（接する県・狭い海峡の向こうの県）は近づきに使わない[投影単位 ≈ 25〜30km]
  var CORNER_GAP = 0.3;    // 4隅のアイコンの縁と正解の輪郭のすき間の上限（アイコンの半径とどちらか大きいほう）[投影単位]
  var FAR_GAP = 2.0;       // まわりが海ばかりの県で、4隅を探す範囲[投影単位 ≈ 200km]
  var MARGIN_PX = 2;       // アイコンの縁と正解の輪郭の最小のすき間[px]
  var OVERLAP = 0.8;       // アイコン同士の中心の距離 ≥ 半径の和 × これ
  var OVERFLOW_W = 1.0;    // 4隅: 県からのはみ出しの重み
  var CAND = 6;            // 4隅: 隅ごとに調べる県の数
  var NONADJ_W = 1.0;      // 4隅: 正解と県境を接していない県を使うときの重み（接する県がその隅にないときだけ使われる）
  var TOUCH_GAP = 0.05;    // 県境を接している（簡略化データの隙間 0.03 程度を見込む）[投影単位]
  var DIR_W = 0.5, RND_W = 0.25; // 近づき: 前のアイコンと同じ向きを避ける重み・ゆらぎの重み

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  // ---------- 形の計算 ----------
  function inRings(rings, x, y) {
    var inside = false;
    for (var k = 0; k < rings.length; k++) {
      var r = rings[k], n = r.length / 2;
      for (var i = 0, j = n - 1; i < n; j = i++) {
        var xi = r[2 * i], yi = r[2 * i + 1], xj = r[2 * j], yj = r[2 * j + 1];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
    return inside;
  }

  function inPref(p, x, y) {
    for (var i = 0; i < p.parts.length; i++) {
      var pt = p.parts[i], b = pt.box;
      if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inRings(pt.rings, x, y)) return true;
    }
    return false;
  }

  // 点 (x, y) から県 p の輪郭（海岸線・県境）までの距離。parts を渡すとその部分（ピースの形 = p.core など）だけで測る
  function distToPref(p, x, y, parts) {
    var best = Infinity;
    parts = parts || p.parts;
    for (var i = 0; i < parts.length; i++) {
      var pt = parts[i], b = pt.box;
      var bg = Math.max(0, b[0] - x, x - b[2], b[1] - y, y - b[3]);
      if (bg * bg >= best) continue;
      for (var k = 0; k < pt.rings.length; k++) {
        var r = pt.rings[k], n = r.length / 2;
        for (var a = 0, c = n - 1; a < n; c = a++) {
          var x0 = r[2 * c], y0 = r[2 * c + 1], dx = r[2 * a] - x0, dy = r[2 * a + 1] - y0, L2 = dx * dx + dy * dy;
          var t = L2 ? ((x - x0) * dx + (y - y0) * dy) / L2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          var ex = x0 + t * dx - x, ey = y0 + t * dy - y, d = ex * ex + ey * ey;
          if (d < best) best = d;
        }
      }
    }
    return Math.sqrt(best);
  }

  /*
   * アイコン（中心 (x, y)、半径 r = 一辺の半分の、軸にそろった正方形）が県 p に重ならないか。
   * 絵は正方形の隅まで届くことがあるので円ではなく正方形で判定する: 中心が県の外にあり、県の輪郭のどの辺も
   * 正方形（を margin だけ広げたもの）に入らない（辺までのチェビシェフ距離 ≥ r + margin）。
   */
  function squareClear(p, x, y, r, margin) {
    var need = r + (margin || 0);
    if (inPref(p, x, y)) return false;
    for (var i = 0; i < p.parts.length; i++) {
      var pt = p.parts[i], b = pt.box;
      if (Math.max(b[0] - x, x - b[2], b[1] - y, y - b[3]) >= need) continue;
      for (var k = 0; k < pt.rings.length; k++) {
        var rg = pt.rings[k], n = rg.length / 2;
        for (var a = 0, c = n - 1; a < n; c = a++) {
          if (chebSeg(x, y, rg[2 * c], rg[2 * c + 1], rg[2 * a], rg[2 * a + 1]) < need) return false;
        }
      }
    }
    return true;
  }

  // 点 (x, y) から線分までのチェビシェフ距離 min_t max(|X(t) − x|, |Y(t) − y|)（凸なので候補の t で最小を取る）
  function chebSeg(x, y, x0, y0, x1, y1) {
    var a = x0 - x, b = x1 - x0, c = y0 - y, d = y1 - y0;
    var ts = [0, 1], best = Infinity;
    if (b) ts.push(-a / b);
    if (d) ts.push(-c / d);
    if (b - d) ts.push((c - a) / (b - d));
    if (b + d) ts.push(-(a + c) / (b + d));
    for (var i = 0; i < ts.length; i++) {
      var t = ts[i] < 0 ? 0 : ts[i] > 1 ? 1 : ts[i];
      var v = Math.max(Math.abs(a + b * t), Math.abs(c + d * t));
      if (v < best) best = v;
    }
    return best;
  }

  // 2県のピースの形（本体と近くの島。遠くの離島は除く）の最短距離（頂点 → 相手の輪郭 の両向きの最小。
  // 簡略化データの県境には 0.03 程度の細い隙間がある）
  function prefGap(p, q) {
    var b = p.coreBox, c = q.coreBox;
    var bg = Math.hypot(Math.max(0, b[0] - c[2], c[0] - b[2]), Math.max(0, b[1] - c[3], c[1] - b[3]));
    if (bg > 1) return bg;
    var best = Infinity;
    [[p, q], [q, p]].forEach(function (pq) {
      pq[0].core.forEach(function (pt) {
        pt.rings.forEach(function (r) {
          for (var i = 0; i < r.length; i += 2) {
            var d = distToPref(pq[1], r[i], r[i + 1], pq[1].core);
            if (d < best) best = d;
          }
        });
      });
    });
    return best;
  }

  /*
   * 県ごとの下ごしらえ（world ごとに1回）: アイコンを置ける内側の点（格子）と、その点から県の輪郭までの距離 c
   * （その点を中心に県からはみ出さずに描ける円の半径）。pole = c がいちばん大きい点（県の「いちばん内側」）。
   */
  var cache = typeof WeakMap === 'function' ? new WeakMap() : null;
  var lastWorld = null, lastData = null;
  function prepare(world) {
    if (cache && cache.has(world)) return cache.get(world);
    if (!cache && lastWorld === world) return lastData;
    var data = { pref: {}, gap: {} };
    world.prefs.forEach(function (p) { data.pref[p.id] = preparePref(p); });
    if (cache) cache.set(world, data); else { lastWorld = world; lastData = data; }
    return data;
  }

  function preparePref(p) {
    var main = p.parts.reduce(function (m, x) { return !m || x.area > m.area ? x : m; }, null);
    var parts = p.parts.filter(function (x) { return x === main || x.km2 >= ISLAND_KM2; });
    var A = parts.reduce(function (s, x) { return s + x.area; }, 0);
    var h = Math.sqrt(A / SAMPLE_N), pts = [];
    parts.forEach(function (part) {
      var b = part.box, n0 = pts.length;
      for (var x = (Math.floor(b[0] / h) + 0.5) * h; x <= b[2]; x += h) {
        for (var y = (Math.floor(b[1] / h) + 0.5) * h; y <= b[3]; y += h) {
          if (inRings(part.rings, x, y)) pts.push({ x: x, y: y, c: distToPref(p, x, y) });
        }
      }
      if (pts.length === n0 && inRings(part.rings, part.cx, part.cy)) pts.push({ x: part.cx, y: part.cy, c: distToPref(p, part.cx, part.cy) });
    });
    if (!pts.length) pts.push({ x: p.center[0], y: p.center[1], c: 0 });
    // いちばん内側の点を山登りで少し詰める
    var pole = pts.reduce(function (m, x) { return x.c > m.c ? x : m; }, pts[0]);
    pole = { x: pole.x, y: pole.y, c: pole.c };
    for (var step = h / 2; step > h / 64; step /= 2) {
      var moved = true;
      while (moved) {
        moved = false;
        for (var k = 0; k < 8; k++) {
          var a = (Math.PI * k) / 4, x2 = pole.x + Math.cos(a) * step, y2 = pole.y + Math.sin(a) * step;
          if (!inPref(p, x2, y2)) continue;
          var c2 = distToPref(p, x2, y2);
          if (c2 > pole.c) { pole = { x: x2, y: y2, c: c2 }; moved = true; }
        }
      }
    }
    pts.push(pole);
    pts.sort(function (a, b) { return b.c - a.c; }); // 内側の点から順に
    return { pts: pts, pole: pole, step: h };
  }

  function gapOf(world, data, a, b) {
    var k = a < b ? a + '-' + b : b + '-' + a;
    if (!(k in data.gap)) data.gap[k] = prefGap(world.byId[a], world.byId[b]);
    return data.gap[k];
  }

  // 県 id に置くアイコンの大きさ[画面px]（倍率 s のとき）
  function iconPx(world, id, s, o) {
    o = o || ICON;
    var pole = prepare(world).pref[id].pole;
    return clamp(2 * pole.c * s * (o.fill || ICON.fill), o.minPx || ICON.minPx, o.maxPx || ICON.maxPx);
  }

  // 正解の県に接する県（ピースの形どうしが ADJ_GAP より近い県）
  function adjacent(world, id) {
    var data = prepare(world);
    return world.prefs.filter(function (q) { return q.id !== id && gapOf(world, data, id, q.id) < ADJ_GAP; })
      .map(function (q) { return q.id; });
  }

  /*
   * 正解の県 id のアイコンの出し方。
   *   o.s       : 地図の倍率（画面px / 投影単位）。自動ズームするときは寄った先の倍率
   *   o.view    : 表示範囲 [x0, y0, x1, y1]（投影座標）。省略すると全域
   *   o.approach: 近づきのアイコンの数（レベル帯で決まる）
   *   o.rnd     : 乱数（省略で Math.random）
   * 返り値: { id, approach: [icon], corners: [icon] }（それぞれ出す順）。
   *   icon = { id: 置く県, kind: 'approach' | 'corner', slot | dir, x, y: 中心（投影座標）, r: 半径（投影単位）,
   *            px: 大きさ[画面px]（倍率 o.s のとき）, d: 正解の輪郭までの距離 }
   */
  function plan(world, id, o) {
    var data = prepare(world), T = world.byId[id], s = o.s, rnd = o.rnd || Math.random;
    var view = o.view || null, margin = MARGIN_PX / s, placed = [];
    function radius(qid) { return iconPx(world, qid, s, o) / 2 / s; }
    function freeOf(x, y, r) {
      for (var i = 0; i < placed.length; i++) if (Math.hypot(placed[i].x - x, placed[i].y - y) < OVERLAP * (placed[i].r + r)) return false;
      return true;
    }
    function inView(x, y, r) {
      return !view || (x >= view[0] + r && x <= view[2] - r && y >= view[1] + r && y <= view[3] - r); // 欠けずに見える
    }

    // ---- 4隅 ----
    var TB = T.coreBox, cx = (TB[0] + TB[2]) / 2, cy = (TB[1] + TB[3]) / 2;
    var DIRS = [
      { dir: 'nw', c: [TB[0], TB[1]], sx: -1, sy: -1 },
      { dir: 'ne', c: [TB[2], TB[1]], sx: 1, sy: -1 },
      { dir: 'se', c: [TB[2], TB[3]], sx: 1, sy: 1 },
      { dir: 'sw', c: [TB[0], TB[3]], sx: -1, sy: 1 }
    ];
    // 4隅の候補: 各県の内側の点のうち、正解に重ならず、正解のピースの形の近く（アイコンの縁から maxGap 以内）にあり、
    // その隅の側（外接矩形の中心から見た象限）にある点。隅に近く、置く県からはみ出さない点ほどよい。
    // まわりが海ばかりの県（北海道・長崎・沖縄など）で2つ未満しか見つからないときは、空いている隅だけ遠くの県まで探す（FAR_GAP）。
    function cornerOptions(gapCap) {
      var opts = [];
      world.prefs.forEach(function (q) {
        if (q.id === id) return;
        var r = radius(q.id), maxGap = gapCap || Math.max(CORNER_GAP, r);
        var far = gapOf(world, data, id, q.id) < TOUCH_GAP ? 0 : NONADJ_W; // 県境を接する県を先に使う
        var b = q.box, tb = T.coreBox;
        if (Math.max(b[0] - tb[2], tb[0] - b[2], b[1] - tb[3], tb[1] - b[3]) > 2 * r + maxGap) return;
        var reach = r + maxGap;
        data.pref[q.id].pts.forEach(function (pt) {
          if (Math.max(tb[0] - pt.x, pt.x - tb[2], tb[1] - pt.y, pt.y - tb[3]) > reach) return; // 明らかに遠い点は測らない
          var dCore = distToPref(T, pt.x, pt.y, T.core);
          if (dCore > reach || dCore < r + margin) return;
          if (!squareClear(T, pt.x, pt.y, r, margin)) return; // 離島も含めて正解に重ねない
          DIRS.forEach(function (D, k) {
            if ((pt.x - cx) * D.sx < 0 || (pt.y - cy) * D.sy < 0) return;
            var cost = Math.hypot(pt.x - D.c[0], pt.y - D.c[1]) + OVERFLOW_W * Math.max(0, r - pt.c) + far;
            opts.push({ k: k, id: q.id, x: pt.x, y: pt.y, r: r, d: dCore, cost: cost });
          });
        });
      });
      return opts.sort(function (a, b) { return a.cost - b.cost; });
    }
    // 割り当て: 隅ごとに県ごとのいちばんよい点（上位 CAND 県）を候補にして、埋まる隅の数がいちばん多く、
    // その中で隅までの距離の合計がいちばん小さい組み合わせを総当たりで選ぶ（4隅は別々の県・アイコン同士は重ねない）
    var byCorner = [], usedId = {};
    function assign(opts) {
      var cand = [[], [], [], []], seen = {};
      opts.forEach(function (c) {
        var key = c.k + ':' + c.id;
        if (seen[key] || cand[c.k].length >= CAND || byCorner[c.k] || usedId[c.id] || !freeOf(c.x, c.y, c.r)) return;
        seen[key] = true;
        cand[c.k].push(c);
      });
      var best = null, bestN = 0, bestCost = Infinity, pick = [];
      (function walk(k, n, cost) {
        if (k === 4) {
          if (n > bestN || (n === bestN && cost < bestCost)) { bestN = n; bestCost = cost; best = pick.slice(); }
          return;
        }
        if (n + (4 - k) < bestN) return;
        pick[k] = null;
        walk(k + 1, n, cost);
        cand[k].forEach(function (c) {
          for (var j = 0; j < k; j++) {
            var o = pick[j];
            if (o && (o.id === c.id || Math.hypot(o.x - c.x, o.y - c.y) < OVERLAP * (o.r + c.r))) return;
          }
          pick[k] = c;
          walk(k + 1, n + 1, cost + c.cost);
          pick[k] = null;
        });
      })(0, 0, 0);
      (best || []).forEach(function (c, k) {
        if (!c) return;
        byCorner[k] = c;
        usedId[c.id] = true;
        placed.push(c);
      });
    }
    assign(cornerOptions(0));
    if (placed.length < 2) assign(cornerOptions(FAR_GAP)); // まわりが海ばかりの県: 空いている隅だけ遠くまで探す
    var corners = [];
    byCorner.forEach(function (c, k) {
      if (c) corners.push({ id: c.id, kind: 'corner', dir: DIRS[k].dir, x: c.x, y: c.y, r: c.r, px: c.r * 2 * s, d: c.d });
    });
    for (var i = corners.length - 1; i > 0; i--) { // 出す順は毎回ばらばらに
      var j = Math.floor(rnd() * (i + 1)), tmp = corners[i];
      corners[i] = corners[j];
      corners[j] = tmp;
    }

    // ---- 近づき ----
    var pool = [];
    world.prefs.forEach(function (q) {
      if (q.id === id || usedId[q.id] || gapOf(world, data, id, q.id) < ADJ_GAP) return;
      var r = radius(q.id), pts = data.pref[q.id].pts;
      for (var i = 0; i < pts.length; i++) { // いちばん内側の点から、表示範囲に入って正解に重ならない点を探す
        var pt = pts[i];
        if (!inView(pt.x, pt.y, r) || !squareClear(T, pt.x, pt.y, r, margin)) continue;
        pool.push({ id: q.id, x: pt.x, y: pt.y, r: r, d: distToPref(T, pt.x, pt.y, T.core) });
        break;
      }
    });
    var approach = [], A = o.approach || 0, prev = null;
    if (pool.length && A > 0) {
      var dmin = Infinity, dmax = 0;
      pool.forEach(function (c) { dmin = Math.min(dmin, c.d); dmax = Math.max(dmax, c.d); });
      dmax = Math.max(dmin, dmax * (0.5 + 0.5 * rnd())); // 最初の1つは遠い県から毎回ちがう県を
      for (var k = 0; k < A; k++) {
        var want = A === 1 ? dmin : dmin * Math.pow(dmax / dmin, (A - 1 - k) / (A - 1));
        var best = null, bestCost = Infinity;
        for (var n = 0; n < pool.length; n++) {
          var c = pool[n];
          if (c.used || (prev && c.d >= prev.d) || !freeOf(c.x, c.y, c.r)) continue;
          var cost = Math.abs(Math.log((c.d + 0.05) / (want + 0.05))) + RND_W * rnd();
          if (prev) {
            var ax = c.x - cx, ay = c.y - cy, bx = prev.x - cx, by = prev.y - cy;
            var cos = (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1);
            cost += DIR_W * (1 + cos) / 2;
          }
          if (cost < bestCost) { bestCost = cost; best = c; }
        }
        if (!best) continue; // この回は出さない（出す時刻はずらさない）
        best.used = true;
        placed.push(best);
        prev = best;
        approach.push({ id: best.id, kind: 'approach', slot: k, x: best.x, y: best.y, r: best.r, px: best.r * 2 * s, d: best.d });
      }
    }
    return { id: id, approach: approach, corners: corners };
  }

  // そのピースの pass 巡目（1から）の提示で、4隅の囲みまで出すか
  function surrounds(cfg, pass) { return (pass || 1) >= cfg.surroundFrom; }

  /*
   * 1ピース分の提示の予定。cfg = difficulty.js の params().icons、pl = plan() の結果、pass = そのピースの何巡目の提示か（1から）。
   *   出す順: 近づき（遠い県 → 近い県）→ 4隅（囲みまで行く巡だけ）。i 番目（0から）のアイコンを start + i × step に出す。
   *   囲みまで行かない巡は、近づきの最後（囲みの一歩手前）で止める。
   * 返り値: { surround: 4隅まで出すか, icons: [icon に at（提示を始めてからの時刻[ms]）を足したもの],
   *          until: 消して次のピースへ移る時刻[ms] = 最後のアイコン + hold（アイコンが1つもないときは start） }
   */
  function timeline(cfg, pl, pass) {
    var surround = surrounds(cfg, pass);
    var seq = pl.approach.concat(surround ? pl.corners : []);
    var icons = seq.map(function (a, i) { return Object.assign({}, a, { at: cfg.start + i * cfg.step }); });
    return { surround: surround, icons: icons, until: icons.length ? icons[icons.length - 1].at + cfg.hold : cfg.start };
  }

  return {
    ICON: ICON,
    ADJ_GAP: ADJ_GAP,
    prepare: prepare,
    inPref: inPref,
    distToPref: distToPref,
    squareClear: squareClear,
    iconPx: iconPx,
    adjacent: adjacent,
    plan: plan,
    timeline: timeline,
    surrounds: surrounds
  };
});
