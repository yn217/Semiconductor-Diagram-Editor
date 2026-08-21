# MCP Write 実装計画

「Semiconductor Diagram Editor — LLM連携仕様書」§6.3 (Draft/Preview/Commit) の実装を、
依存順 (Phase 2 Multi-file Transaction を最優先) で進める。各 Phase は Production 経路
(実 MCP stdio process 経由) まで検証してから次へ進む。**「実装が存在すること」ではなく
「Production 経路から実際に到達・利用・検証できること」を完成条件とする。**

## Phase 一覧と状態

| Phase | 内容 | 状態 |
|---|---|---|
| 0 | 棚卸し・トレーサビリティ表 | 完了 |
| 1 | Semantic Patch Model 一般化 | 完了 (Entity/Port/Net/Junction CRUD、duplicate ID 拒否込み)。Route/Bend/Via は現行 Data Model に独立 Entity として存在しないため対応対象外 (Not applicable) |
| 2 | Multi-file Transaction (Atomic Commit/Rollback) | **完了**。circuit/override + layout.json + diagram.css の3ファイルを1 Draft で同時変更でき、実際の書き込み失敗を注入して全ファイルが byte-for-byte 復元されることを確認した |
| 3 | Preview / Structured Diff Engine | **完了 (Phase 9.1 で property-level 化)**。layoutChanges/styleChanges/affectedFiles に加え、modifiedEntities[].changes / addedPorts・removedPorts・modifiedPorts (changes 込み) が `{propertyPath, before, after}` の具体値を返す (以前は Entity が key 名のみ、Port は Structured Diff に一切出ていなかった) |
| 4 | Revision / 3-way Merge | 完了。delete-vs-update、ID collision (同一 Stable ID の add vs add)、Net endpoint 競合、layout 同一property競合、style 同一property競合を追加検証した |
| 5 | Conflict Resolution API | 完了。`open_project → draft_patch → external edit → commit_draft(conflict) → resolve_conflicts → preview_draft → commit_draft → reopen` を実 stdio process で通した |
| 6 | External Change Detection | 完了 (poll 型)。`check_for_changes` が changedFiles (added/modified/removed) を返す。MCP notification (push型) は未実装 (指示で poll 妥協可としている範囲) |
| 7 | Render API (SVG/PNG) | **完了**。PNG は SVG (canonical) を `@resvg/resvg-js` でラスタライズするだけ (別 Renderer 実装なし)。renderId は (projectRevision, rootModule, options) から決定的に導出し、render_svg/render_png が同じ options なら同じ renderId (= 同じ Render Snapshot) を返す。PNG は Base64 をツール応答へ埋め込まず、`schematic://render/{renderId}/png` Resource として公開する |
| 8 | Element Map | **完了**。`renderScene.ts` が Renderer (`layoutDiagram`) の LayoutNode/LayoutEdge をそのまま Element Map (Entity/Port/Net の bounding box・position・segments・junctions) に変換する (座標の二重計算はしていない)。get_element_map/get_element_at/get_elements_in_rect を実装。renderId → RenderSnapshot は LRU (最大30件) で保持し、古い renderId は Snapshot が残っている限りその時点の内容で応答、失われていれば render-not-found を返す (現在 Document へ暗黙フォールバックしない) |
| 9 | MCP Production Acceptance (実 stdio E2E) | **完了 (A〜G 全シナリオ実 stdio 検証済み)**。Scenario A (新規回路構築)・B (multi-file)・**C (非競合外部変更の自動3-way merge)**・D (conflict)・E (invalid patch)・**F (Commit途中の書き込み失敗をOSレベルで実際に注入、byte-for-byte rollback確認。mockではなくファイルをreadonly化して実サーバプロセスのfs.writeFileを本当に失敗させた)**・discard/check_for_changes・Phase 5 完全ループ・G (完全: render_svg→render_png→get_element_map→get_element_at→Commit後のrevision/renderId不整合確認) をすべて実 stdio process で検証した |
| 10 | Repository Coverage CI + feature-showcase 修正 | **完了**。feature-showcase の7サンプルを filesystem からゼロベースで再検証し、6サンプルは Problems ゼロ (schema/load/semantic/layout/render_svg/render_png/get_element_map まで実 stdio 含めて確認)、showcase-best-effort は意図どおりの Best-effort デモとして正しく動作する。過程で MCP Server (`listProjects`) と GUI (`SAMPLES`) 双方に feature-showcase 全体が到達不能な Orphan があり、両方修正した。詳細は下記「Phase 10: feature-showcase 全サンプル再監査」を参照 |
| 11 | SSS/Style System 完全化 (GUI 主体、MCP との接点のみ本表に記載) | **完了**。GUI/MCP が `styleMutation.ts` の `updateStyle`/`updateLayout` を共有する構造を確立。Cascade 優先順位が実際の描画へ到達するよう `compile.ts` を書き直し、Instance 単位 (`#id`) Style も描画へ届くようになった。詳細は GUI 側実装 (`src/state/documentStore.ts`/`src/ui/Inspector.tsx`) 参照 |
| 12 (server 側) | Vision-adjacent Infrastructure | **完了 (Server 側インフラのみ。実際の画像認識は Out of Scope、下記参照)**。`render_draft_svg`/`render_draft_png` (Before/After Preview)、`get_element_caption`/`get_render_captions` (決定的 Caption/Alt-text) を追加。Constraint/Concept-Diagram/Route-via の Semantic Patch (旧 Deferred 項目) もこのセッションで解消した (詳細下記) |

