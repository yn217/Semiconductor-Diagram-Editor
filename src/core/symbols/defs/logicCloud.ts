/**
 * Logic Cloud (仕様書 §6.9)。
 *
 * 省略した組合せ論理を雲形で表す。`abstract / collapsed / expanded` を持ち、
 * collapsed のときは隠した Symbol / Net を参照できる。
 *
 * 参照の保持は props (`hiddenSymbols` / `hiddenNets`) に置く。図としては
 * 件数を表示し、Inspector から中身へ辿れるようにする。CDC 検査は
 * Logic Cloud を保守的に「組合せ論理あり」とみなす (§9)。
 */

import { g, path, text, r2, fitFontSize, estimateTextWidth } from '../svg';
import { cloudPath, cloudOutlinePoints, distributeOnSide, minimumBox, type PortSpec } from '../geometry';
import {
  num,
  str,
  widthProp,
  type PortAnchor,
  type RenderContext,
  type SvgNode,
  type SymbolDef,
  type SymbolLocalGeometry,
  type SymbolProps,
  type SymbolStyle,
} from '../types';

const LEAD = 8;

export type CloudMode = 'abstract' | 'collapsed' | 'expanded';

export function cloudMode(props: SymbolProps): CloudMode {
  const m = str(props, 'presentation', str(props, 'mode', 'abstract'));
  return m === 'collapsed' || m === 'expanded' ? m : 'abstract';
}

/** collapsed 時に参照できる、隠された要素の id 一覧。 */
export function hiddenEntities(props: SymbolProps): { symbols: string[]; nets: string[] } {
  const pick = (key: string): string[] => {
    const v = props[key];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  };
  return { symbols: pick('hiddenSymbols'), nets: pick('hiddenNets') };
}

function counts(props: SymbolProps): { inputs: number; outputs: number } {
  return {
    inputs: Math.max(1, Math.min(16, Math.round(num(props, 'inputCount', 2)))),
    outputs: Math.max(1, Math.min(16, Math.round(num(props, 'outputCount', 1)))),
  };
}

function measure(props: SymbolProps, style: SymbolStyle) {
  const { inputs, outputs } = counts(props);
  const mode = cloudMode(props);
  // VQ-2: 横長で滑らかな輪郭に変えたのに合わせ、基準サイズも縦を詰めて
  // ポート数が少ないときに余白ばかりが目立たないようにする。
  // 高さは実質 max(inputCount, outputCount) から決まる (minimumBox 参照)。
  const base = mode === 'expanded' ? { w: 170, h: 96 } : { w: 132, h: 64 };
  const sized = minimumBox({ left: inputs, right: outputs }, style.portPitch, base);

  // Account for label text width so it doesn't overflow the cloud body
  const label = str(props, 'label', 'Combinational Logic');
  const labelFontSize = style.internalLabel.max;
  const labelTextWidth = estimateTextWidth(label, labelFontSize);
  // The label is rendered at bodyW * 0.6 (60% of available width for text)
  // We need the cloud body to be wide enough: label_text_width / 0.6
  // Plus LEAD margins on both sides (2 * LEAD = 16)
  const minWidthForLabel = (labelTextWidth / 0.6) + 2 * 8; // LEAD = 8

  return {
    w: Math.max(sized.w, minWidthForLabel),
    h: sized.h,
  };
}

function ports(props: SymbolProps, style: SymbolStyle): PortAnchor[] {
  const size = measure(props, style);
  const { inputs, outputs } = counts(props);
  const w = widthProp(props, 1);

  const left: PortSpec[] = Array.from({ length: inputs }, (_, i) => ({
    name: `I${i}`,
    direction: 'input' as const,
    width: w,
  }));
  const right: PortSpec[] = Array.from({ length: outputs }, (_, i) => ({
    name: `O${i}`,
    direction: 'output' as const,
    width: w,
  }));

  return [...distributeOnSide(left, 'left', size), ...distributeOnSide(right, 'right', size)];
}

function render(
  props: SymbolProps,
  style: SymbolStyle,
  ctx: { size: { w: number; h: number }; ports: readonly PortAnchor[] },
): SvgNode {
  const { w, h } = ctx.size;
  const mode = cloudMode(props);
  const stroke = { stroke: style.strokes.cloud, 'stroke-width': style.strokeWidths.cloud, 'vector-effect': 'non-scaling-stroke' };
  const wire = { ...stroke, fill: 'none' };

  const bodyX = LEAD;
  const bodyW = w - LEAD * 2;

  const children: SvgNode[] = [];

  for (const p of ctx.ports) {
    children.push(
      p.direction === 'input'
        ? path(`M0 ${r2(p.at.y)} H${r2(bodyX + bodyW * 0.1)}`, wire)
        : path(`M${r2(bodyX + bodyW * 0.9)} ${r2(p.at.y)} H${r2(w)}`, wire),
    );
  }

  children.push(
    path(cloudPath(bodyW, h), {
      ...stroke,
      fill: style.fills.cloud,
      // 展開表示のときは中身が主役なので雲の輪郭を薄くする
      'stroke-dasharray': mode === 'expanded' ? '5 3' : undefined,
      transform: `translate(${r2(bodyX)} 0)`,
    }),
  );

  const label = str(props, 'label', 'Combinational Logic');
  const size = fitFontSize(label, bodyW * 0.6, style.internalLabel.min, style.internalLabel.max);
  const hidden = hiddenEntities(props);
  const hasHidden = hidden.symbols.length > 0 || hidden.nets.length > 0;

  children.push(
    text(bodyX + bodyW / 2, hasHidden ? h * 0.44 : h * 0.5, label, {
      size,
      family: style.fontFamily,
      fill: style.stroke,
    }),
  );

  // collapsed 時、隠した要素の件数を出す。Inspector から実体へ辿れる目印
  if (hasHidden) {
    children.push(
      text(bodyX + bodyW / 2, h * 0.6, `${hidden.symbols.length} symbols · ${hidden.nets.length} nets`, {
        size: Math.max(style.internalLabel.min, size - 3),
        family: style.fontFamily,
        weight: 400,
        fill: style.stroke,
        opacity: 0.7,
      }),
    );
  }

  return g(undefined, children);
}

/**
 * Logic Cloud の実形状 (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.2)。
 *
 * `render()` が塗る雲形 (cloudPath、bodyX 分だけ translate) を、GeometryEngine が
 * 平行移動/スケールでそのまま絶対座標化できる polygon 近似 (cloudOutlinePoints)
 * として返す (`path` の d 文字列は変換に専用パーサが要るため polygon にする)。
 */
function geometry(_props: SymbolProps, _style: SymbolStyle, ctx: RenderContext): SymbolLocalGeometry {
  const { w, h } = ctx.size;
  const bodyX = LEAD;
  const bodyW = w - LEAD * 2;
  const shape = { kind: 'polygon' as const, points: cloudOutlinePoints(bodyW, h, bodyX) };
  return { visualOutline: [shape], hitGeometry: [shape] };
}

export const LOGIC_CLOUD_DEFS: SymbolDef[] = ['cloud', 'logic-cloud', 'default'].map(
  (variant): SymbolDef => ({
    type: 'logic',
    variant,
    title: 'Combinational Logic',
    specRef: '§6.9',
    measure,
    ports,
    render,
    geometry,
  }),
);
