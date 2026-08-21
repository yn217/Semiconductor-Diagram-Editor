/**
 * Best Effort Rendering の検証 (仕様書 §8)。
 *
 * 「エラー箇所だけスキップし、可能な限り描画を継続」が、
 * Document > Module > Symbol > Net > Endpoint > Junction > Constraint の
 * 各粒度で実際に成り立っているかを、壊した入力で確かめる。
 */

import { describe, expect, it } from 'vitest';

import { IssueCollector } from '../../src/core/issues/issues';
import { buildFrom } from '../../src/core/document/load';
import { layoutDiagram } from '../../src/core/layout/layout';
import { flatten } from '../../src/core/layout/types';
import { BUILTIN_DRAWING_DEFAULTS } from '../../src/core/document/builtinDefaults';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import type { CircuitJson, DrawingJson } from '../../src/core/model/types';

registerBuiltinSymbols();

/** 健全な3シンボルの回路。ここへ1箇所ずつ毒を入れて挙動を見る。 */
function healthy(): CircuitJson {
  return {
    format: 'semiconductor-circuit',
    version: '1.0',
    topModule: 'top',
    moduleDefinitions: [
      {
        moduleName: 'top',
        ports: [
          { name: 'clk', direction: 'input', width: 1, role: 'clock' },
          { name: 'din', direction: 'input', width: 8 },
          { name: 'dout', direction: 'output', width: 8 },
        ],
        symbols: [
          { id: 'm1', type: 'mux', variant: 'selector', instanceName: 'u_mux', properties: { width: 8 } },
          { id: 'f1', type: 'ff', variant: 'dff', instanceName: 'u_ff', properties: { width: 8 } },
          { id: 'f2', type: 'ff', variant: 'dff', instanceName: 'u_ff2', properties: { width: 8 } },
        ],
        nets: [
          { name: 'n_in', width: 8, endpoints: ['$self.din', 'u_mux.I0'] },
          { name: 'n_mid', width: 8, endpoints: ['u_mux.Y', 'u_ff.D'] },
          { name: 'n_out', width: 8, endpoints: ['u_ff.Q', '$self.dout'] },
          { name: 'n_clk', width: 1, role: 'clock', endpoints: ['$self.clk', 'u_ff.CLK', 'u_ff2.CLK'] },
        ],
      },
    ],
  };
}

function run(circuit: CircuitJson, drawing: DrawingJson = BUILTIN_DRAWING_DEFAULTS) {
  const issues = new IssueCollector();
  const loaded = buildFrom({ circuit, drawingDefaults: drawing }, undefined, issues, {
    portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
  });
  const layout = layoutDiagram(loaded.model, loaded.resolved.drawing, issues);
  return { loaded, layout, issues };
}

const drawn = (layout: ReturnType<typeof run>['layout']) =>
  layout ? flatten(layout.root).map((n) => n.instanceName) : [];

describe('健全な入力', () => {
  it('全要素が描かれ、問題が出ない', () => {
    const { layout, issues } = run(healthy());
    expect(drawn(layout)).toEqual(expect.arrayContaining(['u_mux', 'u_ff', 'u_ff2']));
    expect(issues.bySeverity('error')).toHaveLength(0);
  });

  it('overflow: reflow は枠を拡張せず、子を決定的に再配置する', () => {
    const drawing: DrawingJson = {
      ...BUILTIN_DRAWING_DEFAULTS,
      module: { ...BUILTIN_DRAWING_DEFAULTS.module, overflow: 'reflow' },
      layoutConstraints: [
        {
          id: 'fixed-top-frame',
          type: 'size',
          entities: ['top'],
          size: { mode: 'absolute', width: 300, height: 300 },
        },
      ],
    };

    const { layout, issues } = run(healthy(), drawing);
    const root = layout!.root;
    const children = root.children;

    expect(root.rect.w).toBe(300);
    expect(root.rect.h).toBe(300);
    expect(children.length).toBe(3);
    expect(issues.has('overflow-reflow-applied')).toBe(true);

    // Reflow後も枠内に収まり、入力順に並ぶことを固定する。
    expect(children.map((child) => child.instanceName)).toEqual(['u_mux', 'u_ff', 'u_ff2']);
    for (const child of children) {
      expect(child.rect.x).toBeGreaterThanOrEqual(root.rect.x);
      expect(child.rect.y).toBeGreaterThanOrEqual(root.rect.y);
      expect(child.rect.x + child.rect.w).toBeLessThanOrEqual(root.rect.x + root.rect.w);
      expect(child.rect.y + child.rect.h).toBeLessThanOrEqual(root.rect.y + root.rect.h);
    }
  });
});

