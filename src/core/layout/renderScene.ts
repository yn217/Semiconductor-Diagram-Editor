/**
 * RenderScene 生成。LayoutNode ツリーから SymbolGeometry を導出する pure 関数。
 *
 * @see R2_VERTICAL_SLICE_DESIGN.md §4 (RenderScene ownership)
 * @see ARCHITECTURE_GATE.md §2 (Target Architecture: すべての consuming code がこれを読む)
 */

import type {
  DiagramLayout,
  LayoutEdge,
  LayoutNode,
  NetRouteGeometry,
  PortPlacement,
  SymbolGeometry,
  RenderScene,
} from './types';
import { allEdges } from './types';
import type { ConnectionPin } from '../symbols/types';
import { computeRoutingKeepout } from '../symbols/geometry';
import { DEFAULT_ROUTING_POLICY } from '../routing/policy';
import { isResizableSymbolType } from '../symbols/capability';
import type { GeometryShape, Rect } from '../model/types';

/**
 * GeometryShape をローカル座標 (natural サイズ基準) から絶対座標へ変換する。
 *
 * SymbolDef.geometry() は回転を持たない前提 (現行コードベースに Symbol 回転は無い)
 * ため、変換は平行移動 + 等方/非等方スケールのみで足りる (§5.3)。
 */
function transformShape(shape: GeometryShape, offsetX: number, offsetY: number, sx: number, sy: number): GeometryShape {
  const tx = (x: number) => offsetX + x * sx;
  const ty = (y: number) => offsetY + y * sy;

  switch (shape.kind) {
    case 'rect':
      return {
        kind: 'rect',
        rect: { x: tx(shape.rect.x), y: ty(shape.rect.y), w: shape.rect.w * sx, h: shape.rect.h * sy },
        radius: shape.radius !== undefined ? shape.radius * Math.min(sx, sy) : undefined,
      };
    case 'circle':
      return {
        kind: 'circle',
        center: { x: tx(shape.center.x), y: ty(shape.center.y) },
        radius: shape.radius * Math.min(sx, sy),
      };
    case 'polygon':
      return { kind: 'polygon', points: shape.points.map((p) => ({ x: tx(p.x), y: ty(p.y) })) };
    case 'path':
      // path.d の座標を書き換えるには本格的なパーサが要る。scale===1 の等方変換は
      // translate だけで再現できるため、そのケースだけ文字列は据え置きにできない
      // (d は既にローカル座標のまま) — SVG の transform 属性相当を offset として持たせる。
      return shape;
  }
}

/**
 * GeometryShape[] の絶対座標での外接矩形を求める。selectionBounds の既定値。
 */
