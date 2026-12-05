// ヒントアイコン（ICON_BRIEF.md / BRIEF5 用）47県分の SVG を作る。
//
//   node tools/build-hint-icons.mjs
//
// 出力: hint_icons/icon_{県コード2桁}.svg と、48×48px で並べた確認用 hint_icons/contact_sheet.html
//
// 絵のきまり（47枚で統一する）:
//   - 64×64 の格子に描く。単一の被写体を画面いっぱいに置く。背景は透明。
//   - 輪郭はすべて同じ色・同じ太さの太線（OUT）。色は平らに塗る（グラデーションなし）。
//     光沢は白い平らな形1〜2個だけ。内側の線も太め（2.2 以上）にして、細かい模様は描かない。
//   - いちばん外側に白いふち（HALO）を付ける（シールのように、灰色の地図の上でも形が抜けて見える）。
//   - 色は下の PAL から選ぶ（鮮やかで、似た色を使い回して揃える）。
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT_DIR = new URL('../hint_icons/', import.meta.url);

const INK = '#2b2320';
const OUT = 3.2;   // 輪郭の太さ（64格子の単位。48px 表示で約 2.4px）
const HALO = 2.6;  // 白いふち（片側）
const PAL = {
  red: '#e8392f', redDark: '#b8231c', pink: '#ff9fb4', pinkDeep: '#f06a8a', orange: '#ff9a1f', orangeDark: '#e0740a',
  yellow: '#ffd43b', gold: '#f7c21b', goldDark: '#d99a0b', cream: '#fff6dc', white: '#ffffff',
  green: '#4cb648', greenDark: '#2e8b3a', greenLight: '#9edb5a', leaf: '#3faa45', lime: '#b7e15a',
  blue: '#3a86e0', blueLight: '#8fd0ff', navy: '#2f4f86', purple: '#7d3fb0', lavender: '#9a6be0', lavenderLight: '#c7a8f5',
  brown: '#9a5d2e', brownLight: '#c98a4b', tan: '#e7b878', sand: '#f3c86c', wood: '#d9a463',
  grey: '#9aa3ad', greyLight: '#cfd6dd', greyDark: '#5b6570', black: '#33343a', teal: '#5fa596', tealDark: '#467f73',
};

// ---------- 部品 ----------
const num = (v) => (typeof v === 'number' ? +v.toFixed(2) : v);
const attrs = (o) => Object.entries(o).filter(([, v]) => v != null).map(([k, v]) => `${k}="${num(v)}"`).join(' ');
// 輪郭付きの形
const S = (tag, a, fill, o = {}) => ({ kind: 'shape', tag, a, fill, halo: o.halo !== false, sw: o.sw || OUT });
const path = (d, fill, o) => S('path', { d }, fill, o);
const circle = (cx, cy, r, fill, o) => S('circle', { cx, cy, r }, fill, o);
const ellipse = (cx, cy, rx, ry, fill, o = {}) => S('ellipse', { cx, cy, rx, ry, transform: o.rot ? `rotate(${o.rot} ${cx} ${cy})` : null }, fill, o);
const rect = (x, y, w, h, r, fill, o) => S('rect', { x, y, width: w, height: h, rx: r || null }, fill, o);
// 輪郭なしの平らな形（内側の色分け・光沢）
const F = (tag, a, fill) => ({ kind: 'flat', tag, a, fill });
const fpath = (d, fill) => F('path', { d }, fill);
const fcircle = (cx, cy, r, fill) => F('circle', { cx, cy, r }, fill);
const fellipse = (cx, cy, rx, ry, fill, rot) => F('ellipse', { cx, cy, rx, ry, transform: rot ? `rotate(${rot} ${cx} ${cy})` : null }, fill);
const shine = (cx, cy, rx, ry, rot) => fellipse(cx, cy, rx, ry, PAL.white, rot);
// 内側の線（太め）
const line = (d, w = 2.4, color = INK) => ({ kind: 'line', d, w, color });
// 輪郭付きの太い線（茎・取っ手・ひもなど）
const tube = (d, color, w = 3.4) => ({ kind: 'tube', d, color, w });

// 点列 → 閉じたパス
const poly = (pts) => 'M' + pts.map((p) => p.map(num).join(' ')).join(' L') + ' Z';
const polyline = (pts) => 'M' + pts.map((p) => p.map(num).join(' ')).join(' L');
// 曲線上の点（3次ベジェ）
const bez = (p0, p1, p2, p3, t) => {
  const u = 1 - t;
  return [0, 1].map((i) => u * u * u * p0[i] + 3 * u * u * t * p1[i] + 3 * u * t * t * p2[i] + t * t * t * p3[i]);
};
// 中心線（3次ベジェ）に沿った、幅 w(t) の細長い形。bumps 個のこぶを両側に付ける
function sausage(c, w, bumps = 0, amp = 0, n = 90) {
  const P = (t) => bez(c[0], c[1], c[2], c[3], t);
  const left = [], right = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, p = P(t), q = P(Math.min(1, t + 0.001)), r = P(Math.max(0, t - 0.001));
    let dx = q[0] - r[0], dy = q[1] - r[1];
    const l = Math.hypot(dx, dy) || 1;
    dx /= l; dy /= l;
    const b = bumps ? amp * Math.abs(Math.sin(Math.PI * bumps * t)) : 0;
    const ww = w(t) + b;
    left.push([p[0] - dy * ww, p[1] + dx * ww]);
    right.push([p[0] + dy * ww, p[1] - dx * ww]);
  }
  return poly(left.concat(right.reverse()));
}
// うず巻き（アルキメデス）
function spiral(cx, cy, r0, r1, turns, a0 = 0, n = 160) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = a0 + t * turns * 2 * Math.PI, r = r0 + (r1 - r0) * t;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return polyline(pts);
}
// もみじの葉（5つの丸い裂片）
function maple(cx, cy, s) {
  // 5つのとがった裂片（角度は上=0、時計回り）と、下の葉柄の付け根
  const at = (deg, r) => { const a = (deg - 90) * Math.PI / 180; return [cx + Math.cos(a) * r * s, cy + Math.sin(a) * r * s]; };
  const lobes = [[-128, 0.68], [-64, 0.96], [0, 1.04], [64, 0.96], [128, 0.68]];
  const pts = [at(180 + 12, 0.2)];
  lobes.forEach(([deg, len], i) => {
    pts.push(at(deg - 24, len * 0.6), at(deg - 9, len * 0.8), at(deg - 15, len * 0.86), at(deg, len), at(deg + 15, len * 0.86), at(deg + 9, len * 0.8), at(deg + 24, len * 0.6));
    if (lobes[i + 1]) pts.push(at((deg + lobes[i + 1][0]) / 2, 0.34));
  });
  pts.push(at(180 - 12, 0.2));
  return poly(pts);
}

// ---------- 47県 ----------
const ICONS = {};

// 01 北海道: ラベンダーの花束
ICONS[1] = (() => {
  const spike = (x0, y0, x1, y1, n, r0, r1) => {
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const t = i / (n - 1), x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, r = r0 + (r1 - r0) * t;
      out.push(circle(x, y, r, i % 2 ? PAL.lavender : PAL.purple, { sw: 2.6 }));
    }
    return out;
  };
  return [
    tube('M32 47 L18 26', PAL.green, 3.2), tube('M32 47 L32 22', PAL.green, 3.2), tube('M32 47 L46 26', PAL.green, 3.2),
    tube('M32 47 L27 59', PAL.green, 3.2), tube('M32 47 L37 59', PAL.green, 3.2),
    ...spike(19, 28, 10, 8, 4, 6, 4),
    ...spike(45, 28, 54, 8, 4, 6, 4),
    ...spike(32, 26, 32, 6, 4, 6.5, 4.2),
    path('M32 46 C 26 40, 18 41, 19 47 C 20 52, 27 51, 32 47 C 37 51, 44 52, 45 47 C 46 41, 38 40, 32 46 Z', PAL.yellow),
    circle(32, 47, 3.6, PAL.orange),
  ];
})();

