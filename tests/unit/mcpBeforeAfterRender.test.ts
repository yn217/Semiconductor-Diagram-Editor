/**
 * Phase 12 (Before/After Render, Vision Integration の前提基盤): 実 stdio MCP process で
 * `render_draft_svg` が Draft の Preview 状態 (commit 前) を正しくレンダリングし、
 * `render_svg` (commit 前 = Before) と異なることを検証する。commit すると
 * `render_svg` (After) が Draft Preview と同じ内容になることも確認する —
 * これが「Vision で画像を見て編集提案 → Draft → Preview (Before/After) → Commit」
 * という closed loop のうち、画像を実際に生成する部分の Production 証拠になる。
 *
 * fixture は他テストと競合しないよう専用の `examples/_mcp-before-after-test/` を使う
 * (vite.config.ts の `fileParallelism: false` によりファイル単位で直列実行される)。
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface, type Interface } from 'node:readline';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SERVER_DIR = path.join(ROOT, 'packages/mcp-server');
const TSX_BIN = path.join(SERVER_DIR, 'node_modules/.bin/tsx.cmd');
const FIXTURE_DIR = path.join(ROOT, 'examples/_mcp-before-after-test');
const PROJECT_ID = '_mcp-before-after-test';

const PROJECT_JSON = JSON.stringify(
  {
    format: 'semiconductor-diagram-project',
    version: '2.0',
    topModule: 'cpu_core',
    circuits: ['./circuit.json'],
    stylesheets: ['./diagram.css'],
    layout: './layout.json',
    drawing: { overrides: ['./user-overrides.json'] },
  },
  null,
  2,
);
const USER_OVERRIDES_JSON = JSON.stringify(
  { format: 'semiconductor-user-overrides', version: '1.0' },
  null,
  2,
);
const CIRCUIT_JSON = JSON.stringify(
  {
    format: 'semiconductor-circuit',
    version: '2.0',
    topModule: 'cpu_core',
    moduleDefinitions: [
      {
        moduleName: 'cpu_core',
        ports: [{ name: 'CLK', direction: 'input', width: 1, role: 'clock' }],
        symbols: [{ id: 'ff-001', type: 'ff', variant: 'dffr', instanceName: 'u_ff', properties: { width: 8 } }],
        nets: [{ name: 'clk', endpoints: ['$self.CLK', 'u_ff.CLK'] }],
      },
    ],
  },
  null,
  2,
);
const DIAGRAM_CSS = 'symbol[type="ff"] {\n  fill: #333333;\n}\n';
const LAYOUT_JSON = JSON.stringify(
  { format: 'semiconductor-layout', version: '2.0', id: 'before-after', symbols: {} },
  null,
  2,
);

async function resetFixture(): Promise<void> {
  await rm(FIXTURE_DIR, { recursive: true, force: true });
  await mkdir(FIXTURE_DIR, { recursive: true });
  await writeFile(path.join(FIXTURE_DIR, 'project.json'), PROJECT_JSON, 'utf-8');
  await writeFile(path.join(FIXTURE_DIR, 'circuit.json'), CIRCUIT_JSON, 'utf-8');
  await writeFile(path.join(FIXTURE_DIR, 'diagram.css'), DIAGRAM_CSS, 'utf-8');
  await writeFile(path.join(FIXTURE_DIR, 'layout.json'), LAYOUT_JSON, 'utf-8');
  await writeFile(path.join(FIXTURE_DIR, 'user-overrides.json'), USER_OVERRIDES_JSON, 'utf-8');
}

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
      clientInfo: { name: 'before-after-test', version: '0' },
    });
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  }

  async call<T = Record<string, unknown>>(name: string, args: Record<string, unknown>): Promise<T> {
    const res = await this.send('tools/call', { name, arguments: args });
    if (res.error) throw new Error(`JSON-RPC error calling ${name}: ${res.error.message}`);
    const text = res.result?.content?.[0]?.text;
    if (text === undefined) throw new Error(`no content text for ${name}: ${JSON.stringify(res)}`);
    return JSON.parse(text) as T;
  }

  dispose(): void {
    this.rl.close();
    this.child.stdin.end();
    this.child.kill();
  }
}

let client: McpClient;

beforeAll(async () => {
  client = new McpClient();
  await client.initialize();
});

afterAll(async () => {
  client.dispose();
  await rm(FIXTURE_DIR, { recursive: true, force: true });
});

beforeEach(resetFixture);

describe('render_draft_svg / render_draft_png (実 stdio MCP): Before/After Render', () => {
  it('Before (render_svg) と After (render_draft_svg) が異なり、commit 後の render_svg が After と一致する', async () => {
    const before = await client.call<{ ok: boolean; svg: string; renderId: string }>('render_svg', {
      projectId: PROJECT_ID,
    });
    expect(before.ok).toBe(true);
    expect(before.svg).toContain('#333333');
    expect(before.svg).not.toContain('#ff6600');

    const opened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });
    const drafted = await client.call<{ ok: boolean; draft: { draftId: string } }>('draft_patch', {
      projectId: PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [{ op: 'update_style', selector: 'symbol[type="ff"]', declarations: { fill: '#ff6600' } }],
    });
    expect(drafted.ok).toBe(true);

    const after = await client.call<{ ok: boolean; svg: string; renderId: string; draftId: string }>(
      'render_draft_svg',
      { draftId: drafted.draft.draftId },
    );
    expect(after.ok).toBe(true);
    expect(after.svg).toContain('#ff6600');
    // Before/After は別の renderId (内容が違うので当然)。commit していないので実ファイルは無傷
    expect(after.renderId).not.toBe(before.renderId);

    // Preview 状態の Element Map も (通常の render と同じく) renderId 経由で検査できる
    const elementMap = await client.call<{ ok: boolean; entities: { stableId: string }[] }>('get_element_map', {
      renderId: after.renderId,
    });
    expect(elementMap.ok).toBe(true);
    expect(elementMap.entities.some((e) => e.stableId === 'ff-001')).toBe(true);

    // まだ commit していないので、実ファイルに対する render_svg は Before のまま
    const stillBefore = await client.call<{ svg: string }>('render_svg', { projectId: PROJECT_ID });
    expect(stillBefore.svg).toContain('#333333');
    expect(stillBefore.svg).not.toContain('#ff6600');

    const committed = await client.call<{ ok: boolean }>('commit_draft', {
      draftId: drafted.draft.draftId,
      expectedRevision: opened.revision,
    });
    expect(committed.ok).toBe(true);

    const afterCommit = await client.call<{ svg: string }>('render_svg', { projectId: PROJECT_ID });
    expect(afterCommit.svg).toContain('#ff6600');
  });

  it('存在しない draftId は render-not-found を返す (現在の Document へ暗黙にフォールバックしない)', async () => {
    const result = await client.call<{ ok: boolean; error?: { kind: string } }>('render_draft_svg', {
      draftId: 'no-such-draft',
    });
    expect(result.ok).toBe(false);
    expect(result.error?.kind).toBe('not-found');
  });
});

describe('update_net_route (実 stdio MCP): Route/Bend/Via 直接編集の実体', () => {
  it('draft_patch → preview → commit で layout.json の nets[name].waypoints へ実際に書き込まれる', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });
    const drafted = await client.call<{
      ok: boolean;
      draft: { draftId: string; diff: { affectedFiles: string[]; layoutChanges: unknown[] } };
    }>('draft_patch', {
      projectId: PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [
        { op: 'update_net_route', moduleName: 'cpu_core', netName: 'clk', waypoints: [{ x: 100, y: 50 }, { x: 100, y: 150 }] },
      ],
    });
    expect(drafted.ok).toBe(true);
    expect(drafted.draft.diff.affectedFiles.some((f) => f.endsWith('layout.json'))).toBe(true);

    const committed = await client.call<{ ok: boolean }>('commit_draft', {
      draftId: drafted.draft.draftId,
      expectedRevision: opened.revision,
    });
    expect(committed.ok).toBe(true);

    const onDisk = JSON.parse(await readFile(path.join(FIXTURE_DIR, 'layout.json'), 'utf-8'));
    expect(onDisk.nets.clk.waypoints).toEqual([{ x: 100, y: 50 }, { x: 100, y: 150 }]);
  });
});

/**
 * MCP-Write Deferred Scope 再監査: 「Concept Diagram generator data への Patch」。
 *
 * `assets/schemas/concept-diagram.schema.json` (regions[]/prefixNetworks[]/legend という
 * 別ドキュメント形式) にはこの schema を読む Loader/Renderer が実装に無く (feature-showcase
 * の concept-prefix/symbol-catalog サンプルが Phase 10 でこの理由により通常の circuit.json
 * 形式へ書き直された、docs/MCP_WRITE_IMPLEMENTATION_PLAN.md 記載のとおり)、そちらへの
 * Patch は今も対象外のまま — スキーマは存在するが Runtime が一度も読まない Orphan で、
 * そこへ書き込み API を足しても何も反映されない。
 *
 * 一方、Concept 詳細度で実際に表示される内容 (region = 表示専用の枠、structural.ts の
 * `regionDef()`) は普通の circuit.json Symbol (`type: "region"`) であり、既存の
 * generic add_entity/update_entity/remove_entity で最初から Patch できる —
 * 新しい Patch operation は不要。ここではそれを実際に stdio 経由で証明する。
 */
