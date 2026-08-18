/**
 * SvgNode を React 要素へ変換する。
 *
 * core は SvgNode という中間表現までしか作らない。React 描画と
 * SVG 文字列書き出し (`toSvgString`) がこの同じツリーを共有するので、
 * 画面で見えているものと Export されるものが必ず一致する。
 */

import { createElement, Fragment, type ReactElement } from 'react';
import type { SvgNode } from '../core/symbols/types';

export function SvgTree({ node }: { node: SvgNode }): ReactElement {
  return renderNode(node, '0');
}

function renderNode(n: SvgNode, key: string): ReactElement {
  const props: Record<string, unknown> = { key };

  for (const [k, v] of Object.entries(n.attrs ?? {})) {
    if (v === undefined || v === '') continue;
    props[reactAttrName(k)] = v;
  }

  if (n.text !== undefined) {
    return createElement(n.tag, props, n.text);
  }
  if (!n.children || n.children.length === 0) {
    return createElement(n.tag, props);
  }

  return createElement(
    n.tag,
    props,
    n.children.map((c, i) => renderNode(c, `${key}.${i}`)),
  );
}

/**
 * SVG 属性名を React が期待する形へ直す。
 *
 * core 側は SVG 本来の kebab-case (`stroke-width`) で書く。文字列書き出し
 * (`toSvgString`) はそのまま使えるが、React は既知の SVG プロパティを
 * camelCase で受け取る規約なので、ここで変換する。
 * `data-*` と `aria-*` は kebab のままが正しいので触らない。
 */
function reactAttrName(name: string): string {
  if (!name.includes('-')) return name;
  if (name.startsWith('data-') || name.startsWith('aria-')) return name;
  return name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

/** ツリーの配列をまとめて描く。 */
export function SvgTrees({ nodes }: { nodes: readonly SvgNode[] }): ReactElement {
  return createElement(
    Fragment,
    null,
    nodes.map((n, i) => renderNode(n, String(i))),
  );
}
