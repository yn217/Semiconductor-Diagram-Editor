/**
 * メモリ (仕様書 §6.5)。SRAM 1P / SRAM 2P / ROM / FIFO を用意する。
 * Async FIFO は CDC 側 (§6.7) に置く。
 *
 * SRAM 1P と 2P はポート構成で区別できなければ意味がないので、
 * 2P は A/B 2系統の独立したアドレス・データ端子を持たせる。
 */

import { g, path, rect, text, r2, fitFontSize } from '../svg';
import { distributeOnSide, minimumBox, type PortSpec } from '../geometry';
import {
  num,
  widthProp,
  type PortAnchor,
  type SvgNode,
  type SymbolDef,
  type SymbolProps,
  type SymbolStyle,
} from '../types';

const LEAD = 8;

interface MemorySpec {
  variant: string;
  title: string;
  caption: string[];
  ports(props: SymbolProps): { left: PortSpec[]; right: PortSpec[] };
}

/** アドレス幅。depth から導けるならそちらを使う。 */
function addrWidth(props: SymbolProps): number {
  const explicit = num(props, 'addressWidth', 0);
  if (explicit > 0) return Math.round(explicit);
  const depth = num(props, 'depth', 0);
  return depth > 1 ? Math.ceil(Math.log2(depth)) : 1;
}

const SPECS: MemorySpec[] = [
  {
    variant: 'sram1p',
    title: 'SRAM 1P',
    caption: ['SRAM', '1P'],
    ports: (p) => ({
      left: [
        { name: 'CLK', direction: 'input', role: 'clock', width: 1 },
        { name: 'CEN', direction: 'input', role: 'enable', activeLevel: 'low', width: 1 },
        { name: 'WEN', direction: 'input', activeLevel: 'low', width: 1 },
        { name: 'A', direction: 'input', width: addrWidth(p) },
        { name: 'D', direction: 'input', width: widthProp(p, 32) },
      ],
      right: [{ name: 'Q', direction: 'output', width: widthProp(p, 32) }],
    }),
  },
  {
    variant: 'sram2p',
    title: 'SRAM 2P',
    caption: ['SRAM', '2P'],
    ports: (p) => ({
      // 2P は書き込み系と読み出し系が独立している点が 1P との違い
      left: [
        { name: 'CLKA', direction: 'input', role: 'clock', width: 1 },
        { name: 'WENA', direction: 'input', activeLevel: 'low', width: 1 },
        { name: 'AA', direction: 'input', width: addrWidth(p) },
        { name: 'DA', direction: 'input', width: widthProp(p, 32) },
        { name: 'CLKB', direction: 'input', role: 'clock', width: 1 },
        { name: 'AB', direction: 'input', width: addrWidth(p) },
      ],
      right: [{ name: 'QB', direction: 'output', width: widthProp(p, 32) }],
    }),
  },
  {
    variant: 'rom',
    title: 'ROM',
    caption: ['ROM'],
    ports: (p) => ({
      left: [
        { name: 'CLK', direction: 'input', role: 'clock', width: 1 },
        { name: 'A', direction: 'input', width: addrWidth(p) },
      ],
      right: [{ name: 'Q', direction: 'output', width: widthProp(p, 32) }],
    }),
  },
  {
    variant: 'fifo',
    title: 'FIFO',
    caption: ['FIFO'],
    ports: (p) => ({
      left: [
        { name: 'CLK', direction: 'input', role: 'clock', width: 1 },
        { name: 'WR', direction: 'input', width: 1 },
        { name: 'WDATA', direction: 'input', width: widthProp(p, 32) },
        { name: 'RD', direction: 'input', width: 1 },
      ],
      right: [
        { name: 'RDATA', direction: 'output', width: widthProp(p, 32) },
        { name: 'FULL', direction: 'output', width: 1 },
        { name: 'EMPTY', direction: 'output', width: 1 },
      ],
    }),
  },
];

function measure(spec: MemorySpec, props: SymbolProps, style: SymbolStyle) {
  const { left, right } = spec.ports(props);
  return minimumBox({ left: left.length, right: right.length }, style.portPitch, style.memory);
}

function ports(spec: MemorySpec, props: SymbolProps, style: SymbolStyle): PortAnchor[] {
  const size = measure(spec, props, style);
  const { left, right } = spec.ports(props);
  return [...distributeOnSide(left, 'left', size), ...distributeOnSide(right, 'right', size)];
}

