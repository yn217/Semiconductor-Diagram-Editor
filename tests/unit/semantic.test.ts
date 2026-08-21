/**
 * 意味モデルの異常系。仕様書 §8 の「エラー箇所だけスキップし、可能な限り描画を継続」が
 * 実際に成り立っているかを、壊した回路を食わせて確かめる。
 */

import { describe, expect, it } from 'vitest';
import { IssueCollector } from '../../src/core/issues/issues';
import { buildSemanticModel, type SymbolPortProvider } from '../../src/core/model/semantic';
import type { CircuitJson } from '../../src/core/model/types';

function build(circuit: Partial<CircuitJson>, provider?: SymbolPortProvider) {
  const issues = new IssueCollector();
  const model = buildSemanticModel(
    { topModule: 'top', moduleDefinitions: [], ...circuit } as CircuitJson,
    issues,
    provider ? { portProvider: provider } : {},
  );
  return { model, issues };
}

/** ff は D/CLK/Q を持つ、という最小の Symbol ライブラリ代役。 */
const ffProvider: SymbolPortProvider = {
  portsOf(s) {
    if (s.type !== 'ff') return undefined;
    return [
      { name: 'D', direction: 'input', width: 1, source: 'symbol-library' },
      { name: 'CLK', direction: 'input', width: 1, role: 'clock', source: 'symbol-library' },
      { name: 'Q', direction: 'output', width: 1, source: 'symbol-library' },
    ];
  },
};

describe('per-net route style', () => {
  it('keeps direct/polyline style on the semantic NetModel', () => {
    const { model } = build({
      topModule: 'top',
      moduleDefinitions: [{
        moduleName: 'top',
        ports: [],
        symbols: [],
        nets: [
          { name: 'diag', routeStyle: 'direct', endpoints: ['$self.a', '$self.b'] },
          { name: 'manual', routeStyle: 'polyline', waypoints: [{ x: 10, y: 20 }], endpoints: ['$self.a', '$self.b'] },
        ],
      }],
    });
    expect(model.modules.get('top')?.nets.map((net) => net.routeStyle)).toEqual(['direct', 'polyline']);
    expect(model.modules.get('top')?.nets[1]?.waypoints).toEqual([{ x: 10, y: 20 }]);
  });
});

describe('循環参照 (仕様書 §4.1, §8)', () => {
  it('直接の自己参照を検出し、他の描画は継続する', () => {
    const { model, issues } = build({
      topModule: 'a',
      moduleDefinitions: [
        {
          moduleName: 'a',
          ports: [],
          symbols: [
            { id: 's1', type: 'module', moduleDefinition: 'a', instanceName: 'u_self' },
            { id: 's2', type: 'io', instanceName: 'u_io' },
          ],
          nets: [],
        },
      ],
    });

    expect(model.cycles).toHaveLength(1);
    expect(issues.has('cyclic-hierarchy')).toBe(true);

    const a = model.modules.get('a')!;
    // 循環する Instance は Placeholder になるが、Module 自体は生きている
    expect(a.symbolsByInstanceName.get('u_self')!.placeholder).toMatchObject({
      kind: 'cyclic-hierarchy',
    });
    // 循環と無関係な Symbol は普通に残る
    expect(a.symbolsByInstanceName.get('u_io')!.placeholder).toBeUndefined();
  });

  it('間接的な循環 (a → b → a) を検出する', () => {
    const { model } = build({
      topModule: 'a',
      moduleDefinitions: [
        {
          moduleName: 'a',
          ports: [],
          symbols: [{ id: 's1', type: 'module', moduleDefinition: 'b', instanceName: 'u_b' }],
          nets: [],
        },
        {
          moduleName: 'b',
          ports: [],
          symbols: [{ id: 's2', type: 'module', moduleDefinition: 'a', instanceName: 'u_a' }],
          nets: [],
        },
      ],
    });

    expect(model.cycles.length).toBeGreaterThan(0);
    expect(model.modules.get('a')!.inCycle).toBe(true);
    expect(model.modules.get('b')!.inCycle).toBe(true);
    // 両モジュールとも構築自体は成功している (無限再帰していない)
    expect(model.modules.size).toBe(2);
  });

  it('循環でない共有 Module は Placeholder にしない', () => {
    const { model } = build({
      topModule: 'top',
      moduleDefinitions: [
        {
          moduleName: 'top',
          ports: [],
          symbols: [
            { id: 's1', type: 'module', moduleDefinition: 'leaf', instanceName: 'u_l0' },
            { id: 's2', type: 'module', moduleDefinition: 'leaf', instanceName: 'u_l1' },
          ],
          nets: [],
        },
        { moduleName: 'leaf', ports: [], symbols: [], nets: [] },
      ],
    });

    expect(model.cycles).toHaveLength(0);
    const top = model.modules.get('top')!;
    expect(top.symbolsByInstanceName.get('u_l0')!.placeholder).toBeUndefined();
    expect(top.symbolsByInstanceName.get('u_l1')!.placeholder).toBeUndefined();
  });
});

