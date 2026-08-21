import { describe, expect, it } from 'vitest';
import type { CircuitJson } from '../../src/core/model/types';
import { addModulePortMutator, defaultModulePort, modulePortReferences, removeModulePortMutator, reorderModulePortMutator, updateModulePortMutator } from '../../src/interaction/modulePortEdits';

const base = (): CircuitJson => ({
  topModule: 'top',
  moduleDefinitions: [
    { moduleName: 'top', ports: [], symbols: [{ id: 'u_child', type: 'module', instanceName: 'u_child', moduleName: 'child' }], nets: [{ name: 'clk', endpoints: ['u_child.CLK'] }] },
    { moduleName: 'child', ports: [defaultModulePort('input', 'CLK'), defaultModulePort('output', 'Q')], symbols: [], nets: [{ name: 'local', endpoints: ['$self.CLK'] }] },
  ],
});

describe('Module Port editing', () => {
  it('adds and updates a definition port while preserving fields', () => {
    const added = addModulePortMutator('child', defaultModulePort('input', 'RESET'))(base());
    const updated = updateModulePortMutator('child', 'RESET', { role: 'reset', width: 2, side: 'top' })(added);
    expect(updated.moduleDefinitions[1]!.ports.find((port) => port.name === 'RESET')).toMatchObject({ role: 'reset', width: 2, side: 'top' });
  });

  it('blocks removal of a connected definition port', () => {
    const circuit = base();
    expect(modulePortReferences(circuit, 'child', 'CLK')).toEqual(['top.clk:u_child.CLK', 'child.local:$self.CLK']);
    expect(removeModulePortMutator('child', 'CLK')(circuit)).toBe(circuit);
  });

  it('removes an unconnected port and reorders ports on the same side', () => {
    const circuit = addModulePortMutator('child', defaultModulePort('input', 'RESET'))(base());
    const removed = removeModulePortMutator('child', 'RESET')(circuit);
    expect(removed.moduleDefinitions[1]!.ports.map((port) => port.name)).toEqual(['CLK', 'Q']);
    const reordered = reorderModulePortMutator('child', 'RESET', 'up')(circuit);
    expect(reordered.moduleDefinitions[1]!.ports.map((port) => port.name)).toEqual(['RESET', 'Q', 'CLK']);
  });
});