describe('Symbol 単位の隔離', () => {
  it('未知の type の Symbol だけ Placeholder にし、他は描く', () => {
    const c = healthy();
    c.moduleDefinitions[0]!.symbols.push({
      id: 'x1',
      type: 'nonexistent-type' as never,
      instanceName: 'u_broken',
    });

    const { layout, issues } = run(c);

    expect(drawn(layout)).toEqual(expect.arrayContaining(['u_mux', 'u_ff', 'u_broken']));
    const node = flatten(layout!.root).find((n) => n.instanceName === 'u_broken')!;
    expect(node.kind).toBe('placeholder');
    expect(issues.has('layout-unknown-symbol')).toBe(true);
  });

  it('id を欠く Symbol を落として他は描く', () => {
    const c = healthy();
    c.moduleDefinitions[0]!.symbols.push({ type: 'ff', instanceName: 'u_nameless' } as never);

    const { layout, issues } = run(c);
    expect(drawn(layout)).toEqual(expect.arrayContaining(['u_mux', 'u_ff']));
    expect(drawn(layout)).not.toContain('u_nameless');
    expect(issues.has('symbol-missing-id')).toBe(true);
  });

  it('Status に「N 件中 M 件」の形で残る', () => {
    const c = healthy();
    c.moduleDefinitions[0]!.symbols.push({ type: 'ff', instanceName: 'u_nameless' } as never);

    const { issues } = run(c);
    const counts = issues.countsOf('symbols');
    // 4件試みて3件成功
    expect(counts.attempted).toBe(4);
    expect(counts.succeeded).toBe(3);
    expect(issues.summary()).toContain('symbols 3/4');
  });
});

describe('Endpoint 単位の隔離', () => {
  it('不正な端点だけ除外し、同じ Net の残りは描く', () => {
    const c = healthy();
    c.moduleDefinitions[0]!.nets.find((n) => n.name === 'n_clk')!.endpoints.push('u_ghost.CLK');

    const { loaded, layout, issues } = run(c);

    const net = loaded.model.modules.get('top')!.nets.find((n) => n.name === 'n_clk')!;
    expect(net.endpoints).toHaveLength(3);
    expect(net.dropped).toHaveLength(1);
    expect(issues.has('endpoint-unknown-instance')).toBe(true);

    // 図としては引き続き描かれている
    const edge = flatten(layout!.root)[0]!.edges.find((e) => e.net.name === 'n_clk')!;
    expect(edge.paths.length).toBeGreaterThan(0);
  });

  it('端点が全滅した Net は線を引かないが、他の Net は残る', () => {
    const c = healthy();
    c.moduleDefinitions[0]!.nets.find((n) => n.name === 'n_mid')!.endpoints = [
      'u_ghost.A',
      'u_ghost.B',
    ];

    const { layout } = run(c);
    const edges = flatten(layout!.root)[0]!.edges.map((e) => e.net.name);

    expect(edges).not.toContain('n_mid');
    expect(edges).toEqual(expect.arrayContaining(['n_in', 'n_out', 'n_clk']));
  });
});

describe('Constraint 単位の隔離', () => {
  it('不正な制約だけ無視し、他の制約は適用する', () => {
    const drawing: DrawingJson = {
      ...BUILTIN_DRAWING_DEFAULTS,
      layoutConstraints: [
        { id: 'bad', type: 'align', entities: ['does-not-exist'], alignment: 'left' },
        { id: 'good', type: 'position', entities: ['f1'], at: { x: 500, y: 300 } },
      ],
    };

    const { layout, issues } = run(healthy(), drawing);
    expect(issues.has('constraint-no-targets')).toBe(true);
    expect(layout).toBeDefined();
    expect(issues.countsOf('constraints').succeeded).toBe(1);
  });
});

