/**
 * Phase 11 §11.0/§11.5: Instance 単位 (`#id`) の Style Rule が実際に描画へ反映される
 * ことの Production 検証 (実 `loadProject` → 実 `layoutDiagram`)。
 *
 * これまで `#id { fill: ... }` は Parser/Cascade/Serializer までは通っても
 * `compileToDrawingJson` が Instance 単位の Rule を明示的にスキップしており、
 * 描画には一切反映されない Orphan 実装だった (Phase 11 §11.0 監査で発見)。
 * `compile.ts` の `applyInstanceStyleOverrides` (→ `drawing.symbolOverrides[id]`) と
 * `layout.ts` の `styleOverrideFor` (→ `instantiate()` へ渡す SymbolStyle を Instance
 * 単位で上書き) を追加してこれを解消した。ここでは同じ type の2つの Symbol
 * インスタンスのうち片方だけに `#id` Rule を当て、実際に描画結果 (SvgNode の
 * fill 属性) が個体差として現れることを確認する。
 */
import { describe, expect, it } from 'vitest';

import { IssueCollector } from '../../src/core/issues/issues';
import { loadProject, type FileReader } from '../../src/core/document/load';
import { layoutDiagram } from '../../src/core/layout/layout';
import type { LayoutNode } from '../../src/core/layout/types';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import type { SvgNode } from '../../src/core/symbols/types';

registerBuiltinSymbols();

const PROJECT = `{
  "format": "semiconductor-diagram-project",
  "version": "2.0",
  "topModule": "top",
  "circuits": ["circuit.json"],
  "stylesheets": ["diagram.css"]
}`;

const CIRCUIT = `{
  "format": "semiconductor-circuit",
  "version": "2.0",
  "topModule": "top",
  "moduleDefinitions": [{
    "moduleName": "top",
    "ports": [{ "name": "CLK", "direction": "input", "width": 1, "role": "clock" }],
    "symbols": [
      { "id": "ff-A", "type": "ff", "variant": "dff", "instanceName": "u_ffA" },
      { "id": "ff-B", "type": "ff", "variant": "dff", "instanceName": "u_ffB" }
    ],
    "nets": [{ "name": "clk", "endpoints": ["$self.CLK", "u_ffA.CLK", "u_ffB.CLK"] }]
  }]
}`;

// ff-A だけを instance-id で狙い撃つ。type-level には何も書かない (両方とも
// デフォルトの fill/stroke になるはずのところを、ff-A だけ変える)
const DIAGRAM_CSS = `#ff-A { fill: #ff0000; stroke: #00ff00; }\n`;

function makeReader(files: Record<string, string>): FileReader {
  return async (p: string) => {
    const t = files[p];
    if (t === undefined) throw new Error(`not found: ${p}`);
    return t;
  };
}

function findFillStroke(node: SvgNode | undefined): { fill?: string; stroke?: string } | undefined {
  if (!node) return undefined;
  const fill = node.attrs?.['fill'];
  const stroke = node.attrs?.['stroke'];
  if (typeof fill === 'string' && fill !== 'none') return { fill, stroke: stroke as string | undefined };
  for (const child of node.children ?? []) {
    const found = findFillStroke(child);
    if (found) return found;
  }
  return undefined;
}

describe('Instance 単位 (#id) Style Rule の Production 反映', () => {
  it('#id で狙った Symbol インスタンスだけ fill/stroke が変わり、同じ type の別インスタンスは既定値のまま', async () => {
    const read = makeReader({ 'project.json': PROJECT, 'circuit.json': CIRCUIT, 'diagram.css': DIAGRAM_CSS });
    const loaded = await loadProject('project.json', read, {
      portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
    });
    expect(loaded.issues.bySeverity('error')).toHaveLength(0);

    const issues = new IssueCollector();
    const layout = layoutDiagram(loaded.model, loaded.resolved.drawing, issues)!;
    const nodes = layout.flat;

    const ffA = nodes.find((n: LayoutNode) => n.id === 'ff-A');
    const ffB = nodes.find((n: LayoutNode) => n.id === 'ff-B');
    expect(ffA?.instance).toBeDefined();
    expect(ffB?.instance).toBeDefined();

    const styleA = findFillStroke(ffA!.instance!.node);
    const styleB = findFillStroke(ffB!.instance!.node);

    expect(styleA?.fill).toBe('#ff0000');
    expect(styleA?.stroke).toBe('#00ff00');
    // 同じ type (ff) の別インスタンスは #id Rule の影響を受けず、既定値のまま
    expect(styleB?.fill).not.toBe('#ff0000');
    expect(styleB?.stroke).not.toBe('#00ff00');
    expect(styleB?.fill).toBe(DEFAULT_SYMBOL_STYLE.fills.sequential);
    expect(styleB?.stroke).toBe(DEFAULT_SYMBOL_STYLE.stroke);
  });
});
