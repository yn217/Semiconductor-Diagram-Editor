# 半導体用2D CAD Web 仕様・実装ギャップレビュー

レビュー日: 2026-08-20  
対象コミット: `2037170 Fix selection-clears-on-mouseup bug; gate resize handles to Module only; add Insert Ribbon`

注記: レビュー開始後に、別作業によるものと見られる未コミットのソース変更を検出した。

競合を避けるため、それらには触れず、本書の判定対象を上記コミット時点に固定した。

## 1. 結論

現在の実装は、意味モデル、JSON永続化、配置エンジン、経路探索、MCPによる編集トランザクション、単体テストという基盤部分まで進んでいる。

一方、ChatGPTで議論してきた完成像である「半導体仕様書へ掲載できる読みやすい回路図を、GUI上で安定して編集できるCAD」には達していない。

最大の差は、機能の有無ではなく、表示品質と操作品質を合格と判断する工程が完了していない点にある。

特に、記号の外形、選択枠、当たり判定、端子位置、配線制約を一つの幾何モデルから生成するという設計方針が、実際の描画経路には接続されていない。

そのため、基盤コードやテストは増えていても、画面では記号の縮尺不統一、ICG内部の読みにくさ、配線と境界の近接、固定サイズ記号のサイズ編集など、議論済みの問題が残って見える。

現状は「CADの中核を備えた開発版」であり、「視覚品質まで閉じた完成版」ではない。

## 2. レビュー範囲

本レビューでは、参照されたChatGPT会話の要求を、次の実装と照合した。

- `src/core` のモデル、配置、記号定義、幾何、経路探索。
- `src/render` のSVG描画。
- `src/ui` のCanvas、Ribbon、Inspector、階層パネル、CDC、Problems。
- `packages/mcp-server` のAI編集インターフェース。
- `tests/unit` と `tests/e2e` の検証内容。
- `docs` とルート直下の設計・受入れ文書。
- ローカル開発サーバーで表示した初期画面、Catalog、選択、Inspector、Ribbon。

過去の会話から抽出した主な完成条件は次のとおりである。

- 半導体仕様書向けの意味付き回路図をJSONで保持し、GUIとAIが同じモデルを編集できる。
- MUX、DFF、DFFE、同期器、ICG、論理ゲート、演算器、メモリなどを統一品質で描画できる。
- 標準回路記号は固定サイズとし、Moduleや注釈だけを必要に応じてリサイズできる。
- 手動配置を正とし、再配線でノード位置や表示領域を変えない。
- 配線は端子直後の屈曲、記号境界への張り付き、DとCLKの混線、不要な長距離迂回を避ける。
- PowerPoint型Ribbonから主要操作を実行できる。
- ICGはcompact、standard、detailedを切り替え、既定値をstandardとする。
- Golden SVG、配線マイクロベンチ、実ブラウザー、スクリーンショット、視覚レビューで品質を判定する。
- MCPは差分をプレビューし、競合を検出し、複数ファイルを原子的に更新できる。

## 3. 実装状況の総覧

| 領域 | 会話での完成像 | 現在の実装 | 判定 |
|---|---|---|---|
| 意味モデルとJSON | GUIとAIが同じ意味モデルを編集する | スキーマ、寛容読込み、マージ、last-valid、IndexedDBがある | おおむね実装済み |
| プロジェクト操作 | JSONまたはプロジェクトを中心に開く | v1/v2ワークスペースはあるが、初期表示はサンプルを自動読込みする | 部分実装 |
| 記号ライブラリ | 主要な半導体記号を統一品質で提供する | Catalogには45定義あるが、視覚品質と縮尺が不統一 | 部分実装 |
| Golden記号 | 人が承認した代表記号を品質基準にする | MUXとDFFの2ファイルだけを現在出力とバイト比較する | 未達 |
| 幾何の一元管理 | 描画、配線、選択、当たり判定が同一Geometryを使う | RenderSceneは主にデバッグ用途で、描画と配線はLayoutNodeを直接使う | 未達 |
| 固定サイズ記号 | 標準記号のリサイズを全UIから禁止する | CanvasのハンドルはModule限定だが、InspectorとRibbonから変更できる | 未達 |
| 手動配置 | 再配線では配置を変えない | ドラッグと再配線は分離されている | おおむね実装済み |
| 配線品質 | 誤接続を避け、レーンと余白を確保する | 候補探索と簡約はあるが、余白値とv2適用範囲が不足する | 部分実装 |
| Ribbon | 主要タブから編集、表示、検証、AI操作を行う | HomeとInsert以外の5タブはプレースホルダー | 部分実装 |
| ICG表示モード | 3段階、既定standard | detailed相当の固定描画だけで、モード切替処理がない | 未実装 |
| AI/MCP | 安全なプレビュー、commit、競合処理 | 複数ファイルの原子的更新を含め、バックエンドは強い | 実装済み |
| GUI上のAI操作 | AIタブから差分確認と適用を行う | AIタブは未実装表示 | 未実装 |
| 自動検証 | 単体、E2E、視覚回帰を再現可能にする | 単体1243件は成功、E2Eはブラウザー不足で実行不能、視覚回帰なし | 部分実装 |
| 完了記録 | 実装と受入れ結果を一致させる | READMEはM1からM10を完了扱いするが、受入れ文書は未達を残す | 不整合 |

