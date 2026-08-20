// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { LayoutNode } from '../../src/core/layout/types';
import { useCanvasInteraction } from '../../src/interaction/useCanvasInteraction';

function svg() {
  return {
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, x: 0, y: 0 }),
    focus: vi.fn(),
    setPointerCapture: vi.fn(),
    releasePointerCapture: vi.fn(),
  } as unknown as SVGSVGElement;
}

function pointer(clientX: number, clientY: number, pointerId = 1): React.PointerEvent {
  return {
    clientX,
    clientY,
    pointerId,
    button: 0,
    buttons: 1,
    currentTarget: svg(),
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as React.PointerEvent;
}

function options(flat: readonly LayoutNode[] = []) {
  return {
    profile: undefined,
    contentRect: { x: 0, y: 0, w: 100, h: 100 },
    selectionRects: [],
    undo: vi.fn(),
    redo: vi.fn(),
    clearSelection: vi.fn(),
    flat,
    selection: new Set<string>(),
    onSelectionReplace: vi.fn(),
    onMoveSymbols: vi.fn(),
    onResizeSymbol: vi.fn(),
  };
}

describe('GUI interaction improvements', () => {
  it('Zoom In/OutはViewportだけを変更し、往復できる', () => {
    const base = options();
    const { result } = renderHook(() => useCanvasInteraction(base));
    const initial = result.current.viewport;
    act(() => result.current.zoomIn());
    expect(result.current.viewport.w).toBeLessThan(initial.w);
    act(() => result.current.zoomOut());
    expect(result.current.viewport.w).toBeCloseTo(initial.w);
    expect(base.onMoveSymbols).not.toHaveBeenCalled();
  });

  it('Zoom Area確定後もZoom Area Toolを維持する', () => {
    const base = options();
    const { result } = renderHook(() => useCanvasInteraction(base));
    act(() => result.current.handlers.ref(svg()));
    act(() => result.current.setTool('zoom-area'));
    act(() => result.current.handlers.onPointerDown(pointer(10, 10)));
    act(() => result.current.handlers.onPointerMove(pointer(60, 60)));
    act(() => result.current.handlers.onPointerUp(pointer(60, 60)));
    expect(result.current.tool).toBe('zoom-area');
    expect(result.current.areaPreview).toBeUndefined();
  });

  it('Marqueeは完全に内包したSymbolだけを選択する', () => {
    const nodes = [
      { id: 'inside', rect: { x: 10, y: 10, w: 20, h: 20 }, ports: new Map() },
      { id: 'partial', rect: { x: 60, y: 60, w: 30, h: 30 }, ports: new Map() },
    ] as unknown as LayoutNode[];
    const base = options(nodes);
    const { result } = renderHook(() => useCanvasInteraction(base));
    act(() => result.current.handlers.ref(svg()));
    act(() => result.current.handlers.onPointerDown(pointer(0, 0)));
    act(() => result.current.handlers.onPointerMove(pointer(70, 70)));
    act(() => result.current.handlers.onPointerUp(pointer(70, 70)));
    expect(base.onSelectionReplace).toHaveBeenLastCalledWith(['inside']);
  });

  it('Synthetic Top Module Frame内の空白からMarqueeを開始できる', () => {
    const nodes = [
      {
        id: '$module:top',
        kind: 'module-expanded',
        rect: { x: 0, y: 0, w: 100, h: 100 },
        ports: new Map(),
      },
      { id: 'inside', rect: { x: 20, y: 20, w: 15, h: 15 }, ports: new Map() },
    ] as unknown as LayoutNode[];
    const base = options(nodes);
    const { result } = renderHook(() => useCanvasInteraction(base));
    act(() => result.current.handlers.ref(svg()));
    act(() => result.current.handlers.onPointerDown(pointer(5, 5)));
    act(() => result.current.handlers.onPointerMove(pointer(40, 40)));
    act(() => result.current.handlers.onPointerUp(pointer(40, 40)));
    expect(base.onSelectionReplace).toHaveBeenLastCalledWith(['inside']);
    expect(base.onMoveSymbols).not.toHaveBeenCalled();
  });

  it('無効なHierarchy Dropは階層移動にも通常の座標移動にも化けない', () => {
    const node = { id: 'a', rect: { x: 0, y: 0, w: 20, h: 20 }, ports: new Map() } as unknown as LayoutNode;
    const base = options([node]);
    const onHierarchyDrop = vi.fn();
    const hookOptions = {
      ...base,
      selection: new Set(['a']),
      resolveHierarchyDropTarget: () => ({ targetModuleName: 'child', label: 'u_child : child' }),
      validateHierarchyDrop: () => ({ valid: false, message: 'Cannot move: crossing net' }),
      onHierarchyDrop,
    };
    const { result } = renderHook(() => useCanvasInteraction(hookOptions));
    act(() => result.current.handlers.ref(svg()));
    act(() => result.current.handlers.onPointerDown(pointer(10, 10)));
    act(() => result.current.handlers.onPointerMove(pointer(40, 40)));
    expect(result.current.hierarchyDropPreview).toBeUndefined();
    act(() => result.current.handlers.onPointerUp(pointer(40, 40)));
    expect(onHierarchyDrop).not.toHaveBeenCalled();
    expect(base.onMoveSymbols).not.toHaveBeenCalled();
  });

  it('現在のModule FrameはDrop Targetとして無視し、通常Dragを妨げない', () => {
    const root = {
      id: '$module:top',
      instanceName: 'top',
      moduleName: 'top',
      kind: 'module-expanded',
      depth: 0,
      rect: { x: 0, y: 0, w: 100, h: 100 },
      ports: new Map(),
    } as unknown as LayoutNode;
    const node = { id: 'a', rect: { x: 10, y: 10, w: 20, h: 20 }, ports: new Map() } as unknown as LayoutNode;
    const base = options([root, node]);
    const hookOptions = {
      ...base,
      selection: new Set(['a']),
      validateHierarchyDrop: () => ({ valid: false, message: 'already in top', ignore: true }),
    };
    const { result } = renderHook(() => useCanvasInteraction(hookOptions));
    act(() => result.current.handlers.ref(svg()));
    act(() => result.current.handlers.onPointerDown(pointer(20, 20)));
    act(() => result.current.handlers.onPointerMove(pointer(40, 40)));
    act(() => result.current.handlers.onPointerUp(pointer(40, 40)));
    expect(base.onMoveSymbols).toHaveBeenCalledTimes(1);
  });
});
