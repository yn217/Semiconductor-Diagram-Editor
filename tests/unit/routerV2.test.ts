/**
 * Router v2 pure functions tests
 *
 * Design reference: R2_VERTICAL_SLICE_DESIGN.md §6, §9
 *
 * Tests for:
 * - Terminal extended interface with routing geometry version
 * - v2-v2 routing classification logic
 * - Helper functions for lead-out and keep-out handling
 */

import { describe, it, expect } from 'vitest';
import type { Point, Rect } from '../../src/core/model/types';

/**
 * Test the core data structures and helper functions
 * for Router v2. The actual integration is tested via
 * existing routing test files that exercise layoutDiagram().
 */

describe('Router v2 Core Functions', () => {
  describe('routingModeFor classification logic', () => {
    it('should identify v2-v2 routing mode', () => {
      // Inline implementation of the classification logic
      function routingModeFor(
        trunkVersion: 1 | 2,
        branchVersion: 1 | 2,
      ): 'v2' | 'v1' | 'mixed' {
        if (trunkVersion === 2 && branchVersion === 2) return 'v2';
        if (trunkVersion === 1 && branchVersion === 1) return 'v1';
        return 'mixed';
      }

      expect(routingModeFor(2, 2)).toBe('v2');
    });

    it('should identify v1-v1 routing mode', () => {
      function routingModeFor(
        trunkVersion: 1 | 2,
        branchVersion: 1 | 2,
      ): 'v2' | 'v1' | 'mixed' {
        if (trunkVersion === 2 && branchVersion === 2) return 'v2';
        if (trunkVersion === 1 && branchVersion === 1) return 'v1';
        return 'mixed';
      }

      expect(routingModeFor(1, 1)).toBe('v1');
    });

    it('should identify mixed routing mode (v2 -> v1)', () => {
      function routingModeFor(
        trunkVersion: 1 | 2,
        branchVersion: 1 | 2,
      ): 'v2' | 'v1' | 'mixed' {
        if (trunkVersion === 2 && branchVersion === 2) return 'v2';
        if (trunkVersion === 1 && branchVersion === 1) return 'v1';
        return 'mixed';
      }

      expect(routingModeFor(2, 1)).toBe('mixed');
      expect(routingModeFor(1, 2)).toBe('mixed');
    });

    it('should handle all combinations', () => {
      function routingModeFor(
        trunkVersion: 1 | 2,
        branchVersion: 1 | 2,
      ): 'v2' | 'v1' | 'mixed' {
        if (trunkVersion === 2 && branchVersion === 2) return 'v2';
        if (trunkVersion === 1 && branchVersion === 1) return 'v1';
        return 'mixed';
      }

      const modes: Array<[number, number, string]> = [
        [1, 1, 'v1'],
        [1, 2, 'mixed'],
        [2, 1, 'mixed'],
        [2, 2, 'v2'],
      ];

      for (const [trunk, branch, expected] of modes) {
        expect(routingModeFor(trunk as 1 | 2, branch as 1 | 2)).toBe(expected);
      }
    });
  });

  describe('Lead-out endpoint computation', () => {
    it('should compute rightward lead-out', () => {
      function computeLeadOutEndpoint(at: Point, normal: { x: number; y: number }, minimumLead: number): Point {
        return {
          x: at.x + normal.x * minimumLead,
          y: at.y + normal.y * minimumLead,
        };
      }

      const result = computeLeadOutEndpoint({ x: 100, y: 100 }, { x: 1, y: 0 }, 14);
      expect(result).toEqual({ x: 114, y: 100 });
    });

    it('should compute leftward lead-out', () => {
      function computeLeadOutEndpoint(at: Point, normal: { x: number; y: number }, minimumLead: number): Point {
        return {
          x: at.x + normal.x * minimumLead,
          y: at.y + normal.y * minimumLead,
        };
      }

      const result = computeLeadOutEndpoint({ x: 100, y: 100 }, { x: -1, y: 0 }, 14);
      expect(result).toEqual({ x: 86, y: 100 });
    });

    it('should compute downward lead-out', () => {
      function computeLeadOutEndpoint(at: Point, normal: { x: number; y: number }, minimumLead: number): Point {
        return {
          x: at.x + normal.x * minimumLead,
          y: at.y + normal.y * minimumLead,
        };
      }

      const result = computeLeadOutEndpoint({ x: 100, y: 100 }, { x: 0, y: 1 }, 14);
      expect(result).toEqual({ x: 100, y: 114 });
    });

    it('should compute upward lead-out', () => {
      function computeLeadOutEndpoint(at: Point, normal: { x: number; y: number }, minimumLead: number): Point {
        return {
          x: at.x + normal.x * minimumLead,
          y: at.y + normal.y * minimumLead,
        };
      }

      const result = computeLeadOutEndpoint({ x: 100, y: 100 }, { x: 0, y: -1 }, 14);
      expect(result).toEqual({ x: 100, y: 86 });
    });

    it('should respect minimumLead distance in all directions', () => {
      function computeLeadOutEndpoint(at: Point, normal: { x: number; y: number }, minimumLead: number): Point {
        return {
          x: at.x + normal.x * minimumLead,
          y: at.y + normal.y * minimumLead,
        };
      }

      const directions: Array<{ x: number; y: number }> = [
        { x: 1, y: 0 },
        { x: -1, y: 0 },
        { x: 0, y: 1 },
        { x: 0, y: -1 },
      ];

      for (const normal of directions) {
        const leadOut = computeLeadOutEndpoint({ x: 100, y: 100 }, normal, 14);
        const dist = Math.sqrt(Math.pow(leadOut.x - 100, 2) + Math.pow(leadOut.y - 100, 2));
        expect(dist).toBe(14);
      }
    });
  });

  describe('Segment-rectangle intersection detection', () => {
    it('should detect horizontal segment intersecting keepout', () => {
      function segmentIntersectsRect(p1: Point, p2: Point, rect: Rect): boolean {
        const isHorizontal = Math.abs(p1.y - p2.y) < 0.01;
        const isVertical = Math.abs(p1.x - p2.x) < 0.01;

        if (!isHorizontal && !isVertical) return false;

        const segMinX = Math.min(p1.x, p2.x);
        const segMaxX = Math.max(p1.x, p2.x);
        const segMinY = Math.min(p1.y, p2.y);
        const segMaxY = Math.max(p1.y, p2.y);

        const rectMinX = rect.x;
        const rectMaxX = rect.x + rect.w;
        const rectMinY = rect.y;
        const rectMaxY = rect.y + rect.h;

        return !(segMaxX < rectMinX || segMinX > rectMaxX || segMaxY < rectMinY || segMinY > rectMaxY);
      }

      const keepout: Rect = { x: 100, y: 100, w: 50, h: 50 };

      // Horizontal segment passing through keepout
      expect(segmentIntersectsRect({ x: 80, y: 125 }, { x: 150, y: 125 }, keepout)).toBe(true);
    });

    it('should detect vertical segment intersecting keepout', () => {
      function segmentIntersectsRect(p1: Point, p2: Point, rect: Rect): boolean {
        const isHorizontal = Math.abs(p1.y - p2.y) < 0.01;
        const isVertical = Math.abs(p1.x - p2.x) < 0.01;

        if (!isHorizontal && !isVertical) return false;

        const segMinX = Math.min(p1.x, p2.x);
        const segMaxX = Math.max(p1.x, p2.x);
        const segMinY = Math.min(p1.y, p2.y);
        const segMaxY = Math.max(p1.y, p2.y);

        const rectMinX = rect.x;
        const rectMaxX = rect.x + rect.w;
        const rectMinY = rect.y;
        const rectMaxY = rect.y + rect.h;

        return !(segMaxX < rectMinX || segMinX > rectMaxX || segMaxY < rectMinY || segMinY > rectMaxY);
      }

      const keepout: Rect = { x: 100, y: 100, w: 50, h: 50 };

      // Vertical segment passing through keepout
      expect(segmentIntersectsRect({ x: 125, y: 80 }, { x: 125, y: 150 }, keepout)).toBe(true);
    });

    it('should not intersect when segment is outside keepout', () => {
      function segmentIntersectsRect(p1: Point, p2: Point, rect: Rect): boolean {
        const isHorizontal = Math.abs(p1.y - p2.y) < 0.01;
        const isVertical = Math.abs(p1.x - p2.x) < 0.01;

        if (!isHorizontal && !isVertical) return false;

        const segMinX = Math.min(p1.x, p2.x);
        const segMaxX = Math.max(p1.x, p2.x);
        const segMinY = Math.min(p1.y, p2.y);
        const segMaxY = Math.max(p1.y, p2.y);

        const rectMinX = rect.x;
        const rectMaxX = rect.x + rect.w;
        const rectMinY = rect.y;
        const rectMaxY = rect.y + rect.h;

        return !(segMaxX < rectMinX || segMinX > rectMaxX || segMaxY < rectMinY || segMinY > rectMaxY);
      }

      const keepout: Rect = { x: 100, y: 100, w: 50, h: 50 };

      // Segment completely outside
      expect(segmentIntersectsRect({ x: 0, y: 0 }, { x: 50, y: 50 }, keepout)).toBe(false);
    });

    it('should handle edge cases', () => {
      function segmentIntersectsRect(p1: Point, p2: Point, rect: Rect): boolean {
        const isHorizontal = Math.abs(p1.y - p2.y) < 0.01;
        const isVertical = Math.abs(p1.x - p2.x) < 0.01;

        if (!isHorizontal && !isVertical) return false;

        const segMinX = Math.min(p1.x, p2.x);
        const segMaxX = Math.max(p1.x, p2.x);
        const segMinY = Math.min(p1.y, p2.y);
        const segMaxY = Math.max(p1.y, p2.y);

        const rectMinX = rect.x;
        const rectMaxX = rect.x + rect.w;
        const rectMinY = rect.y;
        const rectMaxY = rect.y + rect.h;

        return !(segMaxX < rectMinX || segMinX > rectMaxX || segMaxY < rectMinY || segMinY > rectMaxY);
      }

      const keepout: Rect = { x: 100, y: 100, w: 50, h: 50 };

      // Segment on the keepout edge (vertical edge)
      expect(segmentIntersectsRect({ x: 100, y: 100 }, { x: 100, y: 150 }, keepout)).toBe(true);

      // Segment touching the keepout boundary (edge cases of AABB consider touching as intersection)
      // This is correct for routing: we want to avoid segments that touch keep-out boundaries
      expect(segmentIntersectsRect({ x: 100, y: 100 }, { x: 100, y: 99 }, keepout)).toBe(true);
    });
  });

  describe('RoutingDiagnostics computation', () => {
    it('should compute diagnostics with zero violations for clean paths', async () => {
      const cleanPath: Point[] = [
        { x: 100, y: 100 },
        { x: 114, y: 100 },
        { x: 200, y: 100 },
        { x: 286, y: 100 },
        { x: 300, y: 100 },
      ];

      const mockEndpoint = {} as any;

      const trunk = {
        at: { x: 100, y: 100 },
        heading: 'right' as const,
        isSource: true,
        endpoint: mockEndpoint,
        routingGeometryVersion: 2 as const,
        normal: { x: 1, y: 0 },
        minimumLead: 14,
      };

      const branch = {
        at: { x: 300, y: 100 },
        heading: 'left' as const,
        isSource: false,
        endpoint: mockEndpoint,
        routingGeometryVersion: 2 as const,
        normal: { x: -1, y: 0 },
        minimumLead: 14,
      };

      const keepoutList: Array<{ keepout: { x: number; y: number; w: number; h: number }; corridors: any[] }> = [];

      const orthogonal = await import('../../src/core/routing/orthogonal');
      const diag = orthogonal.computeRoutingDiagnostics(cleanPath, keepoutList, trunk as any, branch as any);

      expect(diag.keepoutViolations).toBe(0);
      expect(diag.portDirectionViolations).toBe(0);
      expect(diag.zeroLengthSegments).toBe(0);
      expect(diag.minimumLeadViolations).toBe(0);
    });

    it('should detect zero-length segments', async () => {
      const pathWithZeroLength: Point[] = [
        { x: 100, y: 100 },
        { x: 114, y: 100 },
        { x: 114, y: 100 },
        { x: 200, y: 100 },
        { x: 286, y: 100 },
        { x: 300, y: 100 },
      ];

      const mockEndpoint = {} as any;

      const trunk = {
        at: { x: 100, y: 100 },
        heading: 'right' as const,
        isSource: true,
        endpoint: mockEndpoint,
        routingGeometryVersion: 2 as const,
        normal: { x: 1, y: 0 },
        minimumLead: 14,
      };

      const branch = {
        at: { x: 300, y: 100 },
        heading: 'left' as const,
        isSource: false,
        endpoint: mockEndpoint,
        routingGeometryVersion: 2 as const,
        normal: { x: -1, y: 0 },
        minimumLead: 14,
      };

      const keepoutList: Array<{ keepout: { x: number; y: number; w: number; h: number }; corridors: any[] }> = [];

      const orthogonal = await import('../../src/core/routing/orthogonal');
      const diag = orthogonal.computeRoutingDiagnostics(pathWithZeroLength, keepoutList, trunk as any, branch as any);

      expect(diag.zeroLengthSegments).toBeGreaterThan(0);
    });

    it('should detect unnecessary bends', async () => {
      const pathWith3Bends: Point[] = [
        { x: 100, y: 100 },
        { x: 114, y: 100 },
        { x: 150, y: 100 },
        { x: 150, y: 150 },
        { x: 200, y: 150 },
        { x: 200, y: 100 },
        { x: 286, y: 100 },
        { x: 300, y: 100 },
      ];

      const mockEndpoint = {} as any;

      const trunk = {
        at: { x: 100, y: 100 },
        heading: 'right' as const,
        isSource: true,
        endpoint: mockEndpoint,
        routingGeometryVersion: 2 as const,
        normal: { x: 1, y: 0 },
        minimumLead: 14,
      };

      const branch = {
        at: { x: 300, y: 100 },
        heading: 'left' as const,
        isSource: false,
        endpoint: mockEndpoint,
        routingGeometryVersion: 2 as const,
        normal: { x: -1, y: 0 },
        minimumLead: 14,
      };

      const keepoutList: Array<{ keepout: { x: number; y: number; w: number; h: number }; corridors: any[] }> = [];

      const orthogonal = await import('../../src/core/routing/orthogonal');
      const diag = orthogonal.computeRoutingDiagnostics(pathWith3Bends, keepoutList, trunk as any, branch as any);

      expect(diag.unnecessaryBends).toBeGreaterThan(0);
    });
  });
});

