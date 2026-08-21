import type { Point, Rect } from '../model/types';

export interface RoutingObstacle {
  keepout: Rect;
  /** Port escape corridorなど、keepout内で通行を許す矩形。 */
  corridors?: readonly Rect[];
}

export interface RoutingGridOptions {
  spacing: number;
  maxIterations?: number;
}

/**
 * Routing Grid上のManhattan経路をA*で探索する。
 * 端点はGridへ最寄りのNodeへ接続するescape segmentとして残し、
 * Grid上の中間経路は上下左右のEdgeだけで構成する。
 */
export function routeOnRoutingGrid(
  start: Point,
  end: Point,
  obstacles: readonly RoutingObstacle[],
  bounds: Rect,
  options: RoutingGridOptions,
): Point[] | null {
  const spacing = Math.max(1, options.spacing);
  const minX = Math.floor(bounds.x / spacing);
  const minY = Math.floor(bounds.y / spacing);
  const maxX = Math.ceil((bounds.x + bounds.w) / spacing);
  const maxY = Math.ceil((bounds.y + bounds.h) / spacing);
  const toKey = (x: number, y: number) => `${x},${y}`;
  const toGrid = (point: Point) => ({ x: Math.round(point.x / spacing), y: Math.round(point.y / spacing) });
  const fromGrid = (x: number, y: number): Point => ({ x: x * spacing, y: y * spacing });
  const startNode = toGrid(start);
  const endNode = toGrid(end);
  const inBounds = (x: number, y: number) => x >= minX && x <= maxX && y >= minY && y <= maxY;

  const isFree = (x: number, y: number) => {
    if (!inBounds(x, y)) return false;
    const point = fromGrid(x, y);
    return !obstacles.some((obstacle) => contains(obstacle.keepout, point) && !(obstacle.corridors ?? []).some((corridor) => contains(corridor, point)));
  };
  if (!isFree(startNode.x, startNode.y) || !isFree(endNode.x, endNode.y)) return null;

  const open = new Set<string>([toKey(startNode.x, startNode.y)]);
  const parent = new Map<string, string>();
  const cost = new Map<string, number>([[toKey(startNode.x, startNode.y), 0]]);
  const nodes = new Map<string, { x: number; y: number }>([
    [toKey(startNode.x, startNode.y), startNode],
  ]);
  const maxIterations = options.maxIterations ?? 20_000;
  let iterations = 0;

  while (open.size > 0 && iterations++ < maxIterations) {
    const currentKey = [...open].sort((a, b) => score(nodes.get(a)!, cost.get(a)!, endNode) - score(nodes.get(b)!, cost.get(b)!, endNode))[0]!;
    const current = nodes.get(currentKey)!;
    open.delete(currentKey);
    if (current.x === endNode.x && current.y === endNode.y) {
      const points: Point[] = [];
      let key: string | undefined = currentKey;
      while (key) {
        const node = nodes.get(key)!;
        points.unshift(fromGrid(node.x, node.y));
        key = parent.get(key);
      }
      if (points.length === 0) return null;
      points[0] = start;
      points[points.length - 1] = end;
      return simplifyManhattan(points);
    }

    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = current.x + dx;
      const ny = current.y + dy;
      if (!isFree(nx, ny)) continue;
      const nextKey = toKey(nx, ny);
      const nextCost = (cost.get(currentKey) ?? Infinity) + 1;
      if (nextCost >= (cost.get(nextKey) ?? Infinity)) continue;
      nodes.set(nextKey, { x: nx, y: ny });
      parent.set(nextKey, currentKey);
      cost.set(nextKey, nextCost);
      open.add(nextKey);
    }
  }
  return null;
}

function score(node: { x: number; y: number }, cost: number, target: { x: number; y: number }): number {
  return cost + Math.abs(node.x - target.x) + Math.abs(node.y - target.y);
}

function contains(rect: Rect, point: Point): boolean {
  return point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
}

export function simplifyManhattan(points: readonly Point[]): Point[] {
  if (points.length <= 2) return [...points];
  const result: Point[] = [points[0]!];
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = result[result.length - 1]!;
    const current = points[i]!;
    const next = points[i + 1]!;
    if (!((prev.x === current.x && current.x === next.x) || (prev.y === current.y && current.y === next.y))) result.push(current);
  }
  result.push(points[points.length - 1]!);
  return result;
}
