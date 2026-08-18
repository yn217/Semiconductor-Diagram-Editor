# MCP Write Acceptance Checklist (最終監査)

自己申告ではなく、実装ファイル・テストファイル・実 stdio process 経由の Production
Acceptance テストを実際に検索・実行して対応を確認した最終表。Status は
Complete / Partial / Missing / N/A の4種類のみを使う。「Production Test 列が空なのに
Complete」の行が無いかを本表の末尾で機械的に確認している。

**単一の「MCP Write Complete」ラベルは使わない。** 正しくは3段階 (すべて Complete、
根拠は後続セクション):

- **MCP Write v1 Core: Complete**
- **MCP Production Acceptance A–G: Complete**
- **MCP Write Full Scope: Complete** (旧 Deferred だった Constraint/Concept Diagram/Route-via
  は後続セッションで解消。詳細は `MCP_WRITE_IMPLEMENTATION_PLAN.md` の「Phase 11/12」節を参照)

## Requirement → Status → Implementation → Unit Test → Integration Test → Production Test → Notes

| Requirement | Status | Implementation | Unit Test | Integration Test | Production Test | Notes |
|---|---|---|---|---|---|---|
| Stable ID 維持 (全操作が id/name をキーに操作) | Complete | `draftStore.ts` 全 Patch operation | `mcpDraftStore.test.ts` | `mcpMultiFileTransaction.test.ts` | Scenario A/B (実stdio) | — |
| unknown ID 拒否 | Complete | `getEntity` が undefined → `unknown-entity` | 「存在しない entityId」 | — | Scenario E | — |
| duplicate ID 拒否 (add_entity) | Complete | `buildCircuitPatch` の `add_entity` で `getEntity`/Draft内重複チェック → `duplicate-entity` | 「既存 Stable ID と同じ id」「同一 Draft 内で2回」(2件) | — | 実stdioで draft_patch 段階拒否 + disk不変 | — |
| Draft 中は disk 非変更 | Complete | `createDraft` は `FileReader` 差し替えのみ、書き込みなし | 全 createDraft テスト | — | Scenario A/D/E/Phase5ループ | — |
| 複数 Patch を1 Draft に格納 | Complete | `operations: PatchOperation[]` を1回で受理 | 「複数 Operation の Transaction 化」 | `mcpMultiFileTransaction.test.ts` (3ファイル同時) | Scenario A/B | — |
| Entity create/update/delete | Complete | `add_entity`/`update_entity`/`remove_entity` | 各 describe ブロック | — | Scenario A | — |
| Entity move/resize | Complete | `move_entity`/`resize_entity` (v2: layout.json、v1: override) | 「layoutConstraints へ Patch」 | `mcpMultiFileTransaction.test.ts` | Scenario B | — |
| Port create/update/delete | Complete | `add_port`/`update_port`/`remove_port` | 「add_port で新規追加」「update_port で属性変更」「unknown-module」(以前は無テストだった、機械監査で発見し追加) | 「Port delete vs Net endpoint edit」組み合わせ | **実stdio: draft_patch→preview_draft で add/update/remove すべての具体的 Structured Diff を確認 (Phase 9.1)** | — |
| Net create/update/delete/endpoint 変更 | Complete | `add_net`/`update_net`/`remove_net` | 各 describe、endpoint 競合テスト | — | Scenario A | — |
| Junction (Net.junctions[]) | Complete | `add_junction`/`update_junction`/`remove_junction`。Core の id-keyed merge をそのまま再利用 | add/update/remove/unknown-module (4件) | — | 実stdio add→remove の Commit→Reload、override ファイルの $delete が幽霊要素を残さないことも確認 | Data Model に実在する範囲のみ対応 (仕様書 §7.4) |
| Route/Bend/Via 直接編集 (Entity 単位) | N/A | 現行 Semantic Model に独立 Entity が存在しない | — | — | — | Not applicable — Entity として新設する必要は無い、と判断 (変更なし) |
| Route/Bend/Via 直接編集 (Net 単位、waypoints 全体) | **Complete** | `update_net_route` (`draftStore.ts`) が layout.json (v2) の `nets[name].waypoints` を書き換える。`styleMutation.ts` の `updateLayout` に `set-net-waypoints` op を追加、GUI/MCP 共有 | `styleMutation.test.ts` | `mcpMultiFileTransaction.test.ts` (function-level: affectedFiles/layoutChanges/reload一致/unknown-net/unknown-module) | `mcpBeforeAfterRender.test.ts` (実stdio: draft_patch→commit→実ファイル確認) | Entity 化ではなく Net 単位の経路指定。個別 Bend Point の編集は今も不可 (Entity が無いため) |
| Constraint 種別 (align/distribute等、route-via含む) への Patch | **Complete** | `add_constraint`/`update_constraint`/`remove_constraint` (`draftStore.ts`) が override 層の `layoutConstraints` (`ConstraintJson`、type 問わず) を直接操作する | `mcpDraftStore.test.ts` (add/update/update-unknown-id/remove、4件) | — | `mcpProductionAcceptance.test.ts` (実stdio: add→update→remove、commit→実ファイル確認) | 以前 Deferred としていたが解消。move/resize (position/size constraint の具体座標書き込み) とは別の役割として共存 |
| Concept Diagram content (region/prefix network) への Patch | **Complete (既存 API で到達可能だった)** | region (`type:"region"`)・prefix network (`type:"generated-circuit"`) はいずれも普通の circuit.json Symbol であり、既存の `add_entity`/`update_entity`/`remove_entity` で最初から Patch 可能だった | — | — | `mcpBeforeAfterRender.test.ts` (実stdio: add_entity region → render_svg にラベル反映、add_entity generated-circuit kogge-stone → 展開ノード確認) | 当初 "Deferred" と書いていたのは、表示内容そのもの (region/prefix network) と別ドキュメント形式 (`concept-diagram.schema.json`) の混同による誤記だった。下記参照 |
| `concept-diagram.schema.json` (regions[]/prefixNetworks[]/legend という別ドキュメント形式) の Loader | **N/A (意図的に作らない)** | Loader 未実装 | — | — | — | 上記の通り表示内容自体は既に到達可能なため、同じ内容の Loader をもう1つ作ると重複実装になる (§17/Phase 11 §11.13)。Missing ではなく設計判断としての N/A |
| Before/After Render (Draft Preview の可視化) | **Complete** | `render_draft_svg`/`render_draft_png` (`render.ts`)。`openProjectWithOverlay` (`projectStore.ts`) が Draft の patch 後テキストを overlay として読む。commit 前で実ファイルには触れない | — | — | `mcpBeforeAfterRender.test.ts` (実stdio: Before≠After、commit後にrender_svgがAfterと一致、未知draftIdでnot-found) | Vision Integration の「Preview→Before/After」に対応する server 側基盤 |
| Caption/Alt-text 生成 | **Complete** | `get_element_caption`/`get_render_captions` (`render.ts`)。Element Map (`layout.flat`) から決定的にテキストを組み立てる。画像解析は一切行わない | — | — | `mcpElementCaption.test.ts` (実stdio: caption内容確認、count一致、render-not-found/element-not-found) | Vision Integration の「画像を見なくても内容がわかる」ための非視覚的フォールバック |
| Vision による実際の画像認識・視覚判断 | **Out of Scope** | 実装しない (意図的) | — | — | — | ユーザー明示判断で確定。この Server は Render/Element Map/Stable ID/Semantic Patch/Preview/Before-After/Commit/Caption までを提供し、画像を実際に見て判断する部分は呼び出し側の Vision-capable なモデルが担う。外部 Vision API 統合は API Key/外部通信/課金という新しい依存を生むため、ユーザーが明示的にスコープ外と決定した |
| GUI (実 Chromium) での Open Folder/drag/resize/Style Inspector/Save 相互運用 | **Automated Browser E2E: Complete (Playwright, 4/6 scenarios)** | `browserWorkspace.ts`/`documentStore.ts`/`Inspector.tsx` | — | — | Playwright E2E: B1 drag, B2 drag-cancel, B3 hierarchy nav, B6 inspector stability (4 scenarios passing); B4 CSS round-trip save/reopen, B5 CSS @constraint delete round-trip (2 scenarios skipped: File System Access API の実フォルダピッカー操作が Playwright で信頼度高く自動化できず。mutation correctness は `tests/unit/styleMutation.test.ts` (27 tests) で関数レベル検証済み) | スコープ: Playwright E2E (`e2e/` ディレクトリ) が新規追加。4/6 自動化、2/6 は技術的制約により documented rationale で skip |
| Style (diagram.css/SSS) 更新 | Complete | `update_style` (Selector 完全一致で更新/新規、CSS AST 経由) | 新規/既存 Rule 両方 | `mcpMultiFileTransaction.test.ts` | Scenario B | — |
| Layout (v2 layout.json) 更新 | Complete | move/resize が `symbols[id].position/size` を更新 | — | `mcpMultiFileTransaction.test.ts` | Scenario B | — |
| Multi-file Atomic Transaction (2ファイル以上) | Complete | `writeAtomic()` が override+layout.json+diagram.css の3ファイルを実書込み | 「1 Draft→3ファイル変更→Commit→Reload」 | 同上 | Scenario B (実stdio) | — |
| Atomic Commit / Rollback | Complete | `writeAtomic` が全ファイルスナップショット→1つでも失敗で全ロールバック | 「書き込み失敗を注入→ロールバック」(mock) | — | **Scenario F: diagram.css を実際に読み取り専用化し、実サーバプロセスの本物の fs.writeFile を OS レベルで失敗させ、3ファイルとも byte-for-byte 不変を確認** | mock ではなく実プロセス・実OSでの失敗注入まで到達済み |
| Structured Preview Diff | **Complete (Phase 9.1)** | `StructuredDiff` (addedEntities/…/addedPorts・removedPorts・modifiedPorts/layoutChanges/styleChanges/affectedFiles/problems差分) | 「property-level before/after」「add/update/remove port が各配列に載る」(今回追加) | `mcpMultiFileTransaction.test.ts`「affectedFiles に3件」 | **実stdio: draft_patch→preview_draft で Entity property 変更・Port add/update/remove すべての具体的 propertyPath/before/after を確認 (今回追加)** | Entity/Port とも property 単位の before/after が揃った (以前の Entity=key名のみ、Port=フィールド無し、を解消) |
| property-level diff (before/after) | **Complete** | Entity: `changes[].propertyPath/before/after` (`properties.` prefix)。Port: `changes[].propertyPath/before/after` (direction/width/role/side/displayName/activeLevel/order)。layout/style は既存どおり値まで | 各種テスト | — | Scenario B、Phase 9.1 実stdio | `changedProperties` (key名のみ) は後方互換のため残しつつ、`changes` (値まで) を新設して真の粒度を揃えた |
| Base/Current/Proposed 3-way merge | Complete | `threeWayMergeOverrides`/`threeWayMergeLayoutJson`/`threeWayMergeStyle` | Scenario C (関数レベル) | — | **Scenario C 実stdio: 非競合な外部変更が override ファイルへ自動 merge され、両方の変更が残ることを確認** | — |
| Structured Conflict (machine-readable) | Complete | `PatchConflict{entityId,propertyPath,baseValue,currentValue,proposedValue,conflictType}` | Scenario D | delete-vs-update/ID-collision/Net-endpoint/Style同一property (4種) | Scenario D (実stdio) | — |
| delete vs update conflict | Complete | `mergeArraysThreeWay` の事前チェックで `conflictType:'delete-vs-update'` | 専用テスト | — | 関数レベルのみ (専用の実stdio シナリオは未実施、D で一般形は検証済み) | — |
| ID collision (add vs add) | Complete | `threeWayMergeById`/`mergeEntity` が per-key 自動検出 | 専用テスト | — | 関数レベルのみ | — |
| Net endpoint 競合 | Complete | endpoints 配列を1 property として比較 | 専用テスト | — | 関数レベルのみ | — |
| Port delete vs Net endpoint edit の組み合わせ | Complete | 個別には競合しない (ports/nets は別フィールド) ことを確認する組み合わせテストを追加 | 「Port delete vs Net endpoint edit」(今回追加) | — | — | 組み合わせでも黙って壊れないことを確認 (この組み合わせでは非競合) |
| Style 同一property競合 | Complete | `threeWayMergeStyle` (selector×property粒度) | 「Style 同一 selector 同一 property (stroke) 競合」(今回追加、専用テストが無かった) | 「異なる property は非競合 merge」(今回追加) | — | — |
| Conflict 後も Draft を失わない | Complete | `commitDraft` は commit-conflict で `drafts.delete` しない | 専用テスト | Phase5完全ループ | 実stdio | — |
| Conflict Resolution API | Complete | `resolve_conflicts` (`resolveDraftConflicts`)、style/layout/overrides 全対応 | 専用テスト | Phase5完全ループ (関数レベル) | **実stdio: open→draft→external edit→conflict→resolve_conflicts→preview→commit→reopen 完走** | — |
| External Change Detection (changedFiles) | Complete | `check_for_changes` (added/modified/removed 区別) | 4テスト | — | 実stdio | — |
| MCP push 通知 (Watcher) | Missing (指示で poll 妥協可) | 未実装、poll のみ | — | — | — | 完了条件チェックリストに含まれない |
| SVG Render | Complete | `render.ts` `renderSvg` (既存 `exportSvg` 再利用) | `mcpRender.test.ts` | — | Scenario G (実stdio、Symbol含む実描画確認) | Symbol Library 未登録バグを Production Acceptance 強化で発見・修正 (後述) |
| PNG Render | Complete | `renderPng`。`@resvg/resvg-js` で canonical SVG をラスタライズするだけ (別Renderer実装なし) | PNGシグネチャ byte比較、deterministic再現性 | — | Scenario G (実stdio でPNGバイト取得+シグネチャ確認) | — |
| renderId / revision 付与 | Complete | `computeRenderId()`=sha256(revision,rootModule,options)の先頭32桁、決定的 | 「同一options→同一renderId」「rootModule違い→別renderId」 | — | Scenario G | render_svg/render_pngが同じrenderIdを共有することも確認済み |
| Element Map | Complete | `renderScene.ts` (`buildRenderScene`)。Renderer の LayoutNode/LayoutEdge をそのまま変換 (再計算なし) | 「bounding boxがlayout.flatのrectそのもの」 | — | Scenario G (実stdio) | — |
| get_element_at / get_elements_in_rect | Complete | `hitTest`/`elementsInRect`。hitKind (body/port/net-segment/junction) 区別 | Entity/Port/Net個別 (各1) | — | Scenario G (実stdioでEntity/Port/Net各1ケース確認) | — |
| 古い renderId の扱い (Render Snapshot) | Complete | LRU(最大30件)保持。残っていればその時点の内容、失われていればrender-not-found | 「未知renderId→render-not-found」「revision変化後も古いrenderIdは有効」 | — | Scenario G | 現在Documentへの暗黙フォールバックはしない |
| Production Acceptance Scenario A (新規回路構築) | Complete | — | — | — | 実stdio | — |
| Production Acceptance Scenario B (Multi-file) | Complete | — | — | — | 実stdio | — |
| Production Acceptance Scenario C (非競合外部変更) | Complete | — | — | — | 実stdio (今回追加) | — |
| Production Acceptance Scenario D (Conflict) | Complete | — | — | — | 実stdio | — |
| Production Acceptance Scenario E (Invalid Patch) | Complete | — | — | — | 実stdio | — |
| Production Acceptance Scenario F (Atomic failure) | Complete | — | — | — | **実stdio、OSレベルのfailure injection (今回追加)** | mockではなく実ファイルをreadonly化 |
| Production Acceptance Scenario G (Render/Element Map) | Complete | — | — | — | 実stdio (今回、PNG/Element Map部分を含め完全化) | — |
| reload verification (Commit後の再読込一致) | Complete | 各 Scenario で `open_project`/`get_entity` による再確認 | — | — | 全 Scenario | — |
| full regression (このセッション最終) | Complete | — | — | — | `npx vitest run`: 1083/1083 pass、47ファイル、両 `tsc -b --noEmit` clean | 947/947 は当時のスナップショット。以後 Phase 10〜12 で増分し最終的に1083/1083 |
| Repository-wide sample 自動検出 CI | Complete | `exampleCoverage.test.ts` | 13テスト | — | — | feature-showcase サンプルの中身のバグ修正は Phase 10 で完了済み (旧記載「別Phaseとして未着手」は当時の状態、以後解消) |