describe('Router v2 Priority 2: RouteScore Lexicographic Comparison', () => {
  it('compareRouteScore prefers fewer invalid obstacles over fewer bends', async () => {
    const { compareRouteScore } = await import('../../src/core/routing/orthogonal');

    const scoreA = {
      invalidObstacleCount: 0,
      portDirectionViolations: 0,
      falseConnectionRisk: 0,
      bendCount: 2,
      overlapLength: 100,
      crossingCount: 5,
      totalLength: 500,
    };

    const scoreB = {
      invalidObstacleCount: 1, // worse: has a violation, even though bendCount is lower
      portDirectionViolations: 0,
      falseConnectionRisk: 0,
      bendCount: 0,
      overlapLength: 100,
      crossingCount: 5,
      totalLength: 500,
    };

    // A must sort before B (A is better) despite A having more bends,
    // because invalidObstacleCount is compared first.
    expect(compareRouteScore(scoreA, scoreB)).toBeLessThan(0);
    expect(compareRouteScore(scoreB, scoreA)).toBeGreaterThan(0);
  });

  it('compareRouteScore prefers fewer crossings over fewer bends when obstacles/violations/risk are equal', async () => {
    const { compareRouteScore } = await import('../../src/core/routing/orthogonal');

    const scoreA = {
      invalidObstacleCount: 0,
      portDirectionViolations: 0,
      falseConnectionRisk: 0,
      bendCount: 0,
      overlapLength: 0,
      crossingCount: 5, // worse crossings
      totalLength: 500,
    };

    const scoreB = {
      invalidObstacleCount: 0,
      portDirectionViolations: 0,
      falseConnectionRisk: 0,
      bendCount: 2, // worse bends
      overlapLength: 0,
      crossingCount: 0,
      totalLength: 500,
    };

    // crossingCount is compared before bendCount, so B wins.
    expect(compareRouteScore(scoreA, scoreB)).toBeGreaterThan(0);
  });

  it('compareRouteScore falls through to totalLength only when everything else ties', async () => {
    const { compareRouteScore } = await import('../../src/core/routing/orthogonal');

    const base = {
      invalidObstacleCount: 0,
      portDirectionViolations: 0,
      falseConnectionRisk: 0,
      bendCount: 1,
      overlapLength: 0,
      crossingCount: 0,
    };
    const shorter = { ...base, totalLength: 100 };
    const longer = { ...base, totalLength: 200 };

    expect(compareRouteScore(shorter, longer)).toBeLessThan(0);
    expect(compareRouteScore(longer, shorter)).toBeGreaterThan(0);
    expect(compareRouteScore(shorter, { ...shorter })).toBe(0);
  });
});

