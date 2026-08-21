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

test('Connect tool commits a valid output-to-input drop as one Undo step', async ({ page }) => {
  await openSampleProject(page);
  await waitForSymbol(page);
  await page.getByRole('button', { name: '接続', exact: true }).click();

  const ports = page.locator('rect.port__hit-area');
  await expect(ports.first()).toBeVisible({ timeout: 5000 });
  const pair = await ports.evaluateAll((elements) => {
    const records = elements.map((element) => ({
      endpoint: element.getAttribute('data-endpoint'),
      module: element.getAttribute('data-module'),
      direction: element.getAttribute('data-direction'),
      width: element.getAttribute('data-width'),
      rect: element.getBoundingClientRect().toJSON(),
    }));
    for (const source of records) {
      if (source.direction !== 'output') continue;
      const destination = records.find((candidate) => candidate.module === source.module && candidate.direction === 'input' && candidate.width === source.width);
      if (destination) return { source, destination };
    }
    return undefined;
  });
  expect(pair).toBeDefined();

  await page.mouse.move(pair!.source.rect.x + pair!.source.rect.width / 2, pair!.source.rect.y + pair!.source.rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(pair!.destination.rect.x + pair!.destination.rect.width / 2, pair!.destination.rect.y + pair!.destination.rect.height / 2, { steps: 8 });
  await page.mouse.up();

  await expect(page.getByText(/接続完了:/)).toBeVisible();
  await expect(page.getByRole('button', { name: '元に戻す' })).toBeEnabled();
  await page.getByRole('button', { name: '元に戻す' }).click();
  await expect(page.getByRole('button', { name: '元に戻す' })).toBeDisabled();
});

test('Connect tool rejects a width-mismatched drop without history', async ({ page }) => {
  await openSampleProject(page);
  await waitForSymbol(page);
  await page.getByRole('button', { name: '接続', exact: true }).click();

  const ports = page.locator('rect.port__hit-area');
  await expect(ports.first()).toBeVisible({ timeout: 5000 });
  const pair = await ports.evaluateAll((elements) => {
    const records = elements.map((element) => ({
      module: element.getAttribute('data-module'),
      direction: element.getAttribute('data-direction'),
      width: element.getAttribute('data-width'),
      rect: element.getBoundingClientRect().toJSON(),
    }));
    for (const source of records) {
      if (source.direction !== 'output') continue;
      const destination = records.find((candidate) => candidate.module === source.module && candidate.direction === 'input' && candidate.width !== source.width);
      if (destination) return { source, destination };
    }
    return undefined;
  });
  expect(pair).toBeDefined();

  await page.mouse.move(pair!.source.rect.x + pair!.source.rect.width / 2, pair!.source.rect.y + pair!.source.rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(pair!.destination.rect.x + pair!.destination.rect.width / 2, pair!.destination.rect.y + pair!.destination.rect.height / 2, { steps: 8 });
  await page.mouse.up();

  await expect(page.locator('.status')).toContainText('接続不可');
  expect(await isUndoEnabled(page)).toBe(false);
});
