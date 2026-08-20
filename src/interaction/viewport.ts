/**
 * viewBox の操作 (仕様書 §11)。
 *
 * Zoom は viewBox の幅を変えることで実現し、モデル座標は一切触らない。
 * 「配置結果ではなく制約が正本」(§3.2) の方針から、表示倍率は
 * ドキュメントの一部ではなく純粋な表示状態として扱う。
 */

import type { Point, Rect, Size } from '../core/model/types';

export interface Viewport {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const ZOOM_STEP = 1.25;
const MIN_SPAN = 8;
const MAX_SPAN = 200_000;

/** 中心を保ったまま拡大縮小する。 */
export function zoomBy(v: Viewport, factor: number, anchor?: Point): Viewport {
  const nextW = clampSpan(v.w / factor);
  const nextH = clampSpan(v.h / factor);
  // 実際に適用された倍率で位置を補正する (クランプで factor が変わりうる)
  const kx = nextW / v.w;
  const ky = nextH / v.h;

  const a = anchor ?? { x: v.x + v.w / 2, y: v.y + v.h / 2 };
  return {
    x: a.x - (a.x - v.x) * kx,
    y: a.y - (a.y - v.y) * ky,
    w: nextW,
    h: nextH,
  };
}

export function zoomIn(v: Viewport, anchor?: Point): Viewport {
  return zoomBy(v, ZOOM_STEP, anchor);
}

export function zoomOut(v: Viewport, anchor?: Point): Viewport {
  return zoomBy(v, 1 / ZOOM_STEP, anchor);
}

/**
 * Zoom Area の方向付き拡大縮小。
 * 画面上の X 方向が左→右なら矩形をFit、右→左なら矩形の大きさに応じて
 * 逆倍率を適用する。Y方向は矩形の高さだけを決める。
 */
export function directionalZoom(
  v: Viewport,
  rect: Rect,
  viewSize: Size,
  direction: 'in' | 'out',
): Viewport {
  const center = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
  if (direction === 'in') return fitTo(rect, viewSize);
  const fitScale = Math.max(1, Math.min(v.w / Math.max(rect.w, 1), v.h / Math.max(rect.h, 1)));
  return zoomBy(v, 1 / fitScale, center);
}

export function panBy(v: Viewport, dx: number, dy: number): Viewport {
  return { ...v, x: v.x + dx, y: v.y + dy };
}

/** 矩形が収まる viewBox を作る。Fit All / Fit Selection の実体。 */
export function fitTo(rect: Rect, viewSize: Size, margin = 0.06): Viewport {
  const w = Math.max(rect.w, 1);
  const h = Math.max(rect.h, 1);

  // 表示領域の縦横比に合わせて、余った側へ広げる
  const aspect = viewSize.h > 0 && viewSize.w > 0 ? viewSize.w / viewSize.h : w / h;
  let vw = w;
  let vh = h;
  if (w / h > aspect) vh = w / aspect;
  else vw = h * aspect;

  vw = clampSpan(vw * (1 + margin * 2));
  vh = clampSpan(vh * (1 + margin * 2));

  return {
    x: rect.x + w / 2 - vw / 2,
    y: rect.y + h / 2 - vh / 2,
    w: vw,
    h: vh,
  };
}

/** 複数矩形の外接矩形。Fit Selection 用。 */
export function unionRects(rects: readonly Rect[]): Rect | undefined {
  if (rects.length === 0) return undefined;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** 画面上のピクセル量を、現在の倍率でモデル座標の量へ換算する。 */
export function pixelsToModel(v: Viewport, viewSize: Size, px: number, py: number): Point {
  const sx = viewSize.w > 0 ? v.w / viewSize.w : 1;
  const sy = viewSize.h > 0 ? v.h / viewSize.h : 1;
  return { x: px * sx, y: py * sy };
}

/** 画面座標をモデル座標へ。Dynamic Zoom のアンカーに使う。 */
export function clientToModel(
  v: Viewport,
  bounds: { left: number; top: number; width: number; height: number },
  clientX: number,
  clientY: number,
): Point {
  // preserveAspectRatio="xMidYMid meet" と同じ計算をする
  const scale = Math.min(bounds.width / v.w, bounds.height / v.h);
  const drawnW = v.w * scale;
  const drawnH = v.h * scale;
  const offsetX = (bounds.width - drawnW) / 2;
  const offsetY = (bounds.height - drawnH) / 2;

  return {
    x: v.x + (clientX - bounds.left - offsetX) / scale,
    y: v.y + (clientY - bounds.top - offsetY) / scale,
  };
}

function clampSpan(v: number): number {
  return Math.min(MAX_SPAN, Math.max(MIN_SPAN, v));
}
