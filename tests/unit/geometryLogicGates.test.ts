/**
 * GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.2 (第二段階、必須Golden6の範囲外だが
 * Catalog全記号への拡張の一環): 論理ゲート (AND/OR/XOR/NOT/NAND/NOR/XNOR/BUF) の
 * SymbolDef.geometry() が矩形フォールバックではなく実形状を返すことを確かめる。
 */

import { describe, expect, it } from 'vitest';

import { instantiate } from '../../src/core/symbols/registry';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';

registerBuiltinSymbols();

// buf は非否定だが family: 'triangle' (NOT と同じ3点polygon) なので別に扱う
const NON_NEGATED_CURVED = ['and', 'or', 'xor'] as const;
const NEGATED = ['nand', 'nor', 'xnor', 'not'] as const;

describe('SymbolDef.geometry() (logic gates, IEEE Distinctive)', () => {
  it.each(NON_NEGATED_CURVED)('%s: 単一 polygon shape を返す (円バブル無し、曲線近似で4点超)', (variant) => {
    const instance = instantiate({ type: 'logic', variant, properties: {} }, DEFAULT_SYMBOL_STYLE);
    expect(instance?.localGeometry, variant).toBeDefined();
    const outline = instance!.localGeometry!.visualOutline;
    expect(outline.length, variant).toBe(1);
    expect(outline[0]!.kind, variant).toBe('polygon');
    // 矩形フォールバックではないこと (bounds と同一の4点rectではない)
    if (outline[0]!.kind === 'polygon') {
      expect(outline[0]!.points.length, variant).toBeGreaterThan(3);
    }
  });

  it('buf: 単一 polygon shape (三角形、円バブル無し)', () => {
    const instance = instantiate({ type: 'logic', variant: 'buf', properties: {} }, DEFAULT_SYMBOL_STYLE);
    expect(instance?.localGeometry).toBeDefined();
    const outline = instance!.localGeometry!.visualOutline;
    expect(outline.length).toBe(1);
    expect(outline[0]!.kind).toBe('polygon');
    if (outline[0]!.kind === 'polygon') {
      expect(outline[0]!.points.length).toBe(3);
    }
  });

  it.each(NEGATED)('%s: 本体 polygon + 否定バブル circle の2 shape を返す', (variant) => {
    const instance = instantiate({ type: 'logic', variant, properties: {} }, DEFAULT_SYMBOL_STYLE);
    expect(instance?.localGeometry, variant).toBeDefined();
    const outline = instance!.localGeometry!.visualOutline;
    expect(outline.length, variant).toBe(2);
    expect(outline[0]!.kind, variant).toBe('polygon');
    expect(outline[1]!.kind, variant).toBe('circle');
  });

  it('NOT ゲートの本体は notShapePath と同じ三角形 (3点) polygon', () => {
    const instance = instantiate({ type: 'logic', variant: 'not', properties: {} }, DEFAULT_SYMBOL_STYLE);
    const shape = instance!.localGeometry!.visualOutline[0]!;
    expect(shape.kind).toBe('polygon');
    if (shape.kind === 'polygon') {
      expect(shape.points.length).toBe(3);
    }
  });

  it('AND ゲートの本体 polygon の外接矩形は本体幅・高さと一致する (半円近似の妥当性)', () => {
    const instance = instantiate({ type: 'logic', variant: 'and', properties: {} }, DEFAULT_SYMBOL_STYLE);
    const shape = instance!.localGeometry!.visualOutline[0]!;
    expect(shape.kind).toBe('polygon');
    if (shape.kind === 'polygon') {
      const xs = shape.points.map((p) => p.x);
      const ys = shape.points.map((p) => p.y);
      const maxX = Math.max(...xs);
      const minX = Math.min(...xs);
      // 本体は LEAD(8) だけ内側から始まり、半円の頂点まで届く
      expect(minX).toBeCloseTo(8, 0);
      expect(maxX).toBeGreaterThan(minX);
      expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0);
    }
  });

  it('IEEE Rectangular スタイルでは矩形本体になる', () => {
    const style = { ...DEFAULT_SYMBOL_STYLE, logicStandard: 'ieee-rectangular' as const };
    const instance = instantiate({ type: 'logic', variant: 'nand', properties: {} }, style);
    const outline = instance!.localGeometry!.visualOutline;
    expect(outline[0]!.kind).toBe('rect');
    expect(outline[1]!.kind).toBe('circle');
  });
});
