#!/usr/bin/env node
/**
 * Semiconductor Diagram MCP Server。
 *
 * 実装範囲: Read-only Resources + Query Tools (仕様書 §19 の実装順序 1〜3)、
 * および Draft/Preview/Commit の Write 系 (§6.3 相当、Stable-ID Patch は
 * 既存 Symbol の properties 更新のみ)。Render/Export/画像連携/Auth/非同期
 * Job/課金・権限まわりは未実装 (詳細は draftStore.ts のコメントを参照)。
 *
 * Server は Core (`src/core/document/load.ts` 等、Vite app と共有) をそのまま
 * 呼ぶだけの薄い層にする (§17: MCP Server に回路操作ロジックを直接実装しない)。
 */

import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

import { registerBuiltinSymbols } from '../../../src/core/symbols/defs';
import { CONSTRAINT_TYPES } from '../../../src/core/model/types';
import { listProjects, openProject } from './projectStore';
import { getEntity, getModuleSummary, getProblems, queryEntities } from './query';
import {
  checkForChanges,
  commitDraft,
  createDraft,
  discardDraft,
  previewDraft,
  resolveDraftConflicts,
} from './draftStore';
import {
  getElementAt,
  getElementCaption,
  getElementMap,
  getElementsInRect,
  getRenderCaptions,
  getSnapshot,
  renderDraftPng,
  renderDraftSvg,
  renderPng,
  renderSvg,
} from './render';

// Symbol ライブラリ (§4 Symbol Library) はプロセス起動時に一度だけ登録する。
// これを忘れると layoutDiagram/instantiate が全 Symbol を「未知」として
// placeholder 化する (render_svg/render_png/Element Map の内容が空になる)。
registerBuiltinSymbols();

