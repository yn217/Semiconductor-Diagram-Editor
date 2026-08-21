/**
 * MCP Write Phase 1-4 (Semantic Patch / Multi-op Transaction / Structured Diff / 3-way Merge) の検証。
 *
 * commit はテスト用 fixture (`examples/_mcp-draft-test/`) のファイルを実際に
 * 書き換えるため、各テストはそれぞれ temp ディレクトリ内のコピーで動作する。
 * 元の tracked fixture ファイルは変更されない。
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

import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import {
  checkForChanges,
  commitDraft,
  createDraft,
  discardDraft,
  previewDraft,
  resolveDraftConflicts,
  type PatchOperation,
} from '../../packages/mcp-server/src/draftStore';
import { openProject, invalidateProject } from '../../packages/mcp-server/src/projectStore';

// Fixture isolation: Copy to temp and intercept file paths.
const injection = vi.hoisted(() => ({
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
      const remapped = remapPath(target);
      const finalTarget = remapped || target;
      return (actual.writeFile as unknown as (...a: unknown[]) => Promise<void>)(finalTarget, ...rest);
    },
  };
});

registerBuiltinSymbols();

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const OVERRIDES_PATH = path.join(ROOT, 'examples/_mcp-draft-test/user-overrides.json');
const PROJECT_ID = '_mcp-draft-test';

// Temp paths and original content snapshot (set up in beforeEach)
let tempDir: string;
let tempOverridesPath: string;
let originalOverridesText: string;

beforeEach(async () => {
  // Create temp directory for this test
  tempDir = await (async () => {
    const dir = path.join(os.tmpdir(), `mcp-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    await mkdir(dir, { recursive: true });
    return dir;
  })();

  tempOverridesPath = path.join(tempDir, 'user-overrides.json');

  // Copy fixture files to temp directory
  await copyFile(OVERRIDES_PATH, tempOverridesPath);

  // Capture original content from temp copy
  originalOverridesText = await readFile(tempOverridesPath, 'utf-8');

  // Set up path mapping for fs interception
  injection.fixturePathMapping.clear();
  injection.fixturePathMapping.set(OVERRIDES_PATH, tempOverridesPath);
  injection.tempDir = tempDir;

  invalidateProject(PROJECT_ID);
});

afterEach(async () => {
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

describe('createDraft: 基本 (update_entity)', () => {
  it('正しい revision なら Draft を作れる (書き込みは発生しない)', async () => {
    const result = await createDraft(PROJECT_ID, await rev(), [{ op: 'update_entity', entityId: 'ff-001', properties: { width: 8 } }]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.draft.operations).toEqual([{ op: 'update_entity', entityId: 'ff-001', properties: { width: 8 } }]);
    expect(await readFile(OVERRIDES_PATH, 'utf-8')).toBe(originalOverridesText);
  });

  it('古い revision を渡すと revision-conflict を返す', async () => {
    const result = await createDraft(PROJECT_ID, 'sha256:0000000000000000', [
      { op: 'update_entity', entityId: 'ff-001', properties: { width: 8 } },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('revision-conflict');
  });

  it('存在しない entityId は unknown-entity を返す', async () => {
    const result = await createDraft(PROJECT_ID, await rev(), [
      { op: 'update_entity', entityId: 'does-not-exist', properties: { width: 8 } },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('unknown-entity');
  });

  it('operations が空なら invalid-operation を返す', async () => {
    const result = await createDraft(PROJECT_ID, await rev(), []);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('invalid-operation');
  });
});

describe('createDraft: Entity / Port / Net CRUD', () => {
  it('add_entity で新規 Symbol を追加できる (Preview の addedEntities に載る)', async () => {
    const result = await createDraft(PROJECT_ID, await rev(), [
      { op: 'add_entity', moduleName: 'top', entity: { id: 'ff-002', type: 'ff', variant: 'dff', instanceName: 'u_ff1', properties: { width: 1 } } },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.draft.diff.addedEntities).toEqual([
      expect.objectContaining({ id: 'ff-002', moduleName: 'top', instanceName: 'u_ff1', type: 'ff' }),
    ]);
  });

  it('存在しない moduleName への add_entity は unknown-module を返す', async () => {
    const result = await createDraft(PROJECT_ID, await rev(), [
      { op: 'add_entity', moduleName: 'no-such-module', entity: { id: 'x', type: 'ff', instanceName: 'u_x' } },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('unknown-module');
  });

  it('既存 Stable ID と同じ id への add_entity は duplicate-entity を返す', async () => {
    const result = await createDraft(PROJECT_ID, await rev(), [
      { op: 'add_entity', moduleName: 'top', entity: { id: 'ff-001', type: 'ff', instanceName: 'u_dup' } },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('duplicate-entity');
    if (result.error.kind !== 'duplicate-entity') return;
    expect(result.error.entityId).toBe('ff-001');
  });

  it('同一 Draft 内で同じ新規 id を2回 add_entity すると duplicate-entity を返す', async () => {
    const result = await createDraft(PROJECT_ID, await rev(), [
      { op: 'add_entity', moduleName: 'top', entity: { id: 'ff-new', type: 'ff', instanceName: 'u_a' } },
      { op: 'add_entity', moduleName: 'top', entity: { id: 'ff-new', type: 'ff', instanceName: 'u_b' } },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('duplicate-entity');
  });

  it('remove_entity で Symbol を削除できる (Preview の removedEntities に載る)', async () => {
    const result = await createDraft(PROJECT_ID, await rev(), [{ op: 'remove_entity', entityId: 'ff-001' }]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.draft.diff.removedEntities).toEqual([
      expect.objectContaining({ id: 'ff-001', moduleName: 'top' }),
    ]);
  });

  it('add_net / remove_net が Preview の addedNets/removedNets に載る', async () => {
    const addResult = await createDraft(PROJECT_ID, await rev(), [
      { op: 'add_net', moduleName: 'top', net: { name: 'extra', width: 1, endpoints: ['$self.CLK', 'u_ff0.CLK'] } },
    ]);
    expect(addResult.ok).toBe(true);
    if (addResult.ok) expect(addResult.draft.diff.addedNets).toEqual([{ moduleName: 'top', name: 'extra' }]);

    const removeResult = await createDraft(PROJECT_ID, await rev(), [{ op: 'remove_net', moduleName: 'top', netName: 'q' }]);
    expect(removeResult.ok).toBe(true);
    if (removeResult.ok) expect(removeResult.draft.diff.removedNets).toEqual([{ moduleName: 'top', name: 'q' }]);
  });

  it('add_port で Module に新規 Port を追加でき、Commit 後も再読込できる', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [
      { op: 'add_port', moduleName: 'top', port: { name: 'RST', direction: 'input', width: 1, role: 'reset' } },
    ]);
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(true);

    const reOpened = await openProject(PROJECT_ID);
    const top = reOpened!.loaded.model.modules.get('top')!;
    const port = top.ports.find((p) => p.name === 'RST');
    expect(port).toEqual(expect.objectContaining({ name: 'RST', direction: 'input', role: 'reset' }));
  });

  it('update_port で既存 Port の属性を書き換えられる', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [
      { op: 'update_port', moduleName: 'top', portName: 'CLK', patch: { displayName: 'SYS_CLK' } },
    ]);
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(true);

    const reOpened = await openProject(PROJECT_ID);
    const top = reOpened!.loaded.model.modules.get('top')!;
    const port = top.ports.find((p) => p.name === 'CLK');
    expect(port?.displayName).toBe('SYS_CLK');
  });

  it('存在しない moduleName への add_port は unknown-module を返す', async () => {
    const result = await createDraft(PROJECT_ID, await rev(), [
      { op: 'add_port', moduleName: 'no-such-module', port: { name: 'X', direction: 'input' } },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('unknown-module');
  });

  it('move_entity は drawing.layoutConstraints へ Patch される', async () => {
    const result = await createDraft(PROJECT_ID, await rev(), [
      { op: 'move_entity', entityId: 'ff-001', x: 40, y: 60 },
    ]);
    expect(result.ok).toBe(true);
  });

  it('固定サイズ Symbol (ff) への resize_entity は拒否される (Codexレビュー P0-4)', async () => {
    // ff-001 は type: 'ff' (標準回路 Symbol) なので固定サイズ。Canvas に resize handle が
    // 出ないのと同じ判定 (isResizableSymbolType) を MCP の resize_entity でも通す —
    // GUI からリサイズできない Symbol が MCP 経由だけ変更できてしまう抜け道を塞ぐ。
    const result = await createDraft(PROJECT_ID, await rev(), [
      { op: 'resize_entity', entityId: 'ff-001', width: 80, height: 40 },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('invalid-operation');
  });
});

describe('Structured Diff の property-level before/after (Phase 9.1)', () => {
  it('update_entity の Structured Diff は propertyPath/before/after を返す (key 名だけではない)', async () => {
    const result = await createDraft(PROJECT_ID, await rev(), [
      { op: 'update_entity', entityId: 'ff-001', properties: { width: 16 } },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.draft.diff.modifiedEntities).toEqual([
      expect.objectContaining({
        id: 'ff-001',
        changedProperties: ['width'],
        changes: [{ propertyPath: 'properties.width', before: 1, after: 16 }],
      }),
    ]);
  });

  it('add_port/update_port/remove_port が addedPorts/modifiedPorts/removedPorts に載る', async () => {
    const added = await createDraft(PROJECT_ID, await rev(), [
      { op: 'add_port', moduleName: 'top', port: { name: 'RST', direction: 'input', width: 1 } },
    ]);
    expect(added.ok).toBe(true);
    if (added.ok) {
      expect(added.draft.diff.addedPorts).toEqual([
        expect.objectContaining({ moduleName: 'top', name: 'RST', direction: 'input', width: 1 }),
      ]);
    }

    const updated = await createDraft(PROJECT_ID, await rev(), [
      { op: 'update_port', moduleName: 'top', portName: 'CLK', patch: { displayName: 'SYS_CLK' } },
    ]);
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      expect(updated.draft.diff.modifiedPorts).toEqual([
        expect.objectContaining({
          moduleName: 'top',
          name: 'CLK',
          changes: expect.arrayContaining([{ propertyPath: 'displayName', before: undefined, after: 'SYS_CLK' }]),
        }),
      ]);
    }

    const removed = await createDraft(PROJECT_ID, await rev(), [{ op: 'remove_port', moduleName: 'top', portName: 'Q' }]);
    expect(removed.ok).toBe(true);
    if (removed.ok) {
      expect(removed.draft.diff.removedPorts).toEqual([
        expect.objectContaining({ moduleName: 'top', name: 'Q', direction: 'output' }),
      ]);
    }
  });

  it('update_port で direction/width を変えると modifiedPorts の changes に反映される', async () => {
    const result = await createDraft(PROJECT_ID, await rev(), [
      { op: 'update_port', moduleName: 'top', portName: 'CLK', patch: { width: 4 } },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const entry = result.draft.diff.modifiedPorts.find((p) => p.name === 'CLK')!;
    expect(entry.changes).toEqual(expect.arrayContaining([{ propertyPath: 'width', before: 1, after: 4 }]));
  });
});

describe('Junction CRUD (Phase 1 残項目: Net.junctions は Data Model に実在する)', () => {
  it('add_junction で Net に明示 Junction を追加でき、Commit 後も Stable ID (junction id) を保って再読込できる', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [
      {
        op: 'add_junction',
        moduleName: 'top',
        netName: 'q',
        junction: { id: 'j1', mode: 'absolute', at: { x: 40, y: 20 } },
      },
    ]);
    if (!created.ok) throw new Error('draft creation failed');
    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(true);

    const reOpened = await openProject(PROJECT_ID);
    const net = reOpened!.loaded.model.modules.get('top')!.nets.find((n) => n.name === 'q')!;
    expect(net.junctions).toEqual([expect.objectContaining({ id: 'j1', mode: 'absolute', at: { x: 40, y: 20 } })]);
  });

  it('update_junction で既存 Junction の位置を書き換えられる', async () => {
    const revision = await rev();
    const added = await createDraft(PROJECT_ID, revision, [
      { op: 'add_junction', moduleName: 'top', netName: 'q', junction: { id: 'j1', mode: 'absolute', at: { x: 1, y: 1 } } },
    ]);
    if (!added.ok) throw new Error('draft creation failed');
    const addCommit = await commitDraft(added.draft.draftId, revision);
    expect(addCommit.ok).toBe(true);
    if (!addCommit.ok) return;

    const updated = await createDraft(PROJECT_ID, addCommit.newRevision, [
      { op: 'update_junction', moduleName: 'top', netName: 'q', junctionId: 'j1', patch: { at: { x: 99, y: 5 } } },
    ]);
    if (!updated.ok) throw new Error('draft creation failed');
    const updateCommit = await commitDraft(updated.draft.draftId, addCommit.newRevision);
    expect(updateCommit.ok).toBe(true);

    const reOpened = await openProject(PROJECT_ID);
    const net = reOpened!.loaded.model.modules.get('top')!.nets.find((n) => n.name === 'q')!;
    expect(net.junctions).toEqual([expect.objectContaining({ id: 'j1', at: { x: 99, y: 5 } })]);
  });

  it('remove_junction で Junction を削除できる', async () => {
    const revision = await rev();
    const added = await createDraft(PROJECT_ID, revision, [
      { op: 'add_junction', moduleName: 'top', netName: 'q', junction: { id: 'j1', mode: 'absolute', at: { x: 1, y: 1 } } },
    ]);
    if (!added.ok) throw new Error('draft creation failed');
    const addCommit = await commitDraft(added.draft.draftId, revision);
    expect(addCommit.ok).toBe(true);
    if (!addCommit.ok) return;

    const removed = await createDraft(PROJECT_ID, addCommit.newRevision, [
      { op: 'remove_junction', moduleName: 'top', netName: 'q', junctionId: 'j1' },
    ]);
    if (!removed.ok) throw new Error('draft creation failed');
    const removeCommit = await commitDraft(removed.draft.draftId, addCommit.newRevision);
    expect(removeCommit.ok).toBe(true);

    const reOpened = await openProject(PROJECT_ID);
    const net = reOpened!.loaded.model.modules.get('top')!.nets.find((n) => n.name === 'q')!;
    expect(net.junctions).toEqual([]);
  });

  it('存在しない moduleName への add_junction は unknown-module を返す', async () => {
    const result = await createDraft(PROJECT_ID, await rev(), [
      { op: 'add_junction', moduleName: 'no-such-module', netName: 'q', junction: { id: 'j1' } },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('unknown-module');
  });
});

describe('createDraft: 複数 Operation の Transaction 化', () => {
  it('複数 Operation を1 Draft にまとめて Preview できる', async () => {
    const ops: PatchOperation[] = [
      { op: 'add_entity', moduleName: 'top', entity: { id: 'ff-002', type: 'ff', variant: 'dff', instanceName: 'u_ff1', properties: { width: 1 } } },
      { op: 'add_net', moduleName: 'top', net: { name: 'clk2', width: 1, endpoints: ['$self.CLK', 'ff-002.CLK'] } },
      { op: 'update_entity', entityId: 'ff-001', properties: { width: 4 } },
    ];
    const result = await createDraft(PROJECT_ID, await rev(), ops);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.draft.operations).toHaveLength(3);
    expect(result.draft.diff.addedEntities).toHaveLength(1);
    expect(result.draft.diff.modifiedEntities).toHaveLength(1);
  });
});

describe('previewDraft', () => {
  it('作成した Draft を draftId で再取得できる (構造化 diff 込み)', async () => {
    const created = await createDraft(PROJECT_ID, await rev(), [{ op: 'update_entity', entityId: 'ff-001', properties: { width: 4 } }]);
    if (!created.ok) throw new Error('draft creation failed');
    const preview = previewDraft(created.draft.draftId);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.draft.diff.modifiedEntities).toEqual([
      expect.objectContaining({ id: 'ff-001', changedProperties: ['width'] }),
    ]);
  });

  it('存在しない draftId は draft-not-found を返す', () => {
    const preview = previewDraft('no-such-draft');
    expect(preview.ok).toBe(false);
    if (preview.ok) return;
    expect(preview.error.kind).toBe('draft-not-found');
  });
});

describe('commitDraft: 基本', () => {
  it('Commit すると override ファイルへ実際に書き込まれ、意味モデルへ反映される', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [{ op: 'update_entity', entityId: 'ff-001', properties: { width: 16 } }]);
    if (!created.ok) throw new Error('draft creation failed');

    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(true);
    if (!committed.ok) return;
    expect(committed.newRevision).not.toBe(revision);
    expect(committed.threeWayMerged).toBe(false);

    const written = JSON.parse(await readFile(OVERRIDES_PATH, 'utf-8'));
    expect(written.circuit.moduleDefinitions[0].symbols[0]).toEqual({ id: 'ff-001', properties: { width: 16 } });

    const reOpened = await openProject(PROJECT_ID);
    const ff = reOpened!.loaded.model.modules.get('top')!.symbols.find((s) => s.id === 'ff-001')!;
    expect((ff.properties as Record<string, unknown>).width).toBe(16);
  });

  it('add_entity + add_net を Commit すると新規 Symbol/Net が Stable ID を保ったまま再読込できる', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [
      { op: 'add_entity', moduleName: 'top', entity: { id: 'ff-002', type: 'ff', variant: 'dff', instanceName: 'u_ff1', properties: { width: 1 } } },
      { op: 'add_net', moduleName: 'top', net: { name: 'clk2', width: 1, endpoints: ['$self.CLK', 'ff-002.CLK'] } },
    ]);
    if (!created.ok) throw new Error('draft creation failed');
    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(true);

    const reOpened = await openProject(PROJECT_ID);
    const top = reOpened!.loaded.model.modules.get('top')!;
    expect(top.symbols.find((s) => s.id === 'ff-002')).toBeDefined();
    expect(top.nets.find((n) => n.name === 'clk2')).toBeDefined();
  });

  it('remove_entity を Commit すると Symbol が消える', async () => {
    const revision = await rev();
    // まず ff-001 に依存する net を切ってから削除 (依存 net が残ると endpoint-unknown-instance になる)
    const created = await createDraft(PROJECT_ID, revision, [
      { op: 'remove_net', moduleName: 'top', netName: 'clk' },
      { op: 'remove_net', moduleName: 'top', netName: 'q' },
      { op: 'remove_entity', entityId: 'ff-001' },
    ]);
    if (!created.ok) throw new Error('draft creation failed');
    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(true);

    const reOpened = await openProject(PROJECT_ID);
    const top = reOpened!.loaded.model.modules.get('top')!;
    expect(top.symbols.find((s) => s.id === 'ff-001')).toBeUndefined();
  });

  it('Commit 後に同じ draftId を再 Commit すると draft-not-found になる (使い捨て)', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [{ op: 'update_entity', entityId: 'ff-001', properties: { width: 2 } }]);
    if (!created.ok) throw new Error('draft creation failed');
    const first = await commitDraft(created.draft.draftId, revision);
    expect(first.ok).toBe(true);

    const second = await commitDraft(created.draft.draftId, revision);
    expect(second.ok).toBe(false);
    if (second.ok) return;
    expect(second.error.kind).toBe('draft-not-found');
  });

  it('間違った expectedRevision で Commit しようとすると revision-conflict になる', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [{ op: 'update_entity', entityId: 'ff-001', properties: { width: 5 } }]);
    if (!created.ok) throw new Error('draft creation failed');
    const committed = await commitDraft(created.draft.draftId, 'sha256:wrong0000000000');
    expect(committed.ok).toBe(false);
    if (committed.ok) return;
    expect(committed.error.kind).toBe('revision-conflict');
  });
});

describe('commitDraft: 3-way merge (Scenario C)', () => {
  it('外部が別 property を変更していたら、非競合として自動 merge して Commit できる', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [
      { op: 'update_entity', entityId: 'ff-001', properties: { width: 8 } },
    ]);
    if (!created.ok) throw new Error('draft creation failed');

    // 外部 (GUI 等) が同じ Entity の "別の" property を変更した状況を再現する
    const externallyChanged = JSON.stringify({
      $schema: '../../assets/schemas/user-overrides.schema.json',
      format: 'semiconductor-user-overrides',
      version: '1.0',
      circuit: { moduleDefinitions: [{ moduleName: 'top', symbols: [{ id: 'ff-001', properties: { resetPolarity: 'active-low' } }] }] },
    });
    await writeFile(OVERRIDES_PATH, externallyChanged, 'utf-8');
    invalidateProject(PROJECT_ID);

    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(true);
    if (!committed.ok) return;
    expect(committed.threeWayMerged).toBe(true);

    // 両方の変更が残っている (Draft 側の width と、外部の resetPolarity)
    const written = JSON.parse(await readFile(OVERRIDES_PATH, 'utf-8'));
    const props = written.circuit.moduleDefinitions[0].symbols[0].properties;
    expect(props.width).toBe(8);
    expect(props.resetPolarity).toBe('active-low');
  });
});

describe('commitDraft: 競合検出 (Scenario D)', () => {
  it('外部が同じ property を変更していたら commit-conflict (構造化 conflicts) になり、書き込まない', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [
      { op: 'update_entity', entityId: 'ff-001', properties: { width: 8 } },
    ]);
    if (!created.ok) throw new Error('draft creation failed');

    // 外部が同じ Entity の "同じ" property (width) を別の値へ変更した状況
    const externallyChanged = JSON.stringify({
      $schema: '../../assets/schemas/user-overrides.schema.json',
      format: 'semiconductor-user-overrides',
      version: '1.0',
      circuit: { moduleDefinitions: [{ moduleName: 'top', symbols: [{ id: 'ff-001', properties: { width: 99 } }] }] },
    });
    await writeFile(OVERRIDES_PATH, externallyChanged, 'utf-8');
    invalidateProject(PROJECT_ID);

    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(false);
    if (committed.ok) return;
    if (committed.error.kind !== 'commit-conflict') throw new Error(`expected commit-conflict, got ${committed.error.kind}`);
    expect(committed.error.conflicts).toEqual([
      expect.objectContaining({
        entityId: 'top.ff-001',
        propertyPath: 'properties.width',
        baseValue: undefined,
        currentValue: 99,
        proposedValue: 8,
        conflictType: 'both-modified',
      }),
    ]);

    // Conflict のときは Draft 側の内容で上書きしていない (外部の変更が残る、disk 内容は完全不変)
    const stillExternal = JSON.parse(await readFile(OVERRIDES_PATH, 'utf-8'));
    expect(stillExternal.circuit.moduleDefinitions[0].symbols[0].properties.width).toBe(99);
    expect(await readFile(OVERRIDES_PATH, 'utf-8')).toBe(externallyChanged);
  });

  it('delete vs update: 片方が削除、もう片方が変更していたら commit-conflict になる (削除が黙って勝たない)', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [{ op: 'remove_entity', entityId: 'ff-001' }]);
    if (!created.ok) throw new Error('draft creation failed');

    // 外部は ff-001 を削除せず、properties を変更しただけの状況
    const externallyChanged = JSON.stringify({
      format: 'semiconductor-user-overrides',
      version: '1.0',
      circuit: { moduleDefinitions: [{ moduleName: 'top', symbols: [{ id: 'ff-001', properties: { width: 4 } }] }] },
    });
    await writeFile(OVERRIDES_PATH, externallyChanged, 'utf-8');
    invalidateProject(PROJECT_ID);

    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(false);
    if (committed.ok) return;
    if (committed.error.kind !== 'commit-conflict') throw new Error(`expected commit-conflict, got ${committed.error.kind}`);
    expect(committed.error.conflicts).toEqual([
      expect.objectContaining({ entityId: 'top.ff-001', conflictType: 'delete-vs-update' }),
    ]);
    // disk は不変 (削除が黙って適用されていない)
    expect(await readFile(OVERRIDES_PATH, 'utf-8')).toBe(externallyChanged);
  });

  it('ID collision: 同じ Stable ID を双方が異なる内容で追加したら commit-conflict になる', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [
      { op: 'add_entity', moduleName: 'top', entity: { id: 'ff-999', type: 'ff', variant: 'dff', instanceName: 'u_local', properties: { width: 1 } } },
    ]);
    if (!created.ok) throw new Error('draft creation failed');

    // 外部が同じ Stable ID "ff-999" を、別の instanceName/properties で追加した状況
    const externallyChanged = JSON.stringify({
      format: 'semiconductor-user-overrides',
      version: '1.0',
      circuit: {
        moduleDefinitions: [
          {
            moduleName: 'top',
            symbols: [{ id: 'ff-999', type: 'ff', variant: 'dff', instanceName: 'u_external', properties: { width: 2 } }],
          },
        ],
      },
    });
    await writeFile(OVERRIDES_PATH, externallyChanged, 'utf-8');
    invalidateProject(PROJECT_ID);

    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(false);
    if (committed.ok) return;
    if (committed.error.kind !== 'commit-conflict') throw new Error(`expected commit-conflict, got ${committed.error.kind}`);
    expect(committed.error.conflicts.some((c) => c.entityId === 'top.ff-999')).toBe(true);
  });

  it('Net endpoint 競合: 同じ Net の endpoints を双方が異なる形へ変更したら commit-conflict になる', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [
      { op: 'update_net', moduleName: 'top', netName: 'q', patch: { endpoints: ['u_ff0.Q', '$self.Q', '$self.CLK'] } },
    ]);
    if (!created.ok) throw new Error('draft creation failed');

    // 外部が同じ Net "q" の endpoints を別の形へ変更した状況 (A→B vs A→C)
    const externallyChanged = JSON.stringify({
      format: 'semiconductor-user-overrides',
      version: '1.0',
      circuit: {
        moduleDefinitions: [{ moduleName: 'top', nets: [{ name: 'q', endpoints: ['u_ff0.Q', '$self.Q', 'u_ff0.D'] }] }],
      },
    });
    await writeFile(OVERRIDES_PATH, externallyChanged, 'utf-8');
    invalidateProject(PROJECT_ID);

    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(false);
    if (committed.ok) return;
    if (committed.error.kind !== 'commit-conflict') throw new Error(`expected commit-conflict, got ${committed.error.kind}`);
    expect(committed.error.conflicts.some((c) => c.entityId === 'top.q' && c.propertyPath === 'endpoints')).toBe(true);
  });

  it('Port delete vs Net endpoint edit: Draft が Module Port を削除し、外部がその Port を使う Net の endpoints を変更していても、別フィールド (ports/nets) なので非競合として両方 Commit される', async () => {
    const revision = await rev();
    // Draft: module 'top' の Port "Q" を削除する
    const created = await createDraft(PROJECT_ID, revision, [{ op: 'remove_port', moduleName: 'top', portName: 'Q' }]);
    if (!created.ok) throw new Error('draft creation failed');

    // 外部: 同じ Port "Q" を使っている Net "q" の endpoints を変更する (Port 自体は消していない)
    const externallyChanged = JSON.stringify({
      format: 'semiconductor-user-overrides',
      version: '1.0',
      circuit: {
        moduleDefinitions: [{ moduleName: 'top', nets: [{ name: 'q', endpoints: ['u_ff0.Q', '$self.Q', 'u_ff0.D'] }] }],
      },
    });
    await writeFile(OVERRIDES_PATH, externallyChanged, 'utf-8');
    invalidateProject(PROJECT_ID);

    const committed = await commitDraft(created.draft.draftId, revision);
    // ports 配列と nets 配列は別フィールドなので、Core の keyed merge は競合を検出せず
    // 両方の変更をそのまま Commit する (Port 削除と Net endpoint 変更の組み合わせを
    // 個別のみで検証していたテストを補い、組み合わせでも黙って壊れないことを確認する)
    expect(committed.ok).toBe(true);
    if (!committed.ok) return;
    expect(committed.threeWayMerged).toBe(true);

    const written = JSON.parse(await readFile(OVERRIDES_PATH, 'utf-8'));
    const topDef = written.circuit.moduleDefinitions[0];
    expect(topDef.ports).toEqual([expect.objectContaining({ name: 'Q', $delete: true })]);
    expect(topDef.nets[0].endpoints).toEqual(['u_ff0.Q', '$self.Q', 'u_ff0.D']);

    // Port 削除後も意味モデルの再構築自体は成立する (best-effort: 未解決 endpoint は
    // Problems として報告されるだけで、読み込み自体は失敗しない)
    const reOpened = await openProject(PROJECT_ID);
    expect(reOpened).toBeDefined();
  });

  it('Conflict は Draft を破棄しない (resolve_conflicts で解決してから再 Commit できる)', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [
      { op: 'update_entity', entityId: 'ff-001', properties: { width: 8 } },
    ]);
    if (!created.ok) throw new Error('draft creation failed');

    const externallyChanged = JSON.stringify({
      format: 'semiconductor-user-overrides',
      version: '1.0',
      circuit: { moduleDefinitions: [{ moduleName: 'top', symbols: [{ id: 'ff-001', properties: { width: 99 } }] }] },
    });
    await writeFile(OVERRIDES_PATH, externallyChanged, 'utf-8');
    invalidateProject(PROJECT_ID);

    const firstAttempt = await commitDraft(created.draft.draftId, revision);
    expect(firstAttempt.ok).toBe(false);
    if (firstAttempt.ok) return;
    if (firstAttempt.error.kind !== 'commit-conflict') throw new Error('expected commit-conflict');
    const conflict = firstAttempt.error.conflicts[0]!;

    // Current (外部の 99) を採用して解決する
    const resolved = await resolveDraftConflicts(created.draft.draftId, [
      { entityId: conflict.entityId, propertyPath: conflict.propertyPath, value: conflict.currentValue },
    ]);
    expect(resolved.ok).toBe(true);

    // expectedRevision は Draft 作成時の revision のまま (commitDraft が比較するのは
    // rec.baseRevision であって「今のディスクの revision」ではない)。外部変更との
    // 突き合わせは commitDraft 内部で改めて行われる
    const secondAttempt = await commitDraft(created.draft.draftId, revision);
    expect(secondAttempt.ok).toBe(true);
    if (!secondAttempt.ok) return;

    const written = JSON.parse(await readFile(OVERRIDES_PATH, 'utf-8'));
    expect(written.circuit.moduleDefinitions[0].symbols[0].properties.width).toBe(99);
  });

  it('resolve_conflicts に空の resolutions を渡すと invalid-operation を返す', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [{ op: 'update_entity', entityId: 'ff-001', properties: { width: 8 } }]);
    if (!created.ok) throw new Error('draft creation failed');
    const result = await resolveDraftConflicts(created.draft.draftId, []);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('invalid-operation');
  });
});

describe('checkForChanges (Scenario の外部変更検出)', () => {
  it('変わっていなければ changed: false', async () => {
    const revision = await rev();
    const result = await checkForChanges(PROJECT_ID, revision);
    expect(result).toEqual({ changed: false, oldRevision: revision, newRevision: revision, changedFiles: [] });
  });

  it('外部で変わっていれば changed: true と新しい revision を返す', async () => {
    const revision = await rev();
    await writeFile(
      OVERRIDES_PATH,
      JSON.stringify({ format: 'semiconductor-user-overrides', version: '1.0', circuit: { moduleDefinitions: [] } }),
      'utf-8',
    );
    const result = await checkForChanges(PROJECT_ID, revision);
    expect(result?.changed).toBe(true);
    expect(result?.newRevision).not.toBe(revision);
  });

  it('直前に見た revision なら changedFiles に modified 対象ファイルが載る', async () => {
    const before = await rev(); // openProject を呼んで revision のスナップショットを記憶させる
    await writeFile(
      OVERRIDES_PATH,
      JSON.stringify({ format: 'semiconductor-user-overrides', version: '1.0', circuit: { moduleDefinitions: [] } }),
      'utf-8',
    );
    const result = await checkForChanges(PROJECT_ID, before);
    expect(result?.changedFiles).toEqual([
      { path: 'examples/_mcp-draft-test/user-overrides.json', change: 'modified' },
    ]);
  });

  it('一度も見ていない revision を渡すと changedFiles は空配列になる (changed 自体は判定できる)', async () => {
    const result = await checkForChanges(PROJECT_ID, 'sha256:never-seen-before000');
    expect(result?.changed).toBe(true);
    expect(result?.changedFiles).toEqual([]);
  });
});

describe('discardDraft', () => {
  it('破棄した Draft は Commit できなくなる', async () => {
    const revision = await rev();
    const created = await createDraft(PROJECT_ID, revision, [{ op: 'update_entity', entityId: 'ff-001', properties: { width: 3 } }]);
    if (!created.ok) throw new Error('draft creation failed');

    expect(discardDraft(created.draft.draftId)).toBe(true);
    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(false);
  });
});

/**
 * MCP-Write Deferred Scope の解消: add/update/remove_constraint。
 * override 層の `drawing.layoutConstraints` (ConstraintJson[]) を Stable-ID Patch から
 * 直接操作できることを、実際に commit → 再読込 → 内容一致まで確認する
 * (GUI の Inspector 整列/等間隔・JSON エディタが書くのと同じ場所)。
 */