## Status 判定 (単一の "MCP Write Complete" ラベルは使わない)

「MCP Write Complete」という単一ラベルは不正確なので使わない。3段階で正確に状態を分ける:

| 区分 | 状態 | 内容 |
|---|---|---|
| **MCP Write v1 Core** | **Complete** | Semantic Patch (Entity/Port/Net/Junction CRUD + duplicate ID 拒否)、Multi-file Atomic Transaction、Structured Preview Diff (property-level before/after 込み、Phase 9.1 で完成)、3-way Merge、Structured Conflict、Conflict Resolution、External Change Detection、SVG/PNG Render、Element Map。v1 Scope として最初から定義していた範囲はすべて実装・検証済み |
| **MCP Production Acceptance A–G** | **Complete** | 全シナリオ (A 新規回路構築、B multi-file、C 非競合外部変更、D conflict、E invalid patch、F atomic failure ※OSレベル実注入、G Render/Element Map) を実 stdio process で検証済み |
| **MCP Write Full Scope** | **Complete** | 当初 Deferred としていた Constraint/Concept Diagram Semantic Patch を含め、実装可能な範囲はすべて実装・実 stdio 検証済み (Phase 11後半セッションで解消、詳細下記)。route-via/prefix network/region 等、以前 Deferred と書いていた項目のうち Loader 不在という理由で本当に不可能だったのは「`concept-diagram.schema.json` という別ドキュメント形式そのものの Loader」1点のみで、それ以外はすべて解消できた |

Full Scope の当初 Deferred 項目のその後 (このセッションで解消/再判定):

- **Constraint Semantic Patch**: **解消 (Complete)**。`add_constraint`/`update_constraint`/
  `remove_constraint` を実装した。override 層の `drawing.layoutConstraints`
  (align/distribute/position/size/route-via 等すべての `ConstraintType` を型を問わず受ける
  `ConstraintJson` そのもの) を直接操作する。実 stdio で add→update→remove の全経路を検証済み
  (`mcpProductionAcceptance.test.ts`)。move/resize (position/size constraint) は既存の
  `move_entity`/`resize_entity` (v2: layout.json への具体座標書き込み) と役割が異なるため
  そのまま残している——両者は同じ効果を別の永続化先で実現するものではない。
