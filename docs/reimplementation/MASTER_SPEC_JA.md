# 半導体仕様書用CAD 再実装マスター仕様 v2

## 目的

本再実装の最優先事項は「機能を作ること」ではなく、修正のたびに別箇所が壊れる状態を防ぐことである。

過去に発生した以下の問題を、設計段階から再発しにくい構造へ変更する。

- Symbol移動/ResizeでModule枠や祖先Moduleまで変形する
- Drag中に他Symbolや配線が動く
- MouseUp前にrerouteされる
- 一箇所の修正で無関係なUI/CSSが変わる
- HierarchyのCurrent/Selected/Focus状態が混同される
- 同一Moduleの複数instanceでParent navigationを誤る
- Undo/Redo後にEditorローカルstateが古い値を再適用する
- Schema上の機能がProductionの入力経路から呼べない
- AIが対象外のファイルまで変更する
- Screenshotだけを見て「問題なし」と判定してしまう

## 採用アーキテクチャ

- TypeScript
- Vite
- React：Ribbon / Library / Inspector / Hierarchy / Dialog / Status等のGUIシェルのみ
- shadcn/ui：GUI部品。ソースを自プロジェクトで所有
- Storybook：Component単体の正解を固定
- PixiJS 8 + WebGL：CAD Canvas描画
- Pure TypeScript CAD Core：Document/Module/Symbol/Port/Net/Constraint/Validation
- Web Worker：Router / Auto Layout / Full DRC等
- Vitest：Unit/Integration
- Playwright：実ブラウザE2E・Screenshot regression
- JSON Schema：保存形式・AI API
- AI：Domain Command + Preview / Apply / Cancel

## 絶対に守る境界

### CAD Core
React、PixiJS、DOM、CSS、window、documentをimport禁止。

### Renderer
Documentを直接変更禁止。CAD Coreの状態を描画するだけ。

### React UI
CAD entityを直接変更禁止。必ずCommandを発行する。

### Worker
Documentの所有権を持たない。入力を受け、結果を返すのみ。

### AI
内部DocumentやRendererを直接変更禁止。人間操作と同じDomain Command経路を使用する。

## 状態の分離

### Persistent Document State
保存対象：
Module / Instance / Symbol / Port / Net / Junction / Constraint / Annotation / Style Override

### UI State
保存対象外：
Selection / Hover / Tool / Drag / Viewport / Zoom / Panel / Focus

### Derived State
再計算可能：
BBox / Port world position / Spatial index / Connectivity index / Route cache / DRC cache

この3種類を単一巨大Storeに混ぜない。

## Dragの必須仕様

PointerDown
→ Drag開始
→ 対象だけPreview移動
→ 他Symbol固定
→ Module Frame固定
→ 祖先Module固定
→ Document未変更
→ Global reroute禁止
→ Auto Layout禁止
→ PointerUp
→ Validate
→ 1 TransactionだけCommit
→ affected netsだけreroute
→ Undo 1回で完全復元

Esc：
- Preview破棄
- 元位置復帰
- Dirty不変
- Undo不変

## Resizeの必須仕様

通常ResizeではModule Frameを再計算しない。
親・祖先Moduleを変更しない。
Fit to Contentsは明示コマンドのみ。

## Layoutの必須仕様

以下は明示操作だけで実行する。

- Align
- Distribute
- Match Size
- Fit Module to Contents
- Auto Layout
- Route All

通常のMove/Resize/Connect/Deleteから呼ばない。

## Routerの必須仕様

- orthogonal routing
- zero-length segment禁止
- duplicate point除去
- bend最小化
- symbol obstacle回避
- affected-net-only reroute
- global rerouteは明示操作のみ
- Worker化可能な純粋サービスにする

## Geometry DRC

最低限以下を機械判定する。

- SYMBOL_SYMBOL_OVERLAP
- WIRE_SYMBOL_OVERLAP
- WIRE_PORT_BODY_OVERLAP
- WIRE_LABEL_OVERLAP
- WIRE_CROSSING
- PORT_ENDPOINT_MISMATCH
- ZERO_LENGTH_SEGMENT
- VERY_SHORT_SEGMENT
- EXCESSIVE_BENDS
- OUTSIDE_MODULE
- MODULE_CONTENT_OVERFLOW
- LABEL_OVERLAP

画像認識を主要判定手段にしない。
曲線Symbolは必要なら矩形近似でよい。

## 半導体向けDRC拡張

Frameworkとして以下を追加可能にする。

- FF_STAGE_MISMATCH
- CDC_LOGIC_BETWEEN_SYNC_FF
- CDC_RECONVERGENCE_RISK
- CLOCK_DOMAIN_MISMATCH
- RESET_DOMAIN_MISMATCH
- Port width/direction mismatch

## GUIの正解管理

GUIのSource of Truthは原則：

design-tokens
+ Storybook
+ Human-approved Golden Screenshot

Figma / Penpot / Figma Make / Stitch / v0は設計支援に使う。
生成されたHTML/CSSをそのままProductionの正解にはしない。

## Golden更新ルール

Golden ScreenshotはAIが勝手に更新してはならない。

更新時：
1. 変更理由
2. Before/After
3. 無関係な差分がないこと
4. 人間の承認

が必須。

## AI開発ルール

各タスクに必ず以下を付ける。

- Objective
- Allowed files/packages
- Forbidden files/packages
- Acceptance tests
- Non-goals

AIは禁止：

- Task外Refactor
- 勝手なFramework追加
- Test disable
- Assertion弱体化
- Golden差し替えでTestを通す
- Architecture境界変更
- Normal MoveへのAuto Layout混入
- RendererからDocument直接変更

Bug Fixには原則Regression Testを追加する。

## 旧実装の扱い

旧実装は「移植元」ではなく「参照元」とする。

使うもの：
- 要求
- Screenshot
- JSON例
- Symbol例
- Shortcut
- 既知の失敗
- E2E再現ケース

原則コピーしないもの：
- State architecture
- Renderer ownership
- CSS cascade
- Layout/Router coupling
- 暗黙副作用

## 実装順序

0. 旧版をRead-only reference化
1. Repo/package境界
2. Schema/CAD Core
3. Command/Transaction/Undo
4. Design System/Storybook
5. Minimal Pixi Renderer
6. Viewport/Hit Test/Selection
7. Move/Resize
8. Connection/Router
9. Hierarchy
10. Explicit Layout/Constraints
11. Geometry/Semantic DRC
12. Save/Reopen/Export
13. AI Domain Protocol
14. FF段数/CDC等の半導体拡張

重要：
Phase 7のDrag isolationが完全にPASSするまで、後段のAuto LayoutやAI実装へ進まない。

## Release Blocker

次の1つでも失敗した場合、完成扱い禁止。

- Drag中に他entityが動く
- Normal ResizeでModule frameが変わる
- Local MoveでGlobal reroute
- Esc DragでDocument/Undoが変わる
- Undo/Redoが完全復元しない
- Focus時にCurrent hierarchyが失われる
- Duplicate instanceでParentを誤る
- Save/ReopenでID/Geometry/Connectivityが変わる
- CoreにReact/Pixi依存が入る
- AIがCommand経路を迂回する
- Goldenを無断更新
- Large fixtureで明白な操作停止が発生する

## 開発方針

「実装してから人間が違和感を指摘する」ではなく、

仕様
→ Acceptance Test
→ 実装
→ Unit/Integration
→ Geometry DRC
→ Browser E2E
→ Visual Regression
→ Human approval

の順にする。

この開発順序そのものを仕様として扱い、AIの自由裁量で省略しない。
