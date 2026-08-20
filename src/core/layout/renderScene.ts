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
import { isResizableSymbolType } from '../symbols/capability';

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
 * visualOutline/selectionBounds/hitGeometry は引き続き未実装のまま undefined
 * (GEO-2/PR-2 スコープ: Symbol 種別ごとの実形状データが必要)。
 *
 * routingGeometryVersion は SymbolInstance から読み込む（module-expanded では 1 に）。
 */
export function symbolGeometryOf(node: LayoutNode): SymbolGeometry {
  const ports = connectionPinsFromPorts(node.ports);
  const routingGeometryVersion = node.instance?.routingGeometryVersion ?? 1;
  const routingKeepout =
    routingGeometryVersion === 2 ? computeRoutingKeepout(node.rect, ports, 4).keepout : undefined;

  return {
    id: node.id,
    bounds: node.rect,
    fixedSize: !isResizableSymbolType(node.symbol.type, node.symbol.variant),
    ports,
    visualOutline: undefined,
    routingKeepout,
    selectionBounds: undefined,
    hitGeometry: undefined,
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
