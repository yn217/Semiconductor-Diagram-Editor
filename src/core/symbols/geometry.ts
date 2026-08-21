/**
 * シンボル定義が共通で使うジオメトリ補助。
 *
 * ポートを辺上に等間隔で置く処理は全 def が必要とするので、ここへ集約する。
 * これにより「アンカーが枠外に出る」「重なる」といった不具合を一箇所で防げる。
 */

import type { Direction, Point, PortRole, Rect, Side } from '../model/types';
import type { PortAnchor, PortNormal, ConnectionPin } from './types';
import { DEFAULT_ROUTING_POLICY } from '../routing/policy';

export interface PortSpec {
  name: string;
  displayName?: string;
  direction: Direction;
  role?: PortRole;
  side?: Side;
  order?: number;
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

/**
 * 雲形 (Logic Cloud, 仕様書 §6.9)。
 *
 * VQ-2 修正: 以前は6個の円弧を連ねていたため「円の反復」に見えやすく、
 * 上下の突起も大きすぎた。今回は左右を半円キャップの横長ピル形にし、
 * 上下の輪郭だけをなだらかな2つの膨らみで揺らす — 輪郭の大半は滑らかな
 * カーブで構成し、円がそのまま並んでいるようには見えないようにする。
 */
export function cloudPath(w: number, h: number, offsetX = 0): string {
  // 端のキャップ半径。h/2 いっぱいだと丸すぎるので少し絞る。
  const r = Math.min(h * 0.42, w * 0.22);
  // 上下の膨らみは高さの一部だけ (小さな突起に留める)。
  const bump = h * 0.14;
  const topY = h * 0.08;
  const botY = h - topY;
  const x = (v: number) => round(v + offsetX);

  return (
    `M${x(r)} 0 ` +
    `C${x(w * 0.28)} ${round(-bump * 0.3)} ${x(w * 0.34)} ${round(topY - bump)} ${x(w * 0.42)} ${round(topY)} ` +
    `C${x(w * 0.5)} ${round(topY - bump * 0.7)} ${x(w * 0.56)} ${round(topY - bump * 0.7)} ${x(w * 0.62)} ${round(topY)} ` +
    `C${x(w * 0.7)} ${round(topY - bump)} ${x(w * 0.76)} ${round(-bump * 0.3)} ${x(w - r)} 0 ` +
    `A${round(r)} ${round(r)} 0 0 1 ${x(w - r)} ${round(h)} ` +
    `C${x(w * 0.76)} ${round(h + bump * 0.3)} ${x(w * 0.7)} ${round(botY + bump)} ${x(w * 0.62)} ${round(botY)} ` +
    `C${x(w * 0.56)} ${round(botY + bump * 0.7)} ${x(w * 0.5)} ${round(botY + bump * 0.7)} ${x(w * 0.42)} ${round(botY)} ` +
    `C${x(w * 0.34)} ${round(botY + bump)} ${x(w * 0.28)} ${round(h + bump * 0.3)} ${x(r)} ${round(h)} ` +
    `A${round(r)} ${round(r)} 0 0 1 ${x(r)} 0 Z`
  );
}

/** 台形 (Gray 変換など)。左辺が広く右辺が狭い。 */
export function taperedBoxPath(w: number, h: number, taper: number, flip = false): string {
  return flip
    ? `M0 ${round(taper)} L${round(w)} 0 L${round(w)} ${round(h)} L0 ${round(h - taper)} Z`
    : `M0 0 L${round(w)} ${round(taper)} L${round(w)} ${round(h - taper)} L0 ${round(h)} Z`;
}

/**
 * `cloudPath()` と同じ制御点から、雲形を近似する10角形を作る。
 *
 * hitGeometry/visualOutline は point-in-polygon で判定できる形が要る一方、
 * `cloudPath()` の d 文字列 (3次ベジェ+円弧) を厳密にサンプリングするパーサは
 * 現状のスコープに対して過剰。上下の膨らみの頂点と左右の半円キャップの頂点
 * だけを結んだ10角形は、実際の曲線からの誤差が小さい (bump は h の14%、
 * キャップは弦との差が半径の 1-cos45°≈29% 程度) ため、選択枠/当たり判定の
 * 近似としては十分。
 */
export function cloudOutlinePoints(w: number, h: number, offsetX = 0): { x: number; y: number }[] {
  const r = Math.min(h * 0.42, w * 0.22);
  const topY = h * 0.08;
  const botY = h - topY;
  const x = (v: number) => v + offsetX;

  return [
    { x: x(r), y: 0 },
    { x: x(w * 0.42), y: topY },
    { x: x(w * 0.62), y: topY },
    { x: x(w - r), y: 0 },
    { x: x(w), y: h / 2 },
    { x: x(w - r), y: h },
    { x: x(w * 0.62), y: botY },
    { x: x(w * 0.42), y: botY },
    { x: x(r), y: h },
    { x: x(0), y: h / 2 },
  ];
}

/** 2次ベジェ曲線を steps 個の線分に分割した折れ線点列に近似する (端点を両方含む)。 */
function sampleQuadraticBezier(p0: Point, control: Point, p1: Point, steps: number): Point[] {
  const points: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    points.push({
      x: mt * mt * p0.x + 2 * mt * t * control.x + t * t * p1.x,
      y: mt * mt * p0.y + 2 * mt * t * control.y + t * t * p1.y,
    });
  }
  return points;
}