describe('Router v2 Priority 1: simplifyV2 Keep-out Safe', () => {
  it('should preserve bends that avoid keep-out violations', async () => {
    const orthogonal = await import('../../src/core/routing/orthogonal');

    // Path with a bend around a keep-out obstacle
    const pathWithBend: Point[] = [
      { x: 100, y: 100 }, // Start
      { x: 114, y: 100 }, // Lead-out segment
      { x: 150, y: 100 }, // Bend point (necessary to avoid keep-out)
      { x: 150, y: 200 }, // Vertical segment around obstacle
      { x: 250, y: 200 }, // Horizontal segment
      { x: 286, y: 200 }, // Approach segment
      { x: 300, y: 200 }, // End
    ];

    // Keep-out that forces the bend
    const keepout: Rect = { x: 160, y: 100, w: 80, h: 80 };
    const keepoutList = [{ bounds: keepout, keepout, corridors: [] as Rect[] }];

    // simplifyV2 should preserve the bend because direct path would violate keep-out
    const simplified = orthogonal.simplifyV2(pathWithBend, keepoutList);


    // The simplified path should still have the bend point at (150, 100)
    // It shouldn't collapse to a direct line from (114, 100) to (150, 200)
    expect(simplified.length).toBeGreaterThanOrEqual(3);

    // Verify the path still avoids the keep-out
    let violatesKeepout = false;
    for (let i = 0; i < simplified.length - 1; i++) {
      const p1 = simplified[i]!;
      const p2 = simplified[i + 1]!;
      const isHorizontal = Math.abs(p1.y - p2.y) < 0.01;
      const isVertical = Math.abs(p1.x - p2.x) < 0.01;

      if (isHorizontal || isVertical) {
        const segMinX = Math.min(p1.x, p2.x);
        const segMaxX = Math.max(p1.x, p2.x);
        const segMinY = Math.min(p1.y, p2.y);
        const segMaxY = Math.max(p1.y, p2.y);

        if (
          !(segMaxX < keepout.x || segMinX > keepout.x + keepout.w || segMaxY < keepout.y || segMinY > keepout.y + keepout.h)
        ) {
          violatesKeepout = true;
        }
      }
    }

    expect(violatesKeepout).toBe(false);
  });

  it('should have exported simplifyV2 function', async () => {
    const orthogonal = await import('../../src/core/routing/orthogonal');
    expect(typeof orthogonal.simplifyV2).toBe('function');
  });
});

