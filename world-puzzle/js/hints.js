/*
 * hints.js — お助けアイコン（BRIEF5 世界版。提示のしかたは BRIEF5R の自動提示）の計算:
 * どの国のアイコンを、地図のどこに、どの大きさで、どの順に出すか。描画・DOM には触れない。
 * ブラウザ（window.WorldHints）と Node（require）の両方から使う。都道府県版 pref-puzzle/js/hints.js の世界版。
 *
 * アイコン（hint_icons/icon_{order2桁}.svg）は BRIEF5.md の対応表の38か国にだけある（パキスタン・ナイジェリアはなし）。
 * トレイのピース（正解の国 T）1つ分ずつ、T のまわりの国に「その国自身のアイコン」を時間とともに1つずつ出す
 * （どのピースをいつ出すかは game.js）。アイコンを置くのは対象40か国のうちアイコンのある国の上だけで、
 * T 自身・日本（土台）・パキスタン・ナイジェリア・対象外の国には出さない。
 *
 * 出す順（BRIEF5 世界版の「輪」。地域・隣接地域・半球は difficulty.js の BRIEF3 の対応表をそのまま使う）:
 *   輪1: T と半球が違い、地域も隣接地域でもない国（最も遠い）
 *   輪2: T と半球は同じで、地域も隣接地域でもない国
 *   輪3: T の隣接地域の国
 *   輪4: T と同じ地域の国
 *   輪5: T に隣接する国。陸の隣国（difficulty.js の LAND）でアイコンのある国。それが2つ未満（無い／少ない）なら、
 *        海を挟んで最も近い国（輪郭どうしの距離が最小。SEA_MAX 以内）を1つ足す（BRIEF3 の周辺表示と同じ考え方）
 *   輪6（囲み）: T の重心から見て北西・北東・南東・南西の4方向（方向はメルカトル平面上の重心の位置で分ける）それぞれで、
 *        T の外接矩形のその隅に最も近いところへアイコンを置ける国。極端に遠い方向（隅から REACH より遠い）は、
 *        まだ使っていない国のうちその隅に最も近い国で代用し、それも遠ければ空ける（囲みが不完全でもよい。
 *        無理に遠くのアイコンで形を作らない）。4隅は別々の国。
 *   1つの国はどれか1つの輪に入る（輪5 → 4 → 3 → 2 → 1 の順に当てはめる）。輪6に使った国は輪1〜5には出さない
 *   （1回の提示で同じ国のアイコンは1つだけ）。輪1〜5からは T に近い（重心距離）側から最大2か国（PER_RING。BRIEF5R
 *   むぎ決定）、出すときは同じ輪の中で遠い国から。提示の順は 輪1 → 輪2 → … → 輪5 → 輪6（北西・北東・南東・南西）。
 *
 * 置き方（地図の投影座標。最低サイズ化した国は拡大後の表示の形で考える）:
 *   - アイコンはその国の表示上の形の内側の点に置く（最低サイズ化した国では、ほかの対象国・日本の上に来る点は使わない）。
 *     ±180度をまたぐ国（ロシア・アメリカ・ニュージーランド）は面積最大ポリゴンの上だけ（BRIEF.md の重心規則と同じ）。
 *     ほかの国は本体と、ある程度大きい島（ISLAND_MIN 以上）の上。
 *   - 輪1〜5: その国の「真ん中」（内側ほど・面積最大ポリゴンの重心に近いほどよい点）。
 *   - 輪6: T の外接矩形の隅に最も近い点（その国からはみ出すほど少し嫌う）。
 *   - どのアイコンも T（表示上の形。拡大した国は拡大後、地図の反対の端に分かれた部分も含む）には重ならない:
 *     アイコンを描く正方形（を MARGIN_PX 広げたもの）に T の輪郭が入らず、中心が T の外。アイコン同士も大きくは重ねない。
 *   - 大きさ: その国の表示上の太さ（内側に描ける円の直径）× fill を minPx〜maxPx に収める（小さい国では少しはみ出す）。
 *     置き場所は全体表示の倍率で決める。拡大して見ているときの大きさは iconPx(太さ, そのときの倍率) で、上限があるので
 *     地図の上での大きさ（投影単位）は全体表示のときより大きくならない＝拡大しても T には重ならない。
 *
 * 出すタイミング（difficulty.js の params().icons。BRIEF5R のむぎ設計）: 1秒で1つ目、1.5秒ごとに1つ、最後から2秒で消して次へ。
 * 4隅（囲み）まで出すのは、そのピースの何巡目の提示からかがレベル帯で決まり（前半は毎回・中盤は2巡目から・後半は3巡目から）、
 * それより前の巡では輪5まで（囲みの一歩手前）で止める。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./difficulty.js'));
  else root.WorldHints = factory(root.WorldLevel);
})(typeof window !== 'undefined' ? window : this, function (Lv) {
  'use strict';

  // BRIEF5.md の「アイコン対応表」（order → 題材）。null はアイコンなし。題材を変えたときは CHANGED に元の題材を残す
  var SUBJECTS = {
    1: 'マトリョーシカ人形', 2: 'メープルの葉（赤）', 3: '自由の女神', 4: 'パンダ', 5: 'カーニバルの羽飾り',
    6: 'カンガルー', 7: 'タージ・マハル', 8: '国旗の太陽（顔のある太陽）', 9: 'ラクダ', 10: 'サボテン',
    11: 'コモドドラゴン', 12: 'ペルシャ猫', 13: 'ゲル（白い丸いテント）', 14: 'ペンギン', 15: 'リャマ',
    16: 'コーヒー（カップと豆）', 17: 'ピラミッド', 18: null, 19: '熱気球', 20: 'モアイ像',
    21: 'フェズ帽子（赤い帽子）', 22: 'ひまわり', 23: '黒い牛（闘牛の牛）', 24: 'エッフェル塔', 25: 'ゾウ',
    26: 'プレッツェル', 27: 'ダーラヘスト（赤い木馬）', 28: 'ノンラー（円錐形の帽子）', 29: 'ジープニー', 30: 'ピザ',
    31: 'キウイ（鳥）', 32: '赤い二階建てバス', 33: 'キリン', 34: null, 35: 'チマチョゴリ',
    36: '神殿の白い柱', 37: 'クラシックカー', 38: '雄鶏（ガロ・デ・バルセロス）', 39: '風車', 40: '穴あきチーズ'
  };
  var CHANGED = {}; // 対応表から題材を変えた国（order → 対応表の題材）。今回はなし

  var ICON = { minPx: 30, maxPx: 52, fill: 1.2 }; // アイコンの大きさ[画面px]: 置く国の太さ × fill を minPx〜maxPx に
  var PER_RING = 2;        // 輪1〜5 のそれぞれから出す国の数の上限（BRIEF5R むぎ決定）
  var MARGIN_PX = 2;       // アイコンの縁と正解の国の輪郭のすき間[px]（全体表示で）
  var OVERLAP = 0.8;       // アイコン同士: 中心の距離 ≥ 半径の和 × これ
  var SEA_MAX = 20;        // 輪5に足す「海を挟んで最も近い国」の輪郭どうしの距離の上限[投影単位 ≈ 度]
  var REACH_ABS = 24, REACH_K = 0.8; // 4隅: 隅からの距離が max(REACH_ABS, REACH_K × 正解の大きさ) を超えたら「極端に遠い」
  var OVERFLOW_W = 1.0;    // 4隅: 置く国からのはみ出し（アイコンの半径 − 内側の余裕）の重み
  var CENTER_W = 0.25;     // 輪1〜5: 置く点のよさ = 内側の余裕 − CENTER_W × 重心からの距離
  var GRID_N = 400, GRID_MIN = 0.1, GRID_MAX = 1.5; // 国ごとの格子: 面積を GRID_N 個ほどに分ける刻み（MIN〜MAX）[投影単位]
  var ISLAND_MIN = 0.5;    // アイコンを置いてよい島の面積[投影単位²]（その国最大のポリゴンはいつも可）
  var DIRS = [             // 4隅（y は北が小さい）
    { dir: 'nw', sx: -1, sy: -1 },
    { dir: 'ne', sx: 1, sy: -1 },
    { dir: 'se', sx: 1, sy: 1 },
    { dir: 'sw', sx: -1, sy: 1 }
  ];

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function hasIcon(order) { return !!SUBJECTS[order]; }
  function fileOf(order) { return 'hint_icons/icon_' + pad2(order) + '.svg'; }
  function iconOrders() {
    var a = [];
    for (var o = 1; o <= 40; o++) if (SUBJECTS[o]) a.push(o);
    return a;
  }

  // ---------- 形の計算 ----------
  function unionBox(boxes) {
    var b = [Infinity, Infinity, -Infinity, -Infinity];
    boxes.forEach(function (x) {
      if (x[0] < b[0]) b[0] = x[0];
      if (x[1] < b[1]) b[1] = x[1];
      if (x[2] > b[2]) b[2] = x[2];
      if (x[3] > b[3]) b[3] = x[3];
    });
    return b;
  }

  function ringBox(r) {
    var b = [Infinity, Infinity, -Infinity, -Infinity];
    for (var i = 0; i < r.length; i += 2) {
      if (r[i] < b[0]) b[0] = r[i];
      if (r[i] > b[2]) b[2] = r[i];
      if (r[i + 1] < b[1]) b[1] = r[i + 1];
      if (r[i + 1] > b[3]) b[3] = r[i + 1];
    }
    return b;
  }

  function boxGap(a, b) {
    return Math.max(0, a[0] - b[2], b[0] - a[2], a[1] - b[3], b[1] - a[3]);
  }

  function mainPart(c) {
    return c.parts.reduce(function (m, p) { return !m || p.area > m.area ? p : m; }, null);
  }

  // 表示上の座標（最低サイズ化した国は中心を基準に mag 倍。geo.js の dispBox・game.js の描き方と同じ）
  function dispRing(c, r) {
    if (c.mag === 1) return r;
    var m = c.mag, cx = c.center[0], cy = c.center[1], out = new Array(r.length);
    for (var i = 0; i < r.length; i += 2) {
      out[i] = cx + (r[i] - cx) * m;
      out[i + 1] = cy + (r[i + 1] - cy) * m;
    }
    return out;
  }

  function dispParts(c, parts) {
    return parts.map(function (p) {
      var rings = p.rings.map(function (r) { return dispRing(c, r); });
      return { rings: rings, box: ringBox(rings[0]) };
    });
  }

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

  // parts（{ rings, box } の配列。互いに重ならない）の内側か
  function inParts(parts, x, y) {
    for (var i = 0; i < parts.length; i++) {
      var b = parts[i].box;
      if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inRings(parts[i].rings, x, y)) return true;
    }
    return false;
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

  /*
   * アイコン（中心 (x, y)、半径 r = 一辺の半分の、軸にそろった正方形）が parts（正解の国の表示上の形）に重ならないか。
   * 絵は正方形の隅まで届くことがあるので円ではなく正方形で判定する: 中心が形の外にあり、形の輪郭のどの辺も
   * 正方形（を margin だけ広げたもの）に入らない（辺までのチェビシェフ距離 ≥ r + margin）。
   */
  function squareClear(parts, x, y, r, margin) {
    var need = r + (margin || 0);
    if (inParts(parts, x, y)) return false;
    for (var i = 0; i < parts.length; i++) {
      var pt = parts[i], b = pt.box;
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

  function segDist(x, y, x0, y0, x1, y1) {
    var dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy;
    var t = L2 ? ((x - x0) * dx + (y - y0) * dy) / L2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy));
  }

  // a の頂点から b の辺までの最短距離（best より近いものだけ探す）
  function vertsToEdges(a, b, best) {
    var bb = b.box;
    for (var k = 0; k < a.rings.length; k++) {
      var r = a.rings[k];
      for (var i = 0; i < r.length; i += 2) {
        var x = r[i], y = r[i + 1];
        if (Math.max(bb[0] - x, x - bb[2], bb[1] - y, y - bb[3]) >= best) continue;
        for (var q = 0; q < b.rings.length; q++) {
          var s = b.rings[q], n = s.length / 2;
          for (var e = 0, f = n - 1; e < n; f = e++) {
            var d = segDist(x, y, s[2 * f], s[2 * f + 1], s[2 * e], s[2 * e + 1]);
            if (d < best) best = d;
          }
        }
      }
    }
    return best;
  }

  // 2つの国の形（parts。投影座標）の輪郭どうしの最短距離（best 以上なら best を返す）。最短の2点の片方は必ず頂点
  function partsGap(A, B, best) {
    for (var i = 0; i < A.length; i++) {
      for (var j = 0; j < B.length; j++) {
        if (boxGap(A[i].box, B[j].box) >= best) continue;
        best = vertsToEdges(A[i], B[j], best);
        best = vertsToEdges(B[j], A[i], best);
      }
    }
    return best;
  }

  /*
   * 国の形を格子に塗り分け（行ごとに輪郭との交点を数える。偶奇）、内側の各マスから外側のマスまでの距離（chamfer 距離。
   * 縦横 1・斜め √2）を求める。返り値の D はマス単位（外側は 0）。輪郭までの距離はおよそ (D − 0.5) × h。
   */
  function rasterize(parts, h) {
    var box = unionBox(parts.map(function (p) { return p.box; }));
    var x0 = box[0] - h, y0 = box[1] - h;
    var nx = Math.ceil((box[2] - box[0]) / h) + 2, ny = Math.ceil((box[3] - box[1]) / h) + 2;
    var inside = new Uint8Array(nx * ny), xs = [], i, j, k;
    for (j = 0; j < ny; j++) {
      var y = y0 + (j + 0.5) * h;
      xs.length = 0;
      for (k = 0; k < parts.length; k++) {
        var p = parts[k];
        if (y < p.box[1] || y > p.box[3]) continue;
        for (var q = 0; q < p.rings.length; q++) {
          var r = p.rings[q], n = r.length / 2;
          for (var a = 0, b = n - 1; a < n; b = a++) {
            var ya = r[2 * b + 1], yb = r[2 * a + 1];
            if ((ya <= y) !== (yb <= y)) xs.push(r[2 * b] + ((y - ya) / (yb - ya)) * (r[2 * a] - r[2 * b]));
          }
        }
      }
      xs.sort(function (u, v) { return u - v; });
      for (var m = 0; m + 1 < xs.length; m += 2) {
        var i0 = Math.max(0, Math.ceil((xs[m] - x0) / h - 0.5)), i1 = Math.min(nx - 1, Math.floor((xs[m + 1] - x0) / h - 0.5));
        for (i = i0; i <= i1; i++) inside[j * nx + i] = 1;
      }
    }
    var D = new Float32Array(nx * ny), S2 = Math.SQRT2, v, c;
    for (k = 0; k < nx * ny; k++) D[k] = inside[k] ? 1e9 : 0;
    for (j = 0; j < ny; j++) {
      for (i = 0; i < nx; i++) {
        c = j * nx + i;
        if (!D[c]) continue;
        v = D[c];
        if (i > 0) v = Math.min(v, D[c - 1] + 1);
        if (j > 0) {
          v = Math.min(v, D[c - nx] + 1);
          if (i > 0) v = Math.min(v, D[c - nx - 1] + S2);
          if (i < nx - 1) v = Math.min(v, D[c - nx + 1] + S2);
        }
        D[c] = v;
      }
    }
    for (j = ny - 1; j >= 0; j--) {
      for (i = nx - 1; i >= 0; i--) {
        c = j * nx + i;
        if (!D[c]) continue;
        v = D[c];
        if (i < nx - 1) v = Math.min(v, D[c + 1] + 1);
        if (j < ny - 1) {
          v = Math.min(v, D[c + nx] + 1);
          if (i < nx - 1) v = Math.min(v, D[c + nx + 1] + S2);
          if (i > 0) v = Math.min(v, D[c + nx - 1] + S2);
        }
        D[c] = v;
      }
    }
    return { x0: x0, y0: y0, nx: nx, ny: ny, h: h, inside: inside, D: D };
  }

  /*
   * 国ごとの下ごしらえ（対象40か国。world ごとに1回、最低サイズ化の拡大率が決まった後）:
   *   disp : 表示上の形（全ポリゴン。正解の国に重ならないかの判定用）
   *   cbox : 4隅を決める外接矩形（表示上。±180度をまたぐ国は面積最大ポリゴン、ほかは主要部）
   *   all  : 表示上の形の内側の点（格子）。{ x, y, c: 輪郭までの距離（表示上）}
   *   pts  : アイコンを置いてよい点（all のうち、最低サイズ化した国ではほかの対象国・日本の上でないもの）。内側から順
   *   apts : 輪1〜5 で使う順（内側ほど・重心に近いほど先）
   *   cmax : いちばん内側の点の余裕（= その国の太さの半分。アイコンの大きさを決める）
   */
  function prepareCountry(world, c) {
    var main = mainPart(c);
    var host = c.wrapped > 0 ? [main] : c.core.filter(function (p) { return p === main || p.area >= ISLAND_MIN; });
    var area = host.reduce(function (s, p) { return s + p.area; }, 0);
    var h = clamp(Math.sqrt(area / GRID_N), GRID_MIN, GRID_MAX);
    var R = rasterize(host, h);
    var m = c.mag, cx = c.center[0], cy = c.center[1];
    var others = m > 1 ? world.targets.concat(world.japan ? [world.japan] : []).filter(function (q) { return q !== c; }) : null;
    var all = [], pts = [];
    for (var j = 0; j < R.ny; j++) {
      for (var i = 0; i < R.nx; i++) {
        var k = j * R.nx + i;
        if (!R.inside[k]) continue;
        var x = R.x0 + (i + 0.5) * h, y = R.y0 + (j + 0.5) * h;
        var p = { x: cx + (x - cx) * m, y: cy + (y - cy) * m, c: Math.max(0, R.D[k] - 0.5) * h * m };
        all.push(p);
        if (others && others.some(function (q) { return inParts(q.parts, p.x, p.y); })) continue;
        pts.push(p);
      }
    }
    if (!all.length) all.push({ x: cx, y: cy, c: 0 });
    if (!pts.length) pts.push(all[0]);
    pts.sort(function (a, b) { return b.c - a.c; });
    var apts = pts.slice().sort(function (a, b) {
      return (b.c - CENTER_W * Math.hypot(b.x - cx, b.y - cy)) - (a.c - CENTER_W * Math.hypot(a.x - cx, a.y - cy));
    });
    var disp = dispParts(c, c.parts);
    var cparts = c.wrapped > 0 ? dispParts(c, [main]) : dispParts(c, c.core);
    return {
      order: c.order, iso: c.iso, icon: hasIcon(c.order), h: h,
      disp: disp, cbox: unionBox(cparts.map(function (p) { return p.box; })),
      all: all, pts: pts, apts: apts, pbox: ringBox(flat(pts)), cmax: pts[0].c
    };
  }

  // 世界ごとの下ごしらえ（最低サイズ化の拡大率が変わったら作り直す）
  function prepare(world) {
    var sig = world.targets.map(function (c) { return c.mag; }).join(',');
    if (world._hints && world._hints.sig === sig) return world._hints;
    var data = { sig: sig, byOrder: {}, hosts: [] };
    world.targets.forEach(function (c) { data.byOrder[c.order] = prepareCountry(world, c); });
    data.hosts = world.targets.filter(function (c) { return hasIcon(c.order); });
    world._hints = data;
    return data;
  }

  // アイコンの大きさ[画面px]: 置く国の太さの半分 cmax（表示上の投影単位）、倍率 s（画面px / 投影単位）
  function iconPx(cmax, s) {
    return clamp(2 * cmax * ICON.fill * s, ICON.minPx, ICON.maxPx);
  }

  // ---------- 輪（出す順の段階） ----------
  // 海を挟んで最も近い国（アイコンのある国のうち、陸の隣国でないもの。輪郭どうしの距離が SEA_MAX 以内で最小）
  function seaNearest(world, data, T) {
    var land = Lv.LAND[T.iso] || [];
    var Tparts = T.core;
    var cands = data.hosts.filter(function (q) { return q !== T && land.indexOf(q.iso) < 0; })
      .map(function (q) { return { q: q, g: boxGap(T.coreBox, q.coreBox) }; })
      .filter(function (x) { return x.g <= SEA_MAX; })
      .sort(function (a, b) { return a.g - b.g; });
    var best = SEA_MAX + 1e-9, bestQ = null;
    cands.forEach(function (x) {
      if (x.g >= best) return;
      var g = partsGap(Tparts, x.q.core, best);
      if (g < best) { best = g; bestQ = x.q; }
    });
    return bestQ ? { iso: bestQ.iso, gap: best } : null;
  }

  /*
   * 正解の国 T に対する、アイコンのある国の輪分け。返り値:
   *   members: [輪1, 輪2, 輪3, 輪4, 輪5]。それぞれ { q: 国, d: T との重心距離 } を近い順に
   *   adjacent: { land: 陸の隣国（アイコンのある国）, sea: 足した海の向こうの国 { iso, gap } | null }
   */
  function rings(world, data, T) {
    if (T._hintRings && T._hintRings.sig === data.sig) return T._hintRings;
    var land = (Lv.LAND[T.iso] || []).filter(function (iso) {
      var q = world.byIso[iso];
      return q && q.isTarget && hasIcon(q.order);
    });
    var adj = {};
    land.forEach(function (iso) { adj[iso] = true; });
    var sea = land.length < PER_RING ? seaNearest(world, data, T) : null;
    if (sea) adj[sea.iso] = true;
    var rt = Lv.regionOf(T), ht = Lv.hemiOf(T);
    var next = rt && Lv.REGIONS[rt] ? Lv.REGIONS[rt].next : [];
    var members = [[], [], [], [], []];
    data.hosts.forEach(function (q) {
      if (q === T) return;
      var rq = Lv.regionOf(q), k;
      if (adj[q.iso]) k = 5;
      else if (rt && rq === rt) k = 4;
      else if (rq && next.indexOf(rq) >= 0) k = 3;
      else if (Lv.hemiOf(q) === ht) k = 2;
      else k = 1;
      members[k - 1].push({ q: q, d: Math.hypot(q.center[0] - T.center[0], q.center[1] - T.center[1]) });
    });
    members.forEach(function (list) { list.sort(function (a, b) { return a.d - b.d; }); });
    T._hintRings = { sig: data.sig, members: members, adjacent: { land: land, sea: sea } };
    return T._hintRings;
  }

  // 国 q の方向（T の重心から見た q の重心。0 = 北西、1 = 北東、2 = 南東、3 = 南西）
  function quadrant(T, q) {
    var dx = q.center[0] - T.center[0], dy = q.center[1] - T.center[1];
    return dy < 0 ? (dx < 0 ? 0 : 1) : (dx < 0 ? 3 : 2);
  }

  /*
   * 正解の国（order）のアイコンの出し方。o.s = 地図の全体表示の倍率（画面px / 投影単位）。
   * 返り値: { order, iso, s, reach, approach: [icon]（輪1→輪5、出す順）, corners: [icon]（北西・北東・南東・南西のうち置けたもの）,
   *          rings: [[icon] × 5], members: [[ISO] × 5]（輪ごとの全候補・近い順）, adjacent, skipped: [{ iso, ring }] }
   *   icon = { order, iso: 置く国, kind: 'ring' | 'corner', ring: 1〜6, dir, sub: 代用か, x, y: 中心（投影座標）,
   *            r: 半径（投影単位、全体表示で）, px: 大きさ[画面px]（全体表示で）, c: 置く国の太さの半分, d: T との重心距離, cost }
   */
  function plan(world, order, o) {
    var data = prepare(world), T = world.byOrder[order], s = o.s;
    var TD = data.byOrder[order], margin = MARGIN_PX / s, placed = [], used = {};
    function size(q) { var D = data.byOrder[q.order], px = iconPx(D.cmax, s); return { px: px, r: px / 2 / s, c: D.cmax }; }
    function freeOf(x, y, r) {
      for (var i = 0; i < placed.length; i++) if (Math.hypot(placed[i].x - x, placed[i].y - y) < OVERLAP * (placed[i].r + r)) return false;
      return true;
    }
    function dist(q) { return Math.hypot(q.center[0] - T.center[0], q.center[1] - T.center[1]); }

    // ---- 輪6（4隅の囲み）: 先に場所を決める ----
    var K = TD.cbox, reach = Math.max(REACH_ABS, REACH_K * 0.5 * Math.hypot(K[2] - K[0], K[3] - K[1]));
    // 国 q の点のうち、隅 P に最も近く（q からはみ出すほど少し嫌う）、T に重ならず、置いたアイコンと重ならない点（cost < limit）
    function cornerSpot(q, P, limit) {
      var D = data.byOrder[q.order], sz = size(q), list = [];
      if (boxGap([P[0], P[1], P[0], P[1]], D.pbox) >= limit) return null; // どの点も limit より遠い（矩形までの距離 ≤ 点までの距離 ≤ cost）
      D.pts.forEach(function (p) {
        var cost = Math.hypot(p.x - P[0], p.y - P[1]) + OVERFLOW_W * Math.max(0, sz.r - p.c);
        if (cost < limit) list.push({ p: p, cost: cost });
      });
      list.sort(function (a, b) { return a.cost - b.cost; });
      for (var i = 0; i < list.length; i++) {
        var p = list[i].p;
        if (!freeOf(p.x, p.y, sz.r) || !squareClear(TD.disp, p.x, p.y, sz.r, margin)) continue;
        return { q: q, x: p.x, y: p.y, r: sz.r, px: sz.px, c: sz.c, cost: list[i].cost };
      }
      return null;
    }
    function bestOf(cands, P) {
      var best = null;
      cands.forEach(function (q) {
        var b = cornerSpot(q, P, best ? best.cost : reach);
        if (b && (!best || b.cost < best.cost)) best = b;
      });
      return best;
    }
    var hosts = data.hosts.filter(function (q) { return q !== T; });
    var picks = [null, null, null, null];
    DIRS.forEach(function (D, k) {
      var P = [D.sx < 0 ? K[0] : K[2], D.sy < 0 ? K[1] : K[3]];
      var b = bestOf(hosts.filter(function (q) { return quadrant(T, q) === k && !used[q.iso]; }), P);
      if (b) { b.sub = false; picks[k] = b; used[b.q.iso] = true; placed.push(b); }
    });
    // 極端に遠い方向（その方向に置ける国がない）: まだ使っていない国のうち、その隅に最も近い国で代用（それも遠ければ空ける）
    DIRS.forEach(function (D, k) {
      if (picks[k]) return;
      var P = [D.sx < 0 ? K[0] : K[2], D.sy < 0 ? K[1] : K[3]];
      var b = bestOf(hosts.filter(function (q) { return !used[q.iso]; }), P);
      if (b) { b.sub = true; picks[k] = b; used[b.q.iso] = true; placed.push(b); }
    });
    var corners = [];
    picks.forEach(function (b, k) {
      if (!b) return;
      corners.push({ order: b.q.order, iso: b.q.iso, kind: 'corner', ring: 6, dir: DIRS[k].dir, sub: b.sub,
        x: b.x, y: b.y, r: b.r, px: b.px, c: b.c, d: dist(b.q), cost: b.cost });
    });

    // ---- 輪1〜5: 近い輪から場所を決める（近い輪のアイコンを優先して置く）----
    var R = rings(world, data, T), chosen = [[], [], [], [], []], skipped = [];
    for (var k = 4; k >= 0; k--) {
      R.members[k].forEach(function (m) {
        if (chosen[k].length >= PER_RING || used[m.q.iso]) return;
        var D = data.byOrder[m.q.order], sz = size(m.q), spot = null;
        for (var i = 0; i < D.apts.length; i++) {
          var p = D.apts[i];
          if (freeOf(p.x, p.y, sz.r) && squareClear(TD.disp, p.x, p.y, sz.r, margin)) { spot = p; break; }
        }
        if (!spot) { skipped.push({ iso: m.q.iso, ring: k + 1 }); return; }
        var ic = { order: m.q.order, iso: m.q.iso, kind: 'ring', ring: k + 1, dir: null, sub: false,
          x: spot.x, y: spot.y, r: sz.r, px: sz.px, c: sz.c, d: m.d, cost: 0 };
        chosen[k].push(ic);
        placed.push(ic);
        used[m.q.iso] = true;
      });
    }
    var approach = [];
    chosen.forEach(function (list) {
      list.slice().sort(function (a, b) { return b.d - a.d; }).forEach(function (ic) { approach.push(ic); }); // 同じ輪では遠い国から
    });
    return {
      order: order, iso: T.iso, s: s, reach: reach, approach: approach, corners: corners, rings: chosen,
      members: R.members.map(function (list) { return list.map(function (m) { return m.q.iso; }); }),
      adjacent: R.adjacent, skipped: skipped
    };
  }

  // 点の並び → [x0, y0, x1, y1, …]（範囲を求めるため）
  function flat(pts) {
    var a = new Array(pts.length * 2);
    for (var i = 0; i < pts.length; i++) { a[2 * i] = pts[i].x; a[2 * i + 1] = pts[i].y; }
    return a;
  }

  // そのピースの pass 巡目（1から）の提示で、4隅の囲みまで出すか
  function surrounds(cfg, pass) { return (pass || 1) >= cfg.surroundFrom; }

  /*
   * 1ピース分の提示の予定。cfg = difficulty.js の params().icons、pl = plan() の結果、pass = そのピースの何巡目の提示か（1から）。
   *   出す順: 輪1〜5（遠い輪から）→ 4隅（囲みまで行く巡だけ）。i 番目（0から）のアイコンを start + i × step に出す。
   *   囲みまで行かない巡は、輪5まで（囲みの一歩手前）で止める。
   * 返り値: { surround: 4隅まで出すか, icons: [icon に at（提示を始めてからの時刻[ms]）を足したもの],
   *          until: 消して次のピースへ移る時刻[ms] = 最後のアイコン + hold（アイコンが1つもないときは start） }
   */
  function timeline(cfg, pl, pass) {
    var surround = surrounds(cfg, pass);
    var seq = pl.approach.concat(surround ? pl.corners : []);
    var icons = seq.map(function (a, i) {
      var b = {};
      for (var k in a) if (Object.prototype.hasOwnProperty.call(a, k)) b[k] = a[k];
      b.at = cfg.start + i * cfg.step;
      return b;
    });
    return { surround: surround, icons: icons, until: icons.length ? icons[icons.length - 1].at + cfg.hold : cfg.start };
  }

  return {
    SUBJECTS: SUBJECTS,
    CHANGED: CHANGED,
    ICON: ICON,
    PER_RING: PER_RING,
    MARGIN_PX: MARGIN_PX,
    OVERLAP: OVERLAP,
    SEA_MAX: SEA_MAX,
    REACH_ABS: REACH_ABS,
    REACH_K: REACH_K,
    hasIcon: hasIcon,
    fileOf: fileOf,
    iconOrders: iconOrders,
    prepare: prepare,
    iconPx: iconPx,
    inParts: inParts,
    squareClear: squareClear,
    partsGap: partsGap,
    dispParts: dispParts,
    rings: rings,
    quadrant: quadrant,
    plan: plan,
    timeline: timeline,
    surrounds: surrounds
  };
});
