/*
 * difficulty.js — 難易度（レベル1〜99、BRIEF3）。描画・DOM には触れない計算だけ。
 * ブラウザ（window.OkinawaLevel）と Node（require）の両方から使う。
 *
 * 日本地図版（pref-puzzle）の BRIEF3 と同じ配分・刻みで、単位を沖縄本島の地域区分（北部・中部・南部）にしたもの。
 * レベル1 はすべての易化を込めた最易。上がるごとに、次の順で易化を外していく（BRIEF3 付録の配分）。
 *
 *   L1–25   自動ズーム   ピースを持つと、その市町村の地域だけが映るように寄る。レベルが上がるほど映す範囲を
 *                        「所属地域だけ → 隣の地域まで ＝ 本島の半分（南部側）」へ広げる（倍率は等比で下げる）。
 *                        北部は地域そのものが本島の北半分なので、ズーム期を通して北部が映る（それより広げると、
 *                        L26 のヒントの光＝北部側の半分 より易しくなくなるため）
 *   L26–40  ヒントの光   持つと、その市町村を含む本島の半分（北部側＝北部／南部側＝中部＋南部）がほんのり光る。
 *                        不透明度 0.35→0.05、点灯 2.5秒→0.6秒（L41 から光なし）。ズームとは同時に使わない
 *   L41–50  並び         大きい市町村を最初のトレイにまとめる → 部分的に散らす → ランダム
 *   L51–62  数           トレイ 8個 → 7 → 6 → 5 → 4個（各3レベル。右側縦配列の2列グリッドのまま行数だけ減る）
 *   L63–75  顔ぶれ       大きい市町村から先に出やすい → 小さい市町村から先に出やすい
 *   L76–87  境界線       ふだんは市町村の境界線なし（海岸線と、はまった市町村の輪郭は描く）。
 *                        持っている間だけ正解とその近くの市町村の境界線を出す（近くの市町村 6→3→1）
 *   L88–95  境界線       持っている間だけ全体の境界線を出す
 *   L96–99  境界線       完全非表示
 *
 * 外した易化は以後ずっと外したまま（どの軸も、レベルが上がって易しくなることはない）。
 * 地図の形・位置・縮尺（実寸・北が上）は変えない。易化は表示と介助の範囲だけ。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OkinawaLevel = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var MIN = 1, MAX = 99;

  // 市町村の「大きさ・特徴的さ」の順位（BRIEF3 付録。GeoJSON の実測面積順で、形の特徴の強さでうるま市を1位に繰り上げ）
  //   1うるま 2名護 3国頭 4東 5大宜味 6本部 7恩納 8南城 9沖縄 10糸満 11那覇 12今帰仁 13金武 14読谷 15宜野座
  //   16八重瀬 17宜野湾 18浦添 19豊見城 20西原 21中城 22嘉手納 23北谷 24北中城 25南風原 26与那原
  var RANK = [47213, 47209, 47301, 47303, 47302, 47308, 47311, 47215, 47211, 47210, 47201, 47306, 47314,
    47324, 47313, 47362, 47205, 47208, 47212, 47329, 47328, 47325, 47326, 47327, 47350, 47348];

  // 地域区分（BRIEF3 で確定）。next = ズームの2段目に足す「隣の地域」、half = ヒントの光で光らせる本島の半分
  var REGIONS = {
    north: { half: 'north', next: 'central', ids: [47301, 47302, 47303, 47306, 47308, 47209, 47311, 47313, 47314] },
    central: { half: 'south', next: 'south', ids: [47213, 47211, 47324, 47325, 47326, 47327, 47328, 47329, 47205, 47208] },
    south: { half: 'south', next: 'central', ids: [47201, 47212, 47210, 47215, 47362, 47350, 47348] }
  };
  var REGION_OF = {};
  Object.keys(REGIONS).forEach(function (k) { REGIONS[k].ids.forEach(function (id) { REGION_OF[id] = k; }); });
  // 本島の半分: 北部側 = 北部（本島の北 約57%）、南部側 = 中部＋南部（南 約47%）
  var HALVES = {
    north: REGIONS.north.ids.slice().sort(function (a, b) { return a - b; }),
    south: REGIONS.central.ids.concat(REGIONS.south.ids).sort(function (a, b) { return a - b; })
  };

  var FACE_K = 3;      // 顔ぶれの重みの強さ（いちばん大きい市町村といちばん小さい市町村の出やすさの比 = e^3 ≈ 20倍）
  var TOUCH_KM = 0.2;  // 境界が 0.2km 以内なら隣り合っているとみなす（簡略化データの境界のずれを吸収）
  var BORDER_ORDER = ['always', 'near', 'held', 'none'];

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }

  function clampLevel(n) {
    n = Math.round(Number(n));
    return isFinite(n) ? clamp(n, MIN, MAX) : MIN;
  }

  /*
   * レベル L の各易化の強さ。
   *   zoom   : null = ズームなし。数値 0〜1 = 映す範囲（0 = 所属地域だけ、1 = 本島の半分）
   *   glow   : null = 光なし。{ opacity, duration[ms] }
   *   group  : 最初のトレイにまとめる大きい市町村の割合（1 = トレイ全部、0 = まとめない）
   *   grouped: 最初のトレイに必ず入れる大きい市町村の数（順位の上から）
   *   batch  : トレイに一度に出す数
   *   bias   : 顔ぶれ。+1 = 大きい市町村から出やすい、0 = 偏りなし、-1 = 小さい市町村から出やすい
   *   border : { mode: 'always' | 'near' | 'held' | 'none', near: 正解のほかに線を描く近くの市町村の数 }
   */
  function params(level) {
    var L = clampLevel(level);
    var p = { level: L };
    p.zoom = L <= 25 ? (L - 1) / 24 : null;
    p.glow = L >= 26 && L <= 40 ? { opacity: lerp(0.35, 0.05, (L - 26) / 14), duration: lerp(2500, 600, (L - 26) / 14) } : null;
    p.batch = L <= 50 ? 8 : L <= 53 ? 7 : L <= 56 ? 6 : L <= 59 ? 5 : 4;
    p.group = clamp((50 - L) / 10, 0, 1);
    p.grouped = Math.round(p.group * p.batch);
    p.bias = L <= 62 ? 1 : L >= 75 ? -1 : 1 - (2 * (L - 62)) / 13;
    p.border = L <= 75 ? { mode: 'always', near: 0 }
      : L <= 87 ? { mode: 'near', near: L <= 79 ? 6 : L <= 83 ? 3 : 1 }
      : L <= 95 ? { mode: 'held', near: 0 }
      : { mode: 'none', near: 0 };
    p.phase = L <= 25 ? 'zoom' : L <= 40 ? 'glow' : L <= 50 ? 'group' : L <= 62 ? 'batch' : L <= 75 ? 'faces' : 'border';
    return p;
  }

  // ---------- 出題順（並び・顔ぶれ） ----------
  function shuffleIn(a, from, to, rnd) {
    for (var i = to - 1; i > from; i--) {
      var j = from + Math.floor(rnd() * (i - from + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
  }

  /*
   * 全26市町村の出題順（市町村コードの配列）。
   *   顔ぶれ: 大きさの順位で重みをつけた無作為順（重み w = exp(-bias·K·(x − 0.5))、x = 順位 0〜1）。
   *           重み付きの「早い者勝ち」（各市町村 Exp(w) の乱数が小さい順）で並べる。
   *   並び  : 順位の上から grouped 個を必ず最初のトレイに入れる（残りの枠は顔ぶれの順で埋める）。
   *   トレイの中の位置は、トレイごとに無作為に入れ替える。
   */
  function makeOrder(level, rnd) {
    var P = params(level), n = RANK.length;
    rnd = rnd || Math.random;
    var keyed = RANK.map(function (id, i) {
      var w = Math.exp(-P.bias * FACE_K * (i / (n - 1) - 0.5));
      return { id: id, key: -Math.log(1 - rnd()) / w };
    });
    keyed.sort(function (a, b) { return a.key - b.key; });
    var order = keyed.map(function (k) { return k.id; });
    if (P.grouped > 0) {
      var top = RANK.slice(0, P.grouped);
      order = top.concat(order.filter(function (id) { return top.indexOf(id) < 0; }));
    }
    for (var s = 0; s < n; s += P.batch) shuffleIn(order, s, Math.min(n, s + P.batch), rnd);
    return order;
  }

  // ---------- 自動ズーム ----------
  // geom: { byId: { 市町村コード: { box: [x0, y0, x1, y1], rings: [[[x, y], ...], ...], cx, cy } } }（km）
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
  function boxOf(geom, ids) { return unionBox(ids.map(function (id) { return geom.byId[id].box; })); }
  function contains(a, b) { return b[0] >= a[0] - 1e-9 && b[1] >= a[1] - 1e-9 && b[2] <= a[2] + 1e-9 && b[3] <= a[3] + 1e-9; }
  function sameBox(a, b) { return contains(a, b) && contains(b, a); }

  // 市町村 id のズームの段階（入れ子の範囲）: 所属地域 → 隣の地域まで → 本島の半分。
  // 本島の半分より広くなる段階（北部 + 隣の中部）は使わず、同じ範囲になる段階はまとめる。
  //   北部: [北部]（北部 = 北部側の半分）
  //   中部: [中部, 中部＋南部]（隣の地域まで = 南部側の半分）
  //   南部: [南部, 南部＋中部]（同上）
  function zoomBoxes(geom, id) {
    var r = REGIONS[REGION_OF[id]];
    var half = boxOf(geom, HALVES[r.half]);
    var steps = [boxOf(geom, r.ids)];
    var k1 = unionBox([steps[0], boxOf(geom, REGIONS[r.next].ids)]);
    if (contains(half, k1)) steps.push(k1);
    steps.push(half);
    return steps.filter(function (b, i) { return i === 0 || !sameBox(b, steps[i - 1]); });
  }

  function fitBoxScale(b, W, H, pad) {
    return Math.min((W - 2 * pad) / (b[2] - b[0]), (H - 2 * pad) / (b[3] - b[1]));
  }
  function lerpBox(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3], b[3], t)]; }

  /*
   * ズームしたときの表示（地図領域 W×H に対する倍率 s[px/km] と中心 c[km]）。u = params().zoom（0〜1）。
   * 段階の間は、倍率が等比で（＝1レベルごとに同じ割合で）下がるように範囲を広げる。
   * 範囲は入れ子なので、どの段階でも所属地域（＝持っている市町村）は画面に入っている。
   */
  function zoomView(geom, id, u, W, H, pad, maxScale) {
    var K = zoomBoxes(geom, id), box, s;
    u = clamp(u, 0, 1);
    if (K.length === 1) {
      box = K[0];
      s = fitBoxScale(box, W, H, pad);
    } else {
      var x = u * (K.length - 1), i = Math.min(K.length - 2, Math.floor(x)), v = x - i;
      var A = K[i], B = K[i + 1];
      var sA = fitBoxScale(A, W, H, pad), sB = fitBoxScale(B, W, H, pad);
      s = sA * Math.pow(sB / sA, v);
      // 倍率 s で収まる、A から B へ広げた途中の範囲（倍率は広げるほど下がるので二分探索）
      var lo = 0, hi = 1;
      for (var k = 0; k < 40; k++) {
        var mid = (lo + hi) / 2;
        if (fitBoxScale(lerpBox(A, B, mid), W, H, pad) > s) lo = mid; else hi = mid;
      }
      box = lerpBox(A, B, hi);
    }
    if (maxScale && s > maxScale) s = maxScale;
    return { s: s, c: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], box: box };
  }

  // ---------- ヒントの光 ----------
  function halfOf(id) { return REGIONS[REGION_OF[id]].half; }

  // ---------- 境界線 ----------
  function segDist(px, py, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    var t = L2 ? ((px - a[0]) * dx + (py - a[1]) * dy) / L2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
  }

  // (x, y) を含む市町村のコード（海なら null）
  function landAt(geom, x, y) {
    var keys = Object.keys(geom.byId);
    for (var n = 0; n < keys.length; n++) {
      var q = geom.byId[keys[n]];
      if (x < q.box[0] || x > q.box[2] || y < q.box[1] || y > q.box[3]) continue;
      var inside = false;
      for (var m = 0; m < q.rings.length; m++) {
        var r = q.rings[m];
        for (var i = 0, j = r.length - 1; i < r.length; j = i++) {
          if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) inside = !inside;
        }
      }
      if (inside) return q.id;
    }
    return null;
  }

  /*
   * 輪郭を「海岸線」と「市町村の境」に分ける（境界線を隠すレベルで使う）。
   * 輪郭を短い区間（PIECE_KM 以下）に刻んで、区間ごとに両側を調べる:
   *   両側とも陸            → 境（隣との境、簡略化でできた重なり、同じ市町村の陸地どうしの継ぎ目）
   *   片側が海で、その海の先 eps 以内にほかの市町村の陸がある
   *                         → 境（簡略化でできた市町村の間の細い隙間。隙間の幅 gap[km] をつける）
   *   それ以外              → 海岸線
   * 返り値: { coast: [折れ線], inner: [{ gap, line: 折れ線 }] }（折れ線 = [[x, y], ...]）
   */
  var GAP_STEPS = [0.01, 0.05, 0.1, 0.15, 0.2];
  var SIDE_KM = 0.03;  // 両側を調べる距離
  var PIECE_KM = 0.08; // 刻む長さ
  var SHORT_COAST_KM = 0.3; // 境に挟まれたこの長さ以下の海岸線は境とみなす
  function splitBorders(geom, eps) {
    eps = eps || TOUCH_KM;
    // 区間 a→b（市町村 id の輪郭）の種類: -1 = 海岸線、0 以上 = 境（GAP_STEPS の段階）
    function kindOf(id, a, b) {
      var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
      if (!len) return 0;
      var mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, ux = -dy / len, uy = dx / len;
      var l = landAt(geom, mx + ux * SIDE_KM, my + uy * SIDE_KM), r = landAt(geom, mx - ux * SIDE_KM, my - uy * SIDE_KM);
      if (l !== null && r !== null) return 0;
      if (l === null && r === null) return -1;
      var s = l === null ? 1 : -1; // 海の側
      for (var k = 1; k < GAP_STEPS.length; k++) {
        var d = GAP_STEPS[k] * eps / GAP_STEPS[GAP_STEPS.length - 1];
        var q = landAt(geom, mx + s * ux * d, my + s * uy * d);
        if (q !== null && q !== id) return k;
      }
      return -1;
    }
    var coast = [], inner = [];
    function flush(line, k) {
      if (line.length < 2) return;
      if (k < 0) coast.push(line);
      else inner.push({ gap: GAP_STEPS[k], line: line });
    }
    Object.keys(geom.byId).forEach(function (key) {
      var it = geom.byId[key];
      it.rings.forEach(function (r) {
        var n = r.length - 1; // 最後の点は最初の点と同じ
        if (n < 2) return;
        // 輪郭を刻んだ点と、点 i → i+1 の区間の種類
        var pts = [], kinds = [], lens = [];
        for (var i = 0; i < n; i++) {
          var a = r[i], b = r[i + 1], ab = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.ceil(ab / PIECE_KM));
          for (var t = 0; t < m; t++) {
            var p = [a[0] + (b[0] - a[0]) * t / m, a[1] + (b[1] - a[1]) * t / m];
            var q = [a[0] + (b[0] - a[0]) * (t + 1) / m, a[1] + (b[1] - a[1]) * (t + 1) / m];
            pts.push({ p: p, v: t === 0 }); // v = もとの頂点
            kinds.push(kindOf(it.id, p, q));
            lens.push(ab / m);
          }
        }
        var N = pts.length;
        // 種類の変わり目で整える（簡略化データの細かいずれで、陸の中に点や短い線の海岸線が残ったり、
        // 海岸線が途切れたりしないように）。2段で、毎回 連続する区間をまとめ直す:
        //   1) 海岸線に挟まれたごく短い（2区間以下の）境 → 海岸線
        //   2) 境に挟まれた短い（SHORT_COAST_KM 以下の）海岸線 → 境（挟んでいる境の段階の大きい方）
        //      （隙間の幅がしきい値のすぐ上の所が少しだけあると、境の途中に短い海岸線が残る）
        var isCoast = function (k) { return k < 0; };
        var smooth = function (coastRuns) {
          var runs = [], c0;
          for (c0 = 0; c0 < N; c0++) {
            if (!runs.length || isCoast(kinds[c0]) !== isCoast(kinds[runs[runs.length - 1].to])) runs.push({ from: c0, to: c0 });
            else runs[runs.length - 1].to = c0;
          }
          if (runs.length > 1 && isCoast(kinds[0]) === isCoast(kinds[N - 1])) { // 輪の始めと終わりはつながっている
            var last = runs.pop();
            runs[0].from = last.from - N;
          }
          if (runs.length < 3) return;
          var todo = [];
          runs.forEach(function (run, ri) {
            if (isCoast(kinds[(run.from + N) % N]) !== coastRuns) return;
            var km = 0, x;
            for (x = run.from; x <= run.to; x++) km += lens[(x + N) % N];
            if (coastRuns ? km > SHORT_COAST_KM : run.to - run.from + 1 > 2) return;
            var prev = runs[(ri + runs.length - 1) % runs.length], next = runs[(ri + 1) % runs.length];
            var to = coastRuns ? Math.max(kinds[(prev.to + N) % N], kinds[(next.from + N) % N]) : -1;
            todo.push({ run: run, to: to });
          });
          todo.forEach(function (t) { for (var x = t.run.from; x <= t.run.to; x++) kinds[(x + N) % N] = t.to; });
        };
        smooth(false);
        smooth(true);
        // 同じ種類の区間をつないで折れ線にする（種類が変わる所から始めて、つなぎ目が切れないように）。
        // 折れ線には、もとの頂点と種類が変わる点だけを入れる
        var start = 0, c;
        for (c = 0; c < N; c++) if (kinds[c] !== kinds[(c + N - 1) % N]) { start = c; break; }
        var line = null, lineKind = null;
        for (c = 0; c < N; c++) {
          var e = (start + c) % N, f = (e + 1) % N;
          if (lineKind !== kinds[e]) {
            if (line) flush(line, lineKind);
            line = [pts[e].p];
            lineKind = kinds[e];
          }
          var nextChanges = kinds[f] !== kinds[e] || c === N - 1;
          if (pts[f].v || nextChanges) line.push(pts[f].p);
        }
        if (line) flush(line, lineKind);
      });
    });
    return { coast: coast, inner: inner };
  }

  // 正解の近くの市町村（境界を接している市町村を中心が近い順に。足りなければ境界が近い順）
  var nearCache = {};
  function nearIds(geom, id, k) {
    if (!nearCache[id]) {
      var p = geom.byId[id];
      var rows = Object.keys(geom.byId).map(function (key) { return geom.byId[key]; }).filter(function (q) { return q.id !== id; }).map(function (q) {
        var bg = Math.max(0, p.box[0] - q.box[2], q.box[0] - p.box[2], p.box[1] - q.box[3], q.box[1] - p.box[3]);
        var gap = bg;
        if (bg < 8) {
          var best = Infinity;
          p.rings.forEach(function (rp) {
            rp.forEach(function (pt) {
              q.rings.forEach(function (rq) {
                for (var i = 0; i < rq.length - 1; i++) {
                  var dd = segDist(pt[0], pt[1], rq[i], rq[i + 1]);
                  if (dd < best) best = dd;
                }
              });
            });
          });
          gap = best;
        }
        return { id: q.id, touch: gap <= TOUCH_KM, gap: gap, cd: Math.hypot(q.cx - p.cx, q.cy - p.cy) };
      });
      rows.sort(function (a, b) {
        if (a.touch !== b.touch) return a.touch ? -1 : 1;
        return a.touch ? a.cd - b.cd : a.gap - b.gap;
      });
      nearCache[id] = rows.map(function (r) { return r.id; });
    }
    return nearCache[id].slice(0, k);
  }

  return {
    MIN: MIN,
    MAX: MAX,
    RANK: RANK,
    REGIONS: REGIONS,
    REGION_OF: REGION_OF,
    HALVES: HALVES,
    FACE_K: FACE_K,
    BORDER_ORDER: BORDER_ORDER,
    clampLevel: clampLevel,
    params: params,
    makeOrder: makeOrder,
    boxOf: boxOf,
    zoomBoxes: zoomBoxes,
    zoomView: zoomView,
    fitBoxScale: fitBoxScale,
    halfOf: halfOf,
    splitBorders: splitBorders,
    nearIds: nearIds
  };
});