function render(
  spec: MemorySpec,
  props: SymbolProps,
  style: SymbolStyle,
  ctx: { size: { w: number; h: number }; ports: readonly PortAnchor[] },
): SvgNode {
  const { w, h } = ctx.size;
  const stroke = {
    stroke: style.strokes.memory,
    'stroke-width': style.strokeWidths.memory,
    'vector-effect': 'non-scaling-stroke',
  };
  const wire = { ...stroke, fill: 'none' };
  const bodyX = LEAD;
  const bodyW = w - LEAD * 2;

  const children: SvgNode[] = [rect(bodyX, 0, bodyW, h, { ...stroke, fill: style.fills.memory })];
  const labelSize = fitFontSize('WDATA', bodyW * 0.34, style.internalLabel.min, style.internalLabel.max);

  children.push(...portDecorations(ctx.ports, { bodyX, bodyW, w, style, labelSize, stroke, wire }));

  // 中央のキャプション。SRAM 1P と 2P はここでも見分けられるようにする
  const capSize = fitFontSize(spec.caption[0]!, bodyW * 0.46, style.internalLabel.min, style.internalLabel.max + 2);
  spec.caption.forEach((c, i) => {
    const y = spec.caption.length === 1 ? h / 2 : h * (0.42 + i * 0.2);
    children.push(text(bodyX + bodyW / 2, y, c, { size: capSize, family: style.fontFamily, fill: style.stroke }));
  });

  // 容量が分かるなら添える
  const depth = num(props, 'depth', 0);
  const dataWidth = widthProp(props, 0);
  if (depth > 0 && typeof dataWidth === 'number' && dataWidth > 0) {
    children.push(
      text(bodyX + bodyW / 2, h - 8, `${depth}×${dataWidth}`, {
        size: Math.max(style.internalLabel.min, capSize - 3),
        family: style.fontFamily,
        fill: style.stroke,
        opacity: 0.6,
      }),
    );
  }

  return g(undefined, children);
}

/** リード線・Low active バブル・端子名を描く。メモリ系で共通。 */
export function portDecorations(
  ports: readonly PortAnchor[],
  o: {
    bodyX: number;
    bodyW: number;
    w: number;
    style: SymbolStyle;
    labelSize: number;
    stroke: Record<string, string | number>;
    wire: Record<string, string | number>;
  },
): SvgNode[] {
  const out: SvgNode[] = [];
  const BUBBLE = 3.5;
  const right = o.bodyX + o.bodyW;

  for (const p of ports) {
    const low = p.activeLevel === 'low';

    if (p.side === 'left') {
      out.push(path(`M0 ${r2(p.at.y)} H${r2(low ? o.bodyX - BUBBLE * 2 : o.bodyX)}`, o.wire));
      if (low) {
        out.push({
          tag: 'circle',
          attrs: { cx: r2(o.bodyX - BUBBLE), cy: r2(p.at.y), r: BUBBLE, ...o.stroke, fill: o.style.fills.default },
        });
      }
      out.push(
        text(o.bodyX + 4, p.at.y, p.label ?? p.name, {
          size: o.labelSize,
          family: o.style.fontFamily,
          fill: o.style.stroke,
          anchor: 'start',
        }),
      );
    } else if (p.side === 'right') {
      out.push(path(`M${r2(low ? right + BUBBLE * 2 : right)} ${r2(p.at.y)} H${r2(o.w)}`, o.wire));
      if (low) {
        out.push({
          tag: 'circle',
          attrs: { cx: r2(right + BUBBLE), cy: r2(p.at.y), r: BUBBLE, ...o.stroke, fill: o.style.fills.default },
        });
      }
      out.push(
        text(right - 4, p.at.y, p.label ?? p.name, {
          size: o.labelSize,
          family: o.style.fontFamily,
          fill: o.style.stroke,
          anchor: 'end',
        }),
      );
    }
  }

  return out;
}

export const MEMORY_DEFS: SymbolDef[] = SPECS.map(
  (spec): SymbolDef => ({
    type: 'memory',
    variant: spec.variant,
    title: spec.title,
    specRef: '§6.5',
    measure: (p, style) => measure(spec, p, style),
    ports: (p, style) => ports(spec, p, style),
    render: (p, style, ctx) => render(spec, p, style, ctx),
  }),
).concat({
  type: 'memory',
  variant: 'default',
  title: 'SRAM 1P',
  specRef: '§6.5',
  measure: (p, style) => measure(SPECS[0]!, p, style),
  ports: (p, style) => ports(SPECS[0]!, p, style),
  render: (p, style, ctx) => render(SPECS[0]!, p, style, ctx),
});
