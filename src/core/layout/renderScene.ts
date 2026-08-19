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
 * 計算なし、既存フィールドの読み取りのみ。
 * R2 時点では visualOutline/routingKeepout/selectionBounds/hitGeometry は undefined。
 *
 * routingGeometryVersion は SymbolInstance から読み込む（module-expanded では 1 に）。
 */
export function symbolGeometryOf(node: LayoutNode): SymbolGeometry {
  return {
    id: node.id,
    bounds: node.rect,
    fixedSize: false, // R2 では常に false（R3+ で instance 情報から判定）
    ports: connectionPinsFromPorts(node.ports),
    // R2 では以下は undefined（後続フェーズで実装）
    visualOutline: undefined,
    routingKeepout: undefined,
    selectionBounds: undefined,
    hitGeometry: undefined,
    // Routing geometry version。symbol ノードは instance から読み込み、
    // module-expanded ノード（instance === undefined）はデフォルト 1
    routingGeometryVersion: node.instance?.routingGeometryVersion ?? 1,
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
