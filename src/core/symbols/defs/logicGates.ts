/**
 * 論理ゲート (仕様書 §6.1)。
 *
 * AND / OR / XOR / NOT / NAND / NOR / XNOR を IEEE Distinctive Shape で描き、
 * 形状内部へ機能名を表示する。小型化してもフォントを縮めるだけで、
 * 勝手に非表示にはしない — これは受け入れ条件に明記されている。
 *
 * ポート名は `I0, I1, …` と `Y`。examples/circuit.json が MUX で
 * `u_mux0.I0` / `u_mux0.Y` を使っているので、それに揃えている。
 */

import { circle, g, path, rect, text, r2, fitFontSize } from '../svg';
import {
  andOutlinePoints,
  andShapePath,
  distributeOnSide,
  minimumBox,
  notShapePath,
  orOutlinePoints,
  orShapePath,
  xorArcPath,
  type PortSpec,
} from '../geometry';
import {
  num,
  widthProp,
  type PortAnchor,
  type RenderContext,
  type SvgNode,
  type SymbolDef,
  type SymbolLocalGeometry,
  type SymbolProps,
  type SymbolStyle,
} from '../types';

/** 入出力の引き出し線の長さ。ポートは常に外形の辺上に載る。 */
const LEAD = 8;
/** 否定バブルの半径。 */
const BUBBLE = 4;

type GateKind = 'and' | 'or' | 'xor' | 'xnor' | 'nand' | 'nor' | 'not' | 'buf';

interface GateShape {
  label: string;
  /** OR 系は左辺が凹むため、入力リードを内側まで伸ばす。 */
  family: 'and' | 'or' | 'triangle';
  negated: boolean;
  /** XOR/XNOR の追加曲線。 */
  extraArc: boolean;
  /** 入力数が固定なら指定。 */
  fixedInputs?: number;
}

const SHAPES: Record<GateKind, GateShape> = {
  and: { label: 'AND', family: 'and', negated: false, extraArc: false },
  nand: { label: 'NAND', family: 'and', negated: true, extraArc: false },
  or: { label: 'OR', family: 'or', negated: false, extraArc: false },
  nor: { label: 'NOR', family: 'or', negated: true, extraArc: false },
  xor: { label: 'XOR', family: 'or', negated: false, extraArc: true },
  xnor: { label: 'XNOR', family: 'or', negated: true, extraArc: true },
  not: { label: 'NOT', family: 'triangle', negated: true, extraArc: false, fixedInputs: 1 },
  buf: { label: 'BUF', family: 'triangle', negated: false, extraArc: false, fixedInputs: 1 },
};

function inputCount(kind: GateKind, props: SymbolProps): number {
  const shape = SHAPES[kind];
  if (shape.fixedInputs !== undefined) return shape.fixedInputs;
  return Math.max(2, Math.min(16, Math.round(num(props, 'inputCount', 2))));
}

function measure(kind: GateKind, props: SymbolProps, style: SymbolStyle) {
  const n = inputCount(kind, props);
  const base = style.gate;
  // 入力数が増えたら縦に伸ばす。横幅は形が潰れない範囲で維持する。
  return minimumBox({ left: n, right: 1 }, style.portPitch, {
    w: base.w,
    h: Math.max(base.h, n * style.portPitch + style.portPitch),
  });
}

function ports(kind: GateKind, props: SymbolProps, style: SymbolStyle): PortAnchor[] {
  const size = measure(kind, props, style);
  const n = inputCount(kind, props);
  const w = widthProp(props, 1);

  const inputs: PortSpec[] = Array.from({ length: n }, (_, i) => ({
    name: `I${i}`,
    direction: 'input' as const,
    width: w,
  }));

  return [
    ...distributeOnSide(inputs, 'left', size),
    {
      name: 'Y',
      direction: 'output',
      side: 'right',
      at: { x: size.w, y: size.h / 2 },
      width: w,
    },
  ];
}

