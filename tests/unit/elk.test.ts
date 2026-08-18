/**
 * ELK.js による配置 (仕様書 §12)。
 *
 * Worker は使わず同期版の ELK を直接叩く。検証したいのは
 * 「ELK を通しても図として成立し続けるか」であって Worker の配線ではない。
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { IssueCollector } from '../../src/core/issues/issues';
import { loadProject, type FileReader } from '../../src/core/document/load';
import { layoutDiagram, layoutDiagramWithElk } from '../../src/core/layout/layout';
import { resolveLayoutSettings } from '../../src/core/layout/settings';
import { flatten, type LayoutNode } from '../../src/core/layout/types';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';

registerBuiltinSymbols();

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const read: FileReader = (p) => readFile(path.join(ROOT, p), 'utf8');

async function elkInstance() {
  const { default: ELK } = await import('elkjs/lib/elk.bundled.js');
  return new ELK();
}

async function loaded() {
  return loadProject('examples/project.json', read, {
    portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
  });
}

function findNode(root: LayoutNode, instanceName: string): LayoutNode | undefined {
  return flatten(root).find((n) => n.instanceName === instanceName);
}

describe('ELK による配置', () => {
  it('ELK を通しても図が成立する', async () => {
    const p = await loaded();
    const issues = new IssueCollector();
    const elk = await elkInstance();

    const layout = await layoutDiagramWithElk(p.model, p.resolved.drawing, issues, elk);

    expect(layout).toBeDefined();
    expect(layout!.size.w).toBeGreaterThan(0);
    expect(layout!.size.h).toBeGreaterThan(0);
    expect(issues.bySeverity('error'), JSON.stringify(issues.bySeverity('error'))).toHaveLength(0);
  }, 30_000);

  it('ELK 後も階層構造が保たれる', async () => {
    const p = await loaded();
    const issues = new IssueCollector();
    const layout = await layoutDiagramWithElk(p.model, p.resolved.drawing, issues, await elkInstance());

    const core = findNode(layout!.root, 'u_core')!;
    expect(core.kind).toBe('module-expanded');
    expect(core.children.map((c) => c.instanceName).sort()).toEqual([
      'u_comb_logic',
      'u_ff0',
      'u_mux0',
    ]);
  }, 30_000);

  it('ELK 後も子が親の枠に収まる', async () => {
    const p = await loaded();
    const issues = new IssueCollector();
    const layout = await layoutDiagramWithElk(p.model, p.resolved.drawing, issues, await elkInstance());

    for (const node of flatten(layout!.root)) {
      for (const c of node.children) {
        expect(c.rect.x, `${c.instanceName} 左`).toBeGreaterThanOrEqual(node.rect.x - 0.01);
        expect(c.rect.y, `${c.instanceName} 上`).toBeGreaterThanOrEqual(node.rect.y - 0.01);
        expect(c.rect.x + c.rect.w, `${c.instanceName} 右`).toBeLessThanOrEqual(
          node.rect.x + node.rect.w + 0.01,
        );
        expect(c.rect.y + c.rect.h, `${c.instanceName} 下`).toBeLessThanOrEqual(
          node.rect.y + node.rect.h + 0.01,
        );
      }
    }
  }, 30_000);

  it('ELK 後も配線の端点がポートに一致する', async () => {
    const p = await loaded();
    const issues = new IssueCollector();
    const layout = await layoutDiagramWithElk(p.model, p.resolved.drawing, issues, await elkInstance());

    const core = findNode(layout!.root, 'u_core')!;
    const edge = core.edges.find((e) => e.net.name === 'mux_to_ff')!;
    const mux = core.children.find((c) => c.instanceName === 'u_mux0')!;
    const ff = core.children.find((c) => c.instanceName === 'u_ff0')!;

    const ends = edge.paths.flatMap((p2) => [p2[0]!, p2[p2.length - 1]!]);
    const near = (t: { x: number; y: number }) =>
      ends.some((e) => Math.abs(e.x - t.x) < 0.02 && Math.abs(e.y - t.y) < 0.02);

    expect(near(mux.ports.get('Y')!.outer)).toBe(true);
    expect(near(ff.ports.get('D')!.outer)).toBe(true);
  }, 30_000);

  it('ELK 後も content-padding が保たれる', async () => {
    const p = await loaded();
    const issues = new IssueCollector();
    const settings = resolveLayoutSettings(p.resolved.drawing);
    const layout = await layoutDiagramWithElk(p.model, p.resolved.drawing, issues, await elkInstance());

    const core = findNode(layout!.root, 'u_core')!;
    const topMost = Math.min(...core.children.map((c) => c.rect.y));

    // 制約と refit を通った後でも Header 下からの余白が守られる
    expect(topMost - core.rect.y).toBeCloseTo(settings.headerHeight + settings.contentPadding.top);
  }, 30_000);

  it('ELK が失敗しても素朴な配置で図を返す (§8)', async () => {
    const p = await loaded();
    const issues = new IssueCollector();

    const broken = {
      layout: () => Promise.reject(new Error('boom')),
    };
    const layout = await layoutDiagramWithElk(p.model, p.resolved.drawing, issues, broken);

    expect(layout).toBeDefined();
    expect(layout!.flat.length).toBeGreaterThan(1);
    expect(issues.has('elk-layout-failed')).toBe(true);
    // Warning であって Error ではない。図は出ている
    expect(issues.bySeverity('error')).toHaveLength(0);
  });

  it('同期版と ELK 版で同じノード集合が得られる', async () => {
    const p = await loaded();

    const syncLayout = layoutDiagram(p.model, p.resolved.drawing, new IssueCollector())!;
    const elkLayout = await layoutDiagramWithElk(
      p.model,
      p.resolved.drawing,
      new IssueCollector(),
      await elkInstance(),
    );

    const ids = (l: typeof syncLayout) => l.flat.map((n) => n.id).sort();
    expect(ids(elkLayout!)).toEqual(ids(syncLayout));
  }, 30_000);
});