// 02 青森: りんご
ICONS[2] = [
  tube('M32 20 C 32 14, 33 10, 35 7', PAL.brown, 3.2),
  path('M34 14 C 37 6, 46 4, 52 7 C 49 14, 41 17, 34 14 Z', PAL.leaf),
  path('M32 19 C 24 12, 8 14, 8 32 C 8 48, 20 59, 32 55 C 44 59, 56 48, 56 32 C 56 14, 40 12, 32 19 Z', PAL.red),
  shine(19, 30, 3.2, 6.5, 20),
];

// 03 岩手: 南部鉄器の鉄瓶
ICONS[3] = [
  tube('M15 30 C 13 6, 51 6, 49 30', PAL.black, 4),
  path('M15 39 C 9 37, 6 31, 4 25 L10 23 C 11 28, 14 31, 17 32 Z', PAL.greyDark),
  path('M11 41 C 11 28, 21 24, 32 24 C 43 24, 53 28, 53 41 C 53 53, 44 58, 32 58 C 20 58, 11 53, 11 41 Z', PAL.greyDark),
  ...[[20, 36], [27, 35], [34, 35], [41, 35], [47, 37], [17, 44], [24, 43], [31, 43], [38, 43], [45, 44]].map(([x, y]) => fcircle(x, y, 2.1, '#7d8893')),
  ellipse(32, 25, 12, 4, '#6b7580'),
  circle(32, 19.5, 3.4, PAL.greyDark),
  shine(18, 46, 2.2, 5, 15),
];

// 04 宮城: こけし（ずんだ餅は 48px だと緑のかたまりにしか見えないため、宮城の名産のこけしに変更）
ICONS[4] = [
  path('M21 31 L43 31 C 45 41, 46 51, 45 59 L19 59 C 18 51, 19 41, 21 31 Z', PAL.red),
  fpath('M19.4 53 L44.6 53 L45 59 L19 59 Z', PAL.black),
  line('M19.4 53 L44.6 53', 2.4),
  ...[0, 72, 144, 216, 288].map((a) => { const r = a * Math.PI / 180; return circle(32 + Math.sin(r) * 5.2, 42 - Math.cos(r) * 5.2, 3.8, PAL.yellow, { sw: 2.2, halo: false }); }),
  circle(32, 42, 2.8, PAL.orange, { sw: 2.2, halo: false }),
  circle(32, 19, 14.5, '#fde2c6'),
  path('M17.5 19 C 17.5 9, 24 4.5, 32 4.5 C 40 4.5, 46.5 9, 46.5 19 C 44 15, 41 14.5, 38 16 C 36 13.5, 34 13, 32 15 C 30 13, 28 13.5, 26 16 C 23 14.5, 20 15, 17.5 19 Z', PAL.black),
  path('M17.6 19.5 C 17 24, 18 28, 21 30 L22 21 Z M46.4 19.5 C 47 24, 46 28, 43 30 L42 21 Z', PAL.black, { sw: 2.4 }),
  ellipse(21, 8.5, 3.4, 2.4, PAL.red, { rot: -30, sw: 2.2 }), ellipse(43, 8.5, 3.4, 2.4, PAL.red, { rot: 30, sw: 2.2 }),
  line('M24.5 22 C 26 23.5, 28 23.5, 29.5 22 M34.5 22 C 36 23.5, 38 23.5, 39.5 22', 2.4),
  fellipse(32, 28.4, 2.2, 1.5, PAL.red),
  fellipse(23.5, 26.5, 2.8, 1.8, '#ffb3b3'), fellipse(40.5, 26.5, 2.8, 1.8, '#ffb3b3'),
];

// 05 秋田: 秋田犬
ICONS[5] = [
  path('M11 30 L14 6 L29 19 Z', '#e48a33'),
  path('M53 30 L50 6 L35 19 Z', '#e48a33'),
  fpath('M15 23 L16.5 12 L24 19 Z', '#f8c890'),
  fpath('M49 23 L47.5 12 L40 19 Z', '#f8c890'),
  path('M32 15 C 46 15, 56 24, 56 38 C 56 51, 45 58, 32 58 C 19 58, 8 51, 8 38 C 8 24, 18 15, 32 15 Z', '#e48a33'),
  fpath('M10 40 C 14 33, 24 34, 32 40 C 40 34, 50 33, 54 40 C 54 51, 44 56.5, 32 56.5 C 20 56.5, 10 51, 10 40 Z', PAL.white),
  fellipse(22, 27, 3.6, 2.4, PAL.white), fellipse(42, 27, 3.6, 2.4, PAL.white),
  circle(23, 33, 2.8, INK, { sw: 1, halo: false }), circle(41, 33, 2.8, INK, { sw: 1, halo: false }),
  ellipse(32, 42, 4.6, 3.4, INK, { sw: 1, halo: false }),
  line('M32 45 L32 48 M26 49 C 28 52, 31 51, 32 48 C 33 51, 36 52, 38 49', 2.4),
];

// 06 山形: さくらんぼ
ICONS[6] = [
  tube('M19 41 C 21 26, 30 14, 38 7', PAL.greenDark, 3),
  tube('M45 42 C 44 28, 41 16, 38 7', PAL.greenDark, 3),
  path('M38 8 C 44 2, 54 3, 58 8 C 52 13, 44 13, 38 8 Z', PAL.leaf),
  circle(18, 46, 12.5, PAL.red),
  circle(45, 47, 12.5, PAL.red),
  shine(13, 42, 2.4, 4, 25), shine(40, 43, 2.4, 4, 25),
];

// 07 福島: 桃
ICONS[7] = [
  path('M31 15 C 24 5, 13 6, 9 10 C 15 17, 25 18, 31 15 Z', PAL.leaf),
  path('M33 15 C 40 5, 51 6, 55 10 C 49 17, 39 18, 33 15 Z', PAL.leaf),
  path('M32 16 C 20 10, 7 18, 7 34 C 7 49, 18 58, 32 58 C 46 58, 57 49, 57 34 C 57 18, 44 10, 32 16 Z', PAL.pink),
  fpath('M36 20 C 48 20, 54 30, 53 40 C 51 50, 44 55, 37 55 C 41 46, 41 30, 36 20 Z', PAL.pinkDeep),
  line('M32 17 C 26 26, 26 42, 31 54', 2.6),
  shine(17, 32, 2.8, 5.5, 15),
];

// 08 茨城: メロン（まるごと＋切ったひと切れ）
ICONS[8] = [
  tube('M25 12 L25 5.5 M19 5.5 L31 5.5', PAL.greenDark, 3.2),
  circle(25, 30, 19, '#93c457'),
  line('M12 22 C 18 26, 18 34, 13 40 M19 14 C 23 20, 29 20, 34 13 M38 20 C 33 26, 33 34, 38 41 M19 27 C 23 30, 28 30, 32 27 M17 41 C 22 37, 28 37, 33 40 M25 22 C 22 28, 22 34, 25 38', 2.4, '#e4f4c6'),
  shine(15, 24, 1.8, 3.8, 30),
  path('M21 42 L60 42 C 58 54, 48 60, 40 60 C 32 60, 23 54, 21 42 Z', '#6fae3b'),
  path('M25 42 L56 42 C 54 51, 47 56, 40.5 56 C 34 56, 27 51, 25 42 Z', '#d7f2a2', { halo: false }),
  fpath('M28 42 L53 42 C 51 46.5, 46 49, 40.5 49 C 35 49, 30 46.5, 28 42 Z', '#f6e7a6'),
  ...[[33, 44.6], [38, 46], [43, 46], [48, 44.6]].map(([x, y]) => fellipse(x, y, 1.3, 2, '#c9a24a')),
  line('M21 42 L60 42', 2.4),
];