const SERVER_INSTRUCTIONS = `This server exposes a semiconductor schematic project.
Always inspect project revision before assuming content is current.
Prefer query_entities/get_entity/get_module over requesting whole files.

Write flow: draft_patch (stages a Semantic Patch transaction, does not write to disk) ->
preview_draft (inspect the structured diff before committing: added/removed/modified entities
and nets, added/removed/modified ports, layout and style changes, affected files, Problems
before/after. modifiedEntities[].changes and modifiedPorts[].changes give property-level
{propertyPath, before, after} - not just changed key names) -> commit_draft (writes to disk atomically,
requires the same expectedRevision draft_patch was created with). draft_patch accepts a list of
Stable-ID-based operations (update_entity, add_entity, remove_entity, move_entity, resize_entity,
add_port, update_port, remove_port, add_net, update_net, remove_net, add_junction,
update_junction, remove_junction, update_style, remove_style, add_constraint, update_constraint,
remove_constraint) applied together as one transaction. In a v2 project (separate
circuit/layout.json/diagram.css files), one draft_patch call can touch all of them at once —
move_entity/resize_entity target layout.json and update_style targets diagram.css (in a v1
project without those files, move/resize instead fall back to the override file's
layoutConstraints). add/update/remove_constraint always target the override file's
layoutConstraints directly (declarative ConstraintJson: align/distribute/position/size/
content-padding/etc, resolved by the layout solver — not a one-shot coordinate write like
move_entity/resize_entity). Commit is atomic across every file the draft touches: if any file
fails to write, none of them are changed.

If any of the draft's target files changed on disk between draft_patch and commit_draft,
commit_draft first tries a per-file 3-way merge (non-conflicting changes on both sides are
combined automatically); only when the same entity/property (or the same style selector/
property) was changed on both sides does it return a structured commit-conflict (entityId,
propertyPath, baseValue, currentValue, proposedValue) and refuse to write anything — a conflict
in one file blocks the whole commit, not just that file. Use check_for_changes to poll whether a
project changed since a revision you last observed.

If a commit_draft returns a commit-conflict, use resolve_conflicts (pick currentValue,
proposedValue, or a new value per conflict) then call commit_draft again — a conflict does not
discard the draft. If you decide not to proceed with a draft at all (the user changed their mind,
or you want to start over with different operations), call discard_draft — this is optional
(unused drafts expire on their own after a timeout) but frees the draft immediately rather than
leaving it to expire.

render_svg/render_png render the current document, tagged with projectRevision and a renderId.
renderId is derived deterministically from (projectRevision, rootModule, render options) - calling
render_svg then render_png with the same options returns the same renderId (same Render Snapshot).
render_png does not embed image bytes in the tool response; fetch schematic://render/{renderId}/png
as a Resource instead. get_element_map(renderId)/get_element_at(renderId, x, y)/
get_elements_in_rect(renderId, rect) query the Element Map (Stable-ID geometry) of a previous
render - it reuses the exact coordinates the Renderer computed, never recomputed separately. An
unknown or evicted renderId returns render-not-found rather than silently answering against the
current (possibly different) document state. get_element_caption(renderId, stableId)/
get_render_captions(renderId) produce human-readable caption text (instance name, symbol type/
variant, position/size, port list) for one element or every element in a render - these are
deterministic text built from the same Element Map data, NOT AI vision or image analysis, so they
never see or interpret the rendered pixels.

render_draft_svg/render_draft_png render a Draft's Preview state (after draft_patch, before
commit_draft) without touching any file. Pair render_svg(projectId) (Before) with
render_draft_svg(draftId) (After) for a visual diff before committing - useful when an edit was
proposed from looking at a rendered image (find the target via get_element_map/get_element_at on a
prior render, propose a Stable-ID patch, then visually confirm the result before commit_draft
writes it). get_element_map/get_element_at/get_elements_in_rect work on draft renderIds exactly
like normal ones. An unknown/expired draftId returns not-found the same way an unknown renderId
does.

update_net_route sets a Net's entire manual route (waypoints) in layout.json (v2 only) - Route/
Bend/Via has no independent Stable-ID entity in the data model, so this addresses "this net's
path" as a whole, not one bend point in isolation. route-via constraints (add_constraint/
update_constraint) are the other way to steer a route without full manual waypoints.

Concept-level content - region symbols (type: "region") and prefix networks (type:
"generated-circuit", generator: kogge-stone/brent-kung/sklansky) - is ordinary circuit.json data
and already patchable via add_entity/update_entity/remove_entity like any other symbol, no
separate API needed. The standalone concept-diagram.schema.json format (regions[]/
prefixNetworks[]/legend) has no loader in this codebase, but everything it would express is
already reachable through circuit.json symbols above - building a second loader for the same
content would duplicate this path rather than add a capability.`;

const server = new McpServer(
  { name: 'semiconductor-diagram', version: '0.1.0' },
  { instructions: SERVER_INSTRUCTIONS },
);

// ---------------------------------------------------------------- Resources

server.registerResource(
  'projects',
  'schematic://projects',
  { title: 'Projects', description: 'このリポジトリで開ける Project (examples/ 以下) の一覧' },
  async (uri) => {
    const projects = await listProjects();
    return {
      contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(projects, null, 2) }],
    };
  },
);

server.registerResource(
  'project-summary',
  new ResourceTemplate('schematic://project/{projectId}/summary', { list: undefined }),
  { title: 'Project Summary' },
  async (uri, { projectId }) => {
    const opened = await openProject(String(projectId));
    if (!opened) return { contents: [{ uri: uri.href, mimeType: 'application/json', text: '{"error":"not found"}' }] };
    const summary = {
      projectId: opened.info.projectId,
      revision: opened.revision,
      topModule: opened.loaded.model.topModule,
      moduleCount: opened.loaded.model.modules.size,
      problems: {
        errors: opened.loaded.issues.bySeverity('error').length,
        warnings: opened.loaded.issues.bySeverity('warning').length,
      },
      usedFallback: opened.loaded.usedFallback,
    };
    return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(summary, null, 2) }] };
  },
);

