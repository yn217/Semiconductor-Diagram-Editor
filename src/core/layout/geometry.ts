/**
 * `layout.ts` / `constraints.ts` / `elkAdapter.ts` が共通で使う純粋なノード幾何ヘルパー。
 *
 * この3ファイルは互いを import し合っていたため (constraints.ts/elkAdapter.ts が
 * `translate` を layout.ts から取得)、ブラウザの ESM ローダで循環 import による
 * TDZ エラー (`applyRouteViaConstraints is not defined` 等) を起こしていた。
 * Vitest (Node/vite-node) では問題なく通っていたため気付きにくい ("false green")。
 * 依存の無いこのファイルへ切り出すことで循環を断つ。
 */

import type { LayoutNode } from './types';

/** ノードとその子孫を平行移動する。ポート座標も一緒に動かす。 */
export function translate(node: LayoutNode, dx: number, dy: number): void {
  if (dx === 0 && dy === 0) return;
  node.rect = { ...node.rect, x: node.rect.x + dx, y: node.rect.y + dy };

  for (const p of node.ports.values()) {
    p.outer = { x: p.outer.x + dx, y: p.outer.y + dy };
    p.inner = { x: p.inner.x + dx, y: p.inner.y + dy };
  }
  for (const e of node.edges) {
    e.paths = e.paths.map((path) => path.map((pt) => ({ x: pt.x + dx, y: pt.y + dy })));
    e.junctions = e.junctions.map((j) => ({ ...j, at: { x: j.at.x + dx, y: j.at.y + dy } }));
  }
  for (const c of node.children) translate(c, dx, dy);
}