// 09 栃木: いちご
ICONS[9] = [
  path('M32 59 C 18 53, 8 39, 9 27 C 10 18, 20 15, 32 18 C 44 15, 54 18, 55 27 C 56 39, 46 53, 32 59 Z', PAL.red),
  ...[[20, 28], [32, 30], [44, 28], [25, 40], [39, 40], [32, 50], [16, 37], [48, 37]].map(([x, y]) => fellipse(x, y, 1.7, 2.5, PAL.yellow)),
  path('M32 13 L36 19 L46 15 L41 22 L48 26 L38 26 L32 31 L26 26 L16 26 L23 22 L18 15 L28 19 Z', PAL.leaf),
  tube('M32 17 L33 6', PAL.greenDark, 3),
  shine(17, 25, 2.2, 3.8, 30),
];

// 10 群馬: 高崎だるま
ICONS[10] = [
  path('M32 5 C 47 5, 57 18, 57 34 C 57 50, 47 59, 32 59 C 17 59, 7 50, 7 34 C 7 18, 17 5, 32 5 Z', PAL.red),
  path('M32 15 C 41 15, 46 21, 46 29 C 46 37, 40 41, 32 41 C 24 41, 18 37, 18 29 C 18 21, 23 15, 32 15 Z', PAL.cream),
  circle(26, 27, 4, PAL.white, { sw: 2.4, halo: false }), circle(38, 27, 4, PAL.white, { sw: 2.4, halo: false }),
  circle(26, 27, 2.6, INK, { sw: 0.5, halo: false }),
  line('M20 21 C 23 17, 28 17, 30 20 M44 21 C 41 17, 36 17, 34 20', 3),
  line('M25 35 C 28 32, 31 33, 32 35 C 33 33, 36 32, 39 35', 3),
  path('M20 50 C 22 45, 27 45, 29 50 C 27 54, 22 54, 20 50 Z', PAL.gold, { sw: 2.4, halo: false }),
  path('M35 50 C 37 45, 42 45, 44 50 C 42 54, 37 54, 35 50 Z', PAL.gold, { sw: 2.4, halo: false }),
  shine(13, 30, 2.2, 6, 10),
];

// 11 埼玉: 草加せんべい（のり付き）
ICONS[11] = [
  ellipse(32, 37, 27, 19, '#a86a28'),
  ellipse(32, 32, 27, 19, '#d08f40'),
  ...[[16, 27, 2.6], [44, 22, 2.2], [17, 38, 2.2], [49, 36, 2.8], [21, 45, 2], [45, 44, 2]].map(([x, y, r]) => fellipse(x, y, r * 1.1, r * 0.8, '#a86a28')),
  path('M25 13.4 A27 19 0 0 1 39 13.1 L39 50.9 L39 55.6 A27 19 0 0 1 25 55.4 Z', '#22382c', { halo: false }),
  line('M25 50.6 A27 19 0 0 0 39 50.9', 2.2, '#4d6b58'),
  shine(14, 28, 2, 4.4, 50),
];

// 12 千葉: 落花生
ICONS[12] = [
  path('M32 5 C 43 5, 47 13, 45 21 C 44 26, 40 28, 40 32 C 40 36, 47 40, 46 48 C 45 56, 39 60, 32 60 C 25 60, 19 56, 18 48 C 17 40, 24 36, 24 32 C 24 28, 20 26, 19 21 C 17 13, 21 5, 32 5 Z', PAL.tan, { }),
  line('M27 11 C 25 16, 25 22, 28 27 M37 11 C 39 16, 39 22, 36 27 M26 39 C 24 45, 25 51, 28 55 M38 39 C 40 45, 39 51, 36 55 M24 18 L40 18 M23 46 L41 46', 2.4, '#b9874a'),
].map((e) => (e.kind === 'shape' ? { ...e, a: { ...e.a, transform: 'rotate(-35 32 32)' } } : e.kind === 'line' ? { ...e, transform: 'rotate(-35 32 32)' } : e));

// 13 東京: 東京タワー
ICONS[13] = [
  tube('M32 11 L32 3.5', PAL.red, 2.6),
  path('M10 60 L24 33 L40 33 L54 60 L44 60 C 41 52, 37 49, 32 49 C 27 49, 23 52, 20 60 Z', '#f0542a'),
  fpath('M20.4 41 L43.6 41 L45.7 45 L18.3 45 Z', PAL.white),
  line('M19.6 41 L44.4 41 M17.6 45 L46.4 45', 2.2),
  path('M25 30 L29 14 L35 14 L39 30 Z', '#f0542a'),
  fpath('M26.8 22.5 L37.2 22.5 L37.9 25.5 L26.1 25.5 Z', PAL.white),
  line('M26.8 22.5 L37.2 22.5 M26.1 25.5 L37.9 25.5', 2.2),
  rect(20, 28, 24, 7, 1.5, PAL.white),
  rect(26.5, 11, 11, 5, 1.2, PAL.white),
];

// 14 神奈川: 鎌倉の大仏
ICONS[14] = [
  path('M6 60 C 6 45, 17 36, 32 36 C 47 36, 58 45, 58 60 Z', PAL.teal),
  line('M20 41 C 24 46, 26 52, 25 60 M44 41 C 40 46, 38 52, 39 60', 2.4, PAL.tealDark),
  ellipse(32, 53, 11, 5, PAL.teal),
  ellipse(17, 25, 4, 9, PAL.teal, { rot: -8 }), ellipse(47, 25, 4, 9, PAL.teal, { rot: 8 }),
  circle(32, 10, 6, PAL.tealDark),
  path('M32 9 C 42 9, 47 16, 47 24 C 47 33, 40 39, 32 39 C 24 39, 17 33, 17 24 C 17 16, 22 9, 32 9 Z', PAL.teal),
  fpath('M18 21 C 18 13, 24 9, 32 9 C 40 9, 46 13, 46 21 C 43 18, 40 20, 37 18 C 34 20, 30 20, 27 18 C 24 20, 21 18, 18 21 Z', PAL.tealDark),
  line('M23 25 C 25 27.5, 28 27.5, 30 25 M34 25 C 36 27.5, 39 27.5, 41 25 M30 33 C 31 34, 33 34, 34 33', 2.4),
  fcircle(32, 21.5, 1.4, INK),
];

// 15 新潟: 笹団子
ICONS[15] = (() => {
  const g = 'rotate(-28 32 32)';
  const leafA = path('M2 33 C 12 11, 52 11, 62 31 C 52 53, 12 55, 2 33 Z', PAL.greenDark);
  const leafB = path('M6 29 C 16 16, 48 16, 58 27 C 48 43, 16 45, 6 29 Z', '#58bd4c');
  const vein = line('M9 29.5 C 24 24.5, 40 24.5, 55 27.5', 2.4, PAL.greenDark);
  const ties = [21, 32, 43].map((x) => tube(`M${x} 15 C ${x - 4} 24, ${x - 4} 40, ${x} 49`, '#e8d48e', 3.2));
  return [leafA, leafB, vein, ...ties].map((e) => ({ ...e, transform: g }));
})();

// 16 富山: チューリップ
ICONS[16] = [
  path('M31 59 C 19 54, 12 42, 14 31 C 22 37, 28 46, 31 59 Z', PAL.leaf),
  path('M33 59 C 45 54, 52 42, 50 31 C 42 37, 36 46, 33 59 Z', PAL.leaf),
  tube('M32 59 L32 34', PAL.greenDark, 3.4),
  path('M17 12 L24 20 L32 8 L40 20 L47 12 C 50 28, 43 38, 32 38 C 21 38, 14 28, 17 12 Z', PAL.red),
  line('M24 20 C 25 28, 28 34, 32 37 M40 20 C 39 28, 36 34, 32 37', 2.4),
  shine(21, 24, 1.8, 4, 10),
];

