import type { Point, Rect } from '../model/types';

export type Segment = { from: Point; to: Point };

export function normalizeRect(rect: Rect): Rect {
  return { x: Math.min(rect.x, rect.x + rect.w), y: Math.min(rect.y, rect.y + rect.h), w: Math.abs(rect.w), h: Math.abs(rect.h) };
}

export function expandRect(rect: Rect, amount: number): Rect {
  return { x: rect.x - amount, y: rect.y - amount, w: rect.w + amount * 2, h: rect.h + amount * 2 };
}

export function rectsOverlap(a: Rect, b: Rect, touching = false): boolean {
  const x = touching ? a.x + a.w >= b.x && b.x + b.w >= a.x : a.x + a.w > b.x && b.x + b.w > a.x;
  const y = touching ? a.y + a.h >= b.y && b.y + b.h >= a.y : a.y + a.h > b.y && b.y + b.h > a.y;
  return x && y;
}

export function pointInRect(point: Point, rect: Rect, inclusive = true): boolean {
  return inclusive
    ? point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h
    : point.x > rect.x && point.x < rect.x + rect.w && point.y > rect.y && point.y < rect.y + rect.h;
}

export function pointOnRectBoundary(point: Point, rect: Rect, tolerance = 0.01): boolean {
  const r = normalizeRect(rect);
  const onHorizontal = (Math.abs(point.y - r.y) <= tolerance || Math.abs(point.y - (r.y + r.h)) <= tolerance) && point.x >= r.x - tolerance && point.x <= r.x + r.w + tolerance;
  const onVertical = (Math.abs(point.x - r.x) <= tolerance || Math.abs(point.x - (r.x + r.w)) <= tolerance) && point.y >= r.y - tolerance && point.y <= r.y + r.h + tolerance;
  return onHorizontal || onVertical;
}

export function segmentLength(segment: Segment): number {
  return Math.hypot(segment.to.x - segment.from.x, segment.to.y - segment.from.y);
}

export function segmentIntersectsRect(segment: Segment, rect: Rect): boolean {
  const r = normalizeRect(rect);
  if (pointInRect(segment.from, r) || pointInRect(segment.to, r)) return true;
  const edges: Segment[] = [
    { from: { x: r.x, y: r.y }, to: { x: r.x + r.w, y: r.y } },
    { from: { x: r.x + r.w, y: r.y }, to: { x: r.x + r.w, y: r.y + r.h } },
    { from: { x: r.x + r.w, y: r.y + r.h }, to: { x: r.x, y: r.y + r.h } },
    { from: { x: r.x, y: r.y + r.h }, to: { x: r.x, y: r.y } },
  ];
  return edges.some((edge) => segmentsIntersect(segment, edge));
}

export function segmentsIntersect(a: Segment, b: Segment): boolean {
  const cross = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const on = (p: Point, q: Point, r: Point) => Math.min(p.x, r.x) <= q.x && q.x <= Math.max(p.x, r.x) && Math.min(p.y, r.y) <= q.y && q.y <= Math.max(p.y, r.y);
  const c1 = cross(a.from, a.to, b.from); const c2 = cross(a.from, a.to, b.to);
  const c3 = cross(b.from, b.to, a.from); const c4 = cross(b.from, b.to, a.to);
  const eps = 1e-9;
  return (c1 * c2 < -eps && c3 * c4 < -eps)
    || (Math.abs(c1) <= eps && on(a.from, b.from, a.to))
    || (Math.abs(c2) <= eps && on(a.from, b.to, a.to))
    || (Math.abs(c3) <= eps && on(b.from, a.from, b.to))
    || (Math.abs(c4) <= eps && on(b.from, a.to, b.to));
}

export function pathLength(path: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += segmentLength({ from: path[i - 1]!, to: path[i]! });
  return total;
}

export function bendCount(path: readonly Point[]): number {
  let bends = 0;
  for (let i = 2; i < path.length; i++) {
    const a = path[i - 2]!; const b = path[i - 1]!; const c = path[i]!;
    if ((b.x - a.x) * (c.y - b.y) !== (b.y - a.y) * (c.x - b.x)) bends++;
  }
  return bends;
}

export function manhattanDistance(a: Point, b: Point): number { return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); }
export function parallelSegmentDistance(a: Segment, b: Segment): number | undefined {
  const ah = Math.abs(a.from.y - a.to.y) <= 0.01;
  const bh = Math.abs(b.from.y - b.to.y) <= 0.01;
  if (ah && bh) {
    const overlap = Math.min(Math.max(a.from.x, a.to.x), Math.max(b.from.x, b.to.x)) - Math.max(Math.min(a.from.x, a.to.x), Math.min(b.from.x, b.to.x));
    return overlap > 0 ? Math.abs(a.from.y - b.from.y) : undefined;
  }
  const av = Math.abs(a.from.x - a.to.x) <= 0.01;
  const bv = Math.abs(b.from.x - b.to.x) <= 0.01;
  if (av && bv) {
    const overlap = Math.min(Math.max(a.from.y, a.to.y), Math.max(b.from.y, b.to.y)) - Math.max(Math.min(a.from.y, a.to.y), Math.min(b.from.y, b.to.y));
    return overlap > 0 ? Math.abs(a.from.x - b.from.x) : undefined;
  }
  return undefined;
}
export function detourRatio(path: readonly Point[]): number {
  if (path.length < 2) return 0;
  const direct = manhattanDistance(path[0]!, path[path.length - 1]!);
  return direct === 0 ? (pathLength(path) === 0 ? 1 : Infinity) : pathLength(path) / direct;
}

export function gridError(value: number, grid: number): number {
  if (grid <= 0) return 0;
  const remainder = ((value % grid) + grid) % grid;
  return Math.min(remainder, grid - remainder);
}
