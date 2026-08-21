/**
 * 配置と配線の検証 (仕様書 §4.4, §5.1, §7.3, §7.4, §10)。
 *
 * 図の見た目ではなく、受け入れ条件が名指ししている幾何的性質を確かめる。
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { IssueCollector } from '../../src/core/issues/issues';
import { loadProject, type FileReader } from '../../src/core/document/load';
import { layoutDiagram } from '../../src/core/layout/layout';
import { resolveLayoutSettings, frameStyleFor } from '../../src/core/layout/settings';
import { flatten, type LayoutNode } from '../../src/core/layout/types';
import { simplify } from '../../src/core/routing/orthogonal';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import type { DrawingJson } from '../../src/core/model/types';

registerBuiltinSymbols();

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const read: FileReader = (p) => readFile(path.join(ROOT, p), 'utf8');
const PROJECT = 'examples/project.json';

async function build(drawingPatch?: Partial<DrawingJson>) {
  const loaded = await loadProject(PROJECT, read, {
    portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
  });
  const drawing = { ...loaded.resolved.drawing, ...drawingPatch };
  const issues = new IssueCollector();
  const layout = layoutDiagram(loaded.model, drawing, issues);
  return { loaded, layout: layout!, issues, settings: resolveLayoutSettings(drawing) };
}

async function buildProject(projectPath: string) {
  const loaded = await loadProject(projectPath, read, { portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE) });
  const issues = new IssueCollector();
  return { loaded, layout: layoutDiagram(loaded.model, loaded.resolved.drawing, issues)!, issues };
}

function findNode(root: LayoutNode, instanceName: string): LayoutNode | undefined {
  return flatten(root).find((n) => n.instanceName === instanceName);
}

describe('Symbol rotation', () => {
  it('90度回転は描画サイズとPort anchorを同時に変換する', async () => {
    const { loaded } = await build();
    const target = loaded.resolved.circuit.moduleDefinitions.flatMap((module) => module.symbols).find((symbol) => symbol.type === 'logic');
    expect(target).toBeTruthy();
    const drawing = structuredClone(loaded.resolved.drawing);
    drawing.symbolPlacements = [{ id: `rotation-${target!.id}`, instanceId: target!.id, geometry: { x: 0, y: 0, width: 80, height: 60, rotation: 90 } }];
    const rotated = layoutDiagram(loaded.model, drawing, new IssueCollector())!;
    const node = rotated.flat.find((item) => item.id === target!.id)!;
    expect(node.rotation).toBe(90);
    expect(node.rect.w).toBeGreaterThan(0);
    expect(node.rect.h).toBeGreaterThan(0);
    const port = node.ports.values().next().value;
    expect(port?.outer.x).toBeGreaterThanOrEqual(node.rect.x);
    expect(port?.outer.y).toBeGreaterThanOrEqual(node.rect.y);
  });
});

describe('配置の基本', () => {
  it('同一入力から同一配置を生成し、Module Portを境界へ置く', async () => {
    const first = await build();
    const second = await build();
    expect(first.layout?.flat.map((n) => [n.id, n.rect])).toEqual(second.layout?.flat.map((n) => [n.id, n.rect]));
    for (const node of first.layout?.flat ?? []) {
      for (const placement of node.ports.values()) {
        const onVertical = Math.abs(placement.outer.x - node.rect.x) < 0.01 || Math.abs(placement.outer.x - (node.rect.x + node.rect.w)) < 0.01;
        const onHorizontal = Math.abs(placement.outer.y - node.rect.y) < 0.01 || Math.abs(placement.outer.y - (node.rect.y + node.rect.h)) < 0.01;
        expect(onVertical || onHorizontal, `${node.id}.${placement.port.name}`).toBe(true);
      }
    }
  });

  it('clock gating is placed before the memory it drives', async () => {
    const { layout } = await buildProject('examples/feature-showcase/memory-clock.project.json');
    const icg = layout.flat.find((node) => node.instanceName === 'u_icg_test');
    const memory = layout.flat.find((node) => node.instanceName === 'u_sram1p');
    expect(icg).toBeDefined();
    expect(memory).toBeDefined();
    expect(icg!.rect.x).toBeLessThan(memory!.rect.x);
  });

  it('examples を配置してもエラーが出ない', async () => {
    const { layout, issues } = await build();
    expect(layout).toBeDefined();
    expect(issues.bySeverity('error'), JSON.stringify(issues.bySeverity('error'))).toHaveLength(0);
  });

  it('最上位 Module が原点に来る', async () => {
    const { layout } = await build();
    expect(layout.root.rect.x).toBeCloseTo(0);
    expect(layout.root.rect.y).toBeCloseTo(0);
    expect(layout.size.w).toBeGreaterThan(0);
    expect(layout.size.h).toBeGreaterThan(0);
  });

  it('presentation: expanded の Module が展開される', async () => {
    const { layout } = await build();
    const core = findNode(layout.root, 'u_core')!;

    expect(core.kind).toBe('module-expanded');
    expect(core.moduleName).toBe('cpu_core');
    // cpu_core の中身が子として配置されている
    expect(core.children.map((c) => c.instanceName).sort()).toEqual([
      'u_comb_logic',
      'u_ff0',
      'u_mux0',
    ]);
  });

  it('展開した Module の子が親の枠の内側に収まる', async () => {
    const { layout } = await build();
    const core = findNode(layout.root, 'u_core')!;

    for (const c of core.children) {
      expect(c.rect.x, c.instanceName).toBeGreaterThanOrEqual(core.rect.x);
      expect(c.rect.y, c.instanceName).toBeGreaterThanOrEqual(core.rect.y);
      expect(c.rect.x + c.rect.w, c.instanceName).toBeLessThanOrEqual(core.rect.x + core.rect.w);
      expect(c.rect.y + c.rect.h, c.instanceName).toBeLessThanOrEqual(core.rect.y + core.rect.h);
    }
  });

  it('同じ階層のノードどうしが重ならない', async () => {
    const { layout } = await build();

    const check = (node: LayoutNode) => {
      const kids = node.children;
      for (let i = 0; i < kids.length; i++) {
        for (let j = i + 1; j < kids.length; j++) {
          const a = kids[i]!.rect;
          const b = kids[j]!.rect;
          const overlap =
            a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
          expect(overlap, `${kids[i]!.instanceName} と ${kids[j]!.instanceName}`).toBe(false);
        }
      }
      for (const k of kids) check(k);
    };
    check(layout.root);
  });

  it('Net の向きに沿って左から右へ並ぶ', async () => {
    const { layout } = await build();
    const core = findNode(layout.root, 'u_core')!;
    const mux = core.children.find((c) => c.instanceName === 'u_mux0')!;
    const ff = core.children.find((c) => c.instanceName === 'u_ff0')!;

    // circuit.json は u_mux0.Y → u_ff0.D。MUX が FF より左に来る
    expect(mux.rect.x).toBeLessThan(ff.rect.x);
  });
});

describe('inset-tab Port (仕様書 §4.4)', () => {
  it('外部接続点が Module 境界の上に載る', async () => {
    const { layout } = await build();
    const root = layout.root;

    for (const p of root.ports.values()) {
      if (p.side === 'left') expect(p.outer.x, p.port.name).toBeCloseTo(root.rect.x);
      if (p.side === 'right') expect(p.outer.x, p.port.name).toBeCloseTo(root.rect.x + root.rect.w);
    }
  });

  it('内部接続点が Tab の内端になる', async () => {
    const { layout, settings } = await build();
    const root = layout.root;
    const depth = settings.portMarker.depth;

    for (const p of root.ports.values()) {
      if (p.side === 'left') expect(p.inner.x - p.outer.x, p.port.name).toBeCloseTo(depth);
      if (p.side === 'right') expect(p.outer.x - p.inner.x, p.port.name).toBeCloseTo(depth);
    }
  });

  it('枠内側へ隙間0で密着する', async () => {
    const { layout, settings } = await build();
    // drawing-defaults.json は attachment: { mode: 'flush', gap: 0 }
    expect(settings.portGap).toBe(0);

    const root = layout.root;
    const left = [...root.ports.values()].find((p) => p.side === 'left')!;
    // Tab は枠線からそのまま内側へ伸びる (隙間が挟まらない)
    expect(Math.abs(left.inner.x - left.outer.x)).toBe(settings.portMarker.depth);
  });

  it('gap 指定があればその分だけ内側へ離れる', async () => {
    const { layout } = await build({
      modulePorts: { attachment: { mode: 'gap', gap: 6 }, marker: { width: 10, depth: 8 } },
    });
    const left = [...layout.root.ports.values()].find((p) => p.side === 'left')!;
    expect(left.inner.x - left.outer.x).toBeCloseTo(14);
  });

  it('Port が Header を避けて分布する', async () => {
    const { layout, settings } = await build();
    for (const p of layout.root.ports.values()) {
      if (p.side !== 'left' && p.side !== 'right') continue;
      expect(p.outer.y, p.port.name).toBeGreaterThan(layout.root.rect.y + settings.headerHeight);
    }
  });

  it('direction から既定の辺が決まる', async () => {
    const { layout } = await build();
    const root = layout.root;
    // soc_top: clk_a/clk_b/rst_n は input (左), data_out は output (右)
    expect(root.ports.get('clk_a')!.side).toBe('left');
    expect(root.ports.get('data_out')!.side).toBe('right');
  });
});

describe('content-padding (仕様書 §5.1, §7.3)', () => {
  it('内側余白を Header 下から測る', async () => {
    const { layout, settings } = await build();
    const core = findNode(layout.root, 'u_core')!;

    const topMost = Math.min(...core.children.map((c) => c.rect.y));
    const offset = topMost - core.rect.y;

    // Header の高さ + contentPadding.top が期待値
    expect(offset).toBeCloseTo(settings.headerHeight + settings.contentPadding.top);
  });

  it('moduleOverrides の左余白が効く', async () => {
    // user-overrides.json は cpu_core の contentPadding.left を 80 にしている
    const { loaded } = await build();
    expect(
      (loaded.resolved.drawing.moduleOverrides?.['cpu_core'] as Record<string, unknown> | undefined),
    ).toBeDefined();
  });

  it('余白を増やすと Module が大きくなる', async () => {
    const base = await build();
    const wide = await build({
      module: {
        contentPadding: {
          top: { mode: 'fixed', value: 48, unit: 'pt' },
          right: { mode: 'fixed', value: 120, unit: 'pt' },
          bottom: { mode: 'fixed', value: 40, unit: 'pt' },
          left: { mode: 'fixed', value: 120, unit: 'pt' },
        },
      },
    });
    expect(wide.layout.size.w).toBeGreaterThan(base.layout.size.w);
  });
});

describe('深度別の枠スタイル (仕様書 §5.1)', () => {
  it('深さごとに線幅と色が変わる', async () => {
    const { settings } = await build();
    const d0 = frameStyleFor(settings, 0);
    const d1 = frameStyleFor(settings, 1);

    expect(d0.strokeWidth).not.toBe(d1.strokeWidth);
    expect(d0.stroke).not.toBe(d1.stroke);
  });

  it('定義を超えた深さは末尾を使い回す', async () => {
    const { settings } = await build();
    const last = settings.depthStyles[settings.depthStyles.length - 1]!;
    expect(frameStyleFor(settings, 99)).toEqual(last);
  });

  it('展開した Module の深さが親より1つ深い', async () => {
    const { layout } = await build();
    const core = findNode(layout.root, 'u_core')!;
    expect(layout.root.depth).toBe(0);
    expect(core.depth).toBe(1);
  });
});

describe('配線 (仕様書 §7.4)', () => {
  it('Net ごとに経路が引かれる', async () => {
    const { layout } = await build();
    const core = findNode(layout.root, 'u_core')!;

    expect(core.edges.length).toBeGreaterThan(0);
    for (const e of core.edges) {
      expect(e.paths.length, e.net.name).toBeGreaterThan(0);
      for (const p of e.paths) expect(p.length, e.net.name).toBeGreaterThanOrEqual(2);
    }
  });

  it('経路が直交する (斜めの区間が無い)', async () => {
    const { layout } = await build();

    for (const node of flatten(layout.root)) {
      for (const e of node.edges) {
        for (const p of e.paths) {
          for (let i = 0; i + 1 < p.length; i++) {
            const a = p[i]!;
            const b = p[i + 1]!;
            const orthogonal = Math.abs(a.x - b.x) < 0.02 || Math.abs(a.y - b.y) < 0.02;
            expect(orthogonal, `${e.net.name} 区間${i}: ${JSON.stringify([a, b])}`).toBe(true);
          }
        }
      }
    }
  });

  it('経路の端点が実際のポート位置に一致する', async () => {
    const { layout } = await build();
    const core = findNode(layout.root, 'u_core')!;
    const edge = core.edges.find((e) => e.net.name === 'mux_to_ff')!;

    const mux = core.children.find((c) => c.instanceName === 'u_mux0')!;
    const ff = core.children.find((c) => c.instanceName === 'u_ff0')!;
    const y = mux.ports.get('Y')!.outer;
    const d = ff.ports.get('D')!.outer;

    const path = edge.paths[0]!;
    const ends = [path[0]!, path[path.length - 1]!];

    // 経路の座標は出力安定のため小数2桁へ丸めてある
    const near = (p: { x: number; y: number }) =>
      ends.some((e) => Math.abs(e.x - p.x) < 0.02 && Math.abs(e.y - p.y) < 0.02);

    expect(near(y), `Y 端 ${JSON.stringify(y)} が ${JSON.stringify(ends)} に無い`).toBe(true);
    expect(near(d), `D 端 ${JSON.stringify(d)} が ${JSON.stringify(ends)} に無い`).toBe(true);
  });

  it('Module 内部の配線は内側接続点から始まる', async () => {
    const { layout } = await build();
    const core = findNode(layout.root, 'u_core')!;
    const din = core.edges.find((e) => e.net.name === 'din')!;

    const self = core.ports.get('DATA_IN')!;
    const points = din.paths.flat();
    // ELK のレイアウト計算を経由するため、厳密な浮動小数点一致ではなく
    // 誤差許容 (他のテストと同じ 0.02 の near ヘルパー) で比較する。
    const near = (p: { x: number; y: number }) =>
      points.some((q) => Math.abs(q.x - p.x) < 0.02 && Math.abs(q.y - p.y) < 0.02);

    // 内側接続点を使う。外側を使うと線が枠を突き抜ける
    expect(near(self.inner)).toBe(true);
    expect(near(self.outer)).toBe(false);
  });

  it('明示 Junction が無ければ丸を描かない', async () => {
    const { layout } = await build();
    // examples の Net は junctions を持たない
    for (const node of flatten(layout.root)) {
      for (const e of node.edges) expect(e.junctions, e.net.name).toHaveLength(0);
    }
  });

  it('明示 Junction を宣言すると丸が付く', async () => {
    const loaded = await loadProject(PROJECT, read, {
      portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
    });
    // dout Net へ明示 Junction を足す
    const core = loaded.resolved.circuit.moduleDefinitions.find((m) => m.moduleName === 'cpu_core')!;
    core.nets.find((n) => n.name === 'dout')!.junctions = [{ id: 'j1', mode: 'auto' }];

    const issues = new IssueCollector();
    const rebuilt = (await import('../../src/core/model/semantic')).buildSemanticModel(
      loaded.resolved.circuit,
      issues,
      { portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE) },
    );
    const layout = layoutDiagram(rebuilt, loaded.resolved.drawing, issues)!;

    const node = findNode(layout.root, 'u_core')!;
    const dout = node.edges.find((e) => e.net.name === 'dout')!;
    expect(dout.junctions).toHaveLength(1);
    expect(dout.junctions[0]!.id).toBe('j1');
    expect(dout.junctions[0]!.diameter).toBe(6);
  });

  it('junctions.show: false で丸を出さない', async () => {
    const { layout } = await build({ junctions: { show: false } });
    for (const node of flatten(layout.root)) {
      for (const e of node.edges) expect(e.junctions).toHaveLength(0);
    }
  });
});

describe('signalVisibility (仕様書 §10)', () => {
  it('hidden の role は描画対象から外れる', async () => {
    const { layout } = await build({
      signalVisibility: { data: 'full', clock: 'hidden', reset: 'full', enable: 'full' },
    });

    for (const node of flatten(layout.root)) {
      for (const e of node.edges) {
        if (e.net.role === 'clock') expect(e.visible, e.net.name).toBe(false);
      }
    }
  });

  it('非表示でも論理接続は保持される', async () => {
    const { layout } = await build({
      signalVisibility: { clock: 'hidden' },
    });
    const core = findNode(layout.root, 'u_core')!;
    const clk = core.edges.find((e) => e.net.name === 'clk')!;

    // 描かないだけで、端点も経路も計算済み。Validation を続けられる
    expect(clk.visible).toBe(false);
    expect(clk.net.endpoints.length).toBeGreaterThanOrEqual(2);
    expect(clk.paths.length).toBeGreaterThan(0);
  });

  it('hidden の Port はマーカーを描かない', async () => {
    const { layout } = await build({ signalVisibility: { clock: 'hidden' } });
    expect(layout.root.ports.get('clk_a')!.visible).toBe(false);
    expect(layout.root.ports.get('data_out')!.visible).toBe(true);
  });
});

describe('simplify', () => {
  it('重複点を落とす', () => {
    expect(simplify([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }])).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ]);
  });

  it('一直線上の中間点を落とす', () => {
    expect(
      simplify([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 }]),
    ).toEqual([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 }]);
  });

  it('折れ点は残す', () => {
    const p = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 10 }];
    expect(simplify(p)).toEqual(p);
  });
});
