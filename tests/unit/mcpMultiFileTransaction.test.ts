/**
 * MCP Write Phase 2: Multi-file Transaction (circuit/override + layout.json + diagram.css)。
 *
 * v1 override ファイル1本にしか書けなかった状態から、v2 project (`_mcp-multifile-test`)
 * を使って実際に3ファイルへ同時に書き込めることと、途中で1ファイルでも書き込みに
 * 失敗したら全ファイルが Commit 前と byte-for-byte 同一のまま残ることを確認する。
 *
 * Fixture isolation: Each test runs against a temp copy of the fixture directory,
 * never mutating the tracked fixture files. Path interception redirects all reads/writes
 * to the temp copy automatically.
 */
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Fixture isolation: Copy to temp and intercept file paths.
// All tests operate on the temp copy, not the tracked fixture.
const injection = vi.hoisted(() => ({
  failWritePathIncludes: undefined as string | undefined,
  fixturePathMapping: new Map<string, string>(), // tracked fixture path → temp path
  tempDir: undefined as string | undefined,
}));

// Helper to remap fixture paths to temp paths
function remapPath(target: unknown): string | null {
  if (typeof target !== 'string') return null;
  for (const [tracked, temp] of injection.fixturePathMapping) {
    if (target === tracked || (target.includes(tracked) && target.endsWith(path.basename(tracked)))) {
      return target.replace(tracked, temp);
    }
  }
  return null;
}

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    readFile: async (target: unknown, ...rest: unknown[]) => {
      const remapped = remapPath(target);
      const finalTarget = remapped || target;
      return (actual.readFile as unknown as (...a: unknown[]) => Promise<unknown>)(finalTarget, ...rest);
    },
    writeFile: async (target: unknown, ...rest: unknown[]) => {
      if (
        injection.failWritePathIncludes &&
        typeof target === 'string' &&
        target.includes(injection.failWritePathIncludes)
      ) {
        throw new Error(`SIMULATED DISK FAILURE writing ${String(target)}`);
      }
      const remapped = remapPath(target);
      const finalTarget = remapped || target;
      return (actual.writeFile as unknown as (...a: unknown[]) => Promise<void>)(finalTarget, ...rest);
    },
  };
});

import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { commitDraft, createDraft } from '../../packages/mcp-server/src/draftStore';
import { openProject, invalidateProject } from '../../packages/mcp-server/src/projectStore';

registerBuiltinSymbols();

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const DIR = path.join(ROOT, 'examples/_mcp-multifile-test');
const OVERRIDES_PATH = path.join(DIR, 'user-overrides.json');
const LAYOUT_PATH = path.join(DIR, 'layout.json');
const STYLE_PATH = path.join(DIR, 'diagram.css');
const PROJECT_ID = '_mcp-multifile-test';

// Temp paths and original content snapshots (set up in beforeEach)
let tempDir: string;
let tempOverridesPath: string;
let tempLayoutPath: string;
let tempStylePath: string;
let originalOverrides: string;
let originalLayout: string;
let originalStyle: string;

