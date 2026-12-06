/*
 * level.js — レベルの数字ボタンと、レベルを選ぶ画面（BRIEF3。都道府県版 pref-puzzle/js/level.js と同じ方式）。
 *
 * - 右上（「あ」ボタンの左）に今のレベルの数字を出す小さなボタン1個（大人向け。数字・文字可）。
 *   固定UIは 音声・「あ」・レベル の3個だけ（BRIEF3。これ以上足さない）。
 * - 押すと 1〜99 の表が開き、どのレベルでも選べる（表と確認は開いている間だけ出す。持っているピースはトレイに戻す）。
 *   ・まだ1か国もはめていない／完成した後: そのレベルですぐ始める
 *   ・途中（1か国以上はめた）: 確認を出す
 *       「続ける」       … 今の回をそのまま続け、選んだレベルは次の回から（ボタンは「Lv12→30」のように予約を出す）
 *       「レベルを変える」… 選んだレベルで最初からやり直す
 *     表・確認の外を押すと何も変えずに閉じる。途中で今の回のレベルを選ぶと予約の取り消し。
 * - 完成すると数字が次のレベルに変わる（ゲーム側で保存済み。99 は 99 のまま）。完成後に表から選ぶと次の回が始まる。
 * - 表の下に、音フック（BRIEF4）の CC-BY 素材のクレジットを小さく載せる（固定UIは増やさない。表を開いている間だけ出る）。
 *   文面は hooks_manifest.md の「クレジット表記」欄そのまま（作者名 / タイトル / URL）で、tools/build-hook-credits.mjs が
 *   作る data/hook_credits.js から読む。リンクにはしない（子どもが押してゲームの外へ出ないように）。
 */
