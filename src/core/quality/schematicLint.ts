import type { Point, Rect } from '../model/types';
import type { DiagramLayout } from '../layout/types';
import { bendCount, detourRatio, expandRect, gridError, parallelSegmentDistance, pathLength, pointOnRectBoundary, rectsOverlap, segmentIntersectsRect, segmentsIntersect } from './geometryMetrics';
import { DEFAULT_ROUTING_POLICY } from '../routing/policy';

export type LintSeverity = 'ERROR' | 'WARNING' | 'INFO';
export interface LintDiagnostic { ruleId: string; severity: LintSeverity; targetId?: string; message: string; evidence?: Record<string, unknown>; }
export interface LintSymbol { id: string; bounds: Rect; clearance?: number; }
export interface LintLabel { id: string; bounds: Rect; ownerSymbolId?: string; }
export interface LintPort { id: string; anchor: Point; ownerSymbolId?: string; ownerModuleId?: string; ownerModuleBounds?: Rect; }
export interface LintNet { id: string; paths: readonly (readonly Point[])[]; source?: Point; target?: Point; allowedSymbolIds?: readonly string[]; endpointPortIds?: readonly string[]; junctions?: readonly Point[]; }
export interface SchematicLintInput { symbols: readonly LintSymbol[]; labels?: readonly LintLabel[]; ports?: readonly LintPort[]; nets: readonly LintNet[]; grid?: number; minSymbolSpacing?: number; }

export function lintSchematic(input: SchematicLintInput): LintDiagnostic[] {
  const diagnostics: LintDiagnostic[] = [];
  const labels = input.labels ?? [];
  for (const port of input.ports ?? []) if (port.ownerModuleBounds && !pointOnRectBoundary(port.anchor, port.ownerModuleBounds)) diagnostics.push({ ruleId: 'PORT-BOUNDARY-001', severity: 'ERROR', targetId: port.id, message: `Port ${port.id} is not on its Module boundary.` });
  for (let i = 0; i < input.symbols.length; i++) for (let j = i + 1; j < input.symbols.length; j++) {
    const a = input.symbols[i]!; const b = input.symbols[j]!;
    if (rectsOverlap(a.bounds, b.bounds, false)) diagnostics.push({ ruleId: 'PLACE-001', severity: 'ERROR', targetId: a.id, message: `Symbol ${a.id} overlaps ${b.id}.` });
    const clearance = input.minSymbolSpacing ?? Math.max(a.clearance ?? 0, b.clearance ?? 0);
    if (clearance > 0 && rectsOverlap(expandRect(a.bounds, clearance), b.bounds, false)) diagnostics.push({ ruleId: 'PLACE-002', severity: 'WARNING', targetId: a.id, message: `Symbol ${a.id} is too close to ${b.id}.`, evidence: { clearance } });
  }
  for (const label of labels) for (const symbol of input.symbols) if (label.ownerSymbolId !== symbol.id && rectsOverlap(label.bounds, symbol.bounds, false)) diagnostics.push({ ruleId: 'LABEL-002', severity: 'ERROR', targetId: label.id, message: `Label ${label.id} overlaps ${symbol.id}.` });
  const segments = input.nets.flatMap((net) => net.paths.flatMap((path) => path.slice(1).map((to, i) => ({ netId: net.id, segment: { from: path[i]!, to } }))));
  for (const item of segments) {
    if (pathLength([item.segment.from, item.segment.to]) === 0) diagnostics.push({ ruleId: 'ROUTE-006', severity: 'ERROR', targetId: item.netId, message: 'Net contains a zero-length segment.' });
    for (const symbol of input.symbols) if (!input.nets.find((net) => net.id === item.netId)?.allowedSymbolIds?.includes(symbol.id) && segmentIntersectsRect(item.segment, symbol.bounds)) diagnostics.push({ ruleId: 'ROUTE-008', severity: 'ERROR', targetId: item.netId, message: `Net intersects symbol ${symbol.id}.` });
    const net = input.nets.find((candidate) => candidate.id === item.netId);
    const endpointPortIds = new Set(net?.endpointPortIds ?? []);
    for (const port of input.ports ?? []) {
      if (endpointPortIds.has(port.id)) continue;
      const distance = pointToSegmentDistance(port.anchor, item.segment);
      if (distance < DEFAULT_ROUTING_POLICY.foreignPortClearance) {
        diagnostics.push({
          ruleId: 'ROUTE-014',
          severity: 'WARNING',
          targetId: item.netId,
          message: `Net passes within ${distance.toFixed(2)} of foreign port ${port.id}.`,
          evidence: { portId: port.id, distance, recommended: DEFAULT_ROUTING_POLICY.foreignPortClearance },
        });
      }
    }
    for (const label of labels) {
      if (segmentIntersectsRect(item.segment, label.bounds)) diagnostics.push({ ruleId: 'LABEL-003', severity: 'WARNING', targetId: item.netId, message: `Net intersects label ${label.id}.` });
    }
    if (input.grid && (gridError(item.segment.from.x, input.grid) > 0.01 || gridError(item.segment.from.y, input.grid) > 0.01)) diagnostics.push({ ruleId: 'PLACE-004', severity: 'WARNING', targetId: item.netId, message: 'Net segment is not aligned to the routing grid.' });
  }
  for (let i = 0; i < segments.length; i++) for (let j = i + 1; j < segments.length; j++) {
    const a = segments[i]!; const b = segments[j]!;
    const junctions = input.nets.find((net) => net.id === a.netId)?.junctions ?? [];
    const sharesJunction = junctions.some((junction) => pointOnSegment(junction, a.segment) && pointOnSegment(junction, b.segment));
    if (a.netId !== b.netId && segmentsIntersect(a.segment, b.segment) && !sharesJunction) diagnostics.push({ ruleId: 'ROUTE-001', severity: 'WARNING', targetId: a.netId, message: `Net ${a.netId} crosses ${b.netId} without an explicit junction.` });
    if (a.netId !== b.netId) {
      const gap = parallelSegmentDistance(a.segment, b.segment);
      if (gap !== undefined && gap < DEFAULT_ROUTING_POLICY.parallelSpacing) diagnostics.push({ ruleId: 'ROUTE-013', severity: 'WARNING', targetId: a.netId, message: `Parallel nets are too close (${gap.toFixed(2)}).`, evidence: { distance: gap, recommended: DEFAULT_ROUTING_POLICY.parallelSpacing } });
    }
  }
  for (const net of input.nets) for (const path of net.paths) {
    const bends = bendCount(path); const ratio = detourRatio(path);
    if (bends > DEFAULT_ROUTING_POLICY.maxPreferredBends) diagnostics.push({ ruleId: 'ROUTE-003', severity: 'WARNING', targetId: net.id, message: `Net has ${bends} bends.`, evidence: { bends, preferredMaximum: DEFAULT_ROUTING_POLICY.maxPreferredBends } });
    if (ratio > 2) diagnostics.push({ ruleId: 'ROUTE-004', severity: 'WARNING', targetId: net.id, message: `Net detour ratio is ${ratio.toFixed(2)}.`, evidence: { detourRatio: ratio } });
  }
  return diagnostics;
}