// 17 石川: 金箔ソフトクリーム
ICONS[17] = [
  path('M19 33 L45 33 L32 61 Z', '#e2a45a'),
  line('M24 38 L33 54 M30 36 L37 46 M40 38 L31 54 M34 36 L27 46', 2.2, '#b97934'),
  path('M15 34 C 11 28, 15 22, 21 22 C 19 15, 25 11, 31 12 C 31 6, 37 3, 40 5 C 38 9, 43 11, 43 16 C 49 16, 53 25, 49 34 Z', PAL.gold),
  line('M18 27 C 26 30, 38 30, 46 25 M23 19 C 29 21, 37 21, 41 17', 2.4, PAL.goldDark),
  fpath('M24 16 L28 14 L27 19 Z', '#fff1a6'),
  fpath('M38 24 L43 22 L42 28 Z', '#fff1a6'),
  path('M54 8 L56 12 L60 14 L56 16 L54 20 L52 16 L48 14 L52 12 Z', PAL.yellow, { sw: 2.2 }),
];

// 18 福井: 恐竜
ICONS[18] = [
  path('M4 49 C 12 46, 18 41, 22 36 L28 46 C 20 51, 12 53, 4 49 Z', PAL.green),
  rect(22, 46, 8, 12, 3, PAL.green), rect(35, 46, 8, 12, 3, PAL.green),
  path('M26 23 L23 17 L29 19 Z M21 30 L16 26 L22 25 Z', '#f6a623', { sw: 2.4 }),
  ellipse(31, 39, 14, 12, PAL.green, { rot: -25 }),
  fellipse(35, 42, 7, 8, '#c9ec9b', -25),
  path('M33 31 C 31 21, 34 10, 44 8 C 53 6, 60 11, 60 18 C 60 24, 55 27, 49 27 L45 27 C 44 31, 43 34, 42 37 Z', PAL.green),
  tube('M43 36 L48 39', PAL.green, 3),
  circle(48, 15, 3, PAL.white, { sw: 2, halo: false }), fcircle(49, 15, 1.6, INK),
  line('M50 23 L59 21', 2.4),
  fpath('M52 22.6 L54.2 22.2 L53.3 24.6 Z', PAL.white),
];

// 19 山梨: ぶどう（紫）
const grapes = (fill, sh) => [
  tube('M32 14 C 32 10, 33 7, 35 4.5', PAL.brown, 3),
  path('M34 10 C 38 3, 50 2, 56 6 C 54 8, 57 12, 55 14 C 50 15, 46 12, 34 10 Z', PAL.leaf),
  ...[[15, 20], [26, 18], [38, 18], [49, 20], [20, 30], [32, 29], [44, 30], [26, 40], [38, 40], [32, 51]].map(([x, y]) => circle(x, y, 6.6, fill, { sw: 2.8 })),
  ...[[13, 17], [24, 15], [36, 15], [47, 17], [18, 27], [30, 26], [42, 27], [24, 37], [36, 37], [30, 48]].map(([x, y]) => fcircle(x, y, 1.6, sh)),
];
ICONS[19] = grapes(PAL.purple, '#c9a4ec');

// 20 長野: 松本城（黒い天守）
ICONS[20] = [
  path('M9 60 L13 50 L51 50 L55 60 Z', '#b3b6ba'),
  line('M17 55 L47 55', 2.2, '#8c9096'),
  rect(15, 41, 34, 9, 0, PAL.black),
  ...[19, 27, 35, 42].map((x) => fpath(`M${x} 44 h3.4 v3 h-3.4 Z`, PAL.white)),
  path('M6 42 C 11 41, 14 38, 16 35 L48 35 C 50 38, 53 41, 58 42 Z', '#3a3d46'),
  rect(19, 28, 26, 7, 0, PAL.black),
  fpath('M19 28 h26 v2.6 h-26 Z', PAL.white),
  path('M11 29.5 C 15 28.5, 18 25.5, 20 22.5 L44 22.5 C 46 25.5, 49 28.5, 53 29.5 Z', '#3a3d46'),
  rect(23, 16, 18, 6.5, 0, PAL.black),
  fpath('M23 16 h18 v2.4 h-18 Z', PAL.white),
  path('M16 17 C 20 16, 23 13, 25 9 L39 9 C 41 13, 44 16, 48 17 Z', '#3a3d46'),
  path('M24 9 L26 4.8 L28.4 8.2 Z M40 9 L38 4.8 L35.6 8.2 Z', PAL.gold, { sw: 2 }),
];

// 21 岐阜: 合掌造りの家
ICONS[21] = [
  path('M32 4 L60 49 L4 49 Z', '#c99a4e'),
  path('M32 4 L39 15.5 L25 15.5 Z', PAL.white, { halo: false }),
  path('M32 18 L47 44 L17 44 Z', '#8b5a2b', { halo: false }),
  ...[[29.5, 26], [24.5, 35], [30, 35], [35.5, 35]].map(([x, y]) => rect(x, y, 5, 5, 0.6, PAL.cream, { sw: 2, halo: false })),
  line('M4 49 L60 49', 3),
  rect(9, 49, 46, 10, 0, '#8b5a2b'),
  ...[13, 24, 35, 46].map((x) => rect(x, 52, 6, 5, 0.6, PAL.cream, { sw: 2, halo: false })),
];

// 22 静岡: 富士山
ICONS[22] = [
  path('M4 56 L25 15 C 28 10.5, 36 10.5, 39 15 L60 56 Z', '#3f7fd8'),
  path('M25 15 C 28 10.5, 36 10.5, 39 15 L46 28.5 L41 25.5 L37 30 L32 25 L27 30 L23 25.5 L18 28.5 Z', PAL.white),
  fpath('M42 33 L50 48 L45 46 Z', '#6aa1ea'),
];

// 23 愛知: 名古屋城の金のしゃちほこ（城は松本城・姫路城と並ぶと見分けにくいので、名古屋城の目印の金のしゃちほこを描く）
ICONS[23] = [
  rect(4, 53, 56, 7, 2, '#4a4f5c'),
  path('M47 21 L55 18 L52 25 Z M50 31 L58 30 L53 37 Z M47 41 L55 43 L48 47 Z', '#f59f00', { sw: 2.4 }),
  path('M36 15 C 29 12, 26 6, 28 3.5 C 32 5.5, 35 8, 38 10 C 40 6, 44 3.5, 49 4 C 47 9, 45 12, 42 13 Z', PAL.gold),
  path('M7 47 C 12 37, 25 38, 32 32 C 37 27, 38 20, 35 15 L42 12 C 51 20, 53 34, 47 44 C 41 53, 27 56, 15 55 C 10 54, 7 51, 7 47 Z', PAL.gold),
  line('M33 38 C 36 41, 37 45, 36 49 M39 31 C 42 34, 44 38, 43 42 M42 22 C 45 25, 47 29, 47 33', 2.4, PAL.goldDark),
  path('M24 50 C 26 56, 33 59, 39 57 C 35 55, 32 53, 31 49 Z', '#f59f00', { sw: 2.4 }),
  path('M7 47 C 10 49, 14 50, 18 49 L18 52.5 C 14 53.5, 10 52.5, 7.5 51 Z', PAL.red, { sw: 2.2, halo: false }),
  fpath('M9 48.2 L11.5 48.9 L10.2 51 Z M13.5 49.4 L16 49.5 L14.8 51.6 Z', PAL.white),
  circle(17, 43, 4.2, PAL.white, { sw: 2.4, halo: false }), fcircle(16.2, 43.2, 2.3, INK),
  line('M12 37.5 C 15 36, 19 36, 22 38', 2.8),
];

