/**
 * CDC シンボル (仕様書 §6.7)。
 *
 *   - 2FF / 3FF Synchronizer  … `stages` で段数を生成する
 *   - Binary → Gray / Gray → Binary
 *   - Pulse Synchronizer
 *   - Async FIFO              … collapsed / architecture / detailed の3表示
 *
 * 段数を props から生成するのが要点で、`sync2` と `sync3` を別図形として
 * 持たない。受け入れ条件の「2FF/3FF 内部段数が正しい」は、
 * 描いた DFF の個数が `stages` と一致することで満たす。
 */

import { circle, g, path, rect, text, r2, fitFontSize, estimateTextWidth } from '../svg';
import { taperedBoxPath, andShapePath, orShapePath } from '../geometry';
import {
  bool,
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

/**
 * N-FF Synchronizer / ICG の実形状 (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.2)。
 *
 * 両方とも本体は `rect(2,2,w-4,h-4,rx:3)` (render() が塗る角丸矩形) そのものであり、
 * 外接矩形からのフォールバックではなく実際の描画本体と同じ矩形を返す。
 */
function roundedBodyGeometry(_props: SymbolProps, _style: SymbolStyle, ctx: RenderContext): SymbolLocalGeometry {
  const { w, h } = ctx.size;
  const shape = {
    kind: 'rect' as const,
    rect: { x: 2, y: 2, w: w - 4, h: h - 4 },
    radius: 3,
  };
  return { visualOutline: [shape], hitGeometry: [shape] };
}

const LEAD = 8;

// ---------------------------------------------------------------- Synchronizer

function stageCount(props: SymbolProps): number {
  return Math.max(2, Math.min(6, Math.round(num(props, 'stages', 2))));
}

// VQ-2: 以前 (46/18) より横幅を縮める。D/Q ラベルと clock triangle が
// 潰れない範囲でおおむね 75% 程度にした。
const STAGE_W = 34;
const STAGE_GAP = 14;
// 左側の "CLK" ラベルが最初の段の箱と重ならないだけの引き込み幅 (LEAD からの追加分)。
const LEAD_IN_EXTRA = 24;

/*
 * 縦方向は帯 (band) ごとに固定量を積み上げて決める。以前は比率 (h*0.36 等) で
 * 位置決めしていたため、Title/Domain/Stage/Clock trunk/CLK label が狭い
 * 84pt の中に押し込まれ、実ブラウザ計測で相互に重なっていた
 * (「FFの枠、配線、Clock、Captionが重なっている」)。
 * 各帯へ専用の高さを与えて重なりをなくす。
 */
const TOP_PAD = 4;
const TITLE_H = 12;
const GAP_TITLE_DOMAIN = 4; // 実測でタイトルとドメイン行の bbox がわずかに重なったため追加
const DOMAIN_H = 12;
const GAP_A = 4; // タイトル/ドメイン帯 → FF 段列
const STAGE_H = 42;
const GAP_B = 16; // FF 段列 → 下辺の逃げ
const BOTTOM_PAD = 4;

const SYNC_H =
  TOP_PAD + TITLE_H + GAP_TITLE_DOMAIN + DOMAIN_H + GAP_A + STAGE_H + GAP_B + BOTTOM_PAD;

const TITLE_Y = TOP_PAD + TITLE_H / 2;
const DOMAIN_Y = TOP_PAD + TITLE_H + GAP_TITLE_DOMAIN + DOMAIN_H / 2;
const STAGE_Y = TOP_PAD + TITLE_H + GAP_TITLE_DOMAIN + DOMAIN_H + GAP_A;
const DATA_Y = STAGE_Y + STAGE_H / 2;

function syncMeasure(props: SymbolProps) {
  const n = stageCount(props);
  const x0 = LEAD + LEAD_IN_EXTRA;
  return {
    w: x0 * 2 + n * STAGE_W + (n - 1) * STAGE_GAP,
    h: SYNC_H,
  };
}

function syncPorts(props: SymbolProps): PortAnchor[] {
  const size = syncMeasure(props);
  return [
    { name: 'D', direction: 'input', side: 'left', at: { x: 0, y: DATA_Y }, width: widthProp(props, 1) },
    { name: 'CLK', direction: 'input', side: 'left', at: { x: 0, y: size.h * 0.75 }, role: 'clock', width: 1 },
    { name: 'Q', direction: 'output', side: 'right', at: { x: size.w, y: DATA_Y }, width: widthProp(props, 1) },
  ];
}

function syncRender(
  props: SymbolProps,
  style: SymbolStyle,
  ctx: { size: { w: number; h: number }; ports: readonly PortAnchor[] },
): SvgNode {
  const { w, h } = ctx.size;
  const n = stageCount(props);
  const stroke = { stroke: style.stroke, 'stroke-width': style.strokeWidth, 'vector-effect': 'non-scaling-stroke' };
  const wire = { ...stroke, fill: 'none' };

  const dataY = DATA_Y;
  const stageY = STAGE_Y;
  const stageH = STAGE_H;
  const x0 = LEAD + LEAD_IN_EXTRA;
  const lastX = x0 + (n - 1) * (STAGE_W + STAGE_GAP);

  const children: SvgNode[] = [
    rect(2, 2, w - 4, h - 4, { ...stroke, fill: style.fills.cdc, rx: 3 }),
  ];

  const tiny = fitFontSize('CLK', 26, style.internalLabel.min, style.internalLabel.max);

  // データ入力リード
  children.push(path(`M0 ${r2(dataY)} H${r2(x0)}`, wire));

  // 段ごとの DFF。個数が stages と一致することが受け入れ条件
  for (let i = 0; i < n; i++) {
    const x = x0 + i * (STAGE_W + STAGE_GAP);
    children.push(rect(x, stageY, STAGE_W, stageH, { ...stroke, fill: style.fills.sequential }));

    // クロック三角
    const t = 5;
    const cy = stageY + stageH - 12;
    children.push(path(`M${r2(x)} ${r2(cy - t)} L${r2(x + t)} ${r2(cy)} L${r2(x)} ${r2(cy + t)}`, wire));

    // FF 間の Net 名は通常非表示。最初の段の D と最後の段の Q だけラベルを出す
    if (i === 0) {
      children.push(text(x + 5, dataY, 'D', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'start' }));
    }
    if (i === n - 1) {
      children.push(
        text(x + STAGE_W - 5, dataY, 'Q', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'end' }),
      );
    }

    // 段間の配線。VQ-2: 矢印は付けず、単純な水平線だけで段の接続を表す
    // (横幅を切り詰めるほど矢頭が窮屈になり、ノイズになっていたため廃止)。
    if (i < n - 1) {
      const wireStart = x + STAGE_W;
      const wireEnd = x + STAGE_W + STAGE_GAP;
      children.push(path(`M${r2(wireStart)} ${r2(dataY)} H${r2(wireEnd)}`, wire));
    }
  }

  // CLK ラベルはポートのすぐ隣に小さく1つだけ置く (D と同格のポート名表示)。
  // VQ-2 修正: 以前あった箱いっぱいの大きな内部 "CLK" 文字は描かない。
  const clk = ctx.ports.find((p) => p.name === 'CLK')!;
  children.push(
    text(4, clk.at.y - 7, 'CLK', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'start' }),
  );

  // 出力リード
  const lastRight = lastX + STAGE_W;
  children.push(path(`M${r2(lastRight)} ${r2(dataY)} H${r2(w)}`, wire));

  // 見出しは上段、クロックドメインはその下の専用帯に表示し、FF 段列や Clock 幹線と重ならないようにする
  const srcDomain = str(props, 'sourceClockDomain', '');
  const dstDomain = str(props, 'destinationClockDomain', '');
  children.push(
    text(w / 2, TITLE_Y, `${n}FF Synchronizer`, {
      size: tiny,
      family: style.fontFamily,
      fill: style.stroke,
      opacity: 0.7,
    }),
  );
  if (srcDomain || dstDomain) {
    children.push(
      text(w - 6, DOMAIN_Y, `${srcDomain || '?'} → ${dstDomain || '?'}`, {
        size: Math.max(style.internalLabel.min, tiny - 1),
        family: style.fontFamily,
        fill: '#2166bb',
        anchor: 'end',
      }),
    );
  }

  return g(undefined, children);
}

