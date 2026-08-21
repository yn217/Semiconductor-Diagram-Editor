/**
 * 構造系シンボル: IO / Junction / Module (collapsed) / Region / Bus / Legend、
 * および解決に失敗した Symbol の Placeholder。
 *
 * Junction は仕様書 §7.4 に直結する。明示 Junction だけが丸で描かれ、
 * 単なる交差には丸を付けない — 描画側の判断であり、ここは「丸そのもの」を提供する。
 */

import { circle, g, path, rect, text, r2, fitFontSize } from '../svg';
import { distributeOnSide, minimumBox, type PortSpec } from '../geometry';
import {
  num,
  str,
  widthProp,
  type PortAnchor,
  type SvgNode,
  type SymbolDef,
  type SymbolProps,
  type SymbolStyle,
} from '../types';

// ---------------------------------------------------------------- IO

interface IoSpec {
  variant: string;
  title: string;
  direction: 'input' | 'output' | 'inout';
}

const IO_SPECS: IoSpec[] = [
  { variant: 'input', title: 'Input Port', direction: 'input' },
  { variant: 'output', title: 'Output Port', direction: 'output' },
  { variant: 'inout', title: 'Inout Port', direction: 'inout' },
];

const IO_SIZE = { w: 76, h: 26 };

function ioPorts(spec: IoSpec, props: SymbolProps): PortAnchor[] {
  const w = widthProp(props, 1);
  // 端子記号は外向きの1点だけを持つ。反対側が図の内側につながる
  return spec.direction === 'input'
    ? [{ name: 'Y', direction: 'output', side: 'right', at: { x: IO_SIZE.w, y: IO_SIZE.h / 2 }, width: w }]
    : spec.direction === 'output'
      ? [{ name: 'A', direction: 'input', side: 'left', at: { x: 0, y: IO_SIZE.h / 2 }, width: w }]
      : [
          { name: 'A', direction: 'inout', side: 'left', at: { x: 0, y: IO_SIZE.h / 2 }, width: w },
          { name: 'Y', direction: 'inout', side: 'right', at: { x: IO_SIZE.w, y: IO_SIZE.h / 2 }, width: w },
        ];
}

function ioRender(spec: IoSpec, props: SymbolProps, style: SymbolStyle, ctx: { size: { w: number; h: number } }): SvgNode {
  const { w, h } = ctx.size;
  const stroke = { stroke: style.stroke, 'stroke-width': style.strokeWidth, 'vector-effect': 'non-scaling-stroke' };
  const tip = 12;

  const d =
    spec.direction === 'input'
      ? `M0 0 H${r2(w - tip)} L${r2(w)} ${r2(h / 2)} L${r2(w - tip)} ${r2(h)} H0 Z`
      : spec.direction === 'output'
        ? `M${r2(tip)} 0 H${r2(w)} V${r2(h)} H${r2(tip)} L0 ${r2(h / 2)} Z`
        : `M${r2(tip)} 0 H${r2(w - tip)} L${r2(w)} ${r2(h / 2)} L${r2(w - tip)} ${r2(h)} H${r2(tip)} L0 ${r2(h / 2)} Z`;

  const label = str(props, 'label', spec.direction);
  return g(undefined, [
    path(d, { ...stroke, fill: style.fills.default }),
    text(w / 2, h / 2, label, {
      size: fitFontSize(label, w * 0.62, style.internalLabel.min, style.internalLabel.max),
      family: style.fontFamily,
      fill: style.stroke,
    }),
  ]);
}

// ---------------------------------------------------------------- Junction

/**
 * 明示 Junction (仕様書 §7.4)。
 * 「論理 Net は複数端点を持ち、視覚分岐は明示 Junction で丸表示。交差だけなら丸なし」
 * の丸そのもの。サイズは drawing.junctions.diameter を配置側が適用する。
 */
function junctionDef(): SymbolDef {
  return {
    type: 'junction',
    variant: 'default',
    title: 'Junction',
    specRef: '§7.4',
    measure: (props) => {
      const d = num(props, 'diameter', 6);
      return { w: d, h: d };
    },
    ports: (props) => {
      const d = num(props, 'diameter', 6);
      // Junction は全方位から接続される。丸の四方に接続点を置く。
      // 直径が数単位しかないので実質は中心の一点だが、辺の上に載せておくと
      // 配線側が「どちらから来た線か」を素直に扱える。
      const half = d / 2;
      return [
        { name: 'L', direction: 'inout' as const, side: 'left' as const, at: { x: 0, y: half }, width: 1 },
        { name: 'R', direction: 'inout' as const, side: 'right' as const, at: { x: d, y: half }, width: 1 },
        { name: 'T', direction: 'inout' as const, side: 'top' as const, at: { x: half, y: 0 }, width: 1 },
        { name: 'B', direction: 'inout' as const, side: 'bottom' as const, at: { x: half, y: d }, width: 1 },
      ];
    },
    render: (props, style, ctx) => {
      const d = ctx.size.w;
      const shape = str(props, 'shape', 'circle');
      return shape === 'square'
        ? rect(0, 0, d, d, { fill: style.stroke })
        : circle(d / 2, d / 2, d / 2, { fill: style.stroke });
    },
  };
}

