/*
 * kana.js — 国名のひらがな表示（BRIEF 仕様11。都道府県版 pref-puzzle の BRIEF6 方式）。
 *
 *   ピースを持ったとき   WorldKana.show('ろしあ') … 画面上部中央の帯に、国名を全部ひらがなで大きく出す
 *   はまったとき         WorldKana.show('ろしあ') … 同じ帯に出し直す（軽くポンと出る）
 *
 * - 帯は次に show されるまで出したまま（じっくり読めるように）。間違えて落としたとき・トレイに戻ったときも、
 *   最後に持った国のまま。はめた後も、次のピースを持つまで残る。
 * - 右上の「あ」ボタン（大人向け）で ON/OFF。初期は ON、設定は localStorage に保存。
 *   OFF の間は帯ごと隠す。ON に戻したときは、直前の国名をすぐ出す。
 *   固定UIは左から レベル（level.js、BRIEF3）・「あ」・音声ボタン（voice.js、BRIEF2）の3つ。音声・レベルとは互いに影響しない。
 * - 帯は #stage の中、持っているピースを描く #fx の下に置く（ピースが帯に隠れない）。触っても地図の操作を
 *   邪魔しない（pointer-events: none）。右上のボタン（3つのうち最も左のレベルのボタンまで）と重なる狭い画面では、
 *   ボタンの段の下に下げる。
 *   持って動かしているピースが帯にかかる間だけ、帯を薄くして下の地図を見せる（WorldKana.dodge(ピースの画面上の範囲)）。
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WorldKana = api;
})(typeof window !== 'undefined' ? window : this, function (root) {
  'use strict';

  var STORE_KEY = 'world-puzzle-kana';
  var GAP = 8;        // 帯と右上のボタンの間にあける幅（px）
  var DODGE_PAD = 12; // ピースがこの距離（px）まで近づいたら帯を薄くする

  var api = { STORE_KEY: STORE_KEY };

  var doc = root && root.document;
  var band = doc && doc.getElementById('kana-band');
  var button = doc && doc.getElementById('kana-toggle');
  if (!band) {
    api.show = api.clear = api.setEnabled = api.dodge = function () {};
    api.isEnabled = function () { return false; };
    return api;
  }
  var textEl = band.querySelector('.kana-text') || band;

  var enabled = loadEnabled();
  var lastText = '';   // 最後に show された国名（OFF の間も覚えておく）
  var shownText = '';  // いま帯に出している国名
  var shows = 0;       // 検証用: 帯に出した回数
  var dodging = false;

  function loadEnabled() {
    try { return root.localStorage.getItem(STORE_KEY) !== '0'; } catch (_) { return true; }
  }
  function saveEnabled() {
    try { root.localStorage.setItem(STORE_KEY, enabled ? '1' : '0'); } catch (_) { /* 保存できなくても続ける */ }
  }

  function hide() {
    shownText = '';
    setDodge(false);
    band.hidden = true;
    band.classList.remove('pop');
    textEl.textContent = '';
  }

  function render(text) {
    if (!text) { hide(); return; }
    shownText = text;
    textEl.textContent = text;
    band.setAttribute('aria-label', text);
    band.hidden = false;
    band.classList.remove('pop');
    void band.offsetWidth; // アニメーションをやり直す
    band.classList.add('pop');
    shows++;
    place();
  }

  // 右上のボタン（左から レベル（BRIEF3）・「あ」・音声）と横に重なるときは、ボタンの段の下に下げる
  function place() {
    if (band.hidden) return;
    band.classList.remove('low');
    var left = Infinity, bottom = -Infinity;
    Array.prototype.forEach.call(doc.querySelectorAll('#voice-toggle, #kana-toggle, #level-toggle'), function (b) {
      var q = b.getBoundingClientRect();
      if (!q.width) return;
      left = Math.min(left, q.left);
      bottom = Math.max(bottom, q.bottom);
    });
    if (left === Infinity) return;
    var top = band.offsetTop, right = band.offsetLeft + band.offsetWidth;
    if (right > left - GAP && top < bottom + GAP) band.classList.add('low');
  }

  function setDodge(on) {
    if (on === dodging) return;
    dodging = on;
    band.classList.toggle('dodge', on);
  }

  // box: 持って動かしているピースの画面上の範囲 [x0, y0, x1, y1]（持っていないときは null）
  function dodge(box) {
    var on = false;
    if (box && shownText) {
      var x0 = band.offsetLeft, y0 = band.offsetTop, x1 = x0 + band.offsetWidth, y1 = y0 + band.offsetHeight;
      on = box[2] > x0 - DODGE_PAD && box[0] < x1 + DODGE_PAD && box[3] > y0 - DODGE_PAD && box[1] < y1 + DODGE_PAD;
    }
    setDodge(on);
  }

  function show(text) {
    text = String(text || '');
    if (!text) return;
    lastText = text;
    if (enabled) render(lastText);
  }

  function clear() {
    lastText = '';
    hide();
  }

  function setEnabled(on) {
    enabled = !!on;
    saveEnabled();
    if (button) button.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    if (!enabled) hide();
    else if (lastText) render(lastText);
  }

  band.addEventListener('animationend', function () { band.classList.remove('pop'); });
  root.addEventListener('resize', place);
  // レベルのボタン（level.js）の数字が変わって幅が変わったら置き直す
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
      return {
        enabled: enabled,
        lastText: lastText,
        visible: !band.hidden && band.offsetWidth > 0,
        text: band.hidden ? '' : textEl.textContent,
        low: band.classList.contains('low'),
        dodging: dodging,
        shows: shows,
        rect: { x: band.offsetLeft, y: band.offsetTop, w: band.offsetWidth, h: band.offsetHeight },
        stored: (function () { try { return root.localStorage.getItem(STORE_KEY); } catch (_) { return null; } })()
      };
    }
  };
  return api;
});
