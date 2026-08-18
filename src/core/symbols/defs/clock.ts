/**
 * ICG — Clock Gating Cell (仕様書 §6.6)。
 *
 * 内部を `OR(EN, TESTEN) → Latch → AND(CLK) → GCLK` として表示する。
 * Latch という文字と、Low-level 制御を示すバブルを明示するのが要件。
 *
 * Latch が Low レベルで開くことを示すため、Latch のクロック端子側にバブルを付ける。
 * これが「Low-level 制御バブル」で、CLK が Low の間に EN を取り込む
 * ICG の動作 (グリッチを出さない仕組み) をそのまま図に写したもの。
 *
 * サイズは固定の小さな基準へ押し込まず、内訳の合計から求める:
 *   左余白 + EN/TESTENラベル幅 + OR幅 + OR-Latch間隔 + Latch幅 +
 *   Latch-AND間隔 + AND幅 + GCLKラベル幅 + 右余白
 * 高さは入力ピン数 (EN / TESTEN? / CLK) を portPitch で割り付けて求める。
 * これにより testEnable の有無やラベル文字数が変わっても、文字と配線が
 * 詰まらないだけの領域を自動的に確保する。
 */

import { circle, g, path, rect, text, r2, estimateTextWidth, fitFontSize } from '../svg';
import { andShapePath, orShapePath } from '../geometry';
import {
  bool,
  type PortAnchor,
  type SvgNode,
  type SymbolDef,
  type SymbolProps,
  type SymbolStyle,
} from '../types';

const BUBBLE = 4;
const LEFT_MARGIN = 10;
const RIGHT_MARGIN = 10;
const OR_LATCH_GAP = 16;
const LATCH_AND_GAP = 20;

function hasTestEnable(props: SymbolProps): boolean {
  return bool(props, 'testEnable', true);
}

interface Metrics {
  w: number;
  h: number;
  fontSize: number;
  leadIn: number;
  or: { x: number; y: number; w: number; h: number };
  latch: { x: number; y: number; w: number; h: number };
  and: { x: number; y: number; w: number; h: number };
  leadOutStart: number;
  portY: { en: number; testen?: number; clk: number; gclk: number };
}

/**
 * 内訳を積み上げて寸法を決める。入力ピンの本数 (2 or 3) に応じて
 * 縦方向のピッチも広げ、EN/TESTEN/CLK のラベルが重ならないようにする。
 */
function computeMetrics(props: SymbolProps, style: SymbolStyle): Metrics {
  const testEnable = hasTestEnable(props);
  const fontSize = style.internalLabel.max;

  // 左側ラベル (EN / TESTEN) のうち最も長い幅を、入力リードの長さとして確保する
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
    LEFT_MARGIN +
    leadIn +
    orW +
    OR_LATCH_GAP +
    latchW +
    LATCH_AND_GAP +
    andW +
    leadOut +
    RIGHT_MARGIN;

  // 入力ピン数 (EN / TESTEN? / CLK) を等間隔で割り付ける。
  // 3本になっても重ならないよう、内部ブロックの高さより余裕を持たせる
  const inputCount = testEnable ? 3 : 2;
  const blockH = Math.max(latchH, orH, andH);
  const h = Math.max(blockH + 36, (inputCount + 1) * 26);

  const or = { x: LEFT_MARGIN + leadIn, y: (h - orH) / 2 - h * 0.12, w: orW, h: orH };
  const latch = { x: or.x + orW + OR_LATCH_GAP, y: (h - latchH) / 2 - h * 0.06, w: latchW, h: latchH };
  const and = { x: latch.x + latchW + LATCH_AND_GAP, y: (h - andH) / 2, w: andW, h: andH };

  const portY = testEnable
    ? { en: h * 0.22, testen: h * 0.4, clk: h * 0.8, gclk: h / 2 }
    : { en: h * 0.28, clk: h * 0.75, gclk: h / 2 };

  return { w, h, fontSize, leadIn, or, latch, and, leadOutStart: and.x + andW, portY };
}

function measure(props: SymbolProps, style: SymbolStyle): { w: number; h: number } {
  const m = computeMetrics(props, style);
  return { w: m.w, h: m.h };
}