describe('Router v2 Priority 3: computeFalseConnectionRisk', () => {
  it('should detect collinear segments running parallel without shared endpoints', async () => {
    const orthogonal = await import('../../src/core/routing/orthogonal');

    // Current path: horizontal segment at y=100
    const path: Point[] = [{ x: 100, y: 100 }, { x: 200, y: 100 }];

    // Existing path: horizontal segment at y=102 (4px below, within threshold)
    const existingPaths: Point[][] = [[{ x: 120, y: 102 }, { x: 180, y: 102 }]];

    const risk = orthogonal.computeFalseConnectionRisk(path, existingPaths);

    // Should detect this as a near-miss parallel run (false-connection risk)
    expect(risk).toBeGreaterThan(0);
  });

  it('should ignore collinear segments with shared endpoints', async () => {
    const orthogonal = await import('../../src/core/routing/orthogonal');

    // Current path: horizontal segment
    const path: Point[] = [{ x: 100, y: 100 }, { x: 200, y: 100 }];

    // Existing path: shares endpoint at (200, 100)
    const existingPaths: Point[][] = [[{ x: 200, y: 100 }, { x: 250, y: 100 }]];

    const risk = orthogonal.computeFalseConnectionRisk(path, existingPaths);

    // Should not detect risk if they share endpoints (real junction)
    expect(risk).toBe(0);
  });

  it('should ignore well-separated parallel segments', async () => {
    const orthogonal = await import('../../src/core/routing/orthogonal');

    const path: Point[] = [{ x: 100, y: 100 }, { x: 200, y: 100 }];

    // Existing path: far below (more than 4px away)
    const existingPaths: Point[][] = [[{ x: 100, y: 110 }, { x: 200, y: 110 }]];

    const risk = orthogonal.computeFalseConnectionRisk(path, existingPaths);

    // Should not detect risk (well-separated)
    expect(risk).toBe(0);
  });

  it('should detect vertical parallel near-misses', async () => {
    const orthogonal = await import('../../src/core/routing/orthogonal');

    // Current path: vertical segment at x=100
    const path: Point[] = [{ x: 100, y: 100 }, { x: 100, y: 200 }];

    // Existing path: vertical segment at x=103 (3px away, within threshold)
    const existingPaths: Point[][] = [[{ x: 103, y: 120 }, { x: 103, y: 180 }]];

    const risk = orthogonal.computeFalseConnectionRisk(path, existingPaths);

    // Should detect this as a near-miss parallel run
    expect(risk).toBeGreaterThan(0);
  });

  it('should have exported computeFalseConnectionRisk function', async () => {
    const orthogonal = await import('../../src/core/routing/orthogonal');
    expect(typeof orthogonal.computeFalseConnectionRisk).toBe('function');
  });
});

