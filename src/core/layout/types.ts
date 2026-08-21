/**
 * 配置結果の型。
 *
 * ここは「再生成可能なキャッシュ」であって正本ではない (仕様書 §3.2)。
 * 正本は layoutConstraints 側にあり、この構造は毎回作り直される。
 *
 * M3 では素朴な層別配置で埋め、M5 で ELK.js + 制約ポストパスに差し替える。
 * 差し替えても Renderer が影響を受けないよう、エンジンではなくこの型を境界にする。
 */

import type { GeometryShape, Point, Rect, Side, Size } from '../model/types';
import type { ModuleModel, NetModel, PortModel, SymbolModel } from '../model/semantic';
import type { SymbolInstance } from '../symbols/registry';
import type { ConnectionPin, SvgNode } from '../symbols/types';

/**
 * Module Port の配置。inset-tab は接続点を2つ持つ (仕様書 §4.4)。
 *
 *   outer … Module 境界。親から見た接続点
 *   inner … Tab の内端。Module 内部から見た接続点
 *
 * この2点があるので、階層をまたぐ配線が Module の枠を突き抜けずに済む。
 *
 * Routing v2 対応: optional フィールド normal/minimumLead を保持。
 * 所有者: GeometryEngine (SymbolDefinition.ports() → 絶対座標化の過程で計算)
 */
export interface PortPlacement {
  port: PortModel;
  side: Side;
  outer: Point;
  inner: Point;
  /** 表示するか。role 別の signalVisibility が hidden なら false (§10)。 */
  visible: boolean;
  /**
   * ポート出射方向の単位ベクトル（ルートの図座標系）。
   * Routing v2 で配線の方向制約に使う。
   */
  normal?: { x: number; y: number };
  /**
   * ポートからの最小リード長（ポート出射方向に沿う相対座標での距離、単位 px）。
   * Routing v2 で配線が必ず一定距離ポートから延びることを保証する。
   */
  minimumLead?: number;
}

export type NodeKind = 'symbol' | 'module-collapsed' | 'module-expanded' | 'placeholder';

export interface LayoutNode {
  id: string;
  instanceName: string;
  kind: NodeKind;
  symbol: SymbolModel;
  /** 図全体の座標系での矩形。 */
  rect: Rect;
  /** 階層の深さ。枠の線幅・色を変えるのに使う (§5.1)。 */
  depth: number;
  /** Symbol ライブラリの実体。module-expanded では undefined。 */
  instance?: SymbolInstance;
  /** ポート名 → 配置。 */
  ports: Map<string, PortPlacement>;
  /** module-expanded のときの内部要素。 */
  children: LayoutNode[];
  /** module-expanded のときの内部配線。 */
  edges: LayoutEdge[];
  /** 展開先の Module Definition。 */
  moduleName?: string;
  /** Header の高さ。content-padding はこの下から測る (§5.1)。 */
  headerHeight: number;
  /** Drawing-only orthogonal rotation. Semantic ports remain unchanged. */
  rotation?: 0 | 90 | 180 | 270;
  /** Drawing-only stacking order. Presentation regions use this before normal nodes. */
  zIndex?: number;
}

/** 明示 Junction の描画位置 (仕様書 §7.4)。 */
export interface JunctionPlacement {
  id: string;
  at: Point;
  diameter: number;
}

export interface LayoutEdge {
  net: NetModel;
  /**
   * 直交折れ線。1本の Net が複数端点を持つため、経路は複数本になる。
   * 各要素が1本のポリラインで、始点から終点まで繋がっている。
   */
  paths: Point[][];
  /** 明示 Junction だけがここに入る。単なる交差は含めない (§7.4)。 */
  junctions: JunctionPlacement[];
  /** role 別 signalVisibility の結果。hidden の Net は描かないが検査は続ける (§10)。 */
  visible: boolean;
}

export interface DiagramLayout {
  /** 最上位 Module の枠。 */
  root: LayoutNode;
  size: Size;
  /** 全ノードを平坦化したもの。選択やヒットテストに使う。 */
  flat: LayoutNode[];
}

/** 2点が同じか (丸め誤差を吸収)。 */
export function samePoint(a: Point, b: Point, eps = 0.01): boolean {
  return Math.abs(a.x - b.x) < eps && Math.abs(a.y - b.y) < eps;
}

/** ノードを深さ優先で平坦化する。 */
export function flatten(node: LayoutNode, out: LayoutNode[] = []): LayoutNode[] {
  out.push(node);
  for (const c of node.children) flatten(c, out);
  return out;
}

/** 図中の全 Edge を集める (階層内部も含む)。 */
export function allEdges(node: LayoutNode, out: LayoutEdge[] = []): LayoutEdge[] {
  out.push(...node.edges);
  for (const c of node.children) allEdges(c, out);
  return out;
}

export type { ModuleModel, NetModel, SymbolModel, Rect, Point, Size };

// ---------------------------------------------------------------- Geometry Engine Types

/**
 * シンボルの完全な形状情報。ローカル座標系から絶対座標系への変換後のデータ。
 *
 * SymbolDefinition.measure()/ports() が返すローカル座標の値を、
 * GeometryEngine が LayoutNode の位置と回転を適用して絶対座標化した結果。
 *
 * すべての consuming code path (Router, HitTest, DragPreview, Element Map)
 * がこの型を読むことで、重複した geometry 計算を排除する（§2のアーキテクチャ目標）。
 *
 * 所有者:
 * - bounds, fixedSize: GeometryEngine (SymbolDefinition.measure() → 絶対座標化)
 * - ports: GeometryEngine (SymbolDefinition.ports() → 絶対座標化)
 * - visualOutline, selectionBounds, hitGeometry: GeometryEngine
 * - routingKeepout: GeometryEngine (bounds + margin)
 * - routingGeometryVersion: Registry / SymbolDefinition の variant
 *
 * @see ARCHITECTURE_GATE.md §2, §4, §6
 */