// ---------------------------------------------------------------- Gray 変換

interface ConverterSpec {
  variant: string;
  title: string;
  label: string;
  flip: boolean;
}

const CONVERTERS: ConverterSpec[] = [
  { variant: 'binary-gray', title: 'Binary → Gray', label: 'B→G', flip: false },
  { variant: 'gray-binary', title: 'Gray → Binary', label: 'G→B', flip: true },
];

const CONV_SIZE = { w: 80, h: 56 };

function convPorts(props: SymbolProps): PortAnchor[] {
  const w = widthProp(props, 8);
  return [
    { name: 'D', direction: 'input', side: 'left', at: { x: 0, y: CONV_SIZE.h / 2 }, width: w },
    { name: 'Q', direction: 'output', side: 'right', at: { x: CONV_SIZE.w, y: CONV_SIZE.h / 2 }, width: w },
  ];
}

function convRender(
  spec: ConverterSpec,
  style: SymbolStyle,
  ctx: { size: { w: number; h: number } },
): SvgNode {
  const { w, h } = ctx.size;
  const stroke = { stroke: style.stroke, 'stroke-width': style.strokeWidth, 'vector-effect': 'non-scaling-stroke' };
  const wire = { ...stroke, fill: 'none' };
  const bodyW = w - LEAD * 2;

  return g(undefined, [
    path(`M0 ${r2(h / 2)} H${LEAD}`, wire),
    path(taperedBoxPath(bodyW, h, h * 0.18, spec.flip), {
      ...stroke,
      fill: style.fills.memory,
      transform: `translate(${LEAD} 0)`,
    }),
    path(`M${r2(LEAD + bodyW)} ${r2(h / 2)} H${r2(w)}`, wire),
    text(LEAD + bodyW / 2, h / 2, spec.label, {
      size: fitFontSize(spec.label, bodyW * 0.66, style.internalLabel.min, style.internalLabel.max + 2),
      family: style.fontFamily,
      fill: style.stroke,
    }),
  ]);
}