// 24 三重: 伊勢海老
ICONS[24] = [
  tube('M27 14 C 18 10, 8 16, 5 30', '#e2492d', 3), tube('M37 14 C 46 10, 56 16, 59 30', '#e2492d', 3),
  tube('M22 28 L13 30 M21 34 L12 38 M22 40 L14 45 M42 28 L51 30 M43 34 L52 38 M42 40 L50 45', '#e2492d', 2.6),
  path('M24 55 C 20 60, 26 62, 32 58 C 38 62, 44 60, 40 55 Z', '#e2492d'),
  path('M26 44 L38 44 L37 50 L27 50 Z', '#ef6a3e'), path('M26.5 49 L37.5 49 L36 55 L28 55 Z', '#ef6a3e'),
  path('M25 38 L39 38 L38.5 44.5 L25.5 44.5 Z', '#ef6a3e'),
  path('M32 9 C 40 9, 43 15, 43 24 C 43 32, 40 38, 32 38 C 24 38, 21 32, 21 24 C 21 15, 24 9, 32 9 Z', '#e2492d'),
  ...[[26, 16], [32, 14], [38, 16], [27, 24], [37, 24], [32, 21]].map(([x, y]) => fcircle(x, y, 1.6, '#ffb08f')),
  circle(28, 9, 2.6, INK, { sw: 1, halo: false }), circle(36, 9, 2.6, INK, { sw: 1, halo: false }),
];

// 25 滋賀: 信楽焼のたぬき
ICONS[25] = [
  ellipse(32, 46, 17, 14, '#9b6a3c'),
  ellipse(32, 48, 11.5, 10, '#f5e3c2'),
  ellipse(22, 59, 6, 3, '#9b6a3c'), ellipse(42, 59, 6, 3, '#9b6a3c'),
  path('M48 40 C 46 36, 49 33, 51 33 C 53 33, 56 36, 54 40 C 59 44, 58 54, 51 54 C 44 54, 43 44, 48 40 Z', PAL.cream),
  circle(47, 44, 4, '#9b6a3c'),
  ellipse(32, 11, 17, 6, '#d8a84e'),
  ellipse(32, 9, 7, 4, '#d8a84e', { sw: 2.6 }),
  circle(21, 17, 4, '#9b6a3c'), circle(43, 17, 4, '#9b6a3c'),
  circle(32, 25, 11.5, '#9b6a3c'),
  fellipse(26, 24, 4, 3.4, '#5a3a1e', -15), fellipse(38, 24, 4, 3.4, '#5a3a1e', 15),
  fellipse(32, 30, 6.5, 4.5, '#f5e3c2'),
  fcircle(26.5, 23.5, 1.5, PAL.white), fcircle(37.5, 23.5, 1.5, PAL.white),
  ellipse(32, 28, 2.6, 2, INK, { sw: 0.5, halo: false }),
];

// 26 京都: 金閣寺
ICONS[26] = [
  path('M7 58 L57 58 L57 54 L7 54 Z', '#7a5a3a'),
  rect(13, 42, 38, 12, 0, '#c9965c'),
  ...[17, 26, 35, 44].map((x) => rect(x, 45, 4.5, 6, 0.5, PAL.cream, { sw: 2, halo: false })),
  path('M7 43 C 11 42, 13 40, 14 38 L50 38 C 51 40, 53 42, 57 43 Z', '#4a3b2a'),
  rect(14, 29, 36, 9, 0, PAL.gold),
  line('M23 30 L23 37 M32 30 L32 37 M41 30 L41 37', 2.2, PAL.goldDark),
  path('M6 30 C 11 29, 15 26, 17 23 L47 23 C 49 26, 53 29, 58 30 Z', '#4a3b2a'),
  rect(22, 16, 20, 7, 0, PAL.gold),
  path('M12 17 C 18 16, 24 12, 28 8 L36 8 C 40 12, 46 16, 52 17 Z', '#4a3b2a'),
  path('M30 8 C 29 5, 31 3, 33 4 C 35 3, 37 6, 34 8 Z', PAL.gold, { sw: 2.2 }),
];

// 27 大阪: たこ焼き
ICONS[27] = [
  path('M5 39 L59 39 L53 57 L11 57 Z', '#ead2a0'),
  line('M5 39 L59 39', 2.4),
  tube('M40 24 L55 6', '#e9cf9b', 2.4),
  circle(17, 37, 11, '#d9873a'), circle(47, 37, 11, '#d9873a'), circle(32, 32, 12, '#d9873a'),
  fpath('M8 33 C 10 26, 22 24, 26 32 C 22 30, 14 30, 8 33 Z', '#6a3518'),
  fpath('M38 33 C 40 26, 52 24, 56 32 C 52 30, 44 30, 38 33 Z', '#6a3518'),
  fpath('M21 27 C 24 19, 40 19, 43 27 C 38 24, 26 24, 21 27 Z', '#6a3518'),
  path('M7 31 C 10 26, 13 32, 17 27 C 20 22, 24 30, 27 24 C 30 19, 34 27, 37 22 C 40 18, 44 27, 47 24 C 50 21, 53 28, 57 30', 'none', { halo: false, sw: 6 }),
  line('M7 31 C 10 26, 13 32, 17 27 C 20 22, 24 30, 27 24 C 30 19, 34 27, 37 22 C 40 18, 44 27, 47 24 C 50 21, 53 28, 57 30', 3.2, PAL.cream),
  ...[[13, 40], [21, 42], [30, 39], [36, 43], [44, 41], [51, 43]].map(([x, y]) => fcircle(x, y, 1.5, '#3e8f3a')),
];

// 28 兵庫: 姫路城（白い天守）
ICONS[28] = [
  path('M4 60 L9 51 L55 51 L60 60 Z', '#b3b6ba'),
  line('M13 55.5 L51 55.5', 2.2, '#8c9096'),
  rect(11, 44, 42, 7, 0, PAL.white),
  ...[16, 25, 35, 44].map((x) => fpath(`M${x} 46 h3.4 v3 h-3.4 Z`, '#8d97a6')),
  path('M4 45 C 9 44, 12 41, 14 38 L50 38 C 52 41, 55 44, 60 45 Z', '#a9b5c4'),
  path('M23 38 L32 31.5 L41 38 Z', PAL.white, { sw: 2.6 }),
  rect(16, 31, 32, 7, 0, PAL.white),
  path('M8 32 C 13 31, 16 28, 18 25 L46 25 C 48 28, 51 31, 56 32 Z', '#a9b5c4'),
  path('M13 25 L18.5 19.5 L24 25 Z M40 25 L45.5 19.5 L51 25 Z', PAL.white, { sw: 2.6 }),
  rect(22, 18, 20, 7, 0, PAL.white),
  path('M15 19 C 19 18, 22 15, 24 11 L40 11 C 42 15, 45 18, 49 19 Z', '#a9b5c4'),
  path('M26.5 11 L32 5.5 L37.5 11 Z', PAL.white, { sw: 2.4 }),
];

// 29 奈良: 鹿
ICONS[29] = [
  tube('M25 17 C 22 11, 18 8, 14 5 M21 11 L12 13 M39 17 C 42 11, 46 8, 50 5 M43 11 L52 13', PAL.cream, 3.6),
  ellipse(13, 27, 9.5, 4.5, '#b9773b', { rot: 20 }), ellipse(51, 27, 9.5, 4.5, '#b9773b', { rot: -20 }),
  fellipse(13, 27, 5.5, 2, '#f4b3a6', 20), fellipse(51, 27, 5.5, 2, '#f4b3a6', -20),
  path('M32 14 C 42 14, 46 20, 45 28 C 44 38, 41 48, 38 52 C 36 56, 28 56, 26 52 C 23 48, 20 38, 19 28 C 18 20, 22 14, 32 14 Z', '#b9773b'),
  fellipse(32, 49, 7, 6, '#f3e2c7'),
  ellipse(32, 46, 3.4, 2.6, INK, { sw: 0.5, halo: false }),
  circle(25, 31, 2.8, INK, { sw: 0.5, halo: false }), circle(39, 31, 2.8, INK, { sw: 0.5, halo: false }),
  fcircle(26, 30, 1, PAL.white), fcircle(40, 30, 1, PAL.white),
];

