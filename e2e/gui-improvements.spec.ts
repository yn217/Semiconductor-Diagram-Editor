import { expect, test } from '@playwright/test';

async function openFeaturedSample(page: import('@playwright/test').Page, name: RegExp) {
  await page.goto('/');
  await page.getByRole('button', { name }).click();
  await page.locator('svg.canvas').waitFor({ state: 'visible' });
}

test('GUI improvements: right-clicking a rendered net adds and undoes a Junction', async ({ page }) => {
  await openFeaturedSample(page, /配線とJunction/);
  const point = await page.locator('.edge__line').nth(1).evaluate((element) => {
    const line = element as SVGPolylineElement;
    const points = Array.from(line.points).map((p) => ({ x: p.x, y: p.y }));
    const p = { x: (points[0]!.x + points[1]!.x) / 2, y: (points[0]!.y + points[1]!.y) / 2 };
    const screen = new DOMPoint(p.x, p.y).matrixTransform(line.getScreenCTM()!);
    return { x: screen.x, y: screen.y };
  });
  const before = await page.locator('.edge__junction').count();
  await page.mouse.click(point.x, point.y, { button: 'right' });
  await expect.poll(() => page.locator('.edge__junction').count()).toBe(before + 1);
  await page.getByRole('button', { name: '元に戻す' }).click();
  await expect.poll(() => page.locator('.edge__junction').count()).toBe(before);
});

test('GUI improvements: Junction drag survives Undo and Redo', async ({ page }) => {
  await openFeaturedSample(page, /配線とJunction/);
  const point = await page.locator('.edge__line').nth(1).evaluate((element) => {
    const line = element as SVGPolylineElement;
    const points = Array.from(line.points).map((p) => ({ x: p.x, y: p.y }));
    const p = { x: (points[0]!.x + points[1]!.x) / 2, y: (points[0]!.y + points[1]!.y) / 2 };
    const screen = new DOMPoint(p.x, p.y).matrixTransform(line.getScreenCTM()!);
    return { x: screen.x, y: screen.y };
  });
  const before = await page.locator('.edge__junction').count();
  await page.mouse.click(point.x, point.y, { button: 'right' });
  await expect.poll(() => page.locator('.edge__junction').count()).toBe(before + 1);

  const marker = page.locator('.edge__junction').last();
  const original = await marker.boundingBox();
  expect(original).not.toBeNull();
  const moved = { x: original!.x + 26, y: original!.y + 18 };
  await page.mouse.move(original!.x + original!.width / 2, original!.y + original!.height / 2);
  await page.mouse.down();
  await page.mouse.move(moved.x, moved.y, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('.status')).toContainText('Junction 移動');
  await expect.poll(() => page.locator('.edge__junction').count()).toBe(before + 1);

  await page.getByRole('button', { name: '元に戻す' }).click();
  await expect.poll(() => page.locator('.edge__junction').count()).toBe(before + 1);
  const afterUndo = await page.locator('.edge__junction').last().boundingBox();
  expect(afterUndo).not.toBeNull();
  expect(Math.abs(afterUndo!.x - original!.x)).toBeLessThan(3);
  expect(Math.abs(afterUndo!.y - original!.y)).toBeLessThan(3);

  await page.getByRole('button', { name: 'やり直す' }).click();
  await expect(page.locator('.status')).toContainText('やり直す: Junction 移動');
  const afterRedo = await page.locator('.edge__junction').last().boundingBox();
  expect(afterRedo).not.toBeNull();
  // The displayed junction is re-resolved against the routed path, so its
  // final pixel position can differ from the pointer target. It must,
  // however, be restored to the moved state rather than the original state.
  expect(Math.hypot(afterRedo!.x - original!.x, afterRedo!.y - original!.y)).toBeGreaterThan(8);
});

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

