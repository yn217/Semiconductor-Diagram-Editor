# 実装ノート

仕様パッケージからのずれ、パッケージ側の不整合、実装上の判断を記録する。

## パッケージ側の不整合

### 同梱 examples が同梱 schema を通らない

`project.schema.json` と `user-overrides.schema.json` は `additionalProperties: false` だが、
`examples/project.json` と `examples/user-overrides.json` は `$schema` キーを持つ。
そのままでは自分の例が自分のスキーマで落ちる。

対処: `$schema` は JSON Schema 側の標準キーでドキュメントの内容ではないため、
検証時のみ外す (`src/core/schema/validate.ts` の `forValidation`)。
データとしては保持し、保存時に往復させる。

### README が参照するファイルが zip に無い

`mockup/index.html`、`icons/catalog.html`、`assets/gui-concept.png`、
`assets/symbol-catalog-concept.png` は同梱されていなかった。
画面構成は仕様書 §11 と ACCEPTANCE_CHECKLIST から起こしている。
シンボル一覧ページは M2 で `/catalog` として自前で用意する。

### symbol type `generated-circuit`

`circuit.schema.json` は許可するが仕様書 §4.2 の一覧には無い。
スキーマ側を正とし、prefix network 等の生成回路 (§5.3) の受け皿として M10 で扱う。

## 実装上の判断

### 同梱 SVG スプライトは描画に使わない

`reference/symbols.svg` の 32 シンボルは viewBox 固定・ラベル埋め込みで、
**ポート座標を持たない**。`u_ff0.Q → u_mux0.I0` を結線するには
アンカー座標が要るため、描画エンジンには採用しない。
M2 でパラメトリックな TypeScript 実装 (`SymbolDef`) に置き換え、
スプライトは見た目の基準としてのみ参照する。

### Port 一覧が未確定な Symbol の扱い

Symbol の Port 一覧は Symbol ライブラリ (M2) が供給する。
ライブラリが「この type/variant は知らない」と答えた場合、端点の妥当性検査は
**保留**し (`portsUnknown: true`, `target.kind === 'unvalidated'`)、
誤った「ポートが無い」エラーを出さない。

M2 でライブラリを繋いだ結果、`examples/` の全 Symbol の Port が確定し、
全端点が実体へ解決されるようになった (Issue 0 件)。
Module Instance だけは参照先 Definition の Port を使うため、M1 の時点でも確定していた。

### 配列マージのキー表

仕様書 §3.1 の表は Module Definition / Symbol / Net / Constraint / Clock Domain / Waiver を
挙げるが、Port と Junction も配列であり、丸ごと置換されると
「Port を 1 つだけ調整する」ができない。表の趣旨に沿って `name` / `id` を追加した
(`src/core/merge/merge.ts` の `DEFAULT_ARRAY_KEYS`)。

一方 `endpoints` と `waypoints` は順序そのものが意味を持つため、
意図的にキー表へ載せず丸ごと置換する。置換したことは Issue として必ず記録する。

### `enabled: false` は削除しない

マージ層は `enabled: false` の要素を落とさない。ユーザーが再び有効化できるよう
データは残し、描画・検査の対象外にするかどうかは意味モデル以降が判断する。
`$delete: true` だけが実際にデータを消す。

### ゲートのポート名は `I0…In` / `Y`

仕様書はゲートの端子名を定めていない。`examples/circuit.json` が MUX で
`u_mux0.I0` / `u_mux0.Y` を使っているので、それを唯一の根拠としてライブラリ全体で
この規則に揃えた。FF は `D/CLK/Q`、比較器は `A/B/Y` と、慣用が確立している
ものはそちらを優先する。

### Edge Detector を logic / ff の両方に登録

