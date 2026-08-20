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
  // size/position than before the drag, not the original one. Example repro
  // (soc_top's cpu_core module): before {x:411.9,y:317.9,w:362.7,h:310.8} →
  // after drag {x:348.3,y:307.0,w:480.0,h:342.8} → after ONE undo
  // {x:374.5,y:334.4,w:409.2,h:280.9} — none of x/y/w/h match the pre-drag
  // values. The resize itself works and Undo does *something* (partial/wrong
  // revert), so this isn't a missing feature — it's a wrong-restore bug.
  //
  // Investigated further (still open): pushHistory()'s mergeKey coalescing
  // (src/state/history.ts) is NOT the cause — traced it directly: it correctly
  // keeps the *first* entry's `before` snapshot across all merged
  // `onResizeSymbol()` calls in one drag (`{ ...last, after: entry.after }`,
  // never touching `last.before`), so the history entry's `before` genuinely
  // is the true pre-drag EditableLayers snapshot. The drift therefore happens
  // *after* that correct snapshot is restored — most likely in re-deriving
  // `LayoutNode.rect` from it: `undo()` (documentStore.ts) doesn't set the R6
  // `positionalEditRef` one-shot flag the way `onResizeSymbol`/`onMoveSymbols`
  // do, so the post-undo relayout takes the *normal* (non positional-only)
  // path through `useDiagramLayout` — which may re-run ELK/`refitModules()`
  // constraint repacking. If that repacking isn't perfectly reproducible for
  // the same input as the original initial-load layout, the "restored"
  // document produces a different frame than what was on screen originally.
  // Confirming this precisely (vs. some other cause) needs comparing ELK's
  // raw output for the identical pre-drag input across two separate
  // layoutDiagramWithElk() calls — not done here. `test.fail()` documents
  // this as a known, currently-failing case rather than hiding it with a
  // loosened assertion — remove this line once the restore is exact.
  test.fail();

  await openSampleProject(page);
  await page.waitForSelector('g.node', { timeout: 5000 });
  await page.waitForTimeout(500);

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
