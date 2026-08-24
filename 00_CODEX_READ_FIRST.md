# Codex — CAD v2 再実装開始指示

このブランチは半導体仕様書用2D CADを、既存実装の継ぎ足しではなく新アーキテクチャで1から再実装するための作業ブランチです。

## 最初に必ず行うこと

1. 現在のGit状態・branch・remote・未commit変更を確認する。
2. `docs/reimplementation/` 配下の仕様書をすべて読む。
3. 特に `MASTER_SPEC_JA.md`、`02_ARCHITECTURE.md`、`07_AI_DEVELOPMENT_RULES.md`、`08_TEST_ACCEPTANCE_PERFORMANCE.md`、`09_IMPLEMENTATION_PLAN.md`、`10_FAILURE_PREVENTION_CHECKLIST.md` を優先する。
4. 既存実装は `REFERENCE ONLY` とする。旧コードを新実装の土台としてコピーしない。
5. まず Phase 0〜Phase 1 だけを実施し、Architecture Gateの結果を報告する。まだRenderer/GUI実装へ進まない。

## 最重要目的

機能を早く全部作ることではなく、**局所変更が局所変更のまま終わるCADを作ること**。

過去のように「1箇所を直す → 別の場所が壊れる → また修正する」をArchitecture段階で防ぐ。

## 採用アーキテクチャ

- TypeScript / Vite
- React: Ribbon / Library / Hierarchy / Inspector / Dialog / Status等のGUI shellのみ
- shadcn/ui: UI components
- Storybook: component states / Golden
- PixiJS 8 + WebGL: CAD Canvas renderer
- Pure TypeScript CAD Core: Document / Module / Instance / Symbol / Port / Net / Validation
- Web Worker: Router / Layout / Heavy DRC
- Vitest: Unit / Integration
- Playwright: E2E / Visual Regression
- JSON Schema: Persistence / AI Protocol

## 絶対境界

- CoreはReact/PixiJS/DOM/window/documentをimport禁止。
- RendererはDocumentを直接変更禁止。
- React UIはCAD entityを直接mutation禁止。Command/Application Layerを経由する。
- WorkerはDocumentの所有権を持たない。
- AI/MCPも人間操作と同じDomain Command経路を使う。

## Drag/Resize Release Blocker

Drag中は対象だけPreview移動。他Symbol、Module Frame、Parent/Ancestor Moduleは不変。Document未commit。Auto Layout、Fit Module、Global rerouteは禁止。

PointerUpで1 Transactionのみcommitし、affected netsだけrerouteする。Escは完全CancelでDocument/Dirty/Undoを変更しない。

通常ResizeでModule/Parent/Ancestor Frameを変更しない。Fit to Contentsは明示Commandのみ。

このAcceptanceが通るまで後続Phaseへ進まない。

## Layout / Routing

Align / Distribute / Match Size / Fit Module / Auto Layout / Route All は明示操作のみ。Move / Resize / Connect / Deleteから暗黙に呼ばない。

Routerは独立package。Orthogonal、zero-length除去、duplicate point除去、bend最小化、obstacle avoidance、deterministic、affected-net-only rerouteを必須とする。

## GUI

完成画面を一気に作らない。

`Design Tokens -> Storybook -> Approved Component State -> Application Screen`

Production上のUI Source of Truthは `design-tokens + Storybook + Human-approved Golden Screenshot`。AIはGoldenを勝手に更新してTestを通してはならない。

## AI開発ルール

各Task冒頭に必ず以下を書く。

- Objective
- Allowed Files / Packages
- Forbidden Files / Packages
- Acceptance Tests
- Non-goals

Bug fixは原則 `再現Test -> Fail確認 -> 最小修正 -> PASS確認`。

Testをdisable、assertionを弱体化、Golden差し替え、Task外refactor、Architecture境界変更を禁止する。

## 今回の作業範囲

Phase 0〜1のみ。

- 旧実装Reference化
- 新package/repository structure
- TypeScript/Vite/Test基盤
- Architecture BoundaryをCI/Testで固定
- CoreがDOMなしNode環境でTest可能
- Initial commit

完了後、以下で報告する。

- Completed
- Files changed
- Architecture impact
- Tests added
- Tests run
- Passed
- Failed
- Skipped
- Not run
- Performance impact
- Known issues
- Next phase

**仕様書をコードより上位のSource of Truthとして扱い、勝手に仕様を変更しないこと。**
