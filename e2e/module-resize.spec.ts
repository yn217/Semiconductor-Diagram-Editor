/**
 * Module resize E2E coverage (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §15.2:
 * required E2E scope includes "Moduleのリサイズ" — previously only covered by
 * p0-resize-handle-gating.spec.ts checking that resize *handles are shown*,
 * not that dragging one actually resizes the Module and that Undo restores it).
 *
 * `g.node--module` matches both the top-level "soc_top" module and the nested
 * "cpu_core" module inside it (see p0-resize-handle-gating.spec.ts for why
 * `.last()`, not `.first()`, is required to target the actual resizable
 * cpu_core frame — a `.first()` click misses every node's precise hit-test
 * rect and clears selection instead of selecting anything).
 */

import { test, expect } from '@playwright/test';
import { openSampleProject, undo } from './helpers/common';

test('Moduleのリサイズハンドルをドラッグすると枠が拡大し、Undoで元に戻る', async ({ page }) => {
  // KNOWN BUG (reproduced 2026-08-21, commit 686acee "Implement CAD interaction
  // and stable module frames"): dragging a Module's `se` resize handle and then
  // clicking Undo once (the Undo button correctly becomes disabled afterward —
  // it IS a single history entry, not several) leaves the Module at a DIFFERENT
  // size/position than before the drag, not the original one.
  //
  // Measurement note: the initial layout renders in two passes — a synchronous
  // "base" (naive, pre-ELK) layout, then an async ELK-refined one that lands
  // ~1s later (confirmed by polling the module's bbox every 500ms after load:
  // it changes once around t=1000ms, then holds stable for 5s+). Comparing
  // against the *unsettled* base layout inflates the apparent diff (an earlier
  // version of this test measured `beforeBox` after only 500ms and saw a
  // ~46px width gap); `await page.waitForTimeout(1500)` below waits past that
  // settle point so `beforeBox` is the true, ELK-refined pre-drag state.
  //
  // Even comparing two fully-settled states, a real (smaller) gap remains —
  // reproduced with soc_top's cpu_core module: settled before
  // {x:371.6,y:338.8,w:425.6,h:292.1} → after drag {x:348.3,y:307.0,w:480.0,
  // h:342.8} → after undo, stable for 3s+ of polling: {x:374.5,y:334.4,
  // w:409.2,h:280.9} (w off by ~16px, h by ~11px, x/y by 3-4px). The resize
  // and undo both do *something* correctly (undo IS a single history entry,
  // and it does change the geometry), so this is a wrong-restore bug, not a
  // missing feature.
  //
  // Ruled out: ELK non-determinism. 3 consecutive fresh page loads of the
  // same project produced byte-identical cpu_core bboxes every time — ELK
  // itself is deterministic for this input, so the discrepancy is not "ELK
  // randomly lays out differently each run."
  //
  // Still traced but not yet proven: pushHistory()'s mergeKey coalescing
  // (src/state/history.ts) is NOT the cause — it correctly keeps the *first*
  // entry's `before` snapshot across all merged `onResizeSymbol()` calls in
  // one drag (`{ ...last, after: entry.after }`, never touching
  // `last.before`), so the history entry's `before` genuinely is the true
  // pre-drag `EditableLayers` snapshot. Leading hypothesis: `undo()`
  // (documentStore.ts) doesn't set the R6 `positionalEditRef` one-shot flag
  // the way `onResizeSymbol`/`onMoveSymbols` do, so post-undo relayout takes
  // the *normal* (non positional-only) path through `useDiagramLayout` —
  // re-running `refitModules()` constraint repacking against the restored
  // `layers.overrides`. If that repacking (deterministic ELK notwithstanding)
  // doesn't reproduce pixel-identical output for the reverted input vs. the
  // original initial-load input, this is the gap. Confirming this precisely
  // needs diffing the actual `layers.overrides` JSON (not just the rendered
  // bbox) between the true pre-drag state and the post-undo state — not done
  // here (no debug-API accessor currently exposes the overrides layer for
  // E2E inspection). `test.fail()` documents this as a known, currently-
  // failing case rather than hiding it with a loosened assertion — remove
  // this line once the restore is exact.
  test.fail();

  await openSampleProject(page);
  await page.waitForSelector('g.node', { timeout: 5000 });
  // See measurement note above: wait past the ~1s ELK settle point so this
  // captures the true refined layout, not the transient pre-ELK "base" one.
  await page.waitForTimeout(1500);

  const moduleNode = page.locator('g.node--module').last();
  const beforeBox = await moduleNode.boundingBox();
  if (!beforeBox) throw new Error('no bbox for module');

  // Select the module so its resize handles render.
  await page.mouse.click(beforeBox.x + 10, beforeBox.y + 10);
  await page.waitForTimeout(300);

  const seHandle = page.locator('.node__handle--se');
  await expect(seHandle).toBeVisible();
  const handleBox = await seHandle.boundingBox();
  if (!handleBox) throw new Error('no bbox for se resize handle');

  const startX = handleBox.x + handleBox.width / 2;
  const startY = handleBox.y + handleBox.height / 2;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 60, startY + 60, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(300);

  const afterBox = await moduleNode.boundingBox();
  if (!afterBox) throw new Error('no bbox for module after resize');

  expect(afterBox.width).toBeGreaterThan(beforeBox.width + 20);
  expect(afterBox.height).toBeGreaterThan(beforeBox.height + 20);

  await undo(page);
  await page.waitForTimeout(300);

  const undoneBox = await moduleNode.boundingBox();
  if (!undoneBox) throw new Error('no bbox for module after undo');

  expect(Math.abs(undoneBox.width - beforeBox.width)).toBeLessThan(2);
  expect(Math.abs(undoneBox.height - beforeBox.height)).toBeLessThan(2);
});
