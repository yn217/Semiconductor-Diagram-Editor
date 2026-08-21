/**
 * Module 表示モードと Detail Level (仕様書 §5.1, §5.2)。
 */

import { describe, expect, it } from 'vitest';

import { IssueCollector } from '../../src/core/issues/issues';
import { buildSemanticModel } from '../../src/core/model/semantic';
import { layoutDiagram } from '../../src/core/layout/layout';
import { flatten, type LayoutNode } from '../../src/core/layout/types';
import {
  decidePresentation,
  detailRank,
  visibleAtDetail,
} from '../../src/core/layout/presentation';
import { BUILTIN_DRAWING_DEFAULTS } from '../../src/core/document/builtinDefaults';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import type { CircuitJson, DetailLevel, ModulePresentationMode } from '../../src/core/model/types';

registerBuiltinSymbols();

/** top が leaf を1つ持つ最小の階層。 */
function circuit(mode: ModulePresentationMode, depth?: number): CircuitJson {
  return {
    format: 'semiconductor-circuit',
    version: '1.0',
    topModule: 'top',
    moduleDefinitions: [
      {
        moduleName: 'top',
        ports: [{ name: 'clk', direction: 'input', width: 1, role: 'clock' }],
        symbols: [
          {
            id: 'i1',
            type: 'module',
            moduleDefinition: 'leaf',
            instanceName: 'u_leaf',
            presentation: depth === undefined ? { mode } : { mode, depth },
          },
        ],
        nets: [],
      },
      {
        moduleName: 'leaf',
        ports: [{ name: 'CLK', direction: 'input', width: 1, role: 'clock' }],
        symbols: [
          { id: 'f1', type: 'ff', variant: 'dff', instanceName: 'u_ff' },
          { id: 'g1', type: 'logic', variant: 'and', instanceName: 'u_and' },
        ],
        nets: [],
      },
    ],
  };
}

function build(c: CircuitJson, options: Parameters<typeof layoutDiagram>[3] = {}) {
  const issues = new IssueCollector();
  const model = buildSemanticModel(c, issues, {
    portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
  });
  const layout = layoutDiagram(model, BUILTIN_DRAWING_DEFAULTS, issues, options);
  return { layout: layout!, issues };
}

const names = (root: LayoutNode) => flatten(root).map((n) => n.instanceName);

describe('表示モード (仕様書 §5.1)', () => {
  it('collapsed Module は明示した side/order を全4方向で保持する', () => {
    const c = circuit('collapsed');
    c.moduleDefinitions[1]!.ports = [
      { name: 'A', direction: 'input', side: 'top', order: 1 },
      { name: 'B', direction: 'input', side: 'top', order: 0 },
      { name: 'S', direction: 'output', side: 'bottom', order: 0 },
      { name: 'Cin', direction: 'input', side: 'right', order: 0 },
      { name: 'Cout', direction: 'output', side: 'left', order: 0 },
    ];
    const { layout } = build(c);
    const leaf = flatten(layout.root).find((n) => n.instanceName === 'u_leaf')!;
    expect(leaf.instance?.ports.map((p) => [p.name, p.side])).toEqual([
      ['Cout', 'left'], ['Cin', 'right'], ['B', 'top'], ['A', 'top'], ['S', 'bottom'],
    ]);
    expect(leaf.instance?.ports.find((p) => p.name === 'A')?.at.y).toBe(0);
    expect(leaf.instance?.ports.find((p) => p.name === 'S')?.at.y).toBe(leaf.rect.h);
  });

  it('collapsed は中身を展開しない', () => {
    const { layout } = build(circuit('collapsed'));
    const leaf = flatten(layout.root).find((n) => n.instanceName === 'u_leaf')!;

    expect(leaf.kind).toBe('module-collapsed');
    expect(leaf.children).toHaveLength(0);
    expect(names(layout.root)).not.toContain('u_ff');
  });

  it('expanded は枠を描いて中身を展開する', () => {
    // 既定粒度 (rtl) ではゲートが出ないので gate 図で見る
    const { layout } = build(circuit('expanded'), { detailLevel: 'gate' });
    const leaf = flatten(layout.root).find((n) => n.instanceName === 'u_leaf')!;

    expect(leaf.kind).toBe('module-expanded');
    expect(leaf.children.map((c) => c.instanceName).sort()).toEqual(['u_and', 'u_ff']);
  });

  it('blackbox は中身があっても開かない', () => {
    const { layout } = build(circuit('blackbox'));
    const leaf = flatten(layout.root).find((n) => n.instanceName === 'u_leaf')!;

    expect(leaf.kind).toBe('module-collapsed');
    expect(names(layout.root)).not.toContain('u_ff');
  });

  it('inline は枠を作らず中身を親へ溶かし込む', () => {
    const { layout } = build(circuit('inline'), { detailLevel: 'gate' });
    const all = names(layout.root);

    // 中身は出るが、u_leaf という枠ノードは残らない
    expect(all).toContain('u_ff');
    expect(all).toContain('u_and');
    expect(all).not.toContain('u_leaf');

    // 中身が最上位の直接の子になっている
    expect(layout.root.children.map((c) => c.instanceName).sort()).toEqual(['u_and', 'u_ff']);
  });

  it('expanded-depth は指定段数だけ開く', () => {
    const opened = build(circuit('expanded-depth', 1));
    expect(names(opened.layout.root)).toContain('u_ff');

    const closed = build(circuit('expanded-depth', 0));
    expect(names(closed.layout.root)).not.toContain('u_ff');
  });

  it('GUI からの上書きが JSON の指定に優先する', () => {
    const { layout } = build(circuit('collapsed'), {
      presentationOverrides: { i1: 'expanded' },
    });
    const leaf = flatten(layout.root).find((n) => n.instanceName === 'u_leaf')!;
    expect(leaf.kind).toBe('module-expanded');
  });

  it('maxDepth を超えたら展開しない', () => {
    const { layout } = build(circuit('expanded'), { maxDepth: 0 });
    expect(names(layout.root)).not.toContain('u_ff');
  });
});

