/*
 * voice.js — 世界40か国パズルの音声（BRIEF2。都道府県版 pref-puzzle の BRIEF2 と同じ方式）。
 *
 *   持ったとき   WorldVoice.hold(order)    … その国の hold（国名＋短い呼びかけ）。BRIEF4 以降は、持って指が動いた（ドラッグを始めた）とき
 *   はまったとき WorldVoice.placed(order)  … その国の placed（知識の一言）
 *   間違えたとき WorldVoice.miss()         … 励まし5本からランダム（同じものは2回続けない）
 *   完成したとき WorldVoice.complete()     … 完成2本からランダム（紙吹雪が出るのと同時に game.js から呼ぶ）
 *   タップしたとき WorldVoice.hook(order, iso) … その国の音フック hooks/{order2桁}_{ISO}.mp3（BRIEF4。例 01_RUS.mp3）
 *
 * - 音フック（BRIEF4）は hold/placed とは別系統の素材（hooks/ に40本）で、トレイのピースをタップした（動かさずに離した）ときだけ
 *   game.js から呼ぶ。ドラッグを始めたときは今まで通り hold、はまったときは placed だけ。ファイル名は order と ISO で決まる
 *   （BRIEF4 で固定。素材を差し替えるときはファイルを置き換えるだけ）。鳴らし方は下の BRIEF2 の音声と同じ:
 *   共有の <audio> 1個で常に1本、新しい音が始まれば止める、ON/OFF ボタンで OFF の間は鳴らさない、読み込み失敗は無音で続ける。
 * - ファイル名は data/voice_files.js（WORLD_VOICE_FILES）から引く。この一覧は audio/ の中身ではなく、
 *   正本の voice/production_manifest.json から作る（tools/build-voice-list.mjs）。order（GeoJSON の 1〜40）と
 *   hold/placed で1本に決まる。audio/ にまだ置かれていないファイル（hold/placed/complete は後日追加）は
 *   読み込みに失敗して無音のまま進み、置けばコードを変えずに鳴りはじめる。
 * - 鳴らすのは常に1本だけ。共有の <audio> 1個（DOM には置かない）を使い回し、新しい音を始めるときは再生中の音を
 *   止める（常に最新を優先。placed の途中で次のピースを持てば hold が placed を打ち切る）。
 *   file:// で開いても鳴るように Web Audio ではなく HTMLAudio を使う。
 * - iPad Safari の制限: <audio> はユーザー操作の中で一度再生するまで、プログラムから鳴らせない。
 *   しかも指を置いた瞬間（touchstart/pointerdown）は操作として扱われず、指を離したとき（touchend）に扱われる。
 *   そこで、まだ一度も再生に成功していない間は、触る・離す・クリック・キーのたびに無音を再生して
 *   <audio> の解錠を試み、実際に再生が成功した時点で解錠済みとする。以降はどの場面でも鳴らせる。
 *   ページを開いただけでは何も読み込まず、鳴らさない（音は必ずユーザーが触った後）。
 *   そのため iPad では、ページを開いて最初に持った1か国の hold は鳴らないことがある（指を離した時点で解錠される）。
 * - 右上の小さな固定ボタン1個（「あ」の右。アイコンのみ、文字なし）で ON/OFF。既定は ON
 *   （保存せず、ページを開くたびに ON。都道府県版と同じ）。OFF にすると再生中の音もすぐ止め、OFF の間は何も鳴らさない。
 * - 読み込み失敗・再生拒否はすべて握りつぶして無音で続ける（ゲームは止めない）。
 */