エッジ検出器は内部に DFF を持つため `ff` と書かれることも、組合せ論理の一種として
`logic` と書かれることもある。どちらでも引けるよう両 type へ同じ定義を登録した。
`registry.lookup` も、type が食い違ったときに variant 名だけで一意に引ける場合は
それを返す (見つからないより出す方がよい)。

### 描画は自然サイズ、拡大縮小は外側の transform

`SymbolDef.render` は常に `measure()` が返した自然サイズで描き、
`symbolOverrides` のサイズ指定は `instantiate` が `<g transform="scale(...)">` で
適用する。図形定義を単純に保ったまま `preserve / ignore / custom` の縦横比を
すべて扱えるうえ、`vector-effect: non-scaling-stroke` で線幅も崩れない。
ポート座標も同じ倍率で変換するので、拡大しても配線がずれない。

### 幾何の不変条件をテストで縛る

複合シンボル (ICG / Edge Detector / Async FIFO) は内部部品の座標をベタ書きするため、
寸法を変えたときに枠外へはみ出しやすい。`core/symbols/extents.ts` が SvgNode から
明示座標の範囲を取り出し、全 def に対して以下を課している:

- ポートが `measure()` の箱の内側にあり、宣言した辺の上に載っている
- ポート名が重複しない
- 描画がその箱からはみ出さない

実際にこの検査で ICG と Edge Detector の出力リードが枠外に出るバグ
(`andShapePath` は既に `x=w` で終わるのに半円分を足していた)、
および DFF のリセットバブルが下辺からはみ出すバグを検出した。

### Waiver の受け入れ条件

仕様書 §9 の「Waiver は Path 限定＋理由必須」を構築時に強制する。
`reason` が空、または `path` / `from`+`to` のいずれも無い Waiver は
採用せず Error として報告する。

## M3〜M10 の判断

### ELK は自前 Worker で包まず、同梱の worker スクリプトを使う

`elkjs/lib/elk.bundled.js` は CommonJS の `require('./elk-worker.min.js')` で
偽 Worker を読み込む。Vite の ESM バンドルでは interop に失敗して
`_Worker is not a constructor` になる。Node (Vitest) では require が通るため
**テストだけ緑になってブラウザで落ちる**という質の悪い壊れ方をする。

対処: `elk-api.js` + `elk-worker.min.js?url` を使い、ELK 自身の worker を起動する
(`src/core/layout/elkClient.ts`)。二重に Worker を挟む意味は無いので、
自前の layout worker は置かない。同期版 (`elk.bundled.js`) はテスト専用の経路として残す。

### 配置は「素朴配置 → ELK」の2段構え

同期の層別配置でまず図を出し、ELK の結果が返ったら差し替える。
ELK が失敗しても図が消えない (§8) うえ、初回表示が速い。

### 制約は必ず ELK の後に通す

ELK は §7.1 の制約群 (align / distribute / same-size …) を表現できない。
`layout.ts` の `finalize()` が ELK の有無に関わらず制約ポストパスを通し、
最終的な位置を決める。順序は ELK → 制約 → 枠の測り直し → 配線。

### 制約適用後に Module の枠を測り直す

制約は子を自由に動かすので、先に決めた枠のままでは内側余白が保てない。
`refitModules()` が子から親へ積み上げ直す。overflow は `expand-container` (既定) と
`report-conflict` を実装し、`reflow` は未実装のため expand-container へ倒して
その旨を Issue に記録する。

### Undo は「編集可能レイヤ一式」をスナップショットする

当初 overrides だけを持っていたが、JSON エディタと rename は circuit /
drawing-defaults を触るため Undo が効かなかった。
`EditableLayers` (circuit + drawingDefaults + overrides) をまとめて前後で保持する。

### 生成 prefix network は architecture 粒度で出す

prefix network のノード自体はゲートなので、既定粒度 (rtl) では Detail Level に
弾かれて消えてしまう。だが `generated-circuit` をわざわざ書くのは構造を
見せたいからなので、生成ノードには `presentation.detailLevel: 'architecture'` を
付けて粗い図でも残す。

