// 難易度（BRIEF3）の検証。ブラウザは使わない。
//
//   node tools/verify-level.cjs
//
// difficulty.js を読み込み、レベル1〜99 のすべてについて次を確かめる:
//   - 地域区分（北部9・中部10・南部7）と大きさの順位が BRIEF3 のとおり
//   - ズームとヒントの光は同時に使わない（L1–25 ズーム、L26–40 光、L41– どちらもなし）
//   - 難易度が単調に上がる（フェーズの境目も含め、どの軸もレベルが上がって易しくならない）:
//       ズーム: どの市町村でも、寄る倍率がレベルとともに下がる（増えない）。映す範囲はいつも
//               所属地域（＝持っている市町村）を含み、L26 で光る本島の半分に収まり、iPad では初期表示より拡大している
//       光    : 不透明度×点灯時間が下がる
//       トレイ: 数が増えない（8→4）、最初のトレイにまとめる大きい市町村が増えない、
//               顔ぶれの「大きい市町村から出る」度合いが上がらない（出題順の実測でも確かめる）
//       境界線: 見え方が増えない（いつも → 持っている間だけ周辺6→3→1 → 持っている間だけ全体 → なし）
//   - 境界線を隠すときの海岸線に、陸の中の線（市町村の境）や短い切れ端が混ざっていない
const path = require('node:path');
const fs = require('node:fs');
const Lv = require(path.join(__dirname, '..', 'difficulty.js'));

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg);
  else { failures++; console.log('  NG   ' + msg); }
}

// ---- 形状（game.js と同じ投影を独立に計算） ----
const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'okinawa_municipalities_simplified.geojson'), 'utf8'));
const polys = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
const R = 6371.0088, rad = Math.PI / 180;
const all = data.features.flatMap((f) => polys(f.geometry).flat(2));
const lon0 = (Math.min(...all.map((c) => c[0])) + Math.max(...all.map((c) => c[0]))) / 2;
const lat0 = (Math.min(...all.map((c) => c[1])) + Math.max(...all.map((c) => c[1]))) / 2;
const k = R * Math.cos(lat0 * rad), my = (la) => Math.log(Math.tan(Math.PI / 4 + la * rad / 2));
const P = (c) => [k * (c[0] - lon0) * rad, -k * (my(c[1]) - my(lat0))];
const geom = { byId: {} };
const name = {};
for (const f of data.features) {
  const rings = polys(f.geometry).flat(1).map((r) => r.map(P)), pts = rings.flat();
  let A = 0, X = 0, Y = 0;
  for (const r of rings) {
    let a = 0, x = 0, y = 0;
    for (let i = 0; i < r.length - 1; i++) { const c = r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; a += c; x += (r[i][0] + r[i + 1][0]) * c; y += (r[i][1] + r[i + 1][1]) * c; }
    a /= 2; A += Math.abs(a); X += Math.abs(a) * x / (6 * a); Y += Math.abs(a) * y / (6 * a);
  }
  const id = f.properties.id;
  name[id] = f.properties.name_ja;
  geom.byId[id] = { id, rings, cx: X / A, cy: Y / A, area: A,
    box: [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))] };
}
const ids = Object.keys(geom.byId).map(Number);
const island = Lv.boxOf(geom, ids);
const contains = (a, b) => b[0] >= a[0] - 1e-6 && b[1] >= a[1] - 1e-6 && b[2] <= a[2] + 1e-6 && b[3] <= a[3] + 1e-6;
const levels = Array.from({ length: 99 }, (_, i) => i + 1);
const nonIncreasing = (xs, eps = 1e-9) => xs.every((x, i) => i === 0 || x <= xs[i - 1] + eps);

