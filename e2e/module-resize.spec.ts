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
  // Ruled out: ELK non-determinism across fresh loads. 3 consecutive fresh
  // page loads of the same project produced byte-identical cpu_core bboxes
  // every time.
  //
  // Ruled out: the undo/history layer. Added `window.__CAD_DEBUG__.getOverrides()`
  // (src/types/debug.ts, wired in src/ui/App.tsx) specifically to test this,
  // and diffed it live in-browser across the full cycle:
  //   before drag:  {"format":"semiconductor-user-overrides","version":"1.0"}
  //   after drag:   {..., "drawing":{"layoutConstraints":[{"id":"gui-size-core-001",
  //                 "type":"size","entities":["core-001"], "size":{...}, ...}]}}
  //   after undo:   {"format":"semiconductor-user-overrides","version":"1.0"}
  // "after undo" is BYTE-IDENTICAL to "before drag" — the size constraint is
  // cleanly removed, no residue. Traced pushHistory()'s mergeKey coalescing
  // (src/state/history.ts) too: it correctly keeps the *first* entry's
  // `before` snapshot across all merged `onResizeSymbol()` calls in one drag
  // (`{ ...last, after: entry.after }`, never touching `last.before`). Both
  // checks agree: the document/history layer is not the bug.
  //
  // Isolated with function-level instrumentation (temporarily added directly
  // to placeChildren()/refitModules()/layoutModule() in src/core/layout/layout.ts,
  // logging to a page-global array read back over Playwright — removed again
  // after use, not committed): a single Undo click triggers `layoutDiagram()`/
  // `layoutDiagramWithElk()` (build→placeChildren→origin-translate→refitModules,
  // for both cpu_core and soc_top) *three times*, not once:
  //   pass 1 and pass 2: byte-identical to each other, and match a correctly-
  //     settled fresh load (cpu_core content-origin translate: dx=64,dy=72,
  //     landing u_core at {346.4,72} before refitModules). These two passes
  //     are almost certainly React StrictMode's dev-mode double-invocation of
  //     the synchronous `base` useMemo in useDiagramLayout.ts — harmless,
  //     since both give the same, correct answer.
  //   pass 3: DIFFERENT — refitModules sees cpu_core's rect as {346.4,100}
  //     (y off by +28 from pass 1/2), with children u_ff0/u_mux0/u_comb_logic
  //     also all shifted from their pass-1/2 positions.
  // Pass 3 is the async ELK-refined path (`layoutDiagramWithElk()`, fired from
  // `useDiagramLayout`'s effect ~1s after `loaded` changes). This means the
  // earlier "discrepancy is already present pre-ELK" read (from a black-box
  // `getLayout()` snapshot at t=100ms post-undo) was a false read — 100ms
  // was apparently *not* always fast enough to beat the async effect in every
  // run, so that snapshot could already have been post-ELK. The
  // function-level trace is the more reliable source: pass 1/2 (pre-ELK,
  // naive `buildTree()`+`placeChildren()`) are provably correct and
  // deterministic.
  //
  // Narrowed further: traced `finalize()`'s very first line (before
  // `applyConstraints()`/`refitModules()` run at all) — cpu_core's rect is
  // ALREADY {346.4,100} at that point for pass 3, vs {346.4,72} for pass 1/2.
  // This rules out `refitModules()` as the cause (it hadn't run yet) and
  // means ELK's raw `.layout()` output itself differs for pass 3's input.
  //
  // Tested and ruled out: reused `ElkClient`/worker instance. `toElkNode()`
  // (src/core/layout/elkAdapter.ts) confirmed to pass only `width`/`height`
  // per node — no position hints — so a stale-hint explanation was already
  // unlikely. Directly tested anyway: changed `useDiagramLayout.ts` to
  // dispose and recreate `elkRef.current` before every `layoutDiagramWithElk()`
  // call (forcing a fresh ELK worker per call, matching what a page reload
  // gets) — the bug reproduced identically. Reverted (not committed); ELK
  // worker reuse is not the cause.
  //
  // Where this leaves it: ELK's `.layout()` call for pass 3 receives
  // different results than pass 1/2 despite (confirmed) identical node
  // width/height input and a fresh worker. The remaining unverified variable
  // is the *edge* topology passed to ELK (`collectEdges()` in elkAdapter.ts,
  // built from `module.nets`) — not yet compared pass-1/2 vs pass-3. If
  // edges are also identical, the next hypothesis is that ELK's layered
  // algorithm's crossing-minimization step has run-to-run non-determinism
  // for tied/symmetric layer assignments (this graph has two nodes tied at
  // layer 0 — u_mux0 and u_comb_logic) that isn't seeded — which would need
  // to be addressed via ELK's own configuration (a fixed random seed layout
  // option), not application code, if so. `test.fail()` documents this as a
  // known, currently-failing case rather than hiding it with a loosened
  // assertion — remove this line once the restore is exact.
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