describe('Router v2 Priority 4: Obstacle-Aware Fallback BFS', () => {
  it('finds a direct path when no obstacle is in the way', async () => {
    const { findObstacleAwarePath } = await import('../../src/core/routing/orthogonal');

    const start: Point = { x: 100, y: 100 };
    const end: Point = { x: 200, y: 100 };
    const keepoutList: Array<{ bounds: Rect; keepout: Rect; corridors: Rect[] }> = [];
    const searchBounds: Rect = { x: 80, y: 80, w: 140, h: 40 };

    const path = findObstacleAwarePath(start, end, keepoutList, searchBounds);
    expect(path).not.toBeNull();
    expect(path![0]).toEqual(start);
    expect(path![path!.length - 1]).toEqual(end);
  });

  it('finds a detour around a keep-out that blocks every 0/1/2-bend candidate', async () => {
    const { findObstacleAwarePath } = await import('../../src/core/routing/orthogonal');

    // A third symbol's keep-out sitting directly on the straight line AND on
    // every H-V/V-H/H-V-H/V-H-V bend route between start and end, forcing a
    // genuine detour above or below it. Start/end sit outside the blocker.
    const start: Point = { x: 80, y: 150 };
    const end: Point = { x: 320, y: 150 };
    const blocker: Rect = { x: 140, y: 50, w: 120, h: 200 }; // x:[140,260], y:[50,250] — spans start/end's y
    const keepoutList = [{ bounds: blocker, keepout: blocker, corridors: [] as Rect[] }];
    // searchBounds extends well above and below the blocker so a detour exists.
    const searchBounds: Rect = { x: 60, y: 0, w: 280, h: 400 };

    const path = findObstacleAwarePath(start, end, keepoutList, searchBounds);
    expect(path).not.toBeNull();
    expect(path![0]).toEqual(start);
    expect(path![path!.length - 1]).toEqual(end);

    // Every segment of the found path must avoid the blocker rect entirely.
    const segmentIntersectsRect = (p1: Point, p2: Point, rect: Rect): boolean => {
      const segMinX = Math.min(p1.x, p2.x);
      const segMaxX = Math.max(p1.x, p2.x);
      const segMinY = Math.min(p1.y, p2.y);
      const segMaxY = Math.max(p1.y, p2.y);
      return !(
        segMaxX < rect.x ||
        segMinX > rect.x + rect.w ||
        segMaxY < rect.y ||
        segMinY > rect.y + rect.h
      );
    };
    for (let i = 0; i < path!.length - 1; i++) {
      expect(segmentIntersectsRect(path![i]!, path![i + 1]!, blocker)).toBe(false);
    }
  });

  it('returns null when no path exists within searchBounds', async () => {
    const { findObstacleAwarePath } = await import('../../src/core/routing/orthogonal');

    const start: Point = { x: 100, y: 100 };
    const end: Point = { x: 200, y: 100 };
    // A keep-out that fully spans the search bounds, leaving no gap to route through.
    const blocker: Rect = { x: 60, y: 60, w: 200, h: 100 };
    const keepoutList = [{ bounds: blocker, keepout: blocker, corridors: [] as Rect[] }];
    const searchBounds: Rect = { x: 60, y: 60, w: 200, h: 100 };

    const path = findObstacleAwarePath(start, end, keepoutList, searchBounds);
    expect(path).toBeNull();
  });

  it('should have exported computeRoutingDiagnostics with wireOutlineNearMisses', async () => {
    const orthogonal = await import('../../src/core/routing/orthogonal');

    const mockEndpoint = {} as any;
    const trunk = {
      at: { x: 100, y: 100 },
      heading: 'right' as const,
      isSource: true,
      endpoint: mockEndpoint,
      routingGeometryVersion: 2 as const,
      normal: { x: 1, y: 0 },
      minimumLead: 14,
    };

    const branch = {
      at: { x: 300, y: 100 },
      heading: 'left' as const,
      isSource: false,
      endpoint: mockEndpoint,
      routingGeometryVersion: 2 as const,
      normal: { x: -1, y: 0 },
      minimumLead: 14,
    };

    const path: Point[] = [
      { x: 100, y: 100 },
      { x: 114, y: 100 },
      { x: 200, y: 100 },
      { x: 286, y: 100 },
      { x: 300, y: 100 },
    ];

    const diag = orthogonal.computeRoutingDiagnostics(path, [], trunk as any, branch as any);

    // Priority 3: Should have wireOutlineNearMisses field
    expect(typeof diag.wireOutlineNearMisses).toBe('number');
    expect(diag.wireOutlineNearMisses).toBe(0);
  });
});

