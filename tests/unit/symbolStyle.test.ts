/**
 * Phase 11 §11.5/§11.11: `resolveSymbolStyle` の strokes/strokeWidths per-category
 * フォールバック＋上書きの合成を検証する。`compile.ts` (`applySymbolCascadeStyles`) が
 * 書く `drawing.symbols.stroke` (フォールバック) / `drawing.symbols.strokes[category]`
 * (上書き) を、実際に描画で使う `SymbolStyle` へ正しく合成できることの単体テスト。
 */
import { describe, expect, it } from 'vitest';
import { resolveSymbolStyle, DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import type { DrawingJson } from '../../src/core/model/types';

describe('resolveSymbolStyle: stroke/strokeWidth の per-category 解決', () => {
  it('drawing 未指定なら DEFAULT_SYMBOL_STYLE をそのまま返す', () => {
    expect(resolveSymbolStyle(undefined)).toEqual(DEFAULT_SYMBOL_STYLE);
  });

  it('symbols.stroke だけ指定した場合、全 category がその値になる (後方互換: 元々単一値だった挙動)', () => {
    const drawing = { symbols: { stroke: '#abcdef' } } as unknown as DrawingJson;
    const style = resolveSymbolStyle(drawing);
    expect(style.stroke).toBe('#abcdef');
    expect(style.strokes.sequential).toBe('#abcdef');
    expect(style.strokes.mux).toBe('#abcdef');
    expect(style.strokes.memory).toBe('#abcdef');
  });

  it('symbols.strokes[category] を指定すると、その category だけ上書きされ他はフォールバックのまま', () => {
    const drawing = {
      symbols: { stroke: '#000000', strokes: { sequential: '#ff0000' } },
    } as unknown as DrawingJson;
    const style = resolveSymbolStyle(drawing);
    expect(style.strokes.sequential).toBe('#ff0000');
    expect(style.strokes.mux).toBe('#000000');
    expect(style.stroke).toBe('#000000');
  });

  it('strokeWidths も同じ規則で合成される', () => {
    const drawing = {
      symbols: { strokeWidth: 2, strokeWidths: { logic: 5 } },
    } as unknown as DrawingJson;
    const style = resolveSymbolStyle(drawing);
    expect(style.strokeWidths.logic).toBe(5);
    expect(style.strokeWidths.mux).toBe(2);
    expect(style.strokeWidth).toBe(2);
  });
});