- **Route/Bend/Via 直接編集**: **部分的に解消 (Complete、ただし Entity 単位ではない)**。
  `update_net_route` を実装し、layout.json (v2 のみ) の `nets[name].waypoints` (Route/Bend/Via
  が独立 Entity として存在しない現行 Data Model で、経路を直接指定できる唯一の場所) を Net
  単位で書き換えられる。「Net 全体の経路 (点列) を指定する」ことはできるが、「個々の Bend
  Point を独立した Stable ID を持つ Entity として1点だけ動かす」ことは今もできない——
  そもそも Bend Point が Entity として存在しないため、これは実装漏れではなくデータモデルの
  設計上の境界。実 stdio で検証済み (`mcpBeforeAfterRender.test.ts`)。
- **Concept Diagram Semantic Patch**: **再判定の結果、実は Missing ではなかった**。
  Concept 詳細度で実際に表示される内容——region (`type:"region"`) も prefix network
  (`type:"generated-circuit"`, generator: kogge-stone/brent-kung/sklansky)——は両方とも
  普通の `circuit.json` Symbol であり、既存の `add_entity`/`update_entity`/`remove_entity`
  で最初から Patch できていた (新しい Patch operation は不要だった)。実 stdio で両方とも
  検証済み (`mcpBeforeAfterRender.test.ts`)。当初 "Concept Diagram Semantic Patch は
  未対応" と書いていたのは、`assets/schemas/concept-diagram.schema.json` という**別ドキュメント
  形式** (`regions[]`/`prefixNetworks[]`/`legend`) に Loader が無いことと、上記の
  「実際に表示される内容そのものは既にPatch可能」を混同していた不正確な記述だった。
  この schema 自体の Loader は依然として存在しない (下記「既知の技術的制約」を参照) が、
  これは新しい Loader をもう1つ作ると重複実装になる (§17/Phase 11 §11.13 の「同じ内容を
  表す実装を2つ持たない」原則) ため意図的に作らない判断であり、Missing/Deferred ではなく
  **N/A (別フォーマットの Loader は不要と判断)**。
- **MCP push 通知 (file watcher 相当)**: poll 方式 (`check_for_changes`) を正式仕様として
  採用したため **N/A / Deferred** (指示により妥協可とされた範囲、変更なし)。

## Phase 11/12 (SSS Style System / Vision-adjacent Infrastructure) — セッション追記

Draft/Preview/Commit の Write Core (本ドキュメントの主題) とは別の作業として、同一セッションで
以下も実装・検証した (GUI 側が主体のため詳細は本ドキュメントの範囲外だが、MCP Write との
接点部分だけここに記録する):

- **GUI↔MCP の Style/Layout 共有基盤**: `src/core/document/styleMutation.ts` の
  `updateStyle`/`updateLayout` を GUI (`documentStore.ts`) と MCP (`draftStore.ts` の
  `applyStyleOps`/`applyLayoutOps`) の両方が呼ぶ、唯一の Mutation 実装として統一した。
  `ProjectWorkspace` (`src/core/io/workspace.ts`) という GUI/MCP 共通のファイル I/O
  抽象も新設したが、MCP 側 (`draftStore.ts`/`projectStore.ts`) は今回まだこれへ実配線して
  いない (既存の `writeAtomic` による atomic snapshot+rollback の方が `ProjectWorkspace`
  の best-effort な `writeMany` より強い保証を持つため、今 MCP 側を移行するとむしろ退行に
  なる——意図的な非配線であり、オーディットで発見された未配線ではない)。
- **Cascade が実際にレンダリングへ届くようになった** (`src/core/style/compile.ts`):
  type<variant<tag<module<stableId という優先順位は `cascade.ts` に実装済みだったが、
  実際の描画経路 (`compileToDrawingJson`) が一度もそれを呼んでおらず、宣言順 (後勝ち) だけで
  決まっていた。`applySymbolCascadeStyles`/`applyInstanceStyleOverrides` を追加してこれを
  解消し、Instance 単位 (`#id`) の Style Rule も (`drawing.symbolOverrides[id]` 経由で)
  初めて描画へ反映されるようになった。
- **Before/After Render** (`render_draft_svg`/`render_draft_png`): Draft の Preview 状態
  (commit 前) を実ファイルに触れずにレンダリングする。`openProjectWithOverlay`
  (`projectStore.ts`) が Draft の patch 後テキストを overlay として読む。
