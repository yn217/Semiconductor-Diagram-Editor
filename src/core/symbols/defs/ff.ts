/**
 * フリップフロップ (仕様書 §6.4)。
 *
 * 専用の N-bit Register / Pipeline Register / Register File アイコンは作らない。
 * ビット幅は DFF の `width` プロパティで表し、多段は DFF の配列で表す。
 * これは仕様書が明示的に禁じている項目なので、variant を増やさないこと。
 *
 * クロック入力は枠内側の三角 (エッジトリガ記号) で示す。リセットは Low active なら
 * バブルを付ける。
 */

import { circle, g, path, rect, text, r2, fitFontSize, estimateTextWidth } from '../svg';
import { distributeOnSide, minimumBox, type PortSpec } from '../geometry';
import {
  bool,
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
const BUBBLE = 3.5;

/**
 * D/Q の高さは常にこの比率で揃える (VQ-2 修正: 以前は distributeOnSide の
 * 均等割り付けに任せていたため、CLK が同じ左辺に増えると D の y がずれて
 * Q と揃わなくなっていた)。
 */
const DATA_Y_RATIO = 0.42;
/** CLK は D/Q の帯から明確に離す。目安 72〜78%。 */
const CLK_Y_RATIO = 0.75;
/** QN は Q の帯とぶつからないよう、その下へ離して置く。 */
const QN_Y_RATIO = 0.66;

interface FfSpec {
  variant: string;
  title: string;
  hasReset: boolean;
  hasEnable: boolean;
  hasSet: boolean;
  /** ラッチはレベル駆動なのでクロック三角を描かない。 */
  levelSensitive: boolean;
  label: string;
  /** true なら常に QN 端子を出す (「DFF with QN」のような専用 variant 用)。 */
  alwaysQn?: boolean;
}

const SPECS: FfSpec[] = [
  { variant: 'dff', title: 'DFF', hasReset: false, hasEnable: false, hasSet: false, levelSensitive: false, label: 'DFF' },
  {
    variant: 'dff-qn',
    title: 'DFF (QN)',
    hasReset: false,
    hasEnable: false,
    hasSet: false,
    levelSensitive: false,
    label: 'DFF',
    alwaysQn: true,
  },
  { variant: 'dff-reset', title: 'DFF (reset)', hasReset: true, hasEnable: false, hasSet: false, levelSensitive: false, label: 'DFF' },
  { variant: 'dff-enable', title: 'DFF (enable)', hasReset: false, hasEnable: true, hasSet: false, levelSensitive: false, label: 'DFF' },
  { variant: 'dff-reset-enable', title: 'DFF (reset + enable)', hasReset: true, hasEnable: true, hasSet: false, levelSensitive: false, label: 'DFF' },
  { variant: 'dff-set-reset', title: 'DFF (set + reset)', hasReset: true, hasEnable: false, hasSet: true, levelSensitive: false, label: 'DFF' },
  { variant: 'latch', title: 'Latch', hasReset: false, hasEnable: true, hasSet: false, levelSensitive: true, label: 'Latch' },
];

/**
 * 反転出力 (QN) を出すか。`dff-qn` のような専用 variant では常に出し、
 * それ以外は `invertedOutput` prop での明示指定に従う (既定は出さない)。
 */
function hasQn(spec: FfSpec, props: SymbolProps): boolean {
  return spec.alwaysQn === true || bool(props, 'invertedOutput', false);
}

function resetActiveLevel(props: SymbolProps): 'high' | 'low' {
  return str(props, 'resetActiveLevel', 'low') === 'high' ? 'high' : 'low';
}

function leftPortCount(spec: FfSpec): number {
  // D と CLK(または EN) は常にある
  return 2 + (spec.hasEnable && !spec.levelSensitive ? 1 : 0);
}

function measure(spec: FfSpec, props: SymbolProps, style: SymbolStyle) {
  const base = minimumBox(
    { left: leftPortCount(spec), right: hasQn(spec, props) ? 2 : 1 },
    style.portPitch,
    style.ff,
  );

  // RST/SET (bottom 端子) があると本体が LEAD 分だけ内側 (上) へ縮むため、
  // CLK_Y_RATIO の帯と RST ラベルが同じ高さの中でぶつかりやすい。
  // 高さへ余裕を足して、両者の間に隙間を確保する。
  const h = spec.hasReset || spec.hasSet ? base.h + 16 : base.h;

  // "32bit" のようなビット幅キャプションが入るだけの横幅を確保する。
  // render() の captionMaxWidth 計算と対応する見積もりで、既定の 1bit では
  // キャプションを出さないため箱の大きさに影響しない。
  const width = widthProp(props, 1);
  if (width === 1) return { w: base.w, h };
  const caption = `${String(width)}bit`;
  const captionW = estimateTextWidth(caption, style.internalLabel.min);
  const leftReserve = estimateTextWidth('CLK', style.internalLabel.max) + 4;
  const rightReserve = estimateTextWidth(hasQn(spec, props) ? 'QN' : 'Q', style.internalLabel.max) + 4;
  const minW = captionW + leftReserve + rightReserve + LEAD * 2;
  return { w: Math.max(base.w, minW), h };
}

/**
 * D/Q/CLK/QN を固定比率の高さへ置く。distributeOnSide の均等割り付けだと
 * 左辺のポート数 (EN の有無) によって D の y がずれ、Q と揃わなくなるため、
 * データ系 (D/Q) とクロック系 (CLK) は独立した帯として位置決めする。
 */
function ports(spec: FfSpec, props: SymbolProps, style: SymbolStyle): PortAnchor[] {
  const size = measure(spec, props, style);
  const w = widthProp(props, 1);
  const dataY = size.h * DATA_Y_RATIO;
  // RST/SET があるときは本体が LEAD 分だけ上へ縮む (render() の bodyBottom)。
  // CLK 帯がその RST ラベル帯へ食い込まないよう、必要なら少し上へ戻す。
  const hasBottom = spec.hasReset || spec.hasSet;
  const clkY = hasBottom ? Math.min(size.h * CLK_Y_RATIO, size.h - LEAD - 24) : size.h * CLK_Y_RATIO;

  const left: PortAnchor[] = [{ name: 'D', direction: 'input', side: 'left', at: { x: 0, y: dataY }, width: w }];
  if (spec.hasEnable && !spec.levelSensitive) {
    // EN は D と CLK の間へ置く
    left.push({
      name: 'EN',
      direction: 'input',
      side: 'left',
      at: { x: 0, y: (dataY + clkY) / 2 },
      role: 'enable',
      width: 1,
    });
  }
  left.push(
    spec.levelSensitive
      ? { name: 'EN', direction: 'input', side: 'left', at: { x: 0, y: clkY }, role: 'enable', width: 1 }
      : { name: 'CLK', direction: 'input', side: 'left', at: { x: 0, y: clkY }, role: 'clock', width: 1 },
  );

  const right: PortAnchor[] = [{ name: 'Q', direction: 'output', side: 'right', at: { x: size.w, y: dataY }, width: w }];
  if (hasQn(spec, props)) {
    right.push({
      name: 'QN',
      direction: 'output',
      side: 'right',
      at: { x: size.w, y: size.h * QN_Y_RATIO },
      width: w,
    });
  }

  const bottom: PortSpec[] = [];
  if (spec.hasSet) {
    bottom.push({ name: 'SET', direction: 'input', role: 'reset', activeLevel: resetActiveLevel(props), width: 1 });
  }
  if (spec.hasReset) {
    bottom.push({ name: 'RST', direction: 'input', role: 'reset', activeLevel: resetActiveLevel(props), width: 1 });
  }

  return [...left, ...right, ...distributeOnSide(bottom, 'bottom', size)];
}

function render(
  spec: FfSpec,
  props: SymbolProps,
  style: SymbolStyle,
  ctx: { size: { w: number; h: number }; ports: readonly PortAnchor[] },
): SvgNode {
  const { w, h } = ctx.size;
  const stroke = {
    stroke: style.strokes.sequential,
    'stroke-width': style.strokeWidths.sequential,
    'vector-effect': 'non-scaling-stroke',
  };
  const wire = { ...stroke, fill: 'none' };

  const bodyX = LEAD;
  const bodyW = w - LEAD * 2;
  const bodyTop = 0;
  // 下辺に端子があるときは、バブルとリードの分だけ本体を内側へ引く。
  // そうしないと Low active のバブルが外形からはみ出す。
  const hasBottomPorts = ctx.ports.some((p) => p.side === 'bottom');
  const bodyBottom = hasBottomPorts ? h - LEAD : h;

  const children: SvgNode[] = [
    rect(bodyX, bodyTop, bodyW, bodyBottom - bodyTop, { ...stroke, fill: style.fills.sequential }),
  ];

  const labelSize = fitFontSize('CLK', bodyW * 0.42, style.internalLabel.min, style.internalLabel.max);

  for (const p of ctx.ports) {
    const lowActive = p.activeLevel === 'low';

    if (p.side === 'left') {
      const endX = lowActive ? bodyX - BUBBLE * 2 : bodyX;
      children.push(path(`M0 ${r2(p.at.y)} H${r2(endX)}`, wire));
      if (lowActive) {
        children.push(circle(bodyX - BUBBLE, p.at.y, BUBBLE, { ...stroke, fill: style.fills.default }));
      }

      // クロック入力は枠内側にエッジトリガの三角を描く
      if (p.role === 'clock' && !spec.levelSensitive) {
        const t = 6;
        children.push(
          path(`M${r2(bodyX)} ${r2(p.at.y - t)} L${r2(bodyX + t)} ${r2(p.at.y)} L${r2(bodyX)} ${r2(p.at.y + t)}`, wire),
        );
      }

      children.push(
        text(bodyX + (p.role === 'clock' && !spec.levelSensitive ? 9 : 4), p.at.y, p.label ?? p.name, {
          size: labelSize,
          family: style.fontFamily,
          fill: style.stroke,
          anchor: 'start',
        }),
      );
      continue;
    }

    if (p.side === 'right') {
      const startX = bodyX + bodyW;
      const invert = p.name === 'QN';
      children.push(path(`M${r2(invert ? startX + BUBBLE * 2 : startX)} ${r2(p.at.y)} H${r2(w)}`, wire));
      if (invert) {
        children.push(circle(startX + BUBBLE, p.at.y, BUBBLE, { ...stroke, fill: style.fills.default }));
      }
      children.push(
        text(startX - 4, p.at.y, p.name, {
          size: labelSize,
          family: style.fontFamily,
          fill: style.stroke,
          anchor: 'end',
        }),
      );
      continue;
    }

    // bottom: RST / SET
    const endY = lowActive ? bodyBottom + BUBBLE * 2 : bodyBottom;
    children.push(path(`M${r2(p.at.x)} ${r2(h)} V${r2(endY)}`, wire));
    if (lowActive) {
      children.push(circle(p.at.x, bodyBottom + BUBBLE, BUBBLE, { ...stroke, fill: style.fills.default }));
    }
    children.push(
      text(p.at.x, bodyBottom - labelSize * 0.8, p.name, {
        size: Math.max(style.internalLabel.min, labelSize - 1),
        family: style.fontFamily,
        fill: style.stroke,
      }),
    );
  }

  // 中央にビット幅。専用の N-bit Register アイコンを作らない代わりの表現 (§6.4)
  const width = widthProp(props, 1);
  const shortCaption = width === 1 ? spec.label : `${String(width)}bit`;
  const fullCaption = width === 1 ? spec.label : `${spec.label} ${String(width)}bit`;
  // estimateTextWidth は概算のため、実測 (getBBox) との誤差を吸収する余裕を追加で持たせる
  const leftReserve =
    Math.max(0, ...ctx.ports.filter((p) => p.side === 'left').map((p) => estimateTextWidth(p.label ?? p.name, labelSize))) + 4;
  const rightReserve =
    Math.max(0, ...ctx.ports.filter((p) => p.side === 'right').map((p) => estimateTextWidth(p.name, labelSize))) + 4;
  const captionMaxWidth = bodyW - leftReserve - rightReserve;
  const fits = (str: string) => estimateTextWidth(str, style.internalLabel.min) <= captionMaxWidth;
  const caption = captionMaxWidth <= 0 ? '' : fits(fullCaption) ? fullCaption : fits(shortCaption) ? shortCaption : '';
  if (caption) {
    const capSize = fitFontSize(caption, captionMaxWidth, style.internalLabel.min, style.internalLabel.max);
    children.push(
      text(bodyX + bodyW / 2, (bodyTop + bodyBottom) / 2, caption, {
        size: capSize,
        family: style.fontFamily,
        fill: style.stroke,
        opacity: 0.55,
      }),
    );
  }

  return g(undefined, children);
}

/**
 * DFF/DFFE/Latch の実形状 (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.2)。
 *
 * `render()` が実際に描く本体 rect (bodyX/bodyTop/bodyW/bodyBottom) をそのまま
 * visualOutline/hitGeometry として返す — 別計算ではなく render() と同じ式の再利用。
 * 本体は上下左右のリード線ぶんだけ measure() のサイズより内側に収まるため、
 * 外接矩形 (bounds) をそのまま使う矩形フォールバックとは異なる。
 */
function geometry(_props: SymbolProps, _style: SymbolStyle, ctx: RenderContext): SymbolLocalGeometry {
  const { w, h } = ctx.size;
  const bodyX = LEAD;
  const bodyW = w - LEAD * 2;
  const bodyTop = 0;
  const hasBottomPorts = ctx.ports.some((p) => p.side === 'bottom');
  const bodyBottom = hasBottomPorts ? h - LEAD : h;

  const shape = {
    kind: 'rect' as const,
    rect: { x: bodyX, y: bodyTop, w: bodyW, h: bodyBottom - bodyTop },
  };
  return { visualOutline: [shape], hitGeometry: [shape] };
}

export const FF_DEFS: SymbolDef[] = SPECS.map(
  (spec): SymbolDef => ({
    type: 'ff',
    variant: spec.variant,
    title: spec.title,
    specRef: '§6.4',
    measure: (p, style) => measure(spec, p, style),
    ports: (p, style) => ports(spec, p, style),
    render: (p, style, ctx) => render(spec, p, style, ctx),
    geometry,
  }),
).concat({
  // type: 'ff' の既定は DFF
  type: 'ff',
  variant: 'default',
  title: 'DFF',
  specRef: '§6.4',
  measure: (p, style) => measure(SPECS[0]!, p, style),
  ports: (p, style) => ports(SPECS[0]!, p, style),
  render: (p, style, ctx) => render(SPECS[0]!, p, style, ctx),
  geometry,
});
