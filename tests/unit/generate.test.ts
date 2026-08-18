/**
 * Concept 図の生成要素 (仕様書 §5.3, §7.1)。
 *
 *   - symbol-array と array-interconnect
 *   - region (表示専用領域)
 *   - legend の自動生成
 *   - prefix network (generated-circuit + prefix-grid)
 */

import { describe, expect, it } from 'vitest';

import { IssueCollector } from '../../src/core/issues/issues';
import { buildFrom } from '../../src/core/document/load';
import { expandGenerated } from '../../src/core/model/generate';
import { buildLegend } from '../../src/core/layout/legend';
import { layoutDiagram } from '../../src/core/layout/layout';
import { resolveLayoutSettings } from '../../src/core/layout/settings';
import { flatten } from '../../src/core/layout/types';
import { BUILTIN_DRAWING_DEFAULTS } from '../../src/core/document/builtinDefaults';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import type { CircuitJson, DrawingJson, SymbolJson } from '../../src/core/model/types';

registerBuiltinSymbols();

function circuit(symbols: SymbolJson[], nets: CircuitJson['moduleDefinitions'][0]['nets'] = []): CircuitJson {
  return {
    format: 'semiconductor-circuit',
    version: '1.0',
    topModule: 'top',
    moduleDefinitions: [
      { moduleName: 'top', ports: [], symbols, nets },
      {
        moduleName: 'pe',
        ports: [
          { name: 'IN_W', direction: 'input', width: 8 },
          { name: 'OUT_E', direction: 'output', width: 8 },
          { name: 'IN_N', direction: 'input', width: 8 },
          { name: 'OUT_S', direction: 'output', width: 8 },
        ],
        symbols: [],
        nets: [],
      },
    ],
  };
}

function expand(c: CircuitJson) {
  const issues = new IssueCollector();
  return { ...expandGenerated(c, issues), issues };
}

function build(c: CircuitJson, drawing: DrawingJson = BUILTIN_DRAWING_DEFAULTS) {
  const issues = new IssueCollector();
  const loaded = buildFrom({ circuit: c, drawingDefaults: drawing }, undefined, issues, {
    portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
  });
  return { loaded, issues };
}

const array = (props: Record<string, unknown>): SymbolJson => ({
  id: 'arr',
  type: 'symbol-array',
  instanceName: 'u_pe',
  properties: props,
});

describe('symbol-array (仕様書 §5.3)', () => {
  it('rows × columns の要素を生成する', () => {
    const { circuit: out } = expand(
      circuit([array({ element: { type: 'module', moduleDefinition: 'pe' }, rows: 3, columns: 4 })]),
    );

    const symbols = out.moduleDefinitions[0]!.symbols;
    expect(symbols).toHaveLength(12);
    expect(symbols.map((s) => s.instanceName)).toContain('u_pe_r0c0');
    expect(symbols.map((s) => s.instanceName)).toContain('u_pe_r2c3');
  });

  it('1行なら添字を1次元にする', () => {
    const { circuit: out } = expand(
      circuit([array({ element: { type: 'ff', variant: 'dff' }, columns: 3 })]),
    );
    expect(out.moduleDefinitions[0]!.symbols.map((s) => s.instanceName)).toEqual([
      'u_pe_0',
      'u_pe_1',
      'u_pe_2',
    ]);
  });

  it('格子座標を properties に持たせる', () => {
    const { circuit: out } = expand(
      circuit([array({ element: { type: 'ff', variant: 'dff' }, rows: 2, columns: 2 })]),
    );
    const s = out.moduleDefinitions[0]!.symbols.find((x) => x.instanceName === 'u_pe_r1c0')!;
    expect(s.properties).toMatchObject({ row: 1, column: 0, arrayId: 'arr' });
  });

  it('element の properties を引き継ぐ', () => {
    const { circuit: out } = expand(
      circuit([
        array({ element: { type: 'ff', variant: 'dff', properties: { width: 16 } }, columns: 2 }),
      ]),
    );
    expect(out.moduleDefinitions[0]!.symbols[0]!.properties).toMatchObject({ width: 16 });
  });

  it('element が無ければその配列だけ落とす', () => {
    const { circuit: out, issues } = expand(circuit([array({ rows: 2, columns: 2 })]));
    expect(out.moduleDefinitions[0]!.symbols).toHaveLength(0);
    expect(issues.has('array-missing-element')).toBe(true);
  });

  it('大きすぎる配列を拒否する', () => {
    const { issues } = expand(
      circuit([array({ element: { type: 'ff' }, rows: 100, columns: 100 })]),
    );
    expect(issues.has('array-too-large')).toBe(true);
  });
});