## 4. 重大なギャップ

### P0-1. RenderSceneが実際の唯一の描画情報源になっていない

目標設計では、GeometryEngineが記号の外形、端子、選択領域、当たり判定領域を計算し、RenderSceneを描画、配線、選択、ドラッグが共通利用する想定だった。

現在のCanvasは `DiagramLayout` を `DiagramView` へ渡し、`DiagramView` は `LayoutNode` を直接描画している。

配線器も `LayoutNode` と `PortPlacement` から端子を計算している。

RenderSceneはApp内で生成されているものの、主な用途はデバッグ公開とオーバーレイである。

さらにRenderScene生成時の `fixedSize` は常に `false` で、`visualOutline`、`selectionBounds`、`hitGeometry` は未設定である。

選択枠も記号の視覚外形ではなく、レイアウト矩形を一律3px膨張させて描画している。

この構造では、記号の見た目だけを直しても、端子位置、配線、選択枠、当たり判定が別々にずれる余地が残る。

根拠:

- `src/ui/Canvas.tsx:11-18,62`
- `src/render/DiagramView.tsx:16-35,110-120`
- `src/core/routing/orthogonal.ts:194-239`
- `src/core/layout/renderScene.ts:54-74`
- `src/ui/App.tsx:380-421`

### P0-2. Router v2が本番経路の多数を制御していない

記号レジストリでは多くの回路記号がv2対象になっている。

しかし、Module自身の境界ポートは配線器内で明示的にv1へ割り当てられている。

混在経路ではv2の制約が弱まり、会話で特に問題になったModule境界から内部記号までの配線に新しい制約が十分効かない。

既存のR8受入れ報告でも、代表3回路のv2-v2経路は2本だけであり、keepout適用範囲が限定的だと記録されている。

これは、Router v2のコードとテストが存在しても、実画面の大半が改善されない理由になる。

根拠:

- `src/core/symbols/registry.ts:84-93`
- `src/core/routing/orthogonal.ts:199-210`
- `R8_FINAL_ACCEPTANCE_REPORT.md:48-79`

### P0-3. 配線品質の数値が合意内容より弱い

会話では、端子から最初の屈曲まで16pxから20px、記号と他端子から12px、並行配線間隔を約8px確保する方針だった。

現在の幾何計算では `minimumLead` が14px、keepoutの既定値が4px、corridor幅が2pxである。

役割や線種によるレーン分離も行われていない。

設計文書でも、並行ネットのnudgingとclock/reset専用レーンは先送りとされている。

そのため、屈曲数が少ないことは確認できても、DとCLKの見分けやすさ、境界からの余白、誤接続に見えないことまでは保証できない。

根拠:

- `src/core/symbols/geometry.ts:181-219`
- `R3_ROUTER_V2_DESIGN.md:5,118-119`

### P0-4. 固定サイズ記号を別経路から変更できる

CanvasのリサイズハンドルはModuleだけに限定されており、この修正自体は反映されている。

しかし、InspectorにはDFFなどの標準記号を選択した場合も幅と高さの数値入力が表示される。

Ribbonの「幅を揃える」「高さを揃える」「サイズを揃える」は選択数だけで有効化され、標準記号を含む選択でも実行できる。

記号レジストリも全記号にサイズ上書きを適用できる構造である。

