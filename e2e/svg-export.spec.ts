/**
 * SVG export E2E coverage (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §15.2:
 * required E2E scope includes "SVG export" — not previously covered by any spec).
 *
 * `exportDiagram()` (src/ui/App.tsx) calls `saveFile()` (src/core/io/fileSystem.ts),
 * which prefers `showSaveFilePicker` and falls back to a `<a download>` Blob when
 * that API is unavailable. A real native save-file picker can't be driven by
 * Playwright, so this test removes `showSaveFilePicker` before the app loads to
 * force the `<a download>` fallback path, then asserts on Playwright's `download`
 * event — the standard, reliable way to test browser downloads.
 */

import { test, expect } from '@playwright/test';
import { openSampleProject, waitForSymbol } from './helpers/common';

test.describe('SVG export', () => {
  test.beforeEach(async ({ page }) => {
    // Force the <a download> fallback (see file header) so the download can be
    // observed via Playwright's `download` event instead of a native OS picker.
    await page.addInitScript(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (window as any).showSaveFilePicker;
    });
  });

  test('SVG として書き出す downloads a well-formed SVG document', async ({ page }) => {
    await openSampleProject(page);
    await waitForSymbol(page);

    const downloadPromise = page.waitForEvent('download');
    // Accessible name is the button's visible text ("SVG出力"), not its
    // `title="SVG として書き出す"` tooltip attribute (visible text wins).
    await page.getByRole('button', { name: 'SVG出力' }).first().click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/\.svg$/);

    const stream = await download.createReadStream();
    expect(stream).not.toBeNull();
    const chunks: Buffer[] = [];
    for await (const chunk of stream!) {
      chunks.push(chunk as Buffer);
    }
    const contents = Buffer.concat(chunks).toString('utf8');

    expect(contents).toContain('<svg');
    expect(contents).toContain('</svg>');
    // A real diagram export should contain at least one rendered symbol node,
    // not just an empty <svg> shell.
    expect(contents).toMatch(/<(rect|path|g|circle|polygon)\b/);
  });
});
