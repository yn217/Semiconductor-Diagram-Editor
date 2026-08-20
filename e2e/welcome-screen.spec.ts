/**
 * Welcome screen E2E coverage (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §15.2:
 * required E2E scope includes "起動とwelcome画面" — not previously covered
 * by any spec as a dedicated startup check).
 *
 * §11.1 (PRJ-001): the app must not auto-open SAMPLE_PROJECT_PATH at startup —
 * it shows a Welcome screen with an explicit choice instead.
 */

import { test, expect } from '@playwright/test';
import { waitForSymbol } from './helpers/common';

test.describe('Welcome screen', () => {
  test('起動時にサンプルを自動で開かず、Welcome画面を表示する', async ({ page }) => {
    await page.goto('/');

    // No sample should auto-load: no symbol nodes on the canvas yet.
    await expect(page.locator('g.node')).toHaveCount(0);

    // The Welcome screen's own controls are visible instead.
    await expect(page.getByRole('button', { name: '📁 プロジェクトフォルダを開く' })).toBeVisible();
    await expect(page.getByRole('button', { name: '✨ 新規プロジェクトを作成' })).toBeVisible();
    await expect(page.getByText('既存サンプルを開く')).toBeVisible();
  });

  test('Sample Galleryから機能別サンプルを開くと図が表示される', async ({ page }) => {
    await page.goto('/');
    // The default sample isn't `featured`; expand the collapsed gallery section first
    // (same pattern as helpers/common.ts openSampleProject()).
    await page.getByText('既存サンプルを開く').click();
    await page.getByRole('button', { name: /標準サンプル \(soc_top\)/ }).click();

    await waitForSymbol(page);
    const nodeCount = await page.locator('g.node').count();
    expect(nodeCount).toBeGreaterThan(0);

    // The Welcome screen's own controls are gone once a project is open.
    await expect(page.getByRole('button', { name: '✨ 新規プロジェクトを作成' })).not.toBeVisible();
  });
});