ブラウザーでも、DFFに幅76.8、高さ86.4の編集可能な入力欄が表示され、標準記号を2個選ぶとサイズ整列ボタンが有効になった。

同じ制約をCanvasだけに実装し、Inspector、Ribbon、モデル更新に伝播していない状態である。

根拠:

- `src/interaction/useCanvasInteraction.ts:55-68,823-833`
- `src/core/symbols/registry.ts:128-165`
- `src/ui/Inspector.tsx:137-165`
- `src/ui/Ribbon.tsx:112-120,145-169`

### P0-5. 視覚品質の合格判定が成立していない

Catalogには45種類の記号があり、記号を一覧確認する入口は実装されている。

しかし、Golden SVGはMUXとDFFの2件だけである。

テストは現在のレンダラー出力とGoldenファイルをバイト単位で比較するため、出力の変化は検出できるが、その形が人の承認した正解かどうかは判定できない。

同期器、ICG、logic cloud、FIFO、メモリ、演算器などには同等の基準がない。

選択状態、ラベル、端子スタブ、複数記号を組み合わせた画面も対象外である。

R8報告自身も、スクリーンショット比較と実ブラウザーによる視覚レビューを未実施としている。

ブラウザーで初期画面を確認すると、MUXとDFFが周囲に比べて小さく、logic cloudが大きく、ICG内部文字と構造が詰まり、配線とModule境界が近接していた。

利用者が「反映されていない」と感じる主因は、この品質層が未完了のまま、マイルストーンだけが完了扱いになっていることである。

根拠:

- `tests/golden/symbols/mux-selector.svg`
- `tests/golden/symbols/ff-dff.svg`
- `tests/unit/visualGolden.test.ts:42-51`
- `R8_FINAL_ACCEPTANCE_REPORT.md:141-153`

## 5. UIと操作のギャップ

### P1-1. Ribbonは外形だけが先に完成している

RibbonにはHome、Insert、Arrange、View、Verify、Style、AIのタブがある。

HomeとInsertには実装があるが、Arrange、View、Verify、Style、AIはすべて「このタブは未実装です」と表示される。

したがって、PowerPoint型の外観は反映されたが、会話で想定した主要ワークフローはRibbonに統合されていない。

Insertは小さいアイコンを2段で表示するところまで実装されているが、「その他」を開くドロップダウンはコメント上も未実装である。

AI編集基盤はMCP側にあるが、AIタブからプレビュー、差分確認、適用を行うGUIはない。

根拠:

- `src/ui/Ribbon.tsx:178,582-605`
- `src/ui/insertPalette.ts:9`

### P1-2. ICGの3表示モードがない

現在のICG記号は、OR、Latch、ANDを含む詳細構造を常に描画する。

`compact`、`standard`、`detailed` の分岐は実装されていない。

テストから `displayMode: 'detailed'` を渡している箇所はあるが、描画実装側はこの値を参照しない。

小さい配置でも詳細構造が固定表示されるため、初期画面で文字と内部線が詰まって見える。

根拠:

- `src/core/symbols/defs/clock.ts`

### P1-3. 初期画面が現在の到達点を正しく見せない

アプリ起動時には `SAMPLE_PROJECT_PATH` のサンプルが自動で開かれる。

初期ステータスは `v1 (folder 未接続, autosave のみ)` であり、CSS編集とCSS設計は無効だった。

サンプル選択UIを外しても、起動時の体験は依然としてv1サンプル中心である。

会話で目指した「プロジェクトまたはJSONを開いて作業する」導線と、新しいv2機能を評価する導線が一致していない。

根拠:

- `src/ui/App.tsx:360-363`

### P1-4. 未完了の編集機能が残る

再配線結果の更新はドキュメント履歴を経由せず、Undo対象にならない。

手動junctionのデータ表現はあるが、GUIから配置して独立移動し、その位置を保持する操作は完成していない。

`overflow: reflow` は未実装であり、実際には `expand-container` へフォールバックする。

根拠:

- `src/ui/useDiagramLayout.ts:230-245`
- `src/core/layout/layout.ts:210-213,278-283`
- `R8_FINAL_ACCEPTANCE_REPORT.md:116-129`

## 6. 実装済みと評価できる点

未達部分が大きい一方、次の基盤は実装済み、または実用に近い。

