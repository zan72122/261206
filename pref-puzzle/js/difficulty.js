/*
 * difficulty.js — 難易度（レベル1〜99、BRIEF3）。描画・DOM には触れない計算だけ。
 * ブラウザ（window.PrefLevel）と Node（require）の両方から使う。
 *
 * レベル1 はすべての易化を込めた最易。上がるごとに、次の順で易化を外していく（付録の配分）。
 *
 *   L1–25   自動ズーム   ピースを持つと、その県の地方 → 隣の地方まで → 東/西日本 と、
 *                        映す範囲を対数的に少しずつ広げる（L25 で東/西日本、L26 からズームなし）
 *   L26–40  ヒントの光   持つと、その県を含む東/西日本がほんのり光る。不透明度 0.35→0.05、
 *                        点灯 2.5秒→0.6秒（L41 から光なし）。ズームとは同時に使わない
 *   L41–50  並び         大きい県を最初のトレイにまとめる → 部分的に散らす → ランダム
 *   L51–62  数           トレイ 8個 → 7 → 6 → 5 → 4個（各3レベル）
 *   L63–75  顔ぶれ       大きい県から先に出やすい → 小さい県から先に出やすい
 *   L76–87  境界線       ふだんは非表示。持っている間だけ正解とその近くの県の境界線を表示（近くの県 6→3→1）
 *   L88–95  境界線       ふだんは非表示。持っている間だけ全体の境界線を表示
 *   L96–99  境界線       完全非表示
 *
 * お助けアイコン（BRIEF5）は独立したフェーズではなく、全レベルに付く。梯子は
 *   ズーム+アイコン → 光+アイコン → 選択肢（並び・数・顔ぶれ）+アイコン → 境界線+アイコン
 * になり、上の配分（どの易化をどのレベルで外すか）はそのまま。
 * 提示は自動（BRIEF5R）: ピースを持つかどうかに関係なく、ラウンドの始めからトレイの左端のピースから順に1ピースずつ、
 * 最後まで行ったら左端に戻って繰り返す。ペースはレベル帯と無関係の固定（1秒で1つ目、1.5秒ごと、形がそろったら2秒見せて次へ）。
 * レベル帯で変わるのは、近づきのアイコンの数と、4隅の囲みまで行くのがそのピースの何巡目からか（付録のレベル帯を維持）:
 *   L1–33  前半  近づき2つ → 毎回4隅を囲む
 *   L34–66 中盤  近づき5つ → 1巡目は囲みの一歩手前（近づきの最後）で止め、2巡目から4隅を囲む
 *   L67–99 後半  近づき6つ → 2巡目までは囲みの一歩手前で止め、3巡目から4隅を囲む
 * どこに出すか（遠い県 → 近い県 → 4隅）は hints.js、いつ・どのピースを出すかは game.js。
 *
 * やさしいモード（BRIEF8、2歳向け）はレベルとは別の独立モード（easyParams）。介助はレベル1と同じ最強側
 *（自動ズーム・トレイ8個・大きい県から・境界線あり・お助けアイコンは前半）に、強い吸着（通常の EASY.snap 倍の範囲で
 * はまる）と、ドラッグ中に正解の位置が近さに応じて光る介助（game.js）を足したもの。レベルの進み・保存には関わらない。
 *
 * 回答済みを隠す（BRIEF9）も独立したフェーズではなく、お助けアイコンと同じ型で全フェーズに付く:
 *   ズーム+隠す → 光+隠す → 選択肢+隠す → 境界線+隠す
 * はまった県のうち hide（0〜1）の割合を、まだの県と同じ灰色で描く（内部ではまったまま。判定・進行には関わらない）。
 * 率はフェーズごとにノコギリ型で上がり直す（HIDE_PHASES）: フェーズの最初のレベルで 0%、最後のレベルで 100%、
 * その間はフェーズ内の位置から線形（整数の % に四捨五入）。ズーム期 25段は約4%刻み、光の期 15段は約7%刻み、
 * 選択肢の期 35段は約3%刻み、境界線期 24段は約4%刻み。L99 は 100%（毎回47県すべてを見て探す）。
 * 隠す県の数は round(はまった数 × 率)、どの県かは次のピースを持つたびに選び直す（pickHidden、game.js が呼ぶ）。
 * フェーズが変わると率は 0% に戻るが、その分そのフェーズの主軸の介助が弱まっているので全体の難易度は上がっていく。
 * やさしいモードでは常に 0%。
 *
 * 外した易化は以後ずっと外したまま（どの軸も、レベルが上がって易しくなることはない。ただし上の「隠す」率だけは
 * 仕様どおりフェーズの境目で 0% に戻る）。
 * はまった県の境界線はどのレベルでも描く（はまった県とまだの県の境目は色の違いで元々見えているので、
 * 正解の手がかりにはならない。完成した地図はどのレベルでもいつもの見た目になる）。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PrefLevel = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var MIN = 1, MAX = 99;

  // 県の「大きさ・特徴的さ」の順位（付録。GeoJSON の実測面積順で、特徴の強さで青森を3位に繰り上げ）
  //   1北海道 2岩手 3青森 4福島 5長野 6新潟 7秋田 8岐阜 9山形 10鹿児島 11広島 12兵庫 13静岡 14宮崎 15熊本
  //   16宮城 17岡山 18高知 19島根 20栃木 21群馬 22大分 23茨城 24山口 25三重 26愛媛 27愛知 28千葉 29福岡
  //   30和歌山 31京都 32山梨 33富山 34石川 35福井 36徳島 37滋賀 38長崎 39埼玉 40奈良 41鳥取 42佐賀
  //   43神奈川 44沖縄 45東京 46香川 47大阪
  var RANK = [1, 3, 2, 7, 20, 15, 5, 21, 6, 46, 34, 28, 22, 45, 43, 4, 33, 39, 32, 9, 10, 44, 8, 35, 24, 38, 23,
    12, 40, 30, 26, 19, 16, 17, 18, 36, 25, 42, 11, 29, 31, 41, 14, 47, 13, 37, 27];

  // 自動ズームで映す「地方」。沖縄は九州と合わせると海ばかりの縦長の範囲になるので、沖縄だけで1つの地方にする。
  // next = 2段目に映す「隣の地方」（同じ東/西日本の中で選ぶので、地方 ⊂ 隣の地方まで ⊂ 東/西日本 になる）
  var REGIONS = {
    hokkaido: { half: 'east', next: 'tohoku', ids: [1] },
    tohoku: { half: 'east', next: 'kanto', ids: [2, 3, 4, 5, 6, 7] },
    kanto: { half: 'east', next: 'chubu', ids: [8, 9, 10, 11, 12, 13, 14] },
    chubu: { half: 'east', next: 'kanto', ids: [15, 16, 17, 18, 19, 20, 21, 22, 23] },
    kinki: { half: 'west', next: 'chugoku', ids: [24, 25, 26, 27, 28, 29, 30] },
    chugoku: { half: 'west', next: 'shikoku', ids: [31, 32, 33, 34, 35] },
    shikoku: { half: 'west', next: 'chugoku', ids: [36, 37, 38, 39] },
    kyushu: { half: 'west', next: 'chugoku', ids: [40, 41, 42, 43, 44, 45, 46] },
    okinawa: { half: 'west', next: 'kyushu', ids: [47] }
  };
  var REGION_OF = {};
  Object.keys(REGIONS).forEach(function (k) { REGIONS[k].ids.forEach(function (id) { REGION_OF[id] = k; }); });
  function halfIds(half) {
    var ids = [];
    Object.keys(REGIONS).forEach(function (k) { if (REGIONS[k].half === half) ids = ids.concat(REGIONS[k].ids); });
    return ids.sort(function (a, b) { return a - b; });
  }
  var HALVES = { east: halfIds('east'), west: halfIds('west') };

  var FACE_K = 3;     // 顔ぶれの重みの強さ（いちばん大きい県といちばん小さい県の出やすさの比 = e^3 ≈ 20倍）
  var BORDER_ORDER = ['always', 'near', 'held', 'none'];

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }

  function clampLevel(n) {
    n = Math.round(Number(n));
    return isFinite(n) ? clamp(n, MIN, MAX) : MIN;
  }

  /*
   * レベル L の各易化の強さ。
   *   zoom   : null = ズームなし。数値 0〜1 = 映す範囲（0 = 地方だけ、0.5 = 隣の地方まで、1 = 東/西日本）
   *   glow   : null = 光なし。{ opacity, duration[ms] }
   *   group  : 最初のトレイにまとめる大きい県の割合（1 = トレイ全部、0 = まとめない）
   *   grouped: 最初のトレイに必ず入れる大きい県の数（順位の上から）
   *   batch  : トレイに一度に出す数
   *   bias   : 顔ぶれ。+1 = 大きい県から出やすい、0 = 偏りなし、-1 = 小さい県から出やすい
   *   border : { mode: 'always' | 'near' | 'held' | 'none', near: 正解のほかに線を描く近くの県の数 }
   *   hide   : はまった県のうち灰色に戻して見せない割合 0〜1（BRIEF9、0.01 刻み）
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
    p.icons = iconBand(L);
    p.hide = hideRate(L);
    return p;
  }

  /*
   * 回答済みを隠す（BRIEF9）。各フェーズの中でレベルが進むにつれて 0% → 100%（ノコギリ型）。
   * phase: どの介助のフェーズか（level.js の表の色分けと同じ4つ）
   */
  var HIDE_PHASES = [
    { phase: 'zoom', from: 1, to: 25 },
    { phase: 'glow', from: 26, to: 40 },
    { phase: 'choice', from: 41, to: 75 },
    { phase: 'border', from: 76, to: 99 }
  ];
  function hidePhase(level) {
    var L = clampLevel(level);
    for (var i = 0; i < HIDE_PHASES.length; i++) if (L <= HIDE_PHASES[i].to) return HIDE_PHASES[i];
    return HIDE_PHASES[HIDE_PHASES.length - 1];
  }
  function hideRate(level) {
    var L = clampLevel(level), ph = hidePhase(L);
    return Math.round((100 * (L - ph.from)) / (ph.to - ph.from)) / 100;
  }
  // はまった数 n のうち隠す数（四捨五入）
  function hideCount(n, rate) { return Math.max(0, Math.min(n, Math.round(n * (rate || 0) + 1e-9))); }
  // はまった県 ids から、隠す県を無作為に選ぶ（毎回選び直す。ids は変えない）
  function pickHidden(ids, rate, rnd) {
    rnd = rnd || Math.random;
    var a = ids.slice(), k = hideCount(a.length, rate);
    for (var i = 0; i < k; i++) {
      var j = i + Math.floor(rnd() * (a.length - i));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a.slice(0, k);
  }

  /*
   * お助けアイコン（BRIEF5 → BRIEF5R の自動提示）。どのフェーズにも付く（ズームや光とも同時に効く）。
   * ペースはレベル帯と無関係の固定（ICON_PACE、むぎ設計の「速い固定ペース」）。1ピース分の提示を始めてから
   *   start: 1つ目のアイコンを出すまで[ms]   step: 次のアイコンまで[ms]
   *   hold : 最後のアイコン（囲みまで行くときは4隅の最後）を出してから、消して次のピースへ移るまで[ms]
   * レベル帯（付録の区切り）で変わるのは
   *   approach    : 4隅より前に出す「近づき」のアイコンの数（遠い県 → 近い県）
   *   surroundFrom: そのピースの何巡目の提示から4隅の囲みまで行くか（それより前は近づきの最後 = 囲みの一歩手前で止める）
   *   → 1ピース分の長さ: 前半 1 + 5×1.5 + 2 = 10.5秒（4隅が4つの県）／中盤 1巡目 9秒・2巡目から 15秒／
   *     後半 2巡目まで 10.5秒・3巡目から 16.5秒
   */
  var ICON_PACE = { start: 1000, step: 1500, hold: 2000 };
  var ICON_BANDS = [
    { band: 'early', to: 33, approach: 2, surroundFrom: 1 },
    { band: 'mid', to: 66, approach: 5, surroundFrom: 2 },
    { band: 'late', to: 99, approach: 6, surroundFrom: 3 }
  ];
  function iconBand(L) {
    for (var i = 0; i < ICON_BANDS.length; i++) {
      var b = ICON_BANDS[i];
      if (L <= b.to) {
        return { band: b.band, approach: b.approach, surroundFrom: b.surroundFrom, start: ICON_PACE.start, step: ICON_PACE.step, hold: ICON_PACE.hold };
      }
    }
    return null;
  }

  /*
   * やさしいモード（BRIEF8）。レベル1〜99 とは別の独立モードで、レベルの進み・保存には関わらない。
   *   base : 介助の元にするレベル（最強側 = レベル1。自動ズームあり・トレイ8個・大きい県から・境界線あり・アイコンは前半）
   *   snap : 吸着の範囲を通常（geo.js の snapTolerance）の何倍にするか（BRIEF8 の目安 2.5〜3倍）
   * 出題順も base のレベルで作る（makeOrder(EASY.base)）。
   */
  var EASY = { base: MIN, snap: 2.75 };
  function easyParams() {
    var p = params(EASY.base);
    p.easy = true;
    p.snap = EASY.snap;
    p.hide = 0; // 回答済みは隠さない（BRIEF9: 最も易しい側に固定）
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
   * 全47県の出題順。
   *   顔ぶれ: 大きさの順位で重みをつけた無作為順（重み w = exp(-bias·K·(x − 0.5))、x = 順位 0〜1）。
   *           重み付きの「早い者勝ち」（各県 Exp(w) の乱数が小さい順）で並べる。
   *   並び  : 順位の上から grouped 県を必ず最初のトレイに入れる（残りの枠は顔ぶれの順で埋める）。
   *   トレイの中の左右の位置は、トレイごとに無作為に入れ替える。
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
  function boxOf(world, ids) { return unionBox(ids.map(function (id) { return world.byId[id].coreBox; })); }

  // 県 id のズームの3段階: [地方, 隣の地方まで, 東/西日本]（入れ子になっている）
  function zoomBoxes(world, id) {
    var r = REGIONS[REGION_OF[id]];
    var k0 = boxOf(world, r.ids);
    var k1 = unionBox([k0, boxOf(world, REGIONS[r.next].ids)]);
    var k2 = boxOf(world, HALVES[r.half]);
    return [k0, k1, k2];
  }

  function fitBoxScale(b, W, H, pad) {
    return Math.min((W - 2 * pad) / (b[2] - b[0]), (H - 2 * pad) / (b[3] - b[1]));
  }
  function lerpBox(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3], b[3], t)]; }

  /*
   * ズームしたときの表示（地図領域 W×H に対する倍率 s と中心 c）。u = params().zoom（0〜1）。
   * 0→0.5 で「地方」から「隣の地方まで」、0.5→1 で「東/西日本」まで、倍率が等比で（＝1段ごとに同じ割合で）
   * 下がるように範囲を広げる。範囲は入れ子なので、どの段階でも県の地方は画面に入っている。
   */
  function zoomView(world, id, u, W, H, pad, maxScale) {
    var K = zoomBoxes(world, id);
    u = clamp(u, 0, 1);
    var A = u <= 0.5 ? K[0] : K[1], B = u <= 0.5 ? K[1] : K[2], v = u <= 0.5 ? u / 0.5 : (u - 0.5) / 0.5;
    var sA = fitBoxScale(A, W, H, pad), sB = fitBoxScale(B, W, H, pad);
    var s = sA * Math.pow(sB / sA, v);
    // 倍率 s で収まる、A から B へ広げた途中の範囲（倍率は広げるほど下がるので二分探索）
    var lo = 0, hi = 1;
    for (var i = 0; i < 40; i++) {
      var mid = (lo + hi) / 2;
      if (fitBoxScale(lerpBox(A, B, mid), W, H, pad) > s) lo = mid; else hi = mid;
    }
    var box = lerpBox(A, B, hi);
    if (maxScale && s > maxScale) s = maxScale;
    return { s: s, c: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], box: box };
  }

  // ---------- ヒントの光・境界線 ----------
  function halfOf(id) { return REGIONS[REGION_OF[id]].half; }

  // 正解の近くの県（境界を接している県を、中心が近い順に。足りなければ境界が近い順）
  var nearCache = {};
  function nearIds(world, id, k) {
    if (!nearCache[id]) {
      var p = world.byId[id];
      var pts = [];
      p.parts.forEach(function (pt) { pt.rings.forEach(function (r) { for (var i = 0; i < r.length; i += 2) pts.push(r[i], r[i + 1]); }); });
      var rows = world.prefs.filter(function (q) { return q.id !== id; }).map(function (q) {
        var bg = Math.max(0, p.box[0] - q.box[2], q.box[0] - p.box[2], p.box[1] - q.box[3], q.box[1] - p.box[3]);
        var gap = bg;
        if (bg < 0.3) {
          var best = Infinity;
          q.parts.forEach(function (pt) {
            if (Math.max(0, p.box[0] - pt.box[2], pt.box[0] - p.box[2], p.box[1] - pt.box[3], pt.box[1] - p.box[3]) > Math.sqrt(best)) return;
            pt.rings.forEach(function (r) {
              for (var i = 0; i < r.length; i += 2) {
                for (var j = 0; j < pts.length; j += 2) {
                  var dx = r[i] - pts[j], dy = r[i + 1] - pts[j + 1], d = dx * dx + dy * dy;
                  if (d < best) best = d;
                }
              }
            });
          });
          gap = Math.sqrt(best);
        }
        var cd = Math.hypot(q.center[0] - p.center[0], q.center[1] - p.center[1]);
        return { id: q.id, touch: gap < 0.02, gap: gap, cd: cd };
      });
      rows.sort(function (a, b) {
        if (a.touch !== b.touch) return a.touch ? -1 : 1;
        return a.touch ? a.cd - b.cd : a.gap - b.gap;
      });
      nearCache[id] = rows.map(function (r) { return r.id; });
    }
    return nearCache[id].slice(0, k);
  }

  // ---------- 検証用: 易化の強さを「強いほど大きい」数値にして、レベルに対して増えないことを確かめる ----------
  //   iconSurround: お助けアイコンの4隅の囲みに行くのが何巡目からかの逆数（早いほど大きい。ペースはどのレベルも同じ）
  //   place: 場所の介助。ズーム期は 1 + (全体表示に対する倍率の対数の平均)、光の期は 0〜1（不透明度×点灯時間を
  //          L26 で 1 とする）、どちらもなければ 0。ズームの最後（L25）は東/西日本が拡大されて映り、
  //          光の最初（L26）は拡大なしで東/西日本が光るだけなので、L25 ≥ 1 > L26 になる。
  function assist(level, world, W, H, pad, maxScale) {
    var P = params(level), place = 0;
    if (P.zoom !== null && world) {
      var fit = fitBoxScale(world.fitBox, W, H, pad);
      var sum = 0;
      world.prefs.forEach(function (p) { sum += Math.log(zoomView(world, p.id, P.zoom, W, H, pad, maxScale).s / fit); });
      place = 1 + sum / world.prefs.length;
    } else if (P.glow) {
      place = (P.glow.opacity * P.glow.duration) / (0.35 * 2500);
    }
    var ic = P.icons;
    return {
      place: place,
      grouped: P.grouped,
      batch: P.batch,
      bias: P.bias,
      border: BORDER_ORDER.length - BORDER_ORDER.indexOf(P.border.mode) + P.border.near / 10,
      // お助けアイコン: 4隅の囲みに早い巡から行くほど強い
      iconSurround: 1 / ic.surroundFrom
    };
  }

  return {
    MIN: MIN,
    MAX: MAX,
    RANK: RANK,
    REGIONS: REGIONS,
    REGION_OF: REGION_OF,
    HALVES: HALVES,
    FACE_K: FACE_K,
    ICON_BANDS: ICON_BANDS,
    ICON_PACE: ICON_PACE,
    clampLevel: clampLevel,
    params: params,
    HIDE_PHASES: HIDE_PHASES,
    hidePhase: hidePhase,
    hideRate: hideRate,
    hideCount: hideCount,
    pickHidden: pickHidden,
    EASY: EASY,
    easyParams: easyParams,
    makeOrder: makeOrder,
    zoomBoxes: zoomBoxes,
    zoomView: zoomView,
    halfOf: halfOf,
    nearIds: nearIds,
    assist: assist
  };
});