describe('add_constraint / update_constraint / remove_constraint', () => {
  it('add_constraint で override 層に ConstraintJson が追加され、commit 後に実ファイルへ反映される', async () => {
    const revision = await rev();
    const constraint: PatchOperation = {
      op: 'add_constraint',
      constraint: { id: 'c-align-1', type: 'align', entities: ['ff-001'], alignment: 'left' },
    };
    const created = await createDraft(PROJECT_ID, revision, [constraint]);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    // commit 前は実ファイルに書かれていない
    expect(await readFile(OVERRIDES_PATH, 'utf-8')).toBe(originalOverridesText);

    const committed = await commitDraft(created.draft.draftId, revision);
    expect(committed.ok).toBe(true);

    const onDisk = JSON.parse(await readFile(OVERRIDES_PATH, 'utf-8'));
    const found = (onDisk.drawing?.layoutConstraints ?? []).find((c: { id: string }) => c.id === 'c-align-1');
    expect(found).toMatchObject({ id: 'c-align-1', type: 'align', entities: ['ff-001'], alignment: 'left' });

    // 再度 open しても同じ内容が読める (Reload round trip)
    const reopened = await openProject(PROJECT_ID);
    const reloaded = (reopened!.loaded.resolved.drawing.layoutConstraints ?? []).find((c) => c.id === 'c-align-1');
    expect(reloaded).toBeDefined();
  });

  it('update_constraint で既存 constraint のフィールドだけ変わる (他フィールドは保持)', async () => {
    // まず add_constraint で作る
    const rev1 = await rev();
    const created1 = await createDraft(PROJECT_ID, rev1, [
      { op: 'add_constraint', constraint: { id: 'c-align-2', type: 'align', entities: ['ff-001'], alignment: 'left', strength: 'strong' } },
    ]);
    if (!created1.ok) throw new Error('setup draft failed');
    const commit1 = await commitDraft(created1.draft.draftId, rev1);
    expect(commit1.ok).toBe(true);

    const rev2 = await rev();
    const created2 = await createDraft(PROJECT_ID, rev2, [
      { op: 'update_constraint', constraintId: 'c-align-2', patch: { alignment: 'right' } },
    ]);
    expect(created2.ok).toBe(true);
    if (!created2.ok) return;
    const commit2 = await commitDraft(created2.draft.draftId, rev2);
    expect(commit2.ok).toBe(true);

    const onDisk = JSON.parse(await readFile(OVERRIDES_PATH, 'utf-8'));
    const found = onDisk.drawing.layoutConstraints.find((c: { id: string }) => c.id === 'c-align-2');
    expect(found).toMatchObject({ id: 'c-align-2', type: 'align', entities: ['ff-001'], alignment: 'right', strength: 'strong' });
  });

  it('存在しない constraintId への update_constraint は invalid-operation を返す', async () => {
    const revision = await rev();
    const result = await createDraft(PROJECT_ID, revision, [
      { op: 'update_constraint', constraintId: 'does-not-exist', patch: { alignment: 'right' } },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('invalid-operation');
  });

  it('remove_constraint で override 層から取り除かれる', async () => {
    const rev1 = await rev();
    const created1 = await createDraft(PROJECT_ID, rev1, [
      { op: 'add_constraint', constraint: { id: 'c-align-3', type: 'align', entities: ['ff-001'], alignment: 'left' } },
    ]);
    if (!created1.ok) throw new Error('setup draft failed');
    await commitDraft(created1.draft.draftId, rev1);

    const rev2 = await rev();
    const created2 = await createDraft(PROJECT_ID, rev2, [{ op: 'remove_constraint', constraintId: 'c-align-3' }]);
    expect(created2.ok).toBe(true);
    if (!created2.ok) return;
    const commit2 = await commitDraft(created2.draft.draftId, rev2);
    expect(commit2.ok).toBe(true);

    const onDisk = JSON.parse(await readFile(OVERRIDES_PATH, 'utf-8'));
    expect((onDisk.drawing?.layoutConstraints ?? []).some((c: { id: string }) => c.id === 'c-align-3')).toBe(false);
  });
});