// ---------------------------------------------------------------- Pulse Synchronizer

const PULSE_SIZE = { w: 200, h: 92 };

function pulsePorts(): PortAnchor[] {
  const { w, h } = PULSE_SIZE;
  return [
    { name: 'D', direction: 'input', side: 'left', at: { x: 0, y: h * 0.32 }, width: 1 },
    { name: 'SCLK', direction: 'input', side: 'left', at: { x: 0, y: h * 0.72 }, role: 'clock', width: 1 },
    { name: 'DCLK', direction: 'input', side: 'bottom', at: { x: w * 0.66, y: h }, role: 'clock', width: 1 },
    { name: 'Q', direction: 'output', side: 'right', at: { x: w, y: h * 0.32 }, width: 1 },
  ];
}

function pulseRender(
  props: SymbolProps,
  style: SymbolStyle,
  ctx: { size: { w: number; h: number }; ports: readonly PortAnchor[] },
): SvgNode {
  const { w, h } = ctx.size;
  const stroke = { stroke: style.stroke, 'stroke-width': style.strokeWidth, 'vector-effect': 'non-scaling-stroke' };
  const wire = { ...stroke, fill: 'none' };
  const y = h * 0.32;
  const boxH = 34;
  const boxY = y - boxH / 2;

  const toggle = { x: 16, w: 44 };
  const sync = { x: 78, w: 52 };
  const edge = { x: 146, w: 44 };
  const tiny = fitFontSize('Toggle', 40, style.internalLabel.min, style.internalLabel.max);

  const children: SvgNode[] = [
    rect(2, 2, w - 4, h - 4, { ...stroke, fill: style.fills.cdc, rx: 3 }),
    path(`M0 ${r2(y)} H${r2(toggle.x)}`, wire),

    rect(toggle.x, boxY, toggle.w, boxH, { ...stroke, fill: style.fills.logic }),
    text(toggle.x + toggle.w / 2, y, 'Toggle', { size: tiny, family: style.fontFamily, fill: style.stroke }),

    path(`M${r2(toggle.x + toggle.w)} ${r2(y)} H${r2(sync.x)}`, wire),

    // 2FF 同期部
    rect(sync.x, boxY, sync.w, boxH, { ...stroke, fill: style.fills.sequential }),
    text(sync.x + sync.w / 2, y, '2FF Sync', { size: tiny, family: style.fontFamily, fill: style.stroke }),

    path(`M${r2(sync.x + sync.w)} ${r2(y)} H${r2(edge.x)}`, wire),

    // エッジ検出でパルスへ戻す
    rect(edge.x, boxY, edge.w, boxH, { ...stroke, fill: style.fills.logic }),
    text(edge.x + edge.w / 2, y, 'Edge', { size: tiny, family: style.fontFamily, fill: style.stroke }),

    path(`M${r2(edge.x + edge.w)} ${r2(y)} H${r2(w)}`, wire),
  ];

  // クロック配線
  const sclk = ctx.ports.find((p) => p.name === 'SCLK')!;
  const dclk = ctx.ports.find((p) => p.name === 'DCLK')!;
  children.push(path(`M0 ${r2(sclk.at.y)} H${r2(toggle.x + toggle.w / 2)} V${r2(boxY + boxH)}`, wire));
  children.push(path(`M${r2(dclk.at.x)} ${r2(h)} V${r2(sclk.at.y)} H${r2(sync.x + sync.w / 2)} V${r2(boxY + boxH)}`, wire));

  const label = Math.max(style.internalLabel.min, tiny - 1);
  children.push(text(4, sclk.at.y - 7, 'SCLK', { size: label, family: style.fontFamily, fill: style.stroke, anchor: 'start' }));
  children.push(text(dclk.at.x + 4, h - 6, 'DCLK', { size: label, family: style.fontFamily, fill: style.stroke, anchor: 'start' }));
  children.push(
    text(w / 2, 12, 'Pulse Synchronizer', {
      size: label,
      family: style.fontFamily,
      fill: style.stroke,
      opacity: 0.7,
    }),
  );

  void props;
  return g(undefined, children);
}

// ---------------------------------------------------------------- Async FIFO

/** 仕様書 §6.7: Async FIFO は Collapsed / Architecture / Detailed を持つ。 */
type FifoMode = 'collapsed' | 'architecture' | 'detailed';

function fifoMode(props: SymbolProps): FifoMode {
  const m = str(props, 'presentation', str(props, 'mode', 'collapsed'));
  if (m === 'detailed') return 'detailed';
  if (m === 'architecture' || m === 'expanded') return 'architecture';
  return 'collapsed';
}

const FIFO_SIZE: Record<FifoMode, { w: number; h: number }> = {
  collapsed: { w: 160, h: 110 },
  architecture: { w: 340, h: 220 },
  detailed: { w: 340, h: 260 },
};

function fifoMeasure(props: SymbolProps) {
  return { ...FIFO_SIZE[fifoMode(props)] };
}