describe('array-interconnect (仕様書 §5.3)', () => {
  const withInterconnect = (extra: Record<string, unknown> = {}) =>
    circuit([
      array({
        element: { type: 'module', moduleDefinition: 'pe' },
        rows: 2,
        columns: 3,
        interconnect: [{ direction: 'east', from: 'OUT_E', to: 'IN_W', ...extra }],
      }),
    ]);

  it('隣接要素どうしを繋ぐ', () => {
    const { circuit: out } = expand(withInterconnect());
    const nets = out.moduleDefinitions[0]!.nets;

    // 3列なので各行2本ずつ、2行で4本
    expect(nets).toHaveLength(4);
    expect(nets[0]!.endpoints).toEqual(['u_pe_r0c0.OUT_E', 'u_pe_r0c1.IN_W']);
  });

  it('端は繋がない', () => {
    const { circuit: out } = expand(withInterconnect());
    const endpoints = out.moduleDefinitions[0]!.nets.flatMap((n) => n.endpoints);
    // 右端 (c2) から東へ出る線は無い
    expect(endpoints).not.toContain('u_pe_r0c2.OUT_E');
  });

  it('wrap: true なら環にする', () => {
    const { circuit: out } = expand(withInterconnect({ wrap: true }));
    const nets = out.moduleDefinitions[0]!.nets;

    expect(nets).toHaveLength(6);
    expect(nets.flatMap((n) => n.endpoints)).toContain('u_pe_r0c2.OUT_E');
  });

  it('縦方向にも繋げる', () => {
    const c = circuit([
      array({
        element: { type: 'module', moduleDefinition: 'pe' },
        rows: 3,
        columns: 1,
        interconnect: [{ direction: 'south', from: 'OUT_S', to: 'IN_N' }],
      }),
    ]);
    const { circuit: out } = expand(c);
    expect(out.moduleDefinitions[0]!.nets).toHaveLength(2);
  });

  it('生成した接続が意味モデルで解決できる', () => {
    const { loaded, issues } = build(withInterconnect());
    const top = loaded.model.modules.get('top')!;

    expect(issues.bySeverity('error'), JSON.stringify(issues.bySeverity('error'))).toHaveLength(0);
    for (const net of top.nets) expect(net.dropped, net.name).toHaveLength(0);
  });

  it('不完全な interconnect 指定はその項目だけ無視する', () => {
    const c = circuit([
      array({
        element: { type: 'module', moduleDefinition: 'pe' },
        rows: 1,
        columns: 2,
        interconnect: [{ direction: 'east' }, { direction: 'east', from: 'OUT_E', to: 'IN_W' }],
      }),
    ]);
    const { circuit: out, issues } = expand(c);
    expect(issues.has('interconnect-incomplete')).toBe(true);
    // もう一方は生きている
    expect(out.moduleDefinitions[0]!.nets).toHaveLength(1);
  });
});

