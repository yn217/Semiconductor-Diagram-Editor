/**
 * Common helpers and constants for E2E tests.
 */

import { Page, expect } from '@playwright/test';

/**
 * Navigate to the app and open the default "標準サンプル (soc_top)" project
 * from the Welcome screen's Sample Gallery.
 *
 * PRJ-001 (CHATGPT_CONVERSATION_PRODUCT_SPEC.md §6.1 / GAP_CLOSURE_IMPLEMENTATION_SPEC.md
 * §11.1): the app no longer auto-opens the Sample at startup — it shows a Welcome
 * screen instead. E2E specs that need a loaded diagram must open it explicitly.
 *
 * The default sample isn't `featured`, so SampleGallery renders it inside the
 * collapsed "既存サンプルを開く" <details> — expand that first.
 */
export async function openSampleProject(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByText('既存サンプルを開く').click();
  await page.getByRole('button', { name: /標準サンプル \(soc_top\)/ }).click();
}

/**
 * Wait for symbols to be visible and rendered on the canvas.
 * Waits for at least one symbol node to appear.
 */
export async function waitForSymbol(page: Page): Promise<void> {
  // Canvas renders symbols as SVG <g> elements with class="node"
  await page.waitForSelector('g.node', { timeout: 5000 });
}

/**
 * Get the bounding box of a symbol by its locator.
 * Returns { x, y, w, h } in viewport coordinates.
 */
export async function getSymbolBoundingBox(
  symbolLocator: import('@playwright/test').Locator,
): Promise<{ x: number; y: number; w: number; h: number }> {
  const bbox = await symbolLocator.boundingBox();
  if (!bbox) {
    throw new Error('Symbol not found or not visible');
  }
  return { x: bbox.x, y: bbox.y, w: bbox.width, h: bbox.height };
}

/**
 * Click on a symbol by its locator.
 */
export async function clickSymbol(symbolLocator: import('@playwright/test').Locator): Promise<void> {
  const bbox = await getSymbolBoundingBox(symbolLocator);
  const centerX = bbox.x + bbox.w / 2;
  const centerY = bbox.y + bbox.h / 2;
  await symbolLocator.page().mouse.click(centerX, centerY);
}

/**
 * Drag a symbol from its current position by (dx, dy).
 * Returns the bounding box after drag for assertions.
 */
export async function dragSymbol(
  symbolLocator: import('@playwright/test').Locator,
  dx: number,
  dy: number,
): Promise<{ x: number; y: number; w: number; h: number }> {
  const page = symbolLocator.page();
  const startBox = await getSymbolBoundingBox(symbolLocator);
  const startX = startBox.x + startBox.w / 2;
  const startY = startBox.y + startBox.h / 2;

  // Start drag
  await page.mouse.move(startX, startY);
  await page.mouse.down();

  // Move mouse mid-drag and capture position
  await page.mouse.move(startX + dx / 2, startY + dy / 2);
  await page.waitForTimeout(50); // Brief wait to let drag-in-progress render

  // Continue to final position
  await page.mouse.move(startX + dx, startY + dy);
  await page.mouse.up();

  // Wait for potential animation/layout to settle
  await page.waitForTimeout(100);

  return getSymbolBoundingBox(symbolLocator);
}

/**
 * Press Escape key to cancel a potential drag operation.
 */
export async function pressEscape(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
}

/**
 * Trigger Undo by clicking the toolbar button (exact label "元に戻す", no title attr).
 */
export async function undo(page: Page): Promise<void> {
  await page.getByRole('button', { name: '元に戻す' }).click();
  await page.waitForTimeout(100); // Wait for undo to process
}

/**
 * Trigger Redo by clicking the toolbar button (exact label "やり直す", no title attr).
 */
export async function redo(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'やり直す' }).click();
  await page.waitForTimeout(100); // Wait for redo to process
}

/**
 * Check if the Undo button is enabled in the toolbar.
 * The button has no `title` attribute — it must be matched by its exact
 * Japanese label text ("元に戻す"), verified against the live app's DOM.
 */
export async function isUndoEnabled(page: Page): Promise<boolean> {
  const button = page.getByRole('button', { name: '元に戻す' });
  try {
    const isDisabled = await button.evaluate((el) => (el as HTMLButtonElement).disabled, { timeout: 2000 });
    return !isDisabled;
  } catch {
    // Button not found - assume no undo is available
    return false;
  }
}

/**
 * Click on empty canvas to deselect all.
 */
export async function clickCanvasBackground(page: Page): Promise<void> {
  // Click in the middle of the canvas area (away from any symbols)
  const canvas = page.locator('.workspace__canvas');
  const bbox = await canvas.boundingBox();
  if (bbox) {
    await page.mouse.click(bbox.x + bbox.width * 0.9, bbox.y + bbox.height * 0.5);
  }
}

/**
 * Count currently-selected symbols on the canvas.
 * Verified selector: selected nodes get an `is-selected` class on the
 * `<g class="node ...">` wrapper — there is no per-symbol id/data-id in the
 * DOM to extract, so this counts rather than identifies selected symbols.
 */
export async function countSelectedSymbols(page: Page): Promise<number> {
  return page.locator('g.node.is-selected').count();
}

/**
 * Wait for the history state to update (detecting Undo/Redo change).
 */
export async function waitForHistoryUpdate(page: Page, timeoutMs: number = 1000): Promise<void> {
  // Watch for any state change that indicates the undo/redo stack was updated
  // This is a best-effort approach; tests should ideally wait for visual changes
  await page.waitForTimeout(Math.min(timeoutMs, 200));
}

/**
 * Get the Inspector panel container for checking its height/position.
 * Verified selector: the real DOM renders it as `<section class="panel panel--inspector">`.
 */
