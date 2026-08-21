/**
 * DiagramView の選択枠テスト (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.4/§5.6、PR-2の一部)。
 *
 * 選択枠が固定の `node.rect ± 6px` ではなく、PR-1で実装した
 * `symbolGeometryOf().selectionBounds` (実形状の外接矩形、+3px の視覚余白) を
 * 使うことを確かめる。DFF は本体がリード線ぶん (LEAD=8px) だけ node.rect より
 * 内側に収まるため、選択枠は従来の `node.rect.w + 6` より確実に狭くなる。
 */

/// <reference types="vitest" />
// @vitest-environment jsdom

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { loadProject, type FileReader } from '../../src/core/document/load';
import { layoutDiagram } from '../../src/core/layout/layout';
import { resolveLayoutSettings, type LayoutSettings } from '../../src/core/layout/settings';
import { flatten, type DiagramLayout } from '../../src/core/layout/types';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import { DiagramView } from '../../src/render/DiagramView';

registerBuiltinSymbols();

afterEach(() => {
  cleanup();
});

const ROOT = process.cwd();
const read: FileReader = (p) => readFile(path.join(ROOT, p), 'utf8');

async function buildLayout(): Promise<{ layout: DiagramLayout; settings: LayoutSettings }> {
  const loaded = await loadProject('examples/project.json', read, {
    portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
  });
  const layout = layoutDiagram(loaded.model, loaded.resolved.drawing, loaded.issues);
  if (!layout) throw new Error('layoutDiagram() returned undefined');
  return { layout, settings: resolveLayoutSettings(loaded.resolved.drawing) };
}

describe('DiagramView 選択枠', () => {
  it('DFFの選択枠は node.rect+6px より狭い (実形状のselectionBoundsを使う)', async () => {
    const { layout, settings } = await buildLayout();
    const ffNode = flatten(layout.root).find((n) => n.symbol.type === 'ff');
    expect(ffNode, 'ff node should exist in soc_top sample').toBeDefined();

    const { container } = render(
      <svg>
        <DiagramView layout={layout} settings={settings} selection={new Set([ffNode!.id])} />
      </svg>,
    );

    const selectionRect = container.querySelector('.node__selection');
    expect(selectionRect, 'selection rect should render for the selected DFF').not.toBeNull();

    const width = Number(selectionRect!.getAttribute('width'));
    const height = Number(selectionRect!.getAttribute('height'));
    const oldFlatWidth = ffNode!.rect.w + 6;
    const oldFlatHeight = ffNode!.rect.h + 6;

    expect(width, 'DFF selection width should be tighter than the old flat node.rect+6').toBeLessThan(
      oldFlatWidth,
    );
    // 高さは bottom port が無い限り LEAD で縮まないため、幅だけ厳密に確認する
    expect(height).toBeLessThanOrEqual(oldFlatHeight);
  });

  it('選択されていないノードには .node__selection が無い', async () => {
    const { layout, settings } = await buildLayout();
    const { container } = render(
      <svg>
        <DiagramView layout={layout} settings={settings} selection={new Set()} />
      </svg>,
    );
    expect(container.querySelector('.node__selection')).toBeNull();
  });
});
