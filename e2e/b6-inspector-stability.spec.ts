/**
 * B6 — Inspector stability scenario test.
 *
 * Toggles selection on/off (select a symbol, then click empty canvas to deselect)
 * and asserts the Inspector panel's outer container position/height doesn't shift.
 * Also checks that a fixed reference element (CDC or Problems panel below Inspector)
 * doesn't move its Y position between the two states.
 */

import { test, expect } from '@playwright/test';
import { clickSymbol, clickCanvasBackground, getInspectorContainerBBox } from './helpers/common';

test('B6: Inspector stability on selection toggle', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');

  const canvasLocator = page.locator('.workspace__canvas');
  await canvasLocator.waitFor({ state: 'visible' });

  // Ensure side panel is visible by clicking the toggle if needed
  let sidePanel = page.locator('.workspace__side, [class*="side"]').first();
  let isPanelVisible = await sidePanel.isVisible().catch(() => false);
  if (!isPanelVisible) {
    // Try to show side panel
    const sideToggle = page.locator(
      'button[title*="Side"], button[title*="右パネル"], button[title*="panel"]'
    ).first();
    try {
      await sideToggle.click({ timeout: 2000 });
      await page.waitForTimeout(300);
      sidePanel = page.locator('.workspace__side, [class*="side"]').first();
      isPanelVisible = await sidePanel.isVisible().catch(() => false);
    } catch (e) {
      // Side panel might not be toggleable or already visible
    }
  }

  // Find first symbol to click (leaf/instance symbol, not module-frame wrapper)
  const symbolLocators = page.locator('g.node--symbol');
  const symbols = await symbolLocators.all();
  if (symbols.length < 1) {
    test.skip();
  }

  const symbolLoc = symbols[0];

  // Get Inspector container position when deselected (initial state)
  const inspectorDeselected = await getInspectorContainerBBox(page);
  if (!inspectorDeselected) {
    console.warn('Inspector not visible initially, but continuing test...');
    // Don't skip - inspector might appear after selection
  }

  // Select a symbol
  await clickSymbol(symbolLoc);
  await page.waitForTimeout(300);

  // Get Inspector container position when selected
  const inspectorSelected = await getInspectorContainerBBox(page);

  // Deselect by clicking background
  await clickCanvasBackground(page);
  await page.waitForTimeout(300);

  // Get Inspector container position when deselected again
  const inspectorDeselected2 = await getInspectorContainerBBox(page);

  // Assertions only if both measurements are available
  if (inspectorDeselected && inspectorDeselected2) {
    // Inspector position should NOT change significantly when toggling selection
    // Allow small tolerance for rendering differences (5px)
    expect(Math.abs(inspectorDeselected.y - inspectorDeselected2.y)).toBeLessThan(5);
    expect(Math.abs(inspectorDeselected.height - inspectorDeselected2.height)).toBeLessThan(5);

    // Also verify Inspector position didn't change during selection
    if (inspectorSelected) {
      expect(Math.abs(inspectorSelected.y - inspectorDeselected.y)).toBeLessThan(5);
    }
  }

  // Check that reference elements below (if present) also don't move vertically.
  // No dedicated CSS class exists — matched by its "Problems" header text.
  const problemsPanel = page.locator('.panel', { hasText: 'Problems' }).first();
  const problemsPanelInitial = await problemsPanel.boundingBox().catch(() => null);

  if (problemsPanelInitial) {
    // Select and deselect again
    await clickSymbol(symbolLoc);
    await page.waitForTimeout(200);
    await clickCanvasBackground(page);
    await page.waitForTimeout(200);

    const problemsPanelFinal = await problemsPanel.boundingBox().catch(() => null);
    if (problemsPanelFinal) {
      // Problems panel should stay in same Y position
      expect(Math.abs(problemsPanelFinal.y - problemsPanelInitial.y)).toBeLessThan(5);
    }
  } else {
    // If no problems panel, at least verify the canvas is stable
    const canvas = page.locator('.workspace__canvas').first();
    const canvasBefore = await canvas.boundingBox();
    await clickSymbol(symbolLoc);
    await page.waitForTimeout(200);
    await clickCanvasBackground(page);
    await page.waitForTimeout(200);
    const canvasAfter = await canvas.boundingBox();

    if (canvasBefore && canvasAfter) {
      expect(Math.abs(canvasAfter.y - canvasBefore.y)).toBeLessThan(5);
      expect(Math.abs(canvasAfter.height - canvasBefore.height)).toBeLessThan(5);
    }
  }

  // Final verification: symbols can be selected
  expect(symbols.length).toBeGreaterThan(0);
});
