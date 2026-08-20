import { describe, expect, it } from 'vitest';
import { countPortDirectionViolations } from '../../src/core/routing/orthogonal';

describe('router port direction scoring', () => {
  it.each([
    ['right', { x: 1, y: 0 }, { x: 0, y: 0 }, { x: 20, y: 0 }],
    ['left', { x: -1, y: 0 }, { x: 20, y: 0 }, { x: 0, y: 0 }],
    ['down', { x: 0, y: 1 }, { x: 0, y: 0 }, { x: 0, y: 20 }],
    ['up', { x: 0, y: -1 }, { x: 0, y: 20 }, { x: 0, y: 0 }],
  ])('%s source departure follows its normal', (_name, normal, sourceAt, destinationAt) => {
    expect(countPortDirectionViolations(
      [sourceAt, destinationAt],
      { at: sourceAt, normal },
    )).toBe(0);
  });

  it.each([
    ['right', { x: 1, y: 0 }, { x: 0, y: 0 }, { x: 20, y: 0 }],
    ['left', { x: -1, y: 0 }, { x: 20, y: 0 }, { x: 0, y: 0 }],
    ['down', { x: 0, y: 1 }, { x: 0, y: 0 }, { x: 0, y: 20 }],
    ['up', { x: 0, y: -1 }, { x: 0, y: 20 }, { x: 0, y: 0 }],
  ])('%s destination approach follows the destination normal in reverse', (_name, normal, sourceAt, destinationAt) => {
    expect(countPortDirectionViolations(
      [sourceAt, destinationAt],
      undefined,
      { at: destinationAt, normal: { x: -normal.x, y: -normal.y } },
    )).toBe(0);
  });

  it('counts backward departure and backward destination approach', () => {
    expect(countPortDirectionViolations(
      [{ x: 0, y: 0 }, { x: 0, y: 20 }, { x: 20, y: 20 }],
      { at: { x: 0, y: 0 }, normal: { x: 1, y: 0 } },
      { at: { x: 20, y: 20 }, normal: { x: 0, y: 1 } },
    )).toBe(2);
  });
});
