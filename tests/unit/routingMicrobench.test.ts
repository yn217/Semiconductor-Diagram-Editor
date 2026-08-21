/**
 * GAP_CLOSURE_IMPLEMENTATION_SPEC.md §7.6/§7.7 (PR-4): 配線マイクロベンチ構造テスト。
 *
 * §7.6 が列挙する4回路 (MUX+DFF/SEL・CLK別方向、fanout、Module境界越え、2FF同期器) を
 * tests/fixtures/microbench/ に固定 fixture として置き、§7.7 の受入れ条件のうち
 * 静的に検査できるものを確認する。
 *
 * 実装済みでない受入れ条件 (§7.7 の parallel spacing/lane分離/foreign port clearance の
 * 積極的な強制、role別 minimumLead 18/20px への引き上げ) は routing/policy.ts の
 * コメントが明示する通り RTE-2 未実装のため、ここでは「現状の実装が単純な回路で
 * 偶然満たしている値」を確認するに留め、実装されていない強制ロジックがあるかのような
 * 誤った主張はしない。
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
import { getRoutingCoverage, resetRoutingCoverage, segmentIntersectsRectOutsideCorridors } from '../../src/core/routing/orthogonal';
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

async function buildLayoutWithAvoidSymbols(projectFile: string, avoidSymbols: boolean): Promise<DiagramLayout> {
  const loaded = await loadProject(`${FIXTURE_DIR}/${projectFile}`, read, {
    portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
  });
  loaded.resolved.drawing.layout = {
    ...(loaded.resolved.drawing.layout ?? {}),
    routing: { ...(loaded.resolved.drawing.layout?.routing ?? {}), avoidSymbols },
  };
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

/** 最初のセグメントの長さ (ポートからの lead 長)。 */
function firstSegmentLength(pointsPath: Point[]): number {
  if (pointsPath.length < 2) return 0;
  const [a, b] = pointsPath;
  return Math.hypot(b!.x - a!.x, b!.y - a!.y);
}

/**
 * AABB の内部を配線が横切ったかを判定する。
 * 境界上の接触は Port の引き出し線が矩形境界に接するケースを除外するため、
 * intersection の判定対象にしない。
 */
