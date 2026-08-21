import { describe, expect, it } from 'vitest';
import { createPortArrayMutator } from '../../src/interaction/portArray';
import type { CircuitJson } from '../../src/core/model/types';

const circuit = (): CircuitJson => ({ topModule: 'top', moduleDefinitions: [{ moduleName: 'top', ports: [], symbols: [], nets: [] }] });

describe('createPortArrayMutator', () => {
  it('creates ordinary named ports with deterministic indexes and no nets', () => {
    const result = createPortArrayMutator({ moduleName: 'top', side: 'bottom', count: 3, direction: 'output', width: 32, namePattern: 'uop{n}', startIndex: 4, pitch: 20 })(circuit());
    expect(result.moduleDefinitions[0]!.ports).toEqual([
      { name: 'uop4', direction: 'output', width: 32, role: 'data', side: 'bottom', order: 0, arrayIndex: 4, arraySide: 'bottom', arrayPitch: 20, arrayMarginStart: undefined, arrayMarginEnd: undefined },
      { name: 'uop5', direction: 'output', width: 32, role: 'data', side: 'bottom', order: 1, arrayIndex: 5, arraySide: 'bottom', arrayPitch: 20, arrayMarginStart: undefined, arrayMarginEnd: undefined },
      { name: 'uop6', direction: 'output', width: 32, role: 'data', side: 'bottom', order: 2, arrayIndex: 6, arraySide: 'bottom', arrayPitch: 20, arrayMarginStart: undefined, arrayMarginEnd: undefined },
    ]);
    expect(result.moduleDefinitions[0]!.nets).toEqual([]);
  });

  it('avoids name collisions without changing existing ports', () => {
    const base = circuit();
    base.moduleDefinitions[0]!.ports.push({ name: 'lane0', direction: 'input' });
    const result = createPortArrayMutator({ moduleName: 'top', side: 'left', count: 1, direction: 'input', namePattern: 'lane{n}' })(base);
    expect(result.moduleDefinitions[0]!.ports.map((port) => port.name)).toEqual(['lane0', 'lane0_2']);
  });
});
