import { describe, expect, it } from 'vitest';
import { findReconvergenceMismatches, propagatePipelineStages } from '../../src/core/quality/pipelineLatency';

describe('pipeline latency analysis', () => {
  it('propagates visible FF depth and fixed latency separately', () => {
    const graph = { nodes: [{ id: 'in' }, { id: 'ff', kind: 'register' as const }, { id: 'mul', kind: 'ip' as const, fixedLatency: 2 }, { id: 'out' }], edges: [{ from: 'in', to: 'ff' }, { from: 'ff', to: 'mul' }, { from: 'mul', to: 'out' }] };
    const result = propagatePipelineStages(graph, ['in']);
    expect(result.get('out')).toMatchObject({ stage: 1, fixedLatency: 3 });
  });
  it('detects unequal arrivals at a reconvergence', () => {
    const graph = { nodes: [{ id: 'a' }, { id: 'b' }, { id: 'fa', kind: 'register' as const }, { id: 'join' }], edges: [{ from: 'a', to: 'fa' }, { from: 'fa', to: 'join' }, { from: 'b', to: 'join' }] };
    const arrivals = propagatePipelineStages(graph, ['a', 'b']);
    expect(findReconvergenceMismatches(graph, arrivals)).toEqual([{ nodeId: 'join', stages: [0, 1], delta: 1 }]);
  });
});
