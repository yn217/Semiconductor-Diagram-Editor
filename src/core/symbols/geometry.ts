/**
 * シンボル定義が共通で使うジオメトリ補助。
 *
 * ポートを辺上に等間隔で置く処理は全 def が必要とするので、ここへ集約する。
 * これにより「アンカーが枠外に出る」「重なる」といった不具合を一箇所で防げる。
 */

import type { Direction, PortRole, Side } from '../model/types';
import type { PortAnchor } from './types';

export interface PortSpec {
  name: string;
  direction: Direction;
  role?: PortRole;
  activeLevel?: 'high' | 'low';
  width?: number | string;
  label?: string;
  labelHidden?: boolean;
}

/**
 * 辺上にポートを等間隔で配置する。
 *
 * n 個を辺長 len に対して `len * (i + 1) / (n + 1)` へ置く。両端に必ず余白が
 * 残るので、角に載って線が重なることがない。
 */
export function distributeOnSide(
  specs: readonly PortSpec[],
  side: Side,
  box: { w: number; h: number },
): PortAnchor[] {
  const n = specs.length;
  if (n === 0) return [];

  return specs.map((spec, i) => {
    const t = (i + 1) / (n + 1);
    return { ...spec, side, at: pointOnSide(side, t, box) };
  });
}

/** 辺と位置比 t (0..1) から座標を求める。 */
export function pointOnSide(
  side: Side,
  t: number,
  box: { w: number; h: number },
): { x: number; y: number } {
  switch (side) {
    case 'left':
      return { x: 0, y: box.h * t };
    case 'right':
      return { x: box.w, y: box.h * t };
    case 'top':
      return { x: box.w * t, y: 0 };
    case 'bottom':
      return { x: box.w * t, y: box.h };
    case 'bottom-left':
      return { x: box.w * 0.25, y: box.h };
    case 'bottom-right':
      return { x: box.w * 0.75, y: box.h };
  }
}

/**
 * 左右上下のポート数から、必要な最小サイズを求める。
 * ポートが詰まりすぎて読めなくなるのを防ぐため、各 def の measure() が使う。
 */
export function minimumBox(
  counts: { left?: number; right?: number; top?: number; bottom?: number },
  pitch: number,
  base: { w: number; h: number },
): { w: number; h: number } {
  const vertical = Math.max(counts.left ?? 0, counts.right ?? 0);
  const horizontal = Math.max(counts.top ?? 0, counts.bottom ?? 0);
  return {
    w: Math.max(base.w, (horizontal + 1) * pitch),
    h: Math.max(base.h, (vertical + 1) * pitch),
  };
}

/**
 * IEEE Distinctive Shape の AND 形 (仕様書 §6.1)。
 * 左辺が直線、右が半円。`inset` は右側の弧を描き始める位置。
 */
export function andShapePath(w: number, h: number): string {
  const r = h / 2;
  const flat = Math.max(0, w - r);
  return `M0 0 H${round(flat)} A${round(r)} ${round(r)} 0 0 1 ${round(flat)} ${round(h)} H0 Z`;
}

/**
 * IEEE Distinctive Shape の OR 形。
 * 左辺が右向きに凹み、上下の辺が右端の尖りへ収束する。
 */
export function orShapePath(w: number, h: number): string {
  const notch = w * 0.22;
  const mid = h / 2;
  return (
    `M0 0 ` +
    `Q${round(notch)} ${round(mid)} 0 ${round(h)} ` +
    `Q${round(w * 0.62)} ${round(h)} ${round(w)} ${round(mid)} ` +
    `Q${round(w * 0.62)} 0 0 0 Z`
  );
}

/** XOR / XNOR の追加曲線。OR 形の左辺の少し外側へ並走させる。 */
export function xorArcPath(w: number, h: number): string {
  const notch = w * 0.22;
  const gap = w * 0.11;
  return `M${round(-gap)} 0 Q${round(notch - gap)} ${round(h / 2)} ${round(-gap)} ${round(h)}`;
}

/** NOT の三角形。バブルは別途 `circle` で描く。 */
export function notShapePath(w: number, h: number): string {
  return `M0 0 L${round(w)} ${round(h / 2)} L0 ${round(h)} Z`;
}

/**
 * MUX の細型台形 (仕様書 §6.2)。
 * 上下が内側へ寄る形で、入力側 (左) が広く出力側 (右) が狭い。
 */
export function muxShapePath(w: number, h: number, taper: number): string {
  return `M0 0 L${round(w)} ${round(taper)} L${round(w)} ${round(h - taper)} L0 ${round(h)} Z`;
}

/** 雲形 (Logic Cloud, 仕様書 §6.9)。円弧を連ねた閉曲線。 */
export function cloudPath(w: number, h: number): string {
  // Repositioned bumps for better port-stub alignment:
  // - Left and right bumps are larger (r=0.24) and positioned further out (cx=0.1, 0.9)
  //   to ensure consistent coverage across the full vertical range where ports appear.
  // - Top and bottom bumps maintain the cloud aesthetic.
  const bumps = [
    { cx: 0.1, cy: 0.5, r: 0.24 },   // left - larger, covers full height
    { cx: 0.35, cy: 0.18, r: 0.2 },  // top-left
    { cx: 0.65, cy: 0.15, r: 0.22 }, // top-right
    { cx: 0.9, cy: 0.5, r: 0.24 },   // right - larger, covers full height
    { cx: 0.65, cy: 0.88, r: 0.22 }, // bottom-right
    { cx: 0.35, cy: 0.85, r: 0.2 },  // bottom-left
  ];
  const pts = bumps.map((b) => ({ x: b.cx * w, y: b.cy * h, r: b.r * Math.min(w, h) }));

  let d = `M${round(pts[0]!.x)} ${round(pts[0]!.y - pts[0]!.r)}`;
  for (let i = 0; i < pts.length; i++) {
    const next = pts[(i + 1) % pts.length]!;
    const cur = pts[i]!;
    d += ` A${round(cur.r)} ${round(cur.r)} 0 0 1 ${round(next.x)} ${round(next.y - next.r * 0.4)}`;
  }
  return `${d} Z`;
}

/** 台形 (Gray 変換など)。左辺が広く右辺が狭い。 */
export function taperedBoxPath(w: number, h: number, taper: number, flip = false): string {
  return flip
    ? `M0 ${round(taper)} L${round(w)} 0 L${round(w)} ${round(h)} L0 ${round(h - taper)} Z`
    : `M0 0 L${round(w)} ${round(taper)} L${round(w)} ${round(h - taper)} L0 ${round(h)} Z`;
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