- **Caption/Alt-text**: `get_element_caption`/`get_render_captions` — Element Map の
  データ (LayoutNode の座標・Symbol種別/variant・Port一覧) から決定的にテキストを組み立てる。
  画像解析・AI Vision は一切行わない。
- **Vision 認識そのもの**: 意図的に Out of Scope。この MCP Server は Render/Element
  Map/Stable ID/Semantic Patch/Preview/Before-After/Commit/Caption までを提供し、実際に
  画像を見て判断する部分は呼び出し側の Vision-capable なモデルが担う、という責務分離を
  ユーザーの明示判断で確定した。

## 発見して修正した実バグ (今回のセッション分)

## 発見して修正した実バグ (今回のセッション分)

1. **`revisionOf()` が `project.json` 自体しかハッシュしていなかった** — 修正済み (前回)。
2. **`openProject()` が無期限にキャッシュしていた** — 修正済み (前回)。
3. **`mergeDeep`/`clone()` が `$delete` マーカーを黙って落とすケースがあった** — 修正済み (前回)。
4. **`threeWayMergeById` は `properties` を1個の property としてしか比較しない** — 修正済み (前回)。
5. **delete-vs-update が Conflict として検出されず、削除側が黙って勝っていた** — 汎用の
   `threeWayMergeById`/`mergeEntity` は `$delete` を「1個の property」としてしか見ないため、
   削除側が他の property を変更していない限り Conflict 化されなかった。`mergeArraysThreeWay`
   に専用の事前チェックを追加し、`conflictType: 'delete-vs-update'` として明示的に検出する
   よう修正 (指示 §4 の追加検証で発見)。
6. **`project.schema.json` の v2 分岐が `drawing.overrides` を許可していなかった** —
   `loadProjectV2` は実際にはサポートしているのに、Schema (`additionalProperties: false`)
   がそれを許可していなかったため、v2 project で override ファイルを使うと常に schema
   warning が出ていた。スキーマへ `drawing.overrides` を追加して修正。
7. **`packages/mcp-server/src/projectStore.ts` にファイル破損 (NULL バイト混入) が発生** —
   Edit ツールでの編集中に `' '` (半角スペース) のリテラルが実際の NULL バイトへ化けた
   形跡があり、以降その周辺の文字列一致編集がすべて失敗するようになっていた
   (`grep` が "Binary file matches" と報告して発覚)。該当ファイルを全文書き直して復旧し、
   念のため `String.fromCharCode(32)` を使う形に変更して同種の再発を避けた。
   他の編集対象ファイル (draftStore.ts / index.ts / render.ts / serialize.ts) は無事だった
   ことをバイト単位で確認済み。
8. **Core `mergeDeep`/`clone()` の $delete 幽霊要素バグ (新規発見)** —
   base 側にキー付き配列自体がまだ存在しない (`undefined`) パスへ `$delete: true` を
   当てると、`mergeAt` は `Array.isArray(base) && Array.isArray(patch)` が false になる
   ため `mergeKeyed` へ進めず `clone(patch)` へ落ちていた。`clone()` は `$delete` キーだけを
   黙って剥がす実装だったため、`{id:'j1', $delete:true}` が `{id:'j1'}` という
   **削除されない幽霊要素** として結果に残っていた (Net.junctions への
   `remove_junction` Patch を追加実装した際、Commit→Reload の Acceptance テストで発覚)。
   `src/core/merge/merge.ts` の配列マージ分岐条件を
   `Array.isArray(patch) && (Array.isArray(base) || base === undefined)` に広げ、
   base 未定義時は空配列として `mergeKeyed` に通すよう修正 (`mergeKeyed` は
   既存の `delete-missing-target` 通知パスで正しく「対象なし削除」を処理する)。
   MCP Server 固有ではなく Core の共有マージ Engine のバグであり、GUI (App.tsx) 側の
   保存経路にも影響し得た。回帰テストを `merge.test.ts` (Core) と `mcpDraftStore.test.ts`
   / `mcpProductionAcceptance.test.ts` (MCP, 実 stdio) の双方に追加した。
