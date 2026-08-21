/**
 * MUX (仕様書 §6.2)。承認済み仕様 (Symbol Shape Fidelity修正) に基づく確定形状。
 *
 *   - 標準サイズ 32×128、縦長の細型台形
 *   - Body Path: `M0,0 L{w},{h/8} L{w},{h-h/8} L0,{h} Z` (既定サイズで `M0,0 L32,16 L32,112 L0,128 Z`)
 *   - Port anchor はこの Path 上の座標として明示的に定義する (外形から推測しない):
 *     I0=(0, h/4), I1=(0, 3h/4), Y=(w, h/2), SEL=(w/2, h)
 *   - SEL には三角/矢羽根を付けない。直線のリードのみ
 *   - Canvas/Catalog/Export は同一の measure/ports/render (この Def) だけを使う。
 *     画面ごとに別の SVG Path を持たない。
 */

import { g, path, text, r2, fitFontSize } from '../svg';
import { muxShapePath } from '../geometry';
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

/** 上下の台形テーパー量。承認済み仕様は h=128 のとき 16 (= h/8)。 */
function taperOf(h: number): number {
  return h / 8;
}

function inputCount(props: SymbolProps): number {
  return Math.max(2, Math.min(32, Math.round(num(props, 'inputCount', 2))));
}

/** 選択線の本数。4入力なら2bit。 */
function selectWidth(props: SymbolProps): number {
  const explicit = num(props, 'selectWidth', 0);
  if (explicit > 0) return Math.round(explicit);
  return Math.max(1, Math.ceil(Math.log2(inputCount(props))));
}

function measure(props: SymbolProps, style: SymbolStyle) {
  const n = inputCount(props);
  // 既定 32×128 を基準に、入力が増えたら縦へ伸ばす。細型を保つため横は広げない。
  return {
    w: style.mux.w,
    h: Math.max(style.mux.h, (n + 1) * style.portPitch),
  };
}

/**
 * 入力を辺の n 等分の中心へ置く (承認済み仕様: 2入力なら y=h/4, 3h/4)。
 * 共通の `distributeOnSide` (端に余白を残す (i+1)/(n+1) 配置) とは意図的に異なる。
 * Port anchor は外形から推測せず、この式で明示的に定義する。
 */
function inputAnchors(n: number, dataWidth: number | string, size: { w: number; h: number }): PortAnchor[] {
  return Array.from({ length: n }, (_, i) => ({
    name: `I${i}`,
    direction: 'input' as const,
    side: 'left' as const,
    at: { x: 0, y: (size.h * (i + 0.5)) / n },
    width: dataWidth,
    labelHidden: true,
  }));
}

function ports(props: SymbolProps, style: SymbolStyle): PortAnchor[] {
  const size = measure(props, style);
  const n = inputCount(props);
  const dataWidth = widthProp(props, 1);

  return [
    ...inputAnchors(n, dataWidth, size),
    {
      name: 'SEL',
      direction: 'input',
      side: 'bottom',
      at: { x: size.w / 2, y: size.h },
      role: 'select',
      width: selectWidth(props),
    },
    {
      name: 'Y',
      direction: 'output',
      side: 'right',
      at: { x: size.w, y: size.h / 2 },
      width: dataWidth,
    },
  ];
}

function render(
  _props: SymbolProps,
  style: SymbolStyle,
  ctx: { size: { w: number; h: number }; ports: readonly PortAnchor[] },
): SvgNode {
  const { w, h } = ctx.size;
  const stroke = {
    stroke: style.strokes.mux,
    'stroke-width': style.strokeWidths.mux,
    'vector-effect': 'non-scaling-stroke',
  };
  const wire = { ...stroke, fill: 'none' };
  const taper = taperOf(h);

  const children: SvgNode[] = [];

  // 本体: Path は Port anchor と同じ座標系 (0..w, 0..h) にそのまま描く。
  // I0/I1/Y は Path の外形線上に一致するため、別途リード線は引かない
  children.push(path(muxShapePath(w, h, taper), { ...stroke, fill: style.fills.mux }));

  // SEL: 三角やマーカーを付けず、下辺の斜辺から anchor まで直線で引く
  const sel = ctx.ports.find((p) => p.name === 'SEL');
  if (sel) {
    children.push(path(`M${r2(sel.at.x)} ${r2(h)} V${r2(h - taper)}`, wire));
  }

  const inputs = ctx.ports.filter((p) => p.direction === 'input' && p.side === 'left');

  // 入力ラベル `0` `1` … を本体内へ。入力ポート (x=0) から右へ少しオフセット。
  const labelSize = fitFontSize('0', w * 0.4, style.internalLabel.min, style.internalLabel.max);
  inputs.forEach((p, i) => {
    // ポート位置 (p.at.x=0) から内側へ配置。p.at.x + w*0.2 でテキストの中点を配置
    children.push(
      text(p.at.x + w * 0.2, p.at.y, String(i), {
        size: labelSize,
        family: style.fontFamily,
        fill: style.stroke,
      }),
    );
  });

  // SEL と Y のラベル
  const small = Math.max(style.internalLabel.min, labelSize - 1);
  const yPort = ctx.ports.find((p) => p.name === 'Y');
  if (sel) {
    // SEL ラベルは SEL 線と同じ x 座標に配置し、y は線の上端より上に配置
    // sel.at.x が線の水平位置、anchor:'middle' で中央揃え
    children.push(
      text(sel.at.x, h - taper - 2, 'SEL', {
        size: small,
        family: style.fontFamily,
        fill: style.stroke,
        anchor: 'middle',
      }),
    );
  }
  if (yPort) {
    // Y ラベルはポート位置から読み取り、ポート線より左に配置
    // anchor:'end' で右揃え、テキストが線の左側に来るようにオフセット
    children.push(
      text(yPort.at.x - 3, yPort.at.y, 'Y', {
        size: small,
        family: style.fontFamily,
        fill: style.stroke,
        anchor: 'end',
      }),
    );
  }

  return g(undefined, children);
}

/**
 * MUX の実形状 (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.2)。
 *
 * `render()` が塗る本体 Path (muxShapePath) と同じ4頂点を polygon として返す。
 * 台形の外接矩形は結局 (0,0,w,h) と一致する (4頂点が全辺に触れるため) が、
 * 選択枠が「台形の内側の空白」を選択に含めてしまわないよう、hitGeometry は
 * bounds ではなく polygon そのものにする。
 */
function geometry(_props: SymbolProps, _style: SymbolStyle, ctx: RenderContext): SymbolLocalGeometry {
  const { w, h } = ctx.size;
  const taper = taperOf(h);
  const shape = {
    kind: 'polygon' as const,
    points: [
      { x: 0, y: 0 },
      { x: w, y: taper },
      { x: w, y: h - taper },
      { x: 0, y: h },
    ],
  };
  return { visualOutline: [shape], hitGeometry: [shape] };
}

export const MUX_DEFS: SymbolDef[] = [
  {
    type: 'mux',
    variant: 'default',
    title: 'MUX',
    specRef: '§6.2',
    specVersion: '2024-mux-fidelity-1',
    measure,
    ports,
    render,
    geometry,
  },
  {
    type: 'mux',
    variant: 'selector',
    title: 'MUX (selector)',
    specRef: '§6.2',
    specVersion: '2024-mux-fidelity-1',
    measure,
    ports,
    render,
    geometry,
  },
];