// ---------------------------------------------------------------- Constant / literal source

function constantDef(): SymbolDef {
  const widthOf = (props: SymbolProps): number | string => {
    const value = props['width'];
    return typeof value === 'number' || typeof value === 'string' ? value : 1;
  };
  const textOf = (props: SymbolProps): string => {
    const value = props['value'] ?? 0;
    const radix = String(props['radix'] ?? 'dec').toLowerCase();
    const width = props['width'];
    if (typeof value === 'string' && value.trim() !== '') return value;
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return String(value);
    if (radix === 'bin' || radix === 'binary') return `${width ?? ''}'b${Math.max(0, numeric).toString(2)}`;
    if (radix === 'hex') return `${width ?? ''}'h${Math.max(0, numeric).toString(16).toUpperCase()}`;
    return `${numeric}d`;
  };
  return {
    type: 'constant',
    variant: 'default',
    title: 'Constant / Literal',
    specRef: '§6.7',
    measure: () => ({ w: 62, h: 34 }),
    ports: (props) => [{ name: 'Y', direction: 'output', side: 'right', at: { x: 62, y: 17 }, width: widthOf(props) }],
    render: (props, style, ctx) => {
      const { w, h } = ctx.size;
      return g(undefined, [
        rect(0, 0, w - 8, h, { fill: style.fills.default, stroke: style.stroke, 'stroke-width': style.strokeWidth, rx: 2, 'vector-effect': 'non-scaling-stroke' }),
        text((w - 8) / 2, h / 2, textOf(props), { size: fitFontSize(textOf(props), (w - 8) * 0.82, style.internalLabel.min, style.internalLabel.max), family: style.fontFamily, fill: style.stroke, anchor: 'middle' }),
        path(`M${r2(w - 8)} ${r2(h / 2)} H${r2(w)}`, { stroke: style.stroke, 'stroke-width': style.strokeWidth, fill: 'none', 'vector-effect': 'non-scaling-stroke' }),
      ]);
    },
  };
}

// ---------------------------------------------------------------- Module (collapsed)

/**
 * Module Instance の既定表示。
 * 展開表示 (expanded) は枠として M3 の Renderer が描くため、ここは
 * collapsed / blackbox のときに使う箱を提供する。
 */
