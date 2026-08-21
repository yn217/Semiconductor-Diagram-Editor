/**
 * DebugOverlay component tests.
 *
 * GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.6 (PR-1 受入れ条件):
 * 「debug overlayがvisualOutline、hitGeometry、selectionBounds、keepoutを別色で表示する」
 *
 * `RenderScene` を直接手組みして与え、DebugOverlay が独自計算をせずそのまま
 * SVG へ描画することを確認する (R7 の「RenderScene の消費者に徹する」原則)。
 */

/// <reference types="vitest" />
// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { DebugOverlay } from '../../src/render/DebugOverlay';
import type { RenderScene, SymbolGeometry } from '../../src/core/layout/types';

afterEach(() => {
  cleanup();
});

function baseSymbol(overrides: Partial<SymbolGeometry> = {}): SymbolGeometry {
  return {
    id: 'sym-1',
    bounds: { x: 0, y: 0, w: 32, h: 128 },
    fixedSize: false,
    ports: [],
    routingGeometryVersion: 1,
    ...overrides,
  };
}

describe('DebugOverlay', () => {
  it('scene が null なら何も描かない', () => {
    const { container } = render(
      <svg>
        <DebugOverlay scene={null} />
      </svg>,
    );
    expect(container.querySelector('.debug-overlay')).toBeNull();
  });

  it('symbols が空なら何も描かない', () => {
    const scene: RenderScene = { symbols: [], nets: [] };
    const { container } = render(
      <svg>
        <DebugOverlay scene={scene} />
      </svg>,
    );
    expect(container.querySelector('.debug-overlay')).toBeNull();
  });

  it('visualOutline (polygon) を緑で描く', () => {
    const scene: RenderScene = {
      symbols: [
        baseSymbol({
          visualOutline: [
            { kind: 'polygon', points: [{ x: 0, y: 0 }, { x: 32, y: 16 }, { x: 32, y: 112 }, { x: 0, y: 128 }] },
          ],
        }),
      ],
      nets: [],
    };
    const { container } = render(
      <svg>
        <DebugOverlay scene={scene} />
      </svg>,
    );
    const poly = container.querySelector('polygon');
    expect(poly).not.toBeNull();
    expect(poly!.getAttribute('stroke')).toBe('#2f9e44');
    expect(poly!.getAttribute('points')).toBe('0,0 32,16 32,112 0,128');
  });

  it('hitGeometry (rect) を橙で描く', () => {
    const scene: RenderScene = {
      symbols: [baseSymbol({ hitGeometry: [{ kind: 'rect', rect: { x: 8, y: 0, w: 16, h: 72 } }] })],
      nets: [],
    };
    const { container } = render(
      <svg>
        <DebugOverlay scene={scene} />
      </svg>,
    );
    const rects = Array.from(container.querySelectorAll('rect'));
    const hitRect = rects.find((r) => r.getAttribute('stroke') === '#f08c00');
    expect(hitRect).toBeDefined();
    expect(hitRect!.getAttribute('x')).toBe('8');
    expect(hitRect!.getAttribute('width')).toBe('16');
  });

  it('selectionBounds を紫破線で描く', () => {
    const scene: RenderScene = {
      symbols: [baseSymbol({ selectionBounds: { x: -2, y: -2, w: 36, h: 132 } })],
      nets: [],
    };
    const { container } = render(
      <svg>
        <DebugOverlay scene={scene} />
      </svg>,
    );
    const rects = Array.from(container.querySelectorAll('rect'));
    const selRect = rects.find((r) => r.getAttribute('stroke') === '#9c36b5');
    expect(selRect).toBeDefined();
    expect(selRect!.getAttribute('stroke-dasharray')).toBe('2 2');
  });

  it('routingKeepoutはv2 symbolだけに描く (既存挙動を維持)', () => {
    const scene: RenderScene = {
      symbols: [
        baseSymbol({ id: 'v1-sym', routingGeometryVersion: 1, routingKeepout: { x: -4, y: -4, w: 40, h: 136 } }),
        baseSymbol({ id: 'v2-sym', routingGeometryVersion: 2, routingKeepout: { x: -4, y: -4, w: 40, h: 136 } }),
      ],
      nets: [],
    };
    const { container } = render(
      <svg>
        <DebugOverlay scene={scene} />
      </svg>,
    );
    const keepoutRects = container.querySelectorAll('.debug-overlay__keepout');
    // v1 symbol の routingKeepout はそもそも symbolGeometryOf() が付与しないが、
    // ここでは overlay 側のフィルタ (v2Symbolsだけ) も独立して確認する
    expect(keepoutRects.length).toBe(1);
  });

  it('visualOutline/hitGeometry/selectionBounds/keepoutが同時にあっても4色とも出る', () => {
    const scene: RenderScene = {
      symbols: [
        baseSymbol({
          routingGeometryVersion: 2,
          visualOutline: [{ kind: 'rect', rect: { x: 0, y: 0, w: 32, h: 128 } }],
          hitGeometry: [{ kind: 'rect', rect: { x: 8, y: 0, w: 16, h: 128 } }],
          selectionBounds: { x: -2, y: -2, w: 36, h: 132 },
          routingKeepout: { x: -4, y: -4, w: 40, h: 136 },
        }),
      ],
      nets: [],
    };
    const { container } = render(
      <svg>
        <DebugOverlay scene={scene} />
      </svg>,
    );
    const strokes = new Set(
      Array.from(container.querySelectorAll('[stroke]')).map((el) => el.getAttribute('stroke')),
    );
    expect(strokes).toEqual(new Set(['#2f9e44', '#f08c00', '#9c36b5', '#e8590c']));
  });
});
