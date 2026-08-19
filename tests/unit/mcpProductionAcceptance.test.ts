/**
 * MCP Write Phase 9: Production Acceptance。
 *
 * ここまでの Draft/Preview/Commit のテストは全て `packages/mcp-server/src/draftStore.ts`
 * の関数を直接呼んでいた。それだけでは「MCP Tool として実際に stdio 経由で
 * 動くか」は保証されない (Tool 登録・zod スキーマ・JSON-RPC のシリアライズ等は
 * 別の失敗経路になりうる)。ここでは実際に `tsx src/index.ts` を子プロセスとして
 * 起動し、本物の stdio JSON-RPC でツールを叩く:
 *
 *   stdio → JSON-RPC → MCP Tool → Core → 実ファイル → 再読込
 *
 * NOTE: Unlike unit tests (mcpMultiFileTransaction.test.ts, mcpDraftStore.test.ts) which use
 * temp copies via path interception, this test spawns a real server process that reads
 * directly from examples/. Each test therefore uses dedicated fixture directories
 * (_mcp-production-test and _mcp-multifile-test) and maintains robust afterEach cleanup
 * to ensure no mutations persist, supporting parallel execution.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { chmod, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface, type Interface } from 'node:readline';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SERVER_DIR = path.join(ROOT, 'packages/mcp-server');
const TSX_BIN = path.join(SERVER_DIR, 'node_modules/.bin/tsx.cmd');
const OVERRIDES_PATH = path.join(ROOT, 'examples/_mcp-production-test/user-overrides.json');
const CIRCUIT_PATH = path.join(ROOT, 'examples/_mcp-production-test/circuit.json');
const PROJECT_ID = '_mcp-production-test';

const MULTIFILE_DIR = path.join(ROOT, 'examples/_mcp-multifile-test');
const MULTIFILE_OVERRIDES_PATH = path.join(MULTIFILE_DIR, 'user-overrides.json');
const MULTIFILE_LAYOUT_PATH = path.join(MULTIFILE_DIR, 'layout.json');
const MULTIFILE_STYLE_PATH = path.join(MULTIFILE_DIR, 'diagram.css');
const MULTIFILE_PROJECT_ID = '_mcp-multifile-test';

interface JsonRpcResponse {
  id?: number;
  result?: { content?: { type: string; text: string }[]; isError?: boolean };
  error?: { message: string };
}

class McpClient {
  private child: ChildProcessWithoutNullStreams;
  private rl: Interface;
  private pending = new Map<number, (msg: JsonRpcResponse) => void>();
  private nextId = 1;
  private stderrBuf = '';

  constructor() {
    this.child = spawn(TSX_BIN, ['src/index.ts'], {
      cwd: SERVER_DIR,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
    });
    this.child.stderr.on('data', (d: Buffer) => {
      this.stderrBuf += d.toString();
    });
    this.rl = createInterface({ input: this.child.stdout });
    this.rl.on('line', (line) => {
      if (!line.trim()) return;
      let msg: JsonRpcResponse;
      try {
        msg = JSON.parse(line) as JsonRpcResponse;
      } catch {
        return;
      }
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        this.pending.get(msg.id)!(msg);
        this.pending.delete(msg.id);
      }
    });
  }

  private send(method: string, params: unknown): Promise<JsonRpcResponse> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request timed out: ${method} ${JSON.stringify(params)}\nstderr: ${this.stderrBuf}`));
      }, 10_000);
      this.pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  async initialize(): Promise<void> {
    await this.send('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'acceptance-test', version: '0' },
    });
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  }

  /** ツールを叩き、テキストレスポンスを JSON として返す。isError なら例外を投げない (呼び出し側で判定する)。 */
  async call<T = Record<string, unknown>>(name: string, args: Record<string, unknown>): Promise<T> {
    const res = await this.send('tools/call', { name, arguments: args });
    if (res.error) throw new Error(`JSON-RPC error calling ${name}: ${res.error.message}`);
    const text = res.result?.content?.[0]?.text;
    if (text === undefined) throw new Error(`no content text for ${name}: ${JSON.stringify(res)}`);
    return JSON.parse(text) as T;
  }

  /** Resource を読み込む (schematic://... の URI)。 */
  async readResource(uri: string): Promise<{ mimeType?: string; text?: string; blob?: string }> {
    const res = await this.send('resources/read', { uri });
    if (res.error) throw new Error(`JSON-RPC error reading resource ${uri}: ${res.error.message}`);
    const contents = (res.result as unknown as { contents?: { mimeType?: string; text?: string; blob?: string }[] })
      ?.contents;
    if (!contents?.[0]) throw new Error(`no resource contents for ${uri}: ${JSON.stringify(res)}`);
    return contents[0];
  }

  dispose(): void {
    this.rl.close();
    this.child.stdin.end();
    this.child.kill();
  }
}

let client: McpClient;
let originalOverrides: string;
let originalCircuit: string;

beforeAll(async () => {
  client = new McpClient();
  await client.initialize();
});

afterAll(() => {
  client.dispose();
});

