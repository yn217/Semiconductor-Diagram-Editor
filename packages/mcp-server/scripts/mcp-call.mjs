#!/usr/bin/env node
/**
 * 実 AI クライアント (Haiku subagent 等) が Bash から本物の stdio JSON-RPC MCP Server を
 * 複数回にわたって叩けるようにするブリッジ。
 *
 * **重要 (旧実装のバグ修正)**: MCP Server の Draft (`draftStore.ts` の `drafts` Map) は
 * サーバプロセスのメモリ内にしか存在しない。旧実装は1コマンド=1サーバプロセス起動だったため、
 * draft_patch で作った draftId を次のコマンド (preview_draft/commit_draft) が読める保証が
 * 無かった (実際に実 AI クライアントによる Production 検証で発覚したバグ)。
 * ここではサーバプロセスを1つだけ常駐させ (`--start`)、以降の呼び出しはローカル TCP 経由で
 * 同じプロセスへ中継する (`<tool> <args>`)。これは実際の MCP Client (Claude Desktop 等) が
 * 1本の stdio 接続を張りっぱなしにするのと同じ挙動——複数コマンドをまたいで Draft 状態が
 * 保持される。
 *
 * Usage:
 *   node scripts/mcp-call.mjs --start          # 常駐サーバを起動 (バックグラウンドで実行すること)
 *   node scripts/mcp-call.mjs list_projects '{}'
 *   node scripts/mcp-call.mjs draft_patch '{"projectId":"...", ...}'
 *   node scripts/mcp-call.mjs --resource 'schematic://projects'
 *   node scripts/mcp-call.mjs --stop           # 常駐サーバを終了
 *
 * `--start` していない状態で通常コマンドを呼ぶと、明示的なエラーで教える
 * (無言でフォールバックして別プロセスを起動したりしない — それだと同じバグを再現する)。
 */
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { writeFileSync, readFileSync, existsSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = path.resolve(HERE, '..');
const TSX_BIN = path.join(SERVER_DIR, 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx');
const STATE_FILE = path.join(tmpdir(), 'semiconductor-diagram-mcp-bridge.json');

const argv = process.argv.slice(2);
const mode = argv[0];

if (mode === '--start') {
  await startSession();
} else if (mode === '--stop') {
  await stopSession();
} else if (mode === '--resource') {
  await callSession({ kind: 'resource', uri: argv[1] });
} else if (mode) {
  await callSession({ kind: 'tool', name: mode, args: parseArgs(argv[1] ?? '{}') });
} else {
  console.error(
    "Usage:\n" +
      "  mcp-call.mjs --start                         # start the persistent session (run this first, in background)\n" +
      "  mcp-call.mjs <tool_name> '<json args>'        # call a tool on the running session\n" +
      "  mcp-call.mjs --resource '<uri>'               # read a resource on the running session\n" +
      "  mcp-call.mjs --stop                           # stop the session",
  );
  process.exit(2);
}

function parseArgs(json) {
  try {
    return JSON.parse(json);
  } catch (e) {
    console.error(`Invalid JSON args: ${json}\n${e.message}`);
    process.exit(2);
  }
}

/** サーバプロセスを1つ起動し、ローカル TCP でそれを中継するだけの常駐プロキシを立てる。 */
async function startSession() {
  if (existsSync(STATE_FILE)) {
    const prev = JSON.parse(readFileSync(STATE_FILE, 'utf-8'));
    if (await isPortAlive(prev.port)) {
      console.error(`Session already running on port ${prev.port} (state file: ${STATE_FILE}). Use --stop first if you want to restart.`);
      process.exit(1);
    }
  }

  const child = spawn(TSX_BIN, ['src/index.ts'], {
    cwd: SERVER_DIR,
    stdio: ['pipe', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
  });
  let stderrBuf = '';
  child.stderr.on('data', (d) => { stderrBuf += d.toString(); });

  const rl = createInterface({ input: child.stdout });
  let nextId = 1;
  const pending = new Map();
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.id !== undefined && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  });

  function sendToServer(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`timed out waiting for ${method}\nstderr: ${stderrBuf}`));
      }, 20000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  await sendToServer('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'mcp-call-bridge-session', version: '0' },
  });
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);

  const tcpServer = net.createServer((socket) => {
    let buf = '';
    socket.on('data', async (chunk) => {
      buf += chunk.toString();
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        let req;
        try {
          req = JSON.parse(line);
        } catch {
          socket.write(`${JSON.stringify({ ok: false, error: 'invalid JSON from client' })}\n`);
          continue;
        }
        if (req.kind === '__stop__') {
          socket.end();
          cleanupAndExit(child, tcpServer);
          return;
        }
        try {
          let res;
          if (req.kind === 'resource') {
            res = await sendToServer('resources/read', { uri: req.uri });
          } else {
            res = await sendToServer('tools/call', { name: req.name, arguments: req.args });
          }
          socket.write(`${JSON.stringify(res)}\n`);
        } catch (e) {
          socket.write(`${JSON.stringify({ error: { message: String(e?.message ?? e) } })}\n`);
        }
      }
    });
  });

  await new Promise((resolve) => tcpServer.listen(0, '127.0.0.1', resolve));
  const port = tcpServer.address().port;
  writeFileSync(STATE_FILE, JSON.stringify({ port, pid: process.pid }));
  console.error(`Session started on 127.0.0.1:${port} (pid ${process.pid}). Run this in the background (e.g. \`&\`), then use plain "mcp-call.mjs <tool> <args>" calls. Stop with --stop.`);

  process.on('SIGINT', () => cleanupAndExit(child, tcpServer));
  process.on('SIGTERM', () => cleanupAndExit(child, tcpServer));
  // このプロセス自体が常駐サーバであり続ける (呼び出し側が backgroundで起動し、必要な間ずっと生かす)
}