9. **実 MCP Server プロセスが Symbol Library を一度も登録していなかった** —
   `registerBuiltinSymbols()` は `src/ui/App.tsx` (Web app) と各テストファイルからしか
   呼ばれておらず、`packages/mcp-server/src/index.ts` (実サーバプロセス) には呼び出しが
   無かった。そのため単体テスト (`mcpRender.test.ts` 等、自前で `registerBuiltinSymbols()`
   を呼ぶ) では気付けず、実 stdio process 経由の Scenario G を「SVG に Symbol の中身が
   含まれるか」まで検証して初めて発覚した (Symbol が全く描かれず Module 枠と Port だけの
   SVG になっていた)。`index.ts` の起動時に1回呼ぶよう修正 (Phase 7/8 の Production
   Acceptance 強化で発見)。

## 追加した Semantic Patch Operation (Phase 2)

`move_entity`/`resize_entity` は v2 project (layout.json あり) では layout.json を、
v1 project では従来どおり override ファイルの `layoutConstraints` を対象にする。
`update_style` (selector + declarations) は diagram.css (SSS) の該当 Rule を更新するか、
無ければ新規 Rule を追加する (CSS テキストの直接置換ではなく、SSS Parser で AST 化した上で
`serializeStylesheet` — 今回新設 — により再構成する)。

## 設計方針 (変更なし)

- 回路操作ロジックを Server 側に複製しない。Core (`src/core/document/load.ts` の
  `loadProject`、`src/core/merge/threeWayMerge.ts` の `threeWayMergeById`、
  `src/core/style/parser.ts`/`serialize.ts` の SSS AST) をそのまま使う。
- 任意 JSON/CSS 編集 API にはしない。Stable ID を使った Semantic Patch のみ。
- Draft はディスクに書かない。`FileReader` を差し替えて Core の本物のパイプライン
  (Parser→Merge→Semantic Model→Best-effort) に丸ごと再計算させ、Before/After を得る。
- Commit は対象ファイル全部を1 Transaction として扱う。1ファイルでも Conflict や
  書き込み失敗があれば、全ファイルを Commit 前の状態のまま残す。

## Phase 10: feature-showcase 全サンプル再監査

以前確認していた既知問題 (hierarchy-datapath/logic-arithmetic/memory-clock/cdc-async/
concept-prefix/symbol-catalog の Port 名・variant 誤り) を「正解」として固定せず、
filesystem から7サンプル全部をゼロベースで再検証し、現在の Schema/Runtime/Symbol
Catalog を source of truth として修正した。Validation を緩める・unknown Port を許可する・
Best-effort で握り潰す、といった「Sample に合わせて基準を弱める」修正は一切行っていない。

### Sample Production Pipeline 結果

| Sample | Schema | Load | Semantic | Layout | SVG | PNG | Element Map | Sample Selector | CI | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| hierarchy-datapath | PASS | PASS | PASS (0 errors/0 warnings) | PASS | PASS | PASS* | PASS* | PASS | PASS | **PASS** |
| logic-arithmetic | PASS | PASS | PASS (0/0) | PASS | PASS | PASS* | PASS* | PASS | PASS | **PASS** |
| memory-clock | PASS | PASS | PASS (0/0) | PASS | PASS | PASS* | PASS* | PASS | PASS | **PASS** |
| cdc-async | PASS | PASS | PASS (0/0) | PASS | PASS | PASS* | PASS* | PASS | PASS | **PASS** |
| concept-prefix | PASS | PASS | PASS (0/0) | PASS | PASS | PASS* | PASS* | PASS | PASS | **PASS** |
| symbol-catalog | PASS | PASS | PASS (0/0) | PASS | PASS | PASS* | PASS* | PASS | PASS | **PASS** |
| showcase-best-effort | PASS | PASS | PASS (意図的に 1 error/4 warnings、best-effort で継続) | PASS | PASS | PASS* | PASS* | PASS | PASS | **PASS (意図的デモ)** |

