import { test, expect } from '@playwright/test';
import { openSampleProject } from './helpers/common';

test('fixed symbols show 0 resize handles; Module shows handles', async ({ page }) => {
  await openSampleProject(page);
  await page.waitForLoadState('networkidle');
  await page.waitForSelector('g.node', { timeout: 5000 });
  await page.waitForTimeout(1000);

  // Combinational Logic (cloud) symbol — should be a fixed, non-resizable symbol.
  const cloud = page.locator('g.node--symbol').filter({ hasText: 'Combinational Logic' }).first();
  const cloudBox = await cloud.boundingBox();
  if (!cloudBox) throw new Error('no bbox for combinational logic');
  await page.mouse.click(cloudBox.x + cloudBox.width / 2, cloudBox.y + cloudBox.height / 2);
  await page.waitForTimeout(300);
  const handleCountFixed = await page.locator('.node__handle').count();

  // Module (cpu_core) — should show resize handles.
  // `g.node--module` matches both the outer "soc_top" top-level module and the
  // nested "cpu_core" module inside it (soc_top's subtree text also contains
  // "cpu_core", so a `.filter({ hasText })` alone doesn't disambiguate either).
  // `.last()` reliably picks the innermost (later in DOM order) module — the
  // actual cpu_core frame this test means to click, verified against a live
  // render (soc_top's own frame padding is outside cpu_core's rect, so
  // `.first()` + a small offset click misses every node and clears selection).
  const moduleNode = page.locator('g.node--module').last();
  const moduleBox = await moduleNode.boundingBox();
  if (!moduleBox) throw new Error('no bbox for module');
  await page.mouse.click(moduleBox.x + 10, moduleBox.y + 10);
  await page.waitForTimeout(300);
  const handleCountModule = await page.locator('.node__handle').count();

  await page.screenshot({ path: 'test-results/p0-resize-handles-check.png' });

  expect(handleCountFixed).toBe(0);
  expect(handleCountModule).toBeGreaterThan(0);
});
