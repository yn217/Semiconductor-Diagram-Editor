/**
 * GAP_CLOSURE_IMPLEMENTATION_SPEC.md §7.6/§7.7 (PR-4): 配線マイクロベンチ構造テスト。
 *
 * §7.6 が列挙する4回路 (MUX+DFF/SEL・CLK別方向、fanout、Module境界越え、2FF同期器) を
 * tests/fixtures/microbench/ に固定 fixture として置き、§7.7 の受入れ条件のうち
 * 静的に検査できるものを確認する。
 *
 * lane分離・foreign port clearance の積極的な強制と段階的緩和は別のRTE-2検証対象で
 * あり、ここでは単純な回路での幾何学的不変条件を確認する。
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, beforeEach } from 'vitest';

import { loadProject, type FileReader } from '../../src/core/document/load';
import { layoutDiagram } from '../../src/core/layout/layout';
import { allEdges, flatten, type DiagramLayout } from '../../src/core/layout/types';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import { DEFAULT_ROUTING_POLICY } from '../../src/core/routing/policy';
import { getRoutingCoverage, resetRoutingCoverage } from '../../src/core/routing/orthogonal';
import type { Point } from '../../src/core/model/types';

registerBuiltinSymbols();

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const read: FileReader = (p) => readFile(path.join(ROOT, p), 'utf8');
const FIXTURE_DIR = 'tests/fixtures/microbench';

async function buildLayout(projectFile: string): Promise<DiagramLayout> {
  const loaded = await loadProject(`${FIXTURE_DIR}/${projectFile}`, read, {
    portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
  });
  const layout = layoutDiagram(loaded.model, loaded.resolved.drawing, loaded.issues);
  expect(layout, `${projectFile}: layoutDiagram() が null を返した`).toBeTruthy();
  return layout!;
}

/** 直交折れ線の屈曲数 (連続する同一方向のセグメントは1屈曲として数えない)。 */
function bendCount(pointsPath: Point[]): number {
  if (pointsPath.length < 3) return 0;
  let bends = 0;
  let prevDx = Math.sign(pointsPath[1]!.x - pointsPath[0]!.x);
  let prevDy = Math.sign(pointsPath[1]!.y - pointsPath[0]!.y);
  for (let i = 2; i < pointsPath.length; i++) {
    const dx = Math.sign(pointsPath[i]!.x - pointsPath[i - 1]!.x);
    const dy = Math.sign(pointsPath[i]!.y - pointsPath[i - 1]!.y);
    if (dx !== prevDx || dy !== prevDy) bends++;
    prevDx = dx;
    prevDy = dy;
  }
  return bends;
}

/** Router v2の最初/最後の必須lead-outは任意の配線屈曲として数えない。 */
function policyBendCount(pointsPath: Point[], hasSelfPort: boolean): number {
  return hasSelfPort && pointsPath.length > 4 ? bendCount(pointsPath.slice(1, -1)) : bendCount(pointsPath);
}

/** 最初のセグメントの長さ (ポートからの lead 長)。 */
function firstSegmentLength(pointsPath: Point[]): number {
  if (pointsPath.length < 2) return 0;
  const [a, b] = pointsPath;
  return Math.hypot(b!.x - a!.x, b!.y - a!.y);
}

const FIXTURES = [
  { name: 'mb1: MUX -> DFF (SEL/CLK 別方向)', file: 'mb1-mux-dff.project.json' },
  { name: 'mb2: 1 source -> 3 sink fanout', file: 'mb2-fanout.project.json' },
  { name: 'mb3: Module境界 (input -> logic -> DFF -> output)', file: 'mb3-module-boundary.project.json' },
  { name: 'mb4: 非同期入力 -> 2FF Synchronizer', file: 'mb4-2ff-sync.project.json' },
];