function moduleDef(): SymbolDef {
  const portsOf = (props: SymbolProps): { left: PortSpec[]; right: PortSpec[]; top: PortSpec[]; bottom: PortSpec[] } => {
    const declared = props['ports'];
    if (Array.isArray(declared)) {
      const left: PortSpec[] = [];
      const right: PortSpec[] = [];
      const top: PortSpec[] = [];
      const bottom: PortSpec[] = [];
      for (const p of declared as { name?: string; displayName?: string; direction?: string; width?: number | string; role?: PortSpec['role']; side?: PortSpec['side']; order?: number }[]) {
        if (typeof p?.name !== 'string') continue;
        const spec: PortSpec = {
          name: p.name,
          displayName: p.displayName,
          direction: p.direction === 'output' ? 'output' : p.direction === 'inout' ? 'inout' : 'input',
          width: p.width ?? 1,
          role: p.role,
          order: p.order,
        };
        const side = p.side ?? (spec.direction === 'output' ? 'right' : 'left');
        (side === 'top' ? top : side === 'bottom' ? bottom : side === 'right' ? right : left).push({ ...spec, side });
      }
      const ordered = (items: PortSpec[]) => items.map((item, index) => ({ item, index })).sort((a, b) => (a.item.order ?? a.index) - (b.item.order ?? b.index)).map(({ item }) => item);
      return { left: ordered(left), right: ordered(right), top: ordered(top), bottom: ordered(bottom) };
    }
    // Port が渡されない場合の最小構成
    return {
      left: [{ name: 'A', direction: 'input', width: 1 }],
      right: [{ name: 'Y', direction: 'output', width: 1, side: 'right' }],
      top: [],
      bottom: [],
    };
  };

  const measure = (props: SymbolProps, style: SymbolStyle) => {
    const { left, right, top, bottom } = portsOf(props);
    return minimumBox({ left: left.length, right: right.length, top: top.length, bottom: bottom.length }, style.portPitch, { w: 120, h: 72 });
  };

  return {
    type: 'module',
    variant: 'default',
    title: 'Module (collapsed)',
    specRef: '§5.1',
    measure,
    ports: (props, style) => {
      const size = measure(props, style);
      const { left, right, top, bottom } = portsOf(props);
      return [
        ...distributeOnSide(left, 'left', size),
        ...distributeOnSide(right, 'right', size),
        ...distributeOnSide(top, 'top', size),
        ...distributeOnSide(bottom, 'bottom', size),
      ];
    },
    render: (props, style, ctx) => {
      const { w, h } = ctx.size;
      const stroke = { stroke: style.stroke, 'stroke-width': style.strokeWidth, 'vector-effect': 'non-scaling-stroke' };
      const wire = { ...stroke, fill: 'none' };
      // blackbox は「中身を持たない/公開しない」の意思表示。
      // collapsed (単に畳んでいるだけ) と見分けが付くよう塗りを変える
      const blackbox = props['blackbox'] === true;
      const children: SvgNode[] = [
        rect(0, 0, w, h, { ...stroke, fill: blackbox ? '#e7ebf0' : style.fills.default, rx: 2 }),
      ];
      if (blackbox) {
        children.push(
          text(w - 5, 9, 'blackbox', {
            size: Math.max(style.internalLabel.min - 1, 6),
            family: style.fontFamily,
            weight: 400,
            fill: '#64748b',
            anchor: 'end',
          }),
        );
      }

      const size = fitFontSize('moduleName', w * 0.8, style.internalLabel.min, style.internalLabel.max);
      const moduleName = str(props, 'moduleName', '');
      const instanceName = str(props, 'instanceName', '');
      if (moduleName) {
        children.push(text(w / 2, h * 0.38, moduleName, { size, family: style.fontFamily, fill: style.stroke }));
      }
      if (instanceName) {
        children.push(
          text(w / 2, h * 0.6, `(${instanceName})`, {
            size: Math.max(style.internalLabel.min, size - 1),
            family: style.fontFamily,
            weight: 400,
            fill: style.stroke,
            opacity: 0.75,
          }),
        );
      }

      // inset-tab の Port マーカー (§4.4)
      for (const p of ctx.ports) {
        const tab = 8;
        children.push(
          p.side === 'left'
            ? path(`M0 ${r2(p.at.y - tab / 2)} h${tab} v${tab} h${-tab}`, wire)
            : p.side === 'right'
              ? path(`M${r2(w)} ${r2(p.at.y - tab / 2)} h${-tab} v${tab} h${tab}`, wire)
              : p.side === 'top'
                ? path(`M${r2(p.at.x - tab / 2)} 0 v${tab} h${tab} v${-tab}`, wire)
                : path(`M${r2(p.at.x - tab / 2)} ${r2(h)} v${-tab} h${tab} v${tab}`, wire),
        );
      }

      return g(undefined, children);
    },
  };
}

// ---------------------------------------------------------------- Region / Bus / Legend

/** 仕様書 §5.3: region は Verilog 階層を作らない表示専用領域。 */
function regionDef(): SymbolDef {
  return {
    type: 'region',
    variant: 'default',
    title: 'Region (表示専用)',
    specRef: '§5.3',
    measure: (props) => ({ w: num(props, 'width', 240), h: num(props, 'height', 160) }),
    // 表示領域なので接続点を持たない。ここが Module との決定的な違い
    ports: () => [],
    render: (props, style, ctx) => {
      const { w, h } = ctx.size;
      const label = str(props, 'label', 'Region');
      const color = str(props, 'color', '#94a3b8');
      const fill = str(props, 'fill', '#e2e8f0');
      const opacity = Math.max(0, Math.min(1, num(props, 'opacity', 0.18)));
      const border = str(props, 'border', 'dashed');
      const strokeWidth = Math.max(0, num(props, 'strokeWidth', style.strokeWidth));
      return g(undefined, [
        rect(0, 0, w, h, {
          fill,
          'fill-opacity': opacity,
          ...(border === 'none' ? { stroke: 'none' } : { stroke: color }),
          'stroke-width': strokeWidth,
          ...(border === 'solid' || border === 'none' ? {} : { 'stroke-dasharray': '8 5' }),
          rx: 6,
          'vector-effect': 'non-scaling-stroke',
        }),
        text(8, 12, label, {
          size: style.internalLabel.max,
          family: style.fontFamily,
          fill: color,
          anchor: 'start',
        }),
      ]);
    },
  };
}

