import { beforeAll, describe, expect, it } from 'vitest';

import { loadProject } from '../../src/core/document/load';
import { SAMPLES, sampleReader } from '../../src/core/io/sampleReader';
import { layoutDiagram } from '../../src/core/layout/layout';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import { parseStylesheet } from '../../src/core/style/parser';

const FEATURE_IDS = [
  'feature-samples/style-cascade',
  'feature-samples/routing-junctions',
  'feature-samples/hierarchy',
  'feature-samples/icg-modes',
] as const;

beforeAll(() => registerBuiltinSymbols());

async function loadFeature(id: (typeof FEATURE_IDS)[number]) {
  const entry = SAMPLES.find((sample) => sample.id === id);
  expect(entry, `${id} がSample Registryに存在しない`).toBeDefined();
  expect(entry!.featured).toBe(true);
  expect(entry!.hasCss).toBe(true);
  return loadProject(entry!.projectPath, sampleReader, {
    portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
  });
}

describe('機能別JSON + CSSサンプル', () => {
  it('sampleReaderはCSS本文を同梱し、SSS Parserが全Ruleを読める', async () => {
    const css = await sampleReader('examples/feature-samples/style-cascade.css');
    const sheet = parseStylesheet(css);

    expect(css).toContain('#style-ff');
    expect(sheet.errors).toEqual([]);
    expect(sheet.rules.length).toBeGreaterThanOrEqual(8);
  });

  it.each(FEATURE_IDS)('%s はCSSを含み、Errorなしで読み込める', async (id) => {
    const loaded = await loadFeature(id);
    layoutDiagram(loaded.model, loaded.resolved.drawing, loaded.issues, {});
    expect(loaded.issues.bySeverity('error')).toEqual([]);
    const warnings = loaded.issues.bySeverity('warning');
    expect(warnings, JSON.stringify(warnings, null, 2)).toEqual([]);
  });

  it('style-cascadeはtype、tag、Stable IDのCSSを解決する', async () => {
    const loaded = await loadFeature('feature-samples/style-cascade');
    const drawing = loaded.resolved.drawing;

    expect(drawing.canvas?.background).toBe('#f8fafc');
    expect(drawing.symbols?.fills).toMatchObject({
      mux: '#dbeafe',
      sequential: '#fef3c7',
      logic: '#dcfce7',
      memory: '#ede9fe',
      cdc: '#cffafe',
    });
    expect(drawing.symbolOverrides?.['style-ff']).toMatchObject({
      fill: '#fecdd3',
      stroke: '#be123c',
      strokeWidth: 2.5,
    });
  });

  it('routing-junctionsはWaypoint、Junction径、clock visibilityを解決する', async () => {
    const loaded = await loadFeature('feature-samples/routing-junctions');
    const drawing = loaded.resolved.drawing;

    expect(drawing.junctions?.diameter).toBe(9);
    expect(drawing.signalVisibility?.clock).toBe('full');
    expect(drawing.layoutNetOverrides?.['a_fanout']).toEqual([
      { x: 180, y: 185 },
      { x: 180, y: 305 },
    ]);
    const routingModule = loaded.model.modules.get('routing_demo');
    expect(routingModule?.nets.find((net) => net.name === 'a_fanout')?.junctions).toHaveLength(1);
  });

  it('hierarchyはJSONからModule presentationを読み込む', async () => {
    const loaded = await loadFeature('feature-samples/hierarchy');

    expect(loaded.layoutModulePresentation).toMatchObject({
      'hier-core': 'expanded',
      'hier-regif': 'expanded',
    });
    expect(loaded.model.modules.has('hierarchy_core')).toBe(true);
    expect(loaded.model.modules.has('register_interface')).toBe(true);
  });

  it('icg-modesは3つのdisplayModeとID別CSSを保持する', async () => {
    const loaded = await loadFeature('feature-samples/icg-modes');
    const module = loaded.model.modules.get('icg_modes_demo');
    const modes = module?.symbols.map((symbol) => symbol.properties['displayMode']);

    expect(modes).toEqual(['compact', 'standard', 'detailed']);
    expect(loaded.resolved.drawing.symbolOverrides?.['icg-detailed']).toMatchObject({
      fill: '#ede9fe',
      stroke: '#6d28d9',
      strokeWidth: 2,
    });
  });
});