// 30 和歌山: パンダ
ICONS[30] = [
  circle(14, 15, 7.5, PAL.black), circle(50, 15, 7.5, PAL.black),
  path('M32 12 C 47 12, 57 22, 57 36 C 57 50, 46 58, 32 58 C 18 58, 7 50, 7 36 C 7 22, 17 12, 32 12 Z', PAL.white),
  fellipse(22, 34, 6, 8, INK, 40), fellipse(42, 34, 6, 8, INK, -40),
  fcircle(23, 32.5, 2.2, PAL.white), fcircle(41, 32.5, 2.2, PAL.white),
  ellipse(32, 43, 3.8, 2.8, INK, { sw: 0.5, halo: false }),
  line('M32 46 L32 48 M28 49 C 30 51, 31 50, 32 48 C 33 50, 34 51, 36 49', 2.2),
  fellipse(15, 45, 3.6, 2.4, '#ffc2cf'), fellipse(49, 45, 3.6, 2.4, '#ffc2cf'),
];

// 31 鳥取: 砂丘とラクダ
ICONS[31] = [
  path('M3 60 C 12 50, 24 49, 33 52 C 43 48, 55 51, 61 60 Z', PAL.sand),
  tube('M22 41 L21 53 M27 41 L28 53 M41 41 L40 52 M46 41 L47 52', '#c8894a', 3.6),
  tube('M49 34 C 54 36, 55 42, 53 46', '#c8894a', 2.4),
  path('M18 36 C 17 28, 21 22, 26 26 C 28 18, 35 18, 36 25 C 39 19, 47 21, 49 30 C 51 36, 49 42, 44 42 L22 42 C 19 42, 18 40, 18 36 Z', '#c8894a'),
  path('M28 26 C 30 30, 34 30, 36 26 L37 33 L27 33 Z', PAL.red, { sw: 2.4, halo: false }),
  path('M20 37 C 14 35, 11 30, 11 22 L11 17 C 11 14, 9 13, 6 13 C 4 13, 4 9, 7 8 L13 8 C 17 8, 18 12, 18 17 C 18 25, 20 29, 24 32 Z', '#c8894a'),
  fcircle(9.5, 10.5, 1.3, INK),
];

// 32 島根: 出雲大社の大しめ縄（縄だけだと机のように見えるので、千木の付いた社の屋根の下に掛かった姿で描く）
ICONS[32] = (() => {
  const c = [[4, 33], [20, 28], [44, 28], [60, 33]];
  const w = (t) => 1.2 + 7.6 * Math.sin(Math.PI * t) ** 0.6;
  const bands = [];
  for (let i = 0; i < 7; i++) {
    const t0 = 0.09 + i * 0.12, t1 = t0 + 0.055;
    const a = bez(...c, t0), b = bez(...c, t1), wa = w(t0), wb = w(t1);
    bands.push(fpath(`M${num(a[0] - 3.5)} ${num(a[1] - wa)} L${num(b[0] - 3.5)} ${num(b[1] - wb)} L${num(b[0] + 3.5)} ${num(b[1] + wb)} L${num(a[0] + 3.5)} ${num(a[1] + wa)} Z`, '#c99d36'));
  }
  const bundles = [[16, 35, 50], [32, 37, 58], [48, 35, 50]];
  return [
    tube('M25 3.5 L38 17 M39 3.5 L26 17', '#a0643c', 3.4),
    path('M3 27 C 13 24, 23 17, 32 10 C 41 17, 51 24, 61 27 L57 31 C 47 29, 39 24, 32 18 C 25 24, 17 29, 7 31 Z', '#6e5440'),
    rect(12, 24, 40, 8, 0, '#d9b98c', { halo: false }),
    path(sausage(c, w), '#ecca6a'),
    ...bands,
    line(sausage(c, w), OUT),
    ...bundles.map(([x, y0, y1]) => path(`M${x - 5} ${y0} L${x + 5} ${y0} L${x + 3.2} ${y1} L${x - 3.2} ${y1} Z`, '#e9c766')),
    ...bundles.map(([x, y0]) => rect(x - 5, y0 + 1.2, 10, 3, 1, '#c99d36', { sw: 2.2, halo: false })),
    path('M22.5 39 L27 39 L24.5 44 L28 44 L25.5 49 L29 49 L26.5 54 L22.5 54 L25 49 L21.5 49 L24 44 L20.5 44 Z', PAL.white, { sw: 2.2 }),
    path('M37 39 L41.5 39 L39 44 L42.5 44 L40 49 L43.5 49 L41 54 L37 54 L39.5 49 L36 49 L38.5 44 L35 44 Z', PAL.white, { sw: 2.2 }),
  ];
})();

// 33 岡山: マスカット（緑のぶどう）
ICONS[33] = grapes('#a5d24a', '#e9f7c4');

// 34 広島: もみじ饅頭
ICONS[34] = [
  tube('M32 48 L32 60', '#c0782f', 4),
  path(maple(32, 32, 28), '#e2a04e'),
  fpath(maple(32, 32.5, 19), '#f3c37a'),
  line('M32 48 L32 10 M32 41 L13 23 M32 41 L51 23 M32 44 L18 51 M32 44 L46 51', 2.4, '#c0782f'),
];

// 35 山口: ふぐ（ふく提灯の色）
ICONS[35] = [
  path('M10 33 L3 22 L3 46 Z', '#f2c35b'),
  path('M28 15 L33 6 L38 14 Z', '#f2c35b'),
  circle(32, 34, 21, '#f2c35b'),
  fpath('M13 40 C 20 52, 44 52, 51 40 C 50 50, 42 55, 32 55 C 22 55, 14 50, 13 40 Z', PAL.white),
  ...[[22, 24, 3], [33, 21, 2.6], [20, 34, 2.4], [28, 30, 2], [40, 27, 2.2]].map(([x, y, r]) => fcircle(x, y, r, '#a86d2a')),
  path('M30 40 C 33 35, 39 36, 39 42 C 35 44, 32 43, 30 40 Z', '#f2c35b', { sw: 2.4, halo: false }),
  circle(44, 30, 5, PAL.white, { sw: 2.4, halo: false }), fcircle(45, 30, 2.6, INK),
  ellipse(52.5, 38, 3, 2.5, '#ff8a65', { sw: 2.4 }),
  ...[[14, 22], [12, 32], [52, 24], [46, 50], [20, 50]].map(([x, y]) => fcircle(x, y, 1.3, '#a86d2a')),
];

// 36 徳島: 鳴門の渦潮
ICONS[36] = [
  circle(32, 32, 27, '#3a92e6'),
  circle(32, 32, 19, '#5aaaf0', { sw: 0.01, halo: false }),
  { kind: 'tube', d: spiral(32, 32, 1.5, 22, 2.3, -Math.PI / 2), color: PAL.white, w: 4.2 },
  path('M10 49 C 14 46, 17 50, 21 47 C 19 52, 13 53, 10 49 Z M44 11 C 48 9, 51 12, 55 10 C 53 15, 47 15, 44 11 Z', PAL.white, { sw: 2.2, halo: false }),
];

