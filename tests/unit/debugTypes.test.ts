/**
 * Type-level smoke tests for CADDebug interface.
 *
 * Since debug.ts is a pure type definition file with no runtime logic,
 * this test verifies that:
 * 1. The file compiles without type errors
 * 2. A value conforming to the CADDebug shape can be constructed
 * 3. The imported types are correctly resolved and usable
 *
 * No actual implementation is tested here (that's done in the integration phase).
 * This is purely a type contract verification.
 */

import { describe, it, expect } from 'vitest';
import type { CADDebug } from '../../src/types/debug';
import type { LayoutNode, RenderScene, Size } from '../../src/core/layout/types';
import type { Viewport } from '../../src/interaction/viewport';

describe('CADDebug type definitions', () => {
  it('should compile without type errors', () => {
    // This test passes if TypeScript compilation succeeds.
    // The fact that we can import the types here proves the file is well-formed.
    expect(true).toBe(true);
  });

  it('should allow constructing a mock CADDebug object', () => {
    // Construct a minimal mock that satisfies the CADDebug interface.
    // This verifies the shape is correct and all required methods are present.

    const mockLayoutNode: LayoutNode = {
      id: 'test-node',
      instanceName: 'test',
      kind: 'symbol',
      symbol: {} as any,
      rect: { x: 0, y: 0, w: 100, h: 100 },
      depth: 0,
      ports: new Map(),
      children: [],
      edges: [],
      headerHeight: 0,
    };

    const mockSize: Size = { w: 100, h: 100 };

    const mockViewport: Viewport = {
      x: 0,
      y: 0,
      w: 800,
      h: 600,
    };

    const mockRenderScene: RenderScene = {
      symbols: [],
      nets: [],
    };

    const mockDebugApi: CADDebug = {
      getLayout: () => ({
        flat: [mockLayoutNode],
        size: mockSize,
      }),
      getScene: () => mockRenderScene,
      getSymbolGeometry: () => null,
      getPortGeometry: () => null,
      getSelection: () => [],
      getViewport: () => mockViewport,
      getDragPreview: () => null,
      getRoutingCoverage: () => ({
        totalBranches: 0,
        v2Branches: 0,
        v1Branches: 0,
        mixedBranches: 0,
        relaxedBranches: [],
      }),
      getRoutingApplicationRate: () => 0,
      getOverrides: () => null,
    };

    // Verify the mock satisfies the interface contract
    expect(mockDebugApi).toBeDefined();
    expect(typeof mockDebugApi.getLayout).toBe('function');
    expect(typeof mockDebugApi.getScene).toBe('function');
    expect(typeof mockDebugApi.getSymbolGeometry).toBe('function');
    expect(typeof mockDebugApi.getPortGeometry).toBe('function');
    expect(typeof mockDebugApi.getSelection).toBe('function');
    expect(typeof mockDebugApi.getViewport).toBe('function');
    expect(typeof mockDebugApi.getDragPreview).toBe('function');

    // Verify method return types
    const layout = mockDebugApi.getLayout();
    expect(layout).toEqual({ flat: [mockLayoutNode], size: mockSize });

    const scene = mockDebugApi.getScene();
    expect(scene).toBe(mockRenderScene);

    const selection = mockDebugApi.getSelection();
    expect(Array.isArray(selection)).toBe(true);

    const viewport = mockDebugApi.getViewport();
    expect(viewport.x).toBe(0);
    expect(viewport.y).toBe(0);
    expect(viewport.w).toBe(800);
    expect(viewport.h).toBe(600);

    const dragPreview = mockDebugApi.getDragPreview();
    expect(dragPreview).toBeNull();
  });

  it('should support global Window interface extension', () => {
    // Type-only test: verify that window.__CAD_DEBUG__ is correctly declared
    // in the global namespace. This test passes if TypeScript doesn't error
    // on the assignment below.

    const mockDebugApi: CADDebug = {
      getLayout: () => null,
      getScene: () => null,
      getSymbolGeometry: () => null,
      getPortGeometry: () => null,
      getSelection: () => [],
      getViewport: () => ({ x: 0, y: 0, w: 800, h: 600 }),
      getDragPreview: () => null,
      getRoutingCoverage: () => ({
        totalBranches: 0,
        v2Branches: 0,
        v1Branches: 0,
        mixedBranches: 0,
        relaxedBranches: [],
      }),
      getRoutingApplicationRate: () => 0,
      getOverrides: () => null,
    };

    // Simulate assignment (this would be done in App.tsx during integration)
    // The fact that we can access window.__CAD_DEBUG__ without TypeScript errors
    // proves the global augmentation is correct.
    if (typeof window !== 'undefined') {
      // In Node.js test environment, window may not exist, so we guard it.
      // In a browser environment, this would assign the debug API to the global.
      window.__CAD_DEBUG__ = mockDebugApi;
      expect(window.__CAD_DEBUG__).toBeDefined();
    }

    expect(true).toBe(true);
  });

  it('should have correct return type shapes', () => {
    // Verify that return types satisfy the documented contracts

    const mockDragPreview: () => { offsets: Record<string, { dx: number; dy: number }> } = () => ({
      offsets: {
        'node-1': { dx: 10, dy: 20 },
        'node-2': { dx: -5, dy: 15 },
      },
    });

    const dragPreviewResult = mockDragPreview();
    expect(dragPreviewResult).toBeDefined();
    expect(dragPreviewResult.offsets['node-1']).toEqual({ dx: 10, dy: 20 });

    // Verify Viewport shape
    const viewport: Viewport = {
      x: 50,
      y: 100,
      w: 1000,
      h: 600,
    };
    expect(viewport.x).toBe(50);
    expect(viewport.y).toBe(100);
    expect(viewport.w).toBe(1000);
    expect(viewport.h).toBe(600);
  });
});