function render(
  kind: GateKind,
  _props: SymbolProps,
  style: SymbolStyle,
  ctx: { size: { w: number; h: number }; ports: readonly PortAnchor[] },
): SvgNode {
  const shape = SHAPES[kind];
  const { w, h } = ctx.size;

  // 本体は左右にリード分の余白を残して描く。否定ゲートはバブルの分も空ける。
  const bodyX = LEAD;
  const bubbleSpace = shape.negated ? BUBBLE * 2 : 0;
  const bodyW = w - LEAD * 2 - bubbleSpace;
  const bodyH = h;

  const stroke = {
    stroke: style.strokes.logic,
    'stroke-width': style.strokeWidths.logic,
    'vector-effect': 'non-scaling-stroke',
  };
  const filled = { ...stroke, fill: style.fills.logic };
  const wire = { ...stroke, fill: 'none' };

  const children: SvgNode[] = [];

  // --- 入力リード ---------------------------------------------------------
  for (const p of ctx.ports) {
    if (p.direction !== 'input') continue;
    // OR 系は左辺が凹んでいるので、その内側まで線を引かないと浮いて見える
    const endX = shape.family === 'or' ? bodyX + bodyW * 0.22 : bodyX;
    children.push(path(`M0 ${r2(p.at.y)} H${r2(endX)}`, wire));
  }

  // --- 本体 ---------------------------------------------------------------
  const bodyAttrs = { ...filled, transform: `translate(${r2(bodyX)} 0)` };
  switch (shape.family) {
    case 'and':
      children.push(path(andShapePath(bodyW, bodyH), bodyAttrs));
      break;
    case 'or':
      children.push(path(orShapePath(bodyW, bodyH), bodyAttrs));
      if (shape.extraArc) {
        children.push(path(xorArcPath(bodyW, bodyH), { ...wire, transform: bodyAttrs.transform }));
      }
      break;
    case 'triangle':
      children.push(path(notShapePath(bodyW, bodyH), bodyAttrs));
      break;
  }

  // --- 否定バブルと出力リード ---------------------------------------------
  const bodyRight = bodyX + bodyW;
  if (shape.negated) {
    children.push(circle(bodyRight + BUBBLE, h / 2, BUBBLE, { ...stroke, fill: style.fills.default }));
    children.push(path(`M${r2(bodyRight + BUBBLE * 2)} ${r2(h / 2)} H${r2(w)}`, wire));
  } else {
    children.push(path(`M${r2(bodyRight)} ${r2(h / 2)} H${r2(w)}`, wire));
  }

  // --- 内部の機能名 -------------------------------------------------------
  // 仕様書 §6.1: 小型化時はフォントを縮小するだけで、非表示にはしない
  if (style.internalLabel.show) {
    const room = usableTextWidth(shape.family, bodyW);
    const size = fitFontSize(shape.label, room, style.internalLabel.min, style.internalLabel.max);
    const cx = bodyX + textCenterX(shape.family, bodyW);
    children.push(
      text(cx, h / 2, shape.label, {
        size,
        family: style.fontFamily,
        fill: style.stroke,
      }),
    );
  }

  return g(undefined, children);
}

/**
 * 論理ゲートの実形状 (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.2、第二段階)。
 *
 * render() と同じ bodyX/bodyW/bodyH の式で本体を求め、family ごとに
 * 実際に塗る形 (and=直線+半円近似polygon、or=3本の2次ベジェ近似polygon、
 * triangle=notShapePathそのものがpolygonなのでそのまま) を返す。
 * 否定ゲートはバブルも別 shape (circle) として追加する。
 * `style.logicStandard === 'ieee-rectangular'` のときは renderRectangular() と
 * 同じ単純な矩形本体になる (IEEE Distinctive Shape を使わないため)。
 */
