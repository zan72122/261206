/*
 * voice.js — 沖縄本島 市町村パズルの音声（BRIEF2）。日本版 pref-puzzle の音声と同じ仕組み。
 *
 *   持ったとき   OkinawaVoice.hold(市町村コード)    … その市町村の hold（市町村名）
 *   はまったとき OkinawaVoice.placed(市町村コード)  … その市町村の placed（市町村名＋知識1文）
 *   間違えたとき OkinawaVoice.miss()                … 励まし5本からランダム（同じものは2回続けない）
 *   完成したとき OkinawaVoice.complete()            … 完成2本からランダム
 *
 * - 鳴らすのは常に1本だけ。共有の <audio> 1個を使い回し、新しい音を始めるときは再生中の音を止める
 *   （placed の途中で次のピースを持てば hold で打ち切る。常に最新を優先）。
 * - iPad Safari の制限: <audio> はユーザー操作の中で一度再生するまでプログラムから鳴らせない。
 *   しかも指を置いた瞬間（pointerdown/touchstart）は操作として扱われず、指を離したとき（touchend）に扱われる。
 *   そこで、まだ一度も再生に成功していない間は、触る・離す・クリック・キーのたびに無音を再生して
 *   <audio> の解錠を試み、実際に再生が成功した時点で解錠済みとする。以降はどの場面でも鳴らせる。
 *   ページを開いただけでは何も読み込まず、鳴らさない（必ずユーザーのタッチ以降に鳴る）。
 * - 右上の小さなボタン1個で ON/OFF（アイコンのみ、文字なし、既定は ON）。OFF にすると再生中の音もすぐ止める。
 * - 読み込み失敗・再生拒否はすべて握りつぶして無音で続ける（ゲームは止めない）。
 */