(function () {
  'use strict';

  var FILES = window.WORLD_VOICE_FILES || null;
  var BASE = 'audio/';
  var HOOK_BASE = 'hooks/';   // 音フック（BRIEF4）
  var HOOK_COUNT = 40;
  var LOG_MAX = 300;

  var el = null;          // 共有の <audio>（DOM には置かない）
  var enabled = true;
  var unlocked = false;
  var lastEnc = -1;
  var current = null;     // いま鳴らしている（鳴らそうとしている）音 {kind, id, file, path, entry}
  var log = [];           // 検証用: 再生要求の記録
  var errors = 0;         // 読み込めなかった回数（無音で続けた回数）

  function now() { return window.performance && performance.now ? performance.now() : Date.now(); }

  // 共有の <audio> がいま current の音を指しているか（解錠用の無音のときは false）
  function isCurrentSrc(a) {
    if (!current || !a) return false;
    var src = String(a.src || ''), f = current.path;
    return src.length >= f.length && src.slice(-f.length) === f;
  }

  function audio() {
    if (el) return el;
    if (typeof window.Audio !== 'function') return null;
    try {
      el = new window.Audio();
      el.preload = 'auto';
      // 読み込み失敗（ファイルがまだ無い・壊れている・通信できない）は記録だけして無音で続行
      el.addEventListener('error', function () {
        if (!isCurrentSrc(el)) return;
        errors++;
        current.entry.failed = true;
      });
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

  function safePlay(a, how, entry) {
    try {
      var p = a.play();
      if (p && typeof p.then === 'function') {
        p.then(function () {
          markUnlocked(how);
          if (entry) entry.started = true;
        }, function (err) {
          if (entry) entry.rejected = (err && err.name) || 'Error'; // 再生拒否・読み込み失敗: 無音で続行
        });
      } else {
        markUnlocked(how); // play() が Promise を返さない古いブラウザ
        if (entry) entry.started = true;
      }
    } catch (err) {
      if (entry) entry.rejected = (err && err.name) || 'Error';
    }
  }

  function stopAudio() {
    if (!el) return;
    try { el.pause(); } catch (_) { /* noop */ }
  }

  // 新しい音を始める（再生中の音は止める。重ねて鳴らさない）。base はフォルダ（省略時は audio/。音フックは hooks/）
  function play(kind, id, file, base) {
    if (!file) return;
    if (!enabled) { record({ kind: kind, id: id, file: file, muted: true }); return; }
    var entry = { kind: kind, id: id, file: file, unlocked: unlocked };
    record(entry);
    var a = audio();
    if (!a) { entry.rejected = 'NoAudio'; return; }
    stopAudio();
    var path = (base || BASE) + file;
    current = { kind: kind, id: id, file: file, path: path, entry: entry };
    try {
      a.src = path;
    } catch (_) {
      entry.rejected = 'Error';
      return;
    }
    safePlay(a, kind, entry);
  }

  // ---------- iPad Safari 向けの解錠 ----------
  // window の capture で受けるので、ゲーム側の処理（hold などの再生）より先に動く。
  function onUserEvent(e) {
    if (unlocked) return;
    var a = audio();
    if (!a || !a.paused) return; // 再生中（許可された音が鳴り始めている）なら邪魔しない
    record({ kind: 'unlock-try', event: e.type });
    try {
      if (silentSrc) { a.src = silentSrc; safePlay(a, 'silent:' + e.type, null); } else { a.load(); markUnlocked('load:' + e.type); }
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
    button.addEventListener('contextmenu', function (e) { e.preventDefault(); });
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

  function fileOf(kind, order) {
    return FILES && FILES[kind] ? FILES[kind][order] || null : null;
  }

  // 音フックのファイル名（BRIEF4: {order2桁}_{ISO}.mp3。order と ISO は GeoJSON の order 1〜40・iso_a3）
  function hookFile(order, iso) {
    order = Number(order);
    iso = String(iso || '');
    if (!(order >= 1 && order <= HOOK_COUNT && order === Math.floor(order)) || !/^[A-Z]{3}$/.test(iso)) return null;
    return (order < 10 ? '0' : '') + order + '_' + iso + '.mp3';
  }

  window.WorldVoice = {
    hold: function (order) { play('hold', order, fileOf('hold', order)); },
    placed: function (order) { play('placed', order, fileOf('placed', order)); },
    // 音フック（BRIEF4）: タップしたときだけ game.js から呼ぶ
    hook: function (order, iso) { play('hook', Number(order), hookFile(order, iso), HOOK_BASE); },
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
    hookFile: hookFile,
    setEnabled: setEnabled,
    isEnabled: function () { return enabled; },
    stop: stopAudio,

    // 検証用（画面には何も出さない）
    debug: {
      state: function () {
        var src = el ? String(el.src || '') : '';
        return {
          enabled: enabled,
          unlocked: unlocked,
          current: current ? { kind: current.kind, id: current.id, file: current.file } : null,
          src: src.indexOf('data:') === 0 ? 'silent' : src.split('/').pop(),
          paused: el ? el.paused : true,
          currentTime: el ? el.currentTime : 0,
          errors: errors,
          files: FILES ? { hold: Object.keys(FILES.hold || {}).length, placed: Object.keys(FILES.placed || {}).length, enc: (FILES.enc || []).length, complete: (FILES.complete || []).length } : null
        };
      },
      log: function () { return log.map(function (e) { return Object.assign({}, e); }); },
      clearLog: function () { log.length = 0; }
    }
  };
})();