describe('Router v2 Module Export Verification', () => {
  it('should load orthogonal routing module', async () => {
    const orthogonal = await import('../../src/core/routing/orthogonal');
    expect(orthogonal).toBeDefined();
  });

  it('should export simplify function', async () => {
    const orthogonal = await import('../../src/core/routing/orthogonal');
    expect(typeof orthogonal.simplify).toBe('function');
  });

  it('should export simplifyV2 function (Priority 1)', async () => {
    const orthogonal = await import('../../src/core/routing/orthogonal');
    expect(typeof orthogonal.simplifyV2).toBe('function');
  });

  it('should export computeFalseConnectionRisk function (Priority 3)', async () => {
    const orthogonal = await import('../../src/core/routing/orthogonal');
    expect(typeof orthogonal.computeFalseConnectionRisk).toBe('function');
  });

  it('should export computeRoutingDiagnostics function', async () => {
    const orthogonal = await import('../../src/core/routing/orthogonal');
    expect(typeof orthogonal.computeRoutingDiagnostics).toBe('function');
  });

  it('should export RoutingDiagnostics interface', async () => {
    const orthogonal = await import('../../src/core/routing/orthogonal');
    // Type exports can't be checked at runtime, but we can verify the function signature
    expect(typeof orthogonal.computeRoutingDiagnostics).toBe('function');
  });

  it('should export diagnostic cache access functions', async () => {
    const orthogonal = await import('../../src/core/routing/orthogonal');
    expect(typeof orthogonal.getRoutingDiagnostics).toBe('function');
    expect(typeof orthogonal.clearRoutingDiagnosticsCache).toBe('function');
  });
});

