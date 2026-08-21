# semiconductor-diagram mcp-server

「Semiconductor Diagram Editor — LLM連携仕様書」の実装順序 (§19) の 1〜3 (Core API整理・
Read-only MCP Resources/Query Tools) に加えて、§6.3 相当の Draft/Preview/Commit (Write 系)
を実装したもの。

## 実装済み

- Read 系: `list_projects` / `open_project` / `query_entities` / `get_entity` / `get_module` / `get_problems`
- Write 系: `draft_patch` / `preview_draft` / `commit_draft` / `discard_draft`
  - Semantic Patch: Entity (add/update/remove)、Port (add/update/remove)、Net (add/update/remove/endpoint変更)、
    Junction (add/update/remove)、Constraint (add/update/remove)、Style (diagram.css)、Layout (layout.json) 対応
  - Multi-file Atomic Transaction: circuit.json + drawing-defaults.json + user-overrides.json + layout.json + diagram.css
    の複数ファイルを1 Draft で同時変更でき、Commit の全ファイル書き込み成功または全ロールバック (byte-for-byte)
  - Draft はディスクへ書かず、`FileReader` を差し替えて Core の本物のパイプライン
    (Parser→Merge→Semantic Model→Best-effort) に丸ごと再計算させ、Before/After の Problems 差分を返す
  - Structured Preview Diff: property-level before/after、Entity/Port/Net/Layout/Style の変更を粒度高く返す
  - 3-way Merge: base/current/proposed の3方向マージをサポート。自動マージ可能な非競合変更は自動適用
  - Structured Conflict: 競合時の machine-readable conflict 情報を返す (`resolve_conflicts` で解決可能)
  - Revision は「読み込みに実際に関与した全ファイル」の内容ハッシュ (project.json だけでなく
    circuit.json/drawing-defaults.json/user-overrides.json すべて) から計算する。Draft 作成時・
    Commit 直前の両方で再検証し、外部変更を `revision-conflict` / `commit-conflict` として検出する
    (`packages/mcp-server/src/draftStore.ts`、テストは `tests/unit/mcpDraftStore.test.ts`)
- Render 系: `render_svg` / `render_png` / `render_draft_svg` / `render_draft_png`
  - renderId (projectRevision, rootModule, options から決定的に導出)、RenderSnapshot (LRU 最大30件)
  - PNG は SVG を @resvg/resvg-js でラスタライズ、deterministic
  - Before/After Preview: Draft の状態を実ファイルに触れずにレンダリング (`render_draft_svg`/`render_draft_png`)
- Element Map 系: `get_element_map` / `get_element_at` / `get_elements_in_rect`
  - Renderer の LayoutNode/LayoutEdge を Entity/Port/Net の bounding box・position・segments・junctions に変換
  - hitKind (body/port/net-segment/junction) 区別
- Vision-adjacent Infrastructure: `get_element_caption` / `get_render_captions`
  - Element Map のデータから決定的にテキストを組み立てる (画像解析・AI Vision は行わない)
  - Before/After Preview で実画像を見なくても content を把握可能にするための非視覚的フォールバック
- Conflict Resolution: `resolve_conflicts` (`resolveDraftConflicts`)
  - Conflict 後の Draft を失わず、競合をプログラマティックに解決可能 (`resolve_conflicts` で修正後 commit 可能)
- External Change Detection: `check_for_changes` (added/modified/removed 区別)
  - Project の外部変更を poll で検知し、changedFiles を返す
- Resources: `schematic://projects`, `schematic://project/{id}/summary`, `schematic://project/{id}/problems`, 
  `schematic://render/{renderId}/svg`, `schematic://render/{renderId}/png`
- `query_entities` の `selector` は本体 GUI と同じ SSS Selector 文法・実装 (`src/core/style`) をそのまま再利用

## 未実装 (今回のスコープ外。指示書の実装順序で後続)

- MCP push 通知 (file watcher — poll 方式 `check_for_changes` を正式仕様として採用したため、push は未実装で指示により妥協可)
- Vision による実際の画像認識・視覚判断 (Out of Scope — 呼び出し側の Vision-capable なモデルが担当)
- 権限/Approval (§12)、Prompt Injection 対策の実運用 (§12.3 は設計方針のみ反映、実チェックは未実装)
- 非同期 Job (§13)
- Streamable HTTP Transport / Auth (§4.1, §16) — 現在は Local STDIO のみ
- REST API / CLI (§10)
- `get_editor_context` は Browser 上の実 Editor インスタンスと未接続のため `supported:false` を返すのみ

## 実行方法

```bash
cd packages/mcp-server
npm install
npm start
```

Claude Code (`.mcp.json`) や Codex CLI からの接続例は仕様書 §16 を参照。

## 設計方針

- 回路操作ロジックを Server 側に複製しない。`src/core/document/load.ts` の `loadProject` を
  そのまま呼ぶ (`projectStore.ts`)。GUI (Vite app) と MCP Server は同じ Core を共有する (§10, §17)。
- Selector マッチングは `src/core/style` (SSS エンジン) を再利用する。