- 意味付きJSONモデル、寛容な読込み、last-valid保持、マージ、IndexedDB autosave。
- v1単一ファイルとv2複数ファイルのプロジェクトワークスペース。
- 手動ドラッグと明示的なAuto Layoutの分離。
- 再配線時にノード配置を変更しない基本方針。
- mouseup後も選択を保持し、空白クリックで解除する選択ライフサイクル。
- 階層、Inspector、CDC、Problemsの固定された右パネル構成。
- 45種類の記号CatalogとInsertパレット。
- 経路候補探索、折れ線簡約、経路診断。
- MCPのdraft、preview、commit、競合検出、three-way merge、複数ファイル原子更新。
- MCPからのSVG、PNG、element map出力。
- TypeScript型検査、production build、1243件の単体テスト。

このため、全面的な作り直しは不要である。

必要なのは、基盤の上に残った複数の表示・操作経路を一つのGeometryとcapabilityへ収束させ、視覚受入れをやり切ることである。

## 7. 実際の構造と目標構造

現在の主経路は次の形である。

```text
Document
   ↓
DiagramLayout / LayoutNode
   ├─→ DiagramViewによる描画
   ├─→ Routerによる端子・経路計算
   ├─→ 選択枠と操作
   └─→ RenderScene生成
           └─→ 主にデバッグとオーバーレイ
```

目標は次の形である。

```text
Document + Layout
       ↓
GeometryEngine
       ↓
RenderScene
   ├─→ Renderer
   ├─→ Router
   ├─→ Hit test
   ├─→ Selection outline
   ├─→ Drag / Resize制約
   └─→ Debug overlay
```

この差を解消しないまま記号やRouterだけを個別修正すると、同じ不整合が再発する。

## 8. テストと受入れ結果

2026-08-20に現在のチェックアウトで次を実行した。

| 検証 | 結果 | 補足 |
|---|---|---|
| `npm run typecheck` | 成功 | Web本体 |
| `npm run typecheck --prefix packages/mcp-server` | 成功 | MCPサーバー |
| `npm run build` | 成功 | 大きなchunkに対するVite警告あり |
| `npm test` | 成功 | 59ファイル、1243テスト |
| `npm run test:e2e` | 実行不能 | Playwright Chromium headless shellがローカルに未導入 |
| 実ブラウザー確認 | 実施 | 初期画面、Catalog、選択、Inspector、Ribbonを確認 |
| スクリーンショット回帰 | なし | Golden SVG 2件のみ |
| 人によるGolden承認記録 | なし | 承認状態を示すメタデータやチェックリストがない |

単体テストの経路診断では、代表サンプルに3屈曲以上のbranchはなく、ゼロ長や極端に短いsegmentも検出されなかった。

ただし、この結果は配線の意味的な見分けやすさ、記号境界との距離、ラベル衝突、DとCLKのレーン分離を測定していない。

E2Eの失敗はテストアサーションの失敗ではなく、実行環境にPlaywrightのブラウザーがないことによる起動前エラーである。

現状のチェックアウトだけでは、文書に記載されたE2E受入れを再現できない。

## 9. 文書と実態の不整合

READMEはM1からM10までをすべて完了と記載している。

一方、R8受入れ報告はスクリーンショット比較、実ブラウザーの視覚レビュー、再配線Undo、手動junctionなどの未達を明記している。

同報告のカテゴリ別結果にも未合格項目が残っている。

`docs/ACCEPTANCE_CHECKLIST.md` のテスト数は848件、`docs/MCP_WRITE_ACCEPTANCE_CHECKLIST.md` は1083件であり、現在の1243件と同期していない。

R8報告が参照する `docs/10_ACCEPTANCE_TESTS.md` は現在のリポジトリに存在しない。

さらに、R8報告の「RendererとRouterがRenderSceneを使う」という説明は、現在のコード経路と一致しない。

完了という表現が「コードやテストを追加した」を指すのか、「利用者が見て合格した」を指すのかが統一されていない。

ここが、議論した仕様が反映済みに見えないという認識差を生んでいる。

根拠:

- `README.md:75-84`
- `docs/ACCEPTANCE_CHECKLIST.md:3`
- `docs/MCP_WRITE_ACCEPTANCE_CHECKLIST.md:70`
- `R8_FINAL_ACCEPTANCE_REPORT.md:141-186`

