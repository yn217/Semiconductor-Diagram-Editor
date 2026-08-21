import { describe, expect, it } from 'vitest';
import { routeOnRoutingGrid, simplifyManhattan } from '../../src/core/routing/routingGrid';

describe('Routing Grid Manhattan router', () => {
  it('Routing Grid上の水平・垂直Edgeだけで経路を作り、連続Segmentを圧縮する', () => {
    const path = routeOnRoutingGrid(
      { x: 10, y: 10 },
      { x: 90, y: 70 },
      [],
      { x: 0, y: 0, w: 100, h: 100 },
      { spacing: 10 },
    );
    expect(path).not.toBeNull();
    expect(path?.[0]).toEqual({ x: 10, y: 10 });
    expect(path?.at(-1)).toEqual({ x: 90, y: 70 });
    for (let i = 1; i < (path?.length ?? 0); i += 1) {
      const a = path![i - 1]!;
      const b = path![i]!;
      expect(a.x === b.x || a.y === b.y).toBe(true);
    }
  });

  it('Symbol Keep-outを避け、迂回経路を返す', () => {
    const path = routeOnRoutingGrid(
      { x: 10, y: 50 },
      { x: 90, y: 50 },
      [{ keepout: { x: 40, y: 30, w: 20, h: 40 } }],
      { x: 0, y: 0, w: 100, h: 100 },
      { spacing: 10 },
    );
    expect(path).not.toBeNull();
    expect(path?.some((point) => point.x >= 40 && point.x <= 60 && point.y >= 30 && point.y <= 70)).toBe(false);
  });

  it('Port escape corridorだけはKeep-out内でも通行を許す', () => {
    const path = routeOnRoutingGrid(
      { x: 10, y: 30 },
      { x: 90, y: 30 },
      [{ keepout: { x: 40, y: 0, w: 20, h: 60 }, corridors: [{ x: 40, y: 25, w: 20, h: 10 }] }],
      { x: 0, y: 0, w: 100, h: 60 },
      { spacing: 10 },
    );
    expect(path).not.toBeNull();
    expect(path?.every((point) => point.y === 30)).toBe(true);
  });

  it('ゼロ長点と同一直線の中間点を圧縮する', () => {
    expect(simplifyManhattan([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }]))
      .toEqual([{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }]);
  });
});
