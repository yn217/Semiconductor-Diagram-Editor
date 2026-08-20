import { expect, test } from '@playwright/test';

async function openFeaturedSample(page: import('@playwright/test').Page, name: RegExp) {
  await page.goto('/');
  await page.getByRole('button', { name }).click();
  await page.locator('svg.canvas').waitFor({ state: 'visible' });
}

test('GUI improvements: CSS editor, zoom controls, persistent Zoom Area', async ({ page }) => {
  await openFeaturedSample(page, /CSSカスケードとテーマ/);

  const canvas = page.locator('svg.canvas');
  const initialViewBox = await canvas.getAttribute('viewBox');
  const undo = page.getByRole('button', { name: '元に戻す' });
  await expect(undo).toBeDisabled();

  await page.getByRole('button', { name: 'Zoom In' }).click();
  await expect.poll(() => canvas.getAttribute('viewBox')).not.toBe(initialViewBox);
  await page.getByRole('button', { name: 'Zoom Out' }).click();
  await expect(undo).toBeDisabled();

  await page.getByRole('button', { name: /Zoom Area/ }).click();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width * 0.2, box!.y + box!.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width * 0.65, box!.y + box!.height * 0.65, { steps: 5 });
  await page.mouse.up();
  await expect(canvas).toHaveClass(/canvas--zoom-area/);
  await page.keyboard.press('Escape');
  await expect(canvas).toHaveClass(/canvas--select/);

  await page.getByRole('button', { name: 'CSS編集' }).click();
  await expect(page.getByRole('button', { name: 'diagram.css' })).toHaveClass(/is-active/);
  const editor = page.locator('.monaco-editor').first();
  await editor.waitFor({ state: 'visible' });
  await editor.click({ position: { x: 120, y: 80 } });
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\nsymbol#style-ff { stroke-width: 3; }');
  await page.waitForTimeout(650);
  await page.getByRole('button', { name: '適用' }).click();
  await expect(page.locator('.status')).toContainText('CSS 編集');
  await expect(undo).toBeEnabled();
  await undo.click();
  await page.getByRole('button', { name: 'やり直す' }).click();
  await expect(page.locator('.status')).toContainText('やり直す: CSS 編集');
});

test('GUI improvements: Ctrl multi-select, alignment, one-step Undo', async ({ page }) => {
  await page.goto('/');
  await page.getByText('既存サンプルを開く').click();
  await page.getByRole('button', { name: /標準サンプル/ }).click();
  const symbols = page.locator('g.node--symbol');
  await expect(symbols.first()).toBeVisible();

  await symbols.nth(0).click();
  await symbols.nth(1).click({ modifiers: ['Control'] });
  await expect(page.locator('.status')).toContainText('選択 2');

  const alignLeft = page.getByRole('button', { name: '左揃え' });
  await expect(alignLeft).toBeEnabled();
  await alignLeft.click();
  const undo = page.getByRole('button', { name: '元に戻す' });
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(page.locator('.status')).toContainText('元に戻す: 整列');
});

test('GUI improvements: marquee selects fully-contained objects', async ({ page }) => {
  await page.goto('/');
  await page.getByText('既存サンプルを開く').click();
  await page.getByRole('button', { name: /標準サンプル/ }).click();

  const rootModule = page.locator('g.node--module').first();
  await expect(rootModule).toBeVisible();
  const rootBox = await rootModule.boundingBox();
  expect(rootBox).not.toBeNull();

  await page.mouse.move(rootBox!.x + 4, rootBox!.y + 4);
  await page.mouse.down();
  await page.mouse.move(rootBox!.x + rootBox!.width - 4, rootBox!.y + rootBox!.height - 4, { steps: 12 });
  await page.mouse.up();

  await expect(page.locator('.status')).toContainText(/選択 [2-9]\d*/);
  await expect(page.getByRole('button', { name: '左揃え' })).toBeEnabled();
});

test('GUI improvements: explicit Window/Crossing range selection persists', async ({ page }) => {
  await page.goto('/');
  await page.getByText('既存サンプルを開く').click();
  await page.getByRole('button', { name: /標準サンプル/ }).click();
  const canvas = page.locator('svg.canvas');
  const root = page.locator('g.node--module').first();
  const box = await root.boundingBox();
  expect(box).not.toBeNull();

  await page.getByRole('button', { name: '範囲選択' }).click();
  await page.mouse.move(box!.x + 5, box!.y + 5);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width * 0.7, box!.y + box!.height * 0.7, { steps: 8 });
  await expect(canvas.locator('.canvas__marquee-preview--window')).toBeVisible();
  await page.mouse.up();
  await expect(canvas).toHaveClass(/canvas--range-select/);

  await page.mouse.move(box!.x + box!.width - 5, box!.y + 5);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width * 0.3, box!.y + box!.height * 0.3, { steps: 8 });
  await expect(canvas.locator('.canvas__marquee-preview--crossing')).toBeVisible();
  await page.mouse.up();
  await expect(canvas).toHaveClass(/canvas--range-select/);
});

test('GUI improvements: Canvas/Tree hierarchy DnD and invalid cycle feedback', async ({ page }) => {
  await openFeaturedSample(page, /階層とModule表示/);

  const canvasSymbol = page.locator('g.node--symbol', { hasText: 'u_config_ff' }).first();
  const target = page.locator('[data-module-drop-target="hierarchy_core"]').first();
  await expect(canvasSymbol).toBeVisible();
  await expect(target).toBeVisible();
  const sourceBox = await canvasSymbol.boundingBox();
  const targetBox = await target.boundingBox();
  expect(sourceBox).not.toBeNull();
  expect(targetBox).not.toBeNull();
  await page.mouse.move(sourceBox!.x + sourceBox!.width / 2, sourceBox!.y + sourceBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox!.x + targetBox!.width / 2, targetBox!.y + targetBox!.height / 2, { steps: 10 });
  await expect(target).toHaveClass(/is-drop-target-valid/);
  await page.mouse.up();
  await expect(page.locator('.status')).toContainText('Moved 1 symbol to Definition hierarchy_core');

  await page.getByRole('button', { name: '元に戻す' }).click();
  await expect(page.locator('.status')).toContainText('元に戻す: 階層移動');

  const treeSource = page.getByTitle('u_config_ff').locator('..');
  await treeSource.dragTo(target);
  await expect(page.locator('.status')).toContainText('Moved 1 symbol to Definition hierarchy_core');
  await page.getByRole('button', { name: '元に戻す' }).click();

  const cycleSource = page.locator('[data-module-drop-target="hierarchy_core"]').first();
  const descendantTarget = page.locator('[data-module-drop-target="register_interface"]').first();
  await cycleSource.dragTo(descendantTarget);
  await expect(page.locator('.status')).toContainText('Cannot move to register_interface');
});
