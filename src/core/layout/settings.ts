/**
 * DrawingJson から配置に必要な数値を取り出す。
 *
 * 単位は pt を既定とし、内部の論理単位と 1:1 で扱う (仕様書 §7.1)。
 * px も 1:1、% は与えられた基準値に対する割合として解く。
 */

import type { DrawingAnnotationJson, DrawingAssetJson, DrawingGroupJson, DrawingJson, DrawingNetLabelJson, DrawingShapeJson, DrawingStackJson, DrawingStructuredBlockJson, DrawingSharedBusJson, EdgeMeasures, GuideJson, Measure, Point, SignalVisibility } from '../model/types';

export interface Edges {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ModuleFrameStyle {
  stroke: string;
  strokeWidth: number;
  fill: string;
}

export interface LayoutSettings {
  grid: number;
  snap: boolean;
  placementGrid: number;
  routingGrid: number;
  view: { showGrid: boolean; snapToGrid: boolean; showGuides: boolean; snapToGuides: boolean; showRulers: boolean };
  guides: GuideJson[];
  background: string;

  /** Module の内側余白。Header 下から測る (§5.1, §7.3)。 */
  contentPadding: Edges;
  /** 溢れたときの挙動 (§7.3)。 */
  overflow: 'expand-container' | 'reflow' | 'report-conflict';
  headerHeight: number;
  showModuleName: boolean;
  showInstanceName: boolean;
  /** 深さごとの枠スタイル。足りなければ末尾を使い回す。 */
  depthStyles: ModuleFrameStyle[];

  /** Module Port の表示 (§4.4)。 */
  portPresentation: 'inset-tab' | 'edge' | 'external';
  /** Tab の外形。depth が枠からの食い込み量。 */
  portMarker: { width: number; depth: number };
  /** 枠との隙間。inset-tab の既定は 0 (密着)。 */
  portGap: number;
  portLabels: { show: boolean; position: 'inside' | 'outside'; distance: number; orientation: 'auto' | 'horizontal' | 'vertical' };
  portPitch: number;
  /** Manual Module self-port anchors keyed by `${moduleName}.${portName}`. */
  portPlacements: Record<string, Point>;
  symbolRotations: Record<string, number>;
  netLabels: Record<string, DrawingNetLabelJson[]>;
  annotations: DrawingAnnotationJson[];
  assets: DrawingAssetJson[];
  sharedBuses: DrawingSharedBusJson[];
  shapes: DrawingShapeJson[];
  structuredBlocks: DrawingStructuredBlockJson[];
  groups: DrawingGroupJson[];
  stacks: DrawingStackJson[];

  /** 配置の間隔。 */
  spacing: { node: number; layer: number; edge: number };

  manualCoordinates: boolean;
  routing: { style: 'orthogonal' | 'direct'; mode: 'auto' | 'manual'; avoidSymbols: boolean; crossingMeansConnection: boolean };
  junctions: { show: boolean; shape: 'circle' | 'square'; diameter: number };

