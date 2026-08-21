import { describe, expect, it } from 'vitest';
import { repeatSymbolMutator } from '../../src/interaction/symbolArray';
import type { CircuitJson } from '../../src/core/model/types';

const circuit = (): CircuitJson => ({
  topModule: 'top',
  moduleDefinitions: [{
    moduleName: 'top',
    symbols: [{ id: 'u_lane', type: 'logic', instanceName: 'lane' }],
    ports: [],
    nets: [{ name: 'existing', endpoints: ['lane.A', '$self.out'] }],
  }],
});

describe('repeatSymbolMutator', () => {
  it('clones a template into a deterministic row/column array without copying nets', () => {
    const result = repeatSymbolMutator({
      moduleName: 'top', templateId: 'u_lane', rows: 2, columns: 2,
      spacingX: 120, spacingY: 80, namePattern: 'lane_{row}_{col}_{n}',
    })(circuit());
    const symbols = result.moduleDefinitions[0]!.symbols;
    expect(symbols).toHaveLength(5);
    expect(symbols.slice(1).map((symbol) => symbol.instanceName)).toEqual([
      'lane_0_0_0', 'lane_0_1_1', 'lane_1_0_2', 'lane_1_1_3',
    ]);
    expect(symbols.slice(1).map((symbol) => symbol.properties)).toEqual([
      { arrayRow: 0, arrayColumn: 0, arrayX: 0, arrayY: 0 },
      { arrayRow: 0, arrayColumn: 1, arrayX: 120, arrayY: 0 },
      { arrayRow: 1, arrayColumn: 0, arrayX: 0, arrayY: 80 },
      { arrayRow: 1, arrayColumn: 1, arrayX: 120, arrayY: 80 },
    ]);
    expect(result.moduleDefinitions[0]!.nets).toEqual(circuit().moduleDefinitions[0]!.nets);
  });

  it('avoids duplicate ids and names and rejects oversized arrays', () => {
    const base = circuit();
    base.moduleDefinitions[0]!.symbols.push({ id: 'u_lane_r0c0', type: 'logic', instanceName: 'lane_0' });
    const result = repeatSymbolMutator({ moduleName: 'top', templateId: 'u_lane', rows: 1, columns: 1, spacingX: 1, spacingY: 1 })(base);
    expect(result.moduleDefinitions[0]!.symbols.at(-1)).toMatchObject({ id: 'u_lane_r0c0_2', instanceName: 'lane_0_2' });
    expect(repeatSymbolMutator({ moduleName: 'top', templateId: 'u_lane', rows: 65, columns: 65, spacingX: 1, spacingY: 1 })(circuit())).toEqual(circuit());
  });
});
