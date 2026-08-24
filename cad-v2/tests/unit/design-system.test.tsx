import { readFile } from 'node:fs/promises';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { Box } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { ProblemsRow, Splitter, Tabs, ToolbarButton, TreeItem, designTokens } from '../../packages/design-system/src/index';

describe('CAD design-system contract', () => {
  it('defines every required token category as an immutable source of truth', () => {
    expect(Object.isFrozen(designTokens)).toBe(true);
    expect(designTokens).toHaveProperty('spacing');
    expect(designTokens).toHaveProperty('typography.family');
    expect(designTokens).toHaveProperty('typography.size');
    expect(designTokens).toHaveProperty('typography.lineHeight');
    expect(designTokens).toHaveProperty('border.hairline');
    expect(designTokens).toHaveProperty('border.radius');
    expect(designTokens).toHaveProperty('controls.toolbarButton');
    expect(designTokens).toHaveProperty('layout.ribbonHeight');
    expect(designTokens).toHaveProperty('layout.leftPanel');
    expect(designTokens).toHaveProperty('color.focus');
    expect(designTokens).toHaveProperty('zIndex.tooltip');
  });

  it('keeps component colors behind named CSS tokens', async () => {
    const css = await readFile(new URL('../../packages/design-system/src/styles.css', import.meta.url), 'utf8');
    const componentRules = css.slice(css.indexOf('}') + 1);
    expect(componentRules).not.toMatch(/#[0-9a-f]{3,8}/i);
    expect(css).toContain('--cad-ribbon-height: 104px');
    expect(css).toContain('--cad-toolbar-button: 36px');
  });

  it('renders required semantic roles and state attributes without a browser DOM', () => {
    const html = renderToStaticMarkup(<>
      <ToolbarButton icon={<Box />} label="Insert symbol" selected />
      <Tabs ariaLabel="Inspector" value="properties" items={[{ id: 'properties', label: 'Properties' }]} />
      <div role="tree"><TreeItem label="top" selected expanded /></div>
      <ProblemsRow severity="error" code="TEST" message="Problem" />
      <Splitter />
    </>);
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('role="tablist"');
    expect(html).toContain('role="treeitem"');
    expect(html).toContain('role="separator"');
    expect(html).toContain('aria-orientation="vertical"');
    expect(html).toContain('aria-valuenow="50"');
  });
});