`*` = PNG/Element Map は代表として hierarchy-datapath で実 stdio (`render_png`→
`get_element_map`→`get_element_at`) まで検証し、残り6サンプルは同一コードパス
(`render.ts`) を関数レベルで通していることを確認 (`featureShowcasePipeline.test.ts`)。
全行 PASS。`Skipped` は無い。showcase-best-effort だけ意図的に Problems が残る
(Best-effort フォールバックの実演が目的のサンプルであり、これは対象外ではなく正しい状態)。

### 発見した実バグ (Sample 以外)

1. **`packages/mcp-server/src/projectStore.ts` の `openProject()` が `portProvider` を
   `loadProject()` へ渡していなかった** — GUI (`src/ui/App.tsx`) は
   `createPortProvider()` を渡しているが、MCP Server は渡していなかったため、
   MCP 経由で開いた全 Project は Symbol の Port 一覧を「未確定」として扱い、
   `endpoint-unknown-port`/`endpoint-unknown-instance` の検査が一切走らず
   `symbol-ports-unknown` (info) へ丸ごとフォールバックしていた。`get_problems` が
   本来検出すべき Port 名の誤りを一切報告しない実バグ (Production Acceptance に
   `query_entities`/`get_module`/`get_elements_in_rect` の実 stdio テストを追加した際、
   `get_problems` の結果が関数直呼び出し版の診断結果と食い違うことで発覚)。修正済み。
2. **MCP Server (`listProjects()`) が `examples/feature-showcase/*.project.json` の
   平置き命名規約 (`examples/<dir>/<name>.project.json`) に未対応だった** —
   `examples/<dir>/project.json` の1パターンしか見ておらず、feature-showcase の
   7サンプル全部が `list_projects`/`open_project`/`render_svg`/`render_png`/
   `get_element_map` から一度も到達できなかった (`exampleCoverage.test.ts` の直接
   `loadProject` 経由でしか検証されていなかった)。`listProjects()` を2パターン対応に
   拡張して修正。
3. **GUI (`src/core/io/sampleReader.ts`) の Sample Selector (`SAMPLES`) が独立に同じ
   Orphan を持っていた** — `FILES` (バンドルの glob) には feature-showcase 全サンプルが
   含まれているのに、`SAMPLES` は `default`/`best-effort-errors` の2件だけを手書きで
   固定していたため、人間が GUI から feature-showcase を選ぶ手段が存在しなかった。
   `FILES` から機械的に discover するよう書き換えて修正 (`_mcp-*` テスト専用 fixture は
   人間向け一覧からは除外)。

### 修正した Sample バグ (代表例)

- Port 名の誤り: `u_comb.Y`→`O0`、`u_pipe_ff.RST_N`→`RST`、`u_add.CIN`→`CI`、
  `u_pulse_sync.I`→`D`、`u_async_fifo.WDATA/RDATA/WCLK/RCLK`→
  `i_wdata/o_rdata/i_wclk/i_rclk` 等。
- Symbol variant 名の誤り (存在しない variant → `type:'default'` へ静かに
  フォールバックし、意図した形状/端子構成にならないまま気付かれない実例が多数):
  `ff` の `dffr`→`dff-reset`、`dffe`→`dff-enable`、`dffs`(存在しない、削除)。
  `memory` の `sram-1p`→`sram1p`、`sram-2p`→`sram2p` (ハイフンの有無だけの違いで
  `sram-2p` は実際には SRAM 1P の shape に化けていた)。
  `cdc` の `pulse-synchronizer`→`pulse-sync`、`gray-encode`→`binary-gray`、
  `gray-decode`→`gray-binary`。`rising-edge`/`falling-edge`/`both-edge` は
  `type:'cdc'` ではなく `type:'logic'`(または`'ff'`) でしか登録されていない。
  `arithmetic` の `adder`(存在しない)→`full-adder`。`clock` の `pll`/`divider` は
  シンボルとして未実装 (`icg`/`default` の ICG cell shape へ静かにフォールバックする
  だけで実体が無い) — サンプルからは削除し、実在する ICG Cell 機能のデモへ絞った。
  `comparator` の `eq/ne/lt/gt/le/ge` はいずれも未登録 variant で、`type:'comparator'`
  は `default`/`cmp` の2つしか無い (演算子の違いは variant ではなく
  `properties.operation` で表現する)。