function fifoPorts(props: SymbolProps): PortAnchor[] {
  const { w, h } = fifoMeasure(props);
  const dw = widthProp(props, 32);
  return [
    { name: 'i_wclk', direction: 'input', side: 'left', at: { x: 0, y: h * 0.16 }, role: 'clock', width: 1 },
    { name: 'i_wr', direction: 'input', side: 'left', at: { x: 0, y: h * 0.34 }, width: 1 },
    { name: 'i_wdata', direction: 'input', side: 'left', at: { x: 0, y: h * 0.52 }, width: dw },
    { name: 'o_wfull', direction: 'output', side: 'left', at: { x: 0, y: h * 0.7 }, width: 1 },

    { name: 'i_rclk', direction: 'input', side: 'right', at: { x: w, y: h * 0.16 }, role: 'clock', width: 1 },
    { name: 'i_rd', direction: 'input', side: 'right', at: { x: w, y: h * 0.34 }, width: 1 },
    { name: 'o_rdata', direction: 'output', side: 'right', at: { x: w, y: h * 0.52 }, width: dw },
    { name: 'o_rempty', direction: 'output', side: 'right', at: { x: w, y: h * 0.7 }, width: 1 },
  ];
}

function fifoRender(
  props: SymbolProps,
  style: SymbolStyle,
  ctx: { size: { w: number; h: number }; ports: readonly PortAnchor[] },
): SvgNode {
  const mode = fifoMode(props);
  const { w, h } = ctx.size;
  const stroke = { stroke: style.stroke, 'stroke-width': style.strokeWidth, 'vector-effect': 'non-scaling-stroke' };
  const wire = { ...stroke, fill: 'none' };
  const tiny = fitFontSize('o_rempty', 46, style.internalLabel.min, style.internalLabel.max);

  const mid = w / 2;
  const children: SvgNode[] = [
    // 左右の Clock Domain を色分けする。境界がどこかを一目で示すのが要件
    rect(0, 0, mid, h, { fill: '#fff9bc' }),
    rect(mid, 0, w - mid, h, { fill: '#d9f6d1' }),
    // Clock Domain 境界
    path(`M${r2(mid)} 0 V${r2(h)}`, { ...wire, 'stroke-dasharray': '6 4', stroke: '#c0392b' }),
  ];

  const wDomain = str(props, 'writeClockDomain', '');
  const rDomain = str(props, 'readClockDomain', '');
  children.push(
    text(mid / 2, 12, wDomain ? `Write: ${wDomain}` : 'Write Domain', {
      size: tiny,
      family: style.fontFamily,
      fill: '#8a6d0b',
    }),
  );
  children.push(
    text(mid + (w - mid) / 2, 12, rDomain ? `Read: ${rDomain}` : 'Read Domain', {
      size: tiny,
      family: style.fontFamily,
      fill: '#2f7d32',
    }),
  );

  if (mode === 'collapsed') {
    const bx = w * 0.3;
    const bw = w * 0.4;
    children.push(rect(bx, h * 0.2, bw, h * 0.62, { ...stroke, fill: style.fills.memory }));
    children.push(text(w / 2, h * 0.44, 'Async', { size: tiny + 2, family: style.fontFamily, fill: style.stroke }));
    children.push(text(w / 2, h * 0.6, 'FIFO', { size: tiny + 2, family: style.fontFamily, fill: style.stroke }));
  } else {
    children.push(...fifoInternals(w, h, mode, style, stroke, wire, tiny));
  }

  // 端子リードとラベル
  for (const p of ctx.ports) {
    const inward = p.side === 'left' ? 18 : w - 18;
    children.push(
      p.side === 'left'
        ? path(`M0 ${r2(p.at.y)} H${r2(inward)}`, wire)
        : path(`M${r2(w)} ${r2(p.at.y)} H${r2(inward)}`, wire),
    );
    children.push(
      text(p.side === 'left' ? 4 : w - 4, p.at.y - 6, p.name, {
        size: tiny,
        family: style.fontFamily,
        fill: style.stroke,
        anchor: p.side === 'left' ? 'start' : 'end',
      }),
    );
  }

  return g(undefined, children);
}

/**
 * Architecture / Detailed 表示の内部。仕様書 §6.7 が列挙する要素を描く:
 * 2-port SRAM、Write/Read Address、Full/Empty Logic、Gray 変換、
 * 双方向 2FF Pointer Sync、Clock Domain 境界。
 */
