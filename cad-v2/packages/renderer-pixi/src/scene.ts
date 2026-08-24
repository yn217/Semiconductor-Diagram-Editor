import type { CadDocumentV1, EntityId, ModuleDto, PointDto } from '@cad-v2/core';

export const CAD_SCENE_LAYER_ORDER = [
  'background', 'grid', 'module-frames', 'nets', 'symbols', 'ports', 'labels', 'overlays',
] as const;

export type CadSceneLayer = (typeof CAD_SCENE_LAYER_ORDER)[number];

interface SceneNodeBase {
  readonly id: string;
  readonly entityId: EntityId;
  readonly layer: CadSceneLayer;
}

export interface SceneRectNode extends SceneNodeBase {
  readonly kind: 'rect';
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly fill: number;
  readonly stroke: number;
  readonly strokeWidth: number;
  readonly radius: number;
}

export interface SceneCircleNode extends SceneNodeBase {
  readonly kind: 'circle';
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly fill: number;
  readonly stroke: number;
  readonly strokeWidth: number;
}

export interface ScenePolylineNode extends SceneNodeBase {
  readonly kind: 'polyline';
  readonly points: readonly PointDto[];
  readonly stroke: number;
  readonly strokeWidth: number;
}

export interface SceneTextNode extends SceneNodeBase {
  readonly kind: 'text';
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly color: number;
  readonly fontSize: number;
  readonly anchorX: number;
  readonly anchorY: number;
}

export type CadSceneNode = SceneRectNode | SceneCircleNode | ScenePolylineNode | SceneTextNode;

export interface CadScene {
  readonly documentId: EntityId;
  readonly moduleId: EntityId;
  readonly width: number;
  readonly height: number;
  readonly gridSize: number;
  readonly background: number;
  readonly nodes: readonly CadSceneNode[];
}

export interface SceneProjectionOptions {
  readonly moduleId?: EntityId;
  readonly gridSize?: number;
}

function byId<T extends { readonly id: EntityId }>(record: Readonly<Record<EntityId, T>>): readonly T[] {
  return Object.values(record).sort((a, b) => a.id.localeCompare(b.id));
}

function label(id: string, entityId: EntityId, text: string, x: number, y: number, fontSize = 12): SceneTextNode {
  return {
    kind: 'text', id, entityId, layer: 'labels', x, y, text,
    color: 0x243247, fontSize, anchorX: 0.5, anchorY: 0.5,
  };
}

function projectModule(module: ModuleDto): readonly CadSceneNode[] {
  const nodes: CadSceneNode[] = [];
  const frame = module.frame;
  nodes.push({
    kind: 'rect', id: `module:${module.id}:frame`, entityId: module.id, layer: 'module-frames',
    x: frame.position.x, y: frame.position.y, width: frame.size.width, height: frame.size.height,
    fill: 0xf8fafc, stroke: 0x64748b, strokeWidth: 2, radius: 4,
  });
  nodes.push(label(`module:${module.id}:label`, module.id, module.name, frame.position.x + 12, frame.position.y + 14, 13));

  for (const net of byId(module.nets)) {
    const points = [
      ...net.portIds.map(id => module.ports[id]?.position).filter((point): point is PointDto => point !== undefined),
      ...net.junctionIds.map(id => module.junctions[id]?.position).filter((point): point is PointDto => point !== undefined),
    ];
    if (points.length >= 2) {
      nodes.push({
        kind: 'polyline', id: `net:${net.id}:path`, entityId: net.id, layer: 'nets',
        points, stroke: 0x2563eb, strokeWidth: 2,
      });
      const midpoint = points[Math.floor(points.length / 2)];
      if (midpoint) nodes.push(label(`net:${net.id}:label`, net.id, net.name, midpoint.x, midpoint.y - 9, 10));
    }
  }

  for (const symbol of byId(module.symbols)) {
    nodes.push({
      kind: 'rect', id: `symbol:${symbol.id}:body`, entityId: symbol.id, layer: 'symbols',
      x: symbol.position.x, y: symbol.position.y, width: symbol.size.width, height: symbol.size.height,
      fill: 0xe8eef8, stroke: 0x35557d, strokeWidth: 1.5, radius: 3,
    });
    nodes.push(label(
      `symbol:${symbol.id}:label`, symbol.id, symbol.name,
      symbol.position.x + symbol.size.width / 2, symbol.position.y + symbol.size.height / 2,
    ));
  }

  for (const port of byId(module.ports)) {
    nodes.push({
      kind: 'circle', id: `port:${port.id}:pin`, entityId: port.id, layer: 'ports',
      x: port.position.x, y: port.position.y, radius: 3.5,
      fill: 0xffffff, stroke: 0x1e3a5f, strokeWidth: 1.5,
    });
    const direction = port.side === 'left' ? 1 : port.side === 'right' ? -1 : 0;
    nodes.push({
      ...label(`port:${port.id}:label`, port.id, port.name, port.position.x + direction * 18, port.position.y, 9),
      anchorX: port.side === 'left' ? 0 : port.side === 'right' ? 1 : 0.5,
    });
  }
  return nodes;
}

export function projectCadDocumentToScene(
  document: CadDocumentV1,
  options: SceneProjectionOptions = {},
): CadScene {
  const moduleId = options.moduleId ?? document.topModuleId;
  const module = document.modules[moduleId];
  if (!module) throw new Error(`Cannot project missing module ${moduleId}.`);
  return {
    documentId: document.id,
    moduleId,
    width: module.frame.position.x + module.frame.size.width,
    height: module.frame.position.y + module.frame.size.height,
    gridSize: options.gridSize ?? 20,
    background: 0xf1f5f9,
    nodes: projectModule(module),
  };
}

export type { CadDocumentV1, EntityId, PointDto } from '@cad-v2/core';
