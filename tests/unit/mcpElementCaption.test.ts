/**
 * Vision Integration の欠けていたピース: Caption/Alt-Text 生成 (get_element_caption/
 * get_render_captions) を実 stdio MCP process で検証する。画像解析・AI Vision を一切使わず、
 * RenderSnapshot が既に持つ `layout.flat` (Element Map と同じデータソース) から決定的に
 * テキストを組み立てるだけであることを、実際のツール呼び出し経由で確認する。
 *
 * fixture は他テストと競合しないよう専用の `examples/_mcp-caption-test/` を使う
 * (vite.config.ts の `fileParallelism: false` によりファイル単位で直列実行される)。
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface, type Interface } from 'node:readline';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SERVER_DIR = path.join(ROOT, 'packages/mcp-server');
const TSX_BIN = path.join(SERVER_DIR, 'node_modules/.bin/tsx.cmd');
const FIXTURE_DIR = path.join(ROOT, 'examples/_mcp-caption-test');
const PROJECT_ID = '_mcp-caption-test';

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
        symbols: [
          { id: 'u_pipe_ff', type: 'ff', variant: 'dffr', instanceName: 'u_pipe_ff', properties: { width: 8 } },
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
  { format: 'semiconductor-layout', version: '2.0', id: 'caption-test', symbols: {} },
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
      clientInfo: { name: 'caption-test', version: '0' },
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

describe('get_element_caption / get_render_captions (実 stdio MCP): 決定的 Caption 生成', () => {
  it('render_svg → get_element_caption が instance name/type/座標/Port を含むキャプションを返す', async () => {
    const rendered = await client.call<{ ok: boolean; renderId: string }>('render_svg', { projectId: PROJECT_ID });
    expect(rendered.ok).toBe(true);

    const caption = await client.call<{ ok: boolean; stableId: string; caption: string }>('get_element_caption', {
      renderId: rendered.renderId,
      stableId: 'u_pipe_ff',
    });
    expect(caption.ok).toBe(true);
    expect(caption.stableId).toBe('u_pipe_ff');
    expect(caption.caption).toContain('u_pipe_ff');
    expect(caption.caption).toContain('ff');
    expect(caption.caption).toContain('dffr');
    expect(caption.caption).toMatch(/at \(-?\d+(\.\d+)?, -?\d+(\.\d+)?\)/);
    expect(caption.caption).toContain('CLK(input)');
  });

  it('get_render_captions が render の全 entity 分のキャプションを返す (Element Map の entities と同数)', async () => {
    const rendered = await client.call<{ ok: boolean; renderId: string }>('render_svg', { projectId: PROJECT_ID });
    expect(rendered.ok).toBe(true);

    const elementMap = await client.call<{ ok: boolean; entities: { stableId: string }[] }>('get_element_map', {
      renderId: rendered.renderId,
    });
    expect(elementMap.ok).toBe(true);

    const captions = await client.call<{ ok: boolean; captions: { stableId: string; caption: string }[] }>(
      'get_render_captions',
      { renderId: rendered.renderId },
    );
    expect(captions.ok).toBe(true);
    expect(captions.captions.length).toBe(elementMap.entities.length);
    expect(captions.captions.some((c) => c.stableId === 'u_pipe_ff' && c.caption.includes('u_pipe_ff'))).toBe(true);
  });

  it('未知の renderId は render-not-found を返す (現在の Document へ暗黙にフォールバックしない)', async () => {
    const captionResult = await client.call<{ ok: boolean; error?: { kind: string } }>('get_element_caption', {
      renderId: 'no-such-render',
      stableId: 'u_pipe_ff',
    });
    expect(captionResult.ok).toBe(false);
    expect(captionResult.error?.kind).toBe('render-not-found');

    const captionsResult = await client.call<{ ok: boolean; error?: { kind: string } }>('get_render_captions', {
      renderId: 'no-such-render',
    });
    expect(captionsResult.ok).toBe(false);
    expect(captionsResult.error?.kind).toBe('render-not-found');
  });

  it('有効な renderId だが存在しない stableId は element-not-found を返す', async () => {
    const rendered = await client.call<{ ok: boolean; renderId: string }>('render_svg', { projectId: PROJECT_ID });
    expect(rendered.ok).toBe(true);

    const result = await client.call<{ ok: boolean; error?: { kind: string; renderId: string; stableId: string } }>(
      'get_element_caption',
      { renderId: rendered.renderId, stableId: 'no-such-stable-id' },
    );
    expect(result.ok).toBe(false);
    expect(result.error?.kind).toBe('element-not-found');
    expect(result.error?.stableId).toBe('no-such-stable-id');
  });
});
