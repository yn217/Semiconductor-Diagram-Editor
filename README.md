# Semiconductor Diagram Web Editor

半導体仕様書向けの図を、回路 JSON と描画設定 JSON からブラウザで描画し、
GUI で微調整して JSON へ保存するエディタ。

仕様は [docs/IMPLEMENTATION_SPEC.md](docs/IMPLEMENTATION_SPEC.md)、
受け入れ条件は [docs/ACCEPTANCE_CHECKLIST.md](docs/ACCEPTANCE_CHECKLIST.md)。
実装上の判断と仕様書からのずれは [docs/NOTES.md](docs/NOTES.md) に記録する。

## コマンド

```bash
npm run dev
```

```bash
npm run test
```

```bash
npm run typecheck
```

## 構成

```
src/core/        React 非依存。Worker と Vitest から素で使える
  schema/        JSON Schema 検証 + tolerant parser
  merge/         キー付きマージ・$delete・enabled
  document/      読込順序の適用とプロジェクト読み込み
  model/         Semantic Model・端点解決・階層検証・生成回路の展開
  symbols/       パラメトリック Symbol ライブラリ (measure/ports/render)
  layout/        配置エンジン・制約ソルバ・ELK 連携・表示モード・凡例
  routing/       直交配線と Junction
  checks/        信号グラフと CDC 検査
  issues/        Best-effort の Issue 収集基盤
  io/            保存・SVG 出力・rename・Autosave
src/render/      SvgNode → React 変換、SVG Renderer
src/interaction/ 入力プロファイル・viewBox 操作
src/state/       Zustand ストア + Undo 履歴
src/ui/          画面
assets/schemas/  同梱 JSON Schema
examples/        サンプルプロジェクト (テストのフィクスチャ兼用)
reference/       シンボルの見た目の参照 (描画には使わない)
tests/unit/      Vitest
```

## 画面

- `#/` … 回路図 Canvas、階層パネル、CDC、Problems、Status
- `#/catalog` … シンボル一覧 (仕様書 §6 の目視照合用)

## 設計の背骨

**JSON の正本は「配置結果」ではなく「制約」** (仕様書 §3.2)。
`computedLayout` は再生成可能なキャッシュに過ぎない。
したがって GUI 操作は解決済みモデルを直接書き換えず、override レイヤへの差分として
記録し、そこから再解決する。この一方向データフローを崩さないこと。

```
project.json ─┬─ circuit.json
              ├─ drawing-defaults.json
              └─ user-overrides.json
                      ↓  parse (tolerant) → validate
                      ↓  読込順序6段のマージ
              ResolvedDocument
                      ↓
              SemanticModel ──→ Issue[] ──→ Problems / Status
```

## 進捗

「完了」を単一の状態で語らない (`GAP_CLOSURE_IMPLEMENTATION_SPEC.md` §16.1)。
3つの状態を分けて記録する:

- **Implemented** … 対象コードが main branch に存在する。
- **Verified** … `npm run test` がクリーン環境で成功する (件数はここへ手入力せず、
  `npm run test` の実行結果を都度参照する — 件数は変わり続けるため)。
- **Visually Approved** … 人が Golden または代表画面を承認した。視覚要素を
  持たない内部処理 (MCP write transaction 等) では N/A とする。

| | マイルストーン | Implemented | Verified | Visually Approved |
|---|---|---|---|---|
| M1 | 雛形 + Schema/Parser/Merge | ✅ | ✅ | N/A |
| M2 | パラメトリック Symbol ライブラリ | ✅ | ✅ | 未承認 (Golden は MUX/DFF の2件のみ。§下記) |
| M3 | Module/Port/Net/Junction 描画 | ✅ | ✅ | 未承認 |
| M4 | Selection/Pan/Zoom/Undo | ✅ | ✅ | 未承認 (再配線は Undo 対象外 — 既知のギャップ) |
| M5 | Constraint/Auto Layout | ✅ | ✅ | 未承認 |
| M6 | 階層ナビゲーション/expanded frame | ✅ | ✅ | 未承認 |
| M7 | JSON エディタ round trip | ✅ | ✅ | N/A |
| M8 | Best Effort / Problems パネル | ✅ | ✅ | N/A |
| M9 | CDC Check | ✅ | ✅ | N/A |
| M10 | Concept 図/配列/prefix network | ✅ | ✅ | 未承認 |

**既知の未達 (詳細は `SPEC_IMPLEMENTATION_GAP_REVIEW.md` / `GAP_CLOSURE_IMPLEMENTATION_SPEC.md` 参照):**

