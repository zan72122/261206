# 都道府県パズル（pref-puzzle）

`index.html` を開けばすぐ遊べます（`file://` で直接開いても、GitHub Pages でも動きます）。外部リソースは使っていません。仕様は [BRIEF.md](BRIEF.md) を参照してください。

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | 画面（Canvas 3枚）とスタイル |
| `js/geo.js` | 投影（メルカトル）、ピースの形、吸着判定、全県検証。ブラウザと Node の両方で使う |
| `js/game.js` | 描画と操作（ドラッグ・パン・ピンチ・ホイール）、トレイ、完成演出 |
| `data/prefectures_simplified.geojson` | 形状データ（唯一の元データ） |
| `data/prefectures_simplified.js` | 上の geojson をそのまま `window.PREF_GEOJSON = …` で包んだもの（`file://` では fetch が使えないため）。geojson を差し替えたら `node tools/build-data.mjs` で作り直す |
| `tools/verify.mjs` | データと吸着判定の検証（Node のみ、依存なし） |
| `tools/e2e.cjs` | ブラウザで実際にドラッグして47県をはめる E2E テスト（Playwright） |

## 検証

```bash
node tools/verify.mjs
```

```bash
node tools/e2e.cjs
```

`tools/e2e.cjs` には Playwright と Chromium が必要です（`npm i -D playwright && npx playwright install chromium`）。グローバルに入っている場合は `NODE_PATH=$(npm root -g) node tools/e2e.cjs` で動きます。

ブラウザのコンソールからも確認できます（画面には何も出ません）。

- `PrefPuzzle.selfTest()` … 全47県のデータと吸着判定を、いまの画面サイズの全体表示〜最大拡大で確認
- `PrefPuzzle.autoSolve()` … 残りの県を実際のドロップ処理で順にはめる（完成演出まで確認できる）
- `PrefPuzzle.status()` … 進行状況

## 実装メモ

- ピース（トレイ表示とドラッグ中の形）は県の本体と近くの島。遠い離島（東京都の伊豆・小笠原、鹿児島県の奄美、沖縄県の宮古・八重山など）はピースに含めず、はまった時に県全体として地図上で緑になる（`geo.js` の `CORE`）。
- 吸着: ピースの重心と正解位置の距離で判定。県の大きさの半分（画面上は最低 26px）を基本に、最寄りの他県の中心までの距離の 75%・県の大きさの 90%・約80km を上限にしている（`geo.js` の `SNAP`）。隣の県の位置や県1つ分ずれた位置でははまらない。
- 指でピースを持つと 28px 上に浮かせて指で隠れないようにしている（`game.js` の `TOUCH_LIFT`）。
- パン・ピンチ中は地図を描き直さず CSS transform で動かし、指を止めた／離したときにくっきり描き直す。