// 37 香川: 讃岐うどん
ICONS[37] = [
  tube('M40 4.5 L30 34 M48 6 L36 35', '#d6a465', 3),
  tube('M33 11 C 29 18, 35 24, 31 33 M37 12 C 34 19, 40 25, 36 33 M29 12 C 25 19, 30 25, 26 33', PAL.white, 3.8),
  path('M5 33 L59 33 C 59 47, 47 57, 32 57 C 17 57, 5 47, 5 33 Z', '#c8352c'),
  fpath('M10 44 C 20 46, 44 46, 54 44 C 52 48, 49 51, 46 53 C 38 54, 26 54, 18 53 C 15 51, 12 48, 10 44 Z', '#e85a4f'),
  ellipse(32, 33, 27, 6.5, '#f3dba7'),
  line('M12 33 C 18 36, 24 30, 30 34 C 36 37, 42 31, 50 34', 3, PAL.white),
  fpath('M42 30 h4 v3 h-4 Z', '#4caf50'), fpath('M17 31 h4 v3 h-4 Z', '#4caf50'),
];

// 38 愛媛: みかん
ICONS[38] = [
  ellipse(32, 37, 25, 21, PAL.orange),
  ...[[22, 44], [42, 46], [46, 32], [30, 52], [18, 34]].map(([x, y]) => fcircle(x, y, 1.4, PAL.orangeDark)),
  path('M34 16 C 38 6, 50 4, 57 8 C 53 17, 42 20, 34 16 Z', PAL.leaf),
  line('M36 15 C 42 12, 47 10, 53 9', 2.2, PAL.greenDark),
  ellipse(32, 16.5, 4.6, 2.6, PAL.greenDark, { sw: 2.4 }),
  shine(19, 30, 2.8, 6, 30),
];

// 39 高知: カツオ
ICONS[39] = [
  path('M13 32 L4 19 L8 32 L4 45 Z', PAL.navy),
  path('M27 21 L33 12 L38 20 Z', PAL.navy),
  path('M8 32 C 18 21, 36 17, 50 23 C 56 26, 59 29, 60 32 C 59 36, 55 39, 50 41 C 36 47, 18 43, 8 32 Z', '#dfe8f1'),
  fpath('M9 31 C 19 21, 36 18, 50 23.5 C 55 26, 58.5 29, 59.5 31.5 C 52 30, 36 30, 9 31 Z', PAL.navy),
  line('M20 35 L40 35 M18 38.5 L38 38.5 M22 42 L36 42', 2.6, PAL.navy),
  circle(50, 29, 3.2, PAL.white, { sw: 2, halo: false }), fcircle(50.5, 29, 1.8, INK),
  line('M57 34 C 55 35, 53 35, 52 34', 2.2),
];

// 40 福岡: 明太子（笹の葉の上のひと腹）
ICONS[40] = [
  path('M4 55 C 13 33, 34 14, 60 8 C 54 30, 32 51, 4 55 Z', PAL.leaf),
  line('M7 53 C 21 40, 40 23, 57 11', 2.2, PAL.greenDark),
  path('M12 49 C 8 42, 12 31, 21 24 C 28 18, 35 15, 40 17 C 42 21, 38 30, 31 37 C 25 43, 18 51, 12 49 Z', '#f0505f'),
  path('M25 52 C 21 45, 25 34, 34 27 C 41 21, 48 18, 53 20 C 55 24, 51 33, 44 40 C 38 46, 31 54, 25 52 Z', '#f0505f'),
  line('M17 44 C 22 37, 28 30, 36 22 M30 47 C 35 40, 41 33, 49 25', 2.2, '#c62a42'),
  ...[[19, 38], [25, 31], [31, 26], [24, 43], [33, 41], [38, 34], [44, 28], [37, 46]].map(([x, y]) => fcircle(x, y, 1.3, '#c62a42')),
  shine(17, 33, 1.6, 4.4, 40), shine(30, 37, 1.6, 4.4, 40),
];

// 41 佐賀: 熱気球
ICONS[41] = [
  line('M24 45 L26 51 M40 45 L38 51', 2.4),
  rect(24, 50, 16, 10, 2, '#a0643c'),
  line('M24 55 L40 55', 2.2, '#7a4a28'),
  path('M32 4 C 47 4, 57 14, 57 27 C 57 36, 47 42, 41 46 L23 46 C 17 42, 7 36, 7 27 C 7 14, 17 4, 32 4 Z', PAL.blue),
  path('M32 4 C 20 11, 17 30, 23 46 L41 46 C 47 30, 44 11, 32 4 Z', PAL.red),
  path('M32 4 C 27 14, 27 32, 29 46 L35 46 C 37 32, 37 14, 32 4 Z', PAL.yellow),
  shine(14, 22, 2, 6, 15),
];

// 42 長崎: カステラ（ひと切れ。焼き色の付いた上面と黄色い断面、下に紙）
ICONS[42] = [
  path('M3 50 L47 50 L60 39 L60 45 L47 57 L3 57 Z', PAL.white),
  path('M6 22 L19 12 L58 12 L45 22 Z', '#7e4219'),
  path('M45 22 L58 12 L58 42 L45 52 Z', '#f0b92f'),
  fpath('M45 22 L58 12 L58 17 L45 27.5 Z', '#7e4219'),
  line('M45 27.5 L58 17', 2.2),
  rect(6, 22, 39, 30, 0, '#ffd84f'),
  fpath('M6 22 h39 v6 h-39 Z', '#7e4219'),
  line('M6 28 L45 28', 2.2),
  fpath('M6 48.5 h39 v3.5 h-39 Z', '#c98a3a'),
  ...[[14, 36], [25, 41], [36, 35], [20, 45], [33, 45]].map(([x, y]) => fcircle(x, y, 1.3, '#f2bb2c')),
];

// 43 熊本: スイカ
ICONS[43] = [
  path('M4 24 L60 24 A28 28 0 0 1 4 24 Z', '#2f9e44'),
  path('M8 24 L56 24 A24 24 0 0 1 8 24 Z', PAL.cream, { halo: false }),
  path('M11 24 L53 24 A21 21 0 0 1 11 24 Z', '#f03e4f', { halo: false, sw: 0.01 }),
  ...[[20, 30, 20], [32, 33, 0], [44, 30, -20], [26, 40, 15], [38, 40, -15], [32, 46, 0]].map(([x, y, r]) => fellipse(x, y, 1.6, 2.6, INK, r)),
  fpath('M4 26 A28 28 0 0 0 9 41 L13 39 A24 24 0 0 1 8.5 26 Z', '#1f7a33'),
];

// 44 大分: かぼす
ICONS[44] = [
  tube('M24 13 L26 6', PAL.brown, 3),
  path('M25 9 C 30 2, 40 2, 45 5 C 41 11, 32 12, 25 9 Z', PAL.leaf),
  circle(24, 30, 18, '#5fb83a'),
  shine(15, 24, 2.2, 5, 25),
  circle(42, 43, 17, '#5fb83a'),
  circle(42, 43, 13.5, '#e8f39c', { sw: 2.4, halo: false }),
  line('M42 43 L42 31 M42 43 L52.4 37 M42 43 L52.4 49 M42 43 L42 55 M42 43 L31.6 49 M42 43 L31.6 37', 2.4, '#b4cf52'),
  fcircle(42, 43, 2.4, PAL.white),
];

// 45 宮崎: マンゴー（まるごと＋さいの目に切ったもの）
ICONS[45] = [
  path('M27 9 C 31 4, 38 3.5, 43 6 C 40 10, 33 11, 27 9 Z', PAL.leaf),
  tube('M24 10 L27 6.5', PAL.brown, 2.6),
  path('M8 32 C 3 21, 10 9, 23 9 C 35 9, 41 18, 39 28 C 37 39, 28 45, 19 43 C 14 42, 10 38, 8 32 Z', '#ff9b26'),
  fpath('M9.5 30 C 5.5 21, 11 11, 22 11 C 30 11, 35 14, 37.5 19 C 30 16, 22 18, 17 23 C 13 27, 11 29, 9.5 30 Z', '#e8403a'),
  path('M24 50 C 26 58, 56 58, 59 50 C 58 46, 25 46, 24 50 Z', '#e8403a'),
  ...[[27, 41], [35, 38], [43, 38], [51, 41], [31, 47.5], [39, 46], [47, 46], [55, 47.5], [35, 31], [43, 31], [39, 24]].map(([x, y]) => rect(x - 4, y - 4, 8, 8, 2, '#ffbb2e', { sw: 2.4 })),
  shine(14, 22, 1.8, 4, 30),
];