describe('配線マイクロベンチ (PR-4/§7.6)', () => {
  beforeEach(() => {
    resetRoutingCoverage();
  });

  it.each(FIXTURES)('$name: エラーなくレイアウトできる', async ({ file }) => {
    const layout = await buildLayout(file);
    expect(layout.flat.length).toBeGreaterThan(0);
  });

  it.each(FIXTURES)('$name: symbol-symbol間のbranchはv2で配線される (§7.7、既知の制約あり)', async ({ file }) => {
    await buildLayout(file);
    const coverage = getRoutingCoverage();
    expect(coverage.totalBranches, file).toBeGreaterThan(0);
    expect(coverage.v2Branches + coverage.mixedBranches + coverage.v1Branches, file).toBe(
      coverage.totalBranches,
    );
    // Built-in MUX/FF/CDC symbols and Module boundary self-ports now expose
    // explicit v2 pin geometry, so every fixture exercises the v2 router.
    expect(coverage.v2Branches, file).toBeGreaterThan(0);
  });

  it.each(FIXTURES)('$name: 標準マイクロベンチのbranchは2屈曲以内 (§7.7)', async ({ file }) => {
    const layout = await buildLayout(file);
    const edges = allEdges(layout.root);
    expect(edges.length).toBeGreaterThan(0);

    for (const edge of edges) {
      if (!edge.visible) continue;
      for (const branch of edge.paths) {
        const hasSelfPort = edge.net.endpoints.some((endpoint) => endpoint.target.kind === 'self-port');
        expect(
          policyBendCount(branch, hasSelfPort),
          `${file}: net "${edge.net.name}" の branch が2屈曲を超える: ${JSON.stringify(branch)}`,
        ).toBeLessThanOrEqual(DEFAULT_ROUTING_POLICY.maxPreferredBends);
      }
    }
  });

  it.each(FIXTURES)('$name: ゼロ長/極端に短いsegmentが無い', async ({ file }) => {
    const layout = await buildLayout(file);
    const edges = allEdges(layout.root);

    for (const edge of edges) {
      if (!edge.visible) continue;
      for (const branch of edge.paths) {
        for (let i = 1; i < branch.length; i++) {
          const len = Math.hypot(branch[i]!.x - branch[i - 1]!.x, branch[i]!.y - branch[i - 1]!.y);
          expect(len, `${file}: net "${edge.net.name}" にゼロ長segmentがある`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('avoidSymbols=false はSymbol障害物回避で経路を変更しない', async () => {
    const projectFile = `${FIXTURE_DIR}/mb1-mux-dff.project.json`;
    const loaded = await loadProject(projectFile, read, {
      portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
    });
    const withAvoidance = layoutDiagram(loaded.model, loaded.resolved.drawing, loaded.issues);
    const withoutAvoidance = layoutDiagram(
      loaded.model,
      {
        ...loaded.resolved.drawing,
        layout: {
          ...loaded.resolved.drawing.layout,
          routing: { ...loaded.resolved.drawing.layout?.routing, avoidSymbols: false },
        },
      },
      loaded.issues,
    );
    expect(withAvoidance).toBeTruthy();
    expect(withoutAvoidance).toBeTruthy();
    // false のときはSymbol keep-outを候補評価へ渡さない。障害物を避けるための
    // 追加dogleg/leadは発生せず、障害物回避ONとは異なる最短候補になる。
    expect(allEdges(withoutAvoidance!.root).map((edge) => edge.paths)).not.toEqual(
      allEdges(withAvoidance!.root).map((edge) => edge.paths),
    );
  });

  it.each(FIXTURES)(
    '$name: 端子から最初の屈曲までの長さがrole別minimumLead以上',
    async ({ file }) => {
      const layout = await buildLayout(file);
      const edges = allEdges(layout.root);

      for (const edge of edges) {
        if (!edge.visible) continue;
        for (const branch of edge.paths) {
          if (branch.length < 2) continue;
          expect(
            firstSegmentLength(branch),
            `${file}: net "${edge.net.name}" の最初のsegmentがminimumLead未満`,
          ).toBeGreaterThanOrEqual(DEFAULT_ROUTING_POLICY.minimumLead.default);
        }
      }
    },
  );

  it('mb1: SELとCLKが異なる辺 (side) から入る (bottom vs left)', async () => {
    const layout = await buildLayout('mb1-mux-dff.project.json');
    const muxNode = flatten(layout.root).find((n) => n.symbol.type === 'mux');
    const ffNode = flatten(layout.root).find((n) => n.symbol.type === 'ff');
    expect(muxNode, 'mux node').toBeTruthy();
    expect(ffNode, 'ff node').toBeTruthy();

    const selPlacement = muxNode!.ports.get('SEL');
    const clkPlacement = ffNode!.ports.get('CLK');
    expect(selPlacement?.side, 'MUX.SEL side').toBe('bottom');
    expect(clkPlacement?.side, 'DFF.CLK side').toBe('left');
    expect(selPlacement?.side).not.toBe(clkPlacement?.side);
  });

  it('mb2: fanout netが1本のhyperedgeとして4端点 (source+3 sink) を持つ', async () => {
    const layout = await buildLayout('mb2-fanout.project.json');
    const edges = allEdges(layout.root);
    const fanoutEdge = edges.find((e) => e.net.name === 'src_fanout');
    expect(fanoutEdge, 'src_fanout edge').toBeTruthy();
    expect(fanoutEdge!.net.endpoints.length).toBe(4);
    // 1 source -> 3 sink なので、経路 (branch) も3本になる
    expect(fanoutEdge!.paths.length).toBe(3);
  });

  it('mb1: Module Port Escape Channel keeps the boundary lead straight', async () => {
    const layout = await buildLayout('mb1-mux-dff.project.json');
    const y = allEdges(layout.root).find((edge) => edge.net.name === 'y')!;
    const d0 = allEdges(layout.root).find((edge) => edge.net.name === 'd0')!;
    expect(y.paths).toHaveLength(1);
    expect(d0.paths).toHaveLength(1);

    const finalY = y.paths[0]!;
    const finalSegment = finalY[finalY.length - 1]!;
    const finalBefore = finalY[finalY.length - 2]!;
    expect(Math.hypot(finalSegment.x - finalBefore.x, finalSegment.y - finalBefore.y)).toBeGreaterThanOrEqual(
      DEFAULT_ROUTING_POLICY.modulePortLead - 0.5,
    );

    const inputPath = d0.paths[0]!;
    expect(Math.hypot(inputPath[1]!.x - inputPath[0]!.x, inputPath[1]!.y - inputPath[0]!.y)).toBeGreaterThanOrEqual(
      DEFAULT_ROUTING_POLICY.modulePortLead - 0.5,
    );
  });

  it('mb3: Module境界をまたぐport (u_sub.IN/OUT) を経由してlogic->DFFへ到達する', async () => {
    const layout = await buildLayout('mb3-module-boundary.project.json');
    const flat = flatten(layout.root);
    // root ("$module:mb3_top") 自体も symbol.type==='module' なので、
    // instanceName で "sub-1" (u_sub instance) を明示的に選ぶ。
    const subNode = flat.find((n) => n.id === 'sub-1');
    const cloudNode = flat.find((n) => n.symbol.type === 'logic');
    const ffNode = flat.find((n) => n.symbol.type === 'ff');
    expect(subNode, 'u_sub (expanded module instance) node').toBeTruthy();
    expect(cloudNode, 'logic cloud node').toBeTruthy();
    expect(ffNode, 'ff node').toBeTruthy();
    expect(subNode!.kind).toBe('module-expanded');
    // expanded module なので、logic/ff は u_sub node の子として配置されている
    expect(subNode!.children.some((c) => c.id === cloudNode!.id)).toBe(true);
    expect(subNode!.children.some((c) => c.id === ffNode!.id)).toBe(true);
  });

  it('mb4: 2FF Synchronizerが2段のDFFで構成される (stages=2)', async () => {
    const layout = await buildLayout('mb4-2ff-sync.project.json');
    const syncNode = flatten(layout.root).find((n) => n.symbol.type === 'cdc');
    expect(syncNode, 'cdc synchronizer node').toBeTruthy();
    expect(syncNode!.symbol.properties?.['stages']).toBe(2);
  });
});