describe('端点の隔離 (仕様書 §8)', () => {
  const circuit: Partial<CircuitJson> = {
    topModule: 'top',
    moduleDefinitions: [
      {
        moduleName: 'top',
        ports: [{ name: 'clk', direction: 'input', width: 1, role: 'clock' }],
        symbols: [{ id: 'f1', type: 'ff', variant: 'dff', instanceName: 'u_ff' }],
        nets: [
          {
            name: 'n',
            endpoints: ['$self.clk', 'u_ff.CLK', 'u_missing.X', 'u_ff.NOPE', 'u_a.u_b.deep'],
          },
        ],
      },
    ],
  };

  it('不正な端点だけ除外し、正しい端点は残す', () => {
    const { model } = build(circuit, ffProvider);
    const net = model.modules.get('top')!.nets[0]!;

    expect(net.endpoints).toHaveLength(2);
    expect(net.endpoints.map((e) => e.endpoint.raw)).toEqual(['$self.clk', 'u_ff.CLK']);
    expect(net.dropped).toHaveLength(3);
  });

  it('除外理由を区別して報告する', () => {
    const { model, issues } = build(circuit, ffProvider);
    const codes = model.modules.get('top')!.nets[0]!.dropped.map((d) => d.code);

    expect(codes).toContain('endpoint-unknown-instance');
    expect(codes).toContain('endpoint-unknown-port');
    expect(codes).toContain('endpoint-hierarchy-piercing');

    // すべて「端点だけスキップ」として記録されている
    const endpointIssues = issues.all().filter((i) => i.scope === 'endpoint');
    expect(endpointIssues).toHaveLength(3);
    expect(endpointIssues.every((i) => i.action === 'skip')).toBe(true);
  });

  it('未知のポート名には候補を添える', () => {
    const { model } = build(circuit, ffProvider);
    const bad = model.modules.get('top')!.nets[0]!.dropped.find(
      (d) => d.code === 'endpoint-unknown-port',
    )!;
    expect(bad.message).toContain('D');
    expect(bad.message).toContain('Q');
  });
});

describe('Symbol / Module の隔離', () => {
  it('参照先の無い Module Instance は Placeholder になり、他は残る', () => {
    const { model, issues } = build({
      topModule: 'top',
      moduleDefinitions: [
        {
          moduleName: 'top',
          ports: [],
          symbols: [
            { id: 's1', type: 'module', moduleDefinition: 'nowhere', instanceName: 'u_x' },
            { id: 's2', type: 'io', instanceName: 'u_ok' },
          ],
          nets: [],
        },
      ],
    });

    const top = model.modules.get('top')!;
    expect(top.symbols).toHaveLength(2);
    expect(top.symbolsByInstanceName.get('u_x')!.placeholder).toMatchObject({
      kind: 'missing-module',
      moduleName: 'nowhere',
    });
    expect(issues.has('missing-module-definition')).toBe(true);
  });

  it('instanceName の重複は後勝ちにせず、後の方を落とす', () => {
    const { model, issues } = build({
      topModule: 'top',
      moduleDefinitions: [
        {
          moduleName: 'top',
          ports: [],
          symbols: [
            { id: 's1', type: 'io', instanceName: 'u_dup' },
            { id: 's2', type: 'io', instanceName: 'u_dup' },
          ],
          nets: [],
        },
      ],
    });

    expect(model.modules.get('top')!.symbols.map((s) => s.id)).toEqual(['s1']);
    expect(issues.has('duplicate-instance-name')).toBe(true);
  });

  it('id や instanceName を欠く Symbol を落として続行する', () => {
    const { model, issues } = build({
      topModule: 'top',
      moduleDefinitions: [
        {
          moduleName: 'top',
          ports: [],
          symbols: [
            { type: 'io', instanceName: 'u_a' },
            { id: 's2', type: 'io' },
            { id: 's3', type: 'io', instanceName: 'u_c' },
          ] as never,
          nets: [],
        },
      ],
    });

    expect(model.modules.get('top')!.symbols.map((s) => s.id)).toEqual(['s3']);
    expect(issues.has('symbol-missing-id')).toBe(true);
    expect(issues.has('symbol-missing-instance-name')).toBe(true);
  });

  it('topModule が未定義なら報告するが、他の Module は構築する', () => {
    const { model, issues } = build({
      topModule: 'nope',
      moduleDefinitions: [{ moduleName: 'other', ports: [], symbols: [], nets: [] }],
    });
    expect(issues.has('unknown-top-module')).toBe(true);
    expect(model.modules.has('other')).toBe(true);
  });
});