server.registerResource(
  'project-problems',
  new ResourceTemplate('schematic://project/{projectId}/problems', { list: undefined }),
  { title: 'Problems' },
  async (uri, { projectId }) => {
    const opened = await openProject(String(projectId));
    if (!opened) return { contents: [{ uri: uri.href, mimeType: 'application/json', text: '{"error":"not found"}' }] };
    return {
      contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(getProblems(opened), null, 2) }],
    };
  },
);

server.registerResource(
  'render-png',
  new ResourceTemplate('schematic://render/{renderId}/png', { list: undefined }),
  { title: 'Render PNG bytes' },
  async (uri, { renderId }) => {
    const snapshot = getSnapshot(String(renderId));
    if (!snapshot?.png) {
      return {
        contents: [
          { uri: uri.href, mimeType: 'application/json', text: JSON.stringify({ error: 'render-not-found' }) },
        ],
      };
    }
    return {
      contents: [{ uri: uri.href, mimeType: 'image/png', blob: snapshot.png.toString('base64') }],
    };
  },
);

// ---------------------------------------------------------------- Tools (Query 系のみ)

server.registerTool(
  'list_projects',
  {
    title: 'List projects',
    description: 'Project 一覧を取得する',
    inputSchema: {},
  },
  async () => ({ content: [{ type: 'text', text: JSON.stringify(await listProjects(), null, 2) }] }),
);

server.registerTool(
  'open_project',
  {
    title: 'Open project',
    description: 'Project を読み込み、revision・topModule・Problems summary を返す (§6.1)',
    inputSchema: { projectId: z.string() },
  },
  async ({ projectId }) => {
    const opened = await openProject(projectId);
    if (!opened) {
      return { content: [{ type: 'text', text: `Project "${projectId}" が見つからない` }], isError: true };
    }
    const body = {
      projectId: opened.info.projectId,
      revision: opened.revision,
      topModule: opened.loaded.model.topModule,
      dirty: false,
    };
    return { content: [{ type: 'text', text: JSON.stringify(body, null, 2) }] };
  },
);

server.registerTool(
  'query_entities',
  {
    title: 'Query entities',
    description:
      'Scope/Selector (SSS の Selector 文法。例: symbol[type="ff"][tag~="pipeline"]) で Entity を絞り込んで取得する。全文取得を避けるための主経路 (§3.2, §6.2)',
    inputSchema: {
      projectId: z.string(),
      scope: z.string().optional(),
      selector: z.string().optional(),
    },
  },
  async ({ projectId, scope, selector }) => {
    const opened = await openProject(projectId);
    if (!opened) return { content: [{ type: 'text', text: `Project "${projectId}" が見つからない` }], isError: true };
    const entities = queryEntities(opened, { ...(scope ? { scope } : {}), ...(selector ? { selector } : {}) });
    return { content: [{ type: 'text', text: JSON.stringify(entities, null, 2) }] };
  },
);

server.registerTool(
  'get_entity',
  {
    title: 'Get entity',
    description: 'Stable ID で Entity を取得する',
    inputSchema: { projectId: z.string(), entityId: z.string() },
  },
  async ({ projectId, entityId }) => {
    const opened = await openProject(projectId);
    if (!opened) return { content: [{ type: 'text', text: `Project "${projectId}" が見つからない` }], isError: true };
    const entity = getEntity(opened, entityId);
    if (!entity) return { content: [{ type: 'text', text: `Entity "${entityId}" が見つからない` }], isError: true };
    return { content: [{ type: 'text', text: JSON.stringify(entity, null, 2) }] };
  },
);

server.registerTool(
  'get_module',
  {
    title: 'Get module',
    description: 'Module の概要 (Port/Symbol/Net 件数) を取得する',
    inputSchema: { projectId: z.string(), moduleName: z.string() },
  },
  async ({ projectId, moduleName }) => {
    const opened = await openProject(projectId);
    if (!opened) return { content: [{ type: 'text', text: `Project "${projectId}" が見つからない` }], isError: true };
    const summary = getModuleSummary(opened, moduleName);
    if (!summary) return { content: [{ type: 'text', text: `Module "${moduleName}" が見つからない` }], isError: true };
    return { content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }] };
  },
);