export interface SymbolGeometry {
  /**
   * 対応する LayoutNode.id（stable id）。`__CAD_DEBUG__.getSymbolGeometry(id)`
   * 等、id によるルックアップの唯一の鍵。
   *
   * 所有者: GeometryEngine (LayoutNode.id をそのまま転記するだけ、再計算なし)
   */
  id: string;
  /** シンボルの外接矩形（絶対座標系、panning/zoom 適用前）。 */
  bounds: Rect;
  /**
   * 描画ツリー (module-expanded ノードには存在しない。展開Moduleの中身は
   * Renderer 側が再帰で組む)。`SymbolInstance.node` と同一参照 — 再計算・
   * 複製なし。GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.5 移行完了条件
   * 「DiagramView から LayoutNode.instance.node を直接描画する処理を禁止する」
   * に対応するため、Renderer はこのフィールド経由で読む
   * (`node.instance.node` を直接参照しない)。
   *
   * 所有者: registry.ts の instantiate() (SymbolDef.render() の結果をそのまま転記)
   */
  renderNode?: SvgNode;
  /**
   * シンボルが固定寸法か否か。
   * true のとき、ユーザーリサイズは側辺 port を移動させない。
   */
  fixedSize: boolean;
  /** ポート情報。ConnectionPin[] の各要素は normal/minimumLead を持つ。 */
  ports: ConnectionPin[];
  /**
   * 視覚的な輪郭。描画の際に使う形状（曲線を含む可能性）。
   * 絶対座標系 (bounds と同じ座標系) の GeometryShape[]。
   * `SymbolDef.geometry()` 未実装の記号は、移行期間の措置として bounds を
   * 表す単一の 'rect' shape が入る (§5.2)。
   *
   * 所有者: GeometryEngine (SymbolDef.geometry() のローカル座標を絶対座標化)
   */
  visualOutline?: GeometryShape[];
  /**
   * 配線の障害物となるエリア（routing keepout）。
   * bounds + margin（通常数 px）。配線アルゴリズムはこれを避ける。
   * 絶対座標系。
   *
   * 所有者: GeometryEngine (bounds にマージンを加えて計算)
   */
  routingKeepout?: Rect;
  /**
   * 選択時のハイライト領域。通常は bounds と同じだが、
   * 視覚的に拡張する場合はここを使う。
   * 絶対座標系。
   *
   * 所有者: GeometryEngine (bounds ± selection margin)
   */
  selectionBounds?: Rect;
  /**
   * ポイント&クリックの当たり判定領域。
   * bounds より小さい（例：細い線のシンボル）場合に差異が生じる。
   * 絶対座標系の GeometryShape[]。未実装の記号は bounds と同じ 'rect' が入る。
   *
   * 所有者: GeometryEngine (シンボル固有の当たり判定形状)
   */
  hitGeometry?: GeometryShape[];
  /**
   * Router v1/v2 の選択フラグ。明示的にどちらを使うか指定する
   * （geometry attribute の欠落による silent fallback を防ぐ）。
   *
   * 1 … v1 Router (既存の obstacle 未使用パス)
   * 2 … v2 Router (routingKeepout 利用、lexicographic cost 等)
   *
   * 所有者: Registry (symbol type ごとに、ROUTING_V2_SYMBOL_TYPES リストで管理)
   *
   * @see ARCHITECTURE_GATE.md §6
   */
  routingGeometryVersion: 1 | 2;
}

/**
 * Net の配線経路 geometry。
 *
 * LayoutEdge をそのままコピーしたもの（再計算なし）。Router (orthogonal.ts)
 * が唯一の生成元であり、RenderScene はそれを読むだけ。
 *
 * 所有者: Router (orthogonal.ts の routeNet/routeNets)
 *
 * @see R4_HYPEREDGE_JUNCTION_DESIGN.md §3.1
 */
export interface NetRouteGeometry {
  netName: string;
  /** 直交折れ線。1本の Net が複数端点を持つため複数本になりうる。 */
  paths: Point[][];
  /** 明示 Junction だけ。単なる交差は含めない。 */
  junctions: JunctionPlacement[];
  visible: boolean;
}

/**
 * 描画・検査用の統合 geometry データ構造。
 *
 * LayoutNode ツリーから計算された SymbolGeometry の集約と、
 * Router が生成した配線経路 geometry の集約。
 * すべての consuming code path (SVG Renderer, Router, HitTest, Element Map, etc.)
 * がこのオブジェクトを読むことで geometry の duplicate を排除する。
 *
 * R1 時点では symbols のみだった。R4 で nets/junctions を追加。
 * Labels は未実装のまま（必要になった時点で追加）。
 *
 * @see ARCHITECTURE_GATE.md §2 (Target Architecture 図)
 */
export interface RenderScene {
  /** 図中のすべてのシンボル geometry。 */
  symbols: SymbolGeometry[];
  /** 図中のすべての Net の配線経路 geometry。 */
  nets: NetRouteGeometry[];
}
