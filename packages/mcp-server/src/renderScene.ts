/**
 * Render Scene (Phase 8 Element Map の土台)。
 *
 * Renderer (svgExport.ts) が実際に使う `LayoutNode`/`LayoutEdge` の座標を
 * そのまま Element Map へ変換する。座標・bounding box・Net geometry を
 * ここで再計算することは禁止 (指示: Renderer と Element Map の二重実装の禁止)。
 * `DiagramLayout` (layoutDiagram の出力) だけが入力で、SVG/PNG どちらの
 * Render 結果とも同じ Scene を共有する。
 */

import type { DiagramLayout, LayoutEdge, LayoutNode } from '../../../src/core/layout/types';
import type { Point, Rect } from '../../../src/core/model/types';

export interface ElementMapEntity {
  stableId: string;
  entityType: string;
  boundingBox: Rect;
  parentId: string | null;
  zOrder: number;
  visible: boolean;
}

export interface ElementMapPort {
  stableId: string;
  ownerId: string;
  position: Point;
  boundingBox: Rect;
  direction: string;
}

export interface ElementMapNet {
  stableId: string;
  ownerId: string;
  netName: string;
  segments: Point[][];
  endpoints: unknown;
  junctions: { id: string; at: Point; diameter: number }[];
  visible: boolean;
}

export interface RenderScene {
  entities: ElementMapEntity[];
  ports: ElementMapPort[];
  nets: ElementMapNet[];
}

const PORT_HIT_RADIUS = 4;
const NET_HIT_RADIUS = 3;

function entityTypeOf(node: LayoutNode): string {
  if (node.kind === 'module-expanded' || node.kind === 'module-collapsed') return 'module';
  if (node.kind === 'placeholder') return 'placeholder';
  return node.symbol.type;
}

function portBox(p: Point): Rect {
  return { x: p.x - PORT_HIT_RADIUS, y: p.y - PORT_HIT_RADIUS, w: PORT_HIT_RADIUS * 2, h: PORT_HIT_RADIUS * 2 };
}

/** LayoutNode/LayoutEdge から Element Map を組み立てる (座標は Renderer と同一ソース)。 */
export function buildRenderScene(layout: DiagramLayout): RenderScene {
  const entities: ElementMapEntity[] = [];
  const ports: ElementMapPort[] = [];
  const nets: ElementMapNet[] = [];
  let z = 0;

  const walk = (node: LayoutNode, parentId: string | null): void => {
    entities.push({
      stableId: node.id,
      entityType: entityTypeOf(node),
      boundingBox: { ...node.rect },
      parentId,
      zOrder: z++,
      visible: true,
    });

    for (const [name, placement] of node.ports) {
      ports.push({
        stableId: `${node.id}#${name}`,
        ownerId: node.id,
        position: { ...placement.outer },
        boundingBox: portBox(placement.outer),
        direction: placement.port.direction,
      });
    }

    for (const edge of node.edges) {
      nets.push(netEntryOf(node.id, edge));
    }

    for (const child of node.children) walk(child, node.id);
  };

  walk(layout.root, null);
  return { entities, ports, nets };
}

function netEntryOf(ownerId: string, edge: LayoutEdge): ElementMapNet {
  return {
    stableId: `${ownerId}#net:${edge.net.name}`,
    ownerId,
    netName: edge.net.name,
    segments: edge.paths.map((path) => path.map((p) => ({ ...p }))),
    endpoints: edge.net.endpoints,
    junctions: edge.junctions.map((j) => ({ id: j.id, at: { ...j.at }, diameter: j.diameter })),
    visible: edge.visible,
  };
}

export type HitKind = 'body' | 'port' | 'label' | 'net-segment' | 'junction';

export interface ElementHit {
  stableId: string;
  entityType: string;
  zOrder: number;
  hitKind: HitKind;
}

function pointInRect(p: Point, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return Math.hypot(p.x - projX, p.y - projY);
}

/** 指定座標に重なる要素をすべて返す (zOrder 降順、複数 hitKind 対応)。 */
export function hitTest(scene: RenderScene, point: Point): ElementHit[] {
  const hits: ElementHit[] = [];

  for (const port of scene.ports) {
    if (pointInRect(point, port.boundingBox)) {
      hits.push({ stableId: port.stableId, entityType: 'port', zOrder: 1_000_000, hitKind: 'port' });
    }
  }

  for (const net of scene.nets) {
    if (!net.visible) continue;
    for (const j of net.junctions) {
      if (Math.hypot(point.x - j.at.x, point.y - j.at.y) <= Math.max(j.diameter / 2, NET_HIT_RADIUS)) {
        hits.push({ stableId: net.stableId, entityType: 'net', zOrder: 999_999, hitKind: 'junction' });
      }
    }
    for (const segment of net.segments) {
      for (let i = 0; i < segment.length - 1; i++) {
        if (distToSegment(point, segment[i]!, segment[i + 1]!) <= NET_HIT_RADIUS) {
          hits.push({ stableId: net.stableId, entityType: 'net', zOrder: 999_998, hitKind: 'net-segment' });
          break;
        }
      }
    }
  }

  for (const entity of scene.entities) {
    if (pointInRect(point, entity.boundingBox)) {
      hits.push({ stableId: entity.stableId, entityType: entity.entityType, zOrder: entity.zOrder, hitKind: 'body' });
    }
  }

  return hits.sort((a, b) => b.zOrder - a.zOrder);
}

/** 矩形範囲に (一部でも) 重なる Entity を返す。 */
export function elementsInRect(scene: RenderScene, rect: Rect): ElementMapEntity[] {
  const overlaps = (a: Rect, b: Rect): boolean =>
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  return scene.entities.filter((e) => overlaps(e.boundingBox, rect)).sort((a, b) => a.zOrder - b.zOrder);
}
