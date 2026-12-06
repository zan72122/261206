/*
 * game.js — 世界・有名40か国 型あわせ本体。
 *
 * 難易度（BRIEF3。レベル1〜99）: 各レベルの易化の強さ・出題順・地域区分は difficulty.js（WorldLevel）、
 * レベルの数字ボタンと選ぶ画面は level.js。ここでは、回（40か国を通した1回のプレイ）の始めにそのレベルの値を決め
 * （回の途中で軸の値は変えない）、次の易化を実際に効かせる:
 *   自動ズーム（L1–25）… ピースを持つと、その国の地域（レベルが上がるほど広い範囲）が映るように寄る。
 *     はめた／トレイに戻した／違う所で離したら、持つ前の表示（パン・拡大）に戻す。戻る途中や寄った状態で
 *     地図を自分でパン・ピンチ・ホイールしたら、その回の自動ズームと復元はやめる（子どもの操作を奪わない）
 *   ヒントの光（L26–40）… 持つと、その国のある半球（東/西）がほんのり光る（BRIEF.md の「ヒント表示はしない」を
 *     レベル制の範囲で上書き。半球単位の弱い光だけで、正解の場所そのものは示さない）
 *   トレイ（L41–75）… 一度に出す数（8〜4）と出題順（BRIEF.md の固定順 → ランダム → 小さい国から）。
 *     L1–40 の出題順は BRIEF.md の固定順そのもの（トレイ内も左からこの順）
 *   境界線（L76–99）… 国境を隠し、持っている間だけ周辺／全体を出す。海岸線・日本・はまった国の輪郭は常に描く
 * レベルは localStorage に保存し、40か国はめたら（完成）1つ上げる（99 は 99 のまま）。
 *
 * 音声（BRIEF2。BRIEF.md の「音なし」を上書き）は voice.js（WorldVoice）が鳴らす。ここからは場面を知らせるだけ:
 *   ドラッグを始めたとき（startDrag）… その国の hold / はまったとき（finishPlace）… カチッ（BRIEF7）→ その国の placed
 *   （placed はカチッが鳴り終わってから。最後の国もカチッは鳴らす） /
 *   地図の違う場所で離したとき（release）… 励まし（トレイの上に戻しただけ・中断のときは鳴らさない） /
 *   完成（紙吹雪が出るのと同時、stepConfetti）… 完成の音。最後の国は placed の代わりに完成の音
 *   （placed を鳴らしても 0.3秒後の完成の音で打ち切られるため） /
 *   タップしたとき（release）… その国の音フック（BRIEF4。hold とは別系統の素材 hooks/）。
 *   音声が読み込めない・voice.js が無いときも、遊びは何も変わらない。
 *
 * タップとドラッグ（BRIEF4。都道府県版 pref-puzzle と同じ方式）: トレイのピースは触ったらすぐ指に付いて浮き、
 *   国名のひらがなも出る（見た目は今まで通り）。指が TAP_SLOP 以上動いたらドラッグの始まりで、国名ボイス（hold）と
 *   難易度の介助（自動ズーム・ヒントの光・持っている間の国境）を始める。動かさずに離したらタップで、ピースはトレイに戻り、
 *   その国の音フックを鳴らす（はめる判定・励まし・介助はしない）。はまったときは今まで通り placed だけで、音フックは鳴らさない。
 *
 * お助けアイコン（BRIEF5 世界版・BRIEF5R の自動提示。全レベル共通で、ズーム・光とも同時に効く）:
 *   回の始めから自動で、トレイの左端のピースから1つずつ「正解の国のまわりの国に、その国自身のアイコン
 *   （hint_icons/icon_{order2桁}.svg）」を出していく。1秒で1つ目、1.5秒ごとに1つ、最後から2秒で消して右隣のピースへ
 *   （右端の次は左端）。出す順は 遠い国（輪1）→ 近い国（輪5）→ 4隅の囲み（輪6）で、囲みまで行くのは前半は毎回・
 *   中盤はそのピースの2巡目から・後半は3巡目から（difficulty.js の params().icons）。ピースを持っても止めず切り替えない。
 *   提示中のピースがはまったら打ち切って次へ、トレイを配り直したら左端から数え直す。どこに・どの順に出すかは hints.js
 *   （WorldHints）。正解の国・日本（土台）には出さない。音声の ON/OFF とは無関係。固定UIは増やさない。
 *
 * はまる感触（BRIEF7 世界版。都道府県版 pref-puzzle の BRIEF7 と同じ流れ。全レベル共通）:
 *   離すと正解位置へだんだん速く吸い込まれ（SNAP_MS）、ピース全体が少し小さく沈みながら、浮いていた影が消える。
 *   はまった瞬間（finishPlace）に、カチッ（voice.js。placed の声はカチッが鳴り終わってから）・一瞬の光（FLASH_MS: 国全体がぱっと
 *   白く光り、ふちの光が外へ広がって消える）・沈んだピースが元の大きさへ戻る動き（SETTLE_MS）を同じフレームで始める。
 *   ひらがな・placed・お助けアイコンの打ち切り・自動ズームの戻りなど、ほかのはまったときの動作は今まで通り同じ瞬間に動く。
 *   世界版の差分: 複数ポリゴンの国は、全ポリゴンが1つのピースとして同じ割合・同じ時刻で沈んで戻り、光も全ポリゴンに同時に出す。
 *   最低サイズ化で拡大した国は、拡大後の表示の形のまま（地図の型と同じ mag）。沈む大きさは SINK（0.9 倍）までで、大きい国は
 *   輪郭が SINK_PX より内側へ動かない程度にとどめる（ロシアを 0.9 倍にすると、ふちが数十px も動くため）。地図の反対の端に
 *   分かれた部分（チュクチ等）は、本体と同じ割合で、その部分の中心を基準に沈む（本体の中心を基準にすると、地図の端から端まで
 *   離れている分だけ大きくずれて見えるため）。音声 OFF の間はカチッだけ鳴らない（動きと光はそのまま）。
 *
 * やさしいモード（BRIEF8 世界版、2歳向け。都道府県版 pref-puzzle の BRIEF8 と同じ流れ）: レベル1〜99 とは別の独立モード
 *   （ON/OFF は level.js の Lv ボタンの長押し、localStorage の world-puzzle-easy に保存）。モード中は今のレベルに関わらず、
 *   介助をレベル1（BRIEF3 の L1 設定そのまま。difficulty.js の easyParams）にする: 自動ズームは国の地域の範囲・トレイ8個・
 *   BRIEF.md の固定順・境界線は常時・お助けアイコンは前半帯・ヒントの光（半球）なし。そこに
 *   強い吸着（通常の約2.75倍の範囲で、近くで離せばはまる。トレイに少しかかって離しても範囲内ならはまる）と、
 *   正解の光（ドラッグ中のピースが正解の位置に近づくほど、その位置が黄色く強く光る。はまる範囲に入るといちばん強く、ゆっくり脈打つ）を足す。
 *   光と吸着は、最低サイズ化した国は拡大後の表示の形・大きさが基準（通常の吸着と同じ）。光は国の全ポリゴン（±180度で反対の端に
 *   分かれた部分も）に出し、ロシアのような大きい国もそのまま全体を光らせる。音声・ひらがな・お助けアイコンは通常通り。
 *   やさしいモードで遊んだ回（途中で ON にした回も）は、完成してもレベルを上げず、保存してあるレベルも変えない。
 *   1か国もはめていない・完成した後に切り替えたら、その場で新しい回を（保存してあるレベルのまま）始める。途中で切り替えたら、
 *   はめた国といま出ているトレイはそのままで、介助（ズーム・境界線・アイコン・吸着・正解の光）を切り替え、まだ配っていない国の並びと
 *   トレイの数は、次に配るトレイから切り替えた側（ON = 固定順・8個、OFF = 元のレベル）にする。
 *
 * 描画は Canvas 4層:
 *   #map  … 地図（土台はグレー、日本と、はまった国は緑）。画面より一回り大きく描いておき、
 *            パン・ピンチ中は描き直さずに CSS transform（GPU合成）で動かす。
 *            指を止めた／離したとき、ずれが大きくなったとき、国がはまったときだけ描き直す。
 *   #hint … お助けアイコン（地図の部分だけの大きさ。地図と一緒に動く）。アイコンがある間だけ、表示・出ているアイコンが
 *            変わったときに描き直す。SVG のアイコンは file:// で開くと Canvas を「汚染」する（画素を読めなくなる）ので、
 *            #map・#fx（検証で画素を読む）とは別のキャンバスに描く
 *   #tray … 下部トレイ（レベルに応じて8〜4か国ずつ横並び）。配り直し・出し入れのときだけ描き直す
 *   #fx   … 持っているピース、はまった直後の沈んで戻るピースと一瞬の光（BRIEF7）、ヒントの光、やさしいモードの正解の光（BRIEF8）、
 *            紙吹雪。前回描いた範囲だけ消して描く
 * 形状・最低サイズ化・吸着判定は geo.js（WorldGeo）、国名のひらがな帯は kana.js（WorldKana）。
 *
 * 地図の重ね順（最低サイズ化で拡大した国が隣国に重なるため）:
 *   1. 対象外の国（グレー）
 *   2. まだはまっていない、最低サイズ化で拡大した対象国（グレー）… 対象外の国と海の上では拡大した型が見える
 *   3. 実寸の対象国（グレー／はまったら緑）と日本（最初から置いてある土台。緑）… 拡大した小さい国の型より手前。
 *      出題中の国の型も、はめた国も、拡大した小さい国に欠けて見えることはない
 *   4. はまった、最低サイズ化で拡大した対象国（緑）… ピースは土台より手前（隣国に重なってよい。BRIEF 仕様9）
 *   土台の見た目が変わるのは、はまった国が緑になる（拡大した国は手前に出る）ときと、境界線の段階（BRIEF3）で
 *   持っている間だけ国境を出すときだけ。
 *   どの層も国ごとに塗ってから国境線を引く。持っているピースは #fx に描くので常に地図より手前。
 *   境界線を隠す段階では、同じ層の中で 陸地 → 継ぎ目埋め（陸地の色） → 海岸線 → はまった国の緑 → 輪郭を描く国の線 の順
 *   （海岸線と国境の切り分けは geo.js の splitBorders。拡大した国の海岸線は拡大した形で描く）。
 *
 * トレイとピースの大きさ（BRIEF 仕様8）:
 *   トレイでは各ピースを主要部が枠に収まる同じ基準の大きさ（均一表示）で描く。持って地図へ近づくほど
 *   （指がトレイの上端から APPROACH だけ上に来るまでの距離に応じて）、その国の地図上の実寸
 *   （最低サイズ化した国は拡大後の大きさ）へ滑らかに拡大／縮小する。トレイへ戻すと均一表示に戻る。
 *   ±180度で地図の反対の端に分かれた小さなポリゴン（ロシアのチュクチ等）は、トレイでは描かず、
 *   地図の実寸に近づくにつれて現れる（持っている間も、はまるときも一体で動く）。
 */