describe('prefix network (仕様書 §5.3, §7.1)', () => {
  const ks = (width: number, generator = 'kogge-stone'): CircuitJson =>
    circuit([
      {
        id: 'ks',
        type: 'generated-circuit',
        instanceName: 'u_ks',
        properties: { generator, width },
      },
    ]);

  it('Kogge-Stone を段数どおりに生成する', () => {
    const { circuit: out } = expand(ks(8));
    const symbols = out.moduleDefinitions[0]!.symbols;

    // 入力8 + 3段 × (各段で結合するビット)
    expect(symbols.length).toBeGreaterThan(8);
    const stages = new Set(symbols.map((s) => s.properties!['stage']));
    // stage 0 (入力) + 3段
    expect(stages.size).toBe(4);
  });

  it('各ノードが stage と bit を持つ (prefix-grid が使う)', () => {
    const { circuit: out } = expand(ks(4));
    for (const s of out.moduleDefinitions[0]!.symbols) {
      expect(typeof s.properties!['stage'], s.instanceName).toBe('number');
      expect(typeof s.properties!['bit'], s.instanceName).toBe('number');
    }
  });

  it('生成した接続が解決できる', () => {
    const { loaded, issues } = build(ks(8));
    const top = loaded.model.modules.get('top')!;

    expect(issues.bySeverity('error'), JSON.stringify(issues.bySeverity('error'))).toHaveLength(0);
    for (const net of top.nets) expect(net.dropped, net.name).toHaveLength(0);
  });

  it('generator ごとに構造が変わる', () => {
    const count = (g: string) => expand(ks(8, g)).circuit.moduleDefinitions[0]!.symbols.length;
    // Kogge-Stone は全ビットが毎段結合するので最も多い
    expect(count('kogge-stone')).toBeGreaterThan(count('brent-kung'));
  });

  it('未対応の generator は報告して落とす', () => {
    const { issues } = expand(ks(8, 'nonexistent'));
    expect(issues.has('unknown-generator')).toBe(true);
  });

  it('width が範囲外なら拒否する', () => {
    expect(expand(ks(1)).issues.has('prefix-bad-width')).toBe(true);
    expect(expand(ks(999)).issues.has('prefix-bad-width')).toBe(true);
  });

  it('prefix-grid 制約で格子状に並ぶ', () => {
    const drawing: DrawingJson = {
      ...BUILTIN_DRAWING_DEFAULTS,
      layoutConstraints: [
        {
          id: 'pg',
          type: 'prefix-grid',
          selector: { scope: 'document' },
          width: 4,
          columnSpacing: { mode: 'fixed', value: 10 },
          rowSpacing: { mode: 'fixed', value: 10 },
        },
      ],
    };

    const { loaded } = build(ks(4), drawing);
    const layout = layoutDiagram(loaded.model, drawing, new IssueCollector())!;
    const nodes = flatten(layout.root).filter((n) => n.symbol.properties['stage'] !== undefined);

    expect(nodes.length).toBeGreaterThan(0);
    // 同じ stage は同じ行
    const byStage = new Map<number, number[]>();
    for (const n of nodes) {
      const stage = n.symbol.properties['stage'] as number;
      const list = byStage.get(stage) ?? [];
      list.push(n.rect.y);
      byStage.set(stage, list);
    }
    for (const [stage, ys] of byStage) {
      expect(new Set(ys).size, `stage ${stage} が同じ行に無い`).toBe(1);
    }
  });
});

describe('region (仕様書 §5.3)', () => {
  it('表示専用で Verilog 階層を作らない', () => {
    const { loaded } = build(
      circuit([
        { id: 'r1', type: 'region', instanceName: 'u_region', properties: { label: 'Datapath' } },
      ]),
    );
    const region = loaded.model.modules.get('top')!.symbolsByInstanceName.get('u_region')!;

    // 接続点を持たない = Net を通せない
    expect(region.ports).toHaveLength(0);
    // Module Definition を参照しない
    expect(region.moduleName).toBeUndefined();
  });

  it('図には描かれる', () => {
    const { loaded } = build(
      circuit([{ id: 'r1', type: 'region', instanceName: 'u_region', properties: { label: 'PE Array' } }]),
    );
    const layout = layoutDiagram(loaded.model, BUILTIN_DRAWING_DEFAULTS, new IssueCollector(), {
      detailLevel: 'concept',
    })!;
    expect(flatten(layout.root).map((n) => n.instanceName)).toContain('u_region');
  });
});