- 描画・配線・選択・当たり判定が単一の Geometry を共有する移行 (PR-2、
  `GAP_CLOSURE_IMPLEMENTATION_SPEC.md` §5.5 の4項目) は部分的に完了。
  `SymbolDef.geometry()` と実座標化 (`symbolGeometryOf()`) は必須Golden6記号
  (MUX/DFF系/2FF Synchronizer/ICG/Logic Cloud) について実装済みで、
  `window.__CAD_DEBUG__.getScene()` と Debug Overlay は実形状
  (visualOutline/hitGeometry/selectionBounds) を返す
  ([`src/core/layout/renderScene.ts`](src/core/layout/renderScene.ts))。
  §5.5の4禁止事項のうち3つは対応済み: 選択枠は `node.rect` 固定マージンでなく
  `selectionBounds` を使う ([`src/render/DiagramView.tsx`](src/render/DiagramView.tsx))、
  Router は `LayoutNode.ports` を直接読まず `symbolGeometryOf()` 経由
  ([`src/core/routing/orthogonal.ts`](src/core/routing/orthogonal.ts))、Canvas の
  リサイズ可否判定は `isResizableSymbolType()` に統一済み
  ([`src/interaction/useCanvasInteraction.ts`](src/interaction/useCanvasInteraction.ts))。
  未対応は `DiagramView` が `LayoutNode.instance.node` を直接描画している点のみ
  (Renderer本体の描画経路そのものをSceneへ切り替える作業、視覚差分リスクが
  大きいため未着手)。
- Module 境界ポート (self-port) が Router v2 の対象外のまま
  (`GAP_CLOSURE_IMPLEMENTATION_SPEC.md` §7.1/RTE-1)。v2化を2回試みた
  (旧detourベースのpathfinding、および新しいA* Manhattanグリッド探索
  `routeOnRoutingGrid()` の2つの独立した実装に対して) が、どちらも
  self-port起点のtrunkで7屈曲の経路を選ぶ同じ退行を実測で確認したため
  revert 済み。2つの独立したpathfinding実装で同じ症状が出たことから、
  原因はpathfindingアルゴリズムではなく self-port の lead-out終点計算/
  candidate生成側にあると考えられる ([`src/core/routing/orthogonal.ts`](src/core/routing/orthogonal.ts)
  の `terminalOf()` 、および [`tests/unit/routingMicrobench.test.ts`](tests/unit/routingMicrobench.test.ts)
  のコメント参照)。
- 固定サイズ Symbol のリサイズ制約は Canvas/Inspector/Ribbon/MCP 全経路で統一済み
  ([`src/core/symbols/capability.ts`](src/core/symbols/capability.ts)) だが、これは
  レイアウトの Geometry 一元化そのものではない。
- Ribbon は ホーム/表示/挿入/検証 (Router v2適用率・branch数の表示) が実装済み。
  配置/スタイル/AI は実装まで非表示にしてある
  (プレースホルダーとしては出さない方針— 詳細は `src/ui/Ribbon.tsx` のコメント参照)。
- Module リサイズのUndoが元の矩形を厳密には復元しない既知のバグを発見
  (幅/高さ/位置いずれも一致しない — resizeとUndoは動作するが復元先が誤っている)。
  [`e2e/module-resize.spec.ts`](e2e/module-resize.spec.ts) に `test.fail()` で
  再現手順ごと記録済み、未修正。
- 起動時に v1 サンプルを自動で開くのをやめ、Welcome 画面から既存プロジェクトを開く
  ことに加え、新規 v2 project 作成フロー (`✨ 新規プロジェクトを作成`) も実装済み
  ([`src/core/io/createProject.ts`](src/core/io/createProject.ts))。File System
  Access API 非対応ブラウザでの fallback は未実装。
- 必須6記号 (MUX/DFF/DFFE/2FF Synchronizer/ICG/Logic Cloud) の Golden 承認は
  MUX/DFF の2件のみで、承認 workflow (manifest + human approval) も未整備。
- 配線マイクロベンチ4回路 (`GAP_CLOSURE_IMPLEMENTATION_SPEC.md` §7.6) は fixture と
  構造テストを整備済み ([`tests/fixtures/microbench/`](tests/fixtures/microbench/))
  だが、承認スクリーンショットは未整備。
- Playwright E2E はブラウザー未導入のクリーン環境では実行できない
  (`npx playwright install chromium` が必要)。
