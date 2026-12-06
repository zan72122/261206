/*
 * geo.js — 世界・有名40か国 型あわせの形状データ処理と吸着判定。
 * ブラウザ（window.WorldGeo）と Node（require）の両方から使う。描画・DOM には触れない。
 *
 * 座標系（投影座標）: メルカトル図法。x = 経度[度]、y = -メルカトル緯度[度相当]（北が上）。
 *   緯度は ±80 度でクリップする（ポリゴンを緯度80度の線で切る）。
 *   経度は -180〜+180 のまま使う（大西洋中心）。±180 度で分かれたポリゴンを unwrap（連続化）しない:
 *   ロシアのチュクチ（西経側）は左端、アメリカのアリューシャン西部（東経側）は右端、
 *   ニュージーランドのチャタム諸島（西経側）は左端に出るのが正しい。
 * 地図とピースは同じ座標・同じ倍率で描くので、ピースの形は地図上の国の形と一致する。
 *
 * 国の中心: 「面積最大のポリゴン」の重心（±180 度をまたぐ国でも経度幅が異常にならない）。
 *   最低サイズ化の拡大中心・吸着判定の基準点・ピースを持つ位置の基準はすべてこの点。
 * 主要部（core）: 面積最大のポリゴンから経度で 180 度以内にあるポリゴン（＝地図の反対の端に分かれていないもの）。
 *   トレイの均一表示の切り出し範囲と、最低サイズ化の「短い方の辺」はこの範囲で測る。
 *   地図に描くとき・ドラッグ／吸着するときは、反対の端に分かれた小さなポリゴンも含めて一体で扱う。
 *
 * 最低サイズ化（BRIEF 仕様9）: 初期の全体表示で主要部のバウンディングボックスの短い方の辺が MIN_SIDE_PX 未満の
 *   対象国だけ、中心を基準に mag 倍して表示する（地図の型もピースも同じ mag）。mag は国ごとに一定で、
 *   投影座標の中で拡大するのでズームに追随する。吸着判定は拡大後の大きさを基準にする。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WorldGeo = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var RAD = Math.PI / 180;
  var DEG = 180 / Math.PI;
  var LAT_CLIP = 80;        // 緯度のクリップ（BRIEF 仕様2）
  var MIN_SIDE_PX = 24;     // 最低サイズ化: 初期全体表示で短い方の辺をこの px 以上に（BRIEF 仕様9）
  var MAG_MAX = 4;          // 小さい画面で拡大しすぎないための上限（iPad 横ではどの国も届かない）
  var ANTARCTIC_LAT = -60;  // 重心がこれより南の陸地（南極）は初期の全体表示の範囲に入れない（パンすれば見える）
  var FIT_PAD = 10;         // 全体表示の余白[px]

  // 吸着の許容距離（ピース中心と正解中心の距離）。単位は投影座標。
  //   基本     : 表示上の国の大きさ(√面積 × 拡大率) × sizeRatio
  //   画面下限 : minPx ピクセル（全体表示でも小さい国が理不尽に難しくならないように）
  //   上限     : 最寄りの他の対象国（と日本）の中心までの距離 × neighborRatio（隣の国の位置では吸着しない）
  //              表示上の国の大きさ × sizeCapRatio（国1つ分ずれたら吸着しない）
  var SNAP = { sizeRatio: 0.5, minPx: 26, neighborRatio: 0.75, sizeCapRatio: 0.9 };

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function mercY(lat) {
    lat = clamp(lat, -LAT_CLIP, LAT_CLIP);
    return -Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) * DEG;
  }

  function project(lon, lat) {
    return [lon, mercY(lat)];
  }

  function latOfY(y) {
    return (2 * Math.atan(Math.exp(-y * RAD)) - Math.PI / 2) * DEG;
  }

  // ---------- 緯度 ±80 度のクリップ（Sutherland–Hodgman。経緯度のまま、緯度の水平線2本で切る） ----------
  function cut(a, b, lat) {
    var t = (lat - a[1]) / (b[1] - a[1]);
    return [a[0] + (b[0] - a[0]) * t, lat];
  }

  function clipHalf(pts, north, lat) {
    var out = [], n = pts.length;
    for (var i = 0; i < n; i++) {
      var cur = pts[i], prev = pts[(i + n - 1) % n];
      var ci = north ? cur[1] <= lat : cur[1] >= lat;
      var pi = north ? prev[1] <= lat : prev[1] >= lat;
      if (ci) {
        if (!pi) out.push(cut(prev, cur, lat));
        out.push(cur);
      } else if (pi) {
        out.push(cut(prev, cur, lat));
      }
    }
    return out;
  }

  // GeoJSON のリング（[lon, lat] の配列、始点の重複あり）を緯度 ±80 度で切る。点が3つ未満になったら null
  function clipRing(ring) {
    var pts = ring;
    var n = pts.length;
    if (n > 1 && pts[0][0] === pts[n - 1][0] && pts[0][1] === pts[n - 1][1]) pts = pts.slice(0, n - 1);
    var inside = true;
    for (var i = 0; i < pts.length; i++) if (Math.abs(pts[i][1]) > LAT_CLIP) { inside = false; break; }
    if (!inside) {
      pts = clipHalf(pts, true, LAT_CLIP);
      pts = clipHalf(pts, false, -LAT_CLIP);
    }
    return pts.length >= 3 ? pts : null;
  }

  // ---------- 面積・重心 ----------
  function ringStats(a) {
    // a = [x0, y0, x1, y1, ...]（閉路として扱う）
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

  function buildPolygon(poly) {
    var rings = [];
    for (var k = 0; k < poly.length; k++) {
      var clipped = clipRing(poly[k]);
      if (!clipped) {
        if (k === 0) return null; // 外周ごと緯度80度より外
        continue;
      }
      var a = new Array(clipped.length * 2);
      for (var i = 0; i < clipped.length; i++) {
        var p = project(clipped[i][0], clipped[i][1]);
        a[2 * i] = p[0];
        a[2 * i + 1] = p[1];
      }
      rings.push(a);
    }
    // 面積と重心（外周 − 穴）
    var area = 0, sx = 0, sy = 0;
    rings.forEach(function (r, idx) {
      var st = ringStats(r);
      if (!st) return;
      var sign = idx === 0 ? 1 : -1;
      area += sign * st.area;
      sx += sign * st.area * st.cx;
      sy += sign * st.area * st.cy;
    });
    if (!(area > 0)) return null;
    var outer = rings[0], box = [Infinity, Infinity, -Infinity, -Infinity];
    for (var j = 0; j < outer.length; j += 2) {
      if (outer[j] < box[0]) box[0] = outer[j];
      if (outer[j] > box[2]) box[2] = outer[j];
      if (outer[j + 1] < box[1]) box[1] = outer[j + 1];
      if (outer[j + 1] > box[3]) box[3] = outer[j + 1];
    }
    return { rings: rings, area: area, cx: sx / area, cy: sy / area, box: box };
  }

  function buildCountry(feature, index) {
    var props = feature.properties || {};
    var g = feature.geometry || {};
    var polys = g.type === 'MultiPolygon' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates] : [];
    var parts = [];
    polys.forEach(function (poly) {
      var p = buildPolygon(poly);
      if (p) parts.push(p);
    });
    var main = parts.reduce(function (m, p) { return !m || p.area > m.area ? p : m; }, null);
    // 主要部: 面積最大のポリゴンから経度180度以内（地図の反対の端に分かれていない）
    var core = main ? parts.filter(function (p) { return Math.abs(p.cx - main.cx) <= 180; }) : [];
    var coreArea = core.reduce(function (s, p) { return s + p.area; }, 0);
    return {
      index: index,
      iso: String(props.iso_a3 || ''),
      nameEn: String(props.name_en || ''),
      nameJa: String(props.name_ja || ''),
      kana: String(props.name_hiragana || ''),
      isTarget: props.is_target === true,
      isJapan: props.is_japan === true,
      order: props.order == null ? null : Number(props.order),
      parts: parts,                 // 全ポリゴン（地図に描く・ドラッグで一体に動かす）
      core: core,                   // 主要部（トレイの切り出し・短い方の辺）
      wrapped: parts.length - core.length, // 地図の反対の端に分かれているポリゴンの数
      box: parts.length ? unionBox(parts.map(function (p) { return p.box; })) : [0, 0, 0, 0],
      coreBox: core.length ? unionBox(core.map(function (p) { return p.box; })) : [0, 0, 0, 0],
      center: main ? [main.cx, main.cy] : [NaN, NaN], // 面積最大のポリゴンの重心
      size: Math.sqrt(coreArea),    // 実寸の大きさ（投影座標）
      mag: 1,                       // 最低サイズ化の拡大率（setMagnification で決める）
      dispSize: Math.sqrt(coreArea),
      nearest: Infinity,
      tolCap: Infinity
    };
  }

  function buildWorld(geojson) {
    var countries = (geojson && geojson.features || []).map(buildCountry).filter(function (c) { return c.parts.length > 0; });
    var targets = countries.filter(function (c) { return c.isTarget; }).sort(function (a, b) { return a.order - b.order; });
    var japan = countries.filter(function (c) { return c.isJapan; })[0] || null;
    var byOrder = {}, byIso = {};
    targets.forEach(function (c) { byOrder[c.order] = c; });
    countries.forEach(function (c) { byIso[c.iso] = c; });

    // 吸着の「隣の国」: 他の対象国と日本（はめられる場所はこれらだけ）
    var anchors = targets.concat(japan ? [japan] : []);
    targets.forEach(function (c) {
      var nearest = Infinity, nearestIso = '';
      anchors.forEach(function (q) {
        if (q === c) return;
        var d = Math.hypot(q.center[0] - c.center[0], q.center[1] - c.center[1]);
        if (d < nearest) { nearest = d; nearestIso = q.iso; }
      });
      c.nearest = nearest;
      c.nearestIso = nearestIso;
    });

    // 初期の全体表示の範囲: 南極以外の全陸地（経度は -180〜180 全幅、北は緯度80度まで）
    var fitBox = unionBox(countries.filter(function (c) {
      return latOfY(c.center[1]) > ANTARCTIC_LAT;
    }).map(function (c) { return c.box; }));

    var world = { countries: countries, targets: targets, japan: japan, byOrder: byOrder, byIso: byIso, fitBox: fitBox, fitS: 0 };
    updateCaps(world);
    return world;
  }

  function updateCaps(world) {
    world.targets.forEach(function (c) {
      c.dispSize = c.size * c.mag;
      c.tolCap = Math.min(SNAP.neighborRatio * c.nearest, SNAP.sizeCapRatio * c.dispSize);
    });
  }

  // 主要部のバウンディングボックスの短い方の辺（投影座標、拡大前）
  function shortSide(c) {
    return Math.min(c.coreBox[2] - c.coreBox[0], c.coreBox[3] - c.coreBox[1]);
  }

  // 最低サイズ化: 初期全体表示の倍率 fitS（px/投影単位）で、短い方の辺が MIN_SIDE_PX 未満の対象国だけ拡大する
  function setMagnification(world, fitS) {
    world.fitS = fitS;
    world.targets.forEach(function (c) {
      var px = shortSide(c) * fitS;
      c.mag = px >= MIN_SIDE_PX ? 1 : Math.min(MAG_MAX, MIN_SIDE_PX / px);
    });
    updateCaps(world);
    return world.targets.filter(function (c) { return c.mag > 1; }).map(function (c) { return { iso: c.iso, name: c.nameJa, mag: c.mag }; });
  }

  // 拡大後（表示上）の主要部の範囲
  function dispBox(c, parts) {
    var b = parts ? c.box : c.coreBox, m = c.mag, x = c.center[0], y = c.center[1];
    return [x + (b[0] - x) * m, y + (b[1] - y) * m, x + (b[2] - x) * m, y + (b[3] - y) * m];
  }

  // ---------- 画面の割り付け（game.js と検証で共通） ----------
  function layoutFor(W, H, safeBottom) {
    var lineH = 6;
    var barH = Math.round(12 + (safeBottom || 0));
    var bodyH = Math.round(clamp(H * 0.17, 104, 210));
    var trayH = lineH + bodyH + barH;
    var mapH = Math.max(1, H - trayH);
    return { W: W, H: H, lineH: lineH, barH: barH, bodyH: bodyH, trayH: trayH, mapH: mapH, trayTop: mapH, bodyTop: mapH + lineH };
  }

  // 地図部分 W×mapH に全体表示の範囲を収める view（s: px/投影単位、tx, ty: 画面のずれ）
  function fitView(world, W, mapH) {
    var b = world.fitBox;
    var s = Math.min((W - 2 * FIT_PAD) / (b[2] - b[0]), (mapH - 2 * FIT_PAD) / (b[3] - b[1]));
    return { s: s, tx: W / 2 - ((b[0] + b[2]) / 2) * s, ty: mapH / 2 - ((b[1] + b[3]) / 2) * s };
  }

  /*
   * 海岸線と国境の切り分け（BRIEF3 の境界線の段階で、国境を隠して海岸線だけ描くときに使う）。
   * 各国の輪郭の辺を、ほかの国の輪郭の近く（eps 度以内）を通るものは「国境」、それ以外は「海岸線」に分け、
   * 同じ種類の辺をつないだ折れ線（投影座標の [x0, y0, x1, y1, …]）を c.coastLines / c.innerLines に入れる。
   * 距離は経緯度で測る（素材の簡略化 EPS=0.05度は経緯度で掛けてあり、隣り合う2国の同じ国境はそれぞれ元の線から
   * 0.05度以内にあるので、互いの距離は 0.1度以内）。幅 eps 未満の海峡（エーレスンド海峡など）は国境の側に入る。
   * 日本・はまった国・選択中の国は、ここで分けた線ではなく、いつもの輪郭（全周）で描く（game.js）。
   */
  function splitBorders(world, eps) {
    eps = eps || 0.11;
    var CELL = 1, grid = {};
    function key(i, j) { return i + ',' + j; }
    var rings = [];
    world.countries.forEach(function (c, ci) {
      c.parts.forEach(function (part) {
        part.rings.forEach(function (r) {
          var g = new Array(r.length);
          for (var i = 0; i < r.length; i += 2) { g[i] = r[i]; g[i + 1] = latOfY(r[i + 1]); }
          rings.push({ c: c, ci: ci, r: r, g: g });
        });
      });
    });
    // 全部の辺を経緯度の格子（CELL 度）に登録する
    rings.forEach(function (R) {
      var g = R.g, n = g.length / 2;
      for (var i = 0; i < n; i++) {
        var j = (i + 1) % n, x0 = g[2 * i], y0 = g[2 * i + 1], x1 = g[2 * j], y1 = g[2 * j + 1];
        var s = { ci: R.ci, x0: x0, y0: y0, x1: x1, y1: y1 };
        var i0 = Math.floor((Math.min(x0, x1) - eps) / CELL), i1 = Math.floor((Math.max(x0, x1) + eps) / CELL);
        var j0 = Math.floor((Math.min(y0, y1) - eps) / CELL), j1 = Math.floor((Math.max(y0, y1) + eps) / CELL);
        for (var a = i0; a <= i1; a++) {
          for (var b = j0; b <= j1; b++) {
            var k = key(a, b);
            (grid[k] || (grid[k] = [])).push(s);
          }
        }
      }
    });
    function segDist(px, py, s) {
      var dx = s.x1 - s.x0, dy = s.y1 - s.y0, L2 = dx * dx + dy * dy;
      var t = L2 ? ((px - s.x0) * dx + (py - s.y0) * dy) / L2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      return Math.hypot(px - (s.x0 + t * dx), py - (s.y0 + t * dy));
    }
    // 経緯度 (x, y) から、国 ci 以外の国の輪郭までの距離（eps より遠ければ Infinity）
    function otherDist(ci, x, y) {
      var list = grid[key(Math.floor(x / CELL), Math.floor(y / CELL))], best = Infinity;
      if (!list) return best;
      for (var k = 0; k < list.length; k++) {
        if (list[k].ci === ci) continue;
        var d = segDist(x, y, list[k]);
        if (d < best) best = d;
      }
      return best <= eps ? best : Infinity;
    }
    var coastEdges = 0, innerEdges = 0;
    world.countries.forEach(function (c) { c.coastLines = []; c.innerLines = []; });
    rings.forEach(function (R) {
      var r = R.r, g = R.g, n = r.length / 2, i;
      var d = new Array(n), inner = new Array(n);
      for (i = 0; i < n; i++) d[i] = otherDist(R.ci, g[2 * i], g[2 * i + 1]);
      for (i = 0; i < n; i++) {
        var j = (i + 1) % n;
        inner[i] = d[i] !== Infinity && d[j] !== Infinity &&
          otherDist(R.ci, (g[2 * i] + g[2 * j]) / 2, (g[2 * i + 1] + g[2 * j + 1]) / 2) !== Infinity;
        if (inner[i]) innerEdges++; else coastEdges++;
      }
      // 同じ種類の辺をつないで折れ線にする（種類が変わる所から始めて、輪のつなぎ目で切れないように）
      var start = 0;
      for (i = 0; i < n; i++) if (inner[i] !== inner[(i + n - 1) % n]) { start = i; break; }
      var line = null, lineInner = null;
      for (var k = 0; k < n; k++) {
        var e = (start + k) % n, f = (e + 1) % n;
        if (line === null || inner[e] !== lineInner) {
          if (line) (lineInner ? R.c.innerLines : R.c.coastLines).push(line);
          line = [r[2 * e], r[2 * e + 1]];
          lineInner = inner[e];
        }
        line.push(r[2 * f], r[2 * f + 1]);
      }
      if (line) (lineInner ? R.c.innerLines : R.c.coastLines).push(line);
    });
    return { coastEdges: coastEdges, innerEdges: innerEdges, eps: eps };
  }

  // 表示倍率 scale（px/投影単位）での吸着許容距離（投影座標）。最低サイズ化した国は拡大後の大きさ（dispSize）で決まる。
  // factor: やさしいモード（BRIEF8）で吸着の範囲を何倍にするか（省略時は 1 = 通常。通常の判定は今までと同じ）
  function snapTolerance(c, scale, factor) {
    var t = Math.max(c.dispSize * SNAP.sizeRatio, SNAP.minPx / scale);
    return Math.min(t, c.tolCap) * (factor > 0 ? factor : 1);
  }

  // ピースの中心を投影座標 (x, y) で離したとき、はまるかどうか（factor は snapTolerance と同じ）
  function isSnap(c, x, y, scale, factor) {
    return Math.hypot(x - c.center[0], y - c.center[1]) <= snapTolerance(c, scale, factor);
  }

  /*
   * 全40か国の検証。scales（px/投影単位）の各倍率で次を確認する。
   *   1. データ: 対象40、order 1〜40 が重複なく揃い、全対象国にひらがな名・面積のある形がある。日本が1つある
   *   2. 最低サイズ化: 拡大後の短い方の辺が初期全体表示で MIN_SIDE_PX 以上（上限に当たった国を除く）、大きい国は実寸（mag=1）
   *   3. 正解位置ちょうどで離すとはまる
   *   4. 正解位置から許容距離の 90% ずらしても（8方向）はまる
   *   5. 国1つ分（表示上の √面積）ずらすと（8方向）はまらない
   *   6. 他の39か国と日本の正解位置で離してもはまらない
   */
  function selfTest(world, scales) {
    var errors = [], rows = [];
    var targets = world.targets;
    if (targets.length !== 40) errors.push('対象国の数が ' + targets.length + '（40 のはず）');
    for (var o = 1; o <= 40; o++) {
      if (!world.byOrder[o]) errors.push('order 欠落: ' + o);
    }
    var seen = {};
    targets.forEach(function (c) {
      if (seen[c.order]) errors.push('order 重複: ' + c.order);
      seen[c.order] = true;
    });
    if (!world.japan) errors.push('日本（is_japan）がない');
    if (world.japan && world.japan.isTarget) errors.push('日本が対象国になっている');

    var DIRS = 8;
    var anchors = targets.concat(world.japan ? [world.japan] : []);
    targets.forEach(function (c) {
      var fails = [], checks = 0;
      if (!c.parts.length) fails.push('形がない');
      if (!c.kana) fails.push('ひらがな名がない');
      if (!(c.size > 0) || !isFinite(c.center[0]) || !isFinite(c.center[1])) fails.push('中心/大きさが不正');
      var sidePx = shortSide(c) * c.mag * world.fitS;
      if (world.fitS) {
        if (c.mag > 1 && c.mag < MAG_MAX && sidePx < MIN_SIDE_PX - 1e-6) fails.push('最低サイズに足りない ' + sidePx.toFixed(1) + 'px');
        if (c.mag > 1 && shortSide(c) * world.fitS >= MIN_SIDE_PX) fails.push('大きい国が拡大されている');
        if (c.mag === 1 && shortSide(c) * world.fitS < MIN_SIDE_PX) fails.push('小さい国が拡大されていない');
      }
      var tolMin = Infinity, tolMax = 0;
      if (!fails.length) {
        scales.forEach(function (s) {
          var tol = snapTolerance(c, s), cx = c.center[0], cy = c.center[1];
          tolMin = Math.min(tolMin, tol * s);
          tolMax = Math.max(tolMax, tol * s);
          checks++;
          if (!isSnap(c, cx, cy, s)) fails.push('正解位置で吸着しない @' + s.toFixed(2));
          for (var k = 0; k < DIRS; k++) {
            var a = (2 * Math.PI * k) / DIRS, ux = Math.cos(a), uy = Math.sin(a);
            checks++;
            if (!isSnap(c, cx + ux * tol * 0.9, cy + uy * tol * 0.9, s)) fails.push('許容内で吸着しない @' + s.toFixed(2));
            checks++;
            if (isSnap(c, cx + ux * c.dispSize, cy + uy * c.dispSize, s)) fails.push('国1つ分ずれて吸着する @' + s.toFixed(2));
          }
          anchors.forEach(function (q) {
            if (q === c) return;
            checks++;
            if (isSnap(c, q.center[0], q.center[1], s)) fails.push(q.nameJa + 'の位置で吸着する @' + s.toFixed(2));
          });
        });
      }
      rows.push({
        order: c.order,
        iso: c.iso,
        name: c.nameJa,
        kana: c.kana,
        parts: c.parts.length,
        wrapped: c.wrapped,
        mag: Math.round(c.mag * 100) / 100,
        sidePxAtFit: Math.round(sidePx * 10) / 10,
        tolPxMin: Math.round(tolMin * 10) / 10,
        tolPxMax: Math.round(tolMax * 10) / 10,
        checks: checks,
        ok: fails.length === 0
      });
      fails.forEach(function (f) { errors.push(c.order + ' ' + c.nameJa + ': ' + f); });
    });
    return { ok: errors.length === 0, count: targets.length, errors: errors, rows: rows };
  }

  return {
    LAT_CLIP: LAT_CLIP,
    MIN_SIDE_PX: MIN_SIDE_PX,
    MAG_MAX: MAG_MAX,
    SNAP: SNAP,
    project: project,
    latOfY: latOfY,
    clipRing: clipRing,
    buildWorld: buildWorld,
    setMagnification: setMagnification,
    shortSide: shortSide,
    dispBox: dispBox,
    layoutFor: layoutFor,
    fitView: fitView,
    splitBorders: splitBorders,
    snapTolerance: snapTolerance,
    isSnap: isSnap,
    selfTest: selfTest
  };
});