### CDC のクロック経路を信号経路と混同しない

信号グラフ (`core/checks/graph.ts`) は Symbol 内部の入力→出力を繋ぐが、
`role: clock` / `reset` の入力からは繋がない。ここを繋ぐと共通クロックに
ぶら下がる全 FF が互いに到達可能になり、解析が意味を成さなくなる。

### Monaco は遅延読み込み

Monaco を静的 import すると main bundle が 4.19MB になる。
JSON パネルはトグルの裏なので `React.lazy` で分離し、491KB (gzip 154KB) に収めた。

### monaco-editor は 0.53.0 に固定

0.54.0 以降は脆弱性のある dompurify に依存する (`npm audit` で moderate)。
Monaco の markdown 描画に使われる箇所で、ユーザーの JSON 由来の文字列が
通りうるため、依存の無い 0.53.0 を使う。

### React へ渡す SVG 属性は camelCase へ変換する

core 側は SVG 本来の kebab-case (`stroke-width`) で書き、
文字列書き出し (`toSvgString`) はそのまま使う。React は既知の SVG プロパティを
camelCase で受け取る規約なので、`SvgTree` の `reactAttrName()` で変換する
(`data-*` / `aria-*` は kebab のまま)。

### テストが見つけた実装バグ

- `it.each(allDefs())` が describe 評価時に展開されるため、`beforeAll` 登録では
  0 件生成になり共通不変条件が一切走っていなかった (72 → 475 テスト)
- `andShapePath` は既に `x=w` で終わるのに ICG / Edge Detector が半円分を足しており、
  出力リードが枠外へ出ていた
- DFF のリセットバブルが下辺からはみ出していた (下辺端子があるときの本体インセット漏れ)
- 入力プロファイルで `+` をキーに指定できなかった (区切り文字と衝突)

## Acceptance フィードバック対応 (実ブラウザ検証)

### 優先度A: 実際に動いていたもの / 実際にあったバグ

Zoom Area 自体 (ツールクリック→ドラッグ→marquee表示→MouseUpでFit→Selectへ復帰) は
実 PointerEvent (`dispatchEvent`、React props の直接呼び出しではない) で検証した結果、
最初から正しく動作していた。ただし検証の過程で実バグを2件発見し修正した:

- **Canvas 外での pointerup でドラッグが終了しない**: `setPointerCapture` の
  retarget だけに頼っていた。window レベルでも `pointerup`/`pointercancel` を
  listen し、ドラッグ状態を確実に閉じるようにした (`useCanvasInteraction.ts`)。
- **右クリックによるキャンセル**: `onContextMenu` で実装済み。ドラッグ中または
  `zoom-area` ツール中はドラフトを破棄してSelectへ戻す。Select中のNet segment上では
  同じ右クリックを手動Junction追加として扱う。

クリックのみ (ドラッグ無し)・逆方向ドラッグ・Esc キャンセル・JSON パネル上での
ドラッグが Canvas に影響しないこと、も実 PointerEvent で確認済み。

**Fit All が小さく左下に表示される問題**: 実際には中心配置の計算自体は正しかった
(bbox 中心と viewBox 中心が一致)。原因は初回マウント時に Canvas 要素がまだ
0 サイズの状態で `fitAll` が走っていたこと。ResizeObserver で実サイズ確定後に
`fitAll` を呼び直すよう修正した。

### 優先度B: 視認性

- **Module Port の inset-tab**: tab 矩形自体は outer〜inner を正確に覆っていたが、
  CSS の `stroke` が矩形の中心線に描かれるため「枠線をまたいでいる」ように
  見えていた。`stroke: none` にして fill の色差だけで区別するよう変更。