describe('decidePresentation', () => {
  it('expanded-depth は残り段数が 0 なら開かない', () => {
    expect(decidePresentation('expanded-depth', 1, { depth: 0, maxDepth: 8 }).expand).toBe(false);
    expect(decidePresentation('expanded-depth', 1, { depth: 2, maxDepth: 8 }).expand).toBe(true);
  });

  it('inline は枠を描かない', () => {
    expect(decidePresentation('inline', 1, { maxDepth: 8 }).drawFrame).toBe(false);
    expect(decidePresentation('expanded', 1, { maxDepth: 8 }).drawFrame).toBe(true);
  });

  it('未知のモードは collapsed へ倒す', () => {
    const d = decidePresentation('nonsense' as ModulePresentationMode, 1, { maxDepth: 8 });
    expect(d.mode).toBe('collapsed');
    expect(d.expand).toBe(false);
  });
});

describe('Detail Level (仕様書 §5.2)', () => {
  it('concept が最も粗く gate が最も細かい', () => {
    expect(detailRank('concept')).toBeLessThan(detailRank('architecture'));
    expect(detailRank('architecture')).toBeLessThan(detailRank('rtl'));
    expect(detailRank('rtl')).toBeLessThan(detailRank('gate'));
  });

  it('粒度を上げるほど描く Symbol が増える', () => {
    const counts = (level: DetailLevel) =>
      build(circuit('expanded'), { detailLevel: level }).layout.flat.length;

    expect(counts('concept')).toBeLessThanOrEqual(counts('architecture'));
    expect(counts('architecture')).toBeLessThanOrEqual(counts('rtl'));
    expect(counts('rtl')).toBeLessThanOrEqual(counts('gate'));
  });

  it('concept 図にゲートや FF を出さない', () => {
    const { layout } = build(circuit('expanded'), { detailLevel: 'concept' });
    const all = names(layout.root);
    expect(all).not.toContain('u_and');
    expect(all).not.toContain('u_ff');
    // Module は concept でも出る
    expect(all).toContain('u_leaf');
  });

  it('gate 図にはゲートまで出す', () => {
    const { layout } = build(circuit('expanded'), { detailLevel: 'gate' });
    expect(names(layout.root)).toContain('u_and');
  });

  it('rtl では FF は出るがゲートは出ない', () => {
    const { layout } = build(circuit('expanded'), { detailLevel: 'rtl' });
    const all = names(layout.root);
    expect(all).toContain('u_ff');
    expect(all).not.toContain('u_and');
  });

  it('Symbol 側の明示指定が type ごとの既定に優先する', () => {
    const c = circuit('expanded');
    const leaf = c.moduleDefinitions.find((m) => m.moduleName === 'leaf')!;
    leaf.symbols[1]!.presentation = { detailLevel: 'concept' };

    const { layout } = build(c, { detailLevel: 'concept' });
    // 明示的に concept と書かれた AND は concept 図にも出る
    expect(names(layout.root)).toContain('u_and');
  });

  it('visibleAtDetail は Logic Cloud を architecture でも出す', () => {
    const cloud = {
      type: 'logic' as const,
      variant: 'cloud',
      presentation: {},
    } as never;
    expect(visibleAtDetail(cloud, 'architecture')).toBe(true);
    expect(visibleAtDetail(cloud, 'concept')).toBe(false);
  });
});

describe('ドリルダウン (仕様書 §5.1)', () => {
  it('rootModule を指定するとその Module が図の起点になる', () => {
    const { layout } = build(circuit('collapsed'), { rootModule: 'leaf', detailLevel: 'gate' });

    expect(layout.root.moduleName).toBe('leaf');
    expect(layout.root.children.map((c) => c.instanceName).sort()).toEqual(['u_and', 'u_ff']);
  });

  it('存在しない Module を指定したらエラーにして図を出さない', () => {
    const { layout, issues } = build(circuit('collapsed'), { rootModule: 'nope' });
    expect(layout).toBeUndefined();
    expect(issues.has('layout-no-top-module')).toBe(true);
  });

  it('指定なしなら topModule が起点', () => {
    const { layout } = build(circuit('collapsed'));
    expect(layout.root.moduleName).toBe('top');
  });
});