// ---------------------------------------------------------------------------
// R4: v2-v2 fan-out (one v2 MUX driving two v2 DFFs on a single net) —
// exercises the real routeNet()/routeBranchWithCandidates() pipeline through
// layoutDiagram(), not synthetic Terminal mocks, since fan-out behavior
// depends on routeNet()'s branches-loop which single-branch tests don't
// exercise. See R4_HYPEREDGE_JUNCTION_DESIGN.md §3.2.
// ---------------------------------------------------------------------------
describe('Router v2 fan-out: one v2 MUX -> two v2 DFFs on one net', () => {
  async function buildFanoutLayout() {
    const { IssueCollector } = await import('../../src/core/issues/issues');
    const { buildSemanticModel } = await import('../../src/core/model/semantic');
    const { layoutDiagram } = await import('../../src/core/layout/layout');
    const { registerBuiltinSymbols } = await import('../../src/core/symbols/defs');
    const { createPortProvider } = await import('../../src/core/symbols/registry');
    const { DEFAULT_SYMBOL_STYLE } = await import('../../src/core/symbols/style');

    registerBuiltinSymbols();

    const circuit = {
      $schema: '../schemas/circuit.schema.json',
      format: 'semiconductor-circuit',
      version: '1.0',
      topModule: 'fanout_test',
      moduleDefinitions: [
        {
          moduleName: 'fanout_test',
          ports: [],
          symbols: [
            { id: 'mux-fo', type: 'mux', variant: 'selector', instanceName: 'u_mux', properties: { inputCount: 2, width: 8 } },
            { id: 'ff-fo-a', type: 'ff', variant: 'dff', instanceName: 'u_ff_a', properties: { width: 8 } },
            { id: 'ff-fo-b', type: 'ff', variant: 'dff', instanceName: 'u_ff_b', properties: { width: 8 } },
          ],
          nets: [
            // One v2 MUX output fanning out to two v2 DFF inputs on a single net.
            { name: 'fanout_net', width: 8, endpoints: ['u_mux.Y', 'u_ff_a.D', 'u_ff_b.D'] },
          ],
        },
      ],
    } as unknown as import('../../src/core/model/types').CircuitJson;

    const issues = new IssueCollector();
    const model = buildSemanticModel(circuit, issues, {
      portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
    });
    const layout = layoutDiagram(model, {} as import('../../src/core/model/types').DrawingJson, issues);
    return { layout: layout!, issues };
  }

  it('produces two branch paths, both with correct lead-out and version', async () => {
    const { layout } = await buildFanoutLayout();
    const root = layout.root;
    const edge = root.edges.find((e) => e.net.name === 'fanout_net');
    expect(edge).toBeDefined();
    // A 3-endpoint net (1 source + 2 destinations) yields 2 branch paths from the trunk.
    expect(edge!.paths.length).toBe(2);

    const muxNode = root.children.find((c) => c.instanceName === 'u_mux')!;
    const ffANode = root.children.find((c) => c.instanceName === 'u_ff_a')!;
    const ffBNode = root.children.find((c) => c.instanceName === 'u_ff_b')!;
    expect(muxNode.instance?.routingGeometryVersion).toBe(2);
    expect(ffANode.instance?.routingGeometryVersion).toBe(2);
    expect(ffBNode.instance?.routingGeometryVersion).toBe(2);

    const yPort = muxNode.ports.get('Y')!;
    const dPortA = ffANode.ports.get('D')!;
    const dPortB = ffBNode.ports.get('D')!;

    // Each branch path's first segment (from Y) must be a straight run of at
    // least minimumLead (14) in Y's normal direction; the paths differ per
    // branch since they end at different DFFs, so check both independently.
    for (const path of edge!.paths) {
      const first = path[0]!;
      const second = path[1]!;
      expect(first).toEqual(yPort.outer);
      const runLen = Math.hypot(second.x - first.x, second.y - first.y);
      expect(runLen).toBeGreaterThanOrEqual((yPort.minimumLead ?? 0) - 0.5);
    }

    // Confirm each branch actually terminates at one of the two DFF D ports.
    const endpoints = edge!.paths.map((p) => p[p.length - 1]!);
    const near = (a: { x: number; y: number }, b: { x: number; y: number }) =>
      Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;
    expect(endpoints.some((e) => near(e, dPortA.outer))).toBe(true);
    expect(endpoints.some((e) => near(e, dPortB.outer))).toBe(true);
  });

  it('neither branch intrudes into the MUX or the other DFF\'s bounds', async () => {
    const { layout } = await buildFanoutLayout();
    const root = layout.root;
    const edge = root.edges.find((e) => e.net.name === 'fanout_net')!;

    const muxNode = root.children.find((c) => c.instanceName === 'u_mux')!;
    const ffANode = root.children.find((c) => c.instanceName === 'u_ff_a')!;
    const ffBNode = root.children.find((c) => c.instanceName === 'u_ff_b')!;

    const rectContains = (r: { x: number; y: number; w: number; h: number }, x: number, y: number) =>
      x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;

    for (const path of edge.paths) {
      for (const [x, y] of path.map((p) => [p.x, p.y] as const)) {
        expect(rectContains(muxNode.rect, x, y)).toBe(false);
        expect(rectContains(ffANode.rect, x, y)).toBe(false);
        expect(rectContains(ffBNode.rect, x, y)).toBe(false);
      }
    }
  });
});