- **ICG のサイズ**: 固定 176×96 だったのを、左余白 + EN/TESTEN ラベル幅 + OR幅 +
  間隔 + Latch幅 + 間隔 + AND幅 + GCLKラベル幅 + 右余白 の合計から求める形に
  書き直した。高さも入力ピン数 (2 or 3) に応じて変える。
- **2FF/3FF Synchronizer**: CLK を下辺からの共通入力にし、枠内下部の幹線から
  各段へ縦分岐する形に変更。CLK ラベルは左下に1回だけ。中間段の D/Q ラベルは
  省略し、最初の D と最後の Q だけ残した。
- **パネルの折りたたみ**: 右パネル (階層/Problems) の ON/OFF トグル、
  Tab キーで両パネルを一時的に隠して Canvas を最大化する機能を追加した。
  テキスト入力中は Tab の標準動作 (フォーカス移動) を奪わない。

### 図形 ⇄ JSON 双方向ナビゲーション (新機能)

ユーザー要望どおり、**通常クリックは図形選択専用のまま**にし、JSON への移動は
別ジェスチャー (`Alt+クリック`) に分けた。設定 (`sourceNavEnabled`) と
ツールバーのトグルの両方で有効/無効を切り替えられる。

- 図形 → JSON: `core/io/sourceLocate.ts` が `"id": "value"` 形式のキー行を
  素朴にスキャンし、対応する `{ ... }` の範囲を求める (厳密な位置情報付き AST
  までは実装していない)。id → instanceName → moduleName の順に探し、
  見つかった範囲へ Monaco の `revealRangeInCenter` + `setSelection` で移動する。
  見つからなければ操作を止めずに通知を出す (§8 と同じ「操作を止めない」方針)。
- JSON → 図形: Monaco の `onDidChangeCursorPosition` でカーソル行から遡って
  直近の `id`/`instanceName`/`name`/`moduleName` を推定し、一致する図形を
  選択して画面内へ寄せる。

**検証上の制約**: このセッションでは Browser ペインがユーザー側で非表示
(`document.hidden === true`) の状態が続いており、`requestAnimationFrame` が
ブラウザの省電力機構により完全に停止していた。これにより Monaco 自体の
内部描画ループ (行のレンダリング、カーソル表示) が更新されず、
機能の視覚的な最終確認ができなかった。状態遷移 (JSON パネルが開く、
正しいタブに切り替わる) は実 DOM で確認できたが、Monaco 内部の
`revealRangeInCenter` 呼び出し以降は検証できていない。
これを受けて、リトライ処理を `requestAnimationFrame` から `setTimeout` ベースへ
変更し、バックグラウンドタブでも動作するようにした
(Monaco 自体の描画ループは外部ライブラリの実装なので、ここは制御できない)。
**ユーザー側で実際のブラウザタブを開いた状態での確認を推奨する。**

### 対応を見送った項目 (スコープ外として記録)

- **ラベル・配線の自動衝突検出**: Symbol 形状 × Label、Label × Wire 等の
  幾何学的な重なり検出と自動レイアウト回避は、既存の制約ソルバ (M5) とは
  別種の大規模な機能になるため見送った。個々のシンボル (ICG, 2FF/3FF) の
  レイアウト改善で緩和するに留めている。
- **外部 (LLM 等) による JSON 更新の 3-way merge**: ファイル監視
  (`watchFiles`)、ブラウザ側未保存変更との競合検出、ID 単位の差分適用は
  大規模な機能。現状の設計で既に効いている部分:
  - `selection` は配列インデックスではなく `entityId` (= id/instanceName) の
    `Set` なので、外部で配列順序が変わっても選択は壊れない
  - `preserveLastValidRender` (§8) により、外部更新が一時的に壊れた JSON でも
    直前の正常な図を保持する
  - tolerant parser (§1) により、書きかけの JSON でも部分的に読み進める
  ファイルシステム監視 (File System Access API の `FileSystemObserver` は
  まだ実験的) と ID 単位の 3-way merge は将来の拡張として持ち越す。