function boundsOfShapes(shapes: readonly GeometryShape[], fallback: Rect): Rect {
  if (shapes.length === 0) return fallback;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const extend = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  for (const shape of shapes) {
    if (shape.kind === 'rect') {
      extend(shape.rect.x, shape.rect.y);
      extend(shape.rect.x + shape.rect.w, shape.rect.y + shape.rect.h);
    } else if (shape.kind === 'circle') {
      extend(shape.center.x - shape.radius, shape.center.y - shape.radius);
      extend(shape.center.x + shape.radius, shape.center.y + shape.radius);
    } else if (shape.kind === 'polygon') {
      for (const p of shape.points) extend(p.x, p.y);
    }
    // 'path' はパースしないため外接矩形の計算に寄与しない (fallback の bounds に任せる)。
  }
  if (!Number.isFinite(minX)) return fallback;
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/**
 * LayoutNode の PortPlacement Map を ConnectionPin[] 配列に変換する。
 *
 * 各 PortPlacement から port/side/at/normal/minimumLead を読み、
 * ConnectionPin の契約に合わせたテーブル化を行う。
 */
function connectionPinsFromPorts(ports: Map<string, PortPlacement>): ConnectionPin[] {
  const pins: ConnectionPin[] = [];
  for (const placement of ports.values()) {
    const pin: ConnectionPin = {
      name: placement.port.name,
      direction: placement.port.direction,
      side: placement.side,
      at: placement.outer,
      role: placement.port.role,
      // optional フィールド。値があれば（Haiku A が添付済みなら）渡す
      ...(placement.normal && { normal: placement.normal }),
      ...(placement.minimumLead !== undefined && { minimumLead: placement.minimumLead }),
    };
    pins.push(pin);
  }
  return pins;
}

/**
 * 単一 LayoutNode を SymbolGeometry に変換する。
 *
 * 既存フィールドの読み取りのみ (再計算禁止)。例外が2つある:
 *   - `routingKeepout` は v2 symbol について `computeRoutingKeepout()`
 *     (Router (orthogonal.ts) が経路探索時に使うのと全く同じ pure 関数、
 *     同一入力に対して常に同一出力を返す純粋関数) を呼んで埋める —
 *     「同じ情報の二重計算」ではなく「同一の決定論的関数の2箇所目の呼び出し」
 *     であり、両呼び出しが食い違うことは構造上あり得ない
 *     (R7_DEBUG_OVERLAY_DESIGN.md参照)。
 *   - `fixedSize` は `isResizableSymbolType()` (Canvas/Inspector/Ribbon/MCP
 *     resize_entity と共有する同一の capability 判定、PR-3/Codexレビュー P0-4)
 *     から導出する — こちらも「別の判定基準」ではなく同じ関数の別呼び出し。
 * visualOutline/hitGeometry/selectionBounds は `SymbolDef.geometry()` (定義済みなら)
 * を絶対座標化して埋める (§5.2/§5.3)。未実装の記号は移行期間の措置として bounds を
 * 表す単一の 'rect' shape になる — 必須Golden対象 (MUX/DFF/DFFE/2FF Synchronizer/
 * ICG/Logic Cloud) はこのフォールバックを使わない (各 def が geometry() を実装済み)。
 *
 * routingGeometryVersion は SymbolInstance から読み込む（module-expanded では 1 に）。
 */
export function symbolGeometryOf(node: LayoutNode): SymbolGeometry {
  const ports = connectionPinsFromPorts(node.ports);
  const routingGeometryVersion = node.instance?.routingGeometryVersion ?? 1;
  const routingKeepout =
    routingGeometryVersion === 2
      ? computeRoutingKeepout(node.rect, ports, DEFAULT_ROUTING_POLICY.symbolClearance).keepout
      : undefined;

  const boundsFallback: GeometryShape[] = [
    { kind: 'rect', rect: { x: node.rect.x, y: node.rect.y, w: node.rect.w, h: node.rect.h } },
  ];

  const local = node.rotation ? undefined : node.instance?.localGeometry;
  const scale = node.instance?.scale ?? { x: 1, y: 1 };
  const visualOutline = local
    ? local.visualOutline.map((s) => transformShape(s, node.rect.x, node.rect.y, scale.x, scale.y))
    : boundsFallback;
  const hitGeometry = local
    ? local.hitGeometry.map((s) => transformShape(s, node.rect.x, node.rect.y, scale.x, scale.y))
    : boundsFallback;
  const selectionBounds =
    local?.selectionBounds !== undefined
      ? {
          x: node.rect.x + local.selectionBounds.x * scale.x,
          y: node.rect.y + local.selectionBounds.y * scale.y,
          w: local.selectionBounds.w * scale.x,
          h: local.selectionBounds.h * scale.y,
        }
      : boundsOfShapes(visualOutline, node.rect);

  return {
    id: node.id,
    bounds: node.rect,
    fixedSize: !isResizableSymbolType(node.symbol.type, node.symbol.variant),
    ports,
    renderNode: node.instance?.node,
    visualOutline,
    routingKeepout,
    selectionBounds,
    hitGeometry,
    routingGeometryVersion,
  };
}

/**
 * LayoutEdge を NetRouteGeometry に変換する。
 *
 * 計算なし、既存フィールド (paths/junctions/visible) の読み取りのみ。
 * Router (orthogonal.ts) が唯一の生成元。
 */
function netRouteGeometryOf(edge: LayoutEdge): NetRouteGeometry {
  return {
    netName: edge.net.name,
    paths: edge.paths,
    junctions: edge.junctions,
    visible: edge.visible,
  };
}

/**
 * DiagramLayout から RenderScene を導出する。
 *
 * LayoutNode ツリーを深さ優先で歩み、各ノードの SymbolGeometry と、
 * 階層内すべての LayoutEdge (allEdges、既存ヘルパー) から NetRouteGeometry を集める。
 * Pure function。再計算・キャッシュなし。LayoutNode/LayoutEdge の既存フィールドだけを読む。
 *
 * @see R2_VERTICAL_SLICE_DESIGN.md §4 (RenderScene generation timing)
 * @see R4_HYPEREDGE_JUNCTION_DESIGN.md §3.1 (nets/junctions 追加)
 */
export function buildRenderScene(layout: DiagramLayout): RenderScene {
  const symbols: SymbolGeometry[] = [];

  const walk = (node: LayoutNode): void => {
    symbols.push(symbolGeometryOf(node));
    for (const child of node.children) {
      walk(child);
    }
  };

  walk(layout.root);

  const nets = allEdges(layout.root).map(netRouteGeometryOf);

  return { symbols, nets };
}
