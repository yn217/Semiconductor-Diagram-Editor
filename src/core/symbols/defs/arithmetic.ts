/**
 * Comparator (仕様書 §6.3) と加算器。
 *
 * Comparator は上段に `CMP`、下段に比較条件を出す。条件は
 * `eq/ne/lt/gt/le/ge` を `= ≠ < > ≤ ≥` へ写して切り替える。
 */

import { g, path, rect, text, r2, fitFontSize } from '../svg';
import { distributeOnSide, minimumBox, type PortSpec } from '../geometry';
import {
  str,
  widthProp,
  type PortAnchor,
  type SvgNode,
  type SymbolDef,
  type SymbolProps,
  type SymbolStyle,
} from '../types';

const LEAD = 8;

// ---------------------------------------------------------------- Comparator

/** 仕様書 §6.3 の演算子表。 */
const COMPARE_SYMBOL: Record<string, string> = {
  eq: '=',
  ne: '≠',
  lt: '<',
  gt: '>',
  le: '≤',
  ge: '≥',
};

export function compareOperator(props: SymbolProps): string {
  const op = str(props, 'operation', 'eq').toLowerCase();
  return COMPARE_SYMBOL[op] ?? COMPARE_SYMBOL['eq']!;
}

function cmpMeasure(_props: SymbolProps, style: SymbolStyle) {
  return minimumBox({ left: 2, right: 1 }, style.portPitch, {
    w: style.gate.w + 16,
    h: style.gate.h + 12,
  });
}

function cmpPorts(props: SymbolProps, style: SymbolStyle): PortAnchor[] {
  const size = cmpMeasure(props, style);
  const w = widthProp(props, 1);
  const inputs: PortSpec[] = [
    { name: 'A', direction: 'input', width: w },
    { name: 'B', direction: 'input', width: w },
  ];
  return [
    ...distributeOnSide(inputs, 'left', size),
    { name: 'Y', direction: 'output', side: 'right', at: { x: size.w, y: size.h / 2 }, width: 1 },
  ];
}

function cmpRender(
  props: SymbolProps,
  style: SymbolStyle,
  ctx: { size: { w: number; h: number }; ports: readonly PortAnchor[] },
): SvgNode {
  const { w, h } = ctx.size;
  const stroke = {
    stroke: style.stroke,
    'stroke-width': style.strokeWidth,
    'vector-effect': 'non-scaling-stroke',
  };
  const wire = { ...stroke, fill: 'none' };
  const bodyW = w - LEAD * 2;

  const children: SvgNode[] = [rect(LEAD, 0, bodyW, h, { ...stroke, fill: style.fills.mux })];

  for (const p of ctx.ports) {
    if (p.direction === 'input') children.push(path(`M0 ${r2(p.at.y)} H${LEAD}`, wire));
  }
  children.push(path(`M${r2(LEAD + bodyW)} ${r2(h / 2)} H${r2(w)}`, wire));

  const cx = LEAD + bodyW / 2;
  const titleSize = fitFontSize('CMP', bodyW * 0.7, style.internalLabel.min, style.internalLabel.max);
  const op = compareOperator(props);

  // 上段 CMP / 下段 条件
  children.push(
    text(cx, h * 0.34, 'CMP', { size: titleSize, family: style.fontFamily, fill: style.stroke }),
  );
  children.push(
    text(cx, h * 0.66, op, {
      size: titleSize + 2,
      family: style.fontFamily,
      fill: style.stroke,
    }),
  );

  // 入力ラベル A / B
  const small = Math.max(style.internalLabel.min, titleSize - 3);
  for (const p of ctx.ports) {
    if (p.direction !== 'input') continue;
    children.push(
      text(LEAD + 4, p.at.y, p.name, {
        size: small,
        family: style.fontFamily,
        fill: style.stroke,
        anchor: 'start',
      }),
    );
  }

  return g(undefined, children);
}