function fifoInternals(
  w: number,
  h: number,
  mode: FifoMode,
  style: SymbolStyle,
  stroke: Record<string, string | number>,
  wire: Record<string, string | number>,
  tiny: number,
): SvgNode[] {
  const out: SvgNode[] = [];
  const box = (x: number, y: number, bw: number, bh: number, label: string, fill: string) => {
    out.push(rect(x, y, bw, bh, { ...stroke, fill }));
    out.push(
      text(x + bw / 2, y + bh / 2, label, {
        size: fitFontSize(label, bw * 0.86, style.internalLabel.min, tiny),
        family: style.fontFamily,
        fill: style.stroke,
      }),
    );
  };

  const mid = w / 2;

  // 中央: 2-port SRAM。両ドメインにまたがる
  box(mid - 46, h * 0.3, 92, h * 0.24, '2-port SRAM', style.fills.memory);

  // Write 側
  box(28, h * 0.28, 74, 26, 'Write Addr', style.fills.sequential);
  box(28, h * 0.62, 74, 26, 'Full Logic', style.fills.logic);
  box(mid - 132, h * 0.46, 56, 22, 'B→G', style.fills.default);

  // Read 側
  box(w - 102, h * 0.28, 74, 26, 'Read Addr', style.fills.sequential);
  box(w - 102, h * 0.62, 74, 26, 'Empty Logic', style.fills.logic);
  box(mid + 76, h * 0.46, 56, 22, 'B→G', style.fills.default);

  // 双方向の 2FF Pointer Sync。境界をまたぐのはこの2本だけ
  box(mid - 40, h * 0.72, 80, 22, '2FF Sync →', style.fills.cdc);
  box(mid - 40, h * 0.86, 80, 22, '← 2FF Sync', style.fills.cdc);

  out.push(path(`M102 ${r2(h * 0.41)} H${r2(mid - 132)}`, wire));
  out.push(path(`M${r2(mid - 76)} ${r2(h * 0.57)} H${r2(mid - 40)} V${r2(h * 0.72)}`, wire));
  out.push(path(`M${r2(mid + 40)} ${r2(h * 0.83)} H${r2(mid + 76)} V${r2(h * 0.68)}`, wire));
  out.push(path(`M${r2(mid + 132)} ${r2(h * 0.57)} H${r2(w - 102)} V${r2(h * 0.62)}`, wire));

  if (mode === 'detailed') {
    // Detailed では Gray 比較の中身まで開く
    box(mid - 46, h * 0.06, 92, 22, 'Gray Compare', style.fills.logic);
    out.push(path(`M${r2(mid)} ${r2(h * 0.28)} V${r2(h * 0.3)}`, wire));
  }

  return out;
}

// ---------------------------------------------------------------- ICG (Clock Gating Cell)

type ICGMode = 'compact' | 'standard' | 'detailed';

function icgDisplayMode(props: SymbolProps): ICGMode {
  const m = str(props, 'displayMode', 'standard');
  return m === 'compact' || m === 'detailed' ? m : 'standard';
}

const ICG_BUBBLE = 4;
const ICG_LEFT_MARGIN = 10;
const ICG_RIGHT_MARGIN = 10;
const ICG_OR_LATCH_GAP = 16;
const ICG_LATCH_AND_GAP = 20;

function hasTestEnable(props: SymbolProps): boolean {
  return bool(props, 'testEnable', true);
}

interface ICGMetrics {
  w: number;
  h: number;
  fontSize: number;
  leadIn: number;
  or?: { x: number; y: number; w: number; h: number };
  latch?: { x: number; y: number; w: number; h: number };
  and?: { x: number; y: number; w: number; h: number };
  leadOutStart: number;
  portY: { en: number; testen?: number; clk: number; gclk: number };
  mode: ICGMode;
}

