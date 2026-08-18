/**
 * Acceptance Checklist「Module/階層」の以下2項目を数値で確かめる:
 *   - Moduleへ任意数のinput/output/inoutを追加可能
 *   - Module内部へFF、Logic、Memory、下位Moduleを配置可能
 *
 * データモデル (circuit.json の配列) 自体にポート数・Symbol数の上限が
 * 無いことと、3階層のネストが最上位まで正しく積み上がることを、
 * 20 Port / 4種の内部 Symbol / 3階層ネストの合成回路で検証する。
 */
import { describe, expect, it } from 'vitest';

import { buildSemanticModel } from '../../src/core/model/semantic';
import { IssueCollector } from '../../src/core/issues/issues';
import { layoutDiagram } from '../../src/core/layout/layout';
import { flatten } from '../../src/core/layout/types';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import type { CircuitJson, PortJson } from '../../src/core/model/types';

registerBuiltinSymbols();

const PORT_COUNT = 20;

function manyPorts(): PortJson[] {
  const ports: PortJson[] = [];
  for (let i = 0; i < PORT_COUNT; i++) {
    ports.push({ name: `p_in_${i}`, direction: 'input', width: 1 });
    ports.push({ name: `p_out_${i}`, direction: 'output', width: 1 });
  }
  return ports; // 40 ports 合計
}

const circuit: CircuitJson = {
  format: 'semiconductor-circuit',
  version: '1.0',
  topModule: 'top',
  moduleDefinitions: [
    {
      moduleName: 'leaf',
      ports: [
        { name: 'D', direction: 'input', width: 1 },
        { name: 'CLK', direction: 'input', width: 1, role: 'clock' },
        { name: 'Q', direction: 'output', width: 1 },
      ],
      symbols: [
        { id: 'ff-1', type: 'ff', variant: 'dff', instanceName: 'u_ff', properties: {} },
        { id: 'logic-1', type: 'logic', variant: 'and', instanceName: 'u_and', properties: {} },
        { id: 'mem-1', type: 'memory', variant: 'sram-1p', instanceName: 'u_mem', properties: {} },
      ],
      nets: [
        { name: 'n1', endpoints: ['$self.D', 'u_ff.D'] },
        { name: 'n2', endpoints: ['$self.CLK', 'u_ff.CLK'] },
        { name: 'n3', endpoints: ['u_ff.Q', '$self.Q'] },
      ],
    },
    {
      moduleName: 'mid',
      ports: [
        { name: 'D', direction: 'input', width: 1 },
        { name: 'CLK', direction: 'input', width: 1, role: 'clock' },
        { name: 'Q', direction: 'output', width: 1 },
      ],
      symbols: [
        {
          id: 'leaf-inst',
          type: 'module',
          moduleName: 'leaf',
          instanceName: 'u_leaf',
          properties: {},
          presentation: { mode: 'expanded' },
        },
      ],
      nets: [
        { name: 'n1', endpoints: ['$self.D', 'u_leaf.D'] },
        { name: 'n2', endpoints: ['$self.CLK', 'u_leaf.CLK'] },
        { name: 'n3', endpoints: ['u_leaf.Q', '$self.Q'] },
      ],
    },
    {
      moduleName: 'top',
      ports: manyPorts(),
      symbols: [
        {
          id: 'mid-inst',
          type: 'module',
          moduleName: 'mid',
          instanceName: 'u_mid',
          properties: {},
          presentation: { mode: 'expanded' },
        },
      ],
      nets: [
        { name: 'n1', endpoints: ['$self.p_in_0', 'u_mid.D'] },
        { name: 'n2', endpoints: ['$self.p_in_1', 'u_mid.CLK'] },
        { name: 'n3', endpoints: ['u_mid.Q', '$self.p_out_0'] },
      ],
    },
  ],
};

describe('任意数の Port / 内部 Symbol / 下位 Module ネスト', () => {
  it('40 Port を持つ top Module がそのまま解決される (上限なし)', () => {
    const issues = new IssueCollector();
    const model = buildSemanticModel(circuit, issues, { portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE) });
    expect(issues.bySeverity('error')).toHaveLength(0);
    const top = model.modules.get('top')!;
    expect(top.ports).toHaveLength(PORT_COUNT * 2);
  });

  it('leaf Module 内部に FF / Logic / Memory を配置できる', () => {
    const issues = new IssueCollector();
    const model = buildSemanticModel(circuit, issues, { portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE) });
    const leaf = model.modules.get('leaf')!;
    const types = leaf.symbols.map((s) => s.type).sort();
    expect(types).toEqual(['ff', 'logic', 'memory']);
  });

  it('top → mid → leaf の3階層が展開レイアウトまで正しく積み上がる', () => {
    const issues = new IssueCollector();
    const model = buildSemanticModel(circuit, issues, { portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE) });
    expect(issues.bySeverity('error'), JSON.stringify(issues.bySeverity('error'))).toHaveLength(0);

    const layout = layoutDiagram(model, {}, issues, {});
    expect(layout).toBeDefined();
    expect(issues.bySeverity('error'), JSON.stringify(issues.bySeverity('error'))).toHaveLength(0);

    const nodes = flatten(layout!.root);
    const mid = nodes.find((n) => n.instanceName === 'u_mid');
    expect(mid, 'top 直下に u_mid (mid Module) が展開されているはず').toBeDefined();
    expect(mid!.kind).toBe('module-expanded');

    const leafInMid = mid!.children.find((n) => n.instanceName === 'u_leaf');
    expect(leafInMid, 'mid 直下に u_leaf (leaf Module) が展開されているはず').toBeDefined();
    expect(leafInMid!.kind).toBe('module-expanded');

    const ffInLeaf = leafInMid!.children.find((n) => n.instanceName === 'u_ff');
    expect(ffInLeaf, '3階層目の leaf 内部に u_ff が描画されているはず').toBeDefined();

    // top の全 Port が実際に配置座標を持つ (上限で切り捨てられていないか)
    expect(layout!.root.ports.size).toBe(PORT_COUNT * 2);
  });
});