function ports(props: SymbolProps, style: SymbolStyle): PortAnchor[] {
  const m = computeMetrics(props, style);
  const out: PortAnchor[] = [
    { name: 'EN', direction: 'input', side: 'left', at: { x: 0, y: m.portY.en }, role: 'enable', width: 1 },
  ];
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

function render(
  props: SymbolProps,
  style: SymbolStyle,
  ctx: { size: { w: number; h: number }; ports: readonly PortAnchor[] },
): SvgNode {
  const { w, h } = ctx.size;
  const m = computeMetrics(props, style);
  const { or, latch, and } = m;

  const stroke = {
    stroke: style.stroke,
    'stroke-width': style.strokeWidth,
    'vector-effect': 'non-scaling-stroke',
  };
  const wire = { ...stroke, fill: 'none' };

  const children: SvgNode[] = [
    // 外枠。ICG が1つのセルであることを示す
    rect(2, 2, w - 4, h - 4, { ...stroke, fill: style.fills.cdc, rx: 3 }),
  ];

  const tiny = fitFontSize('TESTEN', m.leadIn + 10, style.internalLabel.min, style.internalLabel.max);

  // --- 入力リード ---------------------------------------------------------
  const en = ctx.ports.find((p) => p.name === 'EN')!;
  const clk = ctx.ports.find((p) => p.name === 'CLK')!;
  const te = ctx.ports.find((p) => p.name === 'TESTEN');

  children.push(path(`M0 ${r2(en.at.y)} H${r2(or.x + or.w * 0.22)}`, wire));
  if (te) children.push(path(`M0 ${r2(te.at.y)} H${r2(or.x + or.w * 0.22)}`, wire));
  // ラベルはリードの真上に置き、リード自体が伸びたぶんだけ横の余裕が生まれている
  children.push(
    text(4, en.at.y - 7, 'EN', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'start' }),
  );
  if (te) {
    children.push(
      text(4, te.at.y - 7, 'TESTEN', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'start' }),
    );
  }

  // --- OR(EN, TESTEN) -----------------------------------------------------
  children.push(
    path(orShapePath(or.w, or.h), {
      ...stroke,
      fill: style.fills.logic,
      transform: `translate(${r2(or.x)} ${r2(or.y)})`,
    }),
  );
  children.push(
    text(or.x + or.w * 0.55, or.y + or.h / 2, 'OR', { size: tiny, family: style.fontFamily, fill: style.stroke }),
  );

  // OR → Latch
  children.push(path(`M${r2(or.x + or.w)} ${r2(or.y + or.h / 2)} H${r2(latch.x)}`, wire));

  // --- Latch --------------------------------------------------------------
  children.push(rect(latch.x, latch.y, latch.w, latch.h, { ...stroke, fill: '#ffe296' }));
  children.push(
    text(latch.x + latch.w / 2, latch.y + latch.h * 0.34, 'Latch', {
      size: tiny,
      family: style.fontFamily,
      fill: style.stroke,
    }),
  );
  // Latch の D / G 端子名。どちらが制御側かを読み取れるようにする。
  // 0.72 は "Latch" キャプション (0.34) と縦方向に十分離すための値
  // (実測: 0.636 だと 1px 弱重なっていた)
  children.push(
    text(latch.x + 4, latch.y + latch.h * 0.72, 'D', {
      size: tiny,
      family: style.fontFamily,
      fill: style.stroke,
      anchor: 'start',
    }),
  );

  // Low-level 制御バブル: CLK が Low の間だけ Latch が開くことを示す
  const latchGateY = latch.y + latch.h;
  children.push(circle(latch.x + latch.w / 2, latchGateY + BUBBLE, BUBBLE, { ...stroke, fill: style.fills.default }));
  children.push(
    text(latch.x + latch.w / 2 + BUBBLE + 5, latchGateY + BUBBLE, 'G', {
      size: tiny,
      family: style.fontFamily,
      fill: style.stroke,
      anchor: 'start',
    }),
  );

  // --- CLK の分岐: Latch のゲートへ、そして AND へ -------------------------
  const clkBranchX = LEFT_MARGIN + 4;
  children.push(path(`M0 ${r2(clk.at.y)} H${r2(and.x)}`, wire));
  children.push(
    text(4, clk.at.y - 7, 'CLK', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'start' }),
  );
  // CLK → Latch ゲート (バブルの下端まで)。外枠の下辺ぎりぎりを通らないよう h-6 で頭打ちする
  const detourY = Math.min(latchGateY + BUBBLE * 2 + 8, h - 6);
  children.push(
    path(
      `M${r2(clkBranchX)} ${r2(clk.at.y)} V${r2(detourY)} H${r2(latch.x + latch.w / 2)} V${r2(latchGateY + BUBBLE * 2)}`,
      wire,
    ),
  );
  children.push(circle(clkBranchX, clk.at.y, 2.6, { fill: style.stroke }));

  // --- AND(Latch出力, CLK) ------------------------------------------------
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

  // Latch → AND 上側入力
  children.push(
    path(
      `M${r2(latch.x + latch.w)} ${r2(latch.y + latch.h / 2)} H${r2(and.x - 8)} V${r2(and.y + and.h * 0.3)} H${r2(and.x)}`,
      wire,
    ),
  );

  // --- 出力 ---------------------------------------------------------------
  const gclk = ctx.ports.find((p) => p.name === 'GCLK')!;
  // andShapePath は x=w で終わる。半円分を足すと枠外へ出るので足さない
  const andRight = and.x + and.w;
  children.push(path(`M${r2(andRight)} ${r2(and.y + and.h / 2)} H${r2(w)}`, wire));
  children.push(
    text(w - 6, gclk.at.y - 8, 'GCLK', {
      size: tiny,
      family: style.fontFamily,
      fill: style.stroke,
      anchor: 'end',
    }),
  );

  // セル名。内訳から求めた幅なので、文字が入り切らないほど小さくはならない
  children.push(
    text(w / 2, h - 7, 'ICG (Clock Gating Cell)', {
      size: Math.max(style.internalLabel.min, tiny - 1),
      family: style.fontFamily,
      fill: style.stroke,
      opacity: 0.65,
    }),
  );

  return g(undefined, children);
}

export const CLOCK_DEFS: SymbolDef[] = [
  {
    type: 'clock',
    variant: 'icg',
    title: 'ICG (Clock Gating Cell)',
    specRef: '§6.6',
    measure,
    ports,
    render,
  },
  {
    type: 'clock',
    variant: 'default',
    title: 'ICG (Clock Gating Cell)',
    specRef: '§6.6',
    measure,
    ports,
    render,
  },
];
