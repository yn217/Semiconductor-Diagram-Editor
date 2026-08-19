/**
 * A6: Visual Golden — Symbol Gallery crop comparison.
 *
 * Per AI_GUI_Visual_Acceptance_Framework/docs/07_VISUAL_GOLDEN.md: symbol-level
 * (not full-screen) SVG crops, byte-compared against human/Sonnet-approved
 * baseline files under tests/golden/symbols/. A mismatch means either a real
 * visual regression or an intentional shape change that needs the baseline
 * re-approved (§5: "AIが自動でbaseline更新しない。baseline変更はSonnetまたは
 * 人間がreview") — this test never auto-updates the golden file.
 *
 * Scope: MUX and DFF only (the two symbols currently migrated to Routing
 * Geometry v2, per R5_SYMBOL_MIGRATION_DESIGN.md). Expanding the gallery to
 * the full symbol list (§2 of 07_VISUAL_GOLDEN.md) is a follow-on, not done
 * here — this establishes the golden-comparison mechanism itself.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { instantiate } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import { toSvgString } from '../../src/core/symbols/svg';
import type { SymbolType } from '../../src/core/model/types';

registerBuiltinSymbols();

const GOLDEN_DIR = path.resolve(process.cwd(), 'tests/golden/symbols');

function renderSymbolSvg(
  type: SymbolType,
  variant: string,
  props: Record<string, unknown>,
): string {
  const instance = instantiate({ type, variant, properties: props }, DEFAULT_SYMBOL_STYLE);
  if (!instance) throw new Error(`instantiate failed for ${type}/${variant}`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${instance.size.w} ${instance.size.h}" width="${instance.size.w}" height="${instance.size.h}">\n${toSvgString(instance.node, 1)}\n</svg>\n`;
}

describe('A6 Visual Golden: Symbol Gallery', () => {
  it('mux-selector matches golden reference exactly', async () => {
    const golden = await readFile(path.join(GOLDEN_DIR, 'mux-selector.svg'), 'utf8');
    const actual = renderSymbolSvg('mux', 'selector', { inputCount: 2, width: 32 });
    expect(actual).toBe(golden);
  });

  it('ff-dff matches golden reference exactly', async () => {
    const golden = await readFile(path.join(GOLDEN_DIR, 'ff-dff.svg'), 'utf8');
    const actual = renderSymbolSvg('ff', 'dff', { width: 32 });
    expect(actual).toBe(golden);
  });
});