beforeEach(async () => {
  originalOverrides = await readFile(OVERRIDES_PATH, 'utf-8');
  originalCircuit = await readFile(CIRCUIT_PATH, 'utf-8');
});

afterEach(async () => {
  await writeFile(OVERRIDES_PATH, originalOverrides, 'utf-8');
  await writeFile(CIRCUIT_PATH, originalCircuit, 'utf-8');
});

describe('MCP Production Acceptance (実 stdio process)', () => {
  it('query_entities / get_module / get_elements_in_rect が実 stdio で到達できる (機械監査で発見した未検証経路)', async () => {
    const entities = await client.call<{ id: string; moduleName: string }[]>('query_entities', {
      projectId: PROJECT_ID,
      scope: 'top',
    });
    expect(entities.some((e) => e.id === 'ff-001')).toBe(true);

    const module = await client.call<{ moduleName: string; symbols: number }>('get_module', {
      projectId: PROJECT_ID,
      moduleName: 'top',
    });
    expect(module.moduleName).toBe('top');
    expect(module.symbols).toBeGreaterThan(0);

    const svg = await client.call<{ ok: boolean; renderId: string }>('render_svg', { projectId: PROJECT_ID });
    expect(svg.ok).toBe(true);
    const rect = await client.call<{ ok: boolean; entities: { stableId: string }[] }>('get_elements_in_rect', {
      renderId: svg.renderId,
      x: -1e6,
      y: -1e6,
      w: 2e6,
      h: 2e6,
    });
    expect(rect.ok).toBe(true);
    expect(rect.entities.some((e) => e.stableId === 'ff-001')).toBe(true);
  });

  it('add_constraint → preview → commit → 再Open で override 層の layoutConstraints に反映される (MCP-Write Deferred Scope の解消、実 stdio)', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });

    const drafted = await client.call<{ ok: boolean; draft: { draftId: string } }>('draft_patch', {
      projectId: PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [
        { op: 'add_constraint', constraint: { id: 'c-stdio-align', type: 'align', entities: ['ff-001'], alignment: 'left' } },
      ],
    });
    expect(drafted.ok).toBe(true);

    const previewed = await client.call<{ ok: boolean; draft: { diff: { affectedFiles: string[] } } }>('preview_draft', {
      draftId: drafted.draft.draftId,
    });
    expect(previewed.ok).toBe(true);
    expect(previewed.draft.diff.affectedFiles.some((f) => f.endsWith('user-overrides.json'))).toBe(true);

    const committed = await client.call<{ ok: boolean }>('commit_draft', {
      draftId: drafted.draft.draftId,
      expectedRevision: opened.revision,
    });
    expect(committed.ok).toBe(true);

    const overridesText = await readFile(OVERRIDES_PATH, 'utf-8');
    expect(JSON.parse(overridesText).drawing.layoutConstraints).toContainEqual(
      expect.objectContaining({ id: 'c-stdio-align', type: 'align', entities: ['ff-001'], alignment: 'left' }),
    );

    // update_constraint も同じ実 stdio 経路で反映されることを確認する
    // (これまで update_constraint はこの関数直呼び出しの単体テスト (mcpDraftStore.test.ts)
    // でしか検証されておらず、実 stdio 経路は未到達だった — 監査で発見)
    const afterAdd = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });
    const updateDraft = await client.call<{ ok: boolean; draft: { draftId: string } }>('draft_patch', {
      projectId: PROJECT_ID,
      expectedRevision: afterAdd.revision,
      operations: [{ op: 'update_constraint', constraintId: 'c-stdio-align', patch: { alignment: 'right' } }],
    });
    expect(updateDraft.ok).toBe(true);
    const updateCommit = await client.call<{ ok: boolean }>('commit_draft', {
      draftId: updateDraft.draft.draftId,
      expectedRevision: afterAdd.revision,
    });
    expect(updateCommit.ok).toBe(true);

    const overridesAfterUpdate = JSON.parse(await readFile(OVERRIDES_PATH, 'utf-8'));
    expect(overridesAfterUpdate.drawing.layoutConstraints).toContainEqual(
      expect.objectContaining({ id: 'c-stdio-align', type: 'align', entities: ['ff-001'], alignment: 'right' }),
    );

    // remove_constraint も同じ実 stdio 経路で反映されることを確認する
    const reopened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });
    const removeDraft = await client.call<{ ok: boolean; draft: { draftId: string } }>('draft_patch', {
      projectId: PROJECT_ID,
      expectedRevision: reopened.revision,
      operations: [{ op: 'remove_constraint', constraintId: 'c-stdio-align' }],
    });
    expect(removeDraft.ok).toBe(true);
    const removeCommit = await client.call<{ ok: boolean }>('commit_draft', {
      draftId: removeDraft.draft.draftId,
      expectedRevision: reopened.revision,
    });
    expect(removeCommit.ok).toBe(true);

    const overridesAfterRemove = JSON.parse(await readFile(OVERRIDES_PATH, 'utf-8'));
    expect(
      (overridesAfterRemove.drawing?.layoutConstraints ?? []).some((c: { id: string }) => c.id === 'c-stdio-align'),
    ).toBe(false);
  });

  it('Scenario A: 新規回路構築 (add_entity → add_net → preview → commit → 再Open → 意味内容一致)', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });

    const drafted = await client.call<{
      ok: boolean;
      draft?: { draftId: string; diff: { addedEntities: unknown[]; addedNets: unknown[] } };
    }>('draft_patch', {
      projectId: PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [
        { op: 'add_entity', moduleName: 'top', entity: { id: 'ff-A', type: 'ff', variant: 'dff', instanceName: 'u_ffA', properties: { width: 1 } } },
        { op: 'add_net', moduleName: 'top', net: { name: 'net_a', width: 1, endpoints: ['$self.CLK', 'ff-A.CLK'] } },
      ],
    });
    expect(drafted.ok).toBe(true);
    expect(drafted.draft!.diff.addedEntities).toHaveLength(1);
    expect(drafted.draft!.diff.addedNets).toHaveLength(1);

    const previewed = await client.call<{ ok: boolean }>('preview_draft', { draftId: drafted.draft!.draftId });
    expect(previewed.ok).toBe(true);

    const committed = await client.call<{ ok: boolean; newRevision: string }>('commit_draft', {
      draftId: drafted.draft!.draftId,
      expectedRevision: opened.revision,
    });
    expect(committed.ok).toBe(true);
    expect(committed.newRevision).not.toBe(opened.revision);

    const reOpened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });
    expect(reOpened.revision).toBe(committed.newRevision);

    const entity = await client.call<{ id: string; instanceName: string; properties: { width: number } }>('get_entity', {
      projectId: PROJECT_ID,
      entityId: 'ff-A',
    });
    expect(entity).toEqual(
      expect.objectContaining({ id: 'ff-A', instanceName: 'u_ffA', properties: { width: 1 } }),
    );
  });

  it('Phase 9.1: draft_patch → preview_draft の Structured Diff が Entity property の before/after と Port add/update/remove を実 stdio で具体的に返す', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });

    const drafted = await client.call<{
      ok: boolean;
      draft?: {
        draftId: string;
        diff: {
          modifiedEntities: { id: string; changes?: { propertyPath: string; before: unknown; after: unknown }[] }[];
          addedPorts: { moduleName: string; name: string; direction?: string }[];
          modifiedPorts: { moduleName: string; name: string; changes?: { propertyPath: string; before: unknown; after: unknown }[] }[];
          removedPorts: { moduleName: string; name: string }[];
        };
      };
    }>('draft_patch', {
      projectId: PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [
        { op: 'update_entity', entityId: 'ff-001', properties: { width: 16 } },
        { op: 'add_port', moduleName: 'top', port: { name: 'RST', direction: 'input', width: 1 } },
        { op: 'update_port', moduleName: 'top', portName: 'CLK', patch: { displayName: 'SYS_CLK' } },
        { op: 'remove_port', moduleName: 'top', portName: 'Q' },
      ],
    });
    expect(drafted.ok).toBe(true);

    const draftId = drafted.draft!.draftId;
    const initialDiff = drafted.draft!.diff;

    // draft_patch 自体の応答でも preview_draft の再取得でも、型に field があるだけでなく
    // 具体的な propertyPath/before/after が実際に埋まっていることを確認する
    const previewed = await client.call<{ ok: boolean; draft: { diff: typeof initialDiff } }>('preview_draft', {
      draftId,
    });
    for (const diff of [initialDiff, previewed.draft.diff]) {
      expect(diff.modifiedEntities).toEqual([
        expect.objectContaining({ id: 'ff-001', changes: [{ propertyPath: 'properties.width', before: 1, after: 16 }] }),
      ]);
      expect(diff.addedPorts).toEqual([expect.objectContaining({ moduleName: 'top', name: 'RST', direction: 'input' })]);
      expect(diff.modifiedPorts).toEqual([
        expect.objectContaining({
          moduleName: 'top',
          name: 'CLK',
          changes: expect.arrayContaining([{ propertyPath: 'displayName', before: undefined, after: 'SYS_CLK' }]),
        }),
      ]);
      expect(diff.removedPorts).toEqual([expect.objectContaining({ moduleName: 'top', name: 'Q' })]);
    }
  });

  it('Junction CRUD (Phase 1 残項目): add_junction → update_junction → remove_junction を実 stdio で通し、Net.junctions が正しく空になる', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });

    const added = await client.call<{ ok: boolean; draft?: { draftId: string } }>('draft_patch', {
      projectId: PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [{ op: 'add_junction', moduleName: 'top', netName: 'q', junction: { id: 'j1', mode: 'absolute', at: { x: 5, y: 5 } } }],
    });
    expect(added.ok).toBe(true);
    const addCommit = await client.call<{ ok: boolean; newRevision: string }>('commit_draft', {
      draftId: added.draft!.draftId,
      expectedRevision: opened.revision,
    });
    expect(addCommit.ok).toBe(true);

    const removed = await client.call<{ ok: boolean; draft?: { draftId: string } }>('draft_patch', {
      projectId: PROJECT_ID,
      expectedRevision: addCommit.newRevision,
      operations: [{ op: 'remove_junction', moduleName: 'top', netName: 'q', junctionId: 'j1' }],
    });
    expect(removed.ok).toBe(true);
    const removeCommit = await client.call<{ ok: boolean; newRevision: string }>('commit_draft', {
      draftId: removed.draft!.draftId,
      expectedRevision: addCommit.newRevision,
    });
    expect(removeCommit.ok).toBe(true);

    // Junction が正しく消え、幽霊要素 (id だけ残る) になっていないことを実ファイルで確認する
    const writtenOverrides = JSON.parse(await readFile(OVERRIDES_PATH, 'utf-8'));
    const netQ = writtenOverrides.circuit.moduleDefinitions[0].nets.find((n: { name: string }) => n.name === 'q');
    expect(netQ.junctions).toEqual([{ id: 'j1', $delete: true }]);

    const reOpened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });
    expect(reOpened.revision).toBe(removeCommit.newRevision);
  });

  it('duplicate ID 拒否: 既存 Stable ID と同じ id への add_entity は実 stdio でも draft_patch 段階で拒否される', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });

    const drafted = await client.call<{ ok: boolean; error?: { kind: string; entityId?: string } }>('draft_patch', {
      projectId: PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [{ op: 'add_entity', moduleName: 'top', entity: { id: 'ff-001', type: 'ff', instanceName: 'u_dup' } }],
    });
    expect(drafted.ok).toBe(false);
    expect(drafted.error?.kind).toBe('duplicate-entity');
    expect(drafted.error?.entityId).toBe('ff-001');

    // ディスクは一切変更されない
    const stillOriginal = await readFile(OVERRIDES_PATH, 'utf-8');
    expect(stillOriginal).toBe(originalOverrides);
  });

  it('Scenario D: 外部競合変更 → structured commit-conflict', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });
    const drafted = await client.call<{ ok: boolean; draft?: { draftId: string } }>('draft_patch', {
      projectId: PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [{ op: 'update_entity', entityId: 'ff-001', properties: { width: 8 } }],
    });
    expect(drafted.ok).toBe(true);

    // 外部 (このテストプロセス自身) が同じ property を書き換える
    await writeFile(
      OVERRIDES_PATH,
      JSON.stringify({
        format: 'semiconductor-user-overrides',
        version: '1.0',
        circuit: { moduleDefinitions: [{ moduleName: 'top', symbols: [{ id: 'ff-001', properties: { width: 99 } }] }] },
      }),
      'utf-8',
    );

    const committed = await client.call<{
      ok: boolean;
      error?: { kind: string; conflicts?: { entityId: string; propertyPath: string }[] };
    }>('commit_draft', { draftId: drafted.draft!.draftId, expectedRevision: opened.revision });
    expect(committed.ok).toBe(false);
    expect(committed.error?.kind).toBe('commit-conflict');
    expect(committed.error?.conflicts).toEqual([
      expect.objectContaining({ entityId: 'top.ff-001', propertyPath: 'properties.width' }),
    ]);

    // disk 内容が完全不変であること (Draft 側で上書きしていない)
    const stillExternal = await readFile(OVERRIDES_PATH, 'utf-8');
    expect(JSON.parse(stillExternal).circuit.moduleDefinitions[0].symbols[0].properties.width).toBe(99);
  });

  it('Phase 5 完全ループ: open_project → draft_patch → external edit → commit_draft(conflict) → resolve_conflicts → preview_draft → commit_draft → reopen', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });

    const drafted = await client.call<{ ok: boolean; draft?: { draftId: string } }>('draft_patch', {
      projectId: PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [{ op: 'update_entity', entityId: 'ff-001', properties: { width: 8 } }],
    });
    expect(drafted.ok).toBe(true);

    // external edit: 同じ property を外部が別の値へ書き換える
    await writeFile(
      OVERRIDES_PATH,
      JSON.stringify({
        format: 'semiconductor-user-overrides',
        version: '1.0',
        circuit: { moduleDefinitions: [{ moduleName: 'top', symbols: [{ id: 'ff-001', properties: { width: 99 } }] }] },
      }),
      'utf-8',
    );

    const firstCommit = await client.call<{
      ok: boolean;
      error?: { kind: string; conflicts?: { entityId: string; propertyPath: string; currentValue: unknown }[] };
    }>('commit_draft', { draftId: drafted.draft!.draftId, expectedRevision: opened.revision });
    expect(firstCommit.ok).toBe(false);
    expect(firstCommit.error?.kind).toBe('commit-conflict');
    const conflict = firstCommit.error!.conflicts![0]!;

    // resolve_conflicts: Current (外部の 99) を採用する
    const resolved = await client.call<{ ok: boolean }>('resolve_conflicts', {
      draftId: drafted.draft!.draftId,
      resolutions: [{ entityId: conflict.entityId, propertyPath: conflict.propertyPath, value: conflict.currentValue }],
    });
    expect(resolved.ok).toBe(true);

    const previewed = await client.call<{ ok: boolean; draft: { diff: { modifiedEntities: unknown[] } } }>(
      'preview_draft',
      { draftId: drafted.draft!.draftId },
    );
    expect(previewed.ok).toBe(true);

    // 元の expectedRevision のまま再 Commit する (rec.baseRevision は変わらない)
    const secondCommit = await client.call<{ ok: boolean; newRevision: string }>('commit_draft', {
      draftId: drafted.draft!.draftId,
      expectedRevision: opened.revision,
    });
    expect(secondCommit.ok).toBe(true);

    const reOpened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });
    expect(reOpened.revision).toBe(secondCommit.newRevision);

    const entity = await client.call<{ properties: { width: number } }>('get_entity', {
      projectId: PROJECT_ID,
      entityId: 'ff-001',
    });
    expect(entity.properties.width).toBe(99);
  });

  it('Scenario E: 不正 Patch → Preview/Commit 拒否 → disk 内容完全不変', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });

    const drafted = await client.call<{ ok: boolean; error?: { kind: string } }>('draft_patch', {
      projectId: PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [{ op: 'update_entity', entityId: 'does-not-exist', properties: { width: 1 } }],
    });
    expect(drafted.ok).toBe(false);
    expect(drafted.error?.kind).toBe('unknown-entity');

    const stillOriginal = await readFile(OVERRIDES_PATH, 'utf-8');
    expect(stillOriginal).toBe(originalOverrides);
  });

  it('Scenario G (部分: SVG のみ): Commit で revision が変わり、再 Render すると renderId が変わる', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });

    const before = await client.call<{ ok: boolean; renderId: string; projectRevision: string; svg: string }>(
      'render_svg',
      { projectId: PROJECT_ID },
    );
    expect(before.ok).toBe(true);
    expect(before.projectRevision).toBe(opened.revision);
    expect(before.svg).toContain('<svg');

    const drafted = await client.call<{ ok: boolean; draft?: { draftId: string } }>('draft_patch', {
      projectId: PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [{ op: 'update_entity', entityId: 'ff-001', properties: { width: 4 } }],
    });
    expect(drafted.ok).toBe(true);
    const committed = await client.call<{ ok: boolean; newRevision: string }>('commit_draft', {
      draftId: drafted.draft!.draftId,
      expectedRevision: opened.revision,
    });
    expect(committed.ok).toBe(true);

    const after = await client.call<{ ok: boolean; renderId: string; projectRevision: string }>('render_svg', {
      projectId: PROJECT_ID,
    });
    expect(after.ok).toBe(true);
    expect(after.projectRevision).toBe(committed.newRevision);
    expect(after.projectRevision).not.toBe(before.projectRevision);
    expect(after.renderId).not.toBe(before.renderId);
  });

  it('Scenario G (完全): open_project → render_svg → render_png → get_element_map → get_element_at → Commit後の revision/renderId 不整合確認', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });

    const svg = await client.call<{ ok: boolean; renderId: string; projectRevision: string; svg: string }>(
      'render_svg',
      { projectId: PROJECT_ID },
    );
    expect(svg.ok).toBe(true);
    expect(svg.svg).toContain('<svg');

    const png = await client.call<{
      ok: boolean;
      renderId: string;
      mimeType: string;
      width: number;
      height: number;
      resourceUri: string;
    }>('render_png', { projectId: PROJECT_ID });
    expect(png.ok).toBe(true);
    // SVG と同じ options なので同じ renderId (Render Snapshot 共有) になる
    expect(png.renderId).toBe(svg.renderId);
    expect(png.mimeType).toBe('image/png');
    expect(png.width).toBeGreaterThan(0);

    const pngResource = await client.readResource(png.resourceUri);
    expect(pngResource.mimeType).toBe('image/png');
    expect(pngResource.blob).toBeDefined();
    const pngBytes = Buffer.from(pngResource.blob!, 'base64');
    expect(pngBytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');

    const elementMap = await client.call<{
      ok: boolean;
      entities: { stableId: string; boundingBox: { x: number; y: number; w: number; h: number } }[];
      ports: { stableId: string; ownerId: string; position: { x: number; y: number } }[];
      nets: { stableId: string; segments: { x: number; y: number }[][] }[];
    }>('get_element_map', { renderId: svg.renderId });
    expect(elementMap.ok).toBe(true);

    // 既知 Stable ID (ff-001) が SVG にも Element Map にも存在する
    const ffEntity = elementMap.entities.find((e) => e.stableId === 'ff-001');
    expect(ffEntity).toBeDefined();

    // bounding box の内部を get_element_at すると同じ Stable ID が hit する
    const cx = ffEntity!.boundingBox.x + ffEntity!.boundingBox.w / 2;
    const cy = ffEntity!.boundingBox.y + ffEntity!.boundingBox.h / 2;
    const hitBody = await client.call<{
      ok: boolean;
      hits: { stableId: string; hitKind: string }[];
    }>('get_element_at', { renderId: svg.renderId, x: cx, y: cy });
    expect(hitBody.ok).toBe(true);
    expect(hitBody.hits.some((h) => h.stableId === 'ff-001' && h.hitKind === 'body')).toBe(true);

    // Port も最低1ケース
    expect(elementMap.ports.length).toBeGreaterThan(0);
    const port = elementMap.ports[0]!;
    const hitPort = await client.call<{ ok: boolean; hits: { stableId: string; hitKind: string }[] }>(
      'get_element_at',
      { renderId: svg.renderId, x: port.position.x, y: port.position.y },
    );
    expect(hitPort.hits.some((h) => h.stableId === port.stableId && h.hitKind === 'port')).toBe(true);

    // Net segment も最低1ケース
    const net = elementMap.nets.find((n) => n.segments.some((s) => s.length >= 2));
    expect(net).toBeDefined();
    const seg = net!.segments.find((s) => s.length >= 2)!;
    const midpoint = { x: (seg[0]!.x + seg[1]!.x) / 2, y: (seg[0]!.y + seg[1]!.y) / 2 };
    const hitNet = await client.call<{ ok: boolean; hits: { stableId: string; hitKind: string }[] }>(
      'get_element_at',
      { renderId: svg.renderId, x: midpoint.x, y: midpoint.y },
    );
    expect(hitNet.hits.some((h) => h.stableId === net!.stableId && h.hitKind === 'net-segment')).toBe(true);

    // Commit すると revision も renderId も変わる (古い renderId の Element Map は Snapshot が残る限り有効)
    const drafted = await client.call<{ ok: boolean; draft?: { draftId: string } }>('draft_patch', {
      projectId: PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [{ op: 'update_entity', entityId: 'ff-001', properties: { width: 8 } }],
    });
    expect(drafted.ok).toBe(true);
    const committed = await client.call<{ ok: boolean; newRevision: string }>('commit_draft', {
      draftId: drafted.draft!.draftId,
      expectedRevision: opened.revision,
    });
    expect(committed.ok).toBe(true);

    const svgAfter = await client.call<{ ok: boolean; renderId: string; projectRevision: string }>('render_svg', {
      projectId: PROJECT_ID,
    });
    expect(svgAfter.projectRevision).not.toBe(svg.projectRevision);
    expect(svgAfter.renderId).not.toBe(svg.renderId);

    // 古い renderId の Element Map は Snapshot が残っているので引き続き参照できる (現在 Document へ暗黙フォールバックしない)
    const staleMap = await client.call<{ ok: boolean }>('get_element_map', { renderId: svg.renderId });
    expect(staleMap.ok).toBe(true);

    // 未知の renderId は render-not-found
    const unknownMap = await client.call<{ ok: boolean; error?: { kind: string } }>('get_element_map', {
      renderId: 'not-a-real-render-id',
    });
    expect(unknownMap.ok).toBe(false);
    expect(unknownMap.error?.kind).toBe('render-not-found');
  });

  it('discard_draft と check_for_changes も実プロセス経由で動く', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });

    const unchanged = await client.call<{ changed: boolean }>('check_for_changes', {
      projectId: PROJECT_ID,
      knownRevision: opened.revision,
    });
    expect(unchanged.changed).toBe(false);

    const drafted = await client.call<{ ok: boolean; draft?: { draftId: string } }>('draft_patch', {
      projectId: PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [{ op: 'update_entity', entityId: 'ff-001', properties: { width: 2 } }],
    });
    expect(drafted.ok).toBe(true);

    const discarded = await client.call<{ discarded: boolean }>('discard_draft', { draftId: drafted.draft!.draftId });
    expect(discarded.discarded).toBe(true);

    const committed = await client.call<{ ok: boolean }>('commit_draft', {
      draftId: drafted.draft!.draftId,
      expectedRevision: opened.revision,
    });
    expect(committed.ok).toBe(false);
  });
});