(function () {
  'use strict';

  var Game = window.WorldPuzzle, Lv = window.WorldLevel, CREDITS = window.WORLD_HOOK_CREDITS;
  var btn = document.getElementById('level-toggle');
  if (!Game || !Lv || !btn) return;
  var numEl = btn.querySelector('.num'), pendingEl = btn.querySelector('.pending');
  var overlay = null;

  var PHASES = [
    { from: 1, to: 25, cls: 'ph-zoom', label: 'ズーム' },
    { from: 26, to: 40, cls: 'ph-glow', label: 'ヒントの光' },
    { from: 41, to: 75, cls: 'ph-tray', label: '選択肢' },
    { from: 76, to: 99, cls: 'ph-border', label: '境界線' }
  ];

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // 今の回のレベル（完成した後は、次の回のレベル）
  function shownLevel(info) { return info.done ? info.saved : info.round; }

  function render(info, reason) {
    info = info || Game.level();
    var n = shownLevel(info);
    numEl.textContent = String(n);
    pendingEl.textContent = !info.done && info.pending != null ? '→' + info.pending : '';
    btn.setAttribute('aria-label', 'レベル ' + n + (pendingEl.textContent ? '（次の回は ' + info.pending + '）' : ''));
    if (reason === 'clear') {
      btn.classList.remove('bump');
      void btn.offsetWidth; // アニメーションをやり直す
      btn.classList.add('bump');
    }
  }

  Game.onLevel(render);
  render();

  btn.addEventListener('click', function (e) {
    e.preventDefault();
    if (overlay) close(); else openPicker();
  });
  // ボタンを押しても地図やピースの操作が始まらないように
  btn.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
  btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  btn.addEventListener('animationend', function () { btn.classList.remove('bump'); });

  function close() {
    if (!overlay) return;
    overlay.parentNode.removeChild(overlay);
    overlay = null;
    btn.setAttribute('aria-expanded', 'false');
  }

  function openOverlay(label) {
    close();
    Game.cancelHold();
    overlay = el('div', 'level-overlay');
    var panel = el('div', 'level-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', label);
    overlay.appendChild(panel);
    // 表の外を押したら何も変えずに閉じる
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    overlay.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    document.body.appendChild(overlay);
    btn.setAttribute('aria-expanded', 'true');
    return panel;
  }

  function openPicker() {
    var info = Game.level();
    var panel = openOverlay('レベルを選ぶ');
    panel.appendChild(el('div', 'level-title', 'レベル'));
    var grid = el('div', 'level-grid');
    var cur = shownLevel(info);
    for (var n = Lv.MIN; n <= Lv.MAX; n++) {
      var c = el('button', 'level-cell', String(n));
      c.type = 'button';
      c.setAttribute('data-level', String(n));
      PHASES.forEach(function (ph) { if (n >= ph.from && n <= ph.to) c.classList.add(ph.cls); });
      if (n === cur) { c.classList.add('current'); c.setAttribute('aria-current', 'true'); }
      if (!info.done && info.pending === n) c.classList.add('pending');
      grid.appendChild(c);
    }
    grid.addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('.level-cell') : e.target;
      if (t && t.getAttribute('data-level')) choose(Number(t.getAttribute('data-level')));
    });
    panel.appendChild(grid);
    var legend = el('div', 'level-legend');
    PHASES.forEach(function (ph) {
      var item = el('span', 'level-legend-item');
      item.appendChild(el('i', 'swatch ' + ph.cls));
      item.appendChild(document.createTextNode(ph.from + '–' + ph.to + ' ' + ph.label));
      legend.appendChild(item);
    });
    panel.appendChild(legend);
    var credits = creditsBlock();
    if (credits) panel.appendChild(credits);
    var focus = grid.querySelector('.current');
    if (focus && focus.focus) try { focus.focus({ preventScroll: true }); } catch (_) { /* noop */ }
  }

  // 音フック（BRIEF4）の CC-BY 素材のクレジット。台帳の「クレジット表記」をそのまま、国名を添えて1件1行（長いものは折り返す）
  function creditsBlock() {
    if (!CREDITS || !CREDITS.items || !CREDITS.items.length) return null;
    var licenses = [];
    CREDITS.items.forEach(function (c) {
      var name = String(c.license).replace(/^CC-BY/i, 'CC BY');
      if (licenses.indexOf(name) < 0) licenses.push(name);
    });
    var box = el('div', 'level-credits');
    box.appendChild(el('div', 'credits-head', '音の素材（' + licenses.join('・') + '）' +
      (CREDITS.source ? ' ' + CREDITS.source + ' の録音を一部切り取り、音量をそろえて使用' : '')));
    var list = el('ul', 'credits-list');
    CREDITS.items.forEach(function (c) {
      var li = el('li', 'credits-item');
      li.setAttribute('data-order', String(c.order));
      li.appendChild(el('span', 'credits-country', c.country));
      li.appendChild(el('span', 'credits-text', c.credit));
      list.appendChild(li);
    });
    box.appendChild(list);
    return box;
  }

  function choose(n) {
    var info = Game.level();
    if (!info.started) return close();
    if (info.done) { Game.startRound(n); return close(); }       // 完成後: 次の回をそのレベルで始める
    if (info.placed === 0) {                                      // まだ1か国もはめていない: すぐ切り替える
      if (n !== info.round) Game.startRound(n);
      else Game.setPending(null);
      return close();
    }
    if (n === info.round) { Game.setPending(null); return close(); } // 予約の取り消し
    if (n === info.pending) return close();
    confirmChange(info, n);
  }

  // 途中でレベルを変えたときの確認
  function confirmChange(info, n) {
    var panel = openOverlay('レベルを変える');
    panel.classList.add('level-confirm');
    panel.appendChild(el('div', 'level-title', 'レベル ' + info.round + ' → ' + n));
    var row = el('div', 'level-choices');
    var keep = el('button', 'level-choice');
    keep.type = 'button';
    keep.setAttribute('data-choice', 'continue');
    keep.appendChild(el('span', 'choice-label', '続ける'));
    keep.appendChild(el('span', 'choice-note', '今の回を続けて、次の回からレベル ' + n));
    keep.addEventListener('click', function () { Game.setPending(n); close(); });
    var change = el('button', 'level-choice primary');
    change.type = 'button';
    change.setAttribute('data-choice', 'restart');
    change.appendChild(el('span', 'choice-label', 'レベルを変える'));
    change.appendChild(el('span', 'choice-note', 'レベル ' + n + ' で最初からやり直す'));
    change.addEventListener('click', function () { Game.startRound(n); close(); });
    row.appendChild(keep);
    row.appendChild(change);
    panel.appendChild(row);
  }

  document.addEventListener('keydown', function (e) { if (overlay && (e.key === 'Escape' || e.key === 'Esc')) close(); });
})();