## 10. 推奨する修正順序

### Phase 0. 完成条件を固定する

まず、機能追加を一時的に抑え、視覚品質を判断する対象を固定する。

MUX、DFF、DFFE、2FF同期器、ICG、logic cloudを最初の必須記号とする。

入力からMUX、DFF、出力へつながる回路、fanout、Module境界をまたぐ回路、2FF同期器を必須マイクロベンチとする。

各Goldenには、人が承認した日付、対象テーマ、選択状態、許容差を記録する。

### Phase 1. Geometryを実際の唯一の情報源にする

RenderSceneへ `fixedSize`、`visualOutline`、`selectionBounds`、`hitGeometry` を実装する。

DiagramView、Router、hit test、選択枠、ドラッグ、リサイズ判定をRenderSceneへ移行する。

移行完了後に、LayoutNodeから直接視覚幾何を読む経路を禁止するテストを追加する。

### Phase 2. capabilityを全操作に適用する

記号定義に単一の `resizable` capabilityを持たせる。

Canvas、Inspector、Ribbon、コマンド、MCP更新の全経路が同じcapabilityを参照する。

標準記号を含む選択では、サイズ整列とサイズ入力を無効化する。

### Phase 3. Router v2を実経路へ適用する

Module境界ポートをv2へ移行する。

`minimumLead`、symbol clearance、foreign-port clearance、parallel spacingを合意値へ合わせる。

D、CLK、reset、enable、carryのレーン優先規則を追加する。

障害物、端子方向、誤接続、屈曲、重なり、交差、長さの順に評価するscoreを診断表示できるようにする。

本番branchに対するv2-v2適用率を測定し、受入れ値を設定する。

レビュー上の推奨値は90%以上である。

### Phase 4. 記号とRibbonの未完了機能を閉じる

最初の必須記号を人手で調整し、縮尺、線幅、文字、端子スタブ、paddingを統一する。

ICGへ3表示モードを実装し、既定値をstandardにする。

Insertの「その他」ドロップダウンを実装する。

Arrange、View、Verify、Style、AIを実機能へ接続するか、完成までタブ自体を表示しない。

起動時にはv2プロジェクトまたはJSONを開く導線を主とし、サンプルは明示操作で開く。

### Phase 5. 視覚受入れと文書を一致させる

Playwrightブラウザーを再現可能なセットアップへ含める。

Light、Dark、High Contrast、100%、125%、150%でスクリーンショットを取得する。

Golden記号、マイクロベンチ、代表プロジェクトの画像差分をCIへ追加する。

自動差分だけでなく、人による誤接続、読み順、縮尺、ラベル衝突の承認欄を設ける。

READMEの完了表示は、コード実装、テスト成功、視覚承認の3状態へ分ける。

## 11. 完了判定案

次の条件をすべて満たした時点を、会話で意図した「反映済み」と判定するのが妥当である。

- 描画、配線、選択、当たり判定が同じRenderScene幾何を参照する。
- 標準記号をCanvas、Inspector、Ribbon、MCPのいずれからもリサイズできない。
- 必須記号6種のGoldenが人に承認されている。
- 必須マイクロベンチで、端子直後の屈曲、境界張り付き、DとCLKの混線、偽junctionがない。
- Module境界を含む本番branchの大多数にRouter v2制約が適用される。
- ICGの3モードと既定standardが実装される。
- 表示中のRibbonタブがプレースホルダーではない。
- 単体テスト、E2E、スクリーンショット回帰がクリーン環境で再現できる。
- READMEと受入れ文書が実際の達成状態を示す。

## 12. 最終評価

ChatGPTで議論した内容は、部分的にはコードと設計文書へ反映されている。

特に、選択保持、Module限定のCanvasリサイズハンドル、Insert Ribbon、記号Catalog、Router v2の枠組み、MCP編集基盤は確認できた。

しかし、議論の中心だった視覚品質の閉じ込み、Geometryの一元化、固定サイズ制約の全経路適用、Router v2の本番適用、ICG表示モード、Ribbonの実機能化は完了していない。

したがって、「仕様が反映されていないように見える」という認識は妥当である。

正確には、仕様の一部が実装部品として存在する一方、それらを利用者が触る最終経路へ接続し、視覚的に合格させる工程が残っている。