function cleanupAndExit(child, tcpServer) {
  try { unlinkSync(STATE_FILE); } catch {}
  try { tcpServer.close(); } catch {}
  try { child.kill(); } catch {}
  process.exit(0);
}

async function isPortAlive(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host: '127.0.0.1' }, () => {
      socket.end();
      resolve(true);
    });
    socket.on('error', () => resolve(false));
    socket.setTimeout(500, () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function stopSession() {
  if (!existsSync(STATE_FILE)) {
    console.error('No session state file found — nothing to stop.');
    return;
  }
  const { port } = JSON.parse(readFileSync(STATE_FILE, 'utf-8'));
  await new Promise((resolve) => {
    const socket = net.createConnection({ port, host: '127.0.0.1' }, () => {
      socket.write(`${JSON.stringify({ kind: '__stop__' })}\n`);
      socket.end();
    });
    socket.on('error', () => {});
    socket.on('close', resolve);
    socket.setTimeout(500, () => { socket.destroy(); resolve(); });
  });
  try { unlinkSync(STATE_FILE); } catch {}
  console.error('Session stopped.');
}

async function callSession(req) {
  if (!existsSync(STATE_FILE)) {
    console.error('No session running. Start one first: node scripts/mcp-call.mjs --start (in the background), then retry this call.');
    process.exit(1);
  }
  const { port } = JSON.parse(readFileSync(STATE_FILE, 'utf-8'));
  const alive = await isPortAlive(port);
  if (!alive) {
    console.error(`Session state file points at port ${port} but nothing is listening there. Start a new session: node scripts/mcp-call.mjs --start`);
    process.exit(1);
  }

  const result = await new Promise((resolve, reject) => {
    const socket = net.createConnection({ port, host: '127.0.0.1' }, () => {
      socket.write(`${JSON.stringify(req)}\n`);
    });
    let buf = '';
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('timed out waiting for session response'));
    }, 20000);
    socket.on('data', (chunk) => {
      buf += chunk.toString();
      if (buf.includes('\n')) {
        clearTimeout(timer);
        socket.end();
        resolve(JSON.parse(buf.split('\n')[0]));
      }
    });
    socket.on('error', (e) => { clearTimeout(timer); reject(e); });
  });

  if (result.error) {
    console.error(JSON.stringify(result.error, null, 2));
    process.exitCode = 1;
    return;
  }
  if (req.kind === 'resource') {
    const contents = result.result?.contents?.[0];
    console.log(contents?.text ?? JSON.stringify(result.result, null, 2));
  } else {
    const text = result.result?.content?.[0]?.text;
    console.log(text ?? JSON.stringify(result.result, null, 2));
    if (result.result?.isError) process.exitCode = 1;
  }
}
