import { describe, expect, it } from 'vitest';
import { checkAtomicLayerChange } from '../../src/core/editing/layerPolicy';

describe('manual drawing layer policy', () => {
  const layers = [
    { id: 'group', name: 'Clock System', order: 1, type: 'group' as const, locked: true },
    { id: 'clock', name: 'Clock', order: 2, parentId: 'group', locked: false },
    { id: 'data', name: 'Data', order: 3, visible: true, locked: false },
  ];
  it('rejects an atomic operation when a parent layer is locked', () => {
    expect(checkAtomicLayerChange(layers, [{ objectId: 'wire-clock', layerId: 'clock' }, { objectId: 'wire-data', layerId: 'data' }])).toMatchObject({ allowed: false, reason: 'LAYER_LOCKED', affectedObjects: ['wire-clock', 'wire-data'] });
  });
  it('allows unlocked objects and rejects unknown layers', () => {
    expect(checkAtomicLayerChange(layers, [{ objectId: 'wire-data', layerId: 'data' }])).toEqual({ allowed: true });
    expect(checkAtomicLayerChange(layers, [{ objectId: 'x', layerId: 'missing' }])).toMatchObject({ allowed: false, reason: 'UNKNOWN_LAYER' });
  });
});