server.registerTool(
  'get_problems',
  {
    title: 'Get problems',
    description: 'Severity で絞り込んだ Problems 一覧を取得する (§6.2, §5.4)',
    inputSchema: { projectId: z.string(), severity: z.enum(['error', 'warning', 'info']).optional() },
  },
  async ({ projectId, severity }) => {
    const opened = await openProject(projectId);
    if (!opened) return { content: [{ type: 'text', text: `Project "${projectId}" が見つからない` }], isError: true };
    const problems = getProblems(opened, severity ? { severity } : {});
    return { content: [{ type: 'text', text: JSON.stringify(problems, null, 2) }] };
  },
);

// ---------------------------------------------------------------- Tools (Write 系: Draft/Preview/Commit)

/** Stable ID ベースの Semantic Patch operation (draftStore.ts の PatchOperation と対応)。 */
const patchOperationSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('update_entity'),
    entityId: z.string().describe('対象 Symbol の Stable ID'),
    properties: z.record(z.unknown()).describe('マージする properties (既存キーは上書き、他は保持)'),
  }),
  z.object({
    op: z.literal('add_entity'),
    moduleName: z.string(),
    entity: z
      .object({
        id: z.string().describe('新規 Stable ID (既存と重複禁止)'),
        type: z.string(),
        variant: z.string().optional(),
        instanceName: z.string(),
        moduleName: z.string().optional().describe('type: "module" のとき参照先 Module'),
        properties: z.record(z.unknown()).optional(),
      })
      .passthrough(),
  }),
  z.object({ op: z.literal('remove_entity'), entityId: z.string() }),
  z.object({ op: z.literal('move_entity'), entityId: z.string(), x: z.number(), y: z.number() }),
  z.object({ op: z.literal('resize_entity'), entityId: z.string(), width: z.number(), height: z.number() }),
  z.object({
    op: z.literal('update_net_route'),
    moduleName: z.string(),
    netName: z.string(),
    waypoints: z.array(z.object({ x: z.number(), y: z.number() })).describe('Net の手動経路 (bend point) の点列。空配列にすると manual waypoints を解除する'),
  }),
  z.object({
    op: z.literal('add_port'),
    moduleName: z.string(),
    port: z
      .object({ name: z.string(), direction: z.enum(['input', 'output', 'inout']), width: z.union([z.number(), z.string()]).optional() })
      .passthrough(),
  }),
  z.object({ op: z.literal('update_port'), moduleName: z.string(), portName: z.string(), patch: z.record(z.unknown()) }),
  z.object({ op: z.literal('remove_port'), moduleName: z.string(), portName: z.string() }),
  z.object({
    op: z.literal('add_net'),
    moduleName: z.string(),
    net: z
      .object({ name: z.string(), endpoints: z.array(z.string()), width: z.union([z.number(), z.string()]).optional() })
      .passthrough(),
  }),
  z.object({ op: z.literal('update_net'), moduleName: z.string(), netName: z.string(), patch: z.record(z.unknown()) }),
  z.object({ op: z.literal('remove_net'), moduleName: z.string(), netName: z.string() }),
  z.object({
    op: z.literal('add_junction'),
    moduleName: z.string(),
    netName: z.string(),
    junction: z
      .object({
        id: z.string().describe('新規 Junction id (Net 内で重複禁止)'),
        mode: z.enum(['auto', 'segment-relative', 'entity-relative', 'port-relative', 'absolute']).optional(),
        at: z.object({ x: z.number(), y: z.number() }).optional(),
        segment: z.number().optional(),
        t: z.number().optional(),
        relativeTo: z.string().optional(),
        offset: z.object({ x: z.number(), y: z.number() }).optional(),
      })
      .passthrough()
      .describe('明示 Junction (仕様書 §7.4)。Net.junctions[] へ id をキーに追加する'),
  }),
  z.object({
    op: z.literal('update_junction'),
    moduleName: z.string(),
    netName: z.string(),
    junctionId: z.string(),
    patch: z.record(z.unknown()),
  }),
  z.object({ op: z.literal('remove_junction'), moduleName: z.string(), netName: z.string(), junctionId: z.string() }),
  z.object({
    op: z.literal('update_style'),
    selector: z.string().describe('SSS Selector (例: symbol[type="ff"])。既存の Rule と完全一致すればそこへマージ、無ければ新規 Rule を追加する'),
    declarations: z.record(z.string()).describe('property: value のペア (例: {"stroke": "#333333"})'),
  }),
  z.object({
    op: z.literal('remove_style'),
    selector: z.string().describe('SSS Selector (例: symbol[type="ff"])。完全一致する Rule を削除する'),
  }),
  z.object({
    op: z.literal('add_constraint'),
    constraint: z
      .object({
        id: z.string().describe('新規 constraint id (override 層内で重複禁止、update/remove の対象キーになる)'),
        type: z.enum(CONSTRAINT_TYPES).describe('align/distribute/position/size/content-padding 等、ConstraintType のいずれか'),
      })
      .passthrough()
      .describe('ConstraintJson (position: {entities,at}, size: {entities,size,aspectRatio}, align: {entities,alignment} 等、type ごとに追加フィールドを持つ)'),
  }),
  z.object({
    op: z.literal('update_constraint'),
    constraintId: z.string(),
    patch: z.record(z.unknown()).describe('マージするフィールド (既存キーは上書き、他は保持)。対象は override 層の layoutConstraints にある constraint に限る'),
  }),
  z.object({ op: z.literal('remove_constraint'), constraintId: z.string() }),
]);

