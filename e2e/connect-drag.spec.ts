import { test, expect } from '@playwright/test';
import { openSampleProject, waitForSymbol, isUndoEnabled } from './helpers/common';

test('Connect tool shows a drag preview and Escape cancels without history', async ({ page }) => {
  await openSampleProject(page);
  await waitForSymbol(page);
  await page.getByRole('button', { name: '接続', exact: true }).click();

  const ports = page.locator('rect.port__hit-area');
  await expect(ports.first()).toBeVisible({ timeout: 5000 });
  expect(await ports.count()).toBeGreaterThan(1);
  const source = await ports.nth(0).boundingBox();
  const destination = await ports.last().boundingBox();
  expect(source).not.toBeNull();
  expect(destination).not.toBeNull();

  await page.mouse.move(source!.x + source!.width / 2, source!.y + source!.height / 2);
  await page.mouse.down();
  await page.mouse.move(destination!.x + destination!.width / 2, destination!.y + destination!.height / 2, { steps: 5 });
  const preview = page.locator('line.connection-drag-preview');
  await expect(preview).toHaveCount(1);
  await expect(preview).toHaveAttribute('stroke', '#175cd3');

  await page.keyboard.press('Escape');
  await expect(page.locator('line.connection-drag-preview')).toHaveCount(0);
  expect(await isUndoEnabled(page)).toBe(false);
  await page.mouse.up();
});