(function () {
  'use strict';

  var Geo = window.WorldGeo;
  var Lv = window.WorldLevel;
  var Hints = window.WorldHints || null; // お助けアイコン（hints.js）。読み込まれていなければアイコンなしで遊べる

  // 国名のひらがな表示（kana.js）。読み込まれていなくても、例外が起きてもゲームは止めない
  function kana(kind, arg) {
    var K = window.WorldKana;
    if (!K || typeof K[kind] !== 'function') return;
    try { K[kind](arg); } catch (_) { /* 表示なしで続行 */ }
  }

  // 音声（voice.js / BRIEF2・音フックは BRIEF4）。読み込まれていなくても、例外が起きてもゲームは止めない
  function voice(kind, arg, arg2) {
    var V = window.WorldVoice;
    if (!V || typeof V[kind] !== 'function') return;
    try { V[kind](arg, arg2); } catch (_) { /* 無音で続行 */ }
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

  var JAPAN_PRESET = true;   // 日本は最初から置いてある土台（はまった国と同じ緑で描く）
  // トレイに一度に出す数はレベルで決まる（BRIEF3: L1 は 8 = 40÷5 → 4 = 40÷10。game.batchSize）
  var LEVEL_KEY = 'world-puzzle-level';
  var EASY_KEY = 'world-puzzle-easy'; // やさしいモード（BRIEF8）の ON/OFF（'1' / '0'）。レベルの保存（LEVEL_KEY）とは別
  // やさしいモードの「正解の光」（都道府県版と同じ値）: ドラッグ中のピースの中心と正解の位置の距離 d（画面上）で強さを決める。
  //   d ≥ r0 で光なし → 近づくほど強く → d ≤ r1（離せばはまる範囲）でいちばん強く、ゆっくり脈打つ
  //   r1 = やさしいモードの吸着の範囲、r0 = max(r1 × far, 地図の短辺 × farMin)
  var EASY_GLOW = { far: 3, farMin: 0.3, fill: 0.8, line: [2, 7], pulseMs: 700, color: '#ffd84d', edge: '#ff9f1a' };
  var ZOOM_IN_MS = 380, ZOOM_BACK_MS = 450;  // 自動ズームで寄る／元の表示へ戻る時間
  var GLOW_COLOR = '#fff7cc', GLOW_IN_MS = 150, GLOW_OUT_MS = 150;
  var GLOW_Y = [Geo.project(0, Geo.LAT_CLIP)[1], Geo.project(0, -Geo.LAT_CLIP)[1]]; // 半球の光の上端・下端（緯度 ±80度）
  var GAP_PX = 1.5, GAP_W = 0.15; // 国境を隠すとき、隣り合う国の継ぎ目とすき間を陸地の色で埋める線の太さ[px]・[投影単位]
  var MAX_DPR = 2;
  var MAX_CANVAS_PX = 16e6;  // iOS Safari の Canvas 1枚あたりの上限（約1677万px）より少し小さく
  var TOUCH_LIFT = 28;       // 指で持つときはピースを少し上に浮かせ、指で隠れないようにする[px]
  var TAP_SLOP = { mouse: 5, other: 10 }; // 触った所からこれ以上動いたらドラッグ、動かさずに離したらタップ（BRIEF4。都道府県版と同じ）[px]
  var TRAY_POP = 1.06;       // トレイで持ち上げたときに少しふくらませる
  var HELD_LIFT = 6;         // 持っているピースの影のずれ[px]（浮いて見える）
  var LIFT_MS = 140, SNAP_MS = 170, RETURN_MS = 280;
  // はまる感触（BRIEF7）: 離すと正解位置へ吸い込まれ（SNAP_MS、だんだん速く・少し小さく沈みながら影が消える）、
  // はまった瞬間にカチッ（voice.js）と光（FLASH_MS）。沈んだピースは SETTLE_MS で元の大きさへ戻り、地図の国に溶け込む
  var SINK = 0.9;            // 吸い込まれて沈んだときの大きさの下限（正解の大きさに対する比。小さい国はここまで沈む）
  var SINK_PX = 12;          // 沈むときに輪郭が内側へ動く上限[px]（大きい国はこれで沈む比が決まる。sinkOf）
  var SETTLE_MS = 260;       // 沈んだピースが元の大きさへ戻る時間
  var FLASH_MS = 380;        // 一瞬の光（国全体が白く光り、ふちの光が少し外へ広がって消える）
  var FLASH_FILL = 0.85, FLASH_RING = 0.9, FLASH_RING_PX = [3, 12]; // 光の強さ（はまった瞬間）とふちの光の太さ[px]
  var RECESS_ALPHA = 0.3, SINK_DARK = 0.18; // 沈んだところの暗さ（正解の国のくぼみ／ピース）
  var POP_MS = 340, POP_STAGGER = 70, DEAL_DELAY = 260;
  var ZOOM_MIN = 1, ZOOM_MAX = 10; // 全体表示の倍率に対する比
  var OVERSCAN = 0.18;       // 地図を画面外にも描いておく幅（画面の長辺に対する比）
  var REST_MS = 120;         // 操作がこの時間止まったら地図をくっきり描き直す
  var STALE_MS = 100;        // 操作中に描き直すときの最短間隔
  var STALE_K = [0.8, 1.3];  // 描いたときとの拡大率の比がこの範囲を外れたら描き直す
  // パン・ピンチの途中で描き直すときは、解像度を下げて（1 CSS px = 1 画素）軽く描く。指を止めたらくっきり描き直す
  var HINT_IN_MS = 260, HINT_OUT_MS = 180; // お助けアイコンがふくらんで出る時間・消える時間

  var stage = document.getElementById('stage');
  var mapCanvas = document.getElementById('map');
  var hintCanvas = document.getElementById('hint');
  var trayCanvas = document.getElementById('tray');
  var fxCanvas = document.getElementById('fx');
  var probe = document.getElementById('safe-probe');
  var mctx = mapCanvas.getContext('2d');
  var hctx = hintCanvas ? hintCanvas.getContext('2d') : null;
  var tctx = trayCanvas.getContext('2d');
  var fctx = fxCanvas.getContext('2d');

  var world = null;
  var L = { W: 0, H: 0, dpr: 1, M: 0, mapH: 0, trayTop: 0, trayH: 0, lineH: 6, barH: 12, bodyTop: 0, bodyH: 0, approach: 160 };
  var view = { s: 1, tx: 0, ty: 0, fitS: 0 };
  var mapR = { s: 0, tx: 0, ty: 0, q: 1, at: 0, transform: '' }; // 地図キャンバスを描いたときの view と解像度（q = 1 でくっきり）
  // easyRound: この回でやさしいモード（BRIEF8）を使った（途中で ON にした回も。完成してもレベルを上げない）
  var game = { order: [], next: 0, batch: [], batchSize: 4, placed: 0, done: false, dealAt: 0, dealt: [], easyRound: false };
  // 難易度: round = 今の回のレベル、pending = 途中で「続ける」を選んで予約した次の回のレベル、
  // saved = 保存してある（次に開いたときに始める）レベル、P = いまの各易化の強さ（WorldLevel.params。やさしいモード中は easyParams）
  var lv = { round: 1, pending: null, saved: 1, P: null };
  var easy = false;      // やさしいモード（BRIEF8）。lv.round / saved はそのまま（レベルとは別）
  var easyGlow = null;   // やさしいモードの正解の光: 最後に描いた状態 { order, d, r0, r1, k, ready, alpha }（検証用にも読む）
  var easyProbe = null;  // 検証用: 正解の光を塗った直後（持っているピースを重ねる前）に #fx の画素を読む点と横1列（debug.traceEasyGlow。ふだんは null で読まない）
  var levelListeners = [];
  var zoomHome = null;   // 自動ズームする前の表示（選択が終わったらここへ戻す）
  var glow = null;       // ヒントの光
  var glowTrace = null;  // 検証用: 最後に点けたヒントの光の記録（強さ・点灯時間と、描いたフレームごとの経過時間・不透明度・範囲）
  var glowProbe = null;  // 検証用: 光を塗った直後に #fx の不透明度を読む画面の点（debug.traceGlow で指定。ふだんは null で読まない）
  var selBorders = null; // 持っている間だけ国境を描く国（{ all: true } または { ids: { ISO: true } }）
  var bordersReady = false;
  var active = null;     // 持っている／動いているピース
  var viewAnim = null;   // 表示の動き（自動ズームで寄る・戻る、完成時に全体表示へ戻す）
  var flashes = [];      // はまった瞬間の光（BRIEF7）
  var settles = [];      // はまった直後、沈んだところから元の大きさへ戻っているピース（BRIEF7）
  var snapCount = 0;     // 検証用: この回で、はまる感触（戻り・光）を出した回数
  var snapTrace = null;  // 検証用: 最後にはまったピースの、離してから光が消えるまでの記録（描いたフレームごと。debug.snapTrace で読む）
  var snapProbe = null;  // 検証用: 戻り・光を描いた直後に #fx の画素を読む点と横1列（debug.traceSnap で指定。ふだんは null で読まない）
  var confetti = null;
  var confettiCount = 0; // 検証用: 紙吹雪を出した回数
  var confettiAt = 0;    // 検証用: 紙吹雪が出はじめた時刻（完成の音を頼んだ時刻）
  var dirty = { map: true, tray: true, fx: true };
  var mapForce = false;  // はまった国が増えた（重ね順が変わる）ので地図を描き直す
  var fxPrev = null;     // 前フレームに #fx へ描いた範囲
  var pointers = new Map(); // 地図を動かしている指/マウス
  var gesture = null;
  var lastInputAt = 0;
  var lastPointerType = '';
  var raf = 0;
  // お助けアイコン（BRIEF5・BRIEF5R）
  var hintReady = false;  // hints.js の下ごしらえができた（できなければアイコンなしで遊ぶ）
  var hint = null;        // いま提示しているピース { t0, end, order, pass, cfg, list: [出すアイコン], until, surround }
  var hintOld = null;     // 消えている途中の、前のピースの提示
  var auto = null;        // 自動提示の進み { pos: 次に見るトレイの位置, nextAt: 次のピースを始める時刻 }
  var hintPass = {};      // 国 order → この回で何巡目まで提示したか
  var hintsOn = true;     // 検証用: 自動提示を止められる
  var hintTimer = 0, hintDue = Infinity; // 次のアイコン・次のピースの時刻に描き直すためのタイマー
  var hintAnim = false;   // アイコンがふくらんでいる／消えている途中
  var hintImg = {};       // 国 order → { img, ok, bad, bmp: {大きさ: 描いておいた canvas} }
  var hintPlans = {};     // 'order@全体表示の倍率' → hints.js の plan()（置き場所は全体表示の倍率で決まる）
  var hintSig = '!';      // 最後に #hint を描いたときの状態（変わったときだけ描き直す。'!' = 次のフレームで必ず描き直す）
  var hintDrawn = 0;      // 検証用: 最後に #hint に描いたアイコンの数
  var hintLog = [];       // 検証用: 自動提示の出来事の記録（時刻の実測用。遊びには使わない。debug.hintLog() で読む）
  var hintLogKey = '';    // 検証用: 最後に記録した「描いた提示とアイコンの数」

  var resolveReady;
  var ready = new Promise(function (r) { resolveReady = r; });

  // ---------- utils ----------
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
  function easeInOutCubic(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function easeOutBack(t) { var c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
  function smoothstep(t) { return t * t * (3 - 2 * t); }
  function easeSuck(t) { return 0.3 * t + 0.7 * t * t; } // だんだん速く（吸い込まれる。BRIEF7）
  function now() { return performance.now(); }
  function toScreen(x, y) { return [x * view.s + view.tx, y * view.s + view.ty]; }
  function toWorld(sx, sy) { return [(sx - view.tx) / view.s, (sy - view.ty) / view.s]; }
  function toWorldWith(v, sx, sy) { return [(sx - v.tx) / v.s, (sy - v.ty) / v.s]; }

  function toPath(parts) {
    if (!parts.length) return null;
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
    var g = Geo.layoutFor(W, H, readSafeBottom());
    Object.keys(g).forEach(function (k) { L[k] = g[k]; });
    L.dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR, Math.sqrt(MAX_CANVAS_PX / (W * H)));
    // 指がトレイの上端からこれだけ上に来たら、ピースは地図の実寸になる
    // （全体表示で最も下にある正解位置＝ニュージーランドより下で実寸に届くように、地図の高さの 12%）
    L.approach = Math.round(clamp(L.mapH * 0.12, 60, 130));
    L.M = Math.round(Math.max(W, L.mapH) * OVERSCAN);
    while (L.M > 0 && (W + 2 * L.M) * (L.mapH + 2 * L.M) * L.dpr * L.dpr > MAX_CANVAS_PX) L.M = Math.floor(L.M * 0.8);
    // 地図は四方に M だけはみ出して描く（下側はトレイの裏に隠れる）
    sizeCanvas(mapCanvas, -L.M, -L.M, W + 2 * L.M, L.mapH + 2 * L.M);
    if (hintCanvas) sizeCanvas(hintCanvas, 0, 0, W, L.mapH); // お助けアイコンは地図の部分だけ（トレイの上には出さない）
    sizeCanvas(trayCanvas, 0, L.mapH, W, L.trayH);
    sizeCanvas(fxCanvas, 0, 0, W, H);
    mapR.s = 0; // 描き直しが必要
    hintSig = '!';
    fxPrev = null;
    layoutSlots();
    dirty.map = dirty.tray = dirty.fx = true;
  }

  // トレイの枠（レベルで決まる数。最後のトレイが少ないときは同じ幅の枠を中央に寄せる）。
  // 各ピースは主要部のバウンディングボックスが枠に収まる大きさ（均一表示）で、枠の中央に置く
  function layoutSlots() {
    var items = game.batch, n = items.length;
    if (!n) return;
    var cellW = Math.min(L.W / game.batchSize, 420);
    var x0 = (L.W - n * cellW) / 2;
    var padX = Math.min(28, cellW * 0.09), padY = Math.min(16, L.bodyH * 0.1);
    var boxW = cellW - 2 * padX, boxH = L.bodyH - 2 * padY;
    items.forEach(function (it, i) {
      var c = it.country, b = c.coreBox;
      var ts = Math.min(boxW / (b[2] - b[0]), boxH / (b[3] - b[1]));
      var bx = x0 + (i + 0.5) * cellW, by = L.bodyTop + L.bodyH / 2;
      it.cell = [x0 + i * cellW, L.trayTop, x0 + (i + 1) * cellW, L.H];
      it.ts = ts;
      it.cx = bx + (c.center[0] - (b[0] + b[2]) / 2) * ts; // トレイ上のピース中心（面積最大ポリゴンの重心）の画面位置
      it.cy = by + (c.center[1] - (b[1] + b[3]) / 2) * ts;
    });
  }

  function computeFit() {
    return Geo.fitView(world, L.W, L.mapH);
  }

  // 世界の範囲が画面から完全に外れないようにする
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
    // 最低サイズ化の拡大率は国ごとに一定（最初の全体表示で決めたまま。画面の大きさが変わっても変えない）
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
    replanHints(); // 全体表示の倍率が変わったので、提示中のアイコンの置き場所・大きさを決め直す（時刻と巡はそのまま）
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
    kana('dodge', null);
    dirty.tray = dirty.fx = true;
  }

  // ---------- game flow ----------
  function deal(t) {
    // トレイの数は回の始めにレベルで決まる（回の途中では変えない）。やさしいモード（BRIEF8）を途中で切り替えたときだけ、
    // 次に配るトレイから切り替えた側の数にする（lv.P はそのときだけ回の途中で変わる）
    if (lv.P) game.batchSize = lv.P.batch;
    var orders = game.order.slice(game.next, game.next + game.batchSize);
    game.next += orders.length;
    game.batch = orders.map(function (o, i) {
      return { country: world.byOrder[o], state: 'tray', popT0: t + i * POP_STAGGER };
    });
    game.dealt.push(orders);
    layoutSlots();
    dirty.tray = true;
    restartHints(t); // お助けアイコンの自動提示は左端のピースから数え直す（BRIEF5R 仕様6）
  }

  function hitTray(x, y) {
    for (var i = 0; i < game.batch.length; i++) {
      var it = game.batch[i], c = it.cell;
      if (it.state === 'tray' && now() >= it.popT0 && x >= c[0] && x < c[2] && y >= c[1] && y <= c[3]) return it;
    }
    return null;
  }

  // トレイのピースに触れた: すぐ指に付いて浮く。タップかドラッグかは、指が動くか離すまで決めない（BRIEF4）
  function grab(it, e) {
    pointers.clear();
    gesture = null;
    if (e.pointerId >= 0) { try { stage.setPointerCapture(e.pointerId); } catch (_) { /* 合成イベント */ } }
    var c = it.country, x = e.clientX, y = e.clientY;
    var s1 = view.s * c.mag, k = s1 / it.ts, b = c.coreBox;
    // 触った場所がピースのどこかを保ったまま地図の縮尺に変える（ただし指がピースの範囲から外れないように）
    var fromDx = it.cx - x, fromDy = it.cy - y;
    var toDx = clamp(fromDx * k, (c.center[0] - b[2]) * s1, (c.center[0] - b[0]) * s1);
    var toDy = clamp(fromDy * k, (c.center[1] - b[3]) * s1, (c.center[1] - b[1]) * s1);
    it.state = 'held';
    active = {
      it: it, country: c, pointerId: e.pointerId, phase: 'held', t0: now(), fx: x, fy: y, grabY: y,
      lift: e.pointerType === 'touch' ? TOUCH_LIFT : 0,
      from: { dx: fromDx, dy: fromDy, s: it.ts },
      to: { dx: toDx, dy: toDy, s: s1 },
      x0: x, y0: y, slop: e.pointerType === 'mouse' ? TAP_SLOP.mouse : TAP_SLOP.other,
      dragging: false // 指が動くまではタップかドラッグか決めない
    };
    kana('show', c.kana); // 持った（触れて持ち上がった）ときに国名のひらがな。タップで音フックを聞くときも同じ（BRIEF のまま）
    dirty.tray = dirty.fx = true;
    schedule();
  }

  // ドラッグが始まった（指が TAP_SLOP 以上動いた）: 国名ボイス（hold）と難易度の介助（自動ズーム・ヒントの光・持っている間の国境）を始める。
  // 前の選択から戻っている途中の表示の動きは、ここで止める（タップだけなら止めずに最後まで戻す）
  function startDrag(a) {
    if (a.dragging) return;
    a.dragging = true;
    viewAnim = null;
    voice('hold', a.country.order);
    beginSelection(a.country, now());
    dirty.fx = true;
    schedule();
  }

  // タップで戻っている途中のピースは、次にトレイを触ったときすぐトレイに戻す（続けてタップして音を聞けるように）
  function settleTap() {
    if (!active || active.phase !== 'return' || !active.tap) return;
    active.it.state = 'tray';
    active = null;
    kana('dodge', null);
    dirty.tray = dirty.fx = true;
    schedule();
  }

  // 地図への近さ（0 = トレイで持った高さ、1 = トレイの上端から L.approach 上）
  function approachOf(a) {
    var y0 = Math.max(a.grabY, L.trayTop), y1 = L.trayTop - L.approach;
    return clamp((y0 - a.fy) / (y0 - y1), 0, 1);
  }

  // 持っているピースの姿勢: 中心の画面位置 (x, y)、倍率 s（px/投影単位、拡大前の形に対して）、
  // 地図の反対の端に分かれたポリゴンの濃さ wrap、地図への近さ e
  function heldPose(t) {
    var a = active;
    var e = smoothstep(approachOf(a));
    var up = easeOutCubic(clamp((t - a.t0) / LIFT_MS, 0, 1));
    var pop = 1 + (TRAY_POP - 1) * up * (1 - e);
    // 持ってから地図の倍率が変わった（自動ズーム）ぶん、地図側の実寸も同じだけ変える（変わっていなければ r = 1 ちょうど）
    var ms = view.s * a.country.mag, r = ms === a.to.s ? 1 : ms / a.to.s;
    return {
      x: a.fx + lerp(a.from.dx * pop, a.to.dx * r, e),
      y: a.fy + lerp(a.from.dy * pop, a.to.dy * r, e) - a.lift * up,
      s: a.from.s * Math.pow((r === 1 ? a.to.s : ms) / a.from.s, e) * pop,
      wrap: e,
      e: e
    };
  }

  // 指を離した: 近ければはめる、違えばトレイに戻す。動かさずに離した（タップ）ときはトレイに戻して音フックを鳴らす（BRIEF4）
  function release(cancelled) {
    var a = active, t = now(), pose = heldPose(t), ok = false;
    var tap = !cancelled && !a.dragging;
    var overMap = !cancelled && a.dragging && pose.x >= 0 && pose.x <= L.W && pose.y >= 0 && pose.y < L.mapH;
    // やさしいモード（BRIEF8）: 通常の約2.75倍の範囲ではまる（lv.P.snap 倍）。正解の近くなら、少しトレイにかかって離してもはまる
    if (overMap || (!cancelled && a.dragging && lv.P && lv.P.easy)) {
      var w = toWorld(pose.x, pose.y);
      ok = Geo.isSnap(a.country, w[0], w[1], view.s, lv.P ? lv.P.snap : 1);
    }
    if (overMap && !ok) voice('miss'); // 地図の違う場所で離した（トレイの上に戻しただけ・中断のときは鳴らさない）
    if (tap) voice('hook', a.country.order, a.country.iso); // タップ: その国の音フック（はめる判定・励ましはしない）
    if (a.dragging) endSelection(ok); // タップ・動かす前の中断では介助を始めていない
    a.tap = tap;
    a.phase = ok ? 'snap' : 'return';
    a.t0 = t;
    a.k = 0;
    a.sink = ok ? sinkOf(a.country) : 1; // はまるときに沈む大きさの比（BRIEF7）
    a.start = pose;
    a.pose = pose;
    a.dropped = { x: pose.x, y: pose.y };
    if (ok) beginSnapTrace(a, t, pose);
    dirty.fx = true;
    schedule();
    return ok;
  }

  // はまるときに沈む大きさの比（BRIEF7）。小さい国は SINK まで、大きい国は輪郭が SINK_PX より内側へ動かない程度に
  // （中心から主要部のいちばん遠い角までの画面上の長さ r で決める）
  function sinkOf(p) {
    var r = (p.sinkR || 0) * view.s * p.mag;
    return r > 0 ? Math.max(SINK, 1 - SINK_PX / r) : SINK;
  }

  function updateActive(t) {
    var a = active;
    if (a.phase === 'held') return true; // 近さ・持ち上げの表示は heldPose で毎フレーム計算する
    var dur = a.phase === 'snap' ? SNAP_MS : RETURN_MS;
    var k = clamp((t - a.t0) / dur, 0, 1), e, tx, ty, ts, tw, sink = 1, lift;
    if (a.phase === 'snap') {
      // 正解位置へ吸い込まれる（BRIEF7）: だんだん速く、ピース全体が少し小さく沈み（a.sink まで）、浮いていた影が消えていく
      var sc = toScreen(a.country.center[0], a.country.center[1]);
      e = easeSuck(k);
      tx = sc[0]; ty = sc[1]; ts = view.s * a.country.mag; tw = 1;
      sink = lerp(1, a.sink, e);
      lift = HELD_LIFT * (1 - k);
    } else {
      e = easeOutCubic(k);
      tx = a.it.cx; ty = a.it.cy; ts = a.it.ts; tw = 0;
      lift = 4;
    }
    a.k = k;
    a.pose = {
      x: lerp(a.start.x, tx, e),
      y: lerp(a.start.y, ty, e),
      s: a.start.s * Math.pow(ts / a.start.s, e),
      wrap: lerp(a.start.wrap, tw, e),
      sink: sink,
      lift: lift
    };
    if (k >= 1) {
      active = null;
      kana('dodge', null);
      if (a.phase === 'snap') finishPlace(a, t);
      else { a.it.state = 'tray'; dirty.tray = true; }
    }
    return true;
  }

  function finishPlace(a, t) {
    if (a.country.placed) return;
    a.country.placed = true;
    a.it.state = 'placed';
    game.placed++;
    mapForce = true;
    // はまった瞬間（BRIEF7）: 沈んだピースが元の大きさへ戻る動きと、一瞬の光（どちらもピース全体＝全ポリゴン）、カチッを同じフレームで始める。
    // カチッは音声 OFF の間は鳴らない（voice.js）。地図の国はこのフレームで、はまった色に描き直す
    settles.push({ country: a.country, t0: t, sink: a.sink || sinkOf(a.country) });
    flashes.push({ country: a.country, t0: t });
    snapCount++;
    voice('snap');
    traceSnapPlaced(a, t);
    hintPlaced(a.country.order, t); // 提示中のピースなら打ち切って次へ（BRIEF5R 仕様6）
    kana('show', a.country.kana);
    dirty.map = dirty.tray = dirty.fx = true;
    var batchDone = game.batch.every(function (i) { return i.state === 'placed'; });
    // 最後の国は placed ではなく、紙吹雪と同時に完成の音（stepConfetti）。placed はカチッが鳴り終わってから鳴る。
    // 完成の音は 0.3秒後の紙吹雪と同時に頼み、カチッ（約0.37秒）がまだ鳴っていれば鳴り終わるのを待つ（voice.js）
    if (!(batchDone && game.next >= game.order.length)) voice('placed', a.country.order);
    if (batchDone) {
      if (game.next < game.order.length) game.dealAt = t + DEAL_DELAY;
      else complete(t);
    }
    if (!game.done) zoomBack(t); // はまったら自動ズーム前の表示へ戻す（完成したときは全体表示へ）
  }

  function complete(t) {
    game.done = true;
    game.batch = [];
    zoomHome = null;
    stopHints(t); // 完成したらお助けアイコンの提示は終わり
    animateView(computeFit(), 900, true, t + 150);
    confetti = makeConfetti(t + 300);
    confettiCount++;
    dirty.tray = true;
    // 1回クリアで1段階アップ（99 は 99 のまま）。途中で「続ける」を選んでいたら、次の回はそのレベル。
    // やさしいモード（BRIEF8）で遊んだ回（途中で ON にした回も）は、レベルの進み・保存に関わらない（予約もそのまま残す）
    if (!game.easyRound) {
      var next = lv.pending != null ? lv.pending : Math.min(Lv.MAX, lv.round + 1);
      lv.pending = null;
      lv.saved = next;
      saveLevel(next);
    }
    emitLevel('clear');
  }

  // 表示を target へ動かす。prerender: 先に target の位置で地図を描いておき、そこへ CSS transform で寄せる
  // （全体表示・元の表示へ戻るとき。寄るときは描いてある地図を拡大していき、足りなくなったら軽く描き直す）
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

  // 自動ズームで寄る先の表示（今のレベルでズームしないときは null）
  function zoomTarget(c) {
    if (!lv.P || lv.P.zoom === null) return null;
    var z = Lv.zoomView(world, c, lv.P.zoom, L.W, L.mapH, zoomPad(), view.fitS * ZOOM_MAX, view.fitS);
    return { s: z.s, tx: L.W / 2 - z.c[0] * z.s, ty: L.mapH / 2 - z.c[1] * z.s };
  }

  // ピースを持った（選んだ）
  function beginSelection(c, t) {
    var P = lv.P;
    if (!P) return;
    glowTrace = null;
    if (P.zoom !== null) {
      // 自動ズーム: その国の地域（レベルが上がるほど広い範囲）が映るように寄る。
      // 前の選択から戻っている途中なら、戻る先（選ぶ前の表示）はそのまま覚えておく
      if (!zoomHome) zoomHome = { s: view.s, tx: view.tx, ty: view.ty };
      animateView(zoomTarget(c), ZOOM_IN_MS, false, t);
    } else if (P.glow) {
      // ヒントの光: その国のある半球（東/西）がほんのり光る（ズームとは同時に使わない）
      glow = { t0: t, end: 0, opacity: P.glow.opacity, duration: P.glow.duration, half: Lv.hemiOf(c), order: c.order };
      glowTrace = { half: glow.half, order: glow.order, opacity: glow.opacity, duration: glow.duration, frames: [] };
    }
    if (P.border.mode === 'near' || P.border.mode === 'held') {
      if (P.border.mode === 'held') selBorders = { all: true };
      else {
        var ids = {};
        ids[c.iso] = true;
        Lv.nearIds(world, c, P.border.near).forEach(function (iso) { ids[iso] = true; });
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

  // 自分で地図を動かした（パン・ピンチ・ホイール）: 自動ズームの途中・寄った状態なら、その回の自動ズームと復元をやめる
  function userMovesMap() {
    if (zoomHome && !game.done) zoomHome = null;
    if (viewAnim && !game.done) viewAnim = null;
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

  // 検証用: ヒントの光を塗ったフレームを記録する（経過時間[ms]・塗った不透明度・範囲）。glowProbe があれば、
  // 光を塗った直後（ピースを重ねる前。前のフレームの分は消してある）の #fx の不透明度[0–255]もその点で読む
  function traceGlowFrame(t, a, r) {
    if (!glowTrace || glowTrace.frames.length >= 400) return;
    var d = L.dpr;
    glowTrace.frames.push({
      el: t - glow.t0, alpha: a, rect: r.slice(),
      px: glowProbe ? glowProbe.map(function (q) { return fctx.getImageData(Math.round(q[0] * d), Math.round(q[1] * d), 1, 1).data[3]; }) : null
    });
  }

  // 光らせる半球の画面上の範囲（地図の部分に収めた矩形。経度 0〜180 / -180〜0、緯度 ±80度）
  function glowRect(half) {
    var p0 = toScreen(half === 'east' ? 0 : -180, GLOW_Y[0]), p1 = toScreen(half === 'east' ? 180 : 0, GLOW_Y[1]);
    var r = [Math.max(0, p0[0]), Math.max(0, p0[1]), Math.min(L.W, p1[0]), Math.min(L.mapH, p1[1])];
    return r[2] > r[0] && r[3] > r[1] ? r : null;
  }

  // いまの地図の国境の描き方: 'all' = いつもの地図（全部の国境）、'some' = 海岸線と、はまった国・選択中に見せる国の輪郭だけ。
  // 完成した後は、どのレベルでもいつもの地図（都道府県版と同じ）
  function borderMode() {
    if (game.done || !lv.P || lv.P.border.mode === 'always' || (selBorders && selBorders.all)) return 'all';
    return 'some';
  }

  // 輪郭（全周）をいつもの国境の線で描く国: はまった国・日本（土台）・選択中に周辺として見せる国
  function showsBorder(p) {
    return !!p.placed || !!(selBorders && selBorders.ids && selBorders.ids[p.iso]);
  }

  // 完全非表示の段階（L96–99）で、対象国の輪郭を描く濃さ（0 = 描かない）
  function faintAlpha() {
    return lv.P && lv.P.border.mode === 'none' ? lv.P.border.faint : 0;
  }

  // 海岸線と国境の線（境界線を隠すレベルで初めて使うときに作る）。作れなかったら全周を海岸線として扱う（国境が見えるだけで遊べる）
  function ensureBorders() {
    if (bordersReady) return;
    bordersReady = true;
    try {
      Geo.splitBorders(world);
      world.countries.forEach(function (p) {
        p.pathCoast = linesPath(p.coastLines);
        p.pathInner = linesPath(p.innerLines);
      });
    } catch (_) {
      world.countries.forEach(function (p) { p.pathCoast = p.pathAll; p.pathInner = null; });
    }
  }

  function linesPath(lines) {
    if (!lines || !lines.length) return null;
    var path = new Path2D();
    lines.forEach(function (l) {
      path.moveTo(l[0], l[1]);
      for (var i = 2; i < l.length; i += 2) path.lineTo(l[i], l[i + 1]);
    });
    return path;
  }

  // ---------- お助けアイコン（BRIEF5 世界版） ----------
  // 国 order のアイコン画像（hint_icons/icon_{order2桁}.svg。読み込めたら ok、読み込めなければ bad でそのアイコンは出さない）
  function hintIcon(order) {
    var h = hintImg[order];
    if (h) return h;
    h = hintImg[order] = { img: null, ok: false, bad: false, bmp: {} };
    if (!Hints || !Hints.hasIcon(order) || typeof Image !== 'function') { h.bad = true; return h; }
    var img = new Image();
    img.onload = function () { h.ok = true; hintSig = '!'; schedule(); };
    img.onerror = function () { h.bad = true; };
    img.src = Hints.fileOf(order);
    h.img = img;
    return h;
  }

  // アイコンを端末 px の大きさ dpx で描いておいた canvas（毎フレーム SVG を描き直さないように。8px 刻み）
  function hintBitmap(h, dpx) {
    var k = Math.max(16, Math.ceil(dpx / 8) * 8);
    if (!h.bmp[k]) {
      var c = document.createElement('canvas');
      c.width = c.height = k;
      try { c.getContext('2d').drawImage(h.img, 0, 0, k, k); } catch (_) { /* 描けなくても遊びは続ける */ }
      h.bmp[k] = c;
    }
    return h.bmp[k];
  }

  // 正解の国 order のアイコンの置き場所（全体表示の倍率ごとに1回だけ計算する。計算できなければアイコンなしで次へ進む）
  function planFor(order) {
    var s = view.fitS, key = order + '@' + s;
    if (hintPlans[key]) return hintPlans[key];
    var pl = null;
    try { pl = Hints.plan(world, order, { s: s }); } catch (_) { pl = null; }
    hintPlans[key] = pl || { order: order, approach: [], corners: [] };
    return hintPlans[key];
  }

  function timelineFor(cfg, order, pass) {
    try { return Hints.timeline(cfg, planFor(order), pass); } catch (_) { return { surround: false, icons: [], until: cfg.start }; }
  }

  // ---------- 自動提示（BRIEF5R） ----------
  // 新しいトレイを配った（回の始め・補充）: 前の提示を消し、左端のピースから数え直す
  function restartHints(t) {
    endHints(t, 'restart');
    auto = { pos: 0, nextAt: t };
    prefetchPlans();
  }

  // トレイのピースのアイコンの置き場所を、提示の番が来る前に少しずつ計算しておく（iPad で提示の始まりにカクつかないように）
  function prefetchPlans() {
    if (!hintReady || !Hints) return;
    var list = game.batch.map(function (it) { return it.country.order; });
    function next() {
      var o = list.shift();
      if (o == null || !world) return;
      planFor(o);
      if (list.length) setTimeout(next, 40);
    }
    setTimeout(next, 150);
  }

  // 自動提示をやめる（完成したとき）
  function stopHints(t) {
    endHints(t, 'stop');
    auto = null;
  }

  // 検証用: 自動提示の出来事を記録する（ページの時計 performance.now() の時刻で。e2e-icon.cjs が規定の時刻と突き合わせる）。
  //   begin = 提示開始（t0・各アイコンの予定時刻・囲みか）、draw = 出ているアイコンの数が変わって描いたフレーム、
  //   end = 消し始め（why: until = 最後から2秒、placed = はまった、restart = 配り直し、stop = 完成、off = 検証用の停止）、
  //   wake = 次の時刻に掛けたタイマーが発火した（due = 狙った時刻）。記録するだけで、提示の進み方は変えない
  function hintNote(ev, t, h, extra) {
    var e = { ev: ev, t: t };
    if (h) { e.order = h.order; e.pass = h.pass; e.t0 = h.t0; }
    if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) e[k] = extra[k];
    hintLog.push(e);
    if (hintLog.length > 6000) hintLog.splice(0, hintLog.length - 5000);
  }

  // いまの提示を消し始める（HINT_OUT_MS で薄くして消す）
  function endHints(t, why) {
    if (!hint) return;
    hintNote('end', t, hint, { why: why || '', el: t - hint.t0, until: hint.until, shown: shownCount(hint, t) });
    hint.end = t;
    hintOld = hint;
    hint = null;
    hintSig = '!';
  }

  // 提示を進める（毎フレーム）: 1ピース分が終わったら消して次へ。次のピースはトレイの右隣（右端の次は左端）の、まだはまっていないピース。
  // ピースを持っていても止めず切り替えない（BRIEF5R 仕様3）
  function stepHints(t) {
    if (!hintsOn || !hintReady || !auto || game.done || !lv.P || !lv.P.icons) return;
    if (hint && t - hint.t0 >= hint.until) { endHints(t, 'until'); auto.nextAt = t; }
    if (hint || t < auto.nextAt) return;
    var n = game.batch.length;
    for (var k = 0; k < n; k++) {
      var i = (auto.pos + k) % n, it = game.batch[i];
      if (it.state === 'placed' || (active && active.it === it && active.phase === 'snap')) continue; // はまった・はまる途中
      auto.pos = (i + 1) % n;
      beginHints(it.country, t);
      return;
    }
    auto.nextAt = Infinity; // 残っていない（次の配り直しを待つ）
  }

  // ピース c の提示を始める: 何巡目かを数え、出すアイコンと時刻を決める
  function beginHints(c, t) {
    var cfg = lv.P.icons, pass = (hintPass[c.order] || 0) + 1;
    hintPass[c.order] = pass;
    var tl = timelineFor(cfg, c.order, pass);
    tl.icons.forEach(function (it) { hintIcon(it.order); });
    hint = { t0: t, end: 0, order: c.order, pass: pass, cfg: cfg, list: tl.icons, until: tl.until, surround: tl.surround };
    hintSig = '!';
    hintNote('begin', t, hint, { until: tl.until, surround: tl.surround, at: tl.icons.map(function (it) { return it.at; }), kind: tl.icons.map(function (it) { return it.kind; }) });
  }

  // 画面の大きさが変わった: 提示中のアイコンの置き場所・大きさを、新しい全体表示の倍率で決め直す（時刻と巡はそのまま）
  function replanHints() {
    hintOld = null;
    hintSig = '!';
    if (!hint || !world) return;
    var tl = timelineFor(hint.cfg, hint.order, hint.pass);
    hint.list = tl.icons;
    hint.until = tl.until;
    hint.surround = tl.surround;
  }

  // 提示中のピースがはまった: 打ち切って次のピースへ
  function hintPlaced(order, t) {
    if (!hint || hint.order !== order) return;
    endHints(t, 'placed');
    if (auto) auto.nextAt = t;
  }

  // 次に描き直す時刻（次のアイコン・1ピース分の終わり・次のピースの始まり）にタイマーを掛ける
  function wakeHints(t) {
    var at = Infinity;
    if (hint) {
      var el = t - hint.t0;
      for (var i = 0; i < hint.list.length; i++) if (hint.list[i].at > el) at = Math.min(at, hint.t0 + hint.list[i].at);
      at = Math.min(at, hint.t0 + hint.until);
    } else if (auto && hintsOn && hintReady && !game.done && auto.nextAt > t) at = auto.nextAt;
    if (!(at < Infinity) || (hintTimer && hintDue <= at)) return;
    if (hintTimer) clearTimeout(hintTimer);
    hintDue = at;
    hintTimer = setTimeout(function () { hintNote('wake', now(), null, { due: at }); hintTimer = 0; hintDue = Infinity; schedule(); }, Math.max(0, at - t) + 4);
  }

  function clearHintTimer() {
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = 0;
    hintDue = Infinity;
  }

  function shownCount(h, t) {
    var el = (h.end || t) - h.t0, n = 0;
    for (var i = 0; i < h.list.length; i++) if (h.list[i].at <= el) n++;
    return n;
  }

  // アイコンの画面上の大きさ[px]（置く国の表示上の太さに合わせ、上限・下限つき。全体表示より地図の上で大きくはならない）
  function hintSize(it) { return Hints.iconPx(it.c, view.s); }

  // #hint にアイコンを描く。表示（パン・拡大）・出ているアイコン・消え方が変わったときだけ描き直す
  function drawHintLayer(t) {
    if (!hctx) return;
    if (hintOld && t - hintOld.end >= HINT_OUT_MS) hintOld = null;
    var sig = (hint || hintOld) ? [view.s, view.tx, view.ty, hint ? hint.order + ':' + hint.pass + ':' + shownCount(hint, t) : '-', hintOld ? 'o' : '-'].join(',') : '';
    var key = hint ? hint.order + ':' + hint.pass + ':' + shownCount(hint, t) : '-';
    if (key !== hintLogKey) { hintLogKey = key; if (hint) hintNote('draw', t, hint, { el: t - hint.t0, shown: shownCount(hint, t) }); } // 検証用の記録
    if (sig === hintSig && !hintAnim) return;
    hintSig = sig;
    hintAnim = false;
    hintDrawn = 0;
    var c = hctx, d = L.dpr;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.clearRect(0, 0, hintCanvas.width, hintCanvas.height);
    if (!hint && !hintOld) return;
    c.setTransform(d, 0, 0, d, 0, 0);
    c.imageSmoothingEnabled = true;
    try { c.imageSmoothingQuality = 'high'; } catch (_) { /* noop */ }
    if (hintOld) drawHintSet(c, t, hintOld);
    if (hint) drawHintSet(c, t, hint);
    c.globalAlpha = 1;
  }

  // 提示 h のアイコンを描く（出る時刻を過ぎたものを、ふくらませながら。消えている途中は時刻を止めて薄くする）
  function drawHintSet(c, t, h) {
    var d = L.dpr, el = (h.end || t) - h.t0, fade = 1;
    if (h.end) {
      fade = 1 - (t - h.end) / HINT_OUT_MS;
      if (fade <= 0) return;
      hintAnim = true;
    }
    for (var i = 0; i < h.list.length; i++) {
      var it = h.list[i];
      if (it.at > el) continue;
      var ic = hintIcon(it.order);
      if (!ic.ok) continue;
      var k = clamp((el - it.at) / HINT_IN_MS, 0, 1);
      if (k < 1 && !h.end) hintAnim = true;
      var sc = toScreen(it.x, it.y), size = hintSize(it);
      if (sc[0] + size / 2 < 0 || sc[0] - size / 2 > L.W || sc[1] + size / 2 < 0 || sc[1] - size / 2 > L.mapH) continue; // 表示範囲の外
      var w = size * (0.4 + 0.6 * easeOutCubic(k)); // ふくらんで出る（最後の大きさより大きくはしない）
      c.globalAlpha = fade * clamp(k / 0.6, 0, 1);
      c.drawImage(hintBitmap(ic, size * d), sc[0] - w / 2, sc[1] - w / 2, w, w);
      hintDrawn++;
    }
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

  // easy = やさしいモード（BRIEF8）が ON か、easyRound = 今の回（完成した後は、完成した回）でやさしいモードを使ったか
  function levelInfo() {
    return { round: lv.round, pending: lv.pending, saved: lv.saved, done: game.done, placed: game.placed, total: world ? world.targets.length : 40, started: !!world, easy: easy, easyRound: game.easyRound };
  }

  function emitLevel(reason) {
    var info = levelInfo();
    levelListeners.forEach(function (f) { try { f(info, reason); } catch (_) { /* noop */ } });
  }

  // レベル n で最初から始める（はめた国をグレーに戻し、全体表示にして、出題順を作り直す）
  function startRound(n) {
    var t = now();
    active = null;
    glow = null;
    selBorders = null;
    zoomHome = null;
    viewAnim = null;
    confetti = null;
    flashes.length = 0;
    settles.length = 0;
    snapCount = 0;
    snapTrace = null;
    pointers.clear();
    gesture = null;
    hint = hintOld = auto = null; // お助けアイコン: 巡の数も数え直す（配ったときに左端から始まる）
    hintPass = {};
    clearHintTimer();
    hintSig = '!';
    voice('stop');
    kana('clear');
    kana('dodge', null);
    lv.round = Lv.clampLevel(n);
    lv.pending = null;
    lv.saved = lv.round;
    lv.P = paramsNow(); // やさしいモード（BRIEF8）中はレベル1相当の介助（lv.round と保存はそのレベルのまま）
    saveLevel(lv.round);
    world.targets.forEach(function (p) { p.placed = false; });
    // L1–40 は BRIEF.md の固定順（order 1〜40）そのもの。やさしいモードの出題順もレベル1と同じ固定順
    game.order = Lv.makeOrder(easy ? Lv.EASY.base : lv.round);
    game.batchSize = lv.P.batch;         // 回の途中では変えない（やさしいモードを途中で切り替えたときだけ、次に配るトレイから）
    game.easyRound = easy;
    game.next = 0;
    game.batch = [];
    game.dealt = [];
    game.placed = 0;
    game.done = false;
    game.dealAt = 0;
    var fit = computeFit();
    view.s = fit.s; view.tx = fit.tx; view.ty = fit.ty; view.fitS = fit.s;
    lastInputAt = 0;
    mapR.s = 0;
    mapForce = true;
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

  // ---------- やさしいモード（BRIEF8 世界版） ----------
  function loadEasy() {
    try { return window.localStorage.getItem(EASY_KEY) === '1'; } catch (_) { return false; }
  }

  function saveEasy() {
    try { window.localStorage.setItem(EASY_KEY, easy ? '1' : '0'); } catch (_) { /* 保存できなくても遊べる */ }
  }

  // いまの介助の強さ: やさしいモードなら最強側（レベル1相当＋強い吸着＋正解の光）、それ以外は今の回のレベル
  function paramsNow() { return easy ? Lv.easyParams() : Lv.params(lv.round); }

  // やさしいモードの ON/OFF。1か国もはめていない・完成した後なら、その場で新しい回を（保存してあるレベルのまま）始める。
  // 途中なら、はめた国といま出ているトレイはそのままで、介助（ズーム・境界線・アイコン・吸着・正解の光）を切り替える。
  // まだ配っていない国の並びは切り替えた側の出題順（ON = BRIEF.md の固定順、OFF = 今の回のレベルの出題順）に並べ直し、
  // トレイの数は次に配るトレイから切り替えた側にする（deal）。
  // restart === false: 回を始め直さない（level.js が、この後すぐ選んだレベルで始めるとき）
  function setEasy(on, restart) {
    on = !!on;
    if (on === easy) return easy;
    if (active && active.phase === 'held') release(true); // 持っているピースはトレイに戻す（自動ズームも戻す）
    easy = on;
    saveEasy();
    if (restart !== false && world && (game.done || game.placed === 0)) {
      startRound(lv.saved);
      return easy;
    }
    lv.P = paramsNow();
    if (easy) game.easyRound = true;
    var rest = game.order.slice(game.next);
    game.order = game.order.slice(0, game.next).concat(Lv.makeOrder(easy ? Lv.EASY.base : lv.round).filter(function (o) { return rest.indexOf(o) >= 0; }));
    if (!glow || glow.end) glow = null;
    selBorders = null;
    mapForce = true; // 境界線の見せ方が変わることがある
    dirty.map = dirty.tray = dirty.fx = true;
    schedule();
    emitLevel('easy');
    return easy;
  }

  // 正解の光の強さ（pose: 持っているピースの中心の画面上の位置）。r1 はやさしいモードの吸着の範囲（離せばはまる距離）で、
  // 最低サイズ化した国は拡大後の大きさで決まる（release の判定と同じ snapTolerance）
  function targetGlowState(p, pose) {
    var sc = toScreen(p.center[0], p.center[1]);
    var r1 = Geo.snapTolerance(p, view.s, lv.P.snap) * view.s;
    var r0 = Math.max(r1 * EASY_GLOW.far, Math.min(L.W, L.mapH) * EASY_GLOW.farMin);
    var d = Math.hypot(pose.x - sc[0], pose.y - sc[1]);
    var k = clamp((r0 - d) / (r0 - r1), 0, 1);
    return { order: p.order, iso: p.iso, d: d, r0: r0, r1: r1, k: k, ready: d <= r1, alpha: 0 };
  }

  // 正解の位置を光らせる（近いほど濃い黄色と太いふち。離せばはまる範囲に入ったら、ゆっくり脈打つ）。
  // 国の全ポリゴン（pathAll。±180度で反対の端に分かれた部分も）を、最低サイズ化した国は拡大後の表示の形（地図の型と同じ）で塗る。
  // ロシアのような大きい国も、そのまま全体を光らせる（BRIEF8 むぎ決定）。描いた範囲を返す
  function drawTargetGlow(c, t, p, g) {
    if (g.k <= 0) return null;
    var e = Math.pow(g.k, 1.4);
    var pulse = g.ready ? 0.82 + 0.18 * Math.sin((t / EASY_GLOW.pulseMs) * 2 * Math.PI) : 1;
    var lw = lerp(EASY_GLOW.line[0], EASY_GLOW.line[1], e);
    g.alpha = EASY_GLOW.fill * e * pulse;
    c.save();
    clipMap(c);
    setShapeTransform(c, p);
    c.globalAlpha = g.alpha;
    c.fillStyle = EASY_GLOW.color;
    c.fill(p.pathAll, 'evenodd');
    c.globalAlpha = Math.min(1, 1.4 * g.k) * pulse;
    c.strokeStyle = EASY_GLOW.edge;
    c.lineJoin = 'round';
    c.lineWidth = lw / (view.s * p.mag);
    c.stroke(p.pathAll);
    c.restore();
    if (easyProbe) g.px = readProbe(easyProbe); // 検証用（ピースに隠れる所の光も読めるように、ピースを描く前に読む）
    return shapeScreenBox(p, lw / 2 + 3);
  }

  // ---------- confetti（完成時のお祝い。文字なし。音は出しはじめに完成の音声を1本） ----------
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
    var C = confetti;
    if (!C.voiced && t >= C.t0) { C.voiced = true; confettiAt = t; voice('complete'); } // 紙吹雪が出るのと同時に完成の音（BRIEF2 仕様4）
    var dt = clamp((t - C.last) / 1000, 0, 0.05);
    C.last = t;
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
    return clamp(0.8 + 0.3 * Math.log2(s / view.fitS), 0.8, 1.6);
  }

  function mapTransformOf(v) {
    // 地図キャンバス上の点を、描いたときの view から v へ写す（transform-origin は左上）。
    // k: 描いたときとの拡大率の比。css: CSS の scale（解像度を下げて描いたときは、キャンバスの左上 q 倍の範囲に描いてあるので 1/q 倍）
    var k = v.s / mapR.s;
    return { k: k, css: k / mapR.q, x: v.tx - k * mapR.tx - k * L.M + L.M, y: v.ty - k * mapR.ty - k * L.M + L.M };
  }

  function mapIsCurrent() {
    return mapR.s === view.s && mapR.tx === view.tx && mapR.ty === view.ty && mapR.q === 1;
  }

  // 描いてある地図を CSS transform で動かすだけでは足りないか（拡大率の差が大きい・端が欠ける）
  function mapIsStale() {
    if (!mapR.s) return true;
    var T = mapTransformOf(view);
    if (T.k < STALE_K[0] || T.k > STALE_K[1]) return true;
    var left = -L.M + T.x, top = -L.M + T.y;
    return left > 0.5 || top > 0.5 || left + T.k * (L.W + 2 * L.M) < L.W - 0.5 || top + T.k * (L.mapH + 2 * L.M) < L.mapH - 0.5;
  }

  function lowQ() {
    return L.dpr >= 1.5 ? 1 / L.dpr : 1;
  }

  function setMapTransform(css) {
    if (mapR.transform !== css) {
      mapCanvas.style.transform = css;
      mapR.transform = css;
    }
  }

  function applyMapTransform() {
    var T = mapTransformOf(view);
    setMapTransform(T.css === 1 && T.x === 0 && T.y === 0 ? '' : 'translate(' + T.x + 'px,' + T.y + 'px) scale(' + T.css + ')');
  }

  // 地図の層（上の「重ね順」）: 1 = 対象外の国、2 = はまる前の拡大国、3 = 実寸の対象国と日本、4 = はまった拡大国
  function layerOf(c) {
    if (c.isJapan) return 3;
    if (!c.isTarget) return 1;
    if (c.mag > 1) return c.placed ? 4 : 2;
    return 3;
  }

  function fillOf(c) {
    return c.placed ? COLORS.placed : COLORS.land;
  }

  // 地図全体を v の位置で描く。q < 1 なら解像度を下げてキャンバスの左上 q 倍の範囲に描く（パン・ピンチの途中用）
  function renderMap(v, q) {
    q = q || 1;
    var c = mctx, d = L.dpr * q, s = v.s, M = L.M, cw = L.W + 2 * M, ch = L.mapH + 2 * M;
    c.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
    c.fillStyle = COLORS.sea;
    c.fillRect(0, 0, cw, ch);
    var x0 = (-M - v.tx) / s, y0 = (-M - v.ty) / s, x1 = (L.W + M - v.tx) / s, y1 = (L.mapH + M - v.ty) / s;
    var layers = [[], [], [], []];
    world.countries.forEach(function (p) {
      var b = p.mag > 1 ? Geo.dispBox(p, true) : p.box;
      if (b[2] >= x0 && b[0] <= x1 && b[3] >= y0 && b[1] <= y1) layers[layerOf(p) - 1].push(p);
    });
    var lw = borderPx(s);
    // 境界線の段階（BRIEF3）で国境を隠しているか。隠すときは海岸線と、輪郭を描く国（showsBorder）の線だけ
    var some = borderMode() === 'some';
    if (some) ensureBorders();
    var fa = some ? faintAlpha() : 0;
    c.lineJoin = 'bevel'; // 細い線では見た目は round と同じで、描くのが速い
    c.lineCap = 'butt';
    c.strokeStyle = COLORS.border;
    // 実寸の層（1・3）: 全部塗ってから国境線
    function plain(list) {
      c.setTransform(d * s, 0, 0, d * s, d * (v.tx + M), d * (v.ty + M));
      if (!some) {
        list.forEach(function (p) {
          c.fillStyle = fillOf(p);
          c.fill(p.pathAll, 'evenodd');
        });
        c.lineWidth = lw / s;
        list.forEach(function (p) { c.stroke(p.pathAll); });
        return;
      }
      var rest = list.filter(function (p) { return !showsBorder(p); });
      // 陸地（はまった国はあとで緑に塗る）
      c.fillStyle = COLORS.land;
      list.forEach(function (p) { if (!p.placed) c.fill(p.pathAll, 'evenodd'); });
      // 国境を描かない国の、隣の国との継ぎ目とすき間（簡略化のずれ）を陸地の色で埋める
      c.strokeStyle = COLORS.land;
      c.lineWidth = Math.max(GAP_PX / s, GAP_W);
      rest.forEach(function (p) { if (p.pathInner) c.stroke(p.pathInner); });
      // 海岸線
      c.strokeStyle = COLORS.border;
      c.lineWidth = lw / s;
      rest.forEach(function (p) { if (p.pathCoast) c.stroke(p.pathCoast); });
      // はまった国（と日本）は緑で、輪郭を描く国は全周をいつもの線で
      c.fillStyle = COLORS.placed;
      list.forEach(function (p) { if (p.placed) c.fill(p.pathAll, 'evenodd'); });
      list.forEach(function (p) { if (showsBorder(p)) c.stroke(p.pathAll); });
      // 完全非表示の段階: 対象国の輪郭だけ、はめる場所の目安としてごく薄く
      if (fa) {
        c.globalAlpha = fa;
        rest.forEach(function (p) { if (p.isTarget) c.stroke(p.pathAll); });
        c.globalAlpha = 1;
      }
    }
    // 拡大した国の層（2・4）: 中心を基準に mag 倍して、国ごとに塗って国境線（国境を隠すときは、拡大した形の海岸線だけ）
    function magnified(list) {
      c.strokeStyle = COLORS.border;
      list.forEach(function (p) {
        var k = s * p.mag, cx = p.center[0], cy = p.center[1];
        c.setTransform(d * k, 0, 0, d * k, d * (v.tx + M + cx * (s - k)), d * (v.ty + M + cy * (s - k)));
        c.fillStyle = fillOf(p);
        c.fill(p.pathAll, 'evenodd');
        c.lineWidth = lw / k;
        if (!some || showsBorder(p)) { c.stroke(p.pathAll); return; }
        if (p.pathCoast) c.stroke(p.pathCoast);
        if (fa && p.isTarget) {
          c.globalAlpha = fa;
          c.stroke(p.pathAll);
          c.globalAlpha = 1;
        }
      });
    }
    plain(layers[0]);
    magnified(layers[1]);
    plain(layers[2]);
    magnified(layers[3]);
    mapR.s = v.s; mapR.tx = v.tx; mapR.ty = v.ty; mapR.q = q; mapR.at = now();
    mapForce = false;
    applyMapTransform();
  }

  // 地図の更新。描き直しが必要なら true（次のフレームでもう一度見る）
  function updateMap(t) {
    if (viewAnim && viewAnim.prerender) {
      // 完成時・自動ズームから戻るとき: 最終位置を先に描いておき、そこへ transform で寄せる
      if (!viewAnim.rendered || mapForce) { renderMap(viewAnim.target, 1); viewAnim.rendered = true; }
      applyMapTransform();
      return false;
    }
    if (viewAnim) {
      // 自動ズームで寄るとき: 描いてある地図を transform で拡大していき、足りなくなったら軽く描き直す（止まったらくっきり描く）
      if (mapForce || (mapIsStale() && t - mapR.at >= STALE_MS)) renderMap(view, lowQ());
      else applyMapTransform();
      return false;
    }
    if (mapIsCurrent() && !mapForce) {
      applyMapTransform();
      return false;
    }
    var moving = t - lastInputAt < REST_MS;
    if (!moving) {
      renderMap(view, 1);
      return false;
    }
    if (mapForce || (mapIsStale() && t - mapR.at >= STALE_MS)) {
      renderMap(view, lowQ()); // 動いている途中は軽く描き、止まったときにくっきり描き直す
    } else {
      applyMapTransform();
    }
    return true;
    applyMapTransform();
    return true; // 動きが止まったら描き直す
  }

  // ---------- pieces / tray / fx ----------
  // ピースを、中心（面積最大ポリゴンの重心）が画面 (x, y) に来るよう倍率 k で描く。oy はキャンバスの上端位置。
  // wrap: 地図の反対の端に分かれたポリゴンの濃さ（0 なら描かない）。描いた範囲を返す。
  // o（はまる感触 BRIEF7。省略可）: { sink: 沈んだ大きさの比（1 = そのまま）, alpha: 全体の濃さ, dark: 上から暗くする強さ }。
  //   沈むときは、主要部は中心を基準に、地図の反対の端に分かれた部分はその部分の中心（wrapCenter）を基準に、同じ比で小さくする。
  //   どちらの基準点も沈む前の倍率 k での位置のまま（ピース全体が1つとして、その場で沈む）。o が無ければ今まで通りの描き方
  function drawPiece(c, p, x, y, k, shadowPx, oy, wrap, o) {
    var d = L.dpr, top = oy || 0, sh = shadowPx || 0, m = 2, box = null;
    var sink = o && o.sink != null ? o.sink : 1, alpha = o && o.alpha != null ? o.alpha : 1, dark = (o && o.dark) || 0;
    var ks = k * sink;
    var groups = [{ path: p.pathCore, a: 1, pv: p.center, b: p.coreBox }];
    if (wrap > 0.01 && p.pathWrap) groups.push({ path: p.pathWrap, a: wrap, pv: p.wrapCenter || p.center, b: p.wrapBox || p.box });
    groups.forEach(function (g) {
      // 基準点 pv の画面位置は沈む前の倍率 k で決め、そこを中心に倍率 ks で描く（ks = k なら主要部と同じ原点）
      var ox = x + (g.pv[0] - p.center[0]) * k - g.pv[0] * ks;
      var oyy = y - top + (g.pv[1] - p.center[1]) * k - g.pv[1] * ks;
      c.globalAlpha = g.a * alpha;
      if (shadowPx) {
        c.setTransform(d * ks, 0, 0, d * ks, d * (ox + shadowPx * 0.6), d * (oyy + shadowPx));
        c.fillStyle = COLORS.shadow;
        c.fill(g.path, 'evenodd');
      }
      c.setTransform(d * ks, 0, 0, d * ks, d * ox, d * oyy);
      c.fillStyle = COLORS.piece;
      c.fill(g.path, 'evenodd');
      c.lineJoin = 'round';
      c.lineWidth = 1 / ks;
      c.strokeStyle = COLORS.pieceEdge;
      c.stroke(g.path);
      if (dark > 0) {
        c.globalAlpha = g.a * alpha * dark;
        c.fillStyle = '#000000';
        c.fill(g.path, 'evenodd');
      }
      box = unite(box, [ox + g.b[0] * ks - m, oyy + g.b[1] * ks - m + top, ox + g.b[2] * ks + sh + m, oyy + g.b[3] * ks + sh + m + top]);
    });
    c.globalAlpha = 1;
    return box;
  }

  function coreScreenBox(p, x, y, k) {
    var b = p.coreBox;
    return [x + (b[0] - p.center[0]) * k, y + (b[1] - p.center[1]) * k, x + (b[2] - p.center[0]) * k, y + (b[3] - p.center[1]) * k];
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
      drawPiece(c, it.country, it.cx, it.cy, it.ts * sc, 3, L.trayTop, 0);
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
    if (glow) {
      // ヒントの光（難易度）: 持っている国のある半球（東/西）全体をほんのり明るくする
      if (glowOver(t)) glow = null;
      else {
        var ga = glowAlpha(t), gr = ga > 0 ? glowRect(glow.half) : null;
        if (gr) {
          c.setTransform(d, 0, 0, d, 0, 0);
          c.globalAlpha = ga;
          c.fillStyle = GLOW_COLOR;
          c.fillRect(gr[0], gr[1], gr[2] - gr[0], gr[3] - gr[1]);
          c.globalAlpha = 1;
          drawn = unite(drawn, gr);
          traceGlowFrame(t, ga, gr);
        }
      }
    }
    // やさしいモード（BRIEF8）: ドラッグ中、正解の位置が近さに応じて光る（持っているピースより下）
    easyGlow = null;
    if (active && active.phase === 'held' && active.dragging && lv.P && lv.P.easy) {
      easyGlow = targetGlowState(active.country, heldPose(t));
      drawn = unite(drawn, drawTargetGlow(c, t, active.country, easyGlow));
    }
    // はまった直後（BRIEF7）: 沈んだピースが元の大きさへ戻る → その上に一瞬の光。
    // どちらもピース全体（全ポリゴン）を、最低サイズ化した国は拡大後の表示の形のまま、いまの表示（自動ズームから戻る途中も）に合わせて描く
    for (var j = settles.length - 1; j >= 0; j--) {
      var S = settles[j], ks = (t - S.t0) / SETTLE_MS;
      if (ks >= 1) { settles.splice(j, 1); continue; }
      drawn = unite(drawn, drawSettle(c, S, clamp(ks, 0, 1)));
    }
    for (var i = flashes.length - 1; i >= 0; i--) {
      var f = flashes[i], k = (t - f.t0) / FLASH_MS;
      if (k >= 1) { flashes.splice(i, 1); continue; }
      drawn = unite(drawn, drawFlash(c, f.country, clamp(k, 0, 1)));
    }
    traceSnapFrame(t); // 検証用の記録（ふだんは画素を読まない）
    var dodgeBox = null;
    if (active) {
      var pose = active.phase === 'held' ? heldPose(t) : active.pose;
      // 影: 持っている間は浮いた影、吸い込まれる間は影が消えていく（pose.lift）、トレイへ戻る間は少し浮いた影
      var lifted = active.phase === 'held' ? HELD_LIFT : pose.lift != null ? pose.lift : active.phase === 'return' ? 4 : 0;
      drawn = unite(drawn, drawPiece(c, active.country, pose.x, pose.y, pose.s, lifted, 0, pose.wrap, pose.sink != null && pose.sink !== 1 ? { sink: pose.sink } : null));
      if (active.phase === 'held') dodgeBox = coreScreenBox(active.country, pose.x, pose.y, pose.s);
    }
    kana('dodge', dodgeBox);
    if (confetti) { drawConfetti(c, t); drawn = [0, 0, L.W, L.H]; }
    fxPrev = drawn;
  }

  // ---------- はまる感触（BRIEF7）の戻りと光 ----------
  // #fx に地図の範囲だけ描けるようにする（save/restore で囲んで使う）
  function clipMap(c) {
    c.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
    c.beginPath();
    c.rect(0, 0, L.W, L.mapH);
    c.clip();
  }

  // 国 p の表示上の形（最低サイズ化した国は中心を基準に mag 倍。地図の型と同じ）を、いまの表示で描く変換
  function setShapeTransform(c, p) {
    var d = L.dpr, ks = view.s * p.mag;
    c.setTransform(d * ks, 0, 0, d * ks, d * (view.tx + p.center[0] * (view.s - ks)), d * (view.ty + p.center[1] * (view.s - ks)));
  }

  // 国 p の表示上の形（全ポリゴン）の画面上の範囲（pad[px] だけ広げ、地図の範囲に収める）
  function shapeScreenBox(p, pad) {
    var b = Geo.dispBox(p, true), sc0 = toScreen(b[0], b[1]), sc1 = toScreen(b[2], b[3]);
    return [Math.max(0, sc0[0] - pad), Math.max(0, sc0[1] - pad), Math.min(L.W, sc1[0] + pad), Math.min(L.mapH, sc1[1] + pad)];
  }

  // 沈んだピースが元の大きさへ戻る（k: 0 → 1）。はまった国（表示上の形・全ポリゴン）はくぼみのように暗く、ピース全体は
  // 沈んだ大きさ（S.sink）の暗い所から、ほんの少しふくらんで元の大きさに戻って明るくなり、最後は薄れて地図の国（はまった色）に溶け込む
  function settleScale(k, sink) { return sink + (1 - sink) * easeOutBack(k); }
  function drawSettle(c, S, k) {
    var p = S.country, e = easeOutCubic(k);
    c.save();
    clipMap(c);
    setShapeTransform(c, p);
    c.globalAlpha = RECESS_ALPHA * (1 - e);
    c.fillStyle = '#000000';
    c.fill(p.pathAll, 'evenodd');
    var sc = toScreen(p.center[0], p.center[1]);
    var fade = k < 0.7 ? 1 : (1 - k) / 0.3;
    var pb = drawPiece(c, p, sc[0], sc[1], view.s * p.mag, 0, 0, 1, { sink: settleScale(k, S.sink), alpha: fade, dark: SINK_DARK * (1 - e) });
    c.restore();
    return unite(shapeScreenBox(p, 3), pb);
  }

  // 一瞬の光（k: 0 → 1）。国全体（表示上の形・全ポリゴンを同時に）がぱっと白く光り、ふちの光が少し外へ広がりながら消える
  function flashAlpha(k) { return FLASH_FILL * Math.pow(1 - k, 3); }
  function flashRing(k) { return lerp(FLASH_RING_PX[0], FLASH_RING_PX[1], easeOutCubic(k)); }
  function drawFlash(c, p, k) {
    var ringPx = flashRing(k);
    c.save();
    clipMap(c);
    setShapeTransform(c, p);
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#ffffff';
    c.globalAlpha = flashAlpha(k);
    c.fill(p.pathAll, 'evenodd');
    c.globalAlpha = FLASH_RING * (1 - k) * (1 - k);
    c.lineJoin = 'round';
    c.lineWidth = ringPx / (view.s * p.mag);
    c.stroke(p.pathAll);
    c.restore();
    return shapeScreenBox(p, ringPx / 2 + 3);
  }

  // ---------- 検証用: はまる感触の記録（BRIEF7。遊びには使わない。debug.snapTrace で読む） ----------
  // 離した（はまると決まった）とき: 記録を始める
  function beginSnapTrace(a, t, pose) {
    var c = a.country, sc = toScreen(c.center[0], c.center[1]);
    snapTrace = {
      order: c.order, iso: c.iso, mag: c.mag, sink: a.sink, mapS: view.s * c.mag, wrapped: c.parts.length - c.core.length,
      released: { t: t, x: pose.x, y: pose.y, s: pose.s, wrap: pose.wrap },
      target: { x: sc[0], y: sc[1] },
      placed: null, drawnAt: 0, ended: 0, frames: []
    };
  }

  // はまったフレームの時刻と正解位置
  function traceSnapPlaced(a, t) {
    var T = snapTrace;
    if (!T || T.order !== a.country.order || T.placed) return;
    var sc = toScreen(a.country.center[0], a.country.center[1]);
    T.placed = { t: t, x: sc[0], y: sc[1], s: view.s * a.country.mag, viewS: view.s };
  }

  // 描いたフレームごとに、記録しているピースの 吸い込まれる途中の姿勢・戻りの大きさ・光の強さ と、指定があれば #fx の画素を残す。
  // drawFx で戻りと光を描いた直後（持っているピース・紙吹雪を描く前）に呼ぶ
  function traceSnapFrame(t) {
    var T = snapTrace;
    if (!T || T.ended || T.frames.length >= 240) return;
    var o = T.order, S = null, F = null, i;
    var A = active && active.phase === 'snap' && active.country.order === o ? active : null;
    for (i = 0; i < settles.length; i++) if (settles[i].country.order === o) S = settles[i];
    for (i = 0; i < flashes.length; i++) if (flashes[i].country.order === o) F = flashes[i];
    if (!A && !S && !F) { if (T.placed) T.ended = t; return; }
    var fr = { t: t, view: { s: view.s, tx: view.tx, ty: view.ty } };
    if (A && A.pose) fr.active = { k: A.k, x: A.pose.x, y: A.pose.y, s: A.pose.s, sink: A.pose.sink, lift: A.pose.lift, wrap: A.pose.wrap };
    if (S) { var k1 = clamp((t - S.t0) / SETTLE_MS, 0, 1); fr.settle = { t0: S.t0, k: k1, scale: settleScale(k1, S.sink) }; }
    if (F) { var k2 = clamp((t - F.t0) / FLASH_MS, 0, 1); fr.flash = { t0: F.t0, k: k2, alpha: flashAlpha(k2), ring: flashRing(k2) }; }
    if ((S || F) && snapProbe) fr.px = readProbe(snapProbe);
    T.frames.push(fr);
    if ((S || F) && !T.drawnAt) T.drawnAt = now();
  }

  // #fx の画素を読む。points: [[x, y], …] → [[r, g, b, a], …]、rows: [{ x0, x1, y }, …] → 横 1px ごとの [[r, g, b, a], …]
  function readProbe(P) {
    var d = L.dpr, out = { points: [], rows: [] };
    P.points.forEach(function (q) {
      var a = fctx.getImageData(Math.round(q[0] * d), Math.round(q[1] * d), 1, 1).data;
      out.points.push([a[0], a[1], a[2], a[3]]);
    });
    P.rows.forEach(function (r) {
      var x0 = Math.round(r.x0), n = Math.max(1, Math.round(r.x1) - x0), w = Math.max(1, Math.round(n * d)), row = [];
      var img = fctx.getImageData(Math.round(x0 * d), Math.round(r.y * d), w, 1).data;
      for (var i = 0; i < n; i++) { var j = Math.min(Math.round(i * d), w - 1) * 4; row.push([img[j], img[j + 1], img[j + 2], img[j + 3]]); }
      out.rows.push(row);
    });
    return out;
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
    if (active) {
      var anim = updateActive(t);
      dirty.fx = true;
      // 持っている間は、持ち上げ（LIFT_MS）が終わったら指が動いたときだけ描く
      if (anim && (!active || active.phase !== 'held' || t - active.t0 < LIFT_MS)) more = true;
    }
    if (flashes.length || settles.length || glow) { dirty.fx = true; more = true; }
    if (confetti) { stepConfetti(t); dirty.fx = true; more = true; }
    stepHints(t);
    drawHintLayer(t); // お助けアイコン（地図と一緒に動くので、表示が変わったフレームでも描き直す）
    if (hintAnim) more = true;
    if (dirty.map) { dirty.map = updateMap(t); if (dirty.map) more = true; }
    if (dirty.tray) { dirty.tray = drawTray(t); if (dirty.tray) more = true; }
    if (dirty.fx) { drawFx(t); dirty.fx = false; }
    // やさしいモードの正解の光が、はまる範囲で脈打っている間は、指を止めていても描き続ける
    if (easyGlow && easyGlow.ready && active && active.phase === 'held') more = true;
    wakeHints(t);
    if (more) schedule();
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
    userMovesMap(); // 自動ズームの途中・寄った状態で地図を触ったら、そこで止めて戻すのをやめる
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
    userMovesMap();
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
    if (isFinite(f) && f > 0 && e.clientY < L.trayTop) { userMovesMap(); viewAnim = null; zoomAt(e.clientX, e.clientY, f); }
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
    world.countries.forEach(function (p) {
      p.pathAll = toPath(p.parts);
      p.pathCore = toPath(p.core);
      p.pathWrap = toPath(p.parts.filter(function (x) { return p.core.indexOf(x) < 0; }));
      // はまる感触（BRIEF7）: 地図の反対の端に分かれた部分の範囲とその中心（沈むときの基準点）、中心から主要部のいちばん遠い角までの長さ
      var wb = null, cb = p.coreBox, cx = p.center[0], cy = p.center[1];
      p.parts.forEach(function (x) { if (p.core.indexOf(x) < 0) wb = unite(wb, x.box); });
      p.wrapBox = wb;
      p.wrapCenter = wb ? [(wb[0] + wb[2]) / 2, (wb[1] + wb[3]) / 2] : null;
      p.sinkR = Math.max(Math.hypot(cb[0] - cx, cb[1] - cy), Math.hypot(cb[2] - cx, cb[1] - cy), Math.hypot(cb[0] - cx, cb[3] - cy), Math.hypot(cb[2] - cx, cb[3] - cy));
      p.placed = p.isJapan && JAPAN_PRESET;
    });
    layout();
    var fit = computeFit();
    view.s = fit.s; view.tx = fit.tx; view.ty = fit.ty; view.fitS = fit.s;
    // 最低サイズ化: 最初の全体表示の倍率で、小さい対象国の拡大率を決める（以後一定。レベルでも変えない）
    Geo.setMagnification(world, fit.s);
    // お助けアイコン（BRIEF5）: 国ごとの置ける点の下ごしらえ（拡大率が決まった後）と、38枚の画像の読み込み。
    // 下ごしらえに失敗したら（hints.js が無い・#hint が無いときも）アイコンなしで遊ぶ
    if (Hints && hctx) {
      try { Hints.prepare(world); hintReady = true; } catch (_) { hintReady = false; }
      if (hintReady) Hints.iconOrders().forEach(hintIcon);
    }
    // 保存してあるレベルで回を始める（出題順・トレイの数はレベルで決まる。L1–40 は order 1〜40 の固定順）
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
  }

  function loadData() {
    if (window.WORLD_GEOJSON) return Promise.resolve(window.WORLD_GEOJSON);
    return fetch('data/world_countries_simplified.geojson').then(function (r) { return r.json(); });
  }

  lv.round = lv.saved = loadLevel();
  easy = loadEasy(); // やさしいモード（BRIEF8）は開き直しても続く（レベルの保存とは別）
  lv.P = paramsNow();

  loadData().then(init).catch(function (err) {
    console.error('世界地図データを読み込めませんでした', err);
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
    zoomHome = null;
    view.s = fit.s; view.tx = fit.tx; view.ty = fit.ty;
    lastInputAt = 0;
    dirty.map = true;
    schedule();
  }

  // 持っているピースの中心を画面 (x, y) に置くための指の位置（地図への近さで倍率とずれが変わるので反復で求める）
  function fingerFor(x, y, t) {
    var a = active, fx = a.fx, fy = a.fy, sx = a.fx, sy = a.fy;
    for (var i = 0; i < 30; i++) {
      var pose = heldPose(t);
      var ex = x - pose.x, ey = y - pose.y;
      if (Math.abs(ex) < 0.01 && Math.abs(ey) < 0.01) break;
      a.fx += ex;
      a.fy += ey;
    }
    fx = a.fx; fy = a.fy;
    a.fx = sx; a.fy = sy;
    return { x: fx, y: fy };
  }

  function targetInfo(order) {
    var p = world.byOrder[order], sc = toScreen(p.center[0], p.center[1]);
    return {
      order: p.order, iso: p.iso, name: p.nameJa, kana: p.kana,
      x: sc[0], y: sc[1],
      inMap: sc[0] >= 0 && sc[0] <= L.W && sc[1] >= 0 && sc[1] < L.mapH,
      tolPx: Geo.snapTolerance(p, view.s) * view.s,
      // やさしいモード（BRIEF8）の吸着の範囲[px]（通常の EASY.snap 倍）と、いまの介助での吸着の範囲[px]（通常なら tolPx と同じ）
      easyTolPx: Geo.snapTolerance(p, view.s, Lv.EASY.snap) * view.s,
      nowTolPx: Geo.snapTolerance(p, view.s, lv.P ? lv.P.snap : 1) * view.s,
      sizePx: p.dispSize * view.s,
      mapScale: view.s * p.mag,
      mag: p.mag,
      placed: !!p.placed
    };
  }

  // ポリゴン part の内側の確かな1点（投影座標・拡大前）: いくつかの高さの横線と外周の交わりのうち、いちばん幅の広い区間の中点。
  // { x, y, w（その区間の幅） }、見つからなければ null
  function innerPoint(part) {
    var r = part.rings[0], n = r.length / 2, best = null;
    [0.5, 0.4, 0.6, 0.3, 0.7, 0.45, 0.55].forEach(function (f) {
      var y = part.box[1] + (part.box[3] - part.box[1]) * f, xs = [];
      for (var i = 0, j = n - 1; i < n; j = i++) {
        var y0 = r[2 * j + 1], y1 = r[2 * i + 1];
        if ((y0 <= y) !== (y1 <= y)) xs.push(r[2 * j] + ((y - y0) / (y1 - y0)) * (r[2 * i] - r[2 * j]));
      }
      xs.sort(function (a, b) { return a - b; });
      for (var k = 0; k + 1 < xs.length; k += 2) {
        if (!best || xs[k + 1] - xs[k] > best.w) best = { w: xs[k + 1] - xs[k], x: (xs[k] + xs[k + 1]) / 2, y: y };
      }
    });
    return best;
  }

  window.WorldPuzzle = {
    ready: ready,

    // 進行状況
    status: function () {
      return {
        placed: game.placed,
        total: world ? world.targets.length : 0,
        done: game.done,
        tray: game.batch.filter(function (i) { return i.state !== 'placed'; }).map(function (i) { return i.country.order; }),
        batch: game.batch.map(function (i) { return i.country.order; }),
        dealt: game.next,
        rounds: game.dealt.map(function (r) { return r.slice(); }),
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

    // 全40か国のデータと吸着判定を検証する（いまの画面サイズで、全体表示〜最大拡大の各倍率）
    selfTest: function () {
      var fit = computeFit();
      var scales = [ZOOM_MIN, 1.5, 2, 4, 6, ZOOM_MAX].map(function (m) { return fit.s * m; });
      var r = Geo.selfTest(world, scales);
      // 画面上の確認: 全体表示で全対象国の正解位置が地図領域内にある（＝トレイから運べる）
      world.targets.forEach(function (p, i) {
        var x = p.center[0] * fit.s + fit.tx, y = p.center[1] * fit.s + fit.ty;
        var inMap = x >= 0 && x <= L.W && y >= 0 && y < L.mapH;
        r.rows[i].tolPxAtFit = Math.round(Geo.snapTolerance(p, fit.s) * fit.s * 10) / 10;
        r.rows[i].targetVisibleAtFit = inMap;
        if (!inMap) { r.ok = false; r.errors.push(p.order + ' ' + p.nameJa + ': 全体表示で正解位置が地図の外'); r.rows[i].ok = false; }
      });
      if (typeof console.table === 'function') console.table(r.rows);
      console.log(r.ok ? '全' + r.count + 'か国 OK' : 'NG', r.errors);
      return r;
    },

    // 残りの国を、実際のドロップ処理（はめる判定込み）で順番にはめていく（untilPlaced を渡すとその数まで）
    autoSolve: async function (stepMs, untilPlaced) {
      stepMs = stepMs == null ? 160 : stepMs;
      untilPlaced = untilPlaced == null ? Infinity : untilPlaced;
      await ready;
      await waitIdle();
      fitView();
      while (!game.done) {
        await waitIdle();
        if (game.placed >= untilPlaced) break;
        var it = game.batch.filter(function (i) { return i.state === 'tray' && now() >= i.popT0; })[0];
        if (!it) { await sleep(40); continue; }
        grab(it, { pointerId: -1, clientX: it.cx, clientY: it.cy, pointerType: 'mouse' });
        startDrag(active); // 運ぶ（タップではない。BRIEF4）
        while (viewAnim && active && active.phase === 'held') await sleep(20); // 自動ズーム（BRIEF3）で寄り終わってから運ぶ
        var tg = toScreen(it.country.center[0], it.country.center[1]);
        var f = fingerFor(tg[0], tg[1], now() + LIFT_MS);
        active.fx = f.x;
        active.fy = f.y;
        await sleep(stepMs);
        if (!release(false)) throw new Error('はまらなかった: ' + it.country.order + ' ' + it.country.nameJa);
      }
      return window.WorldPuzzle.status();
    },

    // 自動テスト用の座標取得など
    debug: {
      touchLift: TOUCH_LIFT,
      layout: function () { return Object.assign({}, L); },
      view: function () { return Object.assign({}, view); },
      fit: fitView,
      // 経緯度 (lon, lat) を地図の中央に、全体表示の k 倍で表示する
      zoomTo: function (lon, lat, k) {
        var p = Geo.project(lon, lat);
        viewAnim = null;
        zoomHome = null;
        view.s = view.fitS * k;
        view.tx = L.W / 2 - p[0] * view.s;
        view.ty = L.mapH / 2 - p[1] * view.s;
        clampView();
        lastInputAt = 0;
        dirty.map = true;
        schedule();
        return Object.assign({}, view);
      },
      mapState: function () { return { current: mapIsCurrent(), transform: mapR.transform, rendered: { s: mapR.s, tx: mapR.tx, ty: mapR.ty, q: mapR.q } }; },
      trayPieces: function () {
        var t = now();
        return game.batch.map(function (it) {
          var b = it.country.coreBox, cell = it.cell;
          return {
            order: it.country.order, iso: it.country.iso, state: it.state, x: it.cx, y: it.cy, ts: it.ts, cell: cell.slice(),
            ready: t >= it.popT0 + POP_MS,
            // トレイでの主要部の大きさ[px]と、収める枠の大きさ[px]（均一表示の確認用）
            w: (b[2] - b[0]) * it.ts, h: (b[3] - b[1]) * it.ts,
            boxW: (cell[2] - cell[0]) - 2 * Math.min(28, (cell[2] - cell[0]) * 0.09), boxH: L.bodyH - 2 * Math.min(16, L.bodyH * 0.1)
          };
        });
      },
      target: targetInfo,
      // 経緯度の画面位置
      screenOf: function (lon, lat) { var p = Geo.project(lon, lat); var sc = toScreen(p[0], p[1]); return { x: sc[0], y: sc[1] }; },
      fingerFor: function (x, y) { return active && active.phase === 'held' ? fingerFor(x, y, now() + LIFT_MS) : null; },
      // 持っているピースの今の姿勢（倍率がトレイの均一表示〜地図の実寸のどこにいるか）
      // dragging: ドラッグが始まったか（false のまま離すとタップ。BRIEF4）、tap: タップで戻っている途中か
      held: function () {
        if (!active) return null;
        var pose = active.phase === 'held' ? heldPose(now()) : active.pose;
        return { order: active.country.order, phase: active.phase, x: pose.x, y: pose.y, s: pose.s, wrap: pose.wrap, trayS: active.it.ts, mapS: view.s * active.country.mag, approach: active.phase === 'held' ? approachOf(active) : null, dragging: !!active.dragging, tap: !!active.tap,
          // はまる感触（BRIEF7）: 吸い込まれる／戻る途中の進み k、沈んだ大きさの比 sink、影のずれ lift[px]
          k: active.k || 0, sink: pose.sink != null ? pose.sink : 1, lift: active.phase === 'held' ? HELD_LIFT : pose.lift,
          // ピースの主要部の画面上の範囲 [x0, y0, x1, y1]（やさしいモードの正解の光を、ピースに隠れていない所の画素で見るのに使う）
          box: coreScreenBox(active.country, pose.x, pose.y, pose.s) };
      },
      tapSlop: TAP_SLOP,
      // 国（iso）の内部の確かな1点の画面位置（最低サイズ化した国は拡大後）。wrapped なら反対の端のポリゴンのうち最大のもの
      insidePoint: function (iso, wrapped) {
        var c = world.byIso[iso];
        var list = wrapped ? c.parts.filter(function (x) { return c.core.indexOf(x) < 0; }) : c.parts;
        var part = list.reduce(function (m, x) { return !m || x.area > m.area ? x : m; }, null);
        if (!part) return null;
        var best = innerPoint(part);
        if (!best) return null;
        var m = c.mag, px = c.center[0] + (best.x - c.center[0]) * m, py = c.center[1] + (best.y - c.center[1]) * m;
        var sc = toScreen(px, py);
        return { x: sc[0], y: sc[1], wPx: best.w * m * view.s };
      },
      // 国 order の各ポリゴンの内側の1点（画面の位置。最低サイズ化した国は拡大後。BRIEF7 の「全ポリゴンが光る」の確認用）。
      // wrapped = 地図の反対の端に分かれた部分、wPx = その点を通る横の区間の幅[px]、inMap = 地図の部分に見えている
      partPoints: function (order) {
        var c = world.byOrder[order];
        if (!c) return [];
        return c.parts.map(function (part, i) {
          var b = innerPoint(part);
          if (!b) return null;
          var m = c.mag, sc = toScreen(c.center[0] + (b.x - c.center[0]) * m, c.center[1] + (b.y - c.center[1]) * m);
          return { part: i, wrapped: c.core.indexOf(part) < 0, x: sc[0], y: sc[1], wPx: b.w * m * view.s, area: part.area, inMap: sc[0] >= 0 && sc[0] <= L.W && sc[1] >= 0 && sc[1] < L.mapH };
        }).filter(Boolean);
      },
      // はまる感触（BRIEF7）: 時間・沈む大きさなどの定数、この回で出した回数（はまった数と同じになる）、いま出ている戻り・光
      snapFx: function () {
        var t = now();
        return {
          timing: { snap: SNAP_MS, settle: SETTLE_MS, flash: FLASH_MS, sink: SINK, sinkPx: SINK_PX, lift: HELD_LIFT, fill: FLASH_FILL, ringPx: FLASH_RING_PX.slice() },
          count: snapCount,
          settles: settles.map(function (S) { var k = clamp((t - S.t0) / SETTLE_MS, 0, 1); return { order: S.country.order, t0: S.t0, k: k, sink: S.sink, scale: settleScale(k, S.sink) }; }),
          flashes: flashes.map(function (f) { var k = clamp((t - f.t0) / FLASH_MS, 0, 1); return { order: f.country.order, t0: f.t0, k: k, alpha: flashAlpha(k) }; })
        };
      },
      // 国 order がいまの表示ではまるときに沈む大きさの比（SINK〜1）
      sinkOf: function (order) { var c = world.byOrder[order]; return c ? sinkOf(c) : null; },
      // 最後にはまったピースの記録（離してから光が消えるまで）。released = 離したときの時刻と姿勢、target = 正解位置（画面）、
      // placed = はまったフレームの時刻と正解位置、drawnAt = そのフレームで戻りと光を描き終えた時刻、ended = 光が消えたフレームの時刻、
      // frames = 描いたフレームごとの { t, view, active（吸い込まれる途中: k・x・y・s・sink・lift・wrap）, settle（戻り: t0・k・scale）,
      // flash（光: t0・k・alpha・ring）, px（traceSnap で指定した点と横1列の #fx の画素。戻りと光を描いた直後） }
      snapTrace: function () { return snapTrace ? JSON.parse(JSON.stringify(snapTrace)) : null; },
      // 戻り・光を描いた直後に #fx の画素を読む点と横1列（{ points: [[x, y], …], rows: [{ x0, x1, y }, …] }、null で読まない）。次に描くフレームから効く
      traceSnap: function (spec) {
        snapProbe = spec ? {
          points: (spec.points || []).map(function (q) { return [q[0], q[1]]; }),
          rows: (spec.rows || []).map(function (r) { return { x0: r.x0, x1: r.x1, y: r.y }; })
        } : null;
        return !!snapProbe;
      },
      // 地図の反対の端に分かれたポリゴン（±180度）の重心の画面位置と大きさ[px]
      wrappedParts: function (order) {
        var c = world.byOrder[order];
        return c.parts.filter(function (x) { return c.core.indexOf(x) < 0; }).map(function (x) {
          var sc = toScreen(x.cx, x.cy);
          return { x: sc[0], y: sc[1], w: (x.box[2] - x.box[0]) * view.s, h: (x.box[3] - x.box[1]) * view.s, lon: x.cx };
        });
      },
      magnified: function () {
        return world.targets.filter(function (c) { return c.mag > 1; }).map(function (c) { return { order: c.order, iso: c.iso, mag: c.mag, sidePx: Geo.shortSide(c) * c.mag * world.fitS }; });
      },
      countries: function () {
        return world.countries.map(function (c) { return { iso: c.iso, target: c.isTarget, japan: c.isJapan, placed: !!c.placed, layer: layerOf(c) }; });
      },
      // 地図キャンバスの画面 (x, y) の色 [r, g, b]（地図が今の view でくっきり描かれているときに使う）
      mapPixel: function (x, y) {
        var d = L.dpr, px = Math.round((x + L.M) * d), py = Math.round((y + L.M) * d);
        var a = mctx.getImageData(px, py, 1, 1).data;
        return [a[0], a[1], a[2]];
      },
      fxPixel: function (x, y) {
        var d = L.dpr, a = fctx.getImageData(Math.round(x * d), Math.round(y * d), 1, 1).data;
        return [a[0], a[1], a[2], a[3]];
      },
      trayPixel: function (x, y) {
        var d = L.dpr, a = tctx.getImageData(Math.round(x * d), Math.round((y - L.trayTop) * d), 1, 1).data;
        return [a[0], a[1], a[2]];
      },
      colors: COLORS,
      isIdle: function () { return !active && !game.dealAt; },
      // 難易度（BRIEF3）の確認用（やさしいモード中は easyParams: easy = true・snap = 吸着の倍率）
      levelParams: function () { return lv.P ? JSON.parse(JSON.stringify(lv.P)) : null; },
      // やさしいモード（BRIEF8）の正解の光: 最後に描いたフレームの状態（ドラッグ中でなければ null）。
      // { order, iso, d: ピースの中心と正解の位置の距離[px], r0: 光りはじめる距離, r1: はまる距離, k: 近さ 0〜1, ready: はまる範囲, alpha: 塗りの濃さ }
      // px は traceEasyGlow で指定した点と横1列の #fx の画素（光を塗った直後・ピースを描く前。readProbe と同じ形）
      easyGlow: function () { return easyGlow ? JSON.parse(JSON.stringify(easyGlow)) : null; },
      // 正解の光を塗った直後に #fx の画素を読む点と横1列（{ points: [[x, y], …], rows: [{ x0, x1, y }, …] }、null で読まない）。次に描くフレームから効く
      traceEasyGlow: function (spec) {
        easyProbe = spec ? {
          points: (spec.points || []).map(function (q) { return [q[0], q[1]]; }),
          rows: (spec.rows || []).map(function (r) { return { x0: r.x0, x1: r.x1, y: r.y }; })
        } : null;
        return !!easyProbe;
      },
      viewAnimating: function () { return !!viewAnim; },
      zoomHome: function () { return zoomHome ? Object.assign({}, zoomHome) : null; },
      // 国（order）を持ったときに自動ズームで寄る先の表示（今のレベルでズームしないときは null）
      zoomTarget: function (order) { var c = world.byOrder[order]; return c ? zoomTarget(c) : null; },
      glow: function () {
        var t = now();
        return glow ? { half: glow.half, order: glow.order, opacity: glow.opacity, duration: glow.duration, alpha: glowAlpha(t), ended: !!glow.end, rect: glowRect(glow.half) } : null;
      },
      // 最後に持ったときのヒントの光の記録（光を点けないレベルで持つと null）。frames は描いたフレームごとの
      // { el: 持ってからの経過[ms], alpha: 塗った不透明度, rect: 塗った範囲, px: traceGlow の点での #fx の不透明度[0–255] }
      glowTrace: function () { return glowTrace ? JSON.parse(JSON.stringify(glowTrace)) : null; },
      // 光を塗った直後に #fx の不透明度を読む画面の点 [[x, y], …]（null で読まない）。次に描くフレームから効く
      traceGlow: function (points) { glowProbe = points && points.length ? points.map(function (q) { return [q[0], q[1]]; }) : null; },
      borders: function () {
        return { mode: borderMode(), selected: selBorders ? (selBorders.all ? 'all' : Object.keys(selBorders.ids)) : null, faint: faintAlpha() };
      },
      // 国（order）の境界線の「周辺」（ISO。陸の隣国を近い順に。島国は海を挟んで最も近い国）
      near: function (order, k) { var c = world.byOrder[order]; return c ? Lv.nearIds(world, c, k) : null; },
      // 海岸線と国境の切り分けの結果（国境を隠すレベルで初めて作る）
      coastInfo: function (iso) {
        ensureBorders();
        var c = world.byIso[iso];
        if (!c) return null;
        var len = function (lines) { return (lines || []).reduce(function (s, l) { for (var i = 2; i < l.length; i += 2) s += Math.hypot(l[i] - l[i - 2], l[i + 1] - l[i - 1]); return s; }, 0); };
        return { coast: len(c.coastLines), inner: len(c.innerLines) };
      },
      // お助けアイコン（BRIEF5・BRIEF5R）の確認用。current = いま提示しているピース、fading = 消えている途中の前のピース。
      // icons の x, y は画面の位置、size は画面の大きさ[px]、wx, wy は投影座標、px は全体表示での大きさ、shown は出ているか
      hints: function () {
        var t = now();
        function desc(h) {
          if (!h) return null;
          var el = (h.end || t) - h.t0;
          return {
            order: h.order, iso: world.byOrder[h.order].iso, pass: h.pass, surround: h.surround, elapsed: el, until: h.until, ended: !!h.end,
            t0: h.t0, now: t, // 検証用: 提示を始めた時刻と、この問い合わせの時刻（ページの時計。debug.hintLog() の時刻と同じ物差し）
            cfg: Object.assign({}, h.cfg),
            icons: h.list.map(function (it) {
              var sc = toScreen(it.x, it.y);
              return {
                order: it.order, iso: it.iso, kind: it.kind, ring: it.ring, dir: it.dir || null, sub: !!it.sub, at: it.at,
                shown: it.at <= el && !h.end, loaded: !!(hintImg[it.order] && hintImg[it.order].ok),
                x: sc[0], y: sc[1], size: Hints ? hintSize(it) : 0, px: it.px, wx: it.x, wy: it.y, r: it.r, d: it.d
              };
            })
          };
        }
        return {
          enabled: hintsOn, ready: hintReady, current: desc(hint),
          fading: hintOld && t - hintOld.end < HINT_OUT_MS ? desc(hintOld) : null,
          tray: game.batch.map(function (it) { return { order: it.country.order, state: it.state }; }),
          passes: Object.assign({}, hintPass), auto: auto ? { pos: auto.pos, nextAt: auto.nextAt } : null, drawn: hintDrawn
        };
      },
      // 正解の国 order の pass 巡目の提示の予定（今のレベルの params().icons と全体表示の倍率で。置き場所は画面の位置も添える）
      hintPlan: function (order, pass) {
        if (!hintReady || !lv.P) return null;
        var pl = planFor(order), tl = timelineFor(lv.P.icons, order, pass || 1);
        return {
          order: order, surround: tl.surround, until: tl.until, reach: pl.reach, members: pl.members, adjacent: pl.adjacent, skipped: pl.skipped,
          icons: tl.icons.map(function (it) { var sc = toScreen(it.x, it.y); return { order: it.order, iso: it.iso, kind: it.kind, ring: it.ring, dir: it.dir || null, sub: !!it.sub, at: it.at, x: sc[0], y: sc[1], wx: it.x, wy: it.y, r: it.r, px: it.px, d: it.d }; })
        };
      },
      // 自動提示を止める／戻す（ほかの易化を確かめるときにアイコンを出さないように）
      autoHints: function (on) {
        hintsOn = !!on;
        if (!hintsOn) { endHints(now(), 'off'); hintOld = null; clearHintTimer(); }
        else if (!game.done && game.batch.length) restartHints(now()); // 戻したら左端のピースから
        hintSig = '!';
        schedule();
        return hintsOn;
      },
      // 自動提示の出来事の記録（hintNote の begin・draw・end・wake。時刻はページの時計）。e2e-icon.cjs が規定の時刻との突き合わせに使う
      hintLog: function () { return hintLog.slice(); },
      // #hint の画面 (x, y) の色 [r, g, b, a]（file:// で開いたときは SVG で汚染されていて読めないので null）
      hintPixel: function (x, y) {
        if (!hctx) return null;
        try { var d = L.dpr, a = hctx.getImageData(Math.round(x * d), Math.round(y * d), 1, 1).data; return [a[0], a[1], a[2], a[3]]; } catch (_) { return null; }
      },
      // 国 order の表示上の形（最低サイズ化した国は拡大後）の内側の点（画面の位置）。アイコンが正解の国に重なっていないかを見るのに使う
      countryPoints: function (order) {
        if (!hintReady) return [];
        var D = Hints.prepare(world).byOrder[order];
        return D ? D.all.map(function (p) { var sc = toScreen(p.x, p.y); return { x: sc[0], y: sc[1] }; }) : [];
      },
      // 38枚のアイコン画像の読み込みの状態
      hintIcons: function () {
        return Hints ? Hints.iconOrders().map(function (o) { var h = hintImg[o]; return { order: o, file: Hints.fileOf(o), ok: !!(h && h.ok), bad: !!(h && h.bad) }; }) : [];
      },
      hasConfetti: function () { return !!confetti; },
      confettiCount: function () { return confettiCount; },
      confettiAt: function () { return confettiAt; },
      // 描画の負荷計測[ms/回]。ブラウザは描画命令を溜めて後で描くことがあるので、1px 読み出して毎回描き切らせる。
      //   mapFull … 地図を全部描き直す（指を止めた／離したとき、国がはまったとき）
      //   mapLow  … パン・ピンチの途中で描いてある範囲が足りなくなったときの軽い描き直し（解像度を下げる）
      //   mapMove … パン・ピンチ中の1フレーム（CSS transform の更新のみ）
      //   piece   … ピース（ロシア）を持って動かす1フレーム（#fx の前回範囲を消して描く）
      benchmark: function (n) {
        n = n || 30;
        var t0 = now();
        for (var i = 0; i < n; i++) { renderMap(view, 1); mctx.getImageData(0, 0, 1, 1); }
        var mapFull = (now() - t0) / n;
        var tl = now();
        for (var il = 0; il < n; il++) { renderMap(view, lowQ()); mctx.getImageData(0, 0, 1, 1); }
        var mapLow = (now() - tl) / n;
        var t1 = now(), v0 = Object.assign({}, view);
        for (var j = 0; j < n; j++) { view.tx = v0.tx + (j % 10); applyMapTransform(); mapCanvas.getBoundingClientRect(); }
        var mapMove = (now() - t1) / n;
        view.tx = v0.tx;
        var p = world.byOrder[1];
        fxPrev = [0, 0, L.W, L.H];
        var saved = active;
        var t2 = now();
        for (var k = 0; k < n; k++) {
          active = { phase: 'return', country: p, it: { ts: 1 }, pose: { x: L.W / 2 + (k % 10), y: L.mapH / 2, s: view.s, wrap: 1 } };
          drawFx(t2);
          fctx.getImageData(0, 0, 1, 1);
        }
        var piece = (now() - t2) / n;
        active = saved;
        drawFx(now());
        renderMap(view, 1);
        schedule();
        return { mapFull: mapFull, mapLow: mapLow, mapMove: mapMove, piece: piece };
      }
    }
  };
})();
