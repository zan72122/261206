/*
 * level.js — レベルの数字ボタンと、レベルを選ぶ画面（BRIEF3）。
 *
 * - 右上（音声ボタン・ひらがなのボタンの左）に今のレベルの数字を出す小さなボタン1個。固定UIは音声・ひらがなのボタンと合わせて3個。
 * - 押すと 1〜99 の表が開き、どのレベルでも選べる（表と確認は開いている間だけ出す）。
 *   ・まだ1県もはめていない／完成した後: そのレベルですぐ始める
 *   ・途中（1県以上はめた）: 確認を出す
 *       「続ける」       … 今の回をそのまま続け、選んだレベルは次の回から
 *       「レベルを変える」… 選んだレベルで最初からやり直す
 *     表の外を押すと何も変えずに閉じる。
 * - 完成すると数字が次のレベルに変わる（ゲーム側で保存済み）。完成後に表から選ぶと次の回が始まる。
 * - やさしいモード（BRIEF8、2歳向け、レベルとは別の独立モード）: このボタンを長押し（LONG_MS）すると ON/OFF。
 *   押している間はボタンが外側から塗られていき、塗り終わると切り替わる（指を離すと開く表は、長押しのときは開かない）。
 *   モード中はボタンを桃色にして数字の代わりに「やさしい」と出す。表を開くと、上に「やさしいモードで最初から」があり、
 *   数字を選ぶとやさしいモードを終えてそのレベルで始める。ふだんは表の下に長押しの案内を小さく出す。
 * - 回答済みを隠す（BRIEF9）: 表の各マスの下端に、そのレベルで隠す割合を細い帯の長さで出す（各フェーズの中で 0→100%）。
 * - 表の下に、音フック（BRIEF4）の CC-BY 素材のクレジットを小さく載せる（固定UIは増やさない）。
 *   文面は hooks_manifest.md から作った data/hook_credits.js（作者名 / タイトル / URL）。
 */
