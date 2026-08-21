/**
 * 往復 (round trip) と rename の検証。
 *
 * Checklist:
 *   - 保存→再読込で階層・接続・Waypoint・Junction・制約・表示設定を保持
 *   - Instance/Port rename で接続文字列を一括更新
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { IssueCollector } from '../../src/core/issues/issues';
import { buildFrom, loadProject, type FileReader } from '../../src/core/document/load';
import { layoutDiagram } from '../../src/core/layout/layout';
import { resolveLayoutSettings } from '../../src/core/layout/settings';
import { flatten } from '../../src/core/layout/types';
import { exportSvg } from '../../src/core/io/svgExport';
import { renameInstance, renameModule, renamePort } from '../../src/core/io/rename';
import { createAutosaver, createStore, AUTOSAVE_KEY } from '../../src/core/io/persist';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import type { CircuitJson } from '../../src/core/model/types';

registerBuiltinSymbols();

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const read: FileReader = (p) => readFile(path.join(ROOT, p), 'utf8');
const provider = () => createPortProvider(DEFAULT_SYMBOL_STYLE);

async function load() {
  return loadProject('examples/project.json', read, { portProvider: provider() });
}

describe('保存 → 再読込 (Checklist: JSON/保存)', () => {
  it('circuit を書き出して読み直しても同じ意味モデルになる', async () => {
    const first = await load();

    // 保存相当: 解決済み circuit を JSON 文字列へ
    const saved = JSON.stringify(first.resolved.circuit, null, 2);
    const reread = JSON.parse(saved) as CircuitJson;

    const issues = new IssueCollector();
    const second = buildFrom({ circuit: reread }, undefined, issues, { portProvider: provider() });

    expect(second.model.modules.size).toBe(first.model.modules.size);
    expect(second.model.topModule).toBe(first.model.topModule);

    for (const [name, m1] of first.model.modules) {
      const m2 = second.model.modules.get(name)!;
      expect(m2, name).toBeDefined();
      // 階層
      expect(m2.symbols.map((s) => s.id)).toEqual(m1.symbols.map((s) => s.id));
      // 接続
      expect(m2.nets.map((n) => n.endpoints.map((e) => e.endpoint.raw))).toEqual(
        m1.nets.map((n) => n.endpoints.map((e) => e.endpoint.raw)),
      );
      // Port
      expect(m2.ports.map((p) => p.name)).toEqual(m1.ports.map((p) => p.name));
    }
  });

  it('Waypoint / Junction / 制約 / 表示設定が保持される', async () => {
    const first = await load();

    // 図面固有の情報を足してから往復させる
    const circuit = structuredClone(first.resolved.circuit);
    const core = circuit.moduleDefinitions.find((m) => m.moduleName === 'cpu_core')!;
    const dout = core.nets.find((n) => n.name === 'dout')!;
    dout.waypoints = [{ x: 100, y: 40 }];
    dout.junctions = [{ id: 'j1', mode: 'segment-relative', segment: 0, t: 0.5 }];

    const drawing = structuredClone(first.resolved.drawing);

    const saved = { circuit: JSON.stringify(circuit), drawing: JSON.stringify(drawing) };
    const issues = new IssueCollector();
    const second = buildFrom(
      { circuit: JSON.parse(saved.circuit), drawingDefaults: JSON.parse(saved.drawing) },
      undefined,
      issues,
      { portProvider: provider() },
    );

    const net = second.model.modules.get('cpu_core')!.nets.find((n) => n.name === 'dout')!;
    expect(net.waypoints).toEqual([{ x: 100, y: 40 }]);
    expect(net.junctions).toEqual([{ id: 'j1', mode: 'segment-relative', segment: 0, t: 0.5 }]);

    // 制約
    expect((second.resolved.drawing.layoutConstraints ?? []).map((c) => c.id)).toEqual([
      'ff_align',
      'ff_spacing',
    ]);
    // 表示設定
    expect(second.resolved.drawing.signalVisibility?.['reset']).toBe('hidden');
    expect(second.resolved.drawing.modulePorts?.presentation).toBe('inset-tab');
  });

  it('未知のキーも往復で失われない', async () => {
    const first = await load();
    const circuit = structuredClone(first.resolved.circuit);
    // スキーマに無いキーを足す (additionalProperties: true)
    (circuit as Record<string, unknown>)['xCustomTool'] = { note: '社内ツール用' };

    const reread = JSON.parse(JSON.stringify(circuit)) as Record<string, unknown>;
    expect(reread['xCustomTool']).toEqual({ note: '社内ツール用' });
  });

  it('往復しても図の形が変わらない', async () => {
    const first = await load();
    const drawing = first.resolved.drawing;

    const l1 = layoutDiagram(first.model, drawing, new IssueCollector())!;

    const reread = JSON.parse(JSON.stringify(first.resolved.circuit)) as CircuitJson;
    const second = buildFrom({ circuit: reread }, undefined, new IssueCollector(), {
      portProvider: provider(),
    });
    const l2 = layoutDiagram(second.model, drawing, new IssueCollector())!;

    expect(l2.size).toEqual(l1.size);
    expect(flatten(l2.root).map((n) => `${n.id}@${n.rect.x},${n.rect.y}`)).toEqual(
      flatten(l1.root).map((n) => `${n.id}@${n.rect.x},${n.rect.y}`),
    );
  });
});

describe('Instance rename (Checklist 明記項目)', () => {
  it('接続文字列を一括更新する', async () => {
    const { resolved } = await load();
    const result = renameInstance(resolved.circuit, 'cpu_core', 'u_ff0', 'u_ff_renamed');

    expect(result.problems).toEqual([]);
    const core = result.circuit.moduleDefinitions.find((m) => m.moduleName === 'cpu_core')!;

    expect(core.symbols.find((s) => s.id === 'ff-001')!.instanceName).toBe('u_ff_renamed');

    // u_ff0 を参照していた端点がすべて追随している
    const endpoints = core.nets.flatMap((n) => n.endpoints);
    expect(endpoints.filter((e) => e.startsWith('u_ff0.'))).toHaveLength(0);
    expect(endpoints.filter((e) => e.startsWith('u_ff_renamed.')).length).toBeGreaterThan(0);
  });

  it('rename 後も意味モデルが壊れない', async () => {
    const { resolved } = await load();
    const result = renameInstance(resolved.circuit, 'cpu_core', 'u_ff0', 'u_ff_renamed');

    const issues = new IssueCollector();
    const model = buildFrom({ circuit: result.circuit }, undefined, issues, {
      portProvider: provider(),
    });

    expect(issues.bySeverity('error'), JSON.stringify(issues.bySeverity('error'))).toHaveLength(0);
    const core = model.model.modules.get('cpu_core')!;
    expect(core.symbolsByInstanceName.has('u_ff_renamed')).toBe(true);
    for (const net of core.nets) expect(net.dropped, net.name).toHaveLength(0);
  });

  it('重複する名前は拒否する', async () => {
    const { resolved } = await load();
    const result = renameInstance(resolved.circuit, 'cpu_core', 'u_ff0', 'u_mux0');

    expect(result.problems.length).toBeGreaterThan(0);
    expect(result.updated).toBe(0);
    // 元の circuit は変わらない
    expect(result.circuit).toBe(resolved.circuit);
  });

  it('識別子として不正な名前は拒否する', async () => {
    const { resolved } = await load();
    expect(renameInstance(resolved.circuit, 'cpu_core', 'u_ff0', '0bad').problems.length)
      .toBeGreaterThan(0);
    expect(renameInstance(resolved.circuit, 'cpu_core', 'u_ff0', 'has space').problems.length)
      .toBeGreaterThan(0);
  });

  it('存在しない Instance は拒否する', async () => {
    const { resolved } = await load();
    expect(renameInstance(resolved.circuit, 'cpu_core', 'nope', 'x').problems.length)
      .toBeGreaterThan(0);
  });
});

describe('Port rename (Checklist 明記項目)', () => {
  it('$self 参照と親側の参照を両方更新する', async () => {
    const { resolved } = await load();
    // cpu_core.DATA_OUT を rename。soc_top 側の u_core.DATA_OUT も直る必要がある
    const result = renamePort(resolved.circuit, 'cpu_core', 'DATA_OUT', 'RESULT');

    expect(result.problems).toEqual([]);

    const core = result.circuit.moduleDefinitions.find((m) => m.moduleName === 'cpu_core')!;
    expect(core.ports.map((p) => p.name)).toContain('RESULT');
    expect(core.nets.flatMap((n) => n.endpoints)).toContain('$self.RESULT');

    // 親側 (soc_top) の端点も追随している。ここが取りこぼしやすい
    const top = result.circuit.moduleDefinitions.find((m) => m.moduleName === 'soc_top')!;
    const endpoints = top.nets.flatMap((n) => n.endpoints);
    expect(endpoints).toContain('u_core.RESULT');
    expect(endpoints).not.toContain('u_core.DATA_OUT');
  });

  it('Port rename 後も接続が解決できる', async () => {
    const { resolved } = await load();
    const result = renamePort(resolved.circuit, 'cpu_core', 'DATA_OUT', 'RESULT');

    const issues = new IssueCollector();
    const model = buildFrom({ circuit: result.circuit }, undefined, issues, {
      portProvider: provider(),
    });

    expect(issues.bySeverity('error'), JSON.stringify(issues.bySeverity('error'))).toHaveLength(0);
    for (const m of model.model.modules.values()) {
      for (const net of m.nets) expect(net.dropped, `${m.name}.${net.name}`).toHaveLength(0);
    }
  });

  it('Clock Domain の参照も追随する', async () => {
    const { resolved } = await load();
    // soc_top.clk_a は clockDomains から $self.clk_a として参照されている
    const result = renamePort(resolved.circuit, 'soc_top', 'clk_a', 'clock_a');

    expect(result.circuit.clockDomains?.find((d) => d.id === 'clk_a')?.clock).toBe('$self.clock_a');
  });

  it('既存の Port 名との衝突を拒否する', async () => {
    const { resolved } = await load();
    expect(renamePort(resolved.circuit, 'cpu_core', 'DATA_IN', 'DATA_OUT').problems.length)
      .toBeGreaterThan(0);
  });
});

describe('Module rename', () => {
  it('参照している Instance と topModule を追随させる', async () => {
    const { resolved } = await load();
    const result = renameModule(resolved.circuit, 'cpu_core', 'cpu');

    expect(result.problems).toEqual([]);
    expect(result.circuit.moduleDefinitions.map((m) => m.moduleName)).toContain('cpu');

    const top = result.circuit.moduleDefinitions.find((m) => m.moduleName === 'soc_top')!;
    const inst = top.symbols.find((s) => s.id === 'core-001')!;
    expect(inst.moduleDefinition).toBe('cpu');
  });

  it('topModule を rename したら参照も直る', async () => {
    const { resolved } = await load();
    const result = renameModule(resolved.circuit, 'soc_top', 'chip_top');
    expect(result.circuit.topModule).toBe('chip_top');
  });
});

describe('SVG エクスポート', () => {
  it('妥当な SVG を出力する', async () => {
    const { model, resolved } = await load();
    const layout = layoutDiagram(model, resolved.drawing, new IssueCollector())!;
    const svg = exportSvg(layout, resolveLayoutSettings(resolved.drawing));

    expect(svg.startsWith('<?xml')).toBe(true);
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('viewBox=');
  });

  it('図の中身が入っている', async () => {
    const { model, resolved } = await load();
    const layout = layoutDiagram(model, resolved.drawing, new IssueCollector())!;
    const svg = exportSvg(layout, resolveLayoutSettings(resolved.drawing));

    // Module 名、Instance 名、配線
    expect(svg).toContain('cpu_core');
    expect(svg).toContain('u_ff0');
    expect(svg).toContain('polyline');
    // スタイルを埋め込んでいるので単体で開いても崩れない
    expect(svg).toContain('<style');
  });

  it('タグと属性をエスケープする', async () => {
    const { model, resolved } = await load();
    const layout = layoutDiagram(model, resolved.drawing, new IssueCollector())!;
    const svg = exportSvg(layout, resolveLayoutSettings(resolved.drawing), {
      title: '<script>alert(1)</script>',
    });

    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
  });

  it('pixelWidth で出力寸法を指定できる', async () => {
    const { model, resolved } = await load();
    const layout = layoutDiagram(model, resolved.drawing, new IssueCollector())!;
    const svg = exportSvg(layout, resolveLayoutSettings(resolved.drawing), { pixelWidth: 1600 });
    expect(svg).toContain('width="1600"');
  });
});

describe('Autosave (仕様書 §12)', () => {
  it('保存して読み戻せる', async () => {
    const store = createStore();
    await store.put({ key: AUTOSAVE_KEY, savedAt: 1, circuit: { topModule: 'x' } });

    const back = await store.get(AUTOSAVE_KEY);
    expect(back?.circuit?.topModule).toBe('x');
  });

  it('連続した変更をまとめて1回だけ書く', async () => {
    const writes: string[] = [];
    const store = {
      get: async () => undefined,
      put: async (d: { key: string }) => void writes.push(d.key),
      delete: async () => {},
      keys: async () => [],
    };

    const saver = createAutosaver(store, 10);
    saver.schedule({ key: AUTOSAVE_KEY, circuit: { topModule: 'a' } });
    saver.schedule({ key: AUTOSAVE_KEY, circuit: { topModule: 'b' } });
    saver.schedule({ key: AUTOSAVE_KEY, circuit: { topModule: 'c' } });

    await new Promise((r) => setTimeout(r, 40));
    expect(writes).toHaveLength(1);
    saver.dispose();
  });

  it('保存に失敗してもアプリを止めない', async () => {
    const store = {
      get: async () => undefined,
      put: async () => {
        throw new Error('quota exceeded');
      },
      delete: async () => {},
      keys: async () => [],
    };

    const saver = createAutosaver(store, 5);
    saver.schedule({ key: AUTOSAVE_KEY });
    await expect(new Promise((r) => setTimeout(r, 30))).resolves.toBeUndefined();
    saver.dispose();
  });
});
