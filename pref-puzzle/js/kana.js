/*
 * kana.js — 県名のひらがな表示（BRIEF6）。
 *
 *   ピースを持ったとき   PrefKana.show(県コード) … 画面上部中央の帯に、県名だけをひらがなで出す（例: えひめ）
 *   はまったとき         PrefKana.show(県コード) … 同じ帯に出し直す（軽くポンと出る）
 *   新しい回を始めたとき PrefKana.clear()        … 帯を消す
 *
 * - 帯は次に show されるまで出したまま（じっくり読めるように）。間違えて落としたとき・トレイに戻したときも、
 *   最後に持った県のまま。接尾辞（けん／ふ／と）は付けず、濁点も特別な扱いはしない（表記は BRIEF6.md の表どおり）。
 * - 難易度レベルとは連動しない。右上の「あ」ボタン（大人向け）で ON/OFF。初期は ON、設定は localStorage に保存。
 *   OFF の間は帯を出さない。ON に戻したときは、最後に出すはずだった県名をすぐ出す。
 * - 帯は #stage の中、持っているピースやお助けアイコンを描く #fx の下に置く（ピースやアイコンが帯に隠れない）。
 *   触っても地図の操作を邪魔しない（pointer-events: none）。右上のボタンと重なる狭い画面では、ボタンの段の下に下げる。
 *   持って動かしているピースが帯にかかる間だけ、帯を薄くして下の地図を見せる（PrefKana.dodge(ピースの画面上の範囲)）。
 * - 表（NAMES）だけは Node からも使える（tools/verify.mjs が BRIEF6.md の表と照らし合わせる）。
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PrefKana = api;
})(typeof window !== 'undefined' ? window : this, function (root) {
  'use strict';

  // 県コード → 県名のひらがな（接尾辞なし）。BRIEF6.md「ひらがな表記」のとおり
  var NAMES = {
    1: 'ほっかいどう', 2: 'あおもり', 3: 'いわて', 4: 'みやぎ', 5: 'あきた', 6: 'やまがた', 7: 'ふくしま',
    8: 'いばらき', 9: 'とちぎ', 10: 'ぐんま', 11: 'さいたま', 12: 'ちば', 13: 'とうきょう', 14: 'かながわ',
    15: 'にいがた', 16: 'とやま', 17: 'いしかわ', 18: 'ふくい', 19: 'やまなし', 20: 'ながの', 21: 'ぎふ',
    22: 'しずおか', 23: 'あいち', 24: 'みえ', 25: 'しが', 26: 'きょうと', 27: 'おおさか', 28: 'ひょうご',
    29: 'なら', 30: 'わかやま', 31: 'とっとり', 32: 'しまね', 33: 'おかやま', 34: 'ひろしま', 35: 'やまぐち',
    36: 'とくしま', 37: 'かがわ', 38: 'えひめ', 39: 'こうち', 40: 'ふくおか', 41: 'さが', 42: 'ながさき',
    43: 'くまもと', 44: 'おおいた', 45: 'みやざき', 46: 'かごしま', 47: 'おきなわ'
  };
  var STORE_KEY = 'pref-puzzle-kana';
  var GAP = 8;        // 帯と右上のボタンの間にあける幅（px）
  var DODGE_PAD = 12; // ピースがこの距離（px）まで近づいたら帯を薄くする

  function nameOf(code) { return NAMES[Number(code)] || ''; }

  var api = { NAMES: NAMES, name: nameOf, STORE_KEY: STORE_KEY };

  var doc = root && root.document;
  var band = doc && doc.getElementById('kana-band');
  var button = doc && doc.getElementById('kana-toggle');
  if (!band) {
    // DOM がない（Node）・帯がない: 何もしない
    api.show = api.clear = api.setEnabled = api.dodge = function () {};
    api.isEnabled = function () { return false; };
    return api;
  }
  var textEl = band.querySelector('.kana-text') || band;

  var enabled = loadEnabled();
  var lastId = null;   // 最後に show された県（OFF の間も覚えておく）
  var shownId = null;  // いま帯に出している県
  var shows = 0;       // 検証用: 帯に出した回数
  var dodging = false; // 持っているピースが帯にかかっていて、帯を薄くしている

  function loadEnabled() {
    try { return root.localStorage.getItem(STORE_KEY) !== '0'; } catch (_) { return true; }
  }
  function saveEnabled() {
    try { root.localStorage.setItem(STORE_KEY, enabled ? '1' : '0'); } catch (_) { /* 保存できなくても続ける */ }
  }

  function hide() {
    shownId = null;
    setDodge(false);
    band.hidden = true;
    band.classList.remove('pop');
    textEl.textContent = '';
  }

  function render(code) {
    var text = nameOf(code);
    if (!text) { hide(); return; }
    shownId = Number(code);
    textEl.textContent = text;
    band.setAttribute('aria-label', text);
    band.hidden = false;
    band.classList.remove('pop');
    void band.offsetWidth; // アニメーションをやり直す
    band.classList.add('pop');
    shows++;
    place();
  }

  // 右上のボタンと横に重なるときは、ボタンの段の下に下げる
  function place() {
    if (band.hidden) return;
    band.classList.remove('low');
    // 出るときのアニメーション（縮小・移動）を含まない、落ち着いたときの位置で比べる（#stage は画面の左上にある）
    var r = { top: band.offsetTop, right: band.offsetLeft + band.offsetWidth }, left = Infinity, bottom = -Infinity;
    Array.prototype.forEach.call(doc.querySelectorAll('#voice-toggle, #kana-toggle, #level-toggle'), function (b) {
      var q = b.getBoundingClientRect();
      if (!q.width) return;
      left = Math.min(left, q.left);
      bottom = Math.max(bottom, q.bottom);
    });
    if (r.right > left - GAP && r.top < bottom + GAP) band.classList.add('low');
  }

  function setDodge(on) {
    if (on === dodging) return;
    dodging = on;
    band.classList.toggle('dodge', on);
  }

  // box: 持って動かしているピースの画面上の範囲 [x0, y0, x1, y1]（持っていないときは null）
  function dodge(box) {
    var on = false;
    if (box && shownId != null) {
      var x0 = band.offsetLeft, y0 = band.offsetTop, x1 = x0 + band.offsetWidth, y1 = y0 + band.offsetHeight;
      on = box[2] > x0 - DODGE_PAD && box[0] < x1 + DODGE_PAD && box[3] > y0 - DODGE_PAD && box[1] < y1 + DODGE_PAD;
    }
    setDodge(on);
  }

  function show(code) {
    if (!nameOf(code)) return;
    lastId = Number(code);
    if (enabled) render(lastId);
  }

  function clear() {
    lastId = null;
    hide();
  }

  function setEnabled(on) {
    enabled = !!on;
    saveEnabled();
    if (button) button.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    if (!enabled) hide();
    else if (lastId != null) render(lastId);
  }

  band.addEventListener('animationend', function () { band.classList.remove('pop'); });
  root.addEventListener('resize', place);
  // レベルの数字（ボタンの幅）が変わったときも置き直す
  var lvBtn = doc.getElementById('level-toggle');
  if (lvBtn && typeof root.MutationObserver === 'function') {
    new root.MutationObserver(place).observe(lvBtn, { childList: true, subtree: true, characterData: true });
  }

  if (button) {
    button.addEventListener('click', function (e) {
      e.preventDefault();
      setEnabled(!enabled);
    });
    // ボタンを押しても地図やピースの操作が始まらないように
    button.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    button.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    button.setAttribute('aria-pressed', enabled ? 'true' : 'false');
  }
  hide();

  api.show = show;
  api.clear = clear;
  api.dodge = dodge;
  api.setEnabled = setEnabled;
  api.isEnabled = function () { return enabled; };
  // 検証用（画面には何も出さない）
  api.debug = {
    state: function () {
      // 帯の位置と大きさ（出るときのアニメーションの拡大・移動を含まない、落ち着いたときの位置）
      var r = { x: band.offsetLeft, y: band.offsetTop, width: band.offsetWidth, height: band.offsetHeight };
      return {
        enabled: enabled,
        lastId: lastId,
        shownId: shownId,
        visible: !band.hidden && r.width > 0,
        text: band.hidden ? '' : textEl.textContent,
        low: band.classList.contains('low'),
        dodging: dodging,
        opacity: Number(root.getComputedStyle(band).opacity),
        shows: shows,
        rect: { x: r.x, y: r.y, w: r.width, h: r.height },
        stored: (function () { try { return root.localStorage.getItem(STORE_KEY); } catch (_) { return null; } })()
      };
    }
  };
  return api;
});
