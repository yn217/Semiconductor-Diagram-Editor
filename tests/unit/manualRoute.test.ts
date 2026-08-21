import { describe, expect, it } from 'vitest';
import { addManualWaypointMutator, deleteManualWaypointMutator, moveManualSegmentMutator, moveManualWaypointMutator } from '../../src/interaction/manualRoute';
import type { CircuitJson } from '../../src/core/model/types';

const circuit = (): CircuitJson => ({ topModule: 'top', moduleDefinitions: [{ moduleName: 'top', ports: [], symbols: [], nets: [{ name: 'data', endpoints: ['u_a.Y', 'u_b.D'], waypoints: [{ x: 10, y: 20 }, { x: 40, y: 20 }, { x: 40, y: 60 }] }] }] });

describe('manual route mutators', () => {
  it('adds, moves, and deletes an interior waypoint without changing endpoints', () => {
    const added = addManualWaypointMutator('top', 'data', 1, { x: 25, y: 20 })(circuit());
    expect(added.moduleDefinitions[0]!.nets[0]!.waypoints).toEqual([{ x: 10, y: 20 }, { x: 25, y: 20 }, { x: 40, y: 20 }, { x: 40, y: 60 }]);
    const moved = moveManualWaypointMutator('top', 'data', 1, { x: 30, y: 30 })(added);
    expect(moved.moduleDefinitions[0]!.nets[0]!.waypoints?.[1]).toEqual({ x: 30, y: 30 });
    const deleted = deleteManualWaypointMutator('top', 'data', 1)(moved);
    expect(deleted.moduleDefinitions[0]!.nets[0]!.endpoints).toEqual(['u_a.Y', 'u_b.D']);
    expect(deleted.moduleDefinitions[0]!.nets[0]!.waypoints).toHaveLength(3);
  });

  it('moves only an orthogonal segment coordinate', () => {
    const moved = moveManualSegmentMutator('top', 'data', 0, 35)(circuit());
    expect(moved.moduleDefinitions[0]!.nets[0]!.waypoints).toEqual([{ x: 10, y: 35 }, { x: 40, y: 35 }, { x: 40, y: 60 }]);
  });
});