describe('Port', () => {
  it('order で並べ替える', () => {
    const { model } = build({
      topModule: 'top',
      moduleDefinitions: [
        {
          moduleName: 'top',
          ports: [
            { name: 'c', direction: 'input', order: 3 },
            { name: 'a', direction: 'input', order: 1 },
            { name: 'b', direction: 'input', order: 2 },
          ],
          symbols: [],
          nets: [],
        },
      ],
    });
    expect(model.modules.get('top')!.ports.map((p) => p.name)).toEqual(['a', 'b', 'c']);
  });

  it('range.msb/lsb から width を求める', () => {
    const { model } = build({
      topModule: 'top',
      moduleDefinitions: [
        {
          moduleName: 'top',
          ports: [{ name: 'd', direction: 'input', range: { msb: 31, lsb: 0 } }],
          symbols: [],
          nets: [],
        },
      ],
    });
    expect(model.modules.get('top')!.portsByName.get('d')!.width).toBe(32);
  });

  it('direction が不正な Port を落とす', () => {
    const { model, issues } = build({
      topModule: 'top',
      moduleDefinitions: [
        {
          moduleName: 'top',
          ports: [
            { name: 'ok', direction: 'input' },
            { name: 'bad', direction: 'sideways' },
          ] as never,
          symbols: [],
          nets: [],
        },
      ],
    });
    expect(model.modules.get('top')!.ports.map((p) => p.name)).toEqual(['ok']);
    expect(issues.has('port-bad-direction')).toBe(true);
  });
});

describe('Waiver (仕様書 §9)', () => {
  const waiverCircuit = (waivers: unknown[]) =>
    build({
      topModule: 'top',
      moduleDefinitions: [{ moduleName: 'top', ports: [], symbols: [], nets: [] }],
      waivers: waivers as never,
    });

  it('理由の無い Waiver は採用しない', () => {
    const { model, issues } = waiverCircuit([{ id: 'w1', path: ['a', 'b'] }]);
    expect(model.waivers).toHaveLength(0);
    expect(issues.has('waiver-missing-reason')).toBe(true);
  });

  it('Path 限定でない Waiver は採用しない', () => {
    const { model, issues } = waiverCircuit([{ id: 'w1', reason: 'レビュー済み' }]);
    expect(model.waivers).toHaveLength(0);
    expect(issues.has('waiver-not-path-scoped')).toBe(true);
  });

  it('Path と理由が揃った Waiver は採用する', () => {
    const { model } = waiverCircuit([
      { id: 'w1', from: 'u_a.Q', to: 'u_b.D', reason: '静的信号のため' },
    ]);
    expect(model.waivers).toHaveLength(1);
  });
});

describe('$delete と enabled', () => {
  it('$delete された Symbol / Net は取り込まない', () => {
    const { model } = build({
      topModule: 'top',
      moduleDefinitions: [
        {
          moduleName: 'top',
          ports: [],
          symbols: [
            { id: 's1', type: 'io', instanceName: 'u_a' },
            { id: 's2', type: 'io', instanceName: 'u_b', $delete: true },
          ],
          nets: [{ name: 'n1', endpoints: [], $delete: true }],
        },
      ],
    });
    const top = model.modules.get('top')!;
    expect(top.symbols.map((s) => s.id)).toEqual(['s1']);
    expect(top.nets).toHaveLength(0);
  });

  it('enabled: false は取り込むがフラグを落とす', () => {
    const { model } = build({
      topModule: 'top',
      moduleDefinitions: [
        {
          moduleName: 'top',
          ports: [],
          symbols: [{ id: 's1', type: 'io', instanceName: 'u_a', enabled: false }],
          nets: [],
        },
      ],
    });
    const s = model.modules.get('top')!.symbols[0]!;
    expect(s.enabled).toBe(false);
  });
});
