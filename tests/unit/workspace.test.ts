/**
 * Phase 11 §11.A: `ProjectWorkspace` 抽象。GUI (Browser) と MCP (Node) が同じ
 * インタフェース/同じ revision アルゴリズムを共有していることを検証する。
 * Browser 側は `FileSystemDirectoryHandle` が Node には無いためここでは検証できない
 * (ブラウザでの検証は Playwright 等別経路が必要 — Deferred)。ここでは
 * NodeFileSystemWorkspace が contract を満たすことと、revision の決定性/変化検出を見る。
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createNodeWorkspace } from '../../packages/mcp-server/src/nodeWorkspace';
import { revisionOfTexts } from '../../src/core/io/workspace';
import type { ProjectWorkspace } from '../../src/core/io/workspace';

describe('NodeFileSystemWorkspace (ProjectWorkspace contract)', () => {
  let dir: string;
  let ws: ProjectWorkspace;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'workspace-test-'));
    ws = createNodeWorkspace(dir);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('write → read で同じ内容が返る', async () => {
    await ws.writeText('a.json', '{"x":1}');
    expect(await ws.readText('a.json')).toBe('{"x":1}');
  });

  it('サブディレクトリを自動作成して書ける', async () => {
    await ws.writeText('sub/dir/b.txt', 'hello');
    expect(await ws.readText('sub/dir/b.txt')).toBe('hello');
  });

  it('exists は存在有無を正しく返す', async () => {
    expect(await ws.exists('missing.json')).toBe(false);
    await ws.writeText('present.json', '{}');
    expect(await ws.exists('present.json')).toBe(true);
  });

  it('listFiles は再帰的に全ファイルを列挙する', async () => {
    await ws.writeText('a.json', '1');
    await ws.writeText('sub/b.json', '2');
    const files = (await ws.listFiles()).sort();
    expect(files).toEqual(['a.json', 'sub/b.json']);
  });

  it('writeMany は複数ファイルを順に書く', async () => {
    await ws.writeMany([
      { path: 'x.json', content: 'X' },
      { path: 'y.json', content: 'Y' },
    ]);
    expect(await ws.readText('x.json')).toBe('X');
    expect(await ws.readText('y.json')).toBe('Y');
  });

  it('getRevision は同じ内容なら同じ revision、内容が変われば変わる (11.F の前提)', async () => {
    await ws.writeText('a.json', '1');
    const r1 = await ws.getRevision(['a.json']);
    const r1b = await ws.getRevision(['a.json']);
    expect(r1).toBe(r1b);

    await ws.writeText('a.json', '2');
    const r2 = await ws.getRevision(['a.json']);
    expect(r2).not.toBe(r1);
  });
});

describe('revisionOfTexts', () => {
  it('パスの列挙順によらず同じ revision になる (決定的)', async () => {
    const r1 = await revisionOfTexts([
      { path: 'b.json', text: '2' },
      { path: 'a.json', text: '1' },
    ]);
    const r2 = await revisionOfTexts([
      { path: 'a.json', text: '1' },
      { path: 'b.json', text: '2' },
    ]);
    expect(r1).toBe(r2);
  });

  it('内容が1文字でも変われば revision が変わる', async () => {
    const r1 = await revisionOfTexts([{ path: 'a.json', text: '1' }]);
    const r2 = await revisionOfTexts([{ path: 'a.json', text: '2' }]);
    expect(r1).not.toBe(r2);
  });
});