server.registerTool(
  'draft_patch',
  {
    title: 'Draft a patch',
    description:
      'Stable ID ベースの Semantic Patch 操作を1つ以上まとめて Draft (= 1 Transaction) にする。ディスクへは書き込まない。' +
      'expectedRevision は open_project/check_for_changes 等で得た最新の revision を渡すこと。古い revision を渡すと' +
      'revision-conflict になる。preview_draft で返る構造化 diff (追加/削除/変更された Entity・Net、Problems 差分) を' +
      'Commit 前に確認できる。add_entity で既存 Stable ID と重複する id を指定すると duplicate-entity を返して拒否する' +
      '(Core の keyed merge に上書きを許さない)。Route/Bend/Via は現在の Data Model に独立した Entity として存在しないため、' +
      '個々の Bend Point を単体の Entity として編集することはできないが、update_net_route で Net 単位の手動経路 (waypoints 全体) を' +
      '指定でき、add_constraint (type: route-via) でも経路を誘導できる。',
    inputSchema: {
      projectId: z.string(),
      expectedRevision: z.string(),
      operations: z.array(patchOperationSchema).min(1),
    },
  },
  async ({ projectId, expectedRevision, operations }) => {
    const result = await createDraft(projectId, expectedRevision, operations);
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      isError: !result.ok,
    };
  },
);

server.registerTool(
  'preview_draft',
  {
    title: 'Preview a draft',
    description: 'draft_patch が返した draftId の内容 (Problems 差分) を再取得する。',
    inputSchema: { draftId: z.string() },
  },
  async ({ draftId }) => {
    const result = previewDraft(draftId);
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: !result.ok };
  },
);

