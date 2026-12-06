/*
 * difficulty.js — 難易度（レベル1〜99、BRIEF3）。描画・DOM には触れない計算だけ。
 * ブラウザ（window.WorldLevel）と Node（require）の両方から使う。都道府県版（pref-puzzle/js/difficulty.js）の考え方を世界版に組み直したもの。
 *
 * レベル1 はすべての易化を込めた最易。上がるごとに、次の順で易化を外していく（BRIEF3 付録の配分）。
 * どの軸も全レベルに同時にあり、そのフェーズ以外の軸はその時点の値のまま（例: ズーム期はトレイ8個・固定順のまま）。
 *
 *   L1–25   自動ズーム   ピースを持つと、その国の地域 → 隣接地域まで → 半球 → 全世界 と、映す範囲を
 *                        少しずつ広げる（L1 = 地域の範囲そのもの、L12 = 隣接地域まで、L19 = 半球、L25 = ほぼ全世界）
 *   L26–40  ヒントの光   持つと、その国のある半球（東/西）がほんのり光る。不透明度 0.35→0.05、点灯 2.5秒→0.6秒。
 *                        ズームとは同時に使わない（L41 から光なし）
 *   L41–50  並び         BRIEF.md の固定出題順（L1–40 はこれそのもの）を、後ろから少しずつ崩す → L50 でランダム
 *   L51–62  数           トレイ 8個 → 7 → 6 → 5 → 4個（各3レベル。割り切れないときは最後のトレイだけ少ない）
 *   L63–75  顔ぶれ       大きい国から先に出やすい → 小さい国から先に出やすい（順位は BRIEF.md の出題順そのもの）
 *   L76–87  境界線       ふだんは国境なし。持っている間だけ正解とその周辺の国の国境（隣接国すべて → 3か国まで → 1か国）
 *   L88–95  境界線       ふだんは国境なし。持っている間だけ全世界の国境
 *   L96–99  境界線       対象外の国の国境は出さない。対象40か国の輪郭だけをごく薄いグレーで残す（L96→99 でさらに薄く）
 *
 * 海岸線（大陸・島の外形）・日本（土台）・はまった国の輪郭はどのレベルでも描く（game.js）。
 * 外した易化は以後ずっと外したまま（どの軸も、レベルが上がって易しくなることはない。tools/verify.mjs で確かめる）。
 *
 * お助けアイコン（BRIEF5 世界版・BRIEF5R）は独立したフェーズではなく全レベル共通（ズーム・光とも同時に効く）。
 * レベル帯で変わるのは「4隅の囲みまで行くのが、そのピースの何巡目の提示からか」だけ（params().icons）:
 *   L1–33 前半 = 毎回 / L34–66 中盤 = 2巡目から / L67–99 後半 = 3巡目から。ペースはどのレベルも同じ。
 *   どこに・どの順に出すかは hints.js、いつ・どのピースを出すかは game.js。
 *
 * やさしいモード（BRIEF8 世界版、2歳向け）はレベル1〜99 とは別の独立モード（easyParams）。介助はレベル1と同じ最強側
 *（自動ズームは地域の範囲そのもの・トレイ8個・BRIEF.md の固定順・境界線は常時・お助けアイコンは前半帯・ヒントの光なし）に、
 * 強い吸着（通常の EASY.snap 倍の範囲ではまる）と、ドラッグ中に正解の位置が近さに応じて光る介助（game.js）を足したもの。
 * レベルの進み・保存には関わらない（都道府県版 pref-puzzle/js/difficulty.js の easyParams と同じ形）。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WorldLevel = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var MIN = 1, MAX = 99;
  var N = 40;          // 対象国の数（order 1〜40 = BRIEF.md の出題順 = 「大きくて特徴的」の順位）
  var FACE_K = 3;      // 顔ぶれの重みの強さ（順位がいちばん上といちばん下の国の出やすさの比 = e^3 ≈ 20倍。都道府県版と同じ）
  var NEAR_ALL = 99;   // 境界線の周辺表示で「隣接する国すべて」
  var FAINT = [0.32, 0.26, 0.2, 0.14]; // L96〜99: 対象国の輪郭の濃さ（国境の線の色に対する不透明度）
  var BORDER_ORDER = ['always', 'near', 'held', 'none'];

  /*
   * 地域区分（BRIEF3 の表。GeoJSON に地域属性は無いので、ここに対応表として持つ）。国は ISO 3166 の3文字コード。
   * 日本は東アジアの土台（ピースではない）。next は隣接地域（BRIEF3 の隣接の一覧。互いに対称）。
   */
  var REGIONS = {
    eastAsia: { name: '東アジア', isos: ['CHN', 'KOR', 'MNG', 'JPN'], next: ['southeastAsia', 'southAsia', 'northEurasia'] },
    southeastAsia: { name: '東南アジア', isos: ['THA', 'VNM', 'IDN', 'PHL'], next: ['eastAsia', 'southAsia', 'oceania'] },
    southAsia: { name: '南アジア', isos: ['IND', 'PAK'], next: ['westAsia', 'eastAsia', 'southeastAsia'] },
    westAsia: { name: '西アジア', isos: ['SAU', 'TUR', 'IRN'], next: ['europe', 'southAsia', 'africa'] },
    europe: { name: 'ヨーロッパ', isos: ['GBR', 'FRA', 'DEU', 'ITA', 'ESP', 'PRT', 'NLD', 'SWE', 'GRC', 'UKR', 'CHE'], next: ['westAsia', 'northEurasia', 'africa'] },
    northEurasia: { name: 'ユーラシア北部', isos: ['RUS'], next: ['europe', 'eastAsia', 'northAmerica'] },
    africa: { name: 'アフリカ', isos: ['EGY', 'ZAF', 'KEN', 'NGA', 'MAR'], next: ['europe', 'westAsia'] },
    northAmerica: { name: '北アメリカ', isos: ['USA', 'CAN', 'MEX', 'CUB'], next: ['southAmerica', 'northEurasia'] },
    southAmerica: { name: '南アメリカ', isos: ['BRA', 'ARG', 'CHL', 'PER', 'COL'], next: ['northAmerica'] },
    oceania: { name: 'オセアニア', isos: ['AUS', 'NZL'], next: ['southeastAsia'] }
  };
  var REGION_OF = {};
  Object.keys(REGIONS).forEach(function (k) { REGIONS[k].isos.forEach(function (iso) { REGION_OF[iso] = k; }); });

  /*
   * 陸で国境を接する国（境界線の「周辺表示」に使う。事実の一覧。対象外の国・日本も含める）。
   * この地図に無い国（モナコ・バチカン・ジブラルタル等、素材で落ちている微小な国）と、素材で切り分けた海外領土・飛び地
   * （仏領ギアナ、スペインのセウタ・メリリャ）との国境は入れない。陸の隣国が無い島国（空の配列）は、
   * 地図上で海を挟んで最も近い国を「周辺」とする（むぎ決定）。
   */
  var LAND = {
    RUS: ['NOR', 'FIN', 'EST', 'LVA', 'LTU', 'POL', 'BLR', 'UKR', 'GEO', 'AZE', 'KAZ', 'CHN', 'MNG', 'PRK'],
    CAN: ['USA'],
    USA: ['CAN', 'MEX'],
    CHN: ['RUS', 'MNG', 'KAZ', 'KGZ', 'TJK', 'AFG', 'PAK', 'IND', 'NPL', 'BTN', 'MMR', 'LAO', 'VNM', 'PRK', 'HKG'],
    BRA: ['URY', 'ARG', 'PRY', 'BOL', 'PER', 'COL', 'VEN', 'GUY', 'SUR'],
    AUS: [],
    IND: ['PAK', 'CHN', 'NPL', 'BTN', 'BGD', 'MMR'],
    ARG: ['CHL', 'BOL', 'PRY', 'BRA', 'URY'],
    SAU: ['JOR', 'IRQ', 'KWT', 'QAT', 'ARE', 'OMN', 'YEM'],
    MEX: ['USA', 'GTM', 'BLZ'],
    IDN: ['MYS', 'PNG', 'TLS'],
    IRN: ['IRQ', 'TUR', 'ARM', 'AZE', 'TKM', 'AFG', 'PAK'],
    MNG: ['RUS', 'CHN'],
    ZAF: ['NAM', 'BWA', 'ZWE', 'MOZ', 'SWZ', 'LSO'],
    PER: ['ECU', 'COL', 'BRA', 'BOL', 'CHL'],
    COL: ['PAN', 'VEN', 'BRA', 'PER', 'ECU'],
    EGY: ['LBY', 'SDN', 'ISR', 'PSE'],
    PAK: ['IND', 'AFG', 'IRN', 'CHN'],
    TUR: ['GRC', 'BGR', 'GEO', 'ARM', 'AZE', 'IRN', 'IRQ', 'SYR'],
    CHL: ['PER', 'BOL', 'ARG'],
    MAR: ['DZA', 'ESH'],
    UKR: ['RUS', 'BLR', 'POL', 'SVK', 'HUN', 'ROU', 'MDA'],
    ESP: ['PRT', 'FRA', 'AND'],
    FRA: ['BEL', 'LUX', 'DEU', 'CHE', 'ITA', 'ESP', 'AND'],
    THA: ['MMR', 'LAO', 'KHM', 'MYS'],
    DEU: ['DNK', 'POL', 'CZE', 'AUT', 'CHE', 'FRA', 'LUX', 'BEL', 'NLD'],
    SWE: ['NOR', 'FIN'],
    VNM: ['CHN', 'LAO', 'KHM'],
    PHL: [],
    ITA: ['FRA', 'CHE', 'AUT', 'SVN', 'SMR'],
    NZL: [],
    GBR: ['IRL'],
    KEN: ['ETH', 'SOM', 'TZA', 'UGA', 'SSD'],
    NGA: ['BEN', 'NER', 'TCD', 'CMR'],
    KOR: ['PRK'],
    GRC: ['ALB', 'MKD', 'BGR', 'TUR'],
    CUB: [],
    PRT: ['ESP'],
    NLD: ['DEU', 'BEL'],
    CHE: ['FRA', 'DEU', 'AUT', 'LIE', 'ITA']
  };

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }

  function clampLevel(n) {
    n = Math.round(Number(n));
    return isFinite(n) ? clamp(n, MIN, MAX) : MIN;
  }

  // 自動ズームの段階 v（0 = 地域、1 = 隣接地域まで、2 = 半球、3 = 全世界）。段の間は表示倍率を等比で補間する
  //   L1–6 地域だけ相当（0→0.25）/ L7–12 隣接地域まで（→1）/ L13–19 半球まで（→2）/ L20–25 全世界へ（→2.9 = ほぼ全世界）
  function zoomStage(L) {
    if (L <= 6) return 0.05 * (L - 1);
    if (L <= 12) return 0.25 + 0.125 * (L - 6);
    if (L <= 19) return 1 + (L - 12) / 7;
    return 2 + 0.15 * (L - 19);
  }

  /*
   * レベル L の各易化の強さ。
   *   zoom   : null = ズームなし。数値 0〜3 = 映す範囲の段階（zoomStage）
   *   glow   : null = 光なし。{ opacity, duration[ms] }
   *   fixed  : 出題順のうち、BRIEF.md の固定順のまま残す先頭の数（40 = 全部固定順、0 = 固定なし）
   *   batch  : トレイに一度に出す数
   *   bias   : 顔ぶれ。+1 = 大きい国から出やすい、0 = 偏りなし、-1 = 小さい国から出やすい（固定順で残さない部分に効く）
   *   border : { mode: 'always' | 'near' | 'held' | 'none', near: 正解のほかに国境を描く周辺の国の数（NEAR_ALL = 隣接国すべて）,
   *             faint: 完全非表示の段階で対象国の輪郭を描く濃さ（0 = 描かない） }
   */
  function params(level) {
    var L = clampLevel(level);
    var p = { level: L };
    p.zoom = L <= 25 ? zoomStage(L) : null;
    p.glow = L >= 26 && L <= 40 ? { opacity: lerp(0.35, 0.05, (L - 26) / 14), duration: lerp(2500, 600, (L - 26) / 14) } : null;
    p.fixed = L <= 40 ? N : L >= 50 ? 0 : Math.round((N * (50 - L)) / 10);
    p.batch = L <= 50 ? 8 : L <= 53 ? 7 : L <= 56 ? 6 : L <= 59 ? 5 : 4;
    p.bias = L <= 62 ? 1 : L >= 75 ? -1 : 1 - (2 * (L - 62)) / 13;
    p.border = L <= 75 ? { mode: 'always', near: 0, faint: 0 }
      : L <= 87 ? { mode: 'near', near: L <= 79 ? NEAR_ALL : L <= 83 ? 3 : 1, faint: 0 }
      : L <= 95 ? { mode: 'held', near: 0, faint: 0 }
      : { mode: 'none', near: 0, faint: FAINT[L - 96] };
    p.phase = L <= 25 ? 'zoom' : L <= 40 ? 'glow' : L <= 50 ? 'group' : L <= 62 ? 'batch' : L <= 75 ? 'faces' : 'border';
    p.icons = iconBand(L);
    return p;
  }

  /*
   * お助けアイコン（BRIEF5 世界版 → BRIEF5R の自動提示）。どのフェーズにも付く（ズームや光とも同時に効く）。
   * ペースはレベル帯と無関係の固定（ICON_PACE。BRIEF5R のむぎ設計「速い固定ペース」、都道府県版と同じ）。1ピース分の提示を始めてから
   *   start: 1つ目のアイコンを出すまで[ms]   step: 次のアイコンまで[ms]
   *   hold : 最後のアイコン（囲みまで行くときは4隅の最後）を出してから、消して次のピースへ移るまで[ms]
   *   perRing: 輪1〜5 のそれぞれから出す国の数の上限（BRIEF5R「各輪から最大2か国」）
   * レベル帯（BRIEF5 の区切り。BRIEF3 の配分に合わせた 前半 L1–33・中盤 L34–66・後半 L67–99）で変わるのは
   *   surroundFrom: そのピースの何巡目の提示から4隅の囲み（輪6）まで行くか（それより前は輪5 = 囲みの一歩手前で止める）
   */
  var ICON_PACE = { start: 1000, step: 1500, hold: 2000, perRing: 2 };
  var ICON_BANDS = [
    { band: 'early', to: 33, surroundFrom: 1 },
    { band: 'mid', to: 66, surroundFrom: 2 },
    { band: 'late', to: 99, surroundFrom: 3 }
  ];
  function iconBand(L) {
    for (var i = 0; i < ICON_BANDS.length; i++) {
      var b = ICON_BANDS[i];
      if (L <= b.to) {
        return { band: b.band, surroundFrom: b.surroundFrom, start: ICON_PACE.start, step: ICON_PACE.step, hold: ICON_PACE.hold, perRing: ICON_PACE.perRing };
      }
    }
    return null;
  }

  /*
   * やさしいモード（BRIEF8）。レベル1〜99 とは別の独立モードで、レベルの進み・保存には関わらない。
   *   base : 介助の元にするレベル（最強側 = レベル1 = BRIEF3 の L1 設定そのまま。自動ズームは地域の bbox・トレイ8個・
   *          固定順・境界線は常時・お助けアイコンは前半帯（毎回4隅の囲みまで）・ヒントの光なし）
   *   snap : 吸着の範囲を通常（geo.js の snapTolerance）の何倍にするか（BRIEF8 の目安 2.5〜3倍。都道府県版と同じ 2.75）
   * 出題順も base のレベルで作る（makeOrder(EASY.base) = BRIEF.md の固定順）。
   */
  var EASY = { base: MIN, snap: 2.75 };
  function easyParams() {
    var p = params(EASY.base);
    p.easy = true;
    p.snap = EASY.snap;
    return p;
  }

  /*
   * 出題順（order の並び。長さ40）。
   *   先頭 fixed 個は BRIEF.md の固定順（order 1, 2, 3, …）のまま。L1–40 は全部この順（= BRIEF.md 仕様7。トレイ内も左からこの順）。
   *   残りは顔ぶれの重み w = exp(-bias·K·(x − 0.5))（x = 順位 0〜1）をつけた無作為順
   *   （各国 Exp(w) の乱数が小さい順の「早い者勝ち」）。トレイは先頭から batch 個ずつ（トレイ内の左右もこの順）。
   */
  function makeOrder(level, rnd) {
    var P = params(level), order = [], i;
    rnd = rnd || Math.random;
    for (i = 1; i <= N; i++) order.push(i);
    if (P.fixed >= N) return order;
    var rest = order.slice(P.fixed).map(function (o) {
      var w = Math.exp(-P.bias * FACE_K * ((o - 1) / (N - 1) - 0.5));
      return { o: o, key: -Math.log(1 - rnd()) / w };
    });
    rest.sort(function (a, b) { return a.key - b.key; });
    return order.slice(0, P.fixed).concat(rest.map(function (k) { return k.o; }));
  }

  // 出題順をトレイに分ける（最後のトレイだけ少なくなる: 40 = 7×5+5、6×6+4）
  function trays(order, batch) {
    var out = [];
    for (var i = 0; i < order.length; i += batch) out.push(order.slice(i, i + batch));
    return out;
  }

  // ---------- 地域・半球の範囲 ----------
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

  function mainPart(c) {
    return c.parts.reduce(function (m, p) { return !m || p.area > m.area ? p : m; }, null);
  }

  // 地域の範囲に入れる国の範囲: ±180度をまたぐ国（ロシア・アメリカ・ニュージーランド）は面積最大ポリゴンの範囲だけ（BRIEF3）
  function regionBox(c) {
    return c.wrapped > 0 ? mainPart(c).box : c.box;
  }

  function regionOf(c) { return REGION_OF[c.iso] || null; }

  // 国の半球: 面積最大ポリゴンの重心の経度で決める（0度〜+180度 = 東、−180度〜0度 = 西）
  function hemiOf(c) { return c.center[0] >= 0 ? 'east' : 'west'; }

  function membersOf(world, isos) {
    return isos.map(function (iso) { return world.byIso[iso]; }).filter(Boolean);
  }

  function boxOfIsos(world, isos) {
    return unionBox(membersOf(world, isos).map(regionBox));
  }

  // 半球の範囲: その半球にある対象国と日本の範囲の和
  function hemiBox(world, half) {
    var key = '_hemi_' + half;
    if (!world[key]) {
      var list = world.targets.concat(world.japan ? [world.japan] : []).filter(function (c) { return hemiOf(c) === half; });
      world[key] = unionBox(list.map(regionBox));
    }
    return world[key];
  }

  /*
   * 国 c のズームの4段階: [地域, 隣接地域まで, 半球, 全世界]。
   * 段が進むほど必ず広くなるように入れ子にする（隣接地域まで = 地域 ∪ 隣接地域、半球 = それ ∪ 半球、全世界 = 全体表示の範囲）。
   * 地域が半球をまたぐ国（イギリス・スペイン等の西半球側のヨーロッパ、ロシアなど）では、半球の段が全世界に近くなる。
   */
  function zoomBoxes(world, c) {
    if (c._zoomBoxes) return c._zoomBoxes;
    var rk = regionOf(c), r = REGIONS[rk];
    var k0 = r ? boxOfIsos(world, r.isos) : regionBox(c);
    var k1 = r ? unionBox([k0].concat(r.next.map(function (n) { return boxOfIsos(world, REGIONS[n].isos); }))) : k0;
    var k2 = unionBox([k1, hemiBox(world, hemiOf(c))]);
    var k3 = unionBox([k2, world.fitBox]);
    c._zoomBoxes = [k0, k1, k2, k3];
    return c._zoomBoxes;
  }

  function fitBoxScale(b, W, H, pad) {
    return Math.min((W - 2 * pad) / (b[2] - b[0]), (H - 2 * pad) / (b[3] - b[1]));
  }
  function lerpBox(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3], b[3], t)]; }

  /*
   * ズームしたときの表示（地図領域 W×H に対する倍率 s と中心 c）。v = params().zoom（0〜3）。
   * 段 i から段 i+1 の間は倍率が等比で下がるように範囲を広げ、中心はその途中の範囲の中心（対象国の地域寄り → 全体の中心）。
   * 範囲は入れ子なので、どの段階でも国の地域（と国そのもの）は画面に入っている。
   * maxScale: 拡大の上限、minScale: 全体表示の倍率（これより引かない）。
   */
  function zoomView(world, c, v, W, H, pad, maxScale, minScale) {
    var K = zoomBoxes(world, c);
    v = clamp(v, 0, 3);
    var i = Math.min(2, Math.floor(v)), f = v - i;
    var A = K[i], B = K[i + 1];
    var sA = fitBoxScale(A, W, H, pad), sB = fitBoxScale(B, W, H, pad);
    var s = sA * Math.pow(sB / sA, f);
    // 倍率 s で収まる、A から B へ広げた途中の範囲（入れ子なので広げるほど倍率は下がる。二分探索）
    var lo = 0, hi = 1;
    for (var k = 0; k < 40; k++) {
      var mid = (lo + hi) / 2;
      if (fitBoxScale(lerpBox(A, B, mid), W, H, pad) > s) lo = mid; else hi = mid;
    }
    var box = f <= 0 ? A : lerpBox(A, B, hi);
    if (maxScale && s > maxScale) s = maxScale;
    if (minScale && s < minScale) s = minScale;
    return { s: s, c: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], box: box };
  }

  // ---------- 境界線の周辺表示 ----------
  function boxGap(a, b) {
    return Math.max(0, a[0] - b[2], b[0] - a[2], a[1] - b[3], b[1] - a[3]);
  }

  // 島国: 地図上で海を挟んで最も近い国（主要部の頂点同士の距離。投影座標＝メルカトルは局所的に等角なので近さの比較に使える）
  function seaNearest(world, c) {
    var pts = [];
    c.core.forEach(function (part) {
      part.rings.forEach(function (r) { for (var i = 0; i < r.length; i += 2) pts.push(r[i], r[i + 1]); });
    });
    var cb = c.coreBox, best = Infinity, bestIso = null;
    var cands = world.countries.filter(function (q) { return q !== c; })
      .map(function (q) { return { q: q, gap: boxGap(cb, q.box) }; })
      .sort(function (a, b) { return a.gap - b.gap; });
    for (var k = 0; k < cands.length; k++) {
      if (cands[k].gap > best) break;
      var q = cands[k].q;
      q.parts.forEach(function (part) {
        if (boxGap(cb, part.box) > best) return;
        part.rings.forEach(function (r) {
          for (var i = 0; i < r.length; i += 2) {
            var x = r[i], y = r[i + 1];
            for (var j = 0; j < pts.length; j += 2) {
              var dx = x - pts[j], dy = y - pts[j + 1];
              if (Math.abs(dx) >= best || Math.abs(dy) >= best) continue;
              var d = Math.sqrt(dx * dx + dy * dy);
              if (d < best) { best = d; bestIso = q.iso; }
            }
          }
        });
      });
    }
    return bestIso;
  }

  // 国 c の「周辺」の国（ISO）: 陸の隣国を中心（面積最大ポリゴンの重心）が近い順に。陸の隣国が無ければ海を挟んで最も近い国1つ
  function nearList(world, c) {
    if (c._near) return c._near;
    var land = (LAND[c.iso] || []).filter(function (iso) { return !!world.byIso[iso]; });
    var list;
    if (land.length) {
      var dist = function (iso) { var q = world.byIso[iso]; return Math.hypot(q.center[0] - c.center[0], q.center[1] - c.center[1]); };
      list = land.slice().sort(function (a, b) { return dist(a) - dist(b); });
    } else {
      var s = seaNearest(world, c);
      list = s ? [s] : [];
    }
    c._near = list;
    return list;
  }

  function nearIds(world, c, k) {
    return nearList(world, c).slice(0, k == null ? NEAR_ALL : k);
  }

  // ---------- 検証用: 易化の強さを「強いほど大きい」数値にして、レベルに対して増えないことを確かめる ----------
  //   place : 場所の介助。ズーム期は 1 + (全体表示に対する倍率の対数の、対象40か国の平均)、光の期は 0〜1
  //           （不透明度×点灯時間を L26 で 1 とする）、どちらもなければ 0。L25 はわずかに半球寄りに寄るので L25 ≥ 1 = L26
  //   fixed : 固定順のまま残す先頭の数 / batch : トレイの数 / bias : 顔ぶれ
  //   border: 常時 4 > 周辺 3.x（周辺の国が多いほど大きい）> 全体 2 > 非表示 1 + 輪郭の濃さ
  //   icons : お助けアイコンの4隅の囲みまで行くのが何巡目からかの逆数（早いほど大きい。ペースはどのレベルも同じ）
  function borderRank(b) {
    var base = BORDER_ORDER.length - BORDER_ORDER.indexOf(b.mode);
    return base + (b.mode === 'near' ? Math.min(b.near, 9) / 10 : 0) + (b.faint || 0);
  }

  function assist(level, world, W, H, pad, maxScale, minScale) {
    var P = params(level), place = 0;
    if (P.zoom !== null && world) {
      var fit = minScale || fitBoxScale(world.fitBox, W, H, pad), sum = 0;
      world.targets.forEach(function (c) { sum += Math.log(zoomView(world, c, P.zoom, W, H, pad, maxScale, minScale).s / fit); });
      place = 1 + sum / world.targets.length;
    } else if (P.glow) {
      place = (P.glow.opacity * P.glow.duration) / (0.35 * 2500);
    }
    return { place: place, fixed: P.fixed, batch: P.batch, bias: P.bias, border: borderRank(P.border), icons: 1 / P.icons.surroundFrom };
  }

  return {
    MIN: MIN,
    MAX: MAX,
    N: N,
    FACE_K: FACE_K,
    NEAR_ALL: NEAR_ALL,
    FAINT: FAINT,
    ICON_PACE: ICON_PACE,
    ICON_BANDS: ICON_BANDS,
    EASY: EASY,
    easyParams: easyParams,
    REGIONS: REGIONS,
    REGION_OF: REGION_OF,
    LAND: LAND,
    clampLevel: clampLevel,
    zoomStage: zoomStage,
    params: params,
    makeOrder: makeOrder,
    trays: trays,
    regionBox: regionBox,
    regionOf: regionOf,
    hemiOf: hemiOf,
    hemiBox: hemiBox,
    zoomBoxes: zoomBoxes,
    fitBoxScale: fitBoxScale,
    zoomView: zoomView,
    nearIds: nearIds,
    borderRank: borderRank,
    assist: assist
  };
});
