/**
 * Phase 11 §11.B〜§11.F: documentStore.ts の v2 workspace 永続化 Production 検証。
 *
 * ここが今回の Phase 11 監査で判明した「GUI に実ファイル永続化が一つも無かった」
 * ギャップを埋める部分の核心なので、GUI コンポーネントを介さずストア API を直接叩き、
 * 実ディレクトリ (Node fs、`createNodeWorkspace`) に対して実際に読み書きされることを
 * unit test 止まりでなく検証する。Browser (`browserWorkspace.ts`) 自体は
 * `FileSystemDirectoryHandle` が Node に無いためここでは検証できないが、
 * `ProjectWorkspace` インタフェースを共有しているため、ここで通した経路
 * (documentStore 側のロジック) は Browser 実装でもそのまま動く。
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createNodeWorkspace } from '../../packages/mcp-server/src/nodeWorkspace';
import { moveSymbolsToModule } from '../../src/interaction/hierarchyMove';
import { useDocumentStore } from '../../src/state/documentStore';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import { addJunctionMutator, moveJunctionMutator } from '../../src/interaction/junctionEdit';

registerBuiltinSymbols();

const PROJECT = `{
  "format": "semiconductor-diagram-project",
  "version": "2.0",
  "topModule": "cpu_core",
  "circuits": ["circuit/cpu-core.json"],
  "stylesheets": ["style/diagram.css"],
  "layout": "layout/layout.json"
}`;

const CIRCUIT = `{
  "format": "semiconductor-circuit",
  "version": "2.0",
  "topModule": "cpu_core",
  "moduleDefinitions": [
    {
      "moduleName": "cpu_core",
      "ports": [{ "name": "CLK", "direction": "input", "width": 1, "role": "clock" }],
      "symbols": [
        { "id": "ff-001", "type": "ff", "variant": "dffr", "instanceName": "u_pipe_ff", "properties": { "width": 32 } },
        { "id": "ff-002", "type": "ff", "variant": "dffr", "instanceName": "u_spare_ff", "properties": { "width": 1 } }
      ],
      "nets": [{ "name": "clk", "endpoints": ["$self.CLK", "u_pipe_ff.CLK"] }]
    },
    {
      "moduleName": "pipeline_stage",
      "ports": [],
      "symbols": [],
      "nets": []
    }
  ]
}`;

const DIAGRAM_CSS = `symbol[type="ff"] {\n  fill: #333333;\n}\n`;

const LAYOUT_JSON = `{
  "format": "semiconductor-layout",
  "version": "2.0",
  "id": "demo",
  "symbols": { "ff-001": { "position": { "x": 10, "y": 20 } } }
}`;

async function makeV2ProjectDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'docstore-ws-test-'));
  const ws = createNodeWorkspace(dir);
  await ws.writeText('project.json', PROJECT);
  await ws.writeText('circuit/cpu-core.json', CIRCUIT);
  await ws.writeText('style/diagram.css', DIAGRAM_CSS);
  await ws.writeText('layout/layout.json', LAYOUT_JSON);
  return dir;
}

const store = () => useDocumentStore.getState();

describe('documentStore: v2 ProjectWorkspace persistence (Production, 実 fs)', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await makeV2ProjectDir();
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
    store().setPortProvider(createPortProvider(DEFAULT_SYMBOL_STYLE));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('openWorkspace で v2 判定・layout/style パス・openedRevision が揃う', async () => {
    const ws = createNodeWorkspace(dir);
    await store().openWorkspace(ws, 'project.json');
    const s = store();
    expect(s.isV2).toBe(true);
    expect(s.layoutFilePath).toBe('layout/layout.json');
    expect(s.styleFilePath).toBe('style/diagram.css');
    expect(s.openedRevision).toBeDefined();
    expect(s.loaded?.model.modules.has('cpu_core')).toBe(true);
  });

  it('overrideファイルの無いv2でもPresentation編集を新規overrideへ保存できる', async () => {
    const ws = createNodeWorkspace(dir);
    await store().openWorkspace(ws, 'project.json');
    await store().edit('Net label edit', (current) => ({
      ...current,
      drawing: { ...(current.drawing ?? {}), netLabels: [{ id: 'l1', netId: 'clk', anchor: { x: 40, y: 50 } }] },
    }));
    expect((await store().saveToDirectory()).ok).toBe(true);
    const project = JSON.parse(await readFile(path.join(dir, 'project.json'), 'utf8')) as { drawing?: { overrides?: string[] } };
    expect(project.drawing?.overrides).toEqual(['user-overrides.json']);
    const overrides = JSON.parse(await readFile(path.join(dir, 'user-overrides.json'), 'utf8')) as { drawing?: { netLabels?: unknown[] } };
    expect(overrides.drawing?.netLabels).toEqual([{ id: 'l1', netId: 'clk', anchor: { x: 40, y: 50 } }]);
  });

  it('v2 Junction追加・移動をsourceへ保存し、Undo/Redoで同じIDと座標を復元する', async () => {
    const ws = createNodeWorkspace(dir);
    await store().openWorkspace(ws, 'project.json');

    await store().editCircuitAt('Junction 追加: clk', addJunctionMutator('cpu_core', 'clk', 0, 0.25, { x: 25, y: 10 }));
    const getJunction = () => store().loaded!.resolved.circuit.moduleDefinitions[0]!.nets[0]!.junctions![0]!;
    expect(getJunction()).toMatchObject({ id: 'jct-001', mode: 'segment-relative', segment: 0, t: 0.25, at: { x: 25, y: 10 } });
    expect(store().fileOverlay['circuit/cpu-core.json']).toContain('jct-001');

    await store().editCircuitAt('Junction 移動: clk', moveJunctionMutator('cpu_core', 'clk', 'jct-001', { x: 44, y: 12 }));
    expect(getJunction()).toMatchObject({ id: 'jct-001', mode: 'absolute', at: { x: 44, y: 12 } });

    await store().undo();
    expect(getJunction()).toMatchObject({ id: 'jct-001', mode: 'segment-relative', at: { x: 25, y: 10 } });
    await store().redo();
    expect(getJunction()).toMatchObject({ id: 'jct-001', mode: 'absolute', at: { x: 44, y: 12 } });
    expect(JSON.parse(store().fileOverlay['circuit/cpu-core.json']!).moduleDefinitions[0].nets[0].junctions[0]).toMatchObject({
      id: 'jct-001', mode: 'absolute', at: { x: 44, y: 12 },
    });
    expect((await store().saveToDirectory()).ok).toBe(true);
    await store().openWorkspace(ws, 'project.json');
    expect(store().loaded!.resolved.circuit.moduleDefinitions[0]!.nets[0]!.junctions![0]).toMatchObject({
      id: 'jct-001', mode: 'absolute', at: { x: 44, y: 12 },
    });
  });

  it('S1: updateStyleAt → 即座に loaded (Canvas 相当) へ反映 → saveToDirectory → 実ファイル diagram.css を再読込して確認', async () => {
    const ws = createNodeWorkspace(dir);
    await store().openWorkspace(ws, 'project.json');

    await store().updateStyleAt('Fill 変更', [{ selector: 'symbol[type="ff"]', declarations: { fill: '#ff00ff' } }]);
    // 保存前でも Canvas 相当の loaded にはオーバーレイが反映されている
    // (symbol[type="ff"] の fill は compile.ts の FILL_CATEGORY により symbols.fills.sequential へ畳み込まれる)
    const symbols = store().loaded?.resolved.drawing.symbols as { fills?: Record<string, string> } | undefined;
    expect(symbols?.fills?.sequential).toBe('#ff00ff');
    expect(store().fileOverlay['style/diagram.css']).toContain('#ff00ff');

    const result = await store().saveToDirectory();
    expect(result.ok).toBe(true);
    expect(store().fileOverlay).toEqual({});

    // GUI の in-memory state ではなく、実ファイルを読み直して確認する
    const onDisk = await readFile(path.join(dir, 'style/diagram.css'), 'utf-8');
    expect(onDisk).toContain('#ff00ff');

    await store().openWorkspace(ws, 'project.json');
    const reopenedSymbols = store().loaded?.resolved.drawing.symbols as { fills?: Record<string, string> } | undefined;
    expect(reopenedSymbols?.fills?.sequential).toBe('#ff00ff');
  });

  it('階層移動 → saveToDirectory → 再読込後も移動先Definitionを復元する', async () => {
    const ws = createNodeWorkspace(dir);
    await store().openWorkspace(ws, 'project.json');

    await store().editCircuitAt('階層移動', (current) => {
      const result = moveSymbolsToModule(current, ['ff-002'], 'pipeline_stage');
      return result.ok ? result.circuit : current;
    });
    expect(store().loaded?.model.modules.get('pipeline_stage')?.symbols.map((symbol) => symbol.id)).toEqual(['ff-002']);

    const result = await store().saveToDirectory();
    expect(result.ok).toBe(true);
    const onDisk = JSON.parse(await readFile(path.join(dir, 'circuit/cpu-core.json'), 'utf-8'));
    expect(onDisk.moduleDefinitions.find((module: { moduleName: string }) => module.moduleName === 'pipeline_stage').symbols)
      .toEqual([expect.objectContaining({ id: 'ff-002' })]);

    await store().openWorkspace(ws, 'project.json');
    expect(store().loaded?.model.modules.get('pipeline_stage')?.symbols.map((symbol) => symbol.id)).toEqual(['ff-002']);
  });

  it('複数Guideをlayout.jsonへ保存し、再読込後も位置を復元する', async () => {
    const ws = createNodeWorkspace(dir);
    await store().openWorkspace(ws, 'project.json');
    await store().updateGuidesAt('ガイド追加', [
      { id: 'guide-v-1', orientation: 'vertical', position: 320 },
      { id: 'guide-h-1', orientation: 'horizontal', position: 240 },
    ]);
    expect(store().loaded?.resolved.drawing.guides).toHaveLength(2);

    const result = await store().saveToDirectory();
    expect(result.ok).toBe(true);
    const onDisk = JSON.parse(await readFile(path.join(dir, 'layout/layout.json'), 'utf-8'));
    expect(onDisk.guides).toHaveLength(2);

    await store().openWorkspace(ws, 'project.json');
    expect(store().loaded?.resolved.drawing.guides?.map((guide) => guide.id)).toEqual(['guide-v-1', 'guide-h-1']);
  });

  it('S2: updateLayoutAt → saveToDirectory → layout.json に反映され、drawing.layoutConstraints (v1 destination) には書かれない', async () => {
    const ws = createNodeWorkspace(dir);
    await store().openWorkspace(ws, 'project.json');

    await store().updateLayoutAt('移動', [{ op: 'move', entityId: 'ff-001', x: 500, y: 600 }]);
    const result = await store().saveToDirectory();
    expect(result.ok).toBe(true);

    const onDisk = JSON.parse(await readFile(path.join(dir, 'layout/layout.json'), 'utf-8'));
    expect(onDisk.symbols['ff-001'].position).toEqual({ x: 500, y: 600 });

    // v1 の旧永続化先には一切書かれていない (project.json 自体が変化していないことで確認)
    const projectOnDisk = await readFile(path.join(dir, 'project.json'), 'utf-8');
    expect(projectOnDisk).toBe(PROJECT);
  });

  it('Undo/Redo: Style 変更を個別に取り消し・やり直しできる (Document state ベース)', async () => {
    const ws = createNodeWorkspace(dir);
    await store().openWorkspace(ws, 'project.json');

    await store().updateStyleAt('Fill 変更', [{ selector: 'symbol[type="ff"]', declarations: { fill: '#111111' } }]);
    const fills = () => store().loaded?.resolved.drawing.symbols as { fills?: Record<string, string> } | undefined;
    expect(fills()?.fills?.sequential).toBe('#111111');

    await store().undo();
    expect(fills()?.fills?.sequential).not.toBe('#111111');
    expect(store().fileOverlay['style/diagram.css']).toBeUndefined();

    await store().redo();
    expect(fills()?.fills?.sequential).toBe('#111111');
  });

  it('11.F: 保存前に外部プロセスがファイルを書き換えたら external-modification で保存を止める (無言上書きしない)', async () => {
    const ws = createNodeWorkspace(dir);
    await store().openWorkspace(ws, 'project.json');

    await store().updateStyleAt('Fill 変更', [{ selector: 'symbol[type="ff"]', declarations: { fill: '#222222' } }]);

    // 外部 (MCP や別プロセス相当) が同じファイルを書き換える
    await ws.writeText('style/diagram.css', `${DIAGRAM_CSS}\n/* external edit */\n`);

    const result = await store().saveToDirectory();
    expect(result).toEqual({ ok: false, error: 'external-modification' });

    // 実際に上書きされていないこと (外部編集がそのまま残っている)
    const onDisk = await readFile(path.join(dir, 'style/diagram.css'), 'utf-8');
    expect(onDisk).toContain('/* external edit */');
    expect(onDisk).not.toContain('#222222');
  });
});
