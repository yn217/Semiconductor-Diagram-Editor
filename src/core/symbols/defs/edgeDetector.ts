/**
 * エッジ検出器 (仕様書 §6.8)。
 *
 *   Rising : sig & ~sig_d
 *   Falling: ~sig & sig_d
 *   Both   : sig ^ sig_d
 *
 * Rising / Falling は DFF と AND の内部構造を枠内へ表示する。
 * 論理式の違いは「どちら側の入力にバブルが付くか」に現れるので、
 * バブルの位置が式と一致していることが受け入れ条件になる。
 */

import { circle, g, path, rect, text, r2, fitFontSize } from '../svg';
import { andShapePath, orShapePath, xorArcPath } from '../geometry';
import type { PortAnchor, SvgNode, SymbolDef, SymbolProps, SymbolStyle } from '../types';

const SIZE = { w: 184, h: 104 };

type EdgeKind = 'rising' | 'falling' | 'both';

interface EdgeSpec {
  variant: string;
  title: string;
  formula: string;
  /** true なら現在値 (sig) 側にバブル。 */
  invertCurrent: boolean;
  /** true なら遅延値 (sig_d) 側にバブル。 */
  invertDelayed: boolean;
  gate: 'and' | 'xor';
}

const SPECS: Record<EdgeKind, EdgeSpec> = {
  rising: {
    variant: 'rising-edge',
    title: 'Rising Edge Detector',
    formula: 'sig & ~sig_d',
    invertCurrent: false,
    invertDelayed: true,
    gate: 'and',
  },
  falling: {
    variant: 'falling-edge',
    title: 'Falling Edge Detector',
    formula: '~sig & sig_d',
    invertCurrent: true,
    invertDelayed: false,
    gate: 'and',
  },
  both: {
    variant: 'both-edge',
    title: 'Both Edge Detector',
    formula: 'sig ^ sig_d',
    invertCurrent: false,
    invertDelayed: false,
    gate: 'xor',
  },
};

function ports(): PortAnchor[] {
  const { w, h } = SIZE;
  return [
    { name: 'D', direction: 'input', side: 'left', at: { x: 0, y: h * 0.24 }, width: 1 },
    { name: 'CLK', direction: 'input', side: 'left', at: { x: 0, y: h * 0.76 }, role: 'clock', width: 1 },
    { name: 'Q', direction: 'output', side: 'right', at: { x: w, y: h * 0.42 }, width: 1 },
  ];
}