console.log('\n[地域区分・順位]');
const names = (list) => list.map((id) => name[id]).join(' ');
check(ids.length === 26 && Lv.RANK.length === 26 && new Set(Lv.RANK).size === 26 && Lv.RANK.every((id) => geom.byId[id]), '大きさの順位は26市町村を一度ずつ');
check(names(Lv.RANK) === 'うるま市 名護市 国頭村 東村 大宜味村 本部町 恩納村 南城市 沖縄市 糸満市 那覇市 今帰仁村 金武町 読谷村 宜野座村 八重瀬町 宜野湾市 浦添市 豊見城市 西原町 中城村 嘉手納町 北谷町 北中城村 南風原町 与那原町', '順位は BRIEF3 付録の表のとおり（うるま市を1位に繰り上げ）');
const byArea = ids.slice().sort((a, b) => geom.byId[b].area - geom.byId[a].area);
check(byArea.indexOf(47213) === 2 && JSON.stringify(Lv.RANK.slice(1)) === JSON.stringify(byArea.filter((id) => id !== 47213)), 'うるま市以外は実測面積の順（うるま市は面積3位）');
const set = (list) => list.map((id) => name[id]).sort().join(' ');
check(set(Lv.REGIONS.north.ids) === set(Object.keys(name).map(Number).filter((id) => '国頭村 大宜味村 東村 今帰仁村 本部町 名護市 恩納村 宜野座村 金武町'.split(' ').includes(name[id]))) && Lv.REGIONS.north.ids.length === 9, '北部（9）: ' + names(Lv.REGIONS.north.ids));
check(set(Lv.REGIONS.central.ids) === set(Object.keys(name).map(Number).filter((id) => 'うるま市 沖縄市 読谷村 嘉手納町 北谷町 北中城村 中城村 西原町 宜野湾市 浦添市'.split(' ').includes(name[id]))) && Lv.REGIONS.central.ids.length === 10, '中部（10）: ' + names(Lv.REGIONS.central.ids));
check(set(Lv.REGIONS.south.ids) === set(Object.keys(name).map(Number).filter((id) => '那覇市 豊見城市 糸満市 南城市 八重瀬町 南風原町 与那原町'.split(' ').includes(name[id]))) && Lv.REGIONS.south.ids.length === 7, '南部（7）: ' + names(Lv.REGIONS.south.ids));
check(Object.keys(Lv.REGION_OF).length === 26, '26市町村がどれか1つの地域に入っている');
check(Lv.HALVES.north.length === 9 && Lv.HALVES.south.length === 17, '本島の半分: 北部側 = 北部（9）、南部側 = 中部＋南部（17）');
{
  const hn = Lv.boxOf(geom, Lv.HALVES.north), hs = Lv.boxOf(geom, Lv.HALVES.south), H = island[3] - island[1];
  check(Math.abs((hn[3] - hn[1]) / H - 0.5) < 0.1 && Math.abs((hs[3] - hs[1]) / H - 0.5) < 0.1, `本島の半分程度（南北の長さの ${Math.round((hn[3] - hn[1]) / H * 100)}% と ${Math.round((hs[3] - hs[1]) / H * 100)}%）`);
}

console.log('\n[レベルごとの易化]');
const Ps = levels.map((L) => Lv.params(L));
check(Lv.clampLevel(0) === 1 && Lv.clampLevel(100) === 99 && Lv.clampLevel('abc') === 1 && Lv.clampLevel('42') === 42, 'レベルは 1〜99 に収める');
check(Ps.every((p) => !(p.zoom !== null && p.glow)), 'ズームと光は同時に使わない');
check(Ps.every((p) => (p.zoom !== null) === (p.level <= 25) && (!!p.glow) === (p.level >= 26 && p.level <= 40)), 'L1–25 ズーム、L26–40 光、L41– どちらもなし');
check(nonIncreasing(Ps.map((p) => (p.glow ? p.glow.opacity * p.glow.duration : 0)).slice(25)), '光の不透明度×点灯時間は下がる');
check(Math.abs(Ps[25].glow.opacity - 0.35) < 1e-9 && Math.abs(Ps[39].glow.opacity - 0.05) < 1e-9 && Ps[25].glow.duration === 2500 && Ps[39].glow.duration === 600, '光は 0.35・2.5秒（L26）→ 0.05・0.6秒（L40）');
check(nonIncreasing(Ps.map((p) => p.batch)) && Ps[0].batch === 8 && Ps[49].batch === 8 && Ps[59].batch === 4 && Ps[98].batch === 4 && Ps.every((p) => [8, 7, 6, 5, 4].includes(p.batch)), 'トレイの数は 8（〜L50）→ 7 → 6 → 5 → 4（L60〜）、増えない');
check(nonIncreasing(Ps.map((p) => p.grouped)) && Ps.slice(0, 40).every((p) => p.grouped === 8) && Ps.slice(49).every((p) => p.grouped === 0), '最初のトレイにまとめる大きい市町村: 8（〜L40）→ 0（L50〜）、増えない');
check(nonIncreasing(Ps.map((p) => p.bias)) && Ps[61].bias === 1 && Ps[74].bias === -1, '顔ぶれ: 大きい市町村から（〜L62）→ 小さい市町村から（L75〜）、大きい側へ戻らない');
const borderScore = (p) => (3 - Lv.BORDER_ORDER.indexOf(p.border.mode)) * 10 + p.border.near;
check(nonIncreasing(Ps.map(borderScore)), '境界線の見え方は減っていく（いつも → 周辺6 → 3 → 1 → 全体（持っている間）→ なし）');
check(Ps[74].border.mode === 'always' && Ps[75].border.mode === 'near' && Ps[75].border.near === 6 && Ps[86].border.near === 1 && Ps[87].border.mode === 'held' && Ps[95].border.mode === 'none', '境界線: L76 周辺6、L87 周辺1、L88 全体（持っている間）、L96 なし');