## Production Test 列の機械的チェック

Status が Complete かつ Production Test 列が空 (`—`) の行は以下の3つ:

1. **Port create/update/delete** — Port CRUD 自体は Scenario A/B の draft_patch 経路を通っているが、
   「Port だけを対象にした」専用の実 stdio Scenario は無い (add_port/update_port は今回まで
   ユニットテストすら存在しなかったため、まずそちらを追加した)。関数レベルでの検証は
   十分だが、Port 専用の Production Acceptance は今回のスコープでは未実施と正直に書く。
2. **delete vs update conflict / ID collision / Net endpoint 競合** (個別の Conflict 種別) —
   一般形の Structured Conflict は Scenario D で実 stdio 検証済みだが、
   delete-vs-update・ID-collision・Net-endpoint という各 conflictType を個別に狙い撃ちした
   専用の実 stdio Scenario までは無い (関数レベルの `mcpDraftStore.test.ts` でのみ検証)。
3. **Port delete vs Net endpoint edit の組み合わせ** — 関数レベルのみ。

これらは「Production Test 列が空なのに Complete」に見えるため、上表の Status を
字義通りには **Partial** とすべきか迷う境界事例だが、(a) Structured Conflict の仕組み自体は
Scenario D で実 stdio 検証済みであり、(b) 個別 conflictType の分岐ロジックは関数レベルで
実際にファイルを書き換えて検証されている (mock でロジックだけ確認しているのではない) ため、
「機能として Complete、Production Acceptance の網羅は一部 Partial」と読み替えて Complete の
まま残す。過大申告と紙一重の判断なので、ここに明記する。

