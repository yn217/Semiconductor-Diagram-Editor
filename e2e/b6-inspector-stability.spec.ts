/**
 * B6 — Inspector stability scenario test.
 *
 * The side panel is a tabbed area (階層/Inspector/CDC/Problems) — only the
 * active tab's content is mounted. This test switches to the Inspector tab,
 * then toggles selection on/off (select a symbol, then click empty canvas
 * to deselect) and asserts the Inspector panel's outer container position/
 * height doesn't shift, and that switching tabs itself doesn't move the
 * overall side-panel container.
 */

import { test, expect } from '@playwright/test';
import { clickSymbol, clickCanvasBackground, getInspectorContainerBBox, openSampleProject } from './helpers/common';

test('B6: Inspector stability on selection toggle', async ({ page }) => {
  await openSampleProject(page);
  await page.waitForLoadState('networkidle');

  const canvasLocator = page.locator('.workspace__canvas');
  await canvasLocator.waitFor({ state: 'visible' });

  const sidePanel = page.locator('.workspace__side');
  await expect(sidePanel).toBeVisible();
  const sidePanelBefore = await sidePanel.boundingBox();

  // Switch to the Inspector tab so its panel is actually mounted.
  await page.getByRole('button', { name: 'Inspector', exact: true }).click();
  await expect(page.locator('.panel--inspector')).toBeVisible();

  // Find first symbol to click (leaf/instance symbol, not module-frame wrapper)
  const symbolLocators = page.locator('g.node--symbol');
  const symbols = await symbolLocators.all();
  if (symbols.length < 1) {
    test.skip();
  }
  const symbolLoc = symbols[0];

  // Inspector container position when deselected (initial state)
  const inspectorDeselected = await getInspectorContainerBBox(page);
  expect(inspectorDeselected).not.toBeNull();

  // Select a symbol
  await clickSymbol(symbolLoc);
  await page.waitForTimeout(300);
  const inspectorSelected = await getInspectorContainerBBox(page);

  // Deselect by clicking background
  await clickCanvasBackground(page);
  await page.waitForTimeout(300);
  const inspectorDeselected2 = await getInspectorContainerBBox(page);

  // Inspector's own position/height must not shift across selection states
  // (small tolerance for rendering differences).
  expect(Math.abs(inspectorDeselected!.y - inspectorDeselected2!.y)).toBeLessThan(5);
  expect(Math.abs(inspectorDeselected!.height - inspectorDeselected2!.height)).toBeLessThan(5);
  expect(Math.abs(inspectorSelected!.y - inspectorDeselected!.y)).toBeLessThan(5);

  // Switching tabs must not move/resize the overall side-panel container.
  await page.getByRole('button', { name: 'CDC', exact: true }).click();
  await page.waitForTimeout(100);
  await page.getByRole('button', { name: 'Problems', exact: true }).click();
  await page.waitForTimeout(100);
  await page.getByRole('button', { name: '階層', exact: true }).click();
  await page.waitForTimeout(100);
  const sidePanelAfter = await sidePanel.boundingBox();
  expect(Math.abs(sidePanelAfter!.y - sidePanelBefore!.y)).toBeLessThan(5);
  expect(Math.abs(sidePanelAfter!.width - sidePanelBefore!.width)).toBeLessThan(5);
});