function busDef(): SymbolDef {
  return {
    type: 'bus',
    variant: 'default',
    title: 'Bus',
    measure: (props) => ({ w: num(props, 'width', 160), h: 18 }),
    ports: (props) => {
      const w = num(props, 'width', 160);
      const bits = widthProp(props, 32);
      return [
        { name: 'A', direction: 'inout', side: 'left', at: { x: 0, y: 9 }, width: bits },
        { name: 'Y', direction: 'inout', side: 'right', at: { x: w, y: 9 }, width: bits },
      ];
    },
    render: (props, style, ctx) => {
      const { w, h } = ctx.size;
      const bits = widthProp(props, 32);
      return g(undefined, [
        rect(0, h * 0.28, w, h * 0.44, { fill: style.stroke, opacity: 0.85, rx: 2 }),
        text(w / 2, h * 0.5, String(bits), {
          size: style.internalLabel.min,
          family: style.fontFamily,
          fill: '#ffffff',
        }),
      ]);
    },
  };
}

/** 仕様書 §5.3: legend は Connection Class から自動生成する。ここは器のみ。 */
function legendDef(): SymbolDef {
  const entriesOf = (props: SymbolProps): { label: string; color: string }[] => {
    const v = props['entries'];
    if (!Array.isArray(v)) return [];
    return v
      .filter((e): e is { label?: string; color?: string } => typeof e === 'object' && e !== null)
      .map((e) => ({ label: String(e.label ?? ''), color: String(e.color ?? '#1f2937') }));
  };

  return {
    type: 'legend',
    variant: 'default',
    title: 'Legend',
    specRef: '§5.3',
    measure: (props) => {
      const n = Math.max(1, entriesOf(props).length);
      return { w: num(props, 'width', 168), h: 22 + n * 18 };
    },
    ports: () => [],
    render: (props, style, ctx) => {
      const { w, h } = ctx.size;
      const entries = entriesOf(props);
      const stroke = { stroke: style.stroke, 'stroke-width': style.strokeWidth, 'vector-effect': 'non-scaling-stroke' };
      const children: SvgNode[] = [
        rect(0, 0, w, h, { ...stroke, fill: style.fills.default, rx: 3 }),
        text(8, 13, str(props, 'label', 'Legend'), {
          size: style.internalLabel.max,
          family: style.fontFamily,
          fill: style.stroke,
          anchor: 'start',
        }),
      ];
      entries.forEach((e, i) => {
        const y = 30 + i * 18;
        children.push(path(`M10 ${y} H34`, { stroke: e.color, 'stroke-width': 2.5, fill: 'none' }));
        children.push(
          text(40, y, e.label, {
            size: style.internalLabel.min + 1,
            family: style.fontFamily,
            weight: 400,
            fill: style.stroke,
            anchor: 'start',
          }),
        );
      });
      return g(undefined, children);
    },
  };
}

// ---------------------------------------------------------------- Placeholder

/**
 * 解決に失敗した Symbol の代替 (仕様書 §8)。
 * 循環参照 / Module 未定義 / 未知 type のときに、周囲の描画を止めずここへ落とす。
 */
export const PLACEHOLDER_DEF: SymbolDef = {
  type: 'module',
  variant: '$placeholder',
  title: 'Placeholder',
  specRef: '§8',
  measure: () => ({ w: 120, h: 64 }),
  ports: () => [],
  render: (props, style, ctx) => {
    const { w, h } = ctx.size;
    const reason = str(props, 'reason', '解決不能');
    return g(undefined, [
      rect(0, 0, w, h, {
        fill: style.fills.placeholder,
        stroke: '#b42318',
        'stroke-width': style.strokeWidth,
        'stroke-dasharray': '5 3',
        rx: 3,
        'vector-effect': 'non-scaling-stroke',
      }),
      text(w / 2, h * 0.38, str(props, 'instanceName', '?'), {
        size: style.internalLabel.max,
        family: style.fontFamily,
        fill: '#b42318',
      }),
      text(w / 2, h * 0.64, reason, {
        size: fitFontSize(reason, w * 0.88, style.internalLabel.min, style.internalLabel.max - 1),
        family: style.fontFamily,
        weight: 400,
        fill: '#b42318',
      }),
    ]);
  },
};

// ---------------------------------------------------------------- 登録

export const STRUCTURAL_DEFS: SymbolDef[] = [
  ...IO_SPECS.flatMap((spec): SymbolDef[] => {
    const def = (variant: string): SymbolDef => ({
      type: 'io',
      variant,
      title: spec.title,
      specRef: '§4.4',
      measure: () => ({ ...IO_SIZE }),
      ports: (props) => ioPorts(spec, props),
      render: (props, style, ctx) => ioRender(spec, props, style, ctx),
    });
    return spec.direction === 'input' ? [def(spec.variant), def('default')] : [def(spec.variant)];
  }),
  junctionDef(),
  constantDef(),
  moduleDef(),
  regionDef(),
  busDef(),
  legendDef(),
  PLACEHOLDER_DEF,
];