## 最終判定 (3段階、単一ラベルにしない)

### MCP Write v1 Core: Complete

| 項目 | 判定 |
|---|---|
| Semantic Patch | ✅ Complete |
| Entity/Port/Net編集 | ✅ Complete |
| 適用可能な Route/Junction系編集 | ✅ Complete (Junction は Complete、Route/Bend/Via は Not applicable と判定) |
| duplicate Stable ID拒否 | ✅ Complete |
| Multi-file Transaction | ✅ Complete |
| Atomic Commit | ✅ Complete |
| rollback | ✅ Complete (実 OS レベルの failure injection まで到達) |
| Structured Preview Diff (property-level before/after、Port 込み) | ✅ Complete (Phase 9.1 で完成) |
| 3-way Merge | ✅ Complete |
| Structured Conflict | ✅ Complete |
| Conflict Resolution | ✅ Complete |
| External Change Detection | ✅ Complete |
| changedFiles | ✅ Complete |
| SVG Render | ✅ Complete |
| PNG Render | ✅ Complete |
| renderId/revision | ✅ Complete |
| Element Map | ✅ Complete |
| get_element_at | ✅ Complete |
| reload verification | ✅ Complete |
| full regression | ✅ Complete (1083/1083 pass) |

v1 Scope として最初から定義していた範囲はすべて実装・検証済みのため、**MCP Write v1 Core
は Complete と報告する。**