function geometry(kind: GateKind, _props: SymbolProps, style: SymbolStyle, ctx: RenderContext): SymbolLocalGeometry {
  const shape = SHAPES[kind];
  const { w, h } = ctx.size;
  const bodyX = LEAD;
  const bubbleSpace = shape.negated ? BUBBLE * 2 : 0;
  const bodyW = w - LEAD * 2 - bubbleSpace;
  const bodyH = h;

  if (style.logicStandard === 'ieee-rectangular') {
    const rectShapes: SymbolLocalGeometry['visualOutline'] = [
      { kind: 'rect', rect: { x: bodyX, y: 0, w: bodyW, h } },
    ];
    if (shape.negated) {
      rectShapes.push({ kind: 'circle', center: { x: bodyX + bodyW + BUBBLE, y: h / 2 }, radius: BUBBLE });
    }
    return { visualOutline: rectShapes, hitGeometry: rectShapes };
  }

  const bodyPoints =
    shape.family === 'and'
      ? andOutlinePoints(bodyW, bodyH, bodyX)
      : shape.family === 'or'
        ? orOutlinePoints(bodyW, bodyH, bodyX)
        : [
            { x: bodyX, y: 0 },
            { x: bodyX + bodyW, y: bodyH / 2 },
            { x: bodyX, y: bodyH },
          ];

  const shapes: SymbolLocalGeometry['visualOutline'] = [{ kind: 'polygon', points: bodyPoints }];
  if (shape.negated) {
    shapes.push({ kind: 'circle', center: { x: bodyX + bodyW + BUBBLE, y: h / 2 }, radius: BUBBLE });
  }

  return { visualOutline: shapes, hitGeometry: shapes };
}

/** 形ごとに文字を置ける実効幅が違う。三角形と OR は先細りする分を差し引く。 */
function usableTextWidth(family: GateShape['family'], bodyW: number): number {
  switch (family) {
    case 'and':
      return bodyW * 0.72;
    case 'or':
      return bodyW * 0.55;
    case 'triangle':
      return bodyW * 0.5;
  }
}

function textCenterX(family: GateShape['family'], bodyW: number): number {
  switch (family) {
    case 'and':
      return bodyW * 0.45;
    case 'or':
      return bodyW * 0.5;
    case 'triangle':
      return bodyW * 0.33;
  }
}

/** 矩形表記 (IEEE Rectangular) を選んだ場合の描画。形は違うがポートは同一。 */
function renderRectangular(
  kind: GateKind,
  style: SymbolStyle,
  ctx: { size: { w: number; h: number }; ports: readonly PortAnchor[] },
): SvgNode {
  const shape = SHAPES[kind];
  const { w, h } = ctx.size;
  const stroke = {
    stroke: style.strokes.logic,
    'stroke-width': style.strokeWidths.logic,
    'vector-effect': 'non-scaling-stroke',
  };
  const wire = { ...stroke, fill: 'none' };
  const bodyW = w - LEAD * 2 - (shape.negated ? BUBBLE * 2 : 0);

  const children: SvgNode[] = [rect(LEAD, 0, bodyW, h, { ...stroke, fill: style.fills.logic })];

  for (const p of ctx.ports) {
    if (p.direction === 'input') children.push(path(`M0 ${r2(p.at.y)} H${LEAD}`, wire));
  }
  const bodyRight = LEAD + bodyW;
  if (shape.negated) {
    children.push(circle(bodyRight + BUBBLE, h / 2, BUBBLE, { ...stroke, fill: style.fills.default }));
    children.push(path(`M${r2(bodyRight + BUBBLE * 2)} ${r2(h / 2)} H${r2(w)}`, wire));
  } else {
    children.push(path(`M${r2(bodyRight)} ${r2(h / 2)} H${r2(w)}`, wire));
  }

  const label = RECTANGULAR_LABEL[kind];
  const size = fitFontSize(label, bodyW * 0.8, style.internalLabel.min, style.internalLabel.max);
  children.push(text(LEAD + bodyW / 2, h / 2, label, { size, family: style.fontFamily, fill: style.stroke }));

  return g(undefined, children);
}

/** IEEE Rectangular の限定記号。 */
const RECTANGULAR_LABEL: Record<GateKind, string> = {
  and: '&',
  nand: '&',
  or: '≥1',
  nor: '≥1',
  xor: '=1',
  xnor: '=1',
  not: '1',
  buf: '1',
};

function gateDef(kind: GateKind): SymbolDef {
  return {
    type: 'logic',
    variant: kind,
    title: SHAPES[kind].label,
    specRef: '§6.1',
    measure: (props, style) => measure(kind, props, style),
    ports: (props, style) => ports(kind, props, style),
    render: (props, style, ctx) =>
      style.logicStandard === 'ieee-rectangular'
        ? renderRectangular(kind, style, ctx)
        : render(kind, props, style, ctx),
    geometry: (props, style, ctx) => geometry(kind, props, style, ctx),
  };
}

export const LOGIC_GATE_DEFS: SymbolDef[] = (Object.keys(SHAPES) as GateKind[]).map(gateDef);
