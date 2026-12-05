# 都道府県パズル（pref-puzzle）

`index.html` を開けばすぐ遊べます（`file://` で直接開いても、GitHub Pages でも動きます）。外部リソースは使っていません。仕様は [BRIEF.md](BRIEF.md)（ゲーム）と [BRIEF2.md](BRIEF2.md)（音声）を参照してください。

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | 画面（Canvas 3枚と音声ボタン）とスタイル |
| `js/geo.js` | 投影（メルカトル）、ピースの形、吸着判定、全県検証。ブラウザと Node の両方で使う |
| `js/game.js` | 描画と操作（ドラッグ・パン・ピンチ・ホイール）、トレイ、完成演出 |
| `js/voice.js` | 音声（持った・はまった・間違えた・完成）と右上の音声 ON/OFF ボタン |
| `audio/` | 音声 MP3 101本（県ごとの hold/placed、励まし enc01〜05、完成 complete 2本） |
| `data/voice_files.js` | 場面ごとの再生ファイル一覧（`audio/` のファイル名から `node tools/build-voice-list.mjs` で生成。音声を差し替えたら作り直す） |
| `data/prefectures_simplified.geojson` | 形状データ（唯一の元データ） |
| `data/prefectures_simplified.js` | 上の geojson をそのまま `window.PREF_GEOJSON = …` で包んだもの（`file://` では fetch が使えないため）。geojson を差し替えたら `node tools/build-data.mjs` で作り直す |
| `tools/verify.mjs` | データ・吸着判定・音声ファイル一覧の検証（Node のみ、依存なし） |
| `tools/e2e.cjs` | ブラウザで実際にドラッグして47県をはめる E2E テスト（Playwright） |
| `tools/e2e-voice.cjs` | 音声の E2E テスト（場面ごとの再生、1本ずつ鳴ること、ON/OFF、iPad Safari の再生制限の再現、読み込み失敗） |

## 検証

```bash
node tools/verify.mjs
```

```bash
node tools/e2e.cjs
```

```bash
node tools/e2e-voice.cjs
```

`tools/e2e.cjs` と `tools/e2e-voice.cjs` には Playwright と Chromium が必要です（`npm i -D playwright && npx playwright install chromium`）。グローバルに入っている場合は `NODE_PATH=$(npm root -g) node tools/e2e.cjs` で動きます。

ブラウザのコンソールからも確認できます（画面には何も出ません）。

- `PrefPuzzle.selfTest()` … 全47県のデータと吸着判定を、いまの画面サイズの全体表示〜最大拡大で確認
- `PrefPuzzle.autoSolve()` … 残りの県を実際のドロップ処理で順にはめる（完成演出まで確認できる）
- `PrefPuzzle.status()` … 進行状況
- `PrefVoice.debug.state()` / `PrefVoice.debug.log()` … 音声の状態と、これまでの再生要求（OFF 中の要求は `muted: true`）

## 実装メモ

- ピース（トレイ表示とドラッグ中の形）は県の本体と近くの島。遠い離島（東京都の伊豆・小笠原、鹿児島県の奄美、沖縄県の宮古・八重山など）はピースに含めず、はまった時に県全体として地図上で緑になる（`geo.js` の `CORE`）。
- 吸着: ピースの重心と正解位置の距離で判定。県の大きさの半分（画面上は最低 26px）を基本に、最寄りの他県の中心までの距離の 75%・県の大きさの 90%・約80km を上限にしている（`geo.js` の `SNAP`）。隣の県の位置や県1つ分ずれた位置でははまらない。
- 指でピースを持つと 28px 上に浮かせて指で隠れないようにしている（`game.js` の `TOUCH_LIFT`）。
- パン・ピンチ中は地図を描き直さず CSS transform で動かし、指を止めた／離したときにくっきり描き直す。

### 音声

- 持ったとき その県の hold、はまったとき その県の placed、地図の違う場所で離したとき 励まし5本からランダム（直前と同じものは選ばない）、完成したとき 紙吹雪が出るのと同時に完成2本からランダム。
- トレイの上で離した（戻しただけの）ときは励まさない。地図に運んで違う場所で離したときだけ。
- 鳴らすのは常に1本だけ。`<audio>` 1個を使い回し、新しい音を始めるときは再生中の音を止める（最後の県の placed は、0.3秒後に始まる完成の音で止まる）。
- iPad Safari では、ユーザー操作の中で一度再生するまで音を鳴らせず、指を置いた瞬間はまだ操作として扱われない。そのため、ページを開いた直後の最初の1県は、持ったときの hold が鳴らないことがある。指を離した時点で無音を再生して解錠し、はまった音以降は鳴る。
- ページを開いただけでは音声を読み込まず、鳴らさない。読み込みに失敗した音は無音のまま進む。
- 右上の小さなボタンで ON/OFF（既定は ON、ページを開くたびに ON に戻る）。OFF にすると鳴っている音もすぐ止まる。ボタンを押しても地図やピースは動かない。