// ---------------------------------------------------------------- 加算器

interface AdderSpec {
  variant: string;
  title: string;
  label: string[];
  inputs: string[];
  outputs: string[];
}

const ADDERS: AdderSpec[] = [
  {
    variant: 'half-adder',
    title: 'Half Adder',
    label: ['HA'],
    inputs: ['A', 'B'],
    outputs: ['S', 'C'],
  },
  {
    variant: 'full-adder',
    title: 'Full Adder',
    label: ['1-bit', 'FA'],
    inputs: ['A', 'B', 'CI'],
    outputs: ['S', 'CO'],
  },
];

function adderMeasure(spec: AdderSpec, style: SymbolStyle) {
  return minimumBox(
    { left: spec.inputs.length, right: spec.outputs.length },
    style.portPitch,
    { w: style.gate.w + 8, h: style.gate.h + 8 },
  );
}

function adderPorts(spec: AdderSpec, props: SymbolProps, style: SymbolStyle): PortAnchor[] {
  const size = adderMeasure(spec, style);
  const w = widthProp(props, 1);
  return [
    ...distributeOnSide(
      spec.inputs.map((name) => ({ name, direction: 'input' as const, width: w })),
      'left',
      size,
    ),
    ...distributeOnSide(
      spec.outputs.map((name) => ({ name, direction: 'output' as const, width: w })),
      'right',
      size,
    ),
  ];
}

function adderRender(
  spec: AdderSpec,
  style: SymbolStyle,
  ctx: { size: { w: number; h: number }; ports: readonly PortAnchor[] },
): SvgNode {
  const { w, h } = ctx.size;
  const stroke = {
    stroke: style.stroke,
    'stroke-width': style.strokeWidth,
    'vector-effect': 'non-scaling-stroke',
  };
  const wire = { ...stroke, fill: 'none' };
  const bodyW = w - LEAD * 2;

  const children: SvgNode[] = [rect(LEAD, 0, bodyW, h, { ...stroke, fill: style.fills.logic })];

  for (const p of ctx.ports) {
    children.push(
      p.direction === 'input'
        ? path(`M0 ${r2(p.at.y)} H${LEAD}`, wire)
        : path(`M${r2(LEAD + bodyW)} ${r2(p.at.y)} H${r2(w)}`, wire),
    );
  }

  const size = fitFontSize(spec.label[0]!, bodyW * 0.7, style.internalLabel.min, style.internalLabel.max);
  const cx = LEAD + bodyW / 2;
  spec.label.forEach((l, i) => {
    const y = spec.label.length === 1 ? h / 2 : h * (0.38 + i * 0.26);
    children.push(text(cx, y, l, { size, family: style.fontFamily, fill: style.stroke }));
  });

  // 端子名
  const small = Math.max(style.internalLabel.min, size - 3);
  for (const p of ctx.ports) {
    const inside = p.direction === 'input' ? LEAD + 3 : LEAD + bodyW - 3;
    children.push(
      text(inside, p.at.y, p.name, {
        size: small,
        family: style.fontFamily,
        fill: style.stroke,
        anchor: p.direction === 'input' ? 'start' : 'end',
      }),
    );
  }

  return g(undefined, children);
}

// ---------------------------------------------------------------- 登録

export const ARITHMETIC_DEFS: SymbolDef[] = [
  {
    type: 'logic',
    variant: 'cmp',
    title: 'Comparator',
    specRef: '§6.3',
    measure: cmpMeasure,
    ports: cmpPorts,
    render: cmpRender,
  },
  ...ADDERS.map(
    (spec): SymbolDef => ({
      type: 'logic',
      variant: spec.variant,
      title: spec.title,
      measure: (_p, style) => adderMeasure(spec, style),
      ports: (p, style) => adderPorts(spec, p, style),
      render: (_p, style, ctx) => adderRender(spec, style, ctx),
    }),
  ),
];