test('GUI improvements: Insert / Connect mode / Style do not move unrelated geometry', async ({ page }) => {
  await page.goto('/');
  await page.getByText('既存サンプルを開く').click();
  await page.getByRole('button', { name: /標準サンプル/ }).click();
  await page.locator('g.node--symbol').first().waitFor({ state: 'visible' });

  const snapshot = async () => page.evaluate(() => {
    const scene = window.__CAD_DEBUG__?.getScene?.();
    return Object.fromEntries((scene?.symbols ?? []).map((symbol) => [symbol.id, symbol.bounds]));
  });
  const before = await snapshot();

  // Insert is a real mutation, but it must not re-layout existing symbols.
  await page.getByRole('button', { name: '挿入' }).click();
  await page.getByTitle('AND を挿入').click();
  await expect(page.locator('.status')).toContainText('挿入');
  const afterInsert = await snapshot();
  for (const [id, bounds] of Object.entries(before)) expect(afterInsert[id], id).toEqual(bounds);

  // Entering and cancelling Connect mode is intentionally non-mutating.
  await page.getByRole('button', { name: 'ホーム' }).click();
  await page.getByRole('button', { name: '接続' }).click();
  await expect(page.locator('svg.canvas')).toHaveClass(/canvas--connect/);
  await page.locator('svg.canvas').focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('svg.canvas')).toHaveClass(/canvas--select/);

  // Style is appearance-only: document geometry of every pre-existing symbol stays exact.
  const styleTarget = page.locator('g.node--symbol', { hasText: 'u_mux0' }).first();
  if (await styleTarget.count()) {
    await styleTarget.click();
    await page.getByRole('button', { name: '図形の書式' }).click();
    const fill = page.getByLabel('Fill color');
    await fill.evaluate((input) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, '#ffcc00');
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.waitForTimeout(250);
  }
  const afterStyle = await snapshot();
  for (const [id, bounds] of Object.entries(afterInsert)) {
    if (id in before) expect(afterStyle[id], id).toEqual(bounds);
  }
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

test('GUI improvements: port drag/drop shows preview, creates one net, and undoes', async ({ page }) => {
  await page.goto('/');
  await page.getByText('既存サンプルを開く').click();
  await page.getByRole('button', { name: /標準サンプル/ }).click();
  await page.locator('svg.canvas').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '接続' }).click();

  const points = await page.evaluate(() => {
    const debug = window.__CAD_DEBUG__ as any;
    const scene = debug?.getScene?.() as any;
    const layout = debug?.getLayout?.() as any;
    const svg = document.querySelector('svg.canvas') as SVGSVGElement;
    let source: any;
    let target: any;
    const nodes = (layout?.flat ?? []).filter((node: any) => node.kind === 'symbol');
    for (const sourceNode of nodes) {
      for (const sourcePort of sourceNode.ports?.values?.() ?? []) {
        if (sourcePort.port.direction !== 'output') continue;
        for (const targetNode of nodes) {
          if (targetNode.id === sourceNode.id || targetNode.moduleName !== sourceNode.moduleName) continue;
          for (const targetPort of targetNode.ports?.values?.() ?? []) {
            if (targetPort.port.direction !== 'input' || targetPort.port.width !== sourcePort.port.width || targetPort.port.name === 'I0') continue;
            const sourceGeometry = debug.getPortGeometry(sourceNode.id, sourcePort.port.name);
            const targetGeometry = debug.getPortGeometry(targetNode.id, targetPort.port.name);
            if (sourceGeometry?.at && targetGeometry?.at) { source = sourceGeometry; target = targetGeometry; break; }
          }
          if (source && target) break;
        }
        if (source && target) break;
      }
      if (source && target) break;
    }
    if (!source || !target) throw new Error('標準サンプルにoutput/input portがありません');
    const toClient = (port: any) => {
      const p = svg.createSVGPoint();
      p.x = port.at.x; p.y = port.at.y;
      const screen = p.matrixTransform(svg.getScreenCTM()!);
      return { x: screen.x, y: screen.y };
    };
    return { source: toClient(source), target: toClient(target) };
  });

  const before = await page.evaluate(() => JSON.stringify(window.__CAD_DEBUG__?.getScene?.()?.nets ?? []));
  await expect.poll(() => page.evaluate((point) => document.elementFromPoint(point.x, point.y)?.classList.contains('port__hit-area'), points.target)).toBe(true);
  await page.mouse.move(points.source.x, points.source.y);
  await page.mouse.down();
  await page.mouse.move((points.source.x + points.target.x) / 2, (points.source.y + points.target.y) / 2, { steps: 4 });
  await expect(page.locator('.connection-preview')).toBeVisible();
  await page.mouse.move(points.target.x, points.target.y, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('.connection-preview')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '元に戻す' })).toBeEnabled();
  await expect.poll(() => page.evaluate(() => JSON.stringify(window.__CAD_DEBUG__?.getScene?.()?.nets ?? []))).not.toBe(before);

  await page.getByRole('button', { name: '元に戻す' }).click();
  await expect.poll(() => page.evaluate(() => JSON.stringify(window.__CAD_DEBUG__?.getScene?.()?.nets ?? []))).toBe(before);
});

test('GUI improvements: Arrange preserves zoom and pan viewport', async ({ page }) => {
  await page.goto('/');
  await page.getByText('既存サンプルを開く').click();
  await page.getByRole('button', { name: /標準サンプル/ }).click();
  const canvas = page.locator('svg.canvas');
  await expect(canvas).toBeVisible();

  await page.getByRole('button', { name: 'Zoom In' }).click();
  const before = await canvas.getAttribute('viewBox');
  expect(before).toBeTruthy();

  const symbols = page.locator('g.node--symbol');
  await symbols.nth(0).click();
  await symbols.nth(1).click({ modifiers: ['Control'] });
  await page.getByRole('button', { name: '左揃え' }).click();
  await expect(canvas).toHaveAttribute('viewBox', before!);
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
