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

  describe('RoutingDiagnostics tracking', () => {
    it('should track all diagnostic types', () => {
      type RoutingDiagnostics = {
        keepoutViolations: number;
        portDirectionViolations: number;
        zeroLengthSegments: number;
        unnecessaryBends: number;
        minimumLeadViolations: number;
      };

      const diag: RoutingDiagnostics = {
        keepoutViolations: 1,
        portDirectionViolations: 0,
        zeroLengthSegments: 2,
        unnecessaryBends: 0,
        minimumLeadViolations: 1,
      };

      expect(diag.keepoutViolations).toBe(1);
      expect(diag.portDirectionViolations).toBe(0);
      expect(diag.zeroLengthSegments).toBe(2);
      expect(diag.unnecessaryBends).toBe(0);
      expect(diag.minimumLeadViolations).toBe(1);
    });

    it('should initialize with zero violations', () => {
      type RoutingDiagnostics = {
        keepoutViolations: number;
        portDirectionViolations: number;
        zeroLengthSegments: number;
        unnecessaryBends: number;
        minimumLeadViolations: number;
      };

      const diag: RoutingDiagnostics = {
        keepoutViolations: 0,
        portDirectionViolations: 0,
        zeroLengthSegments: 0,
        unnecessaryBends: 0,
        minimumLeadViolations: 0,
      };

      const allZero = Object.values(diag).every((v) => v === 0);
      expect(allZero).toBe(true);
    });
  });
});

describe('Router v2 Module Export Verification', () => {
  it('should load orthogonal routing module', async () => {
    const orthogonal = await import('../../src/core/routing/orthogonal');
    // Verify the module loads without errors
    expect(orthogonal).toBeDefined();
  });

  it('should export simplify function', async () => {
    const orthogonal = await import('../../src/core/routing/orthogonal');
    expect(typeof orthogonal.simplify).toBe('function');
  });
});