function pointToSegmentDistance(point: Point, segment: { from: Point; to: Point }): number {
  const dx = segment.to.x - segment.from.x;
  const dy = segment.to.y - segment.from.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(point.x - segment.from.x, point.y - segment.from.y);
  const t = Math.max(0, Math.min(1, ((point.x - segment.from.x) * dx + (point.y - segment.from.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (segment.from.x + t * dx), point.y - (segment.from.y + t * dy));
}

function pointOnSegment(point: Point, segment: { from: Point; to: Point }): boolean {
  const cross = (segment.to.x - segment.from.x) * (point.y - segment.from.y) - (segment.to.y - segment.from.y) * (point.x - segment.from.x);
  if (Math.abs(cross) > 0.01) return false;
  return point.x >= Math.min(segment.from.x, segment.to.x) - 0.01 && point.x <= Math.max(segment.from.x, segment.to.x) + 0.01 && point.y >= Math.min(segment.from.y, segment.to.y) - 0.01 && point.y <= Math.max(segment.from.y, segment.to.y) + 0.01;
}

/** 現在のRenderer入力から、編集内容を変更せずにPhase 1 lintを実行する。 */
export function lintDiagramLayout(layout: DiagramLayout, options: Pick<SchematicLintInput, 'grid' | 'minSymbolSpacing'> = {}): LintDiagnostic[] {
  const symbols: LintSymbol[] = [];
  const labels: LintLabel[] = [];
  const ports: LintPort[] = [];
  const nets: LintNet[] = [];
  const portLabels: LintLabel[] = [];
  for (const node of layout.flat) {
    if (node.kind !== 'module-expanded') symbols.push({ id: node.id, bounds: node.rect, clearance: 8 });
    for (const placement of node.ports.values()) {
      ports.push({ id: `${node.id}.${placement.port.name}`, anchor: placement.outer, ownerSymbolId: node.kind === 'symbol' ? node.id : undefined, ownerModuleId: node.kind === 'module-expanded' ? node.id : undefined, ownerModuleBounds: node.kind === 'module-expanded' ? node.rect : undefined });
      const labelWidth = Math.max(24, placement.port.name.length * 7 + 8);
      const labelHeight = 14;
      const { x, y } = placement.outer;
      const labelBounds = placement.side === 'left'
        ? { x: x - labelWidth - 4, y: y - labelHeight / 2, w: labelWidth, h: labelHeight }
        : placement.side === 'right'
          ? { x: x + 4, y: y - labelHeight / 2, w: labelWidth, h: labelHeight }
          : placement.side === 'top'
            ? { x: x - labelWidth / 2, y: y - labelHeight - 4, w: labelWidth, h: labelHeight }
            : { x: x - labelWidth / 2, y: y + 4, w: labelWidth, h: labelHeight };
      portLabels.push({ id: `${node.id}.${placement.port.name}.label`, bounds: labelBounds, ownerSymbolId: node.kind === 'symbol' ? node.id : undefined });
    }
    for (const edge of node.edges) {
      const allowedSymbolIds = edge.net.endpoints.flatMap(({ target }) => target.kind === 'symbol-port' || target.kind === 'unvalidated' ? [target.symbol.id] : [node.id]);
      const junctions = [...edge.junctions.map((junction) => junction.at), ...edge.net.junctions.flatMap((junction) => typeof junction.x === 'number' && typeof junction.y === 'number' ? [{ x: junction.x, y: junction.y }] : [])];
      const endpointPortIds = edge.net.endpoints.map(({ target }) => {
        if (target.kind === 'symbol-port') return `${target.symbol.id}.${target.port}`;
        if (target.kind === 'unvalidated') return `${target.symbol.id}.${target.portName}`;
        return `${node.id}.${target.port.name}`;
      });
      for (const path of edge.paths) nets.push({ id: `${node.id}.${edge.net.name}`, paths: [path], allowedSymbolIds, endpointPortIds, junctions });
    }
  }
  return lintSchematic({ symbols, labels: [...labels, ...portLabels], ports, nets, ...options });
}
