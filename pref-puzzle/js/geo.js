/*
 * geo.js — 都道府県パズルの形状データ処理と吸着判定。
 * ブラウザ（window.PrefGeo）と Node（require）の両方から使う。描画・DOM には触れない。
 *
 * 座標系: メルカトル図法（等角）。x = 経度[度]、y = -メルカトル緯度[度相当]（北が上）。
 * 地図とピースは同じ座標・同じ倍率で描くので、ピースの形は地図上の県の形と一致する。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PrefGeo = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var RAD = Math.PI / 180;
  var KM_PER_DEG = 111.32; // 赤道上の経度1度の長さ[km]

  // ピース（トレイ表示とドラッグ中の形）に含める範囲。
  // 本体（最大のポリゴン）の外接矩形から nearGap 以内の島はすべて、
  // farGap 以内でも farMinKm2 以上の大きな島（対馬・五島・隠岐・択捉 など）は含める。
  // それより遠い島（東京都の伊豆・小笠原、鹿児島県の奄美、沖縄県の宮古・八重山 など）は
  // ピースには含めず、はまったときに地図上で県全体として緑になる。
  var CORE = { nearGap: 0.6, farGap: 1.2, farMinKm2: 200 };

  // 吸着の許容距離（ピース中心と正解中心の距離）。単位は投影座標。
  //   基本      : 県の大きさ(√面積) × sizeRatio
  //   画面下限  : minPx ピクセル（縮小表示でも小さい県が理不尽に難しくならないように）
  //   上限      : 最寄りの他県の中心までの距離 × neighborRatio（隣の県の位置では絶対に吸着しない）
  //               県の大きさ × sizeCapRatio（県1つ分ずれたら吸着しない）
  //               absCap（北海道のような大きな県でも約80km以内）
  var SNAP = { sizeRatio: 0.5, minPx: 26, neighborRatio: 0.75, sizeCapRatio: 0.9, absCap: 0.9 };

  function project(lon, lat) {
    return [lon, -Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) / RAD];
  }

  function latOfY(y) {
    return (2 * Math.atan(Math.exp(-y * RAD)) - Math.PI / 2) / RAD;
  }

  // 投影座標1単位あたりの km（メルカトルは等角なので x, y 共通）
  function kmPerUnit(y) {
    return KM_PER_DEG * Math.cos(latOfY(y) * RAD);
  }

  function ringArea(a) {
    // a = [x0, y0, x1, y1, ...]。始点の重複の有無どちらでも正しく計算できるよう閉路として扱う。
    var A = 0, cx = 0, cy = 0, n = a.length / 2;
    for (var i = 0, j = n - 1; i < n; j = i++) {
      var x0 = a[2 * j], y0 = a[2 * j + 1], x1 = a[2 * i], y1 = a[2 * i + 1];
      var cr = x0 * y1 - x1 * y0;
      A += cr;
      cx += (x0 + x1) * cr;
      cy += (y0 + y1) * cr;
    }
    A /= 2;
    if (!A) return null;
    return { area: Math.abs(A), cx: cx / (6 * A), cy: cy / (6 * A) };
  }

  function boxGap(a, b) {
    var dx = Math.max(0, a[0] - b[2], b[0] - a[2]);
    var dy = Math.max(0, a[1] - b[3], b[1] - a[3]);
    return Math.sqrt(dx * dx + dy * dy);
  }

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

  function weightedCenter(parts) {
    var A = 0, x = 0, y = 0;
    parts.forEach(function (p) { A += p.area; x += p.area * p.cx; y += p.area * p.cy; });
    return { area: A, center: [x / A, y / A] };
  }

  function buildPolygon(poly) {
    var rings = poly.map(function (ring) {
      var a = new Array(ring.length * 2);
      for (var i = 0; i < ring.length; i++) {
        var p = project(ring[i][0], ring[i][1]);
        a[2 * i] = p[0];
        a[2 * i + 1] = p[1];
      }
      return a;
    });
    // 面積と重心（外周 − 穴）
    var area = 0, sx = 0, sy = 0;
    rings.forEach(function (r, k) {
      var st = ringArea(r);
      if (!st) return;
      var sign = k === 0 ? 1 : -1;
      area += sign * st.area;
      sx += sign * st.area * st.cx;
      sy += sign * st.area * st.cy;
    });
    if (!(area > 0)) return null;
    var outer = rings[0], box = [Infinity, Infinity, -Infinity, -Infinity];
    for (var i = 0; i < outer.length; i += 2) {
      if (outer[i] < box[0]) box[0] = outer[i];
      if (outer[i] > box[2]) box[2] = outer[i];
      if (outer[i + 1] < box[1]) box[1] = outer[i + 1];
      if (outer[i + 1] > box[3]) box[3] = outer[i + 1];
    }
    var cx = sx / area, cy = sy / area, k = kmPerUnit(cy);
    return { rings: rings, area: area, cx: cx, cy: cy, box: box, km2: area * k * k };
  }

  function buildPref(feature) {
    var props = feature.properties || {};
    var g = feature.geometry || {};
    var polys = g.type === 'MultiPolygon' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates] : [];
    var parts = [];
    polys.forEach(function (poly) {
      var p = buildPolygon(poly);
      if (p) parts.push(p);
    });
    var main = parts.reduce(function (m, p) { return !m || p.area > m.area ? p : m; }, null);
    var core = main ? parts.filter(function (p) {
      if (p === main) return true;
      var gap = boxGap(p.box, main.box);
      return gap <= CORE.nearGap || (gap <= CORE.farGap && p.km2 >= CORE.farMinKm2);
    }) : [];
    var all = parts.length ? weightedCenter(parts) : { area: 0, center: [NaN, NaN] };
    var c = core.length ? weightedCenter(core) : { area: 0, center: [NaN, NaN] };
    return {
      id: Number(props.id),
      name: String(props.name_ja || ''),
      parts: parts,               // 県全体（地図に描く）
      core: core,                 // ピースの形（トレイとドラッグ中に描く）
      box: parts.length ? unionBox(parts.map(function (p) { return p.box; })) : [0, 0, 0, 0],
      coreBox: core.length ? unionBox(core.map(function (p) { return p.box; })) : [0, 0, 0, 0],
      center: c.center,           // 吸着判定の基準点（ピースの重心 = 地図上の正解位置）
      size: Math.sqrt(c.area),    // 県の大きさ（投影座標）
      area: all.area,
      km2: parts.reduce(function (s, p) { return s + p.km2; }, 0)
    };
  }

  function buildWorld(geojson) {
    var prefs = (geojson && geojson.features || []).map(buildPref);
    prefs.sort(function (a, b) { return a.id - b.id; });
    var byId = {};
    prefs.forEach(function (p) { byId[p.id] = p; });

    prefs.forEach(function (p) {
      var nearest = Infinity;
      prefs.forEach(function (q) {
        if (q === p) return;
        var d = Math.hypot(q.center[0] - p.center[0], q.center[1] - p.center[1]);
        if (d < nearest) nearest = d;
      });
      p.nearest = nearest;
      p.tolCap = Math.min(SNAP.neighborRatio * nearest, SNAP.sizeCapRatio * p.size, SNAP.absCap);
    });

    // 初期表示で全体が入る範囲: 全県のピース範囲 + 沖縄県全体（沖縄は実位置に表示する）。
    // 南鳥島などの遠隔の島はこの範囲の外になるが、地図には描かれ、パンすれば見える。
    var boxes = prefs.map(function (p) { return p.coreBox; });
    if (byId[47]) boxes.push(byId[47].box);
    var fitBox = unionBox(boxes);

    return { prefs: prefs, byId: byId, fitBox: fitBox };
  }

  // 表示倍率 scale（投影座標1単位あたりの画面px）での吸着許容距離（投影座標）
  // factor: やさしいモード（BRIEF8）で吸着の範囲を何倍にするか（省略時は 1 = 通常）
  function snapTolerance(pref, scale, factor) {
    var t = Math.max(pref.size * SNAP.sizeRatio, SNAP.minPx / scale);
    return Math.min(t, pref.tolCap) * (factor > 0 ? factor : 1);
  }

  // ピースの中心を投影座標 (x, y) で離したとき、はまるかどうか
  function isSnap(pref, x, y, scale, factor) {
    return Math.hypot(x - pref.center[0], y - pref.center[1]) <= snapTolerance(pref, scale, factor);
  }

  /*
   * 県の輪郭を「海岸線」と「県境」に分ける（難易度で境界線を隠すときに使う）。
   * 簡略化データでは隣り合う県の境界が完全には重ならず、ところどころ最大 0.03 程度の細い隙間・重なりがある。
   * 辺の両端と中点がどれも他の県の輪郭から eps 以内なら県境、それ以外を海岸線とする。
   * 県境の辺には、隣の県の輪郭とのずれ（隙間の幅の目安）を GAP_STEPS の段階で付ける。
   * 返り値: { coast: [折れ線], inner: [{ gap, line: 折れ線 }] }。折れ線は [x0, y0, x1, y1, ...]。
   */
  var GAP_STEPS = [0.002, 0.006, 0.012, 0.02, 0.035];
  function splitBorders(world, eps) {
    eps = eps || 0.03;
    var CELL = 0.1, grid = {};
    function key(i, j) { return i + ',' + j; }
    // 全県の辺を格子に登録する
    world.prefs.forEach(function (p) {
      p.parts.forEach(function (part) {
        part.rings.forEach(function (r) {
          var n = r.length / 2;
          for (var i = 0; i < n; i++) {
            var j = (i + 1) % n, x0 = r[2 * i], y0 = r[2 * i + 1], x1 = r[2 * j], y1 = r[2 * j + 1];
            var s = { id: p.id, x0: x0, y0: y0, x1: x1, y1: y1 };
            var i0 = Math.floor((Math.min(x0, x1) - eps) / CELL), i1 = Math.floor((Math.max(x0, x1) + eps) / CELL);
            var j0 = Math.floor((Math.min(y0, y1) - eps) / CELL), j1 = Math.floor((Math.max(y0, y1) + eps) / CELL);
            for (var a = i0; a <= i1; a++) for (var b = j0; b <= j1; b++) (grid[key(a, b)] = grid[key(a, b)] || []).push(s);
          }
        });
      });
    });
    function segDist(px, py, s) {
      var dx = s.x1 - s.x0, dy = s.y1 - s.y0, L2 = dx * dx + dy * dy;
      var t = L2 ? ((px - s.x0) * dx + (py - s.y0) * dy) / L2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      return Math.hypot(px - (s.x0 + t * dx), py - (s.y0 + t * dy));
    }
    // (x, y) から他の県の輪郭までの距離（eps より遠ければ Infinity）
    function otherDist(id, x, y) {
      var list = grid[key(Math.floor(x / CELL), Math.floor(y / CELL))], best = Infinity;
      if (!list) return best;
      for (var k = 0; k < list.length; k++) {
        if (list[k].id === id) continue;
        var d = segDist(x, y, list[k]);
        if (d < best) best = d;
      }
      return best <= eps ? best : Infinity;
    }
    var coast = [], inner = [];
    world.prefs.forEach(function (p) {
      p.parts.forEach(function (part) {
        part.rings.forEach(function (r) {
          var n = r.length / 2, d = new Array(n), i;
          for (i = 0; i < n; i++) d[i] = otherDist(p.id, r[2 * i], r[2 * i + 1]);
          // 辺 i（頂点 i → i+1）の種類: -1 = 海岸線、0 以上 = 県境（GAP_STEPS の段階）
          var kind = new Array(n);
          for (i = 0; i < n; i++) {
            var j = (i + 1) % n, g = Math.max(d[i], d[j]);
            if (g !== Infinity) g = Math.max(g, otherDist(p.id, (r[2 * i] + r[2 * j]) / 2, (r[2 * i + 1] + r[2 * j + 1]) / 2));
            if (g === Infinity) kind[i] = -1;
            else { var st = 0; while (st < GAP_STEPS.length - 1 && g > GAP_STEPS[st]) st++; kind[i] = st; }
          }
          // 同じ種類の辺をつないで折れ線にする（輪の途中から始めて、つなぎ目が切れないように）
          var start = 0;
          for (i = 0; i < n; i++) if (kind[i] !== kind[(i + n - 1) % n]) { start = i; break; }
          var line = null, lineKind = null;
          for (var c = 0; c < n; c++) {
            var e = (start + c) % n, f = (e + 1) % n;
            if (lineKind !== kind[e]) {
              if (line) flush(line, lineKind);
              line = [r[2 * e], r[2 * e + 1]];
              lineKind = kind[e];
            }
            line.push(r[2 * f], r[2 * f + 1]);
          }
          if (line) flush(line, lineKind);
        });
      });
    });
    function flush(line, k) {
      if (k < 0) coast.push(line);
      else inner.push({ gap: GAP_STEPS[k], line: line });
    }
    return { coast: coast, inner: inner };
  }

  // 画面 W×H（地図部分）に fitBox を収める倍率
  function fitScale(world, W, H, pad) {
    var b = world.fitBox;
    return Math.min((W - 2 * pad) / (b[2] - b[0]), (H - 2 * pad) / (b[3] - b[1]));
  }

  /*
   * 全県の検証。scales（画面px/投影単位）の各倍率で次を確認する。
   *   1. データ: 47 feature、id 1〜47 が重複なく揃い、全県に面積のある形とピースがある
   *   2. 正解位置ちょうどで離すとはまる
   *   3. 正解位置から許容距離の 90% ずらしても（8方向）はまる
   *   4. 県1つ分（√面積）ずらすと（8方向）はまらない
   *   5. 他の46県の正解位置で離してもはまらない
   */
  function selfTest(world, scales) {
    var errors = [], rows = [];
    var prefs = world.prefs;
    if (prefs.length !== 47) errors.push('feature 数が ' + prefs.length + '（47 のはず）');
    var seen = {};
    prefs.forEach(function (p) {
      if (seen[p.id]) errors.push('id 重複: ' + p.id);
      seen[p.id] = true;
    });
    for (var id = 1; id <= 47; id++) if (!seen[id]) errors.push('id 欠落: ' + id);

    var DIRS = 8;
    prefs.forEach(function (p) {
      var fails = [], checks = 0;
      if (!p.parts.length) fails.push('形がない');
      if (!p.core.length) fails.push('ピースが空');
      if (!(p.size > 0) || !isFinite(p.center[0]) || !isFinite(p.center[1])) fails.push('中心/大きさが不正');
      var tolMin = Infinity, tolMax = 0;
      if (!fails.length) {
        scales.forEach(function (s) {
          var tol = snapTolerance(p, s), cx = p.center[0], cy = p.center[1];
          tolMin = Math.min(tolMin, tol);
          tolMax = Math.max(tolMax, tol);
          checks++;
          if (!isSnap(p, cx, cy, s)) fails.push('正解位置で吸着しない @' + s.toFixed(1));
          for (var k = 0; k < DIRS; k++) {
            var a = (2 * Math.PI * k) / DIRS, ux = Math.cos(a), uy = Math.sin(a);
            checks++;
            if (!isSnap(p, cx + ux * tol * 0.9, cy + uy * tol * 0.9, s)) fails.push('許容内で吸着しない @' + s.toFixed(1));
            checks++;
            if (isSnap(p, cx + ux * p.size, cy + uy * p.size, s)) fails.push('県1つ分ずれて吸着する @' + s.toFixed(1));
          }
          prefs.forEach(function (q) {
            if (q === p) return;
            checks++;
            if (isSnap(p, q.center[0], q.center[1], s)) fails.push(q.name + 'の位置で吸着する @' + s.toFixed(1));
          });
        });
      }
      var k = kmPerUnit(p.center[1]);
      rows.push({
        id: p.id,
        name: p.name,
        parts: p.parts.length,
        pieceParts: p.core.length,
        sizeKm: Math.round(p.size * k),
        tolKmMin: Math.round(tolMin * k * 10) / 10,
        tolKmMax: Math.round(tolMax * k * 10) / 10,
        checks: checks,
        ok: fails.length === 0
      });
      fails.forEach(function (f) { errors.push(p.id + ' ' + p.name + ': ' + f); });
    });
    return { ok: errors.length === 0, count: prefs.length, errors: errors, rows: rows };
  }

  return {
    project: project,
    kmPerUnit: kmPerUnit,
    buildWorld: buildWorld,
    snapTolerance: snapTolerance,
    isSnap: isSnap,
    fitScale: fitScale,
    splitBorders: splitBorders,
    selfTest: selfTest,
    SNAP: SNAP,
    CORE: CORE
  };
});
