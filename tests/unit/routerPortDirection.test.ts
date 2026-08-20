import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { countPortDirectionViolations } from '../../src/core/routing/orthogonal';
import { IssueCollector } from '../../src/core/issues/issues';
import { loadProject } from '../../src/core/document/load';
import { layoutDiagram } from '../../src/core/layout/layout';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';

registerBuiltinSymbols();

describe('router port direction scoring', () => {
  it.each([
    ['right', { x: 1, y: 0 }, { x: 0, y: 0 }, { x: 20, y: 0 }],
    ['left', { x: -1, y: 0 }, { x: 20, y: 0 }, { x: 0, y: 0 }],
    ['down', { x: 0, y: 1 }, { x: 0, y: 0 }, { x: 0, y: 20 }],
    ['up', { x: 0, y: -1 }, { x: 0, y: 20 }, { x: 0, y: 0 }],
  ])('%s source departure follows its normal', (_name, normal, sourceAt, destinationAt) => {
    expect(countPortDirectionViolations(
      [sourceAt, destinationAt],
      { at: sourceAt, normal },
    )).toBe(0);
  });

  it.each([
    ['right', { x: 1, y: 0 }, { x: 0, y: 0 }, { x: 20, y: 0 }],
    ['left', { x: -1, y: 0 }, { x: 20, y: 0 }, { x: 0, y: 0 }],
    ['down', { x: 0, y: 1 }, { x: 0, y: 0 }, { x: 0, y: 20 }],
    ['up', { x: 0, y: -1 }, { x: 0, y: 20 }, { x: 0, y: 0 }],
  ])('%s destination approach follows the destination normal in reverse', (_name, normal, sourceAt, destinationAt) => {
    expect(countPortDirectionViolations(
      [sourceAt, destinationAt],
      undefined,
      { at: destinationAt, normal: { x: -normal.x, y: -normal.y } },
    )).toBe(0);
  });

  it('counts backward departure and backward destination approach', () => {
    expect(countPortDirectionViolations(
      [{ x: 0, y: 0 }, { x: 0, y: 20 }, { x: 20, y: 20 }],
      { at: { x: 0, y: 0 }, normal: { x: 1, y: 0 } },
      { at: { x: 20, y: 20 }, normal: { x: 0, y: 1 } },
    )).toBe(2);
  });

  it('keeps the concrete ICG GCLK -> SRAM CLK route forward', async () => {
    const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
    const loaded = await loadProject('examples/feature-showcase/memory-clock.project.json', (file) => readFile(path.join(root, file), 'utf8'), {
      portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
    });
    const issues = new IssueCollector();
    const layout = layoutDiagram(loaded.model, loaded.resolved.drawing, issues)!;
    const source = layout.flat.find((node) => node.instanceName === 'u_icg_test')!;
    const destination = layout.flat.find((node) => node.instanceName === 'u_sram1p')!;
    const edge = layout.root.edges.find((item) => item.net.name === 'gclk');
    expect(source?.ports.get('GCLK')?.normal).toEqual({ x: 1, y: 0 });
    expect(destination?.ports.get('CLK')?.normal).toEqual({ x: -1, y: 0 });
    expect(edge?.paths).toHaveLength(1);
    const pathPoints = edge!.paths[0]!;
    expect(countPortDirectionViolations(pathPoints, {
      at: source.ports.get('GCLK')!.outer,
      normal: source.ports.get('GCLK')!.normal!,
    }, {
      at: destination.ports.get('CLK')!.outer,
      normal: destination.ports.get('CLK')!.normal!,
    })).toBe(0);
    expect(pathPoints[1]!.x).toBeGreaterThan(pathPoints[0]!.x);
  });
});