describe('Concept Diagram content (region symbol) via generic add_entity (実 stdio MCP)', () => {
  it('add_entity(type: "region") で Concept 表示用の領域を追加でき、render_svg に反映される', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });
    const drafted = await client.call<{ ok: boolean; error?: unknown; draft: { draftId: string } }>('draft_patch', {
      projectId: PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [
        {
          op: 'add_entity',
          moduleName: 'cpu_core',
          entity: {
            id: 'region-datapath',
            type: 'region',
            instanceName: 'r_datapath',
            properties: { width: 300, height: 200, label: 'Datapath', color: '#2563eb' },
          },
        },
      ],
    });
    expect(drafted.ok).toBe(true);

    const committed = await client.call<{ ok: boolean }>('commit_draft', {
      draftId: drafted.draft.draftId,
      expectedRevision: opened.revision,
    });
    expect(committed.ok).toBe(true);

    const entity = await client.call<{ id: string; type: string; properties: { label: string } }>('get_entity', {
      projectId: PROJECT_ID,
      entityId: 'region-datapath',
    });
    expect(entity).toEqual(expect.objectContaining({ id: 'region-datapath', type: 'region' }));

    const svg = await client.call<{ ok: boolean; svg: string }>('render_svg', { projectId: PROJECT_ID });
    expect(svg.ok).toBe(true);
    expect(svg.svg).toContain('Datapath');
  });

  /**
   * concept-diagram.schema.json の `prefixNetworks[]` が指す実体も、既存の
   * `generated-circuit` Symbol (`generate.ts` の `expandGeneratedCircuit`/`prefixNetwork`、
   * kogge-stone/brent-kung/sklansky 対応済み) であり、これも add_entity で最初から
   * Patch できる。concept-diagram.schema.json という別ドキュメント形式が無くても、
   * regions・prefix networks どちらも「新しい Loader が要る未実装機能」ではない。
   */
  it('add_entity(type: "generated-circuit", generator: "kogge-stone") で Prefix Network を追加できる', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });
    const drafted = await client.call<{ ok: boolean; draft: { draftId: string } }>('draft_patch', {
      projectId: PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [
        {
          op: 'add_entity',
          moduleName: 'cpu_core',
          entity: {
            id: 'ks-adder',
            type: 'generated-circuit',
            instanceName: 'u_ks',
            properties: { generator: 'kogge-stone', width: 8 },
          },
        },
      ],
    });
    expect(drafted.ok).toBe(true);

    const committed = await client.call<{ ok: boolean }>('commit_draft', {
      draftId: drafted.draft.draftId,
      expectedRevision: opened.revision,
    });
    expect(committed.ok).toBe(true);

    // 展開された prefix network の内部ノードが Module に実際に存在する
    // (id は generate.ts の命名規則 `${parent.id}__${prefix}${stage}_${bit}`)
    const module = await client.call<{ moduleName: string; symbols: number }>('get_module', {
      projectId: PROJECT_ID,
      moduleName: 'cpu_core',
    });
    expect(module.symbols).toBeGreaterThan(1); // 元の ff-001 + prefix network 展開ノード群

    const svg = await client.call<{ ok: boolean }>('render_svg', { projectId: PROJECT_ID });
    expect(svg.ok).toBe(true);
  });
});
