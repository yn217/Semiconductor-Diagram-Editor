/**
 * Port Anchor の網羅的な数値検証 (画面品質修正指示: Port Anchor consistency)。
 *
 * layout.test.ts の「経路の端点が実際のポート位置に一致する」は `mux_to_ff` の
 * 1本だけを確認していた。ここでは examples/project.json に含まれる全 Module の
 * 全 Net について、配線の端点が実際の Port 座標 (symbol-port は outer、
 * self-port は inner ※Module 境界を突き抜けないため) と一致することを
 * 網羅的に確かめる。1本だけの確認では、他の Net で座標がずれていても
 * 見逃されてしまう。
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { IssueCollector } from '../../src/core/issues/issues';
import { loadProject, type FileReader } from '../../src/core/document/load';
import { layoutDiagram } from '../../src/core/layout/layout';
import { flatten } from '../../src/core/layout/types';
import { resolveLayoutSettings } from '../../src/core/layout/settings';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';

registerBuiltinSymbols();

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const read: FileReader = (p) => readFile(path.join(ROOT, p), 'utf8');
const PROJECT = 'examples/project.json';

async function build() {
  const loaded = await loadProject(PROJECT, read, {
    portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
  });
  const issues = new IssueCollector();
  const layout = layoutDiagram(loaded.model, loaded.resolved.drawing, issues)!;
  return { layout, issues, settings: resolveLayoutSettings(loaded.resolved.drawing) };
}

const EPS = 0.02; // 経路座標は出力安定のため小数2桁へ丸めてある

function hasEndpointAt(paths: readonly { x: number; y: number }[][], p: { x: number; y: number }): boolean {
  return paths.some((path) => {
    const a = path[0]!;
    const b = path[path.length - 1]!;
    return (
      (Math.abs(a.x - p.x) < EPS && Math.abs(a.y - p.y) < EPS) ||
      (Math.abs(b.x - p.x) < EPS && Math.abs(b.y - p.y) < EPS)
    );
  });
}

describe('Port Anchor の一貫性 (全 Module / 全 Net)', () => {
  it('可視 Net の全端点が、対応する Port の実座標と一致する', async () => {
    const { layout } = await build();
    const mismatches: string[] = [];
    let checked = 0;

    for (const node of flatten(layout.root)) {
      const byInstance = new Map(node.children.map((c) => [c.instanceName, c]));

      for (const edge of node.edges) {
        if (!edge.visible) continue;

        for (const resolved of edge.net.endpoints) {
          let expected: { x: number; y: number } | undefined;

          if (resolved.target.kind === 'self-port') {
            // Module 内部の配線は内側接続点から始まる (枠を突き抜けないため)
            const p = node.ports.get(resolved.target.port.name);
            expected = p?.inner;
          } else if (resolved.target.kind === 'symbol-port') {
            const child = byInstance.get(resolved.endpoint.instance);
            const p = child?.ports.get(resolved.target.port.name);
            expected = p?.outer;
          }
          // 'unvalidated' はポート座標が未確定なので対象外

          if (!expected) continue;
          checked++;

          if (!hasEndpointAt(edge.paths, expected)) {
            mismatches.push(
              `${node.id}/${edge.net.name}: ${resolved.endpoint.instance}.${resolved.target.kind === 'self-port' ? resolved.target.port.name : resolved.target.kind === 'symbol-port' ? resolved.target.port.name : '?'} expected=${JSON.stringify(expected)}`,
            );
          }
        }
      }
    }

    expect(checked, '検証対象の端点が1件も無い (テストが空振りしていないか確認)').toBeGreaterThan(0);
    expect(mismatches, mismatches.join('\n')).toHaveLength(0);
  });

  it('全 LayoutNode の Port について inner/outer が有限の実数である', async () => {
    const { layout } = await build();
    for (const node of flatten(layout.root)) {
      for (const p of node.ports.values()) {
        for (const pt of [p.outer, p.inner]) {
          expect(Number.isFinite(pt.x), `${node.id}.${p.port.name}`).toBe(true);
          expect(Number.isFinite(pt.y), `${node.id}.${p.port.name}`).toBe(true);
        }
      }
    }
  });

  it('Module self-port は境界上にあり、snap有効時はrouting gridに整列する', async () => {
    const { layout, settings } = await build();
    const mismatches: string[] = [];
    const eps = 0.02;

    for (const node of flatten(layout.root)) {
      if (node.kind !== 'module-expanded') continue;
      for (const placement of node.ports.values()) {
        const { side, outer } = placement;
        const onBoundary =
          (side === 'left' && Math.abs(outer.x - node.rect.x) < eps) ||
          (side === 'right' && Math.abs(outer.x - (node.rect.x + node.rect.w)) < eps) ||
          (side === 'top' && Math.abs(outer.y - node.rect.y) < eps) ||
          ((side === 'bottom' || side === 'bottom-left' || side === 'bottom-right') &&
            Math.abs(outer.y - (node.rect.y + node.rect.h)) < eps);
        if (!onBoundary) mismatches.push(`${node.id}.${placement.port.name}: off boundary`);

        if (settings.view.snapToGrid) {
          const coordinate = side === 'left' || side === 'right' ? outer.y : outer.x;
          const remainder = Math.abs(coordinate / settings.routingGrid - Math.round(coordinate / settings.routingGrid));
          if (remainder > eps) mismatches.push(`${node.id}.${placement.port.name}: ${coordinate} off routing grid`);
        }
      }
    }

    expect(mismatches, mismatches.join('\n')).toHaveLength(0);
  });
});
