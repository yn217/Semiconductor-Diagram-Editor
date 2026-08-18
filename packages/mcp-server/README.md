# semiconductor-diagram mcp-server

「Semiconductor Diagram Editor — LLM連携仕様書」の実装順序 (§19) の 1〜3 (Core API整理・
Read-only MCP Resources/Query Tools) に加えて、§6.3 相当の Draft/Preview/Commit (Write 系)
を実装したもの。

## 実装済み

- Read 系: `list_projects` / `open_project` / `query_entities` / `get_entity` / `get_module` / `get_problems`
- Write 系: `draft_patch` / `preview_draft` / `commit_draft` / `discard_draft`
  - Stable ID 単位で既存 Symbol の `properties` を更新する Patch のみ対応 (Entity の新規作成/削除、
    Net 追加、Style/Layout ファイルへの書き込みは未対応)
  - Draft はディスクへ書かず、`FileReader` を差し替えて Core の本物のパイプライン
    (Parser→Merge→Semantic Model→Best-effort) に丸ごと再計算させ、Before/After の Problems 差分を返す
  - Revision は「読み込みに実際に関与した全ファイル」の内容ハッシュ (project.json だけでなく
    circuit.json/drawing-defaults.json/user-overrides.json すべて) から計算する。Draft 作成時・
    Commit 直前の両方で再検証し、外部変更を `revision-conflict` / `commit-conflict` として検出する
    (`packages/mcp-server/src/draftStore.ts`、テストは `tests/unit/mcpDraftStore.test.ts`)
- Resources: `schematic://projects`, `schematic://project/{id}/summary`, `schematic://project/{id}/problems`
- `query_entities` の `selector` は本体 GUI と同じ SSS Selector 文法・実装 (`src/core/style`) をそのまま再利用

## 未実装 (今回のスコープ外。指示書の実装順序で後続)

- Entity の新規作成/削除、Net 編集、Style (`diagram.css`)/Layout (`layout.json`) への Patch
- 3-way merge の Server 側配線 (ロジック自体は `src/core/merge/threeWayMerge.ts` にあり単体テスト済みだが、
  MCP の Write フローとは未接続。今は「Draft 作成後に外部変更があれば conflict にして拒否する」までで、
  自動マージや Conflict 解決 UI は無い)
- Render/Export (画像・SVG・Element Map, §6.4-6.5, §8)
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
