import { test, expect } from '@playwright/test';
import { openSampleProject } from './helpers/common';

test.describe('selection lifecycle (P0 fix verification)', () => {
  test('click-only: selection persists after mouseup, outline visible', async ({ page }) => {
    await openSampleProject(page);
    await page.waitForLoadState('networkidle');
    await page.waitForSelector('g.node', { timeout: 5000 });
    await page.waitForTimeout(1000);

    const symbolLoc = page.locator('g.node--symbol').first();
    const box = await symbolLoc.boundingBox();
    if (!box) throw new Error('no bbox');
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    await page.mouse.move(cx, cy);
    await page.mouse.down();
    const selDuringDown = await page.evaluate(() => (window as any).__CAD_DEBUG__?.getSelection());
    await page.mouse.up();
    await page.waitForTimeout(300);
    const selAfterUp = await page.evaluate(() => (window as any).__CAD_DEBUG__?.getSelection());
    const hasOutline = await page.evaluate(() => !!document.querySelector('g.node.is-selected'));

    expect(selDuringDown.length).toBe(1);
    expect(selAfterUp).toEqual(selDuringDown);
    expect(hasOutline).toBe(true);

    await page.screenshot({ path: 'test-results/p0-selection-after-release.png' });
  });

  test('click-then-drag-then-release: selection persists', async ({ page }) => {
    await openSampleProject(page);
    await page.waitForLoadState('networkidle');
    await page.waitForSelector('g.node', { timeout: 5000 });
    await page.waitForTimeout(1000);

    const symbolLoc = page.locator('g.node--symbol').first();
    const box = await symbolLoc.boundingBox();
    if (!box) throw new Error('no bbox');
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 100, cy, { steps: 10 });
    const selDuringDrag = await page.evaluate(() => (window as any).__CAD_DEBUG__?.getSelection());
    await page.mouse.up();
    await page.waitForTimeout(300);
    const selAfterUp = await page.evaluate(() => (window as any).__CAD_DEBUG__?.getSelection());

    expect(selDuringDrag.length).toBe(1);
    expect(selAfterUp).toEqual(selDuringDrag);
  });

  test('ctrl+click toggles selection on and off', async ({ page }) => {
    await openSampleProject(page);
    await page.waitForLoadState('networkidle');
    await page.waitForSelector('g.node', { timeout: 5000 });
    await page.waitForTimeout(1000);

    const symbols = page.locator('g.node--symbol');
    const box0 = await symbols.nth(0).boundingBox();
    const box1 = await symbols.nth(1).boundingBox();
    if (!box0 || !box1) throw new Error('no bbox');

    await page.mouse.click(box0.x + box0.width / 2, box0.y + box0.height / 2);
    await page.waitForTimeout(200);
    let sel = await page.evaluate(() => (window as any).__CAD_DEBUG__?.getSelection());
    expect(sel.length).toBe(1);

    await page.keyboard.down('Control');
    await page.mouse.click(box1.x + box1.width / 2, box1.y + box1.height / 2);
    await page.keyboard.up('Control');
    await page.waitForTimeout(200);
    sel = await page.evaluate(() => (window as any).__CAD_DEBUG__?.getSelection());
    expect(sel.length).toBe(2);

    await page.keyboard.down('Control');
    await page.mouse.click(box1.x + box1.width / 2, box1.y + box1.height / 2);
    await page.keyboard.up('Control');
    await page.waitForTimeout(200);
    sel = await page.evaluate(() => (window as any).__CAD_DEBUG__?.getSelection());
    expect(sel.length).toBe(1);
  });

  test('blank canvas click clears selection', async ({ page }) => {
    await openSampleProject(page);
    await page.waitForLoadState('networkidle');
    await page.waitForSelector('g.node', { timeout: 5000 });
    await page.waitForTimeout(1000);

    const symbolLoc = page.locator('g.node--symbol').first();
    const box = await symbolLoc.boundingBox();
    if (!box) throw new Error('no bbox');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(200);
    let sel = await page.evaluate(() => (window as any).__CAD_DEBUG__?.getSelection());
    expect(sel.length).toBe(1);

    const svg = page.locator('svg.canvas');
    const svgBox = await svg.boundingBox();
    if (!svgBox) throw new Error('no svg bbox');
    await page.mouse.click(svgBox.x + 15, svgBox.y + 15);
    await page.waitForTimeout(200);
    sel = await page.evaluate(() => (window as any).__CAD_DEBUG__?.getSelection());
    expect(sel.length).toBe(0);
  });
});
