import { describe, expect, it } from 'vitest';
import { connectPortBatchMutator, connectPortsMutator, validateConnection, type ConnectionPort } from '../../src/interaction/connection';
import type { CircuitJson } from '../../src/core/model/types';

const output: ConnectionPort = { endpoint: 'u_a.Y', moduleName: 'top', direction: 'output', width: 32 };
const input: ConnectionPort = { endpoint: 'u_b.D', moduleName: 'top', direction: 'input', width: 32 };

describe('Port-to-Port connection', () => {
  it('accepts matching output/input ports and rejects invalid direction/width/scope', () => {
    expect(validateConnection(output, input)).toEqual({ ok: true });
    expect(validateConnection({ ...output, direction: 'input' }, input).ok).toBe(false);
    expect(validateConnection(output, { ...input, width: 16 }).ok).toBe(false);
    expect(validateConnection(output, { ...input, moduleName: 'child' }).ok).toBe(false);
  });

  it('creates a Net and appends a second sink to the same Net', () => {
    const circuit: CircuitJson = { topModule: 'top', moduleDefinitions: [{ moduleName: 'top', ports: [], symbols: [], nets: [] }] };
    const first = connectPortsMutator(output, input)(circuit);
    expect(first.moduleDefinitions[0]!.nets[0]!.endpoints).toEqual(['u_a.Y', 'u_b.D']);
    const second = connectPortsMutator(output, { ...input, endpoint: 'u_c.D' })(first);
    expect(second.moduleDefinitions[0]!.nets[0]!.endpoints).toEqual(['u_a.Y', 'u_b.D', 'u_c.D']);
  });

  it('supports explicit one-to-one, broadcast, and fanin batches atomically', () => {
    const circuit: CircuitJson = { topModule: 'top', moduleDefinitions: [{ moduleName: 'top', ports: [], symbols: [], nets: [] }] };
    const lanes = ['u_b0.D', 'u_b1.D', 'u_b2.D'].map((endpoint) => ({ ...input, endpoint }));
    const oneToOne = connectPortBatchMutator({ mode: 'one-to-one', sources: lanes.map((_, i) => ({ ...output, endpoint: `u_a${i}.Y` })), destinations: lanes })(circuit);
    expect(oneToOne.moduleDefinitions[0]!.nets).toHaveLength(3);
    const broadcast = connectPortBatchMutator({ mode: 'broadcast', sources: [output], destinations: lanes })(circuit);
    expect(broadcast.moduleDefinitions[0]!.nets[0]!.endpoints).toEqual(['u_a.Y', 'u_b0.D', 'u_b1.D', 'u_b2.D']);
    const fanin = connectPortBatchMutator({ mode: 'fanin', sources: lanes.map((_, i) => ({ ...output, endpoint: `u_a${i}.Y` })), destinations: [input] })(circuit);
    expect(fanin.moduleDefinitions[0]!.nets[0]!.endpoints).toEqual(['u_a0.Y', 'u_b.D', 'u_a1.Y', 'u_a2.Y']);
    const invalid = connectPortBatchMutator({ mode: 'one-to-one', sources: [output], destinations: lanes })(circuit);
    expect(invalid).toEqual(circuit);
  });
});
