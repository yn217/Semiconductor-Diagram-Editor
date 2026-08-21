import { describe, expect, it } from 'vitest';
import { groupDrawingObjects, moveDrawingGroup, ungroupDrawingObject } from '../../src/core/model/drawingGroups';
import type { DrawingJson } from '../../src/core/model/types';

const drawing = (): DrawingJson => ({
  topModule: 'top', moduleDefinitions: [],
  symbolPlacements: [
    { id: 'a', instanceId: 'a', geometry: { x: 10, y: 20, width: 30, height: 40 } },
    { id: 'b', instanceId: 'b', geometry: { x: 60, y: 30, width: 20, height: 10 } },
  ],
});

describe('presentation drawing groups', () => {
  it('groups, moves as one unit, and ungroups without changing member identity', () => {
    const grouped = groupDrawingObjects(drawing(), 'g1', ['a', 'b'], 'CPU Subsystem');
    expect(grouped.groups?.[0]?.geometry).toEqual({ x: 10, y: 20, width: 70, height: 40 });
    const moved = moveDrawingGroup(grouped, 'g1', 5, 7);
    expect(moved.symbolPlacements?.map((item) => [item.instanceId, item.geometry.x, item.geometry.y])).toEqual([['a', 15, 27], ['b', 65, 37]]);
    expect(ungroupDrawingObject(moved, 'g1').groups).toEqual([]);
  });

  it('does not move a locked group', () => {
    const grouped = groupDrawingObjects(drawing(), 'g1', ['a']) as DrawingJson;
    grouped.groups![0]!.locked = true;
    expect(moveDrawingGroup(grouped, 'g1', 100, 100).symbolPlacements?.[0]?.geometry.x).toBe(10);
  });
});