// 46 鹿児島: 桜島
ICONS[46] = [
  path('M3 59 L21 32 L25 35 L29 30 L36 30 L40 34 L44 31 L61 59 Z', '#8d6e4f'),
  fpath('M5 58 L16 41 C 24 46, 40 46, 49 41 L59 58 Z', '#6f9e4b'),
  path('M29 30 L36 30 L35 36 L33 33 L31 38 L30 33 Z', '#ff6a3a', { sw: 2.2 }),
  circle(30, 22, 8, PAL.greyLight), circle(40, 19, 8.5, PAL.greyLight), circle(24, 13, 7, PAL.greyLight), circle(37, 9.5, 6.5, PAL.greyLight),
  fcircle(31, 21, 6, '#e6eaee'), fcircle(40, 18, 6.4, '#e6eaee'),
];

// 47 沖縄: ゴーヤ
ICONS[47] = (() => {
  const c = [[51, 9], [56, 22], [36, 46], [12, 57]];
  const w = (t) => 2.5 + 8.5 * Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 0.8;
  const P = (t) => bez(...c, t);
  const warts = [];
  for (let i = 1; i <= 7; i++) {
    const t = 0.12 + i * 0.11, p = P(t);
    if (t < 0.95) warts.push(fellipse(p[0] + (i % 2 ? 3 : -3), p[1] + (i % 2 ? -1 : 2), 2.2, 1.6, '#8fdc72', -40));
  }
  return [
    path(sausage(c, w, 9, 1.6), '#43a843'),
    ...warts,
    tube('M51 10 L55 4.5', PAL.greenDark, 3),
  ];
})();

// ---------- SVG ----------
function render(id, els) {
  const halo = [], main = [];
  const tf = (e) => (e.transform ? ` transform="${e.transform}"` : '');
  for (const e of els) {
    if (e.kind === 'shape') {
      if (e.halo) halo.push(`<${e.tag} ${attrs(e.a)}${tf(e)}/>`);
      main.push(`<${e.tag} ${attrs(e.a)}${tf(e)} fill="${e.fill}" stroke="${INK}" stroke-width="${num(e.sw)}"/>`);
    } else if (e.kind === 'flat') {
      main.push(`<${e.tag} ${attrs(e.a)}${tf(e)} fill="${e.fill}"/>`);
    } else if (e.kind === 'line') {
      main.push(`<path d="${e.d}"${tf(e)} fill="none" stroke="${e.color}" stroke-width="${num(e.w)}"/>`);
    } else if (e.kind === 'tube') {
      halo.push(`<path d="${e.d}"${tf(e)} fill="none" stroke-width="${num(e.w + OUT + 2 * HALO)}"/>`);
      main.push(`<path d="${e.d}"${tf(e)} fill="none" stroke="${INK}" stroke-width="${num(e.w + OUT)}"/>`);
      main.push(`<path d="${e.d}"${tf(e)} fill="none" stroke="${e.color}" stroke-width="${num(e.w)}"/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
<g stroke-linejoin="round" stroke-linecap="round">
<g fill="#ffffff" stroke="#ffffff" stroke-width="${num(OUT + 2 * HALO)}">
${halo.join('\n')}
</g>
${main.join('\n')}
</g>
</svg>
`;
}

export const SUBJECTS = {
  1: 'ラベンダーの花束', 2: 'りんご', 3: '南部鉄器の鉄瓶', 4: 'こけし', 5: '秋田犬', 6: 'さくらんぼ', 7: '桃', 8: 'メロン', 9: 'いちご',
  10: '高崎だるま', 11: '草加せんべい', 12: '落花生', 13: '東京タワー', 14: '鎌倉の大仏', 15: '笹団子', 16: 'チューリップ', 17: '金箔ソフトクリーム',
  18: '恐竜', 19: 'ぶどう', 20: '松本城', 21: '合掌造りの家', 22: '富士山', 23: '名古屋城の金のしゃちほこ', 24: '伊勢海老', 25: '信楽焼のたぬき',
  26: '金閣寺', 27: 'たこ焼き', 28: '姫路城', 29: '鹿', 30: 'パンダ', 31: '砂丘とラクダ', 32: '出雲大社の大しめ縄', 33: 'マスカット', 34: 'もみじ饅頭',
  35: 'ふぐ', 36: '鳴門の渦潮', 37: '讃岐うどん', 38: 'みかん', 39: 'カツオ', 40: '明太子', 41: '熱気球', 42: 'カステラ', 43: 'スイカ', 44: 'かぼす',
  45: 'マンゴー', 46: '桜島', 47: 'ゴーヤ',
};
export const PREFS = ['', '北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県', '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県', '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県', '鳥取県', '島根県', '岡山県', '広島県', '山口県', '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県'];

const pad = (n) => String(n).padStart(2, '0');

function contactSheet() {
  const cells = (bg) => Array.from({ length: 47 }, (_, i) => i + 1).map((id) =>
    `<figure><img src="icon_${pad(id)}.svg" width="48" height="48" alt="${PREFS[id]}"><figcaption>${pad(id)} ${PREFS[id].replace(/[都府県]$/, '')}<br>${SUBJECTS[id]}</figcaption></figure>`).join('\n');
  const sheet = (title, bg, note) => `<section style="background:${bg}"><h2>${title}<small>${note}</small></h2><div class="grid">\n${cells(bg)}\n</div></section>`;
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<title>ヒントアイコン 48×48px コンタクトシート</title>
<style>
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Noto Sans CJK JP", "IPAGothic", sans-serif; color: #444; background: #fff; }
  h1 { font-size: 16px; margin: 12px 16px 4px; }
  p.lead { font-size: 12px; margin: 0 16px 10px; color: #777; }
  section { padding: 8px 16px 12px; }
  h2 { font-size: 13px; margin: 0 0 8px; }
  h2 small { font-weight: normal; color: #777; margin-left: 8px; }
  .grid { display: grid; grid-template-columns: repeat(12, 76px); gap: 6px 4px; }
  figure { margin: 0; display: flex; flex-direction: column; align-items: center; }
  img { width: 48px; height: 48px; display: block; }
  figcaption { margin-top: 2px; font-size: 9px; line-height: 1.25; text-align: center; color: #555; white-space: nowrap; }
</style>
</head>
<body>
<h1>ヒントアイコン（47県）48×48px</h1>
<p class="lead">icon_{県コード2桁}.svg を 48×48px で表示。地図の上（陸 #cdcdcd・海 #f2f2f2）と白の3通りの背景で確認する。</p>
${sheet('地図の陸の上', '#cdcdcd', '（ゲームの未配置の県の色）')}
${sheet('地図の海の上', '#f2f2f2', '（ゲームの背景色）')}
${sheet('白の上', '#ffffff', '')}
</body>
</html>
`;
}

mkdirSync(OUT_DIR, { recursive: true });
for (let id = 1; id <= 47; id++) {
  if (!ICONS[id]) throw new Error('アイコンがない: ' + id);
  writeFileSync(new URL(`icon_${pad(id)}.svg`, OUT_DIR), render(id, ICONS[id]));
}
writeFileSync(new URL('contact_sheet.html', OUT_DIR), contactSheet());
console.log('wrote hint_icons/icon_01〜47.svg, contact_sheet.html');