console.log('\n[自動ズーム]（どの市町村でも、画面サイズを変えても）');
for (const [W, Hh, label] of [[1366, 1024, 'iPad 横'], [1024, 1366, 'iPad 縦'], [844, 390, 'スマホ横']]) {
  const H = Hh - 16;                                   // 下端の帯を除いた地図の高さ
  const trayW = Math.round(Math.min(480, Math.max(120, W * 0.34)));
  const IW = island[2] - island[0], IH = island[3] - island[1];
  const s0 = Math.min((W - trayW) * 0.94 / IW, H * 2.2 / IH), sMax = s0 * 3.5;
  const pad = Math.round(Math.max(24, Math.min(W, H) * 0.05));
  let mono = true, inRegion = true, inHalf = true, zoomed = true, minRatio = Infinity, maxRatio = 0;
  for (const id of ids) {
    const region = Lv.boxOf(geom, Lv.REGIONS[Lv.REGION_OF[id]].ids), half = Lv.boxOf(geom, Lv.HALVES[Lv.halfOf(id)]);
    const zs = Ps.slice(0, 25).map((p) => Lv.zoomView(geom, id, p.zoom, W, H, pad, sMax));
    if (!nonIncreasing(zs.map((z) => z.s), 1e-6)) mono = false;
    zs.forEach((z) => {
      if (!contains(z.box, region) || !contains(z.box, geom.byId[id].box)) inRegion = false;
      if (!contains(half, z.box)) inHalf = false;
      if (z.s < s0 - 1e-6) zoomed = false;
      minRatio = Math.min(minRatio, z.s / s0); maxRatio = Math.max(maxRatio, z.s / s0);
    });
  }
  check(mono, `${label}: 寄る倍率はレベルとともに下がる（増えない）`);
  check(inRegion, `${label}: 映す範囲はいつも所属地域（と持っている市町村）を含む`);
  check(inHalf, `${label}: 映す範囲は L26 で光る本島の半分に収まる（L25 → L26 で易しくならない）`);
  if (W >= 1000) check(zoomed, `${label}: いつも初期表示より拡大して映す（初期表示の ${minRatio.toFixed(2)}〜${maxRatio.toFixed(2)} 倍）`);
  else console.log(`       ${label}（最適化の対象外）: 寄る倍率は初期表示の ${minRatio.toFixed(2)}〜${maxRatio.toFixed(2)} 倍（画面が低いので北部全体を映すと少し小さくなる）`);
}
{
  const s = (id, L) => Lv.zoomView(geom, id, Ps[L - 1].zoom, 1366, 1008, 50, 42.8).s;
  console.log(`       iPad 横で寄る倍率（px/km、初期表示 12.2）: 那覇市 L1 ${s(47201, 1).toFixed(1)} → L13 ${s(47201, 13).toFixed(1)} → L25 ${s(47201, 25).toFixed(1)}、沖縄市 L1 ${s(47211, 1).toFixed(1)} → L25 ${s(47211, 25).toFixed(1)}、国頭村 ${s(47301, 1).toFixed(1)}（北部は地域そのものが本島の北半分）`);
}