function computeICGMetrics(props: SymbolProps, style: SymbolStyle): ICGMetrics {
  const mode = icgDisplayMode(props);
  const testEnable = hasTestEnable(props);
  const fontSize = style.internalLabel.max;

  if (mode === 'compact') {
    // 仕様 §9.2: 外枠 + ICG名 + EN/CLK/GCLK + (任意) TESTEN の略記 "TE" のみ。
    // 大規模 block 図向けに情報量を最小にする。
    const enW = estimateTextWidth('EN', fontSize);
    const teW = estimateTextWidth('TE', fontSize);
    const clkW = estimateTextWidth('CLK', fontSize);
    const leftW = Math.max(enW, testEnable ? teW : 0, clkW);
    const gclkW = estimateTextWidth('GCLK', fontSize);
    const icgW = estimateTextWidth('ICG', fontSize + 2);

    const w = Math.max(100, leftW + 16 + icgW + 24 + gclkW + 16);
    const inputCount = testEnable ? 3 : 2;
    const h = Math.max(56, (inputCount + 1) * 18);

    return {
      w,
      h,
      fontSize,
      leadIn: 0,
      leadOutStart: w,
      portY: testEnable
        ? { en: h * 0.22, testen: h * 0.42, clk: h * 0.8, gclk: h / 2 }
        : { en: h * 0.3, clk: h * 0.72, gclk: h / 2 },
      mode,
    };
  }

  if (mode === 'standard') {
    // 仕様 §9.2: OR の内部入力構造は省略するが、「EN を保持する Latch」と
    // 「CLK との AND」は視覚的に区別できる2つの形として描く (compact との差)。
    // detailed と違い、Low-active bubble や配線の引き回しまでは描かない。
    const latchW = 40;
    const latchH = 36;
    const andW = 30;
    const andH = 36;

    const enW = estimateTextWidth('EN', fontSize);
    const teW = estimateTextWidth('TESTEN', fontSize);
    const clkW = estimateTextWidth('CLK', fontSize);
    const leadIn = Math.max(enW, testEnable ? teW : 0, clkW) + 14;

    const gclkW = estimateTextWidth('GCLK', fontSize);
    const leadOut = Math.max(gclkW + 10, 24);

    const w = ICG_LEFT_MARGIN + leadIn + latchW + 18 + andW + leadOut + ICG_RIGHT_MARGIN;
    const inputCount = testEnable ? 3 : 2;
    const blockH = Math.max(latchH, andH);
    const h = Math.max(blockH + 30, (inputCount + 1) * 22);

    const latch = { x: ICG_LEFT_MARGIN + leadIn, y: (h - latchH) / 2, w: latchW, h: latchH };
    const and = { x: latch.x + latchW + 18, y: (h - andH) / 2, w: andW, h: andH };

    const portY = testEnable
      ? { en: h * 0.22, testen: h * 0.42, clk: h * 0.78, gclk: h / 2 }
      : { en: h * 0.28, clk: h * 0.72, gclk: h / 2 };

    return { w, h, fontSize, leadIn, latch, and, leadOutStart: and.x + andW, portY, mode };
  }

  // Detailed: original full implementation with OR/Latch/AND structure
  const enWidth = estimateTextWidth('EN', fontSize);
  const testenWidth = estimateTextWidth('TESTEN', fontSize);
  const clkWidth = estimateTextWidth('CLK', fontSize);
  const leadIn = Math.max(enWidth, testEnable ? testenWidth : 0, clkWidth) + 14;

  const orW = 38;
  const orH = 40;
  const latchW = 46;
  const latchH = 44;
  const andW = 34;
  const andH = 44;

  const gclkWidth = estimateTextWidth('GCLK', fontSize);
  const leadOut = Math.max(gclkWidth + 10, 28);

  const w =
    ICG_LEFT_MARGIN +
    leadIn +
    orW +
    ICG_OR_LATCH_GAP +
    latchW +
    ICG_LATCH_AND_GAP +
    andW +
    leadOut +
    ICG_RIGHT_MARGIN;

  const inputCount = testEnable ? 3 : 2;
  const blockH = Math.max(latchH, orH, andH);
  const h = Math.max(blockH + 36, (inputCount + 1) * 26);

  const or = { x: ICG_LEFT_MARGIN + leadIn, y: (h - orH) / 2 - h * 0.12, w: orW, h: orH };
  const latch = { x: or.x + orW + ICG_OR_LATCH_GAP, y: (h - latchH) / 2 - h * 0.06, w: latchW, h: latchH };
  const and = { x: latch.x + latchW + ICG_LATCH_AND_GAP, y: (h - andH) / 2, w: andW, h: andH };

  const portY = testEnable
    ? { en: h * 0.22, testen: h * 0.4, clk: h * 0.8, gclk: h / 2 }
    : { en: h * 0.28, clk: h * 0.75, gclk: h / 2 };

  return { w, h, fontSize, leadIn, or, latch, and, leadOutStart: and.x + andW, portY, mode };
}

function icgMeasure(props: SymbolProps, style: SymbolStyle): { w: number; h: number } {
  const m = computeICGMetrics(props, style);
  return { w: m.w, h: m.h };
}

function icgPorts(props: SymbolProps, style: SymbolStyle): PortAnchor[] {
  const m = computeICGMetrics(props, style);
  const out: PortAnchor[] = [
    { name: 'EN', direction: 'input', side: 'left', at: { x: 0, y: m.portY.en }, role: 'enable', width: 1 },
  ];
  // TESTEN always exists semantically, even if not visually prominent in compact mode
  if (hasTestEnable(props)) {
    out.push({
      name: 'TESTEN',
      direction: 'input',
      side: 'left',
      at: { x: 0, y: m.portY.testen! },
      role: 'test-enable',
      width: 1,
    });
  }
  out.push({ name: 'CLK', direction: 'input', side: 'left', at: { x: 0, y: m.portY.clk }, role: 'clock', width: 1 });
  out.push({ name: 'GCLK', direction: 'output', side: 'right', at: { x: m.w, y: m.portY.gclk }, role: 'clock', width: 1 });
  return out;
}