function render(
  spec: EdgeSpec,
  style: SymbolStyle,
  ctx: { size: { w: number; h: number }; ports: readonly PortAnchor[] },
): SvgNode {
  const { w, h } = ctx.size;
  const stroke = { stroke: style.stroke, 'stroke-width': style.strokeWidth, 'vector-effect': 'non-scaling-stroke' };
  const wire = { ...stroke, fill: 'none' };
  const BUBBLE = 4;

  const sigY = h * 0.24;
  const clkY = h * 0.76;
  const outY = h * 0.42;

  // DFF
  const ff = { x: 34, y: h * 0.42, w: 46, h: h * 0.38 };
  // ゲート
  const gate = { x: 118, y: h * 0.2, w: 34, h: h * 0.44 };

  const tiny = fitFontSize('CLK', 26, style.internalLabel.min, style.internalLabel.max);
  const children: SvgNode[] = [rect(2, 2, w - 4, h - 4, { ...stroke, fill: style.fills.cdc, rx: 3 })];

  // --- 入力 sig: 分岐して「現在値」と「DFF へ」の2経路 --------------------
  const branchX = 20;
  children.push(path(`M0 ${r2(sigY)} H${r2(gate.x - (spec.invertCurrent ? BUBBLE * 2 : 0))}`, wire));
  children.push(path(`M${r2(branchX)} ${r2(sigY)} V${r2(ff.y + ff.h * 0.32)} H${r2(ff.x)}`, wire));
  children.push(circle(branchX, sigY, 2.6, { fill: style.stroke }));
  children.push(
    text(4, sigY - 7, 'D', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'start' }),
  );

  // --- DFF ----------------------------------------------------------------
  children.push(rect(ff.x, ff.y, ff.w, ff.h, { ...stroke, fill: style.fills.sequential }));
  children.push(
    text(ff.x + 4, ff.y + ff.h * 0.32, 'D', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'start' }),
  );
  children.push(
    text(ff.x + ff.w - 4, ff.y + ff.h * 0.32, 'Q', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'end' }),
  );
  // クロック三角
  const t = 5;
  const cy = ff.y + ff.h * 0.74;
  children.push(path(`M${r2(ff.x)} ${r2(cy - t)} L${r2(ff.x + t)} ${r2(cy)} L${r2(ff.x)} ${r2(cy + t)}`, wire));
  children.push(path(`M0 ${r2(clkY)} H${r2(ff.x)}`, wire));
  children.push(
    text(4, clkY - 7, 'CLK', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'start' }),
  );

  // --- DFF.Q (= sig_d) をゲートの下側入力へ -------------------------------
  const delayedY = gate.y + gate.h * 0.72;
  const delayedEndX = gate.x - (spec.invertDelayed ? BUBBLE * 2 : 0);
  children.push(
    path(`M${r2(ff.x + ff.w)} ${r2(ff.y + ff.h * 0.32)} H${r2(98)} V${r2(delayedY)} H${r2(delayedEndX)}`, wire),
  );
  children.push(
    text(84, ff.y - 4, 'sig_d', {
      size: Math.max(style.internalLabel.min, tiny - 1),
      family: style.fontFamily,
      fill: style.stroke,
      opacity: 0.7,
    }),
  );

  // --- 反転バブル。ここが Rising / Falling の違いそのもの ------------------
  const currentY = gate.y + gate.h * 0.28;
  if (spec.invertCurrent) {
    children.push(circle(gate.x - BUBBLE, currentY, BUBBLE, { ...stroke, fill: style.fills.default }));
  }
  if (spec.invertDelayed) {
    children.push(circle(gate.x - BUBBLE, delayedY, BUBBLE, { ...stroke, fill: style.fills.default }));
  }
  // sig 側をゲート入力の高さへ落とす
  children.push(
    path(`M${r2(gate.x - 14)} ${r2(sigY)} V${r2(currentY)} H${r2(gate.x - (spec.invertCurrent ? BUBBLE * 2 : 0))}`, wire),
  );

  // --- ゲート -------------------------------------------------------------
  const gateAttrs = { ...stroke, fill: style.fills.logic, transform: `translate(${r2(gate.x)} ${r2(gate.y)})` };
  if (spec.gate === 'and') {
    children.push(path(andShapePath(gate.w, gate.h), gateAttrs));
    children.push(
      text(gate.x + gate.w * 0.42, gate.y + gate.h / 2, 'AND', {
        size: Math.max(style.internalLabel.min, tiny - 1),
        family: style.fontFamily,
        fill: style.stroke,
      }),
    );
  } else {
    children.push(path(orShapePath(gate.w, gate.h), gateAttrs));
    children.push(path(xorArcPath(gate.w, gate.h), { ...wire, transform: gateAttrs.transform }));
    children.push(
      text(gate.x + gate.w * 0.5, gate.y + gate.h / 2, 'XOR', {
        size: Math.max(style.internalLabel.min, tiny - 1),
        family: style.fontFamily,
        fill: style.stroke,
      }),
    );
  }

  // --- 出力 ---------------------------------------------------------------
  // andShapePath / orShapePath はどちらも x=w で終わる
  const gateRight = gate.x + gate.w;
  children.push(path(`M${r2(gateRight)} ${r2(gate.y + gate.h / 2)} H${r2(w)}`, wire));
  children.push(
    text(w - 4, outY - 8, 'Q', { size: tiny, family: style.fontFamily, fill: style.stroke, anchor: 'end' }),
  );

  // --- 論理式。図と式が一致していることを読者が確認できるようにする --------
  children.push(
    text(w / 2, h - 8, spec.formula, {
      size: tiny,
      family: 'Consolas, monospace',
      weight: 400,
      fill: style.stroke,
      opacity: 0.75,
    }),
  );

  return g(undefined, children);
}

export const EDGE_DETECTOR_DEFS: SymbolDef[] = (Object.keys(SPECS) as EdgeKind[]).flatMap((kind) => {
  const spec = SPECS[kind];
  const def = (type: 'logic' | 'ff'): SymbolDef => ({
    type,
    variant: spec.variant,
    title: spec.title,
    specRef: '§6.8',
    measure: () => ({ ...SIZE }),
    ports,
    render: (_p: SymbolProps, style, ctx) => render(spec, style, ctx),
  });
  // 書き手によって logic / ff どちらで書かれるか揺れるため両方に登録する
  return [def('logic'), def('ff')];
});