describe('Module 単位の隔離', () => {
  it('参照先の無い Module Instance を Placeholder にし、他は描く', () => {
    const c = healthy();
    c.moduleDefinitions[0]!.symbols.push({
      id: 'i1',
      type: 'module',
      moduleDefinition: 'nowhere',
      instanceName: 'u_missing',
    });

    const { layout, issues } = run(c);
    const node = flatten(layout!.root).find((n) => n.instanceName === 'u_missing')!;

    expect(node.kind).toBe('placeholder');
    expect(issues.has('missing-module-definition')).toBe(true);
    expect(drawn(layout)).toEqual(expect.arrayContaining(['u_mux', 'u_ff']));
  });

  it('循環参照でも図を返す', () => {
    const c: CircuitJson = {
      format: 'semiconductor-circuit',
      version: '1.0',
      topModule: 'a',
      moduleDefinitions: [
        {
          moduleName: 'a',
          ports: [],
          symbols: [
            { id: 's1', type: 'module', moduleDefinition: 'b', instanceName: 'u_b', presentation: { mode: 'expanded' } },
          ],
          nets: [],
        },
        {
          moduleName: 'b',
          ports: [],
          symbols: [
            { id: 's2', type: 'module', moduleDefinition: 'a', instanceName: 'u_a', presentation: { mode: 'expanded' } },
          ],
          nets: [],
        },
      ],
    };

    const { layout, issues } = run(c);
    expect(layout).toBeDefined();
    expect(issues.has('cyclic-hierarchy')).toBe(true);
    // 循環する側は Placeholder で止まる
    expect(flatten(layout!.root).some((n) => n.kind === 'placeholder')).toBe(true);
  });
});

describe('Document 単位の失敗', () => {
  it('topModule が解決できなければ図は出ないが、例外は投げない', () => {
    const c = healthy();
    c.topModule = 'nope';

    const { layout, issues } = run(c);
    expect(layout).toBeUndefined();
    expect(issues.has('unknown-top-module')).toBe(true);
  });
});

describe('処理内容の明示 (仕様書 §8)', () => {
  it('すべての Issue が「何をしたか」を持つ', () => {
    const c = healthy();
    c.moduleDefinitions[0]!.symbols.push({ type: 'ff', instanceName: 'u_x' } as never);
    c.moduleDefinitions[0]!.nets[0]!.endpoints.push('u_ghost.A');

    const { issues } = run(c);
    const valid = new Set(['skip', 'fallback', 'force-render', 'placeholder', 'none']);

    expect(issues.all().length).toBeGreaterThan(0);
    for (const i of issues.all()) {
      expect(valid.has(i.action), `${i.code} の action が不正: ${i.action}`).toBe(true);
    }
  });

  it('Error には必ず対処が伴う (none で放置しない)', () => {
    const c = healthy();
    c.moduleDefinitions[0]!.nets[0]!.endpoints.push('u_ghost.A');

    const { issues } = run(c);
    for (const i of issues.bySeverity('error')) {
      expect(i.action, `${i.code}`).not.toBe('none');
    }
  });

  it('Issue が対象を指しており、Problems から辿れる', () => {
    const c = healthy();
    c.moduleDefinitions[0]!.symbols.push({
      id: 'x1',
      type: 'nonexistent-type' as never,
      instanceName: 'u_broken',
    });

    const { issues } = run(c);
    const issue = issues.all().find((i) => i.code === 'layout-unknown-symbol')!;
    expect(issue.entityId).toBe('x1');
  });
});

describe('renderPolicy', () => {
  it('件数集計が全ステージで取れる', () => {
    const { issues } = run(healthy());
    const summary = issues.summary().join(' ');

    for (const stage of ['modules', 'symbols', 'nets', 'layout-nodes', 'routes']) {
      expect(summary, stage).toContain(stage);
    }
  });
});