server.registerTool(
  'commit_draft',
  {
    title: 'Commit a draft',
    description:
      'Draft を override ファイルへ atomic に書き込む (書き込み失敗時は元の内容へロールバックする)。' +
      'expectedRevision は draft_patch 時と同じ revision を渡すこと。' +
      'Draft 作成後にファイルが外部で変わっていた場合、まず Stable ID 単位の 3-way merge を試みる。' +
      '競合しない変更は自動統合して Commit する (結果の threeWayMerged が true になる)。' +
      '同一 Entity の同一 property を双方が変更していた場合だけ commit-conflict (構造化された conflicts 配列) を返し、書き込まない。' +
      'Draft は一度 Commit すると (成功時、または conflict 以外の失敗時) 使い捨てになる。',
    inputSchema: { draftId: z.string(), expectedRevision: z.string() },
  },
  async ({ draftId, expectedRevision }) => {
    const result = await commitDraft(draftId, expectedRevision);
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: !result.ok };
  },
);

server.registerTool(
  'discard_draft',
  {
    title: 'Discard a draft',
    description: 'Commit せずに Draft を破棄する。',
    inputSchema: { draftId: z.string() },
  },
  async ({ draftId }) => {
    const discarded = discardDraft(draftId);
    return { content: [{ type: 'text', text: JSON.stringify({ discarded }, null, 2) }] };
  },
);

server.registerTool(
  'resolve_conflicts',
  {
    title: 'Resolve draft conflicts',
    description:
      'commit_draft が commit-conflict を返したとき、その conflicts の entityId/propertyPath ごとに解決値を指定して' +
      'Draft の内容を書き換える。value には conflict の currentValue (Current 採用)、proposedValue (Proposed 採用)、' +
      'または新しい値のいずれかを渡す。Draft は破棄されず、この呼び出しの後にもう一度 commit_draft を呼べば' +
      '解決後の内容で Commit できる。entityId は commit-conflict が返した値をそのまま渡すこと (作り直さない) —— ' +
      'circuit (Entity/Port/Net) 由来の conflict は "moduleName.id" 形式だが、layout.json 由来は "$layout.<id>"、' +
      'diagram.css (SSS) 由来は "$style.<selector>" という別形式になる。',
    inputSchema: {
      draftId: z.string(),
      resolutions: z
        .array(
          z.object({
            entityId: z
              .string()
              .describe(
                'conflict がそのまま返した entityId をコピーして渡す。circuit 由来は "moduleName.id"、' +
                  'layout.json 由来は "$layout.<id>"、style 由来は "$style.<selector>" — 自分で組み立てない',
              ),
            propertyPath: z.string().describe('conflict の propertyPath (例: "properties.width")'),
            value: z.unknown(),
          }),
        )
        .min(1),
    },
  },
  async ({ draftId, resolutions }) => {
    const result = await resolveDraftConflicts(draftId, resolutions as { entityId: string; propertyPath: string; value: unknown }[]);
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: !result.ok };
  },
);

server.registerTool(
  'check_for_changes',
  {
    title: 'Check for external changes',
    description:
      'Project を Open した後に、GUI や他プロセスが実ファイルを外部で変更していないかを問い合わせる (Poll 型の File Watcher 代替)。' +
      '強制的に再読込して現在の revision を返す。3-way merge に必要な Current を得るための入口。' +
      'changedFiles には added/modified/removed 単位の変更ファイル一覧が入るが、これはこの Server プロセスが' +
      '以前 knownRevision を実際に見ていた場合のみ埋まる (プロセス再起動後などは空配列になる。changed 自体は revision 比較なので常に有効)。',
    inputSchema: { projectId: z.string(), knownRevision: z.string() },
  },
  async ({ projectId, knownRevision }) => {
    const result = await checkForChanges(projectId, knownRevision);
    if (!result) return { content: [{ type: 'text', text: `Project "${projectId}" が見つからない` }], isError: true };
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  },
);

// ---------------------------------------------------------------- Tools (Render)

const renderOptionsShape = {
  projectId: z.string(),
  rootModule: z.string().optional().describe('省略時は topModule 全体'),
  pixelWidth: z.number().optional().describe('出力の横幅 (px)。省略時は論理単位そのまま (scale=1)'),
  viewport: z
    .object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })
    .optional()
    .describe('部分領域だけを書き出す (論理座標系)。省略時は文書全体'),
};

