import type { DrawingGeometryJson, DrawingGroupJson, DrawingJson } from './types';

const collections = ['symbolPlacements', 'moduleFrames', 'labels', 'assets', 'sharedBuses', 'shapes'] as const;

function allObjects(drawing: DrawingJson): DrawingGeometryJson[] {
  return collections.flatMap((key) => (drawing[key] ?? []) as DrawingGeometryJson[]);
}

function bounds(objects: DrawingGeometryJson[]) {
  const left = Math.min(...objects.map((object) => object.geometry.x));
  const top = Math.min(...objects.map((object) => object.geometry.y));
  const right = Math.max(...objects.map((object) => object.geometry.x + object.geometry.width));
  const bottom = Math.max(...objects.map((object) => object.geometry.y + object.geometry.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function groupDrawingObjects(drawing: DrawingJson, groupId: string, memberIds: readonly string[], name = 'Group'): DrawingJson {
  const ids = [...new Set(memberIds)];
  const members = allObjects(drawing).filter((object) => ids.includes(object.instanceId ?? object.id));
  if (ids.length < 1 || members.length !== ids.length || (drawing.groups ?? []).some((group) => group.id === groupId)) return drawing;
  const group: DrawingGroupJson = { id: groupId, name, memberIds: ids, geometry: bounds(members) };
  return { ...drawing, groups: [...(drawing.groups ?? []), group] };
}

export function ungroupDrawingObject(drawing: DrawingJson, groupId: string): DrawingJson {
  const group = (drawing.groups ?? []).find((candidate) => candidate.id === groupId);
  if (!group) return drawing;
  return { ...drawing, groups: (drawing.groups ?? []).filter((candidate) => candidate.id !== groupId) };
}

export function moveDrawingGroup(drawing: DrawingJson, groupId: string, dx: number, dy: number): DrawingJson {
  const group = (drawing.groups ?? []).find((candidate) => candidate.id === groupId);
  if (!group || group.locked) return drawing;
  const ids = new Set(group.memberIds);
  const move = (object: DrawingGeometryJson) => ids.has(object.instanceId ?? object.id) ? { ...object, geometry: { ...object.geometry, x: object.geometry.x + dx, y: object.geometry.y + dy } } : object;
  const next = { ...drawing, groups: (drawing.groups ?? []).map((candidate) => candidate.id === groupId ? { ...candidate, geometry: { ...candidate.geometry, x: candidate.geometry.x + dx, y: candidate.geometry.y + dy } } : candidate) };
  for (const key of collections) {
    const items = next[key] as DrawingGeometryJson[] | undefined;
    if (items) (next as DrawingJson)[key] = items.map(move) as never;
  }
  return next;
}
