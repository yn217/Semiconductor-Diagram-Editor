/**
 * B2 — Drag cancel scenario test.
 *
 * Drags a symbol, presses Escape mid-drag, asserts:
 * 1. Symbol position reverts to exact original bounding box
 * 2. Clicking Undo has no observable effect (no prior action to undo from this op)
 */

import { test, expect } from '@playwright/test';
import { getSymbolBoundingBox, pressEscape, isUndoEnabled, openSampleProject } from './helpers/common';

test('B2: Drag cancel via Escape', async ({ page }) => {
  await openSampleProject(page);
  await page.waitForLoadState('networkidle');

  const symbolLocators = page.locator('g.node--symbol');
  await symbolLocators.first().waitFor({ state: 'visible' });

  const symbols = await symbolLocators.all();
  if (symbols.length < 1) {
    test.skip();
  }

  const symbolLoc = symbols[0];
  const initialBox = await getSymbolBoundingBox(symbolLoc);

  // Start drag but don't complete it
  const bbox = await getSymbolBoundingBox(symbolLoc);
  const centerX = bbox.x + bbox.w / 2;
  const centerY = bbox.y + bbox.h / 2;

  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.mouse.move(centerX + 50, centerY + 50);

  // Now press Escape to cancel
  await pressEscape(page);
  await page.mouse.up(); // Release the mouse button

  await page.waitForTimeout(200);

  // Verify position reverted to initial
  const finalBox = await getSymbolBoundingBox(symbolLoc);
  expect(Math.abs(finalBox.x - initialBox.x)).toBeLessThan(2);
  expect(Math.abs(finalBox.y - initialBox.y)).toBeLessThan(2);
  expect(Math.abs(finalBox.w - initialBox.w)).toBeLessThan(2);
  expect(Math.abs(finalBox.h - initialBox.h)).toBeLessThan(2);

  // Undo should not be enabled (no action was committed)
  const canUndo = await isUndoEnabled(page);
  expect(canUndo).toBe(false);
});