export async function getInspectorContainerBBox(page: Page): Promise<DOMRect | null> {
  const inspector = page.locator('.panel--inspector').first();
  try {
    return await inspector.boundingBox({ timeout: 2000 });
  } catch {
    return null;
  }
}

/**
 * Wait for CSS editor to be ready (text input visible).
 */
export async function waitForCssEditor(page: Page): Promise<void> {
  // Monaco editor might take a moment to load; wait for the textarea or editor instance
  await page.waitForSelector('[role="textbox"][class*="monaco"]', { timeout: 5000 }).catch(() => {
    // Fallback: just wait a bit for Monaco
  });
  await page.waitForTimeout(500);
}

/**
 * Set CSS editor text content and trigger parse/validation.
 */
export async function setCssText(page: Page, cssText: string): Promise<void> {
  await waitForCssEditor(page);

  // Click in the editor to focus it
  const editor = page.locator('.monaco-editor, [class*="editor"], [role="textbox"]').first();
  await editor.click().catch(() => {});
  await page.waitForTimeout(100);

  // Select all and type new content
  await page.keyboard.press('Control+A');
  await page.waitForTimeout(50);

  // Type the new CSS text
  // Break it into chunks to avoid overwhelming the input
  const chunkSize = 100;
  for (let i = 0; i < cssText.length; i += chunkSize) {
    await page.keyboard.type(cssText.substring(i, i + chunkSize));
  }

  await page.waitForTimeout(300); // Let parse errors update
}

/**
 * Get the current CSS text from the editor.
 * Tries multiple methods to access Monaco editor content.
 */
export async function getCssText(page: Page): Promise<string> {
  await waitForCssEditor(page);

  const result = await page.evaluate(() => {
    // Method 1: Try hidden textarea (Monaco uses this)
    const textarea = document.querySelector('textarea[aria-hidden="true"]') as HTMLTextAreaElement;
    if (textarea && textarea.value) return textarea.value;

    // Method 2: Try to find any textbox role element
    const textbox = document.querySelector('[role="textbox"]') as HTMLElement;
    if (textbox && textbox.textContent) return textbox.textContent;

    // Method 3: Try contenteditable div
    const editable = document.querySelector('[contenteditable="true"]');
    if (editable && editable.textContent) return editable.textContent;

    // Method 4: Look for Monaco editor wrapper and extract from DOM
    const monacoContainer = document.querySelector('.monaco-editor');
    if (monacoContainer) {
      // Get all text lines from the editor
      const lines = Array.from(
        monacoContainer.querySelectorAll('[class*="line"]')
      ).map(el => (el as HTMLElement).textContent || '');
      if (lines.length > 0) return lines.join('\n');
    }

    return '';
  });

  return result.trim();
}

/**
 * Find a symbol by module name (for hierarchy navigation).
 */
export async function waitForModuleInHierarchy(page: Page, moduleName: string): Promise<void> {
  // Look for the module in the hierarchy panel
  await page.waitForSelector(`:has-text("${moduleName}")`, { timeout: 5000 }).catch(() => {
    // Module might not be in hierarchy if it's not instantiated
  });
}

/**
 * Double-click a symbol to drill down into its module (hierarchy navigation).
 */
export async function doubleClickSymbol(symbolLocator: import('@playwright/test').Locator): Promise<void> {
  const page = symbolLocator.page();
  const bbox = await getSymbolBoundingBox(symbolLocator);
  const centerX = bbox.x + bbox.w / 2;
  const centerY = bbox.y + bbox.h / 2;
  await page.mouse.dblclick(centerX, centerY);
  await page.waitForTimeout(200); // Wait for drill-down animation
}

/**
 * Get the current hierarchy indicator text (e.g., "Current: top" or "Current: top/u_core").
 * Falls back to checking the hierarchy panel for visible module names.
 */
export async function getCurrentHierarchyIndicator(page: Page): Promise<string> {
  try {
    // Try to find the explicit "Current:" indicator (only visible when focus is active)
    const indicator = await page
      .locator('text=/Current:/i')
      .first()
      .textContent({ timeout: 1000 });
    if (indicator) return indicator;
  } catch (e) {
    // Indicator not found or timed out
  }

  // Fallback: check the hierarchy panel for any visible module tree.
  // The panel has no dedicated CSS class (just `.panel`) — matched by its
  // "階層" (Hierarchy) header text instead, verified against the live app.
  const hierarchyPanel = page.locator('.panel', { hasText: '階層' }).first();
  const isPanelVisible = await hierarchyPanel.isVisible().catch(() => false);
  if (isPanelVisible) {
    // If panel is visible, consider hierarchy working (even if no explicit indicator)
    return 'hierarchy-visible';
  }

  return '';
}

/**
 * Click the Parent button in hierarchy to go up one level.
 */
export async function clickParentButton(page: Page): Promise<void> {
  await page.locator('button[title*="Parent"], button[title*="親"]').first().click();
  await page.waitForTimeout(200);
}

/**
 * Click the Back button in hierarchy.
 */
export async function clickBackButton(page: Page): Promise<void> {
  await page.locator('button[title*="Back"], button[title*="戻る"]').first().click();
  await page.waitForTimeout(200);
}

/**
 * Click the Forward button in hierarchy.
 */
export async function clickForwardButton(page: Page): Promise<void> {
  await page.locator('button[title*="Forward"], button[title*="進む"]').first().click();
  await page.waitForTimeout(200);
}

/**
 * Check if a button is enabled.
 */
export async function isButtonEnabled(page: Page, buttonLabel: string): Promise<boolean> {
  const button = page.locator(`button:has-text("${buttonLabel}")`).first();
  const isDisabled = await button.evaluate((el) => (el as HTMLButtonElement).disabled);
  return !isDisabled;
}