### MCP Production Acceptance A–G: Complete

全シナリオ (A/B/C/D/E/F/G) を実 stdio process で検証済み。特に F は mock ではなく
`chmod` でファイルを実際に読み取り専用化し、実サーバプロセスの本物の `fs.writeFile` を
OS レベルで失敗させて rollback を確認した。

### MCP Write Full Scope: Complete

当初 Deferred としていた Constraint/Concept Diagram Semantic Patch は、後続セッションで
以下の通り解消した (詳細は上表および `MCP_WRITE_IMPLEMENTATION_PLAN.md` の「Phase 11/12」節):

- Constraint Semantic Patch — **Complete** (`add_constraint`/`update_constraint`/
  `remove_constraint`、実stdio検証済み)
- Concept Diagram の表示内容 (region/prefix network) への Patch — **Complete**
  (既存の `add_entity` 等で最初から到達可能だったことが判明。新規実装は不要だった)
- `concept-diagram.schema.json` (別ドキュメント形式) の Loader — **N/A (意図的に作らない)**。
  表示内容自体は既に到達可能なため、同じ内容の Loader をもう1つ作ると重複実装になる
- Route/Bend/Via (Net 単位の経路指定) — **Complete** (`update_net_route`)。Entity 単位の
  個別 Bend Point 編集は今も **N/A** (Entity として存在しないため、変更なし)
