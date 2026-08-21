import { describe, expect, it } from 'vitest';
import { bendCount, detourRatio, parallelSegmentDistance, pointOnRectBoundary, segmentIntersectsRect, segmentsIntersect } from '../../src/core/quality/geometryMetrics';
import { lintDiagramLayout, lintSchematic } from '../../src/core/quality/schematicLint';
import type { DiagramLayout } from '../../src/core/layout/types';

describe('schematic geometry lint', () => {
  it('detects AABB and segment intersections deterministically', () => {
    expect(segmentIntersectsRect({ from: { x: 0, y: 5 }, to: { x: 20, y: 5 } }, { x: 8, y: 0, w: 4, h: 10 })).toBe(true);
    expect(segmentsIntersect({ from: { x: 0, y: 5 }, to: { x: 10, y: 5 } }, { from: { x: 5, y: 0 }, to: { x: 5, y: 10 } })).toBe(true);
  });
  it('calculates bends and detour ratio', () => {
    expect(bendCount([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }])).toBe(1);
    expect(detourRatio([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }])).toBe(1);
  });
  it('requires Module Port anchors to lie on the frame boundary', () => {
    const frame = { x: 10, y: 10, w: 100, h: 60 };
    expect(pointOnRectBoundary({ x: 110, y: 40 }, frame)).toBe(true);
    expect(pointOnRectBoundary({ x: 60, y: 40 }, frame)).toBe(false);
    const result = lintSchematic({ symbols: [], ports: [{ id: 'rdata', anchor: { x: 60, y: 40 }, ownerModuleBounds: frame }], nets: [] });
    expect(result[0]?.ruleId).toBe('PORT-BOUNDARY-001');
  });
  it('detects insufficient parallel wire spacing', () => {
    expect(parallelSegmentDistance({ from: { x: 0, y: 0 }, to: { x: 20, y: 0 } }, { from: { x: 5, y: 4 }, to: { x: 15, y: 4 } })).toBe(4);
    const result = lintSchematic({ symbols: [], nets: [
      { id: 'a', paths: [[{ x: 0, y: 0 }, { x: 20, y: 0 }]] },
      { id: 'b', paths: [[{ x: 5, y: 4 }, { x: 15, y: 4 }]] },
    ] });
    expect(result.some((d) => d.ruleId === 'ROUTE-013')).toBe(true);
  });
  it('reports a route that passes too close to a non-endpoint port', () => {
    const result = lintSchematic({
      symbols: [],
      ports: [
        { id: 'u_source.OUT', anchor: { x: 0, y: 0 } },
        { id: 'u_foreign.IN', anchor: { x: 20, y: 6 } },
      ],
      nets: [{ id: 'data', endpointPortIds: ['u_source.OUT'], paths: [[{ x: 0, y: 0 }, { x: 40, y: 0 }]] }],
    });
    const diagnostic = result.find((item) => item.ruleId === 'ROUTE-014');
    expect(diagnostic?.severity).toBe('WARNING');
    expect(diagnostic?.evidence).toMatchObject({ portId: 'u_foreign.IN', recommended: 12 });
  });
  it('reports wire/label collisions while allowing the label owner symbol', () => {
    const result = lintSchematic({
      symbols: [{ id: 'u_a', bounds: { x: 0, y: 0, w: 20, h: 20 } }, { id: 'u_b', bounds: { x: 40, y: 0, w: 20, h: 20 } }],
      labels: [{ id: 'u_a.OUT.label', ownerSymbolId: 'u_a', bounds: { x: 22, y: 4, w: 30, h: 12 } }],
      nets: [{ id: 'n', paths: [[{ x: 20, y: 10 }, { x: 60, y: 10 }]] }],
    });
    expect(result.some((item) => item.ruleId === 'LABEL-003')).toBe(true);
    expect(result.some((item) => item.ruleId === 'LABEL-002' && item.targetId === 'u_a.OUT.label')).toBe(true);
  });
  it('reports overlap, crossing, short geometry and detour rules', () => {
    const result = lintSchematic({
      symbols: [{ id: 'u_a', bounds: { x: 8, y: 8, w: 10, h: 10 } }, { id: 'u_b', bounds: { x: 12, y: 12, w: 10, h: 10 } }],
      nets: [{ id: 'n1', paths: [[{ x: 0, y: 13 }, { x: 30, y: 13 }]] }, { id: 'n2', paths: [[{ x: 20, y: 0 }, { x: 20, y: 30 }]] }],
    });
    expect(result.some((d) => d.ruleId === 'PLACE-001')).toBe(true);
    expect(result.some((d) => d.ruleId === 'ROUTE-001')).toBe(true);
    expect(result.some((d) => d.ruleId === 'ROUTE-008')).toBe(true);
  });
  it('can lint the existing DiagramLayout representation without mutating it', () => {
    const layout = { root: { id: 'root', kind: 'module-expanded', rect: { x: 0, y: 0, w: 100, h: 80 }, ports: new Map(), edges: [], children: [], depth: 0, instanceName: 'top', symbol: {} as never, headerHeight: 20 }, size: { w: 100, h: 80 }, flat: [] };
    expect(lintDiagramLayout(layout as unknown as DiagramLayout)).toEqual([]);
  });
});