  /** role → 表示レベル (§10)。 */
  signalVisibility: Record<string, SignalVisibility>;
}

const DEFAULT_PADDING: Edges = { top: 48, right: 40, bottom: 40, left: 40 };

export function resolveLayoutSettings(drawing: DrawingJson | undefined): LayoutSettings {
  const d = drawing ?? {};
  const module = d.module ?? {};
  const ports = d.modulePorts ?? {};
  const layout = (d.layout ?? {}) as Record<string, unknown>;
  const spacing = (layout['spacing'] ?? {}) as Record<string, unknown>;
  const routing = (layout['routing'] ?? {}) as Record<string, unknown>;

  return {
    grid: pickNumber(d.canvas?.grid, 10),
    snap: d.canvas?.snap !== false,
    placementGrid: pickNumber(d.canvas?.placementGrid, pickNumber(d.canvas?.grid, 10)),
    routingGrid: pickNumber(d.canvas?.routingGrid, 5),
    view: {
      showGrid: d.view?.showGrid !== false,
      snapToGrid: d.view?.snapToGrid ?? d.canvas?.snap !== false,
      showGuides: d.view?.showGuides !== false,
      snapToGuides: d.view?.snapToGuides !== false,
      showRulers: d.view?.showRulers === true,
    },
    guides: Array.isArray(d.guides)
      ? d.guides.filter((guide): guide is GuideJson => !!guide && (guide.orientation === 'horizontal' || guide.orientation === 'vertical') && typeof guide.id === 'string' && Number.isFinite(guide.position))
      : [],
    background: pickString(d.canvas?.background, '#FFFFFF'),
    manualCoordinates: layout['mode'] === 'manual',

    contentPadding: resolveEdges(module.contentPadding, DEFAULT_PADDING),
    overflow:
      module.overflow === 'reflow' || module.overflow === 'report-conflict'
        ? module.overflow
        : 'expand-container',
    headerHeight: pickNumber((module as Record<string, unknown>)['headerHeight'], 24),
    showModuleName: module.labels?.showModuleName !== false,
    showInstanceName: module.labels?.showInstanceName !== false,
    depthStyles: resolveDepthStyles((module as Record<string, unknown>)['depthStyles']),

    portPresentation:
      ports.presentation === 'edge' || ports.presentation === 'external'
        ? ports.presentation
        : 'inset-tab',
    portMarker: {
      width: pickNumber(ports.marker?.width, 10),
      depth: pickNumber(ports.marker?.depth, 8),
    },
    // flush は「隙間0で密着」の意味。受け入れ条件に明記されている
    portGap: ports.attachment?.mode === 'gap' ? pickNumber(ports.attachment?.gap, 0) : 0,
    portLabels: {
      show: ports.labels?.show !== false,
      position: ports.labels?.position === 'outside' ? 'outside' : 'inside',
      distance: pickNumber(ports.labels?.distance, 48),
      orientation: ports.labels?.orientation === 'vertical' || ports.labels?.orientation === 'horizontal' ? ports.labels.orientation : 'auto',
    },
    portPitch: pickNumber((ports as Record<string, unknown>)['pitch'], 20),
    portPlacements: Object.fromEntries(
      (d.portPlacements ?? []).filter((placement) => typeof placement.portRef === 'string' && Number.isFinite(placement.anchor?.x) && Number.isFinite(placement.anchor?.y)).map((placement) => [placement.portRef, { ...placement.anchor }]),
    ),
    symbolRotations: Object.fromEntries(
      (d.symbolPlacements ?? []).filter((placement) => typeof placement.id === 'string' && Number.isFinite(placement.geometry?.rotation)).map((placement) => [placement.instanceId ?? placement.id, normalizeRotation(placement.geometry.rotation!)]),
    ),
    netLabels: groupNetLabels(d.netLabels),
    annotations: d.labels ?? [],
    assets: d.assets ?? [],
    sharedBuses: d.sharedBuses ?? [],
    shapes: d.shapes ?? [],
    structuredBlocks: d.structuredBlocks ?? [],
    groups: d.groups ?? [],
    stacks: d.stacks ?? [],

    spacing: {
      node: pickNumber(spacing['node'], 48),
      layer: pickNumber(spacing['layer'], 64),
      edge: pickNumber(spacing['edge'], 12),
    },

    routing: {
      style: d.layout?.routing?.style === 'direct' ? 'direct' : 'orthogonal',
      mode: routing['mode'] === 'manual' ? 'manual' : 'auto',
      avoidSymbols: d.layout?.routing?.avoidSymbols !== false,
      // 仕様書 §7.4: 交差だけでは接続を意味しない
      crossingMeansConnection: d.layout?.routing?.crossingMeansConnection === true,
    },
    junctions: {
      show: d.junctions?.show !== false,
      shape: d.junctions?.shape === 'square' ? 'square' : 'circle',
      diameter: pickNumber(d.junctions?.diameter, 6),
    },

    signalVisibility: { ...(d.signalVisibility ?? {}) },
  };
}

function groupNetLabels(labels: DrawingNetLabelJson[] | undefined): Record<string, DrawingNetLabelJson[]> {
  const out: Record<string, DrawingNetLabelJson[]> = {};
  for (const label of labels ?? []) {
    if (!label || typeof label.id !== 'string' || typeof label.netId !== 'string') continue;
    (out[label.netId] ??= []).push(label);
  }
  return out;
}

function normalizeRotation(value: number): number {
  const normalized = ((Math.round(value / 90) * 90) % 360 + 360) % 360;
  return normalized;
}

/**
 * role に対する表示レベル。未指定の role は full。
 * hidden でも論理接続は保持され、Validation は継続する (仕様書 §10)。
 */
export function visibilityOf(
  settings: LayoutSettings,
  role: string | undefined,
): SignalVisibility {
  if (!role) return settings.signalVisibility['data'] ?? 'full';
  return settings.signalVisibility[role] ?? 'full';
}

function resolveEdges(e: EdgeMeasures | undefined, fallback: Edges): Edges {
  return {
    top: resolveMeasure(e?.top, fallback.top),
    right: resolveMeasure(e?.right, fallback.right),
    bottom: resolveMeasure(e?.bottom, fallback.bottom),
    left: resolveMeasure(e?.left, fallback.left),
  };
}

/**
 * Measure を数値へ。
 * `auto` は呼び出し側が決めた既定値を使う。`%` は reference に対する割合。
 */
export function resolveMeasure(m: Measure | undefined, fallback: number, reference?: number): number {
  if (!m || m.mode === 'auto') return clamp(m, fallback);
  const v = m.value ?? fallback;
  if (m.unit === '%') return clamp(m, reference === undefined ? fallback : (reference * v) / 100);
  // pt / px はどちらも論理単位と 1:1 で扱う
  return clamp(m, v);
}

function clamp(m: Measure | undefined, v: number): number {
  let out = v;
  if (m?.minimum !== undefined) out = Math.max(out, m.minimum);
  if (m?.maximum !== undefined) out = Math.min(out, m.maximum);
  return out;
}

const FALLBACK_DEPTH_STYLES: ModuleFrameStyle[] = [
  { stroke: '#1f2937', strokeWidth: 2.0, fill: '#ffffff' },
  { stroke: '#334155', strokeWidth: 1.6, fill: '#fbfdff' },
  { stroke: '#475569', strokeWidth: 1.3, fill: '#f6f9fc' },
  { stroke: '#64748b', strokeWidth: 1.1, fill: '#f2f6fa' },
];

function resolveDepthStyles(v: unknown): ModuleFrameStyle[] {
  if (!Array.isArray(v) || v.length === 0) return FALLBACK_DEPTH_STYLES;
  return v.map((s, i) => {
    const o = (s ?? {}) as Record<string, unknown>;
    const base = FALLBACK_DEPTH_STYLES[Math.min(i, FALLBACK_DEPTH_STYLES.length - 1)]!;
    return {
      stroke: pickString(o['stroke'], base.stroke),
      strokeWidth: pickNumber(o['strokeWidth'], base.strokeWidth),
      fill: pickString(o['fill'], base.fill),
    };
  });
}

/** 深さに対応する枠スタイル。定義を超えた深さは末尾を使い回す (§5.1)。 */
export function frameStyleFor(settings: LayoutSettings, depth: number): ModuleFrameStyle {
  const list = settings.depthStyles;
  return list[Math.min(depth, list.length - 1)]!;
}

function pickNumber(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function pickString(v: unknown, fallback: string): string {
  return typeof v === 'string' && v !== '' ? v : fallback;
}