(function () {
  'use strict';

  var Game = window.PrefPuzzle, Lv = window.PrefLevel, CREDITS = window.PREF_HOOK_CREDITS;
  var btn = document.getElementById('level-toggle');
  if (!Game || !Lv || !btn) return;
  var numEl = btn.querySelector('.num'), pendingEl = btn.querySelector('.pending'), easyEl = btn.querySelector('.easy-label');
  if (!easyEl) { easyEl = document.createElement('span'); easyEl.className = 'easy-label'; btn.appendChild(easyEl); }
  var overlay = null;
  var LONG_MS = 800;   // やさしいモードの切り替え: この時間押し続ける
  var MOVE_PX = 16;    // 押している指がこれ以上動いたら長押しをやめる
  var press = null;    // 長押しの途中 { id, x, y, timer, ctx }
  var swallowClick = false; // 長押しで切り替えた直後の click では表を開かない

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
    var n = shownLevel(info), easy = !!info.easy;
    numEl.textContent = String(n);
    pendingEl.textContent = !info.done && info.pending != null ? '→' + info.pending : '';
    btn.classList.toggle('easy', easy);
    if (easyEl.textContent !== (easy ? 'やさしい' : '')) easyEl.textContent = easy ? 'やさしい' : '';
    btn.setAttribute('aria-label', easy ? 'やさしいモード（長押しで終わる）'
      : 'レベル ' + n + (pendingEl.textContent ? '（次の回は ' + info.pending + '）' : '') + '（長押しでやさしいモード）');
    if (reason === 'clear' && !easy) {
      btn.classList.remove('bump');
      void btn.offsetWidth; // アニメーションをやり直す
      btn.classList.add('bump');
    }
  }

  Game.onLevel(render);
  render();

  btn.addEventListener('click', function (e) {
    e.preventDefault();
    if (swallowClick) { swallowClick = false; return; } // 長押しで切り替えた: 表は開かない
    if (overlay) close(); else openPicker();
  });
  // ボタンを押しても地図やピースの操作が始まらないように。押し続けたら、やさしいモードの切り替え
  btn.addEventListener('pointerdown', function (e) {
    e.stopPropagation();
    swallowClick = false;
    cancelPress();
    if (e.button > 0 || overlay) return;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, ctx: false, timer: setTimeout(firePress, LONG_MS) };
    btn.style.setProperty('--press-ms', LONG_MS + 'ms');
    btn.classList.remove('toggled');
    btn.classList.add('pressing');
  });
  window.addEventListener('pointerup', function (e) { if (press && e.pointerId === press.id) cancelPress(); }, true);
  window.addEventListener('pointermove', function (e) {
    if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_PX) cancelPress();
  }, true);
  // Android などは長押しで contextmenu を出し、続けて pointercancel を送ることがある: そのときは長押しを続ける
  window.addEventListener('pointercancel', function (e) { if (press && e.pointerId === press.id && !press.ctx) cancelPress(); }, true);
  btn.addEventListener('contextmenu', function (e) { e.preventDefault(); if (press) press.ctx = true; });
  btn.addEventListener('animationend', function (e) {
    if (e.animationName === 'level-press') return; // 塗り終わり（切り替えは firePress で）
    btn.classList.remove('bump');
    btn.classList.remove('toggled');
  });
  window.addEventListener('blur', cancelPress);

  function cancelPress() {
    if (!press) return;
    clearTimeout(press.timer);
    press = null;
    btn.classList.remove('pressing');
  }

  // 長押しが決まった: やさしいモードを切り替える
  function firePress() {
    press = null;
    btn.classList.remove('pressing');
    swallowClick = true;
    close();
    Game.setEasy(!Game.isEasy());
    render();
    btn.classList.remove('bump');
    void btn.offsetWidth; // アニメーションをやり直す
    btn.classList.add('toggled');
  }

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
    if (info.easy) {
      // やさしいモード中: 上に「やさしいモードで最初から」。数字を選ぶとやさしいモードを終える
      var box = el('div', 'level-easy');
      box.appendChild(el('div', 'level-easy-title', 'やさしいモード'));
      var again = el('button', 'level-easy-start', 'やさしいモードで最初から');
      again.type = 'button';
      again.setAttribute('data-choice', 'easy-restart');
      again.addEventListener('click', function () { Game.startRound(Game.level().saved); close(); });
      box.appendChild(again);
      box.appendChild(el('div', 'level-easy-note', '数字を選ぶと、やさしいモードを終えてそのレベルで始めます（Lv ボタンの長押しでも終わります）'));
      panel.appendChild(box);
    }
    panel.appendChild(el('div', 'level-title', 'レベル'));
    var grid = el('div', 'level-grid');
    var cur = shownLevel(info);
    for (var n = Lv.MIN; n <= Lv.MAX; n++) {
      var c = el('button', 'level-cell', String(n));
      c.type = 'button';
      c.setAttribute('data-level', String(n));
      PHASES.forEach(function (ph) { if (n >= ph.from && n <= ph.to) c.classList.add(ph.cls); });
      c.style.setProperty('--hide', String(Lv.params(n).hide)); // 回答済みを隠す割合（下端の帯）
      if (n === cur) { c.classList.add('current'); c.setAttribute('aria-current', 'true'); }
      if (!info.easy && !info.done && info.pending === n) c.classList.add('pending');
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
    var hideItem = el('span', 'level-legend-item');
    hideItem.appendChild(el('i', 'swatch hide-bar'));
    hideItem.appendChild(document.createTextNode('下の線 = 回答済みを隠す割合（各期で 0→100%）'));
    legend.appendChild(hideItem);
    panel.appendChild(legend);
    if (!info.easy) panel.appendChild(el('div', 'level-easy-hint', 'Lv ボタンを長押しすると、やさしいモード（2歳向け: 正解の場所が光り、近くで離せばはまる）'));
    var credits = creditsBlock();
    if (credits) panel.appendChild(credits);
    var focus = grid.querySelector('.current');
    if (focus && focus.focus) try { focus.focus({ preventScroll: true }); } catch (_) { /* noop */ }
  }

  // 音フックの CC-BY 素材のクレジット（リンクにはしない。子どもが押してゲームの外へ出ないように）
  function creditsBlock() {
    if (!CREDITS || !CREDITS.items || !CREDITS.items.length) return null;
    var licenses = [];
    CREDITS.items.forEach(function (c) {
      var name = String(c.license).replace(/^CC-BY/i, 'CC BY');
      if (licenses.indexOf(name) < 0) licenses.push(name);
    });
    var box = el('div', 'level-credits');
    box.appendChild(el('div', 'credits-head', '音の素材（' + licenses.join('・') + '）' + (CREDITS.source ? ' ' + CREDITS.source + ' の録音を一部切り取って使用' : '')));
    var list = el('ul', 'credits-list');
    CREDITS.items.forEach(function (c) {
      var li = el('li', 'credits-item');
      li.setAttribute('data-code', String(c.code));
      li.appendChild(el('span', 'credits-pref', c.pref));
      li.appendChild(document.createTextNode(c.author + ' / ' + c.title + ' / '));
      li.appendChild(el('span', 'credits-url', c.url));
      list.appendChild(li);
    });
    box.appendChild(list);
    return box;
  }

  function choose(n) {
    var info = Game.level();
    if (!info.started) return close();
    if (info.easy) { Game.setEasy(false, false); Game.startRound(n); return close(); } // やさしいモードを終えて、選んだレベルで始める
    if (info.done) { Game.startRound(n); return close(); }       // 完成後: 次の回をそのレベルで始める
    if (info.placed === 0) {                                      // まだ1県もはめていない: すぐ切り替える
      if (n !== info.round) Game.startRound(n);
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