function segmentCrossesRectInterior(a: Point, b: Point, rect: { x: number; y: number; w: number; h: number }): boolean {
  const left = rect.x;
  const right = rect.x + rect.w;
  const top = rect.y;
  const bottom = rect.y + rect.h;
  if (a.x === b.x) {
    return a.x > left && a.x < right && Math.max(Math.min(a.y, b.y), top) < Math.min(Math.max(a.y, b.y), bottom);
  }
  if (a.y === b.y) {
    return a.y > top && a.y < bottom && Math.max(Math.min(a.x, b.x), left) < Math.min(Math.max(a.x, b.x), right);
  }
  return false;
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
    // mux/ff(dff系)/cdc(synchronizer) はいずれも ROUTING_V2_SYMBOL_TYPES に含まれる型なので、
    // それらの間だけを結ぶ branch (self-portを経由しないもの) は必ず v2 になる。
    // mb1 (mux_to_ff) と mb3 (u_sub 内部の logic_to_ff) はこれに該当し v2Branches>0 になるが、
    // mb2/mb4 は全nettが $self (Module境界) を端点に含むため、self-portがv1のままの現状では
    // 純粋なv2 branchが1本も無い (v2Branches===0) — これも上記の既知の制約と同じ理由。
    if (file.startsWith('mb1') || file.startsWith('mb3')) {
      expect(coverage.v2Branches, file).toBeGreaterThan(0);
    }
    //
    // 既知の未実装 (このテストで追わないスコープ): GAP_CLOSURE_IMPLEMENTATION_SPEC.md §7.1 (RTE-1)
    // は「self-portを常にv1へ設定する現在の分岐を削除する」ことを求めており、Module境界の
    // self-port (frame.ports、terminalOf() の 'self-port' 分岐) は今も常に v1 のまま。
    // このため self-port を含む branch は v1-v1 or v2-v1 の "mixed" 判定になる。
    //
    // self-port を v2 化する変更を2回試した (normal を frame の内向きにして
    // computeModulePortGeometry() 経由で routingGeometryVersion を2にする):
    //   1回目: 旧 findObstacleAwarePath() ベースの routeBranchV2()。
    //   2回目: commit 686acee で導入された新しい A* Manhattan グリッド探索
    //          (routeOnRoutingGrid()、simplifyManhattan() で簡略化) ベース。
    // どちらも mb1/mb3 の CLK net で7屈曲の経路になり、§7.7 の「2屈曲以内」に
    // 違反する退行が実測で再現した (2回目の詳細な経路例は git履歴のこのテスト
    // ファイルの過去バージョンを参照)。2つの独立したpathfinding実装で同じ症状が
    // 出たことから、原因はpathfindingアルゴリズム自体ではなく、self-portの
    // lead-out終点計算 (computeLeadOutEndpoint) かcandidate生成 (routeBranchWithCandidates
    // の候補列挙) 側にあると考えられる — 具体的には、self-portのnormalが
    // Module内側を向くため、lead-out終点がCLK宛先から見て不自然な位置
    // (探索空間の反対側寄り) に置かれ、探索自体は正しく動いても最短経路が
    // 遠回りになっている可能性が高い。RTE-2 (lane分離・段階的緩和) 相当の
    // 設計判断が要るため、退行を出さないよう2回とも revert した —
    // self-portのv2化はRTE-1の残作業として明示的に未完了のままにする。
    // mb3 は module-instance 境界 (u_sub 自体のport。module型はROUTING_V2_SYMBOL_TYPESに
    // 含まれず常にv1) もさらに横切るため、v1Branchesが残るのも同じ理由で現状は正しい。
  });

  it.each(FIXTURES)('$name: 標準マイクロベンチのbranchは2屈曲以内 (§7.7)', async ({ file }) => {
    const layout = await buildLayout(file);
    const edges = allEdges(layout.root);
    expect(edges.length).toBeGreaterThan(0);

    for (const edge of edges) {
      if (!edge.visible) continue;
      for (const branch of edge.paths) {
        expect(
          bendCount(branch),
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

  it.each(FIXTURES)(
    '$name: v1/mixed/v2 の経路が第三シンボルのAABB内部を横切らない',
    async ({ file }) => {
      const layout = await buildLayout(file);
      const nodesByInstance = new Map(flatten(layout.root).map((node) => [node.instanceName, node]));
      const edges = allEdges(layout.root);
      let checkedUnrelatedSymbol = false;

      for (const edge of edges) {
        if (!edge.visible) continue;
        const endpointInstances = new Set(edge.net.endpoints.map((endpoint) => endpoint.endpoint.instance));
        const unrelated = [...nodesByInstance.values()].filter(
          (node) =>
            node.kind === 'symbol' &&
            node.instanceName !== '$self' &&
            !endpointInstances.has(node.instanceName),
        );
        for (const node of unrelated) {
          for (const branch of edge.paths) {
            for (let i = 1; i < branch.length; i++) {
              expect(
                segmentCrossesRectInterior(branch[i - 1]!, branch[i]!, node.rect),
                `${file}: net "${edge.net.name}" が第三シンボル ${node.instanceName} のAABB内部を横切る`,
              ).toBe(false);
            }
          }
          checkedUnrelatedSymbol = true;
        }
      }

      // Fixtureに第三シンボルがある場合は、テストが実際に検査対象を持つことも保証する。
      if (file.startsWith('mb3')) expect(checkedUnrelatedSymbol, file).toBe(true);
    },
  );

  it('avoidSymbols=false は障害物回避を無効にし、経路選択を変更しない', async () => {
    const withAvoidance = await buildLayoutWithAvoidSymbols('mb1-mux-dff.project.json', true);
    const withoutAvoidance = await buildLayoutWithAvoidSymbols('mb1-mux-dff.project.json', false);
    const pathFor = (layout: DiagramLayout) =>
      allEdges(layout.root).flatMap((edge) => edge.paths.map((path) => path.map((point) => `${point.x},${point.y}`).join(' ')));

    // This is intentionally a production layout comparison, not a synthetic
    // candidate test: disabling the option must not silently invoke obstacle
    // detours or alter the legacy candidate ordering.
    expect(pathFor(withoutAvoidance)).not.toEqual(pathFor(withAvoidance));
  });

  it('source/destination SymbolはPort corridorだけ許可し、本体再侵入は衝突とする', () => {
    const body = { x: 100, y: 100, w: 100, h: 80 };
    const corridor = { x: 84, y: 136, w: 16, h: 8 };
    expect(segmentIntersectsRectOutsideCorridors({ x: 100, y: 140 }, { x: 84, y: 140 }, body, [corridor])).toBe(false);
    expect(segmentIntersectsRectOutsideCorridors({ x: 100, y: 140 }, { x: 200, y: 140 }, body, [corridor])).toBe(true);
  });

  it.each(FIXTURES)(
    '$name: 端子から最初の屈曲までの長さが現行のminimumLead (14px、role区別は未実装) 以上',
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