console.log('\n[出題順]');
let seed = 12345;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const rankOf = Object.fromEntries(Lv.RANK.map((id, i) => [id, i]));
let perm = true, groupedOk = true;
const meanEarly = [];
for (const L of levels) {
  const P = Ps[L - 1];
  let sum = 0;
  const N = 300;
  for (let t = 0; t < N; t++) {
    const o = Lv.makeOrder(L, rnd);
    if (o.length !== 26 || new Set(o).size !== 26 || !o.every((id) => geom.byId[id])) perm = false;
    const first = o.slice(0, P.batch);
    if (!Lv.RANK.slice(0, P.grouped).every((id) => first.includes(id))) groupedOk = false;
    // 前半（最初の13個）に出る市町村の平均順位（小さいほど大きい市町村が先に出ている）
    sum += o.slice(0, 13).reduce((s, id) => s + rankOf[id], 0) / 13;
  }
  meanEarly.push(sum / N);
}
check(perm, 'どのレベルでも26市町村が一度ずつ');
check(groupedOk, '最初のトレイに、順位の上から grouped 個がかならず入る（L1–40 は上位8つ = ' + names(Lv.RANK.slice(0, 8)) + '）');
const inc = meanEarly.slice(50).every((m, i, a) => i === 0 || m >= a[i - 1] - 0.35); // 乱数のゆらぎを見込む
check(inc && meanEarly[61] < 9 && meanEarly[74] > 16, `前半に出る市町村の平均順位は L51〜 で上がっていく（L62 ${meanEarly[61].toFixed(1)} → L69 ${meanEarly[68].toFixed(1)} → L75 ${meanEarly[74].toFixed(1)}、全くの無作為なら 12.5）`);

console.log('\n[境界線]');
{
  const sp = Lv.splitBorders(geom);
  const land = (x, y) => ids.some((id) => {
    const q = geom.byId[id];
    if (x < q.box[0] || x > q.box[2] || y < q.box[1] || y > q.box[3]) return false;
    let ins = false;
    q.rings.forEach((r) => { for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) ins = !ins; });
    return ins;
  });
  let pieces = 0, inside = 0, len = 0;
  for (const l of sp.coast) for (let i = 0; i < l.length - 1; i++) {
    const a = l[i], b = l[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    if (!L) continue;
    len += L;
    for (let t = 0.25; t < 1; t += 0.25) {
      const x = a[0] + dx * t, y = a[1] + dy * t, nx = -dy / L * 0.03, ny = dx / L * 0.03;
      pieces++;
      if (land(x + nx, y + ny) && land(x - nx, y - ny)) inside++;
    }
  }
  check(sp.coast.length > 0 && len > 300, `海岸線 ${len.toFixed(0)}km（${sp.coast.length}本）、市町村の境 ${sp.inner.length}本`);
  check(inside / pieces < 0.01, `海岸線のうち両側が陸の所はほとんどない（${inside}/${pieces} 点。港の細い入り江など）`);
  // 境に挟まれた（輪になっていない）海岸線がごく短いと、陸の中に点や短い線が残って見える
  const plen = (l) => l.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0), 0);
  const open = sp.coast.filter((l) => l[0][0] !== l[l.length - 1][0] || l[0][1] !== l[l.length - 1][1]).map(plen);
  const shortest = Math.min(...open);
  check(shortest > 0.3, `境に挟まれた海岸線はどれも 0.3km より長い（陸の中に切れ端が残らない。最短 ${shortest.toFixed(2)}km、${open.length}本）`);
  const near1 = ids.map((id) => Lv.nearIds(geom, id, 1)[0]);
  check(near1.every((n, i) => n && n !== ids[i]), 'どの市町村にも近くの市町村がある（周辺だけ表示に使う）');
  console.log('       例: 与那原町の近く6つ = ' + names(Lv.nearIds(geom, 47348, 6)) + '、国頭村の近く3つ = ' + names(Lv.nearIds(geom, 47301, 3)));
}

console.log(`\n${failures ? 'NG ' + failures + ' 件' : 'すべて ok'}`);
process.exit(failures ? 1 : 0);