server.registerTool(
  'render_svg',
  {
    title: 'Render SVG',
    description:
      '現在の Document を SVG としてレンダリングする (canonical render)。結果には必ず projectRevision と' +
      'renderId が付く。renderId は (projectRevision, rootModule, options) から決定的に導出されるので、' +
      '同じ options で render_png を呼ぶと同じ renderId (= 同じ Render Snapshot) を指す。',
    inputSchema: renderOptionsShape,
  },
  async ({ projectId, rootModule, pixelWidth, viewport }) => {
    const result = await renderSvg(projectId, {
      ...(rootModule ? { rootModule } : {}),
      ...(pixelWidth ? { pixelWidth } : {}),
      ...(viewport ? { viewport } : {}),
    });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: !result.ok };
  },
);

server.registerTool(
  'render_png',
  {
    title: 'Render PNG',
    description:
      '現在の Document を PNG としてレンダリングする。SVG (render_svg と同じ canonical render) を' +
      '@resvg/resvg-js でラスタライズするだけで、座標計算やレイアウトを PNG 用に別実装しない。' +
      '画像バイト列はこの応答には埋め込まない。返る resourceUri (schematic://render/{renderId}/png) を' +
      'Resource として読み込むこと。',
    inputSchema: renderOptionsShape,
  },
  async ({ projectId, rootModule, pixelWidth, viewport }) => {
    const result = await renderPng(projectId, {
      ...(rootModule ? { rootModule } : {}),
      ...(pixelWidth ? { pixelWidth } : {}),
      ...(viewport ? { viewport } : {}),
    });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: !result.ok };
  },
);

const renderDraftOptionsShape = {
  draftId: z.string(),
  rootModule: z.string().optional().describe('省略時は topModule 全体'),
  pixelWidth: z.number().optional().describe('出力の横幅 (px)。省略時は論理単位そのまま (scale=1)'),
  viewport: z
    .object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })
    .optional()
    .describe('部分領域だけを書き出す (論理座標系)。省略時は文書全体'),
};

server.registerTool(
  'render_draft_svg',
  {
    title: 'Render Draft SVG (Before/After preview)',
    description:
      'draft_patch で作った Draft を commit する前に、Preview 状態 (patch を当てた後だが実ファイルには未反映) を' +
      'SVG としてレンダリングする。実ファイルには一切触れない。render_svg(projectId) (commit 前の実ファイル = Before) と' +
      'この結果 (= After) を並べれば Before/After 比較になる。返る renderId は commit 前の内容から決定的に導出されるため、' +
      'commit 後に同じ draftId で再度呼んでも (Draft は commit で消費される) 意味が無い — commit 後の状態は' +
      'render_svg(projectId) で改めて見ること。get_element_map/get_element_at/get_elements_in_rect はこの renderId でも' +
      '通常の render と同じように使える (Preview 状態の要素も検査できる)。',
    inputSchema: renderDraftOptionsShape,
  },
  async ({ draftId, rootModule, pixelWidth, viewport }) => {
    const result = await renderDraftSvg(draftId, {
      ...(rootModule ? { rootModule } : {}),
      ...(pixelWidth ? { pixelWidth } : {}),
      ...(viewport ? { viewport } : {}),
    });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: !result.ok };
  },
);

server.registerTool(
  'render_draft_png',
  {
    title: 'Render Draft PNG (Before/After preview)',
    description:
      'render_draft_svg と同じ Draft Preview を PNG としてレンダリングする (render_png と同様、SVG を' +
      '@resvg/resvg-js でラスタライズするだけ)。画像バイト列は応答に埋め込まず、返る resourceUri を' +
      'Resource として読み込むこと。',
    inputSchema: renderDraftOptionsShape,
  },
  async ({ draftId, rootModule, pixelWidth, viewport }) => {
    const result = await renderDraftPng(draftId, {
      ...(rootModule ? { rootModule } : {}),
      ...(pixelWidth ? { pixelWidth } : {}),
      ...(viewport ? { viewport } : {}),
    });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: !result.ok };
  },
);