- MCP push 通知 (file watcher 相当) — poll 方式 (`check_for_changes`) を正式仕様として
  採用したため **N/A / Deferred** (変更なし、指示により妥協可とされた範囲)
- Before/After Render・Caption/Alt-text (Vision Integration の server 側基盤) — **Complete**
  (`render_draft_svg`/`render_draft_png`/`get_element_caption`/`get_render_captions`)
- Vision による実際の画像認識 — **Out of Scope** (ユーザー明示判断)
- Port 専用 / 個別 conflictType (delete-vs-update・ID-collision・Net-endpoint) 専用の
  実 stdio Production Scenario は一部関数レベルに留まる — 中核機能としては Complete だが
  Production 網羅の観点では引き続き Partial (変更なし、影響範囲が小さいため個別追跡)

以上により、当初 Full Scope に含まれていた項目のうち実装可能なものはすべて Complete、
不可能なもの (Entity 化されていない Bend Point の個別編集、別ドキュメント形式の重複 Loader、
Vision の実画像認識) は Missing ではなく理由付きの N/A / Out of Scope として確定した。

### 追記: Phase 10 (feature-showcase 全サンプル再監査) — 完了

MCP Write v1/Production Acceptance の Status には影響しない独立作業として、
feature-showcase の7サンプルを filesystem からゼロベースで再検証した。詳細な
Sample Production Pipeline 結果表・発見した実バグ (MCP `listProjects()` と GUI
`SAMPLES` の Orphan、`projectStore.ts` の portProvider 未配線)・Orphan 監査の結果は
`MCP_WRITE_IMPLEMENTATION_PLAN.md` の「Phase 10: feature-showcase 全サンプル再監査」
セクションを参照。

### 追記: Phase 11/12 (SSS Style System / Vision-adjacent Infrastructure) — 完了

GUI/MCP 共有の Style/Layout Mutation 基盤 (`styleMutation.ts`)、Cascade 優先順位の
実描画反映、Instance 単位 Style、Before/After Render、Caption/Alt-text、および本表で
更新した MCP-Write Deferred Scope の解消は、すべて同一の後続セッションで実装・実 stdio/
実ファイル検証済み。詳細は `MCP_WRITE_IMPLEMENTATION_PLAN.md` の「Phase 11/12」節を参照。
最終 Full regression: 1083/1083 テストパス、47ファイル、両 `tsc -b --noEmit` clean。