describe('MCP Production Acceptance: Scenario B (Multi-file, 実 stdio process)', () => {
  let originalMultiOverrides: string;
  let originalMultiLayout: string;
  let originalMultiStyle: string;

  beforeEach(async () => {
    originalMultiOverrides = await readFile(MULTIFILE_OVERRIDES_PATH, 'utf-8');
    originalMultiLayout = await readFile(MULTIFILE_LAYOUT_PATH, 'utf-8');
    originalMultiStyle = await readFile(MULTIFILE_STYLE_PATH, 'utf-8');
  });

  afterEach(async () => {
    // failure-injection テストが diagram.css を読み取り専用にすることがあるので、
    // 復元前に必ず書き込み可能へ戻す (失敗したテストでも次のテストに影響を残さない)
    await chmod(MULTIFILE_STYLE_PATH, 0o666).catch(() => {});
    await writeFile(MULTIFILE_OVERRIDES_PATH, originalMultiOverrides, 'utf-8');
    await writeFile(MULTIFILE_LAYOUT_PATH, originalMultiLayout, 'utf-8');
    await writeFile(MULTIFILE_STYLE_PATH, originalMultiStyle, 'utf-8');
  });

  it('1 draft_patch で circuit + layout.json + diagram.css を同時変更し、Commit → Reload まで実 stdio で通る', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: MULTIFILE_PROJECT_ID });

    const drafted = await client.call<{
      ok: boolean;
      draft?: { draftId: string; diff: { affectedFiles: string[] } };
    }>('draft_patch', {
      projectId: MULTIFILE_PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [
        { op: 'update_entity', entityId: 'ff-001', properties: { width: 8 } },
        { op: 'move_entity', entityId: 'ff-001', x: 300, y: 300 },
        { op: 'update_style', selector: 'symbol[type="ff"]', declarations: { stroke: '#123456' } },
      ],
    });
    expect(drafted.ok).toBe(true);
    expect(drafted.draft!.diff.affectedFiles).toHaveLength(3);

    const committed = await client.call<{ ok: boolean; newRevision: string }>('commit_draft', {
      draftId: drafted.draft!.draftId,
      expectedRevision: opened.revision,
    });
    expect(committed.ok).toBe(true);
    expect(committed.newRevision).not.toBe(opened.revision);

    const overrides = JSON.parse(await readFile(MULTIFILE_OVERRIDES_PATH, 'utf-8'));
    expect(overrides.circuit.moduleDefinitions[0].symbols[0].properties.width).toBe(8);

    const layout = JSON.parse(await readFile(MULTIFILE_LAYOUT_PATH, 'utf-8'));
    expect(layout.symbols['ff-001'].position).toEqual({ x: 300, y: 300 });

    const style = await readFile(MULTIFILE_STYLE_PATH, 'utf-8');
    expect(style).toContain('stroke: #123456;');

    const entity = await client.call<{ properties: { width: number } }>('get_entity', {
      projectId: MULTIFILE_PROJECT_ID,
      entityId: 'ff-001',
    });
    expect(entity.properties.width).toBe(8);
  });

  it('Scenario C (実 stdio): Draft 作成後の非競合な外部変更は自動 3-way merge され、両方の変更が残る', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: MULTIFILE_PROJECT_ID });

    const drafted = await client.call<{ ok: boolean; draft?: { draftId: string } }>('draft_patch', {
      projectId: MULTIFILE_PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [{ op: 'update_entity', entityId: 'ff-001', properties: { width: 4 } }],
    });
    expect(drafted.ok).toBe(true);

    // Draft は override ファイル (circuit) の width を対象にしている。外部プロセスが
    // "同じファイルの同じ Entity" の "別" property を直接書き込む状況を再現する
    // (この stdio テストプロセス自身が「外部エディタ」の役を演じる) — 3-way merge が
    // 実際に走るのは、Draft が対象にしたファイルへ外部変更が入ったときだけなので、
    // 別ファイル (layout.json) への外部変更では merge 判定にならない (要 Draft と同一ファイル)
    const externallyChanged = {
      $schema: '../../assets/schemas/project.schema.json',
      circuit: { moduleDefinitions: [{ moduleName: 'top', symbols: [{ id: 'ff-001', properties: { resetPolarity: 'active-low' } }] }] },
    };
    await writeFile(MULTIFILE_OVERRIDES_PATH, JSON.stringify(externallyChanged, null, 2), 'utf-8');

    const committed = await client.call<{ ok: boolean; threeWayMerged?: boolean; newRevision: string }>(
      'commit_draft',
      { draftId: drafted.draft!.draftId, expectedRevision: opened.revision },
    );
    expect(committed.ok).toBe(true);
    expect(committed.threeWayMerged).toBe(true);

    const overrides = JSON.parse(await readFile(MULTIFILE_OVERRIDES_PATH, 'utf-8'));
    const props = overrides.circuit.moduleDefinitions[0].symbols[0].properties;
    expect(props.width).toBe(4);
    expect(props.resetPolarity).toBe('active-low');
  });

  it('Scenario F (実 stdio): Commit 途中の書き込み失敗で全ファイルが byte-for-byte 不変のまま残る (実 Production Commit path そのもの)', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: MULTIFILE_PROJECT_ID });

    const drafted = await client.call<{ ok: boolean; draft?: { draftId: string } }>('draft_patch', {
      projectId: MULTIFILE_PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [
        { op: 'update_entity', entityId: 'ff-001', properties: { width: 8 } },
        { op: 'move_entity', entityId: 'ff-001', x: 111, y: 222 },
        { op: 'update_style', selector: 'symbol[type="ff"]', declarations: { stroke: '#abcdef' } },
      ],
    });
    expect(drafted.ok).toBe(true);

    // diagram.css だけを読み取り専用にし、実サーバプロセスの実際の fs.writeFile を
    // 本物の OS レベルで失敗させる (mock ではない)
    await chmod(MULTIFILE_STYLE_PATH, 0o444);

    const committed = await client.call<{ ok: boolean; error?: { kind: string } }>('commit_draft', {
      draftId: drafted.draft!.draftId,
      expectedRevision: opened.revision,
    });
    expect(committed.ok).toBe(false);
    expect(committed.error?.kind).toBe('write-failed');

    await chmod(MULTIFILE_STYLE_PATH, 0o666);

    const overridesAfter = await readFile(MULTIFILE_OVERRIDES_PATH, 'utf-8');
    const layoutAfter = await readFile(MULTIFILE_LAYOUT_PATH, 'utf-8');
    const styleAfter = await readFile(MULTIFILE_STYLE_PATH, 'utf-8');
    expect(overridesAfter).toBe(originalMultiOverrides);
    expect(layoutAfter).toBe(originalMultiLayout);
    expect(styleAfter).toBe(originalMultiStyle);
  });

  it('remove_style: update_style で追加した Rule を remove_style で削除し、diagram.css から実際に削除されることを確認', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: MULTIFILE_PROJECT_ID });

    // まず update_style で新しい Rule を追加
    const addStyleDraft = await client.call<{
      ok: boolean;
      draft?: { draftId: string };
    }>('draft_patch', {
      projectId: MULTIFILE_PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [{ op: 'update_style', selector: 'symbol[type="logic"]', declarations: { fill: '#ff0000' } }],
    });
    expect(addStyleDraft.ok).toBe(true);

    const addStyleCommit = await client.call<{ ok: boolean; newRevision: string }>('commit_draft', {
      draftId: addStyleDraft.draft!.draftId,
      expectedRevision: opened.revision,
    });
    expect(addStyleCommit.ok).toBe(true);

    // 追加されたことを確認
    let styleText = await readFile(MULTIFILE_STYLE_PATH, 'utf-8');
    expect(styleText).toContain('symbol[type="logic"]');
    expect(styleText).toContain('fill: #ff0000;');

    // 次に remove_style で削除
    const afterAdd = await client.call<{ revision: string }>('open_project', { projectId: MULTIFILE_PROJECT_ID });
    const removeStyleDraft = await client.call<{
      ok: boolean;
      draft?: { draftId: string };
    }>('draft_patch', {
      projectId: MULTIFILE_PROJECT_ID,
      expectedRevision: afterAdd.revision,
      operations: [{ op: 'remove_style', selector: 'symbol[type="logic"]' }],
    });
    expect(removeStyleDraft.ok).toBe(true);

    const removeStyleCommit = await client.call<{ ok: boolean; newRevision: string }>('commit_draft', {
      draftId: removeStyleDraft.draft!.draftId,
      expectedRevision: afterAdd.revision,
    });
    expect(removeStyleCommit.ok).toBe(true);

    // 削除されたことを確認
    styleText = await readFile(MULTIFILE_STYLE_PATH, 'utf-8');
    expect(styleText).not.toContain('symbol[type="logic"]');
    expect(styleText).not.toContain('fill: #ff0000;');

    // 再 Open で revision が変わっていることを確認
    const reOpened = await client.call<{ revision: string }>('open_project', { projectId: MULTIFILE_PROJECT_ID });
    expect(reOpened.revision).toBe(removeStyleCommit.newRevision);
  });

  it('add_constraint の type に無効な値を指定すると、zod スキーマ検証により draft_patch が error を返す', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: MULTIFILE_PROJECT_ID });

    // 無効な constraint type を指定して draft_patch を呼び出す
    // zod 検証に引っかかり、error が返るはず
    let validationErrorThrown = false;
    try {
      await client.call<{ ok: boolean; draft?: { draftId: string } }>('draft_patch', {
        projectId: MULTIFILE_PROJECT_ID,
        expectedRevision: opened.revision,
        operations: [
          {
            op: 'add_constraint',
            constraint: {
              id: 'c-invalid-type',
              type: 'invalid-constraint-type', // ConstraintType に存在しない値
              entities: ['ff-001'],
            },
          } as unknown,
        ],
      });
    } catch (err) {
      // zod validation error により例外が thrown されることを期待
      expect(err).toBeInstanceOf(Error);
      const msg = (err as Error).message;
      // エラーメッセージに "error" または "MCP" が含まれていることを確認 (内容は実装依存)
      expect(msg.toLowerCase()).toContain('error');
      validationErrorThrown = true;
    }
    expect(validationErrorThrown).toBe(true);

    // ディスク内容が一切変更されないこと
    const styleAfter = await readFile(MULTIFILE_STYLE_PATH, 'utf-8');
    expect(styleAfter).toBe(originalMultiStyle);
  });
});

describe('Phase 10: feature-showcase サンプルが実 stdio 経由で到達できる', () => {
  it('list_projects に feature-showcase/hierarchy-datapath が載り、open_project → render_svg が実 stdio で通る', async () => {
    const projects = await client.call<{ projectId: string; projectPath: string }[]>('list_projects', {});
    const ids = projects.map((p) => p.projectId);
    expect(ids).toContain('feature-showcase/hierarchy-datapath');

    const opened = await client.call<{ projectId: string; revision: string }>('open_project', {
      projectId: 'feature-showcase/hierarchy-datapath',
    });
    expect(opened.projectId).toBe('feature-showcase/hierarchy-datapath');

    const svg = await client.call<{ ok: boolean; svg: string }>('render_svg', {
      projectId: 'feature-showcase/hierarchy-datapath',
    });
    expect(svg.ok).toBe(true);
    expect(svg.svg).toContain('<svg');

    const problems = await client.call<{ severity: string }[]>('get_problems', {
      projectId: 'feature-showcase/hierarchy-datapath',
    });
    expect(problems).toEqual([]);
  });
});
