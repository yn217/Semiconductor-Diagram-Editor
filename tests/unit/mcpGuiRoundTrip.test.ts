/**
 * Phase 11 §11.7 / S3・S4: GUI ⇄ MCP Style Round Trip (実 stdio MCP process + 実
 * documentStore、同じ v2 project directory を両方が読み書きする)。
 *
 * これまでの GUI 側検証 (`documentStoreWorkspace.test.ts`) は documentStore のみ、
 * MCP 側検証 (`mcpProductionAcceptance.test.ts` 等) は MCP のみだった。ここでは
 * 「GUIとMCPが同じStyleモデルを共有している」という Phase 11 の核心命題そのものを、
 * 実際に両方を同じディレクトリに対して動かして検証する:
 *
 *   MCP update_style → preview → commit → (別プロセス) GUI openWorkspace → 同じ fill
 *   GUI updateStyleAt → saveToDirectory → (別プロセス相当) MCP open_project → render_svg → 同じ fill
 *
 * fixture は他テストと競合しないよう専用の `examples/_mcp-gui-roundtrip-test/` を使う
 * (vite.config.ts の `fileParallelism: false` によりテストファイル単位では直列実行される
 * ため、同一ファイル内での使い回しは安全)。
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface, type Interface } from 'node:readline';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createNodeWorkspace } from '../../packages/mcp-server/src/nodeWorkspace';
import { useDocumentStore } from '../../src/state/documentStore';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';

registerBuiltinSymbols();

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SERVER_DIR = path.join(ROOT, 'packages/mcp-server');
const TSX_BIN = path.join(SERVER_DIR, 'node_modules/.bin/tsx.cmd');
const FIXTURE_DIR = path.join(ROOT, 'examples/_mcp-gui-roundtrip-test');
const PROJECT_ID = '_mcp-gui-roundtrip-test';

const PROJECT_JSON = JSON.stringify(
  {
    format: 'semiconductor-diagram-project',
    version: '2.0',
    topModule: 'cpu_core',
    circuits: ['./circuit.json'],
    stylesheets: ['./diagram.css'],
    layout: './layout.json',
  },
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
        symbols: [
          { id: 'ff-001', type: 'ff', variant: 'dffr', instanceName: 'u_pipe_ff', properties: { width: 32 } },
        ],
        nets: [{ name: 'clk', endpoints: ['$self.CLK', 'u_pipe_ff.CLK'] }],
      },
    ],
  },
  null,
  2,
);
const DIAGRAM_CSS = 'symbol[type="ff"] {\n  fill: #333333;\n}\n';
const LAYOUT_JSON = JSON.stringify(
  { format: 'semiconductor-layout', version: '2.0', id: 'roundtrip', symbols: {} },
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
      clientInfo: { name: 'roundtrip-test', version: '0' },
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

beforeEach(async () => {
  await resetFixture();
  useDocumentStore.setState({
    layers: { project: undefined, circuit: undefined, drawingDefaults: undefined, overrides: { format: 'semiconductor-user-overrides', version: '1.0' } },
    loaded: undefined,
    lastValid: undefined,
    transient: {},
    history: { past: [], future: [] },
    lastAction: undefined,
    isV2: false,
    projectPath: undefined,
    baseRead: undefined,
    workspace: undefined,
    layoutFilePath: undefined,
    styleFilePath: undefined,
    fileOverlay: {},
    readPaths: [],
    openedRevision: undefined,
    saveError: undefined,
  });
  useDocumentStore.getState().setPortProvider(createPortProvider(DEFAULT_SYMBOL_STYLE));
});

describe('GUI ⇄ MCP Style Round Trip (実 stdio MCP + 実 documentStore、同じ v2 project directory)', () => {
  it('S3: MCP update_style → preview → commit → GUI openWorkspace で同じ fill が見える', async () => {
    const opened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });
    const drafted = await client.call<{ ok: boolean; draft: { draftId: string } }>('draft_patch', {
      projectId: PROJECT_ID,
      expectedRevision: opened.revision,
      operations: [
        { op: 'update_style', selector: 'symbol[type="ff"]', declarations: { fill: '#00ff99' } },
      ],
    });
    expect(drafted.ok).toBe(true);
    const previewed = await client.call<{ ok: boolean }>('preview_draft', { draftId: drafted.draft.draftId });
    expect(previewed.ok).toBe(true);
    const committed = await client.call<{ ok: boolean }>('commit_draft', {
      draftId: drafted.draft.draftId,
      expectedRevision: opened.revision,
    });
    expect(committed.ok).toBe(true);

    // GUI 側 (documentStore) が MCP がコミットした後の実ファイルを開く
    const ws = createNodeWorkspace(FIXTURE_DIR);
    await useDocumentStore.getState().openWorkspace(ws, 'project.json');
    const symbols = useDocumentStore.getState().loaded?.resolved.drawing.symbols as
      | { fills?: Record<string, string> }
      | undefined;
    expect(symbols?.fills?.sequential).toBe('#00ff99');
  });

  it('S4: GUI updateStyleAt → saveToDirectory → MCP open_project/render_svg が同じ fill を反映する', async () => {
    const ws = createNodeWorkspace(FIXTURE_DIR);
    await useDocumentStore.getState().openWorkspace(ws, 'project.json');
    await useDocumentStore.getState().updateStyleAt('Fill 変更', [
      { selector: 'symbol[type="ff"]', declarations: { fill: '#ff00cc' } },
    ]);
    const saveResult = await useDocumentStore.getState().saveToDirectory();
    expect(saveResult.ok).toBe(true);

    // MCP 側 (別プロセス相当) が同じディレクトリを fresh に開き直す。
    // projectStore.openProject はキャッシュしない実装なので、GUI が書いた直後の内容を読む
    const opened = await client.call<{ revision: string }>('open_project', { projectId: PROJECT_ID });
    expect(opened.revision).toBeDefined();

    const svg = await client.call<{ ok: boolean; renderId: string; svg: string }>('render_svg', {
      projectId: PROJECT_ID,
    });
    expect(svg.ok).toBe(true);
    // GUI が保存した fill (#ff00cc) が、MCP が同じディレクトリを開き直してレンダリングした
    // 実際の SVG 出力に反映されていることを直接確認する (GUI/MCP が別々の Style
    // Serializer/Renderer を持っていたら、ここは一致しない)
    expect(svg.svg).toContain('#ff00cc');

    const problems = await client.call<{ severity: string }[]>('get_problems', {
      projectId: PROJECT_ID,
      severity: 'error',
    });
    expect(problems).toHaveLength(0);
  });
});
