# world-puzzle 進捗（世界・有名40か国 型あわせゲーム MVP）

仕様は [BRIEF.md](BRIEF.md)。エントリは `world-puzzle/index.html`（file:// で開いても、GitHub Pages でも動く）。

## 状況

| 日付 | 内容 | 状態 |
|---|---|---|
| 2026-12-06 | 形状処理 `js/geo.js`（メルカトル・±80度クリップ・面積最大ポリゴン基準の中心・最低サイズ化・吸着判定・自己検証） | 済 |
| 2026-12-06 | ゲーム本体 `js/game.js`・`js/kana.js`・`index.html`、素材の `<script>` 用ラッパー `data/world_countries_simplified.js` | 済 |
| 2026-12-06 | 検証 `tools/verify.mjs`（Node）・`tools/e2e.cjs`（Playwright 実ドラッグ） | 済（どちらも全項目 OK） |
| 2026-12-06 | ルート index.html からのリンク（3枚目のカード、サムネイル `thumb.svg`） | 済 |
| 2026-12-06 | 最新の main（pref-puzzle かんたんモード・world-puzzle-exp/）を取り込み、統合後に全検証をやり直し | 済（衝突なし・全項目 OK） |
| 2026-12-06 | main への反映（[zan72122/261206#1](https://github.com/zan72122/261206/pull/1) をマージ、main 82c8d27）→ GitHub Pages で公開 | 済 |
| 2026-12-06 | BRIEF2（音声補完）: `js/voice.js`・`data/voice_files.js`・`tools/build-voice-list.mjs`、game.js の場面フック、右上の音声ボタン | 実装済み（下の「BRIEF2」節） |
| 2026-12-06 | BRIEF2 の検証: `verify.mjs`・`e2e.cjs` を音声ありの仕様に更新、`tools/e2e-voice.cjs` を新規作成 | スクリプトは作成済み・**未実行**（作業セッションで node の実行が許可されなかったため） |

公開: https://zan72122.github.io/261206/world-puzzle/ （ルートは https://zan72122.github.io/261206/ ）。
main 82c8d27 の「pages build and deployment」は build・deploy とも成功し、github-pages 環境へのデプロイ状態は success
（公開 URL https://zan72122.github.io/261206/ ）。ビルドログの成果物一覧に `world-puzzle/index.html`・`js/`・`data/`・`thumb.svg`
とルート `index.html` が入っていることを確認した。作業環境のネットワーク設定で github.io への接続が許可されていないため、
公開ページそのものをブラウザで開いての確認はしていない（同じファイルをローカルの HTTP 配信で開く E2E はすべて OK）。

BRIEF には「ルート index.html を変更しない」とあるが、依頼者からの明示の指示によりリンク（カード1枚）だけを追加した。
既存の `pref-puzzle/`・`okinawa-puzzle/` には手を入れていない。

## ファイル

- `index.html` … 画面（Canvas 3層・ひらがな帯・「あ」ボタン・音声ボタン（BRIEF2））
- `js/geo.js` … 形状データ処理と吸着判定（ブラウザ／Node 共通、`window.WorldGeo`）
- `js/game.js` … ゲーム本体（`window.WorldPuzzle` に検証用 API）
- `js/kana.js` … 国名のひらがな帯と ON/OFF（`window.WorldKana`）
- `data/world_countries_simplified.geojson` … 素材（唯一の形状データ。変更しない）
- `data/world_countries_simplified.js` … 上の GeoJSON を `<script>` で読めるように包んだもの（`node tools/build-data.mjs` で生成）
- `thumb.svg` … ルート index.html のカード用の世界地図（`node tools/build-thumb.mjs` で素材から生成。緑の陸地に白い境界線、南極なし）
- `tools/build-data.mjs` … 上の `.js` ラッパーを作る
- `tools/build-thumb.mjs` … `thumb.svg` を作る
- `tools/verify.mjs` … データと判定の検証（Node だけで動く）
- `tools/e2e.cjs` … ブラウザでの実ドラッグ検証（Playwright）
- `js/voice.js` … 音声（BRIEF2、`window.WorldVoice`）
- `data/voice_files.js` … 場面ごとの再生ファイル名の一覧（正本の `voice/production_manifest.json` から `node tools/build-voice-list.mjs` で生成。直接編集しない）
- `audio/` … 音声 MP3（64kbps モノラル）。今は励まし5本（pref-puzzle の流用）だけ。hold/placed/complete の82本は後日追加
- `voice/VOICE_ASSIGNMENT.md`・`voice/production_manifest.json` … 声色割り当てと原稿・ファイル名の正本
- `tools/build-voice-list.mjs` … 上の `data/voice_files.js` を作る（verify.mjs からも読み込んで一致を確かめる）
- `tools/e2e-voice.cjs` … 音声の場面ごとの検証（Playwright）

## 実装メモ（BRIEF の各仕様をどう実装したか）

- 地図: 経度 -180〜180 のまま x=経度、y=-ln(tan(π/4+緯度/2))（度相当）で描く大西洋中心のメルカトル。緯度は ±80度の線でポリゴンを切る（Sutherland–Hodgman）。
  経度の unwrap はしない。ロシアのチュクチは左上端、アメリカのアリューシャン西部は右端、ニュージーランドのチャタム諸島は左端に出る。
- 初期の全体表示: 南極以外の全陸地（経度は全幅、北は緯度80度まで）が地図部分に収まる倍率。iPad 横 1366×1024 で 3.74px/度。南極はパンすれば見える。
- 中心: どの国も「面積最大のポリゴン」の重心。最低サイズ化の拡大中心・吸着判定の基準点・持つ位置の基準すべてこの点。
  主要部（core）= 面積最大のポリゴンから経度180度以内のポリゴン。トレイの切り出し範囲と最低サイズ化の短辺はこの範囲で測る。
- 土台: 全225フィーチャをグレー＋国境線。日本は「最初から置いてある土台」としてはまった国と同じ緑で最初から描く（`game.js` の `JAPAN_PRESET`。グレーにしたい場合は false にするだけ）。
- 最低サイズ化: 初期全体表示で主要部のバウンディングボックスの短辺が 24px 未満の対象国だけ、中心を基準に拡大（拡大率は国ごとに一定、ズームに追随）。
  iPad 横では 韓国×1.84・キューバ×1.77・ポルトガル×1.95・オランダ×1.67・スイス×2.22 の5か国（どれも短辺がちょうど 24px になる）。
- 地図の重ね順（拡大した国が隣国に重なるため）: ①対象外の国 → ②はまる前の拡大国（グレー） → ③実寸の対象国（グレー／緑）と日本 → ④はまった拡大国（緑）。
  出題中の国の型も、はめた国も、拡大した小さい国に欠けて見えることはない（例: スイスの拡大範囲に入るフランス・ドイツ・イタリアは常に完全な形）。
  拡大国の型は、対象外の国と海の上では拡大した形で見え、はまるとピースが隣国より手前に出る（BRIEF「ピースは土台より手前に描く」）。
  土台の見た目が変わるのは、はまった国が緑になるときだけで、ほかの国の場所を知らせる変化はない。持っているピースは常に最前面。
  （最初は ①対象外・日本・はまった実寸国 → ②拡大国 → ③未配置の実寸国 としたが、フランスをはめた直後に拡大スイスのグレーが
  フランス東部を欠けさせて見えたため、上の順に改めた。）
- トレイ: 下部に4か国ずつ横並び、order の固定順（4×10）。各ピースは主要部が枠に収まる同じ基準の大きさ（均一表示）。
  持って地図へ近づく（指がトレイの上端から地図の高さの12%上へ来る）までの距離に応じて、地図上の実寸（拡大国は拡大後）へ滑らかに拡大／縮小。トレイへ戻すと均一表示に戻る。
  ±180度で反対の端に分かれたポリゴンはトレイには描かず、実寸に近づくにつれて現れ、一体でドラッグ・吸着する。
- 吸着: ピース中心と正解中心の距離で判定。許容 = max(表示上の大きさ×0.5, 26px) を、最寄りの他の対象国（と日本）の中心距離×0.75、表示上の大きさ×0.9 で頭打ち。
  国1つ分ずれた位置・他の対象国の位置では吸着しない。違う場所ではトレイに戻る。ヒント（光る・アイコン・音声）はなし。
- 名前表示: ピースを持ったとき・はまったときに画面上部中央の帯へひらがな名（素材の `name_hiragana`）。次のピースを持つまで残る（完成後も最後の国名が残る。都道府県版と同じ）。
  右上の「あ」ボタン1つで ON/OFF（初期 ON、localStorage に保存）。OFF の間は帯ごと隠し、ON に戻すと直前の国名を再表示。
- 音なし（音を出す API は一切使わない）。※この項は BRIEF2 で上書き（音声あり。下の「BRIEF2」節）。
  完成時は文字なしの紙吹雪を一度だけ。全体表示へ戻り、その後も地図はパン・ズームできる。
- 性能: 地図は画面より一回り大きく描いた Canvas を、パン・ピンチ中は CSS transform で動かすだけ（描き直しは指を止めたとき・国がはまったときだけ）。
  持っているピースは #fx に前回範囲だけ消して描く。

## 検証方法

```bash
node world-puzzle/tools/verify.mjs
```

```bash
node world-puzzle/tools/e2e.cjs /tmp/world-e2e
```

GitHub Pages と同じ HTTP 配信で確かめるときは、リポジトリのルートで `python3 -m http.server 8000` を動かしてから:

```bash
WORLD_E2E_URL=http://127.0.0.1:8000/world-puzzle/ node world-puzzle/tools/e2e.cjs /tmp/world-e2e-http
```

ブラウザのコンソールからは `WorldPuzzle.selfTest()`（全40か国のデータと判定）、`WorldPuzzle.autoSolve()`（実際のドロップ処理で全部はめる）。

### 最新の結果（2026-12-06）

- `verify.mjs`: OK（全40か国、判定 13680 件。素材225フィーチャ・order とひらがなが BRIEF の表と一致・±80度クリップ・
  180度で分かれた部分の側・iPad 横の各倍率で「正解位置で吸着／国1つ分ずれ・他の対象国の位置で吸着しない」・音や外部 URL なし ほか）
- `e2e.cjs`（iPad 横 1366×1024・DPR2、タッチ操作）: すべて OK
  - トレイに4つずつ均一表示 → 持って地図へ近づくと実寸（拡大国は拡大後）へ → トレイへ戻すと均一表示
  - 違う場所・国1つ分ずれ・他の対象国の位置（オランダをドイツの位置など）ではまらずトレイへ戻る
  - 全40か国を order 通りに指でドラッグしてはめる（複数ポリゴンの国・180度をまたぐロシア／アメリカ／ニュージーランドも一体で吸着）
  - 重ね順（はめたフランスが拡大スイスに欠けない、など）、ひらがな帯の表示と ON/OFF、パン・ピンチ、完成演出、画面サイズ変更、外部通信・音・コンソールエラーなし
- ルート index.html: ローカル HTTP サーバーで3枚のカードが表示され、世界のカードから `world-puzzle/` に遷移して遊べることを確認
- 最新の main を取り込んだ後: `verify.mjs` OK、`e2e.cjs` は file:// と HTTP 配信（GitHub Pages 相当）の両方ですべて OK。
  ルートの3枚のカード（画像あり）→ `world-puzzle/`（40か国・最初のトレイ 1〜4）、`pref-puzzle/`・`okinawa-puzzle/` もエラーなく開く。
  main との差分は `world-puzzle/` とルート index.html のカード1枚だけ（`pref-puzzle/`・`okinawa-puzzle/`・`world-puzzle-exp/` は main のまま）
- （上の結果は BRIEF2 の前のもの。BRIEF2 後の検証は次の節）

## BRIEF2（音声補完）

仕様は [BRIEF2.md](BRIEF2.md)。BRIEF.md の「音なし」だけを上書きし、遊び・レイアウト・ほかの仕様は変えていない。
声色とファイル名の正本は `voice/VOICE_ASSIGNMENT.md` と `voice/production_manifest.json`。
`world-puzzle/` の外（ルート index.html・`pref-puzzle/`・`okinawa-puzzle/`）は変更していない。

### 実装（BRIEF2 の各仕様）

- 再生ファイル一覧: `data/voice_files.js`（`window.WORLD_VOICE_FILES`）。audio/ の中身ではなく manifest から作る
  （manifest の WAV 名の拡張子を .mp3 に替えるだけ。`{order2桁}_{声色}_{hold|placed}.mp3` ×80・`enc01〜05_{声色}.mp3`・`complete_{声色}.mp3` ×2 の87本）。
  order は GeoJSON の order（1〜40）で、ゲームは国の order からファイル名を引く。
- 1. 持ったとき: ドラッグ開始（ピースをつかんだ瞬間、`grab`）にその国の hold。
- 2. はまったとき: 吸着のアニメーションが終わってはまった時（`finishPlace`）にその国の placed。
  ただし最後の1か国だけは placed を鳴らさず、完成の音にする（0.3秒後の完成の音で必ず打ち切られるため。都道府県版と同じ扱い）。
- 3. 間違えたとき: 地図の上の違う場所で離してトレイへ戻るとき（`release` で地図上かつ吸着しない）に励まし5本からランダム。
  同じ励ましは2回続けない。トレイの上で離しただけ・操作の中断（pointercancel・画面が隠れた）では鳴らさない。
- 4. 完成時: 紙吹雪が出はじめるのと同じフレームで完成2本からランダムに1本（`stepConfetti`）。
- 5. 音声 ON/OFF: 右上の固定ボタン（スピーカーのアイコンのみ・文字なし・既定 ON・保存しない）。OFF にすると鳴っている音もすぐ止め、OFF の間はどの場面も鳴らさない。
- 6. 競合: 共有の `<audio>` 1個を使い回し、新しい音の前に再生中の音を止める（重ねない・常に最新を優先。placed の途中で次を持てば hold が打ち切る）。
- 7. iPad Safari: ページを開いただけでは何も読み込まず鳴らさない。最初に触った・離した・クリック・キーのときに無音（data URI の WAV）を再生して
  `<audio>` を解錠し、以降は操作の外（はまった時・完成時）でも鳴らせる。iPad では指を置いた瞬間は再生許可にならないので、
  ページを開いて最初に持った1か国目の hold だけは鳴らないことがある（指を離した時点で解錠される。都道府県版と同じ）。
- 8. 読み込み失敗: エラー・再生拒否はすべて握りつぶして無音で続ける。voice.js が無い・例外が起きてもゲームは止まらない（game.js の `voice()` は try で包む）。
- 外部リソースは使わない（`audio/` の相対パスと data URI の無音だけ。file:// でも鳴るように Web Audio ではなく HTMLAudio）。
- (a) 固定UI: 右上に2つだけ。右端が音声、その左が「あ」（都道府県版と同じ並び）。どちらも 40px の丸で、間を 12px あける。
  ひらがなの帯は、狭い画面で「あ」と横に重なるときはボタンの段の下に下がる（従来どおり。「あ」が左側なので音声ボタンとも重ならない）。
- 音声ファイル: 今は audio/ に励まし5本だけ（pref-puzzle/audio/ の同名 MP3 と同一）。hold/placed/complete の82本は後日 audio/ に置くだけで鳴りはじめる
  （コードの変更は不要。置くまでの間は、その場面だけ読み込みに失敗して無音で続く）。名前は `data/voice_files.js` と一致させること
  （verify.mjs が audio/ の中の名前違い・MP3 以外を NG にする）。

### 検証方法（BRIEF2 後）

```bash
node world-puzzle/tools/verify.mjs                 # 82本が無い今の状態で OK になる
node world-puzzle/tools/verify.mjs --strict-audio  # 82本を置いた後: 87本すべてそろっていることも確かめる
node world-puzzle/tools/e2e.cjs /tmp/world-e2e
node world-puzzle/tools/e2e-voice.cjs /tmp/world-voice
```

- `verify.mjs` に追加: `data/voice_files.js` が manifest から作り直したものと同じ／manifest の40か国の order・ISO・国名・声色が
  VOICE_ASSIGNMENT.md の表、order・ISO・ひらがなが GeoJSON と一致／order 順で同じ声色が続かない／励まし・完成の声色とファイル名が表どおり／
  合計87本（生成82＋流用5）／audio/ の中は一覧にある名前の MP3 だけ・励まし5本は pref-puzzle と同一／音を出すのは voice.js の HTMLAudio だけ
  （Web Audio・読み上げなし）・`audio/` の相対パス／読み込み順 data → voice_files → geo → kana → voice → game／固定ボタンは「あ」と音声の2つで、
  音声はアイコンのみ・既定 ON、同じ大きさで右上に並び重ならない。
- `e2e.cjs` の変更: 「音を出す API を使わない」を、Web Audio・読み上げなし／鳴らすのは audio/ の一覧の MP3 と解錠用の無音だけ／最初の再生はユーザーが触った後／
  ページを開いただけでは読み込まない・鳴らさない／全40か国で hold・placed（最後の国は完成の音）を頼んでいる、に置き換えた。
  固定UIの確認を「あ」1つから「音声と『あ』の2つ・重ならない」に変更。まだ audio/ に無い音声の「Failed to load resource」だけはコンソールエラーから除く。
- `e2e-voice.cjs`（新規）: A. iPad Safari の再生制限を再現（file://・指）／B. 87本そろった後の再現（HTTP 配信、無い名前にはテスト用サーバーが励ましの MP3 を返す）／
  C. 公開ページ相当（HTTP 配信・いまの audio/・マウス）／D. 音声を全部遮断、の4条件で、持つ・はまる・間違える（毎回・同じ励ましが続かない・トレイ上では鳴らない）・
  完成（紙吹雪と同時）・hold が placed／励ましを打ち切る・OFF で即停止と全場面無音・ON/OFF ボタンでゲームが動かない・「あ」との独立・読み込み失敗でも完走、を確かめる。

### 検証結果（2026-12-06）

- **実行済み（2026-12-06 夜、むぎ側で実行）**:
  - `verify.mjs`: **OK**（全40か国、判定 13,680 件。音声一覧87本・audio/ にあるもの5本・まだ無いもの82本として集計され、無い間は無音で続行する前提で OK）
  - `e2e-voice.cjs`: **すべて OK**（4条件すべて。持つ・はまる・間違える・完成・OFF即停止・音声全遮断でも完走と紙吹雪を確認）
  - `e2e.cjs`: **NG 2件**。(1) パン・ピンチ・ドラッグの1フレーム性能 — ヘッドレス Chromium のソフトウェア描画での計測によるもので、実機性能は未確認。(2) 「鳴らすのは audio/ の一覧にある MP3 だけ」— このチェックは audio/ に実在するファイルだけを前提に書かれており、未配置の82本を再生しようとする現状と合わない（再生を試みた名前自体は一覧どおりで、一覧外の音は鳴らしていない。無音続行と完走は e2e-voice で確認済み）。82本を配置した後に再実行して確定させる。
- 実行できなかった代わりに、静的に次を確認した（grep による照合とコードの読み合わせ）:
  - `data/voice_files.js` の40か国の order と声色が VOICE_ASSIGNMENT.md の表と一致（40/40）。manifest の order・ISO・ひらがなが GeoJSON の対象40か国と一致（40/40）
  - `audio/` の励まし5本（enc01〜enc05）がいずれも `pref-puzzle/audio/` の同名ファイルとバイト単位で同一（cmp）
  - js/ と index.html に外部 URL・Web Audio・読み上げなし。`.play(`・`new Audio` は voice.js だけ
- 公開ページへの反映: むぎ側で main へ反映し、公開ページで確認する（下の追記を参照）。
