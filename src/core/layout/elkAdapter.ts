/**
 * ELK.js による階層配置 (仕様書 §12)。
 *
 * ELK は「どのノードをどこに置くか」だけを決める。図形の寸法、ポート位置、
 * Module の内側余白は既に layout.ts が確定させてあるので、ELK には
 * サイズ付きの箱と辺だけを渡し、返ってきた座標でノードを動かす。
 *
 * ELK は §7 の制約群 (align / distribute / same-size …) を表現できないため、
 * その適用は constraints.ts のポストパスが受け持つ。順序は
 * ELK → 制約ポストパス で、後段が最終的な位置を決める。
 */

import type { ElkNode, ElkExtendedEdge } from 'elkjs/lib/elk-api';

import type { LayoutSettings } from './settings';
import type { LayoutNode } from './types';
import { translate } from './geometry';

/** ELK インスタンスを供給する。Worker 版と同期版を差し替えられるようにする。 */
export type ElkFactory = () => { layout(graph: ElkNode): Promise<ElkNode> };

export interface ElkOptions {
  settings: LayoutSettings;
  /** 展開 Module も含めて階層のまま解かせるか。 */
  hierarchical?: boolean;
}

/**
 * 配置済みツリーを ELK で置き直す。
 * 失敗しても呼び出し側が元の配置をそのまま使えるよう、例外は投げずに false を返す。
 */
export async function applyElkLayout(
  root: LayoutNode,
  factory: ElkFactory,
  options: ElkOptions,
): Promise<boolean> {
  const elk = factory();
  const graph = toElkGraph(root, options);
  if (!graph.children || graph.children.length === 0) return false;

  const result = await elk.layout(graph);
  applyPositions(root, result);
  return true;
}

/** LayoutNode ツリーを ELK のグラフへ写す。 */
function toElkGraph(root: LayoutNode, options: ElkOptions): ElkNode {
  const s = options.settings;

  const layoutOptions: Record<string, string> = {
    'elk.algorithm': 'layered',
    // 信号は左から右へ流れる
    'elk.direction': 'RIGHT',
    'elk.layered.spacing.nodeNodeBetweenLayers': String(s.spacing.layer),
    'elk.spacing.nodeNode': String(s.spacing.node),
    'elk.spacing.edgeNode': String(s.spacing.edge),
    'elk.padding': `[top=${s.headerHeight + s.contentPadding.top},left=${s.contentPadding.left},bottom=${s.contentPadding.bottom},right=${s.contentPadding.right}]`,
    // 直交配線 (§7.4)
    'elk.edgeRouting': 'ORTHOGONAL',
    // 展開 Module の中身も同じ解に含める
    'elk.hierarchyHandling':
      options.hierarchical === false ? 'SEPARATE_CHILDREN' : 'INCLUDE_CHILDREN',
  };

  return {
    id: 'root',
    layoutOptions,
    children: root.children.map((c) => toElkNode(c, s)),
    edges: collectEdges(root),
  };
}

function toElkNode(node: LayoutNode, s: LayoutSettings): ElkNode {
  const out: ElkNode = {
    id: node.id,
    width: node.rect.w,
    height: node.rect.h,
  };

  if (node.children.length > 0) {
    out.children = node.children.map((c) => toElkNode(c, s));
    out.edges = collectEdges(node);
    out.layoutOptions = {
      'elk.padding': `[top=${node.headerHeight + s.contentPadding.top},left=${s.contentPadding.left},bottom=${s.contentPadding.bottom},right=${s.contentPadding.right}]`,
    };
  }

  return out;
}

/**
 * その階層の Net を ELK の辺へ写す。
 * ELK は端点にノード id を要求するので、Module 自身へ繋がる端点は
 * 親のノード id へ寄せる (ELK 側にポート概念を持ち込まない)。
 */
function collectEdges(parent: LayoutNode): ElkExtendedEdge[] {
  const known = new Set(parent.children.map((c) => c.id));
  const byInstance = new Map(parent.children.map((c) => [c.instanceName, c.id]));
  const out: ElkExtendedEdge[] = [];

  for (const edge of parent.edges) {
    const ids: string[] = [];
    for (const e of edge.net.endpoints) {
      if (e.target.kind === 'self-port') continue;
      const id = byInstance.get(e.endpoint.instance);
      if (id && known.has(id)) ids.push(id);
    }

    // 同一階層に両端がある Net だけを ELK へ渡す
    const unique = [...new Set(ids)];
    if (unique.length < 2) continue;

    for (let i = 1; i < unique.length; i++) {
      out.push({
        id: `${parent.id}:${edge.net.name}:${i}`,
        sources: [unique[0]!],
        targets: [unique[i]!],
      } as ElkExtendedEdge);
    }
  }

  return out;
}

/** ELK の結果座標をツリーへ反映する。ELK の座標は親からの相対。 */
function applyPositions(node: LayoutNode, elk: ElkNode, originX = 0, originY = 0): void {
  const byId = new Map((elk.children ?? []).map((c) => [c.id, c]));

  for (const child of node.children) {
    const result = byId.get(child.id);
    if (!result || result.x === undefined || result.y === undefined) continue;

    const targetX = originX + result.x;
    const targetY = originY + result.y;
    translate(child, targetX - child.rect.x, targetY - child.rect.y);

    applyPositions(child, result, targetX, targetY);
  }
}
