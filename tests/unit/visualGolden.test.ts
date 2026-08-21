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
 * Scope (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §8.1's required 6 symbols):
 * MUX, DFF, DFFE, 2FF Synchronizer, ICG (standard), Logic Cloud. All entries
 * in tests/golden/manifest.json are
 * `status: "review-needed"`, not `"approved"` — these are Sonnet-generated
 * snapshots of current output for regression detection, not a substitute for
 * human visual sign-off (§8.2: "生成AIが出した候補をGoldenへ直接登録せず、人が
 * ...確認してapprovedへ変更する").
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

  it('ff-dff-enable matches golden reference exactly', async () => {
    const golden = await readFile(path.join(GOLDEN_DIR, 'ff-dff-enable.svg'), 'utf8');
    const actual = renderSymbolSvg('ff', 'dff-enable', { width: 32 });
    expect(actual).toBe(golden);
  });

  it('cdc-synchronizer-2ff matches golden reference exactly', async () => {
    const golden = await readFile(path.join(GOLDEN_DIR, 'cdc-synchronizer-2ff.svg'), 'utf8');
    const actual = renderSymbolSvg('cdc', 'synchronizer', {
      stages: 2,
      sourceClockDomain: 'clk_a',
      destinationClockDomain: 'clk_b',
    });
    expect(actual).toBe(golden);
  });

  it('clock-icg-standard matches golden reference exactly', async () => {
    const golden = await readFile(path.join(GOLDEN_DIR, 'clock-icg-standard.svg'), 'utf8');
    const actual = renderSymbolSvg('clock', 'icg', { testEnable: true });
    expect(actual).toBe(golden);
  });

  it('logic-cloud matches golden reference exactly', async () => {
    const golden = await readFile(path.join(GOLDEN_DIR, 'logic-cloud.svg'), 'utf8');
    const actual = renderSymbolSvg('logic', 'cloud', {});
    expect(actual).toBe(golden);
  });
});