function icgRender(
  props: SymbolProps,
  style: SymbolStyle,
  ctx: { size: { w: number; h: number }; ports: readonly PortAnchor[] },
): SvgNode {
  const { w, h } = ctx.size;
  const m = computeICGMetrics(props, style);
  const mode = m.mode;

  const stroke = {
    stroke: style.stroke,
    'stroke-width': style.strokeWidth,
    'vector-effect': 'non-scaling-stroke',
  };
  const wire = { ...stroke, fill: 'none' };

  const children: SvgNode[] = [
    rect(2, 2, w - 4, h - 4, { ...stroke, fill: style.fills.cdc, rx: 3 }),
  ];

  const tiny = fitFontSize('EN', w - 4, style.internalLabel.min, style.internalLabel.max);

  const en = ctx.ports.find((p) => p.name === 'EN')!;
  const clk = ctx.ports.find((p) => p.name === 'CLK')!;
  const te = ctx.ports.find((p) => p.name === 'TESTEN');
  const gclk = ctx.ports.find((p) => p.name === 'GCLK')!;

  if (mode === 'compact') {
    // VQ-2 / 仕様 §9.2: 内部へ長い横線 (stub) を引かない。ラベルはポート
    // アンカーのすぐ内側に置くだけ。TESTEN は "TE" と略記する (意味上の
    // port 名は TESTEN のまま — icgPorts() 側は変えない)。
    children.push(text(6, en.at.y, 'EN', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'start' }));
    if (te) {
      children.push(text(6, te.at.y, 'TE', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'start' }));
    }
    children.push(text(6, clk.at.y, 'CLK', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'start' }));
    children.push(text(w - 6, gclk.at.y, 'GCLK', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'end' }));

    children.push(
      text(w / 2, h / 2, 'ICG', {
        size: Math.max(style.internalLabel.min, tiny + 1),
        family: style.fontFamily,
        fill: style.stroke,
      }),
    );
  } else if (mode === 'standard') {
    // 仕様 §9.2: Latch (EN 保持) と AND (CLK ゲート) を視覚的に区別できる
    // 2つの形として描く。OR や低レベル制御バブル、詳細配線は detailed 専用。
    const { latch, and } = m;
    if (!latch || !and) return g(undefined, children);

    children.push(text(6, en.at.y, 'EN', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'start' }));
    if (te) {
      children.push(text(6, te.at.y, 'TESTEN', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'start' }));
    }
    children.push(text(6, clk.at.y, 'CLK', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'start' }));
    children.push(text(w - 6, gclk.at.y, 'GCLK', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'end' }));

    // EN/TESTEN → Latch
    children.push(path(`M0 ${r2(en.at.y)} H${r2(latch.x)}`, wire));
    if (te) children.push(path(`M0 ${r2(te.at.y)} V${r2(en.at.y)}`, wire));

    children.push(rect(latch.x, latch.y, latch.w, latch.h, { ...stroke, fill: '#ffe296' }));
    children.push(
      text(latch.x + latch.w / 2, latch.y + latch.h / 2, 'Latch', {
        size: Math.max(style.internalLabel.min, tiny - 1),
        family: style.fontFamily,
        fill: style.stroke,
      }),
    );

    // Latch → AND (上側入力)、CLK → AND (下側入力)
    children.push(path(`M${r2(latch.x + latch.w)} ${r2(latch.y + latch.h / 2)} H${r2(and.x)}`, wire));
    children.push(path(`M${r2(and.x - 6)} ${r2(clk.at.y)} H${r2(and.x)}`, wire));
    children.push(path(`M0 ${r2(clk.at.y)} H${r2(and.x - 6)}`, wire));

    children.push(
      path(andShapePath(and.w, and.h), {
        ...stroke,
        fill: style.fills.logic,
        transform: `translate(${r2(and.x)} ${r2(and.y)})`,
      }),
    );
    children.push(
      text(and.x + and.w * 0.4, and.y + and.h / 2, 'AND', {
        size: Math.max(style.internalLabel.min, tiny - 1),
        family: style.fontFamily,
        fill: style.stroke,
      }),
    );

    const andRight = and.x + and.w;
    children.push(path(`M${r2(andRight)} ${r2(and.y + and.h / 2)} H${r2(w)}`, wire));

    children.push(
      text(w / 2, h - 6, 'ICG', {
        size: Math.max(style.internalLabel.min, tiny - 1),
        family: style.fontFamily,
        fill: style.stroke,
        opacity: 0.6,
      }),
    );
  } else {
    // Detailed mode: full internal structure OR/Latch/AND
    const { or, latch, and } = m;
    if (!or || !latch || !and) return g(undefined, children);

    // Input leads
    children.push(path(`M0 ${r2(en.at.y)} H${r2(or.x + or.w * 0.22)}`, wire));
    if (te) {
      children.push(path(`M0 ${r2(te.at.y)} H${r2(or.x + or.w * 0.22)}`, wire));
    }

    // Labels
    children.push(text(4, en.at.y - 7, 'EN', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'start' }));
    if (te) {
      children.push(text(4, te.at.y - 7, 'TESTEN', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'start' }));
    }

    // OR gate
    children.push(
      path(orShapePath(or.w, or.h), {
        ...stroke,
        fill: style.fills.logic,
        transform: `translate(${r2(or.x)} ${r2(or.y)})`,
      }),
    );
    children.push(text(or.x + or.w * 0.55, or.y + or.h / 2, 'OR', { size: tiny, family: style.fontFamily, fill: style.stroke }));

    // OR → Latch
    children.push(path(`M${r2(or.x + or.w)} ${r2(or.y + or.h / 2)} H${r2(latch.x)}`, wire));

    // Latch
    children.push(rect(latch.x, latch.y, latch.w, latch.h, { ...stroke, fill: '#ffe296' }));
    children.push(
      text(latch.x + latch.w / 2, latch.y + latch.h * 0.34, 'Latch', {
        size: tiny,
        family: style.fontFamily,
        fill: style.stroke,
      }),
    );
    children.push(
      text(latch.x + 4, latch.y + latch.h * 0.72, 'D', {
        size: tiny,
        family: style.fontFamily,
        fill: style.stroke,
        anchor: 'start',
      }),
    );

    // Low-level control bubble
    const latchGateY = latch.y + latch.h;
    children.push(circle(latch.x + latch.w / 2, latchGateY + ICG_BUBBLE, ICG_BUBBLE, { ...stroke, fill: style.fills.default }));
    children.push(
      text(latch.x + latch.w / 2 + ICG_BUBBLE + 5, latchGateY + ICG_BUBBLE, 'G', {
        size: tiny,
        family: style.fontFamily,
        fill: style.stroke,
        anchor: 'start',
      }),
    );

    // CLK branching
    const clkBranchX = ICG_LEFT_MARGIN + 4;
    children.push(path(`M0 ${r2(clk.at.y)} H${r2(and.x)}`, wire));
    children.push(text(4, clk.at.y - 7, 'CLK', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'start' }));

    const detourY = Math.min(latchGateY + ICG_BUBBLE * 2 + 8, h - 6);
    children.push(
      path(
        `M${r2(clkBranchX)} ${r2(clk.at.y)} V${r2(detourY)} H${r2(latch.x + latch.w / 2)} V${r2(latchGateY + ICG_BUBBLE * 2)}`,
        wire,
      ),
    );
    children.push(circle(clkBranchX, clk.at.y, 2.6, { fill: style.stroke }));

    // AND gate
    children.push(
      path(andShapePath(and.w, and.h), {
        ...stroke,
        fill: style.fills.logic,
        transform: `translate(${r2(and.x)} ${r2(and.y)})`,
      }),
    );
    children.push(
      text(and.x + and.w * 0.42, and.y + and.h / 2, 'AND', {
        size: tiny,
        family: style.fontFamily,
        fill: style.stroke,
      }),
    );

    // Latch → AND
    children.push(
      path(
        `M${r2(latch.x + latch.w)} ${r2(latch.y + latch.h / 2)} H${r2(and.x - 8)} V${r2(and.y + and.h * 0.3)} H${r2(and.x)}`,
        wire,
      ),
    );

    // Output
    const andRight = and.x + and.w;
    children.push(path(`M${r2(andRight)} ${r2(and.y + and.h / 2)} H${r2(w)}`, wire));
    children.push(text(w - 6, gclk.at.y - 8, 'GCLK', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'end' }));

    // Cell name
    children.push(
      text(w / 2, h - 7, 'ICG (Clock Gating Cell)', {
        size: Math.max(style.internalLabel.min, tiny - 1),
        family: style.fontFamily,
        fill: style.stroke,
        opacity: 0.65,
      }),
    );
  }

  return g(undefined, children);
}