/**
 * `andShapePath()` (AND/NAND の本体、左辺直線+右半円) を近似する polygon。
 * 半円を samples 個の線分で近似する — hitGeometry/visualOutline の用途では
 * 曲線を厳密にパースする必要が無く、point-in-polygon で足りる (§5.2、cloudOutlinePoints
 * と同じ考え方)。
 */
export function andOutlinePoints(w: number, h: number, offsetX = 0, samples = 8): Point[] {
  const r = h / 2;
  const flat = Math.max(0, w - r);
  const cx = flat;
  const cy = r;
  const x = (v: number) => v + offsetX;

  const points: Point[] = [{ x: x(0), y: 0 }, { x: x(flat), y: 0 }];
  for (let i = 1; i < samples; i++) {
    const t = -Math.PI / 2 + (Math.PI * i) / samples;
    points.push({ x: x(cx + r * Math.cos(t)), y: cy + r * Math.sin(t) });
  }
  points.push({ x: x(flat), y: h }, { x: x(0), y: h });
  return points;
}

/**
 * `orShapePath()` (OR/NOR/XOR/XNOR の本体、左辺が凹み右へ尖る) を近似する polygon。
 * 3本の2次ベジェ区間をそれぞれ `stepsPerSegment` 個の線分でサンプリングする。
 */
export function orOutlinePoints(w: number, h: number, offsetX = 0, stepsPerSegment = 5): Point[] {
  const notch = w * 0.22;
  const mid = h / 2;
  const x = (v: number) => v + offsetX;

  const seg1 = sampleQuadraticBezier({ x: x(0), y: 0 }, { x: x(notch), y: mid }, { x: x(0), y: h }, stepsPerSegment);
  const seg2 = sampleQuadraticBezier(
    { x: x(0), y: h },
    { x: x(w * 0.62), y: h },
    { x: x(w), y: mid },
    stepsPerSegment,
  );
  const seg3 = sampleQuadraticBezier(
    { x: x(w), y: mid },
    { x: x(w * 0.62), y: 0 },
    { x: x(0), y: 0 },
    stepsPerSegment,
  );
  // 各区間の終点は次区間の始点と重複するので、繋ぐときに落とす
  return [...seg1, ...seg2.slice(1), ...seg3.slice(1, -1)];
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

// ---------------------------------------------------------------- Routing Geometry v2（GeometryEngine）

/**
 * Side から出射方向の単位ベクトル (PortNormal) を決定する。
 * ポートは常に4辺のいずれかに配置されるため、normalも4方向のみ。
 */
const SIDE_TO_NORMAL: Record<'left' | 'right' | 'top' | 'bottom', PortNormal> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};