server.registerTool(
  'get_element_map',
  {
    title: 'Get element map',
    description:
      'render_svg/render_png が返した renderId の Element Map (Entity/Port/Net の Stable-ID とジオメトリ) を' +
      '取得する。座標は Renderer が実際に使ったものと同一 (再計算しない)。renderId が失効/未知の場合は' +
      'render-not-found を返す (現在の Document へ暗黙にフォールバックしない)。',
    inputSchema: { renderId: z.string() },
  },
  async ({ renderId }) => {
    const result = getElementMap(renderId);
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: !result.ok };
  },
);

server.registerTool(
  'get_element_at',
  {
    title: 'Get element at point',
    description:
      'renderId の画像/論理座標 (x, y) に重なる要素を hitKind (body/port/net-segment/junction) 別に' +
      '複数返す (重なりを考慮し、zOrder 降順)。',
    inputSchema: { renderId: z.string(), x: z.number(), y: z.number() },
  },
  async ({ renderId, x, y }) => {
    const result = getElementAt(renderId, { x, y });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: !result.ok };
  },
);

server.registerTool(
  'get_elements_in_rect',
  {
    title: 'Get elements in rect',
    description: 'renderId の指定矩形 (論理座標) に重なる Entity 一覧を zOrder 昇順で返す。',
    inputSchema: {
      renderId: z.string(),
      x: z.number(),
      y: z.number(),
      w: z.number(),
      h: z.number(),
    },
  },
  async ({ renderId, x, y, w, h }) => {
    const result = getElementsInRect(renderId, { x, y, w, h });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: !result.ok };
  },
);

server.registerTool(
  'get_element_caption',
  {
    title: 'Get element caption',
    description:
      'renderId + stableId (Element Map の Entity ID) から、その要素の決定的なキャプション文字列を組み立てて返す。' +
      '画像解析・AI Vision は一切行わない — Element Map と同じ RenderSnapshot の `layout.flat` (座標・Symbol種別/' +
      'variant・Port一覧) をテキスト化するだけの決定的な処理。renderId が未知/失効なら render-not-found、' +
      'renderId は有効だが stableId がその render の中に存在しなければ element-not-found を返す。',
    inputSchema: { renderId: z.string(), stableId: z.string() },
  },
  async ({ renderId, stableId }) => {
    const result = getElementCaption(renderId, stableId);
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: !result.ok };
  },
);

server.registerTool(
  'get_render_captions',
  {
    title: 'Get render captions',
    description:
      'renderId が持つ全要素 (`layout.flat`) について get_element_caption と同じ決定的キャプションを一括で返す。' +
      '画像全体の Alt-Text/Asset Manifest 用途を想定 (AI Vision による画像解析ではなく、Element Map のデータを' +
      'そのままテキスト化したもの)。renderId が未知/失効なら render-not-found を返す。',
    inputSchema: { renderId: z.string() },
  },
  async ({ renderId }) => {
    const result = getRenderCaptions(renderId);
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: !result.ok };
  },
);

server.registerTool(
  'get_editor_context',
  {
    title: 'Get editor context',
    description:
      'GUI (Browser 上の Editor) の現在状態を返す。この Server 単体は Browser と繋がっていないため未実装であることを明示する (§6.1)',
    inputSchema: {},
  },
  async () => ({
    content: [
      {
        type: 'text',
        text: JSON.stringify(
          {
            supported: false,
            reason:
              'この MCP Server は Browser 上の Editor インスタンスと接続されていない (骨格実装)。Selection/Viewport/Dirty files はまだ取得できない。',
          },
          null,
          2,
        ),
      },
    ],
  }),
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error('[semiconductor-diagram mcp-server] fatal:', e);
  process.exit(1);
});