(function () {
  'use strict';

  var FILES = window.OKINAWA_VOICE_FILES || null;
  var BASE = 'audio/';
  var LOG_MAX = 300;

  var el = null;          // 共有の <audio>（DOM には置かない）
  var enabled = true;
  var unlocked = false;
  var lastEnc = -1;
  var current = null;     // いま鳴らしている（鳴らそうとしている）音 {kind, id, file}
  var log = [];           // 検証用: 再生要求の記録
  var errors = 0;

  function now() { return window.performance && performance.now ? performance.now() : Date.now(); }

  function audio() {
    if (el) return el;
    if (typeof window.Audio !== 'function') return null;
    try {
      el = new window.Audio();
      el.preload = 'auto';
      el.addEventListener('error', function () { errors++; }); // 読み込み失敗は無音で続行
    } catch (_) {
      el = null;
    }
    return el;
  }

  // 解錠用の無音（0.05秒の WAV を data URI で作る。外部ファイルは使わない）
  var silentSrc = (function () {
    try {
      var n = 400, bytes = [], i;
      var u32 = function (v) { bytes.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255); };
      var u16 = function (v) { bytes.push(v & 255, (v >> 8) & 255); };
      var str = function (s) { for (var k = 0; k < s.length; k++) bytes.push(s.charCodeAt(k)); };
      str('RIFF'); u32(36 + n); str('WAVE'); str('fmt '); u32(16); u16(1); u16(1); u32(8000); u32(8000); u16(1); u16(8);
      str('data'); u32(n);
      for (i = 0; i < n; i++) bytes.push(128);
      var bin = '';
      for (i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return 'data:audio/wav;base64,' + window.btoa(bin);
    } catch (_) {
      return '';
    }
  })();

  function record(entry) {
    entry.t = now();
    log.push(entry);
    if (log.length > LOG_MAX) log.splice(0, log.length - LOG_MAX);
  }

  function markUnlocked(how) {
    if (unlocked) return;
    unlocked = true;
    record({ kind: 'unlocked', by: how });
  }

  function safePlay(a, how) {
    try {
      var p = a.play();
      if (p && typeof p.then === 'function') {
        p.then(function () { markUnlocked(how); }, function () { /* 再生拒否・読み込み失敗: 無音で続行 */ });
      } else {
        markUnlocked(how); // play() が Promise を返さない古いブラウザ
      }
    } catch (_) { /* noop */ }
  }

  function stopAudio() {
    if (!el) return;
    try { el.pause(); } catch (_) { /* noop */ }
  }

  // 新しい音を始める（再生中の音は止める）
  function play(kind, id, file) {
    if (!file) return;
    if (!enabled) { record({ kind: kind, id: id, file: file, muted: true }); return; }
    var a = audio();
    if (!a) return;
    stopAudio();
    current = { kind: kind, id: id, file: file };
    record({ kind: kind, id: id, file: file, unlocked: unlocked });
    try {
      a.src = BASE + file;
    } catch (_) {
      return;
    }
    safePlay(a, kind);
  }

  // ---------- iPad Safari 向けの解錠 ----------
  // window の capture で受けるので、ゲーム側の処理（hold などの再生）より先に動く。
  function onUserEvent(e) {
    if (unlocked) return;
    var a = audio();
    if (!a || !a.paused) return; // 再生中（許可された音が鳴り始めている）なら邪魔しない
    record({ kind: 'unlock-try', event: e.type });
    try {
      if (silentSrc) { a.src = silentSrc; safePlay(a, 'silent:' + e.type); } else { a.load(); markUnlocked('load:' + e.type); }
    } catch (_) { /* noop */ }
  }

  ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach(function (type) {
    window.addEventListener(type, onUserEvent, { capture: true, passive: true });
  });

  // 画面が隠れたら鳴っている音を止める
  document.addEventListener('visibilitychange', function () { if (document.hidden) stopAudio(); });

  // ---------- ON/OFF ボタン ----------
  var button = document.getElementById('voice-toggle');

  function setEnabled(on) {
    enabled = !!on;
    if (!enabled) stopAudio();
    if (button) button.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    record({ kind: enabled ? 'on' : 'off' });
  }

  if (button) {
    button.addEventListener('click', function (e) {
      e.preventDefault();
      setEnabled(!enabled);
    });
    // ボタンを押しても地図やピースの操作が始まらないように
    button.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    button.addEventListener('wheel', function (e) { e.preventDefault(); }, { passive: false });
    button.setAttribute('aria-pressed', 'true');
  }

  // ---------- 場面ごとの再生 ----------
  function pick(list, avoid) {
    if (!list || !list.length) return -1;
    if (list.length === 1) return 0;
    var i;
    do { i = Math.floor(Math.random() * list.length); } while (i === avoid);
    return i;
  }

  window.OkinawaVoice = {
    hold: function (code) {
      if (FILES) play('hold', String(code), FILES.hold[code]);
    },
    placed: function (code) {
      if (FILES) play('placed', String(code), FILES.placed[code]);
    },
    miss: function () {
      if (!FILES) return;
      var i = pick(FILES.enc, lastEnc);
      if (i < 0) return;
      lastEnc = i;
      play('miss', null, FILES.enc[i]);
    },
    complete: function () {
      if (!FILES) return;
      var i = pick(FILES.complete, -1);
      if (i >= 0) play('complete', null, FILES.complete[i]);
    },
    setEnabled: setEnabled,
    isEnabled: function () { return enabled; },
    stop: stopAudio,

    // 検証用（画面には何も出さない）
    debug: {
      state: function () {
        return {
          enabled: enabled,
          unlocked: unlocked,
          current: current,
          src: el ? el.currentSrc || el.src : '',
          paused: el ? el.paused : true,
          currentTime: el ? el.currentTime : 0,
          errors: errors,
          files: FILES ? { hold: Object.keys(FILES.hold).length, placed: Object.keys(FILES.placed).length, enc: FILES.enc.length, complete: FILES.complete.length } : null
        };
      },
      log: function () { return log.slice(); },
      clearLog: function () { log.length = 0; }
    }
  };
})();