/**
 * Routing v2 用のConnectionPin幾何学を計算する。
 *
 * @param anchor シンボルローカル座標のポートアンカー
 * @param style シンボルスタイル（将来の role 別デフォルト用、R2では未使用）
 * @returns normal（出射方向の単位ベクトル）と minimumLead（ポート出射距離）
 *
 * normal は anchor.side から機械的に決定し、minimumLead は RoutingPolicy
 * (routing/policy.ts) の role別値から解決する。明示された anchor.minimumLead
 * はライブラリ／手動定義の値として優先する。
 */
export function computeConnectionPinGeometry(
  anchor: PortAnchor,
): { normal: PortNormal; minimumLead: number } {
  const side = anchor.side as 'left' | 'right' | 'top' | 'bottom';
  const normal = anchor.normal ?? SIDE_TO_NORMAL[side] ?? { x: 0, y: 0 };
  const minimumLead =
    anchor.minimumLead ??
    (anchor.role === 'clock'
      ? DEFAULT_ROUTING_POLICY.minimumLead.clock
      : anchor.role === 'reset'
        ? DEFAULT_ROUTING_POLICY.minimumLead.reset
        : DEFAULT_ROUTING_POLICY.minimumLead.default);
  return { normal, minimumLead };
}

/**
 * シンボルの RoutingKeepout（障害物領域）と Port Corridor（例外領域）を計算する。
 *
 * @param bounds シンボルの矩形（0,0,w,h の形式）
 * @param ports 完全なConnectionPin配列（anchor.at は絶対座標）
 * @param margin 拡張マージン（既定は RoutingPolicy.symbolClearance）
 * @returns keepout（展開された矩形）と corridors（ポートごとのリード出口領域）
 *
 * keepout = bounds を全周 margin で拡張した矩形。
 * corridors = 各ポートについて、anchor.at から normal方向へ minimumLead分だけ
 * 伸ばした幅2px程度の帯（Router v2 が「ここを通る配線だけは keepout 侵入を許可」と見なす）
 */
export function computeRoutingKeepout(
  bounds: Rect,
  ports: ReadonlyArray<ConnectionPin>,
  margin: number = DEFAULT_ROUTING_POLICY.symbolClearance,
): { keepout: Rect; corridors: Rect[] } {
  // keepout = bounds を全周 margin で拡張
  const keepout: Rect = {
    x: bounds.x - margin,
    y: bounds.y - margin,
    w: bounds.w + 2 * margin,
    h: bounds.h + 2 * margin,
  };

  // corridors = 各ポートからのlead-out帯
  const corridorWidth = 2; // 通路の幅（微細な値で十分。Router が strict hit test）
  const corridors: Rect[] = [];

  for (const port of ports) {
    if (!port.normal || !port.minimumLead) continue;

    const { x: nx, y: ny } = port.normal;
    const ax = port.at.x;
    const ay = port.at.y;

    // normal 方向へ minimumLead 分だけ延びた帯を作る（軸ぞろえ矩形のみ）
    let corridor: Rect;
    if (nx !== 0) {
      // 水平方向（left/right）
      const corridorX = nx > 0 ? ax : ax - port.minimumLead;
      corridor = {
        x: corridorX,
        y: ay - corridorWidth / 2,
        w: port.minimumLead,
        h: corridorWidth,
      };
    } else {
      // 垂直方向（top/bottom）
      const corridorY = ny > 0 ? ay : ay - port.minimumLead;
      corridor = {
        x: ax - corridorWidth / 2,
        y: corridorY,
        w: corridorWidth,
        h: port.minimumLead,
      };
    }
    corridors.push(corridor);
  }

  return { keepout, corridors };
}
