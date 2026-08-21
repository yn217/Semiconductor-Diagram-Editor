/**
 * 手動 Junction の追加/移動 mutate 関数の検証 (JCT-1, GAP_CLOSURE §13.1/§13.2)。
 */
import { describe, expect, it } from 'vitest';

import { addJunctionMutator, moveJunctionMutator } from '../../src/interaction/junctionEdit';
import type { CircuitJson } from '../../src/core/model/types';

function baseCircuit(): CircuitJson {
  return {
    format: 'semiconductor-circuit',
    version: '1.0',
    topModule: 'top',
    moduleDefinitions: [
      {
        moduleName: 'top',
        ports: [],
        symbols: [
          { id: 's1', type: 'logic', variant: 'buf', instanceName: 'u_buf' },
          { id: 's2', type: 'logic', variant: 'and', instanceName: 'u_and' },
        ],
        nets: [{ name: 'a', endpoints: ['u_buf.Y', 'u_and.I0'] }],
      },
    ],
  };
}

describe('addJunctionMutator (§13.1)', () => {
  it('指定した net へ segment-relative Junction を1つ追加する', () => {
    const circuit = baseCircuit();
    const mutate = addJunctionMutator('top', 'a', 2, 0.5);
    const next = mutate(circuit);

    const net = next.moduleDefinitions[0]!.nets[0]!;
    expect(net.junctions).toHaveLength(1);
    expect(net.junctions![0]).toMatchObject({ mode: 'segment-relative', segment: 2, t: 0.5 });
    expect(net.junctions![0]!.id).toMatch(/^jct-\d{3}$/);
  });

  it('配置時の絶対座標を併記して再レイアウト後も位置を保持できる', () => {
    const next = addJunctionMutator('top', 'a', 1, 0.25, { x: 123, y: 456 })(baseCircuit());
    expect(next.moduleDefinitions[0]!.nets[0]!.junctions![0]).toMatchObject({
      mode: 'segment-relative',
      segment: 1,
      t: 0.25,
      at: { x: 123, y: 456 },
    });
  });

  it('既存の Junction がある場合、id が衝突しない', () => {
    const circuit = baseCircuit();
    circuit.moduleDefinitions[0]!.nets[0]!.junctions = [{ id: 'jct-001', mode: 'auto' }];
    const next = addJunctionMutator('top', 'a', 0, 0.3)(circuit);

    const ids = next.moduleDefinitions[0]!.nets[0]!.junctions!.map((j) => j.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('jct-002');
  });

  it('存在しない Module / Net を指定した場合は何もしない (安全弁)', () => {
    const circuit = baseCircuit();
    expect(addJunctionMutator('no-such-module', 'a', 0, 0.5)(circuit)).toBe(circuit);
    expect(addJunctionMutator('top', 'no-such-net', 0, 0.5)(circuit)).toBe(circuit);
  });

  it('単なる crossing からの自動生成ではなく、呼んだ分だけ追加する (複数回呼べば複数件)', () => {
    let circuit = baseCircuit();
    circuit = addJunctionMutator('top', 'a', 0, 0.25)(circuit);
    circuit = addJunctionMutator('top', 'a', 0, 0.75)(circuit);
    expect(circuit.moduleDefinitions[0]!.nets[0]!.junctions).toHaveLength(2);
  });
});

describe('moveJunctionMutator (§13.2)', () => {
  it('Junction を absolute mode + at へ書き換える', () => {
    let circuit = baseCircuit();
    circuit = addJunctionMutator('top', 'a', 1, 0.5)(circuit);
    const id = circuit.moduleDefinitions[0]!.nets[0]!.junctions![0]!.id;

    const next = moveJunctionMutator('top', 'a', id, { x: 123, y: 45 })(circuit);
    const junction = next.moduleDefinitions[0]!.nets[0]!.junctions![0]!;
    expect(junction.mode).toBe('absolute');
    expect(junction.at).toEqual({ x: 123, y: 45 });
  });

  it('存在しない Junction id を指定した場合は何もしない', () => {
    const circuit = baseCircuit();
    expect(moveJunctionMutator('top', 'a', 'no-such-id', { x: 0, y: 0 })(circuit)).toBe(circuit);
  });
});
