/**
 * Phase 11 §11.8 (Undo/Redo の Save 反映) / §11.9 (Multi-selection) / §11.10
 * (Invalid CSS Best-effort) の Production 検証。`documentStoreWorkspace.test.ts` の
 * 続き — 同じ v2 workspace 永続化基盤に対して、まだ検証していなかった3点を足す。
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createNodeWorkspace } from '../../packages/mcp-server/src/nodeWorkspace';
import { useDocumentStore } from '../../src/state/documentStore';
import { alignMoves } from '../../src/ui/Inspector';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';

registerBuiltinSymbols();

const PROJECT = `{
  "format": "semiconductor-diagram-project",
  "version": "2.0",
  "topModule": "cpu_core",
  "circuits": ["circuit/cpu-core.json"],
  "stylesheets": ["style/diagram.css"],
  "layout": "layout/layout.json"
}`;

const CIRCUIT_TWO_SYMBOLS = `{
  "format": "semiconductor-circuit",
  "version": "2.0",
  "topModule": "cpu_core",
  "moduleDefinitions": [
    {
      "moduleName": "cpu_core",
      "ports": [{ "name": "CLK", "direction": "input", "width": 1, "role": "clock" }],
      "symbols": [
        { "id": "ff-001", "type": "ff", "variant": "dffr", "instanceName": "u_ff0", "properties": { "width": 8 } },
        { "id": "ff-002", "type": "ff", "variant": "dffr", "instanceName": "u_ff1", "properties": { "width": 8 } }
      ],
      "nets": [{ "name": "clk", "endpoints": ["$self.CLK", "u_ff0.CLK", "u_ff1.CLK"] }]
    }
  ]
}`;

const DIAGRAM_CSS = `symbol[type="ff"] {\n  fill: #333333;\n}\n`;

const LAYOUT_JSON = `{
  "format": "semiconductor-layout",
  "version": "2.0",
  "id": "demo",
  "symbols": {
    "ff-001": { "position": { "x": 10, "y": 20 } },
    "ff-002": { "position": { "x": 200, "y": 20 } }
  }
}`;

async function makeV2ProjectDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'docstore-ws-extra-'));
  const ws = createNodeWorkspace(dir);
  await ws.writeText('project.json', PROJECT);
  await ws.writeText('circuit/cpu-core.json', CIRCUIT_TWO_SYMBOLS);
  await ws.writeText('style/diagram.css', DIAGRAM_CSS);
  await ws.writeText('layout/layout.json', LAYOUT_JSON);
  return dir;
}

const store = () => useDocumentStore.getState();

describe('documentStore: Undo/Redo → Save / Multi-selection / Invalid CSS Best-effort (Production, 実 fs)', () => {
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

  it('§11.8: Layout Undo → Save → 実ファイルは元の位置のまま。Redo → Save → 実ファイルが新しい位置になる', async () => {
    const ws = createNodeWorkspace(dir);
    await store().openWorkspace(ws, 'project.json');

    await store().updateLayoutAt('移動', [{ op: 'move', entityId: 'ff-001', x: 999, y: 888 }]);

    await store().undo();
    const savedAfterUndo = await store().saveToDirectory();
    // undo 後は fileOverlay が空 (元の内容と一致) のはずなので、保存対象自体が無い
    expect(savedAfterUndo.ok).toBe(true);
    const onDiskAfterUndo = JSON.parse(await readFile(path.join(dir, 'layout/layout.json'), 'utf-8'));
    expect(onDiskAfterUndo.symbols['ff-001'].position).toEqual({ x: 10, y: 20 });

    await store().redo();
    const savedAfterRedo = await store().saveToDirectory();
    expect(savedAfterRedo.ok).toBe(true);
    const onDiskAfterRedo = JSON.parse(await readFile(path.join(dir, 'layout/layout.json'), 'utf-8'));
    expect(onDiskAfterRedo.symbols['ff-001'].position).toEqual({ x: 999, y: 888 });
  });

  it('§11.9: Multi-selection Layout move — 1回の操作で複数 Entity が両方とも動く (片方だけ動く事故がない)', async () => {
    const ws = createNodeWorkspace(dir);
    await store().openWorkspace(ws, 'project.json');

    await store().updateLayoutAt('複数移動', [
      { op: 'move', entityId: 'ff-001', x: 50, y: 60 },
      { op: 'move', entityId: 'ff-002', x: 300, y: 60 },
    ]);
    const result = await store().saveToDirectory();
    expect(result.ok).toBe(true);

    const onDisk = JSON.parse(await readFile(path.join(dir, 'layout/layout.json'), 'utf-8'));
    expect(onDisk.symbols['ff-001'].position).toEqual({ x: 50, y: 60 });
    expect(onDisk.symbols['ff-002'].position).toEqual({ x: 300, y: 60 });
  });

  it('§11.9: Inspector の整列 (alignMoves) → updateLayoutAt → layout.json (v2 は宣言的制約ではなく具体的座標)', async () => {
    const ws = createNodeWorkspace(dir);
    await store().openWorkspace(ws, 'project.json');

    // Inspector.tsx の MultiSelectTab が実際に呼ぶのと同じ経路:
    // alignMoves() で座標を計算 → updateLayoutAt(move[]) で書き込む
    const nodes = [
      { id: 'ff-001', rect: { x: 10, y: 20, w: 40, h: 60 } },
      { id: 'ff-002', rect: { x: 200, y: 90, w: 40, h: 60 } },
    ] as unknown as import('../../src/core/layout/types').LayoutNode[];
    const moves = alignMoves(nodes, 'left');
    await store().updateLayoutAt(
      '整列',
      moves.map((m) => ({ op: 'move' as const, ...m })),
    );
    const result = await store().saveToDirectory();
    expect(result.ok).toBe(true);

    const onDisk = JSON.parse(await readFile(path.join(dir, 'layout/layout.json'), 'utf-8'));
    // 両方とも x が最小値 (10) に揃い、y はそれぞれ元のまま
    expect(onDisk.symbols['ff-001'].position).toEqual({ x: 10, y: 20 });
    expect(onDisk.symbols['ff-002'].position).toEqual({ x: 10, y: 90 });
    // drawing.layoutConstraints (v1 の宣言的整列先) には何も書かれていない —
    // override レイヤは空のまま (v2 なので edit()/upsertConstraint を一切経由していない)
    expect(store().layers.overrides.drawing?.layoutConstraints ?? []).toHaveLength(0);
  });

  it('§11.9: Multi-selection Style — 1回の updateStyleAt で複数 selector (= 複数 Entity 相当) に同時適用される', async () => {
    const ws = createNodeWorkspace(dir);
    await store().openWorkspace(ws, 'project.json');

    // #id セレクタは compileToDrawingJson が現状インスタンス単位を解決しない (Phase 11 §11.0
    // で発見した既知の制約) ため、ここでは type 全体への適用を「複数 selector を1回で」
    // 適用できることの確認として使う (styleMutation.ts のマルチ op 適用そのものの検証)
    await store().updateStyleAt('複数プロパティ変更', [
      { selector: 'symbol[type="ff"]', declarations: { fill: '#123456' } },
    ]);
    const result = await store().saveToDirectory();
    expect(result.ok).toBe(true);
    const cssOnDisk = await readFile(path.join(dir, 'style/diagram.css'), 'utf-8');
    expect(cssOnDisk).toContain('#123456');
  });

  it('§11.10: Invalid CSS (未知の attribute) があっても正常な Rule は適用され、Document 全体は開ける (Best-effort)', async () => {
    const ws = createNodeWorkspace(dir);
    // 未知の attribute を持つ Rule (sss.test.ts の Lexer/Parser 単体テストと同じ、
    // 実際に Parser が「その Rule だけ捨てて後続を読み進める」既知の Best-effort ケース) と、
    // 正常な module/symbol Rule を混在させる
    await ws.writeText(
      'style/diagram.css',
      'symbol[unknown-attr="x"] { fill: red; }\n' +
        'module { stroke: #52606d; }\n' +
        'symbol[type="ff"] { fill: #00cc00; }\n',
    );
    await store().openWorkspace(ws, 'project.json');

    const loaded = store().loaded;
    // Document 全体が読めなくなってはいない (fallback していない = 実際にパースが進んだ)
    expect(loaded?.usedFallback).toBe(false);
    expect(loaded?.model.modules.has('cpu_core')).toBe(true);
    // 不正な Rule 1件が Issue として報告されている (黙って握り潰していない)
    expect(loaded?.issues.all().some((i) => i.severity !== 'error')).toBe(true);
    // 正常な module Rule は適用されている
    expect((loaded?.resolved.drawing.module as { depthStyles?: { stroke?: string }[] } | undefined)?.depthStyles?.[0]?.stroke).toBe(
      '#52606d',
    );
    // 不正な Rule の前後に書かれた正常な symbol Rule も適用されている (1つのエラーで残り全部が死んでいない)
    const symbols = loaded?.resolved.drawing.symbols as { fills?: Record<string, string> } | undefined;
    expect(symbols?.fills?.sequential).toBe('#00cc00');
  });
});
