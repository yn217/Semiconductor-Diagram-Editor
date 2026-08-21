/**
 * SvgNode の組み立てと文字列化。
 *
 * 各 def はここのビルダーだけを使って図形を書く。DOM も React も触らないので、
 * Vitest から純関数としてジオメトリを検証できるし、そのまま SVG Export にも回せる。
 */

import type { SvgNode } from './types';

type Attrs = Record<string, string | number | undefined>;

export function node(tag: string, attrs?: Attrs, children?: SvgNode[]): SvgNode {
  const n: SvgNode = { tag };
  if (attrs) n.attrs = attrs;
  if (children && children.length > 0) n.children = children;
  return n;
}

export function g(attrs: Attrs | undefined, children: SvgNode[]): SvgNode {
  return node('g', attrs, children);
}

export function rect(x: number, y: number, w: number, h: number, attrs?: Attrs): SvgNode {
  return node('rect', { x, y, width: w, height: h, ...attrs });
}

export function circle(cx: number, cy: number, r: number, attrs?: Attrs): SvgNode {
  return node('circle', { cx, cy, r, ...attrs });
}

export function path(d: string, attrs?: Attrs): SvgNode {
  return node('path', { d, ...attrs });
}

export function line(x1: number, y1: number, x2: number, y2: number, attrs?: Attrs): SvgNode {
  return node('line', { x1, y1, x2, y2, ...attrs });
}

export function polyline(points: readonly { x: number; y: number }[], attrs?: Attrs): SvgNode {
  return node('polyline', { points: points.map((p) => `${r2(p.x)},${r2(p.y)}`).join(' '), ...attrs });
}

export interface TextOptions extends Attrs {
  anchor?: 'start' | 'middle' | 'end';
  baseline?: 'auto' | 'middle' | 'hanging';
  size?: number;
  weight?: number | string;
  family?: string;
  fill?: string;
}

export function text(x: number, y: number, content: string, o: TextOptions = {}): SvgNode {
  const { anchor, baseline, size, weight, family, ...rest } = o;
  return {
    tag: 'text',
    text: content,
    attrs: {
      x: r2(x),
      y: r2(y),
      'text-anchor': anchor ?? 'middle',
      'dominant-baseline': baseline ?? 'middle',
      'font-size': size ?? 10,
      'font-weight': weight ?? 700,
      'font-family': family,
      ...rest,
    },
  };
}

/** 出力を安定させるため座標を丸める。テストのスナップショットが揺れないようにもなる。 */
export function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ---------------------------------------------------------------- 文字列化

const VOID_SAFE = new Set(['rect', 'circle', 'line', 'path', 'polyline', 'polygon', 'use', 'ellipse']);

/**
 * SvgNode を SVG 文字列へ。SVG Export (M7) と、テストでの目視確認に使う。
 * 属性値とテキストは必ずエスケープする。
 */
export function toSvgString(n: SvgNode, indent = 0): string {
  const pad = '  '.repeat(indent);
  const attrs = Object.entries(n.attrs ?? {})
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => ` ${k}="${escapeAttr(String(v))}"`)
    .join('');

  if (n.text !== undefined) {
    return `${pad}<${n.tag}${attrs}>${escapeText(n.text)}</${n.tag}>`;
  }
  if (!n.children || n.children.length === 0) {
    return VOID_SAFE.has(n.tag) ? `${pad}<${n.tag}${attrs}/>` : `${pad}<${n.tag}${attrs}></${n.tag}>`;
  }

  const inner = n.children.map((c) => toSvgString(c, indent + 1)).join('\n');
  return `${pad}<${n.tag}${attrs}>\n${inner}\n${pad}</${n.tag}>`;
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ---------------------------------------------------------------- テキスト寸法

/**
 * 文字幅の概算。実描画前にフォントサイズを決める必要があるため、
 * 実測ではなく係数で見積もる。等幅ではない Arial 系の太字を想定した値。
 */
export function estimateTextWidth(s: string, fontSize: number): number {
  let units = 0;
  for (const ch of s) {
    if (/[　-鿿＀-￯]/.test(ch)) units += 1.0; // 全角
    else if (/[iIl1.,:;'|]/.test(ch)) units += 0.32;
    else if (/[A-Z@%WM]/.test(ch)) units += 0.72;
    else units += 0.58;
  }
  return units * fontSize;
}

/**
 * 与えられた幅に収まる最大のフォントサイズを返す (仕様書 §6.1)。
 *
 * 小型化しても文字を消さないのが要件なので、下限に達したらそれ以上は縮めず
 * 下限のまま返す。「入らないなら非表示」にはしない。
 */
export function fitFontSize(s: string, maxWidth: number, min: number, max: number): number {
  if (s === '') return min;
  const ideal = (maxWidth / estimateTextWidth(s, 1)) * 1;
  return Math.max(min, Math.min(max, Math.floor(ideal * 10) / 10));
}