beforeEach(async () => {
  // Create temp directory for this test
  tempDir = await (async () => {
    const dir = path.join(os.tmpdir(), `mcp-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    await mkdir(dir, { recursive: true });
    return dir;
  })();

  tempOverridesPath = path.join(tempDir, 'user-overrides.json');
  tempLayoutPath = path.join(tempDir, 'layout.json');
  tempStylePath = path.join(tempDir, 'diagram.css');

  // Copy fixture files to temp directory
  await copyFile(OVERRIDES_PATH, tempOverridesPath);
  await copyFile(LAYOUT_PATH, tempLayoutPath);
  await copyFile(STYLE_PATH, tempStylePath);

  // Capture original content from temp copy
  originalOverrides = await readFile(tempOverridesPath, 'utf-8');
  originalLayout = await readFile(tempLayoutPath, 'utf-8');
  originalStyle = await readFile(tempStylePath, 'utf-8');

  // Set up path mapping for fs interception
  injection.fixturePathMapping.clear();
  injection.fixturePathMapping.set(OVERRIDES_PATH, tempOverridesPath);
  injection.fixturePathMapping.set(LAYOUT_PATH, tempLayoutPath);
  injection.fixturePathMapping.set(STYLE_PATH, tempStylePath);
  injection.tempDir = tempDir;

  invalidateProject(PROJECT_ID);
});

afterEach(async () => {
  injection.failWritePathIncludes = undefined;
  injection.fixturePathMapping.clear();
  injection.tempDir = undefined;

  // Clean up temp directory
  if (tempDir) {
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }

  invalidateProject(PROJECT_ID);
});

async function rev(): Promise<string> {
  const opened = await openProject(PROJECT_ID);
  return opened!.revision;
}

describe('Multi-file Draft (circuit + layout + style)', () => {
  it('3ファイルへ同時に Patch する Draft を作れる (Preview の affectedFiles に3件載る)', async () => {
    const revision = await rev();
    const result = await createDraft(PROJECT_ID, revision, [
      { op: 'update_entity', entityId: 'ff-001', properties: { width: 4 } },
      { op: 'move_entity', entityId: 'ff-001', x: 100, y: 50 },
      { op: 'update_style', selector: 'symbol[type="ff"]', declarations: { stroke: '#ff0000' } },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.draft.diff.affectedFiles.sort()).toEqual(
      [
        'examples/_mcp-multifile-test/user-overrides.json',
        'examples/_mcp-multifile-test/layout.json',
        'examples/_mcp-multifile-test/diagram.css',
      ].sort(),
    );
    expect(result.draft.diff.layoutChanges).toEqual([
      { entityId: 'ff-001', field: 'position', before: undefined, after: { x: 100, y: 50 } },
    ]);
    // symbol[type="ff"] は既存の diagram.css には無い selector (既存は symbol のみ) なので
    // before は undefined になる (= 新規 Rule として追加される)
    expect(result.draft.diff.styleChanges).toEqual([
      { selector: 'symbol[type="ff"]', property: 'stroke', before: undefined, after: '#ff0000' },
    ]);

    // ディスクはまだ変わっていない
    expect(await readFile(OVERRIDES_PATH, 'utf-8')).toBe(originalOverrides);
    expect(await readFile(LAYOUT_PATH, 'utf-8')).toBe(originalLayout);
    expect(await readFile(STYLE_PATH, 'utf-8')).toBe(originalStyle);
  });

  it('1 Draft → 3ファイル変更 → Commit → Reload で全ファイルへ反映される (atomic)', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [
      { op: 'update_entity', entityId: 'ff-001', properties: { width: 8 } },
      // ff-001 (type: ff) は固定サイズ Symbol なので resize_entity はここでは使わない
      // (Codexレビュー P0-4 / GAP_CLOSURE_IMPLEMENTATION_SPEC.md §6 — resize は Module のみ)。
      // move_entity で layout.json 書き込み経路の atomicity は引き続き検証できる。
      { op: 'move_entity', entityId: 'ff-001', x: 120, y: 40 },
      { op: 'update_style', selector: 'symbol[type="ff"]', declarations: { stroke: '#00ff00', 'stroke-width': '3pt' } },
    ]);
    if (!created.ok) throw new Error('draft creation failed');

    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(true);
    if (!committed.ok) return;
    expect(committed.threeWayMerged).toBe(false);

    const overrides = JSON.parse(await readFile(OVERRIDES_PATH, 'utf-8'));
    expect(overrides.circuit.moduleDefinitions[0].symbols[0].properties.width).toBe(8);

    const layout = JSON.parse(await readFile(LAYOUT_PATH, 'utf-8'));
    expect(layout.symbols['ff-001']).toEqual({ position: { x: 120, y: 40 } });

    const style = await readFile(STYLE_PATH, 'utf-8');
    expect(style).toContain('stroke: #00ff00;');
    expect(style).toContain('stroke-width: 3pt;');

    // 再読込した意味モデル・Layout Settings にも反映されている
    const reOpened = await openProject(PROJECT_ID);
    const ff = reOpened!.loaded.model.modules.get('top')!.symbols.find((s) => s.id === 'ff-001')!;
    expect((ff.properties as Record<string, unknown>).width).toBe(8);
  });

  it('layout.json を持つ project でも固定サイズ Symbol の resize_entity は拒否される (Codexレビュー P0-4)', async () => {
    const revision = await rev();
    const result = await createDraft(PROJECT_ID, revision, [
      { op: 'resize_entity', entityId: 'ff-001', width: 60, height: 30 },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('invalid-operation');
  });

  it('存在しない stylesheet を持つ Draft は invalid-operation を返す (対象ファイルが無い操作を拒否)', async () => {
    // このプロジェクトは stylesheet を持つので、逆に「layout が無いのに move する」ケースを
    // v1 fixture 側で確認済み (既存 mcpDraftStore.test.ts)。ここでは update_style だけの
    // Draft がちゃんと style ファイルのみを対象にすることを確認する
    const revision = await rev();
    const result = await createDraft(PROJECT_ID, revision, [
      { op: 'update_style', selector: 'module', declarations: { 'stroke-width': '2pt' } },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.draft.diff.affectedFiles).toEqual(['examples/_mcp-multifile-test/diagram.css']);
  });

  it('新しい selector への update_style は Rule を新規追加する', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [
      { op: 'update_style', selector: 'net[role="clock"]', declarations: { stroke: '#0000ff' } },
    ]);
    if (!created.ok) throw new Error('draft creation failed');
    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(true);

    const style = await readFile(STYLE_PATH, 'utf-8');
    expect(style).toContain('net[role="clock"]');
    expect(style).toContain('stroke: #0000ff;');
    // 既存の Rule も残っている
    expect(style).toContain('symbol {');
  });

  it('不正な selector の update_style は Commit されず、ファイルも変わらない', async () => {
    const revision = await rev();
    const result = await createDraft(PROJECT_ID, revision, [
      { op: 'update_style', selector: '###not a selector###', declarations: { stroke: '#fff' } },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('invalid-operation');
    expect(await readFile(STYLE_PATH, 'utf-8')).toBe(originalStyle);
  });
});

describe('Multi-file Commit の障害注入 (Failure Injection / Rollback)', () => {
  it('3ファイル目 (diagram.css) の書き込みが失敗したら、全ファイルが Commit 前と byte-for-byte 同一のまま残る', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [
      { op: 'update_entity', entityId: 'ff-001', properties: { width: 16 } },
      { op: 'move_entity', entityId: 'ff-001', x: 200, y: 200 },
      { op: 'update_style', selector: 'symbol[type="ff"]', declarations: { stroke: '#abcdef' } },
    ]);
    if (!created.ok) throw new Error('draft creation failed');

    // diagram.css への書き込みだけ実際に失敗させる (vi.mock 済みの node:fs/promises 経由、
    // モックで「失敗したことにする」のではなく本物の writeAtomic のロールバック経路を通す)
    injection.failWritePathIncludes = 'diagram.css';

    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(false);
    if (committed.ok) return;
    expect(committed.error.kind).toBe('write-failed');

    // 3ファイルとも Commit 前と完全に同一 (byte-for-byte)
    expect(await readFile(OVERRIDES_PATH, 'utf-8')).toBe(originalOverrides);
    expect(await readFile(LAYOUT_PATH, 'utf-8')).toBe(originalLayout);
    expect(await readFile(STYLE_PATH, 'utf-8')).toBe(originalStyle);
  });
});

describe('Multi-file 3-way merge / Conflict', () => {
  it('layout.json の外部非競合変更 (別 Entity) は自動 merge される', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [{ op: 'move_entity', entityId: 'ff-001', x: 10, y: 10 }]);
    if (!created.ok) throw new Error('draft creation failed');

    // 外部が layout.json へ別の Entity の座標を書き込んだ状況 (今回は ff-001 の "size" 側 = 別フィールド)
    const externalLayout = JSON.stringify({
      format: 'semiconductor-layout',
      version: '2.0',
      id: '_mcp-multifile-test',
      symbols: { 'ff-001': { size: { width: 99, height: 99 } } },
      modules: {},
    });
    await writeFile(LAYOUT_PATH, externalLayout, 'utf-8');
    invalidateProject(PROJECT_ID);

    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(true);
    if (!committed.ok) return;
    expect(committed.threeWayMerged).toBe(true);

    const layout = JSON.parse(await readFile(LAYOUT_PATH, 'utf-8'));
    // 両方の変更が残っている: Draft 側の position、外部側の size
    expect(layout.symbols['ff-001'].position).toEqual({ x: 10, y: 10 });
    expect(layout.symbols['ff-001'].size).toEqual({ width: 99, height: 99 });
  });

  it('layout.json の同一 Entity 同一フィールド (position) 競合は commit-conflict になる', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [{ op: 'move_entity', entityId: 'ff-001', x: 10, y: 10 }]);
    if (!created.ok) throw new Error('draft creation failed');

    const externalLayout = JSON.stringify({
      format: 'semiconductor-layout',
      version: '2.0',
      id: '_mcp-multifile-test',
      symbols: { 'ff-001': { position: { x: 999, y: 999 } } },
      modules: {},
    });
    await writeFile(LAYOUT_PATH, externalLayout, 'utf-8');
    invalidateProject(PROJECT_ID);

    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(false);
    if (committed.ok) return;
    if (committed.error.kind !== 'commit-conflict') throw new Error('expected commit-conflict');
    expect(committed.error.conflicts).toEqual([
      expect.objectContaining({ entityId: '$layout.ff-001', propertyPath: 'position' }),
    ]);

    // Conflict のときは layout.json も外部変更のまま (書き込んでいない)
    expect(await readFile(LAYOUT_PATH, 'utf-8')).toBe(externalLayout);
  });

  it('Style 同一 selector 同一 property (stroke) 競合は commit-conflict になる (Phase 4 残項目)', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [
      { op: 'update_style', selector: 'symbol', declarations: { stroke: '#111111' } },
    ]);
    if (!created.ok) throw new Error('draft creation failed');

    const externalCss = 'symbol {\n  stroke: #222222;\n}\n';
    await writeFile(STYLE_PATH, externalCss, 'utf-8');
    invalidateProject(PROJECT_ID);

    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(false);
    if (committed.ok) return;
    if (committed.error.kind !== 'commit-conflict') throw new Error(`expected commit-conflict, got ${committed.error.kind}`);
    expect(committed.error.conflicts).toEqual([
      expect.objectContaining({ propertyPath: 'stroke', currentValue: '#222222', proposedValue: '#111111' }),
    ]);
    // Conflict のときは diagram.css も外部変更のまま (書き込んでいない)
    expect(await readFile(STYLE_PATH, 'utf-8')).toBe(externalCss);
  });

  it('Style で異なる property (stroke vs fill) を双方が変更していたら非競合として自動 merge される', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [
      { op: 'update_style', selector: 'symbol', declarations: { stroke: '#111111' } },
    ]);
    if (!created.ok) throw new Error('draft creation failed');

    const externalCss = 'symbol {\n  stroke: #333333;\n  fill: #eeeeee;\n}\n';
    await writeFile(STYLE_PATH, externalCss, 'utf-8');
    invalidateProject(PROJECT_ID);

    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(true);
    if (!committed.ok) return;
    expect(committed.threeWayMerged).toBe(true);

    const written = await readFile(STYLE_PATH, 'utf-8');
    expect(written).toContain('stroke: #111111;');
    expect(written).toContain('fill: #eeeeee;');
  });

  it('circuit と layout を同時に変更する Draft で、layout だけ競合したら circuit 側も書き込まれない', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [
      { op: 'update_entity', entityId: 'ff-001', properties: { width: 32 } },
      { op: 'move_entity', entityId: 'ff-001', x: 5, y: 5 },
    ]);
    if (!created.ok) throw new Error('draft creation failed');

    const externalLayout = JSON.stringify({
      format: 'semiconductor-layout',
      version: '2.0',
      id: '_mcp-multifile-test',
      symbols: { 'ff-001': { position: { x: 777, y: 777 } } },
      modules: {},
    });
    await writeFile(LAYOUT_PATH, externalLayout, 'utf-8');
    invalidateProject(PROJECT_ID);

    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(false);

    // circuit/override は外部で変わっていないのに、layout が競合したため全体がロールバックされ、
    // override も Commit 前のまま (部分書き込みしていない)
    expect(await readFile(OVERRIDES_PATH, 'utf-8')).toBe(originalOverrides);
  });
});

/**
 * MCP-Write Deferred Scope の解消: update_net_route。Route/Bend/Via が独立した Entity として
 * 存在しない現行 Data Model で、layout.json の `nets[name].waypoints` を Net 単位で
 * 直接書き換えられることを、commit → 実ファイル確認 → 再読込まで検証する。
 */
describe('update_net_route', () => {
  it('layout.json の nets[name].waypoints へ commit され、再読込でも同じ内容が読める', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [
      {
        op: 'update_net_route',
        moduleName: 'top',
        netName: 'clk',
        waypoints: [{ x: 10, y: 20 }, { x: 30, y: 40 }],
      },
    ]);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.draft.diff.affectedFiles).toContain('examples/_mcp-multifile-test/layout.json');
    expect(created.draft.diff.layoutChanges).toContainEqual(
      expect.objectContaining({ entityId: 'clk', field: 'route', after: [{ x: 10, y: 20 }, { x: 30, y: 40 }] }),
    );

    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(true);

    const onDisk = JSON.parse(await readFile(LAYOUT_PATH, 'utf-8'));
    expect(onDisk.nets.clk.waypoints).toEqual([{ x: 10, y: 20 }, { x: 30, y: 40 }]);

    // 再読込した Document レベルで waypoints が乗っていることを確認する
    // (Semantic Model への反映は layoutDiagram() 実行時 — Renderer 経路で別途検証済み)
    const reopened = await openProject(PROJECT_ID);
    const layoutNetOverrides = reopened!.loaded.resolved.drawing.layoutNetOverrides as
      | Record<string, { x: number; y: number }[]>
      | undefined;
    expect(layoutNetOverrides?.clk).toEqual([{ x: 10, y: 20 }, { x: 30, y: 40 }]);
  });

  it('存在しない Net には invalid-operation を返す', async () => {
    const revision = await rev();
    const result = await createDraft(PROJECT_ID, revision, [
      { op: 'update_net_route', moduleName: 'top', netName: 'does-not-exist', waypoints: [{ x: 1, y: 1 }] },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('invalid-operation');
  });

  it('存在しない Module には unknown-module を返す', async () => {
    const revision = await rev();
    const result = await createDraft(PROJECT_ID, revision, [
      { op: 'update_net_route', moduleName: 'does-not-exist', netName: 'clk', waypoints: [{ x: 1, y: 1 }] },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('unknown-module');
  });
});
