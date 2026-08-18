/**
 * 配置結果の型。
 *
 * ここは「再生成可能なキャッシュ」であって正本ではない (仕様書 §3.2)。
 * 正本は layoutConstraints 側にあり、この構造は毎回作り直される。
 *
 * M3 では素朴な層別配置で埋め、M5 で ELK.js + 制約ポストパスに差し替える。
 * 差し替えても Renderer が影響を受けないよう、エンジンではなくこの型を境界にする。
 */

import type { Point, Rect, Side, Size } from '../model/types';
import type { ModuleModel, NetModel, PortModel, SymbolModel } from '../model/semantic';
import type { SymbolInstance } from '../symbols/registry';

/**
 * Module Port の配置。inset-tab は接続点を2つ持つ (仕様書 §4.4)。
 *
 *   outer … Module 境界。親から見た接続点
 *   inner … Tab の内端。Module 内部から見た接続点
 *
 * この2点があるので、階層をまたぐ配線が Module の枠を突き抜けずに済む。
 */
export interface PortPlacement {
  port: PortModel;
  side: Side;
  outer: Point;
  inner: Point;
  /** 表示するか。role 別の signalVisibility が hidden なら false (§10)。 */
  visible: boolean;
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