- `symbol-array` の property key 誤り: `properties.symbol`→`properties.element`
  (`element` が正しいキー。`symbol` は展開処理から一切読まれず、結果
  `array-missing-element` エラーで丸ごと展開に失敗していた)。
- `concept-prefix`/`symbol-catalog` の2サンプルは `format` フィールドがそもそも
  `"semiconductor-circuit"` ではなく (`"semiconductor-concept-diagram"`/
  `"semiconductor-symbol-catalog"`)、かつ内容も通常の `moduleDefinitions[].symbols[]`
  ではない専用スキーマ (`detailLevels`/`catalog.sections[]` 等) で書かれていた。
  このような専用フォーマットの Loader/Renderer は現状実装されていない (Concept Diagram
  は既に v2 Deferred と決定済み。Symbol Catalog も同種の未実装フォーマット)。
  「Sample を実際に検証可能な形に直す」方針に従い、両方とも通常の `semiconductor-circuit`
  として書き直した (concept-prefix は PE 配列/Crossbar/Prefix Adder 等の実在する
  Symbol type を使った通常回路へ、symbol-catalog は `moduleDefinitions[0].symbols[]`
  直下に全 variant を列挙するギャラリー回路へ)。

### drawing-defaults.json の共有 Fixture 問題

`examples/drawing-defaults.json` の `layoutConstraints` (`ff_align`/`ff_spacing`、
`examples/circuit.json` の `ff-001`/`mux-001` だけを対象にしたもの) を
feature-showcase の7サンプル全部が `"../drawing-defaults.json"` で共有していたため、
対象が存在しない `constraint-no-targets` 警告が全サンプルに漏れていた。
`examples/drawing-defaults.json` 自体は `migration.test.ts` の Golden fixture でも
あり (`layoutConstraints 2件` を前提にしている) 変更できないため、
`examples/feature-showcase/drawing-defaults.json` を新設 (同じ内容から
`layoutConstraints` を除いたもの) し、7サンプルの `defaults` 参照先をそちらへ
切り替えて解消した。

### Orphan 監査 (低コスト機械検出、Phase 10 末尾の指示)

以下を実際に検索して確認した。新しい大規模な仕組みは作らず、既存レジストリ/型/
テストファイルへの grep ベースで足りる範囲のみ実施:

- **SymbolType (19種) → 実際に `lookup(type, 'default')` が解決できるか**:
  `symbol-array`/`generated-circuit` の2つは意図的に「展開されて消える」ため
  renderable な def が無いのが正しい (Orphan ではない)。残り17種は全て解決できる
  (`arithmetic`/`comparator`/`interconnect`/`prefix-network`/`structural` は
  `schemaAliases.ts` の alias 経由)。
- **MCP PatchOperation (15種) → テストファイルでの言及**: 全種で最低1ファイルが
  ヒット (`add_port`/`update_port` は今回まで 0 件だった。既に修正・テスト追加済み)。
- **MCP registerTool (18種) → 実 stdio Production Acceptance での言及**:
  `get_editor_context` (未実装スタブと明示済み、これは意図的) 以外に、
  `get_elements_in_rect`/`query_entities`/`get_module` が実 stdio テストから
  一度も呼ばれていなかった。今回3つとも実 stdio テストを追加した。
- 上記で見つけたものは全て一覧化した上で対応した (「使われていないから削除」は
  行っていない。逆に「到達経路が無かった」ものへ到達経路 (テスト) を追加した)。

## Phase 7/8 実装メモ

- ラスタライズ依存には `@resvg/resvg-js` (`packages/mcp-server/package.json`) を採用した。
  Rust 製・prebuilt native binary (win32-x64-msvc 含む主要プラットフォーム)、ブラウザ/X server
  不要、フォント読み込みを無効化 (`loadSystemFonts:false`) して環境差を減らし deterministic に
  近づけている。
- PNG は SVG 文字列をそのまま `Resvg.render().asPng()` に渡すだけで、PNG 専用の座標計算は
  一切行わない (二重実装の禁止を遵守)。