describe('legend の自動生成 (仕様書 §5.3)', () => {
  const settings = resolveLayoutSettings(BUILTIN_DRAWING_DEFAULTS);

  it('図に現れた Connection Class を集める', () => {
    const { loaded } = build(
      circuit(
        [
          { id: 'f1', type: 'ff', variant: 'dff', instanceName: 'u_a' },
          { id: 'f2', type: 'ff', variant: 'dff', instanceName: 'u_b' },
        ],
        [
          { name: 'n1', role: 'clock', endpoints: ['u_a.Q', 'u_b.CLK'] },
          { name: 'n2', role: 'data', endpoints: ['u_a.Q', 'u_b.D'] },
        ],
      ),
    );

    const legend = buildLegend(loaded.model, settings);
    expect(legend.map((e) => e.role).sort()).toEqual(['clock', 'data']);
    expect(legend.find((e) => e.role === 'clock')!.color).toBe('#2166bb');
  });

  it('role 未指定の Net は data として数える', () => {
    const { loaded } = build(
      circuit(
        [
          { id: 'f1', type: 'ff', variant: 'dff', instanceName: 'u_a' },
          { id: 'f2', type: 'ff', variant: 'dff', instanceName: 'u_b' },
        ],
        [{ name: 'n1', endpoints: ['u_a.Q', 'u_b.D'] }],
      ),
    );
    expect(buildLegend(loaded.model, settings).map((e) => e.role)).toEqual(['data']);
  });

  it('hidden の role は凡例に載せない', () => {
    const drawing: DrawingJson = {
      ...BUILTIN_DRAWING_DEFAULTS,
      signalVisibility: { clock: 'hidden', data: 'full' },
    };
    const { loaded } = build(
      circuit(
        [
          { id: 'f1', type: 'ff', variant: 'dff', instanceName: 'u_a' },
          { id: 'f2', type: 'ff', variant: 'dff', instanceName: 'u_b' },
        ],
        [
          { name: 'n1', role: 'clock', endpoints: ['u_a.Q', 'u_b.CLK'] },
          { name: 'n2', role: 'data', endpoints: ['u_a.Q', 'u_b.D'] },
        ],
      ),
      drawing,
    );

    const legend = buildLegend(loaded.model, resolveLayoutSettings(drawing));
    expect(legend.map((e) => e.role)).toEqual(['data']);
  });

  it('legend Symbol へ自動生成した凡例が入る', () => {
    const { loaded } = build(
      circuit(
        [
          { id: 'l1', type: 'legend', instanceName: 'u_legend' },
          { id: 'f1', type: 'ff', variant: 'dff', instanceName: 'u_a' },
          { id: 'f2', type: 'ff', variant: 'dff', instanceName: 'u_b' },
        ],
        [{ name: 'n1', role: 'clock', endpoints: ['u_a.Q', 'u_b.CLK'] }],
      ),
    );

    const layout = layoutDiagram(loaded.model, BUILTIN_DRAWING_DEFAULTS, new IssueCollector(), {
      detailLevel: 'concept',
    })!;
    const legend = flatten(layout.root).find((n) => n.instanceName === 'u_legend')!;

    // 生成された凡例が図形として描かれている
    const svg = JSON.stringify(legend.instance!.node);
    expect(svg).toContain('Clock');
  });

  it('JSON に entries が書かれていればそちらを優先する', () => {
    const { loaded } = build(
      circuit([
        {
          id: 'l1',
          type: 'legend',
          instanceName: 'u_legend',
          properties: { entries: [{ label: '手書き凡例', color: '#000' }] },
        },
      ]),
    );

    const layout = layoutDiagram(loaded.model, BUILTIN_DRAWING_DEFAULTS, new IssueCollector(), {
      detailLevel: 'concept',
    })!;
    const legend = flatten(layout.root).find((n) => n.instanceName === 'u_legend')!;
    expect(JSON.stringify(legend.instance!.node)).toContain('手書き凡例');
  });
});

describe('生成が既存の図に影響しない', () => {
  it('生成要素が無ければ circuit は素通しされる', () => {
    const c = circuit([{ id: 'f1', type: 'ff', variant: 'dff', instanceName: 'u_a' }]);
    const { circuit: out, generated } = expand(c);

    expect(out.moduleDefinitions[0]!.symbols).toHaveLength(1);
    expect(generated).toEqual({ symbols: 0, nets: 0 });
  });
});
