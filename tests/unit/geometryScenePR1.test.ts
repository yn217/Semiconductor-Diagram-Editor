/**
 * GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.2 (PR-1): 必須Golden対象 (MUX、DFF、DFFE、
 * 2FF Synchronizer、ICG、Logic Cloud) は `SymbolDef.geometry()` を実装し、矩形
 * フォールバックを使わないことを確かめる。
 */

import { describe, expect, it } from 'vitest';

import { instantiate } from '../../src/core/symbols/registry';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';

registerBuiltinSymbols();

function isFullBoundsRectFallback(
  shapes: { kind: string }[] | undefined,
  size: { w: number; h: number },
): boolean {
  if (!shapes || shapes.length !== 1) return false;
  const shape = shapes[0] as { kind: string; rect?: { x: number; y: number; w: number; h: number } };
  return (
    shape.kind === 'rect' &&
    shape.rect?.x === 0 &&
    shape.rect?.y === 0 &&
    shape.rect?.w === size.w &&
    shape.rect?.h === size.h
  );
}

describe('SymbolDef.geometry() (PR-1 必須Golden対象)', () => {
  it('MUX は矩形フォールバックではなく台形 polygon を返す', () => {
    const instance = instantiate({ type: 'mux', variant: 'default', properties: {} }, DEFAULT_SYMBOL_STYLE);
    expect(instance?.localGeometry).toBeDefined();
    expect(instance!.localGeometry!.visualOutline[0]!.kind).toBe('polygon');
    expect(isFullBoundsRectFallback(instance!.localGeometry!.visualOutline, instance!.natural)).toBe(false);
  });

  it('DFF/DFFE は本体 rect が measure() サイズより内側に収まる (リード線分の inset)', () => {
    for (const variant of ['dff', 'dff-enable', 'dff-reset-enable']) {
      const instance = instantiate({ type: 'ff', variant, properties: {} }, DEFAULT_SYMBOL_STYLE);
      expect(instance?.localGeometry, variant).toBeDefined();
      const shape = instance!.localGeometry!.visualOutline[0] as { kind: string; rect: { x: number; w: number } };
      expect(shape.kind, variant).toBe('rect');
      // bodyX = LEAD (8) > 0 なので、本体は左端 (x=0) からリード線ぶん内側に入る
      expect(shape.rect.x, variant).toBeGreaterThan(0);
      expect(shape.rect.w, variant).toBeLessThan(instance!.natural.w);
    }
  });

  it('2FF Synchronizer (cdc/synchronizer) は矩形フォールバックではなく実本体 rect を返す', () => {
    const instance = instantiate(
      { type: 'cdc', variant: 'synchronizer', properties: { stages: 2 } },
      DEFAULT_SYMBOL_STYLE,
    );
    expect(instance?.localGeometry).toBeDefined();
    const shape = instance!.localGeometry!.visualOutline[0] as { kind: string; rect: { x: number; y: number } };
    expect(shape.kind).toBe('rect');
    // render() の実本体 (rect(2,2,w-4,h-4)) と同じ inset
    expect(shape.rect.x).toBe(2);
    expect(shape.rect.y).toBe(2);
  });

  it('ICG (clock/icg) は矩形フォールバックではなく実本体 rect を返す', () => {
    const instance = instantiate({ type: 'clock', variant: 'icg', properties: {} }, DEFAULT_SYMBOL_STYLE);
    expect(instance?.localGeometry).toBeDefined();
    const shape = instance!.localGeometry!.visualOutline[0] as { kind: string; rect: { x: number; y: number } };
    expect(shape.kind).toBe('rect');
    expect(shape.rect.x).toBe(2);
    expect(shape.rect.y).toBe(2);
  });

  it('Logic Cloud は矩形フォールバックではなく雲形 polygon 近似を返す', () => {
    const instance = instantiate({ type: 'logic', variant: 'cloud', properties: {} }, DEFAULT_SYMBOL_STYLE);
    expect(instance?.localGeometry).toBeDefined();
    const shape = instance!.localGeometry!.visualOutline[0] as { kind: string; points: { x: number; y: number }[] };
    expect(shape.kind).toBe('polygon');
    expect(shape.points.length).toBeGreaterThan(4);
    expect(isFullBoundsRectFallback(instance!.localGeometry!.visualOutline, instance!.natural)).toBe(false);
  });

  // AND/OR/NOT等の論理ゲートはこのコミット後にgeometry()を実装したため、
  // 「未実装の例」としてはmemory/arithmetic/structural等、まだgeometry()が
  // 無い記号を使う (GAP_CLOSURE §5.2の第二段階、Catalog全記号への拡張は未完了)。
  it('geometry() 未実装の記号 (例: memory) は localGeometry を持たない (GeometryEngine 側で bounds フォールバック)', () => {
    const instance = instantiate({ type: 'memory', variant: 'default', properties: {} }, DEFAULT_SYMBOL_STYLE);
    if (instance) {
      expect(instance.localGeometry).toBeUndefined();
    }
  });
});
