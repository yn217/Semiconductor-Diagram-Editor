/**
 * layout.json (指示B §7) の型と、既存パイプラインへの合流経路。
 *
 * layout.json の個別 position/size は「制約」ではなく確定値だが、
 * 既存の `applyConstraints` (constraints.ts) が食う `ConstraintJson[]` へ
 * `strength:'required'` かつ最高 priority の `position`/`size` 制約として
 * コンパイルすることで、新しい適用ロジックを書かずに済む。
 * 指示B §5.4 の優先順位表「layout.jsonの個別Override > Stylesheet」は、
 * これを @constraint 由来の制約より後ろ (=強い) に置くことで満たす。
 */

import type { ConstraintJson, DrawingNetLabelJson, GuideJson, Point } from '../model/types';

export interface LayoutMeasure2D {
  x: number;
  y: number;
  unit?: 'pt' | 'px';
}

export interface LayoutSize2D {
  width: number;
  height: number;
  unit?: 'pt' | 'px';
}

export interface LayoutModuleEntry {
  position?: LayoutMeasure2D;
  size?: LayoutSize2D;
  presentation?: 'collapsed' | 'expanded' | 'expanded-depth' | 'inline' | 'blackbox';
}

export interface LayoutSymbolEntry {
  position?: LayoutMeasure2D;
  size?: LayoutSize2D;
}

export interface LayoutJunctionEntry {
  position: LayoutMeasure2D;
}

export interface LayoutNetEntry {
  routeMode?: 'auto' | 'manual-with-auto-endpoints' | 'manual';
  waypoints?: Point[];
}

export interface LayoutJson {
  format?: string;
  version?: string;
  id?: string;
  modules?: Record<string, LayoutModuleEntry>;
  symbols?: Record<string, LayoutSymbolEntry>;
  junctions?: Record<string, LayoutJunctionEntry>;
  nets?: Record<string, LayoutNetEntry>;
  /** Module boundary Port anchors, keyed by `moduleName.portName`. */
  portPlacements?: Record<string, LayoutMeasure2D>;
  /** Presentation-only net labels whose anchors are persisted with the v2 layout. */
  netLabels?: DrawingNetLabelJson[];
  extensions?: Record<string, unknown>;
  /** GUI表示補助。回路論理とは分離してlayout.jsonへ保存する。 */
  view?: Record<string, unknown>;
  guides?: GuideJson[];
}

export function layoutPortPlacements(layout: LayoutJson): Record<string, { x: number; y: number }> {
  const out: Record<string, { x: number; y: number }> = {};
  for (const [portRef, position] of Object.entries(layout.portPlacements ?? {})) {
    if (Number.isFinite(position.x) && Number.isFinite(position.y)) {
      out[portRef] = { x: position.x, y: position.y };
    }
  }
  return out;
}

export function layoutNetLabels(layout: LayoutJson): DrawingNetLabelJson[] {
  return (layout.netLabels ?? []).filter((label) =>
    typeof label?.id === 'string' && typeof label.netId === 'string'
  ).map((label) => ({ ...label, ...(label.anchor ? { anchor: { ...label.anchor } } : {}) }));
}

/** layout.json 由来の制約が使う priority。@constraint (通常 0 前後) より必ず強くする。 */
const LAYOUT_OVERRIDE_PRIORITY = 100000;

/**
 * modules/symbols の position/size を `position`/`size` 型 ConstraintJson へ変換する。
 * `applyConstraints` の呼び出し順で最後 (= 最優先) に置くこと。
 */
export function compileLayoutConstraints(layout: LayoutJson): ConstraintJson[] {
  const out: ConstraintJson[] = [];

  for (const [id, entry] of Object.entries(layout.modules ?? {})) {
    if (entry.position) {
      out.push(positionConstraint(`layout-module-position-${id}`, id, entry.position));
    }
    if (entry.size) {
      out.push(sizeConstraint(`layout-module-size-${id}`, id, entry.size));
    }
  }

  for (const [id, entry] of Object.entries(layout.symbols ?? {})) {
    if (entry.position) {
      out.push(positionConstraint(`layout-symbol-position-${id}`, id, entry.position));
    }
    if (entry.size) {
      out.push(sizeConstraint(`layout-symbol-size-${id}`, id, entry.size));
    }
  }

  return out;
}

function positionConstraint(id: string, entityId: string, m: LayoutMeasure2D): ConstraintJson {
  return {
    id,
    type: 'position',
    entities: [entityId],
    strength: 'required',
    priority: LAYOUT_OVERRIDE_PRIORITY,
    at: { x: m.x, y: m.y },
  };
}

function sizeConstraint(id: string, entityId: string, s: LayoutSize2D): ConstraintJson {
  return {
    id,
    type: 'size',
    entities: [entityId],
    strength: 'required',
    priority: LAYOUT_OVERRIDE_PRIORITY,
    size: { mode: 'absolute', width: s.width, height: s.height },
    aspectRatio: { mode: 'ignore' },
  };
}

/**
 * Net の手動 Waypoint。route-via 制約と同じ仕組み (Semantic Model の
 * NetModel.waypoints へ直接反映) で使うためのマップとして返す。
 * layout.json の nets はこちらが最終的に勝つ (route-via より後に適用すること)。
 */
export function layoutNetWaypoints(layout: LayoutJson): Map<string, Point[]> {
  const out = new Map<string, Point[]>();
  for (const [name, entry] of Object.entries(layout.nets ?? {})) {
    if (entry.waypoints && entry.waypoints.length > 0) out.set(name, entry.waypoints.map((p) => ({ ...p })));
  }
  return out;
}

/** Module の Presentation 上書き (expanded/collapsed 等)。App 側の presentationOverrides と同じ形。 */
export function layoutModulePresentation(layout: LayoutJson): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, entry] of Object.entries(layout.modules ?? {})) {
    if (entry.presentation) out[id] = entry.presentation;
  }
  return out;
}

/**
 * Junction の手動位置は、既存パイプラインでは Junction が配線確定後にしか
 * 得られない (route-via/waypoints から導出される) ため、position 制約としては
 * 表現できない。ここでは値を保持するだけに留め、実際の反映は将来
 * ルーティングエンジン側の対応が必要になった時点で行う (既知の制限として報告する)。
 */
export function layoutJunctionPositions(layout: LayoutJson): Map<string, Point> {
  const out = new Map<string, Point>();
  for (const [id, entry] of Object.entries(layout.junctions ?? {})) {
    out.set(id, { x: entry.position.x, y: entry.position.y });
  }
  return out;
}