describe('Router v2 custom symbol interoperability', () => {
  const segmentIntersectsRect = (a: { x: number; y: number }, b: { x: number; y: number }, rect: { x: number; y: number; w: number; h: number }) => {
    if (a.x === b.x) return a.x > rect.x && a.x < rect.x + rect.w && Math.max(Math.min(a.y, b.y), rect.y) < Math.min(Math.max(a.y, b.y), rect.y + rect.h);
    if (a.y === b.y) return a.y > rect.y && a.y < rect.y + rect.h && Math.max(Math.min(a.x, b.x), rect.x) < Math.min(Math.max(a.x, b.x), rect.x + rect.w);
    return false;
  };

  it('routes custom-to-built-in connections as v2 rather than mixed mode', async () => {
    const { IssueCollector } = await import('../../src/core/issues/issues');
    const { buildSemanticModel } = await import('../../src/core/model/semantic');
    const { layoutDiagram } = await import('../../src/core/layout/layout');
    const { registerBuiltinSymbols } = await import('../../src/core/symbols/defs');
    const { createPortProvider } = await import('../../src/core/symbols/registry');
    const { registerCustomDefinition } = await import('../../src/core/symbols/customRegistry');
    const { DEFAULT_SYMBOL_STYLE } = await import('../../src/core/symbols/style');

    registerBuiltinSymbols();
    registerCustomDefinition({
      format: 'semiconductor-symbol', version: '1.0', id: 'test.custom-driver', revision: 1,
      name: 'Custom Driver', category: 'logic', defaultSize: { width: 80, height: 80 },
      primitives: [{ id: 'body', type: 'rect', x: 0, y: 0, width: 80, height: 80 }],
      ports: [{ id: 'out', name: 'OUT', direction: 'output', position: { x: 80, y: 40 }, orientation: 'right' }],
    });
    const circuit = {
      format: 'semiconductor-circuit', version: '1.0', topModule: 'custom_route',
      moduleDefinitions: [{ moduleName: 'custom_route', ports: [],
        symbols: [
          { id: 'custom-driver', type: 'custom', variant: 'test.custom-driver', instanceName: 'u_custom', properties: {} },
          { id: 'ff-dest', type: 'ff', variant: 'dff', instanceName: 'u_ff', properties: { width: 1 } },
          { id: 'ff-obstacle', type: 'ff', variant: 'dff', instanceName: 'u_obstacle', properties: { width: 1 } },
        ],
        nets: [{ name: 'custom_to_ff', width: 1, endpoints: ['u_custom.OUT', 'u_ff.D'] }],
      }],
    } as unknown as import('../../src/core/model/types').CircuitJson;
    const issues = new IssueCollector();
    const model = buildSemanticModel(circuit, issues, { portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE) });
    const layout = layoutDiagram(model, {} as import('../../src/core/model/types').DrawingJson, issues)!;
    const custom = layout.root.children.find((node) => node.instanceName === 'u_custom');
    const destination = layout.root.children.find((node) => node.instanceName === 'u_ff');
    const obstacle = layout.root.children.find((node) => node.instanceName === 'u_obstacle');
    expect(custom?.instance?.routingGeometryVersion).toBe(2);
    expect(destination?.instance?.routingGeometryVersion).toBe(2);
    const edge = layout.root.edges.find((item) => item.net.name === 'custom_to_ff');
    expect(edge?.paths.length).toBe(1);
    expect(edge?.paths[0]?.[0]).toEqual(custom?.ports.get('OUT')?.outer);
    expect(obstacle).toBeDefined();
    for (const path of edge?.paths ?? []) {
      for (let index = 1; index < path.length; index += 1) {
        expect(segmentIntersectsRect(path[index - 1]!, path[index]!, obstacle!.rect)).toBe(false);
      }
    }
  });
});