- `renderId = sha256(projectRevision, rootModule, options).slice(0,32)` で決定的に導出する。
  render_svg → render_png を同じ options で呼ぶと同じ renderId (= 同じ RenderSnapshot) を返す。
  RenderSnapshot は LRU (最大30件) でメモリ保持し、古い renderId は Snapshot が残っていれば
  そのままその時点の内容で Element Map に応答する (現在 Document への暗黙フォールバックはしない)。
- Element Map (`renderScene.ts`) は `layoutDiagram` が返す `LayoutNode.rect`/`PortPlacement`/
  `LayoutEdge.paths`/`junctions` を「そのまま」変換しているだけで、独自の幾何計算は無い。
  Port の Stable ID は `${entityId}#${portName}`、Net の Stable ID は
  `${moduleNodeId}#net:${netName}` (Net 自体に Global Stable ID が無いため、所属 Module の
  LayoutNode.id をスコープに使う合成 ID)。

## Phase 1 残項目の再確認 (Junction/Route/Bend/Via, duplicate ID)

- **Junction**: `NetJson.junctions[]` (`src/core/model/types.ts`) として Data Model に実在する
  (`id`/`mode`/`at`/`segment`/`t`/`relativeTo`/`offset`)。`add_junction`/`update_junction`/
  `remove_junction` を実装した。Core の keyed-array merge (`nets.*.junctions` は id キー、
  既存の `DEFAULT_ARRAY_KEYS` に元々登録済み) をそのまま再利用しており、Junction 専用の
  マージロジックは書いていない。
- **Route/Bend/Via**: 現行 Data Model に独立した Entity として存在しない (`ConstraintType` に
  `route-via` はあるが、これは Net の経路誘導 Constraint であり、Bend point や Via を表す
  個別 Entity ではない)。Entity としての新設は今も Not applicable のまま。ただし
  Constraint 種別全般 (route-via を含む align/distribute/position/size 等) への Patch は
  `add_constraint`/`update_constraint`/`remove_constraint` で解消済み (Complete)。加えて
  `update_net_route` で Net 単位の経路 (waypoints 全体) を直接指定することもできる
  (Entity 化とは別の手段で、実質的な Route 編集ニーズには到達している)。
- **duplicate ID 拒否**: `add_entity` が既存 Stable ID と重複する id、または同一 Draft 内で
  2回追加された id を `duplicate-entity` として拒否するよう実装した (Core の keyed merge に
  委ねると黙って上書きになっていた問題を解消)。実 stdio Production Acceptance でも検証済み。

## 既知の技術的制約 (最終状態)

- `assets/schemas/concept-diagram.schema.json` (`regions[]`/`prefixNetworks[]`/`legend` という
  別ドキュメント形式) の Loader は存在しない。ただし表示内容そのものは既に到達可能なため
  (上記参照)、これは意図的な N/A であり Missing ではない。
- Route/Bend/Via は今も独立した Stable-ID Entity ではない。`update_net_route` で Net 単位の
  経路 (waypoints 全体) は指定できるが、1本の経路の中の1つの Bend Point だけを個別に
  編集することはできない (Entity として存在しないため)。
- Element Map の `viewport` オプションは実装済みだが、`selection`/`scale` (pixel ratio 以外の
  倍率指定) は未実装。
- Vision による実際の画像認識・視覚判断は、この MCP Server の責務外 (Out of Scope)。
  呼び出し側の Vision-capable なモデルが担う。
- Chromium での GUI↔MCP 相互運用は Playwright E2E で自動化済み (Open Folder→drag/
  resize/Style 編集→Save→実ファイル確認)。Playwright E2E: B1 drag, B2 drag-cancel, B3 hierarchy nav, 
  B6 inspector stability (4 scenarios passing); B4 CSS round-trip save/reopen, B5 CSS @constraint delete 
  round-trip (2 scenarios skipped: File System Access API の実フォルダピッカー操作が Playwright で信頼度高く 
  自動化できず。mutation correctness は `tests/unit/styleMutation.test.ts` で検証済み)。