// ---------------------------------------------------------------- 登録

export const CDC_DEFS: SymbolDef[] = [
  {
    type: 'cdc',
    variant: 'synchronizer',
    title: 'N-FF Synchronizer',
    specRef: '§6.7',
    measure: syncMeasure,
    ports: syncPorts,
    render: syncRender,
    geometry: roundedBodyGeometry,
  },
  {
    type: 'cdc',
    variant: 'default',
    title: 'N-FF Synchronizer',
    specRef: '§6.7',
    measure: syncMeasure,
    ports: syncPorts,
    render: syncRender,
    geometry: roundedBodyGeometry,
  },
  ...CONVERTERS.map(
    (spec): SymbolDef => ({
      type: 'cdc',
      variant: spec.variant,
      title: spec.title,
      specRef: '§6.7',
      measure: () => ({ ...CONV_SIZE }),
      ports: convPorts,
      render: (_p, style, ctx) => convRender(spec, style, ctx),
    }),
  ),
  {
    type: 'cdc',
    variant: 'pulse-sync',
    title: 'Pulse Synchronizer',
    specRef: '§6.7',
    measure: () => ({ ...PULSE_SIZE }),
    ports: pulsePorts,
    render: pulseRender,
  },
  {
    type: 'cdc',
    variant: 'async-fifo',
    title: 'Async FIFO',
    specRef: '§6.7',
    measure: fifoMeasure,
    ports: fifoPorts,
    render: fifoRender,
  },
  {
    // memory 型として書かれることもあるので同じ定義を両方へ登録する
    type: 'memory',
    variant: 'async-fifo',
    title: 'Async FIFO',
    specRef: '§6.7',
    measure: fifoMeasure,
    ports: fifoPorts,
    render: fifoRender,
  },
  {
    type: 'clock',
    variant: 'icg',
    title: 'ICG (Clock Gating Cell)',
    specRef: '§6.6',
    measure: icgMeasure,
    ports: icgPorts,
    render: icgRender,
    geometry: roundedBodyGeometry,
  },
  {
    type: 'clock',
    variant: 'default',
    title: 'ICG (Clock Gating Cell)',
    specRef: '§6.6',
    measure: icgMeasure,
    ports: icgPorts,
    render: icgRender,
    geometry: roundedBodyGeometry,
  },
];
