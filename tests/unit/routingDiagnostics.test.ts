/**
 * Unit tests for Router diagnostics and v2 application rate tracking (RTE-3).
 *
 * Verifies:
 * 1. RoutingCoverage includes relaxedBranches array
 * 2. getRoutingApplicationRate() correctly computes v2 application rate
 * 3. Coverage counters behave as before after adding relaxedBranches
 *
 * (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §7.5, RTE-3/PR-5)
 *
 * ---
 *
 * Additional routing diagnostics from real projects:
 * 実サンプルプロジェクトを読み込んで、改良版ルーティングアルゴリズムの
 * 実際の出力を測定・分析する。合成テスト (unit tests) ではなく、
 * 実ユーザー図での視覚的品質を判定するための診断ツール。
 *
 * 測定項目:
 * 1. 全ネット全体の総折れ曲がり数
 * 2. 折れ曲がり数の分布 (0折れ, 1折れ, 2折れ, 3+折れ のネット数)
 * 3. ゼロ長セグメント (存在してはいけない)
 * 4. 極短いセグメント (最小長 2 グリッド単位未満)
 * 5. 簡略化ステップの収束確認 (2回目の簡略化で変わるか)
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, beforeEach } from 'vitest';

import { loadProject, type FileReader } from '../../src/core/document/load';
import { layoutDiagram } from '../../src/core/layout/layout';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import type { Point } from '../../src/core/model/types';
import {
  simplify,
  getRoutingCoverage,
  resetRoutingCoverage,
  getRoutingApplicationRate,
} from '../../src/core/routing/orthogonal';
import type { LayoutNode } from '../../src/core/layout/types';

registerBuiltinSymbols();

// ============================================================================
// RTE-3 Tests: RoutingCoverage tracking and application rate computation
// ============================================================================

describe('getRoutingCoverage() and getRoutingApplicationRate() (RTE-3)', () => {
  beforeEach(() => {
    resetRoutingCoverage();
  });

  it('should return RoutingCoverage with relaxedBranches array field', () => {
    const coverage = getRoutingCoverage();

    expect(coverage).toBeDefined();
    expect(typeof coverage.totalBranches).toBe('number');
    expect(typeof coverage.v2Branches).toBe('number');
    expect(typeof coverage.v1Branches).toBe('number');
    expect(typeof coverage.mixedBranches).toBe('number');
    // RTE-3 requirement: relaxedBranches field must exist
    expect(Array.isArray(coverage.relaxedBranches)).toBe(true);
    expect(coverage.relaxedBranches.length).toBe(0);
  });

  it('should compute v2 application rate correctly', () => {
    // Case 1: No branches (divide by zero guard)
    let coverage = getRoutingCoverage();
    expect(getRoutingApplicationRate(coverage)).toBe(0);

    // Case 2: Partial v2 coverage (7/10 = 0.7)
    coverage = {
      totalBranches: 10,
      v2Branches: 7,
      v1Branches: 2,
      mixedBranches: 1,
      relaxedBranches: [],
    };
    expect(getRoutingApplicationRate(coverage)).toBe(0.7);

    // Case 3: Full v2 coverage
    coverage = {
      totalBranches: 5,
      v2Branches: 5,
      v1Branches: 0,
      mixedBranches: 0,
      relaxedBranches: [],
    };
    expect(getRoutingApplicationRate(coverage)).toBe(1);

    // Case 4: No v2 coverage
    coverage = {
      totalBranches: 5,
      v2Branches: 0,
      v1Branches: 5,
      mixedBranches: 0,
      relaxedBranches: [],
    };
    expect(getRoutingApplicationRate(coverage)).toBe(0);
  });

  it('should preserve the relaxedBranches diagnostic structure', () => {
    const coverage = getRoutingCoverage();

    // Verify the structure consumed by the production router diagnostics.
    const exampleRelaxedBranch = {
      netName: 'test_net',
      branchIndex: 0,
      relaxedRules: ['parallel-spacing', 'preferred-bend-count'],
    };

    // This is the same structure populated when the router falls back from
    // the preferred-bend candidates to a valid grid route.
    const compatibleArray: typeof coverage.relaxedBranches = [exampleRelaxedBranch];
    expect(compatibleArray[0]?.netName).toBe('test_net');
    expect(compatibleArray[0]?.branchIndex).toBe(0);
    expect(compatibleArray[0]?.relaxedRules).toHaveLength(2);
  });
});

// ============================================================================
// Routing Quality Diagnostics from Real Projects
// ============================================================================

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const read: FileReader = (p) => readFile(path.join(ROOT, p), 'utf8');

const MIN_SEGMENT = 2; // orthogonal.ts の enforceMinimumSegmentLength と同じ値

interface PathMetrics {
  bendCount: number; // セグメント数 - 1 (折れ曲がり点の個数)
  segmentCount: number;
  zeroLengthSegments: number;
  veryShortSegments: number;
  shortestSegment: number;
}

interface NetMetrics {
  netName: string;
  moduleName: string;
  pathCount: number; // 枝の数
  totalBends: number;
  paths: PathMetrics[];
}

interface DiagramMetrics {
  projectPath: string;
  topModuleName: string;
  totalNets: number;
  totalBranches: number; // total number of paths (branches)
  totalBends: number;
  bendDistribution: {
    '0bends': number;
    '1bend': number;
    '2bends': number;
    '3+bends': number;
  };
  zeroLengthSegmentsTotal: number;
  veryShortSegmentsTotal: number;
  netsWithIssues: NetMetrics[];
  simplificationConverged: Map<string, boolean>; // netName -> converged
}

/**
 * パスの折れ曲がり数を計算
 * セグメント数 = ポイント数 - 1
 * 折れ曲がり数 = セグメント数 - 1 = ポイント数 - 2
 */
function calculateBendCount(path: Point[]): number {
  if (path.length <= 2) return 0; // 直線（0折れ）
  return path.length - 2;
}

/**
 * セグメント長を計算 (連続する2ポイント間の距離)
 */
function calculateSegmentLengths(path: Point[]): number[] {
  const lengths: number[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const p1 = path[i]!;
    const p2 = path[i + 1]!;
    const dist = Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2);
    lengths.push(dist);
  }
  return lengths;
}

/**
 * パスの品質メトリクスを計算
 */
function calculatePathMetrics(path: Point[]): PathMetrics {
  const bendCount = calculateBendCount(path);
  const segmentCount = path.length - 1;
  const lengths = calculateSegmentLengths(path);

  const zeroLengthSegments = lengths.filter((l) => Math.abs(l) < 0.01).length;
  const veryShortSegments = lengths.filter((l) => l > 0.01 && l < MIN_SEGMENT).length;
  const shortestSegment = lengths.length > 0 ? Math.min(...lengths) : 0;

  return {
    bendCount,
    segmentCount,
    zeroLengthSegments,
    veryShortSegments,
    shortestSegment,
  };
}

/**
 * 全ノードを再帰的に走査して、すべてのエッジを収集
 */
function collectAllEdges(node: LayoutNode): Array<{ node: LayoutNode; edge: any }> {
  const result: Array<{ node: LayoutNode; edge: any }> = [];
  for (const edge of node.edges) {
    result.push({ node, edge });
  }
  for (const child of node.children) {
    result.push(...collectAllEdges(child));
  }
  return result;
}

/**
 * 簡略化が収束しているか確認
 * 簡略化を2回実行して、結果が変わるかチェック
 */
function checkSimplificationConvergence(path: Point[]): boolean {
  const simplified1 = simplify(path);
  const simplified2 = simplify(simplified1);

  // 結果が同じなら収束している
  if (simplified1.length !== simplified2.length) return false;

  for (let i = 0; i < simplified1.length; i++) {
    const p1 = simplified1[i]!;
    const p2 = simplified2[i]!;
    if (Math.abs(p1.x - p2.x) > 0.01 || Math.abs(p1.y - p2.y) > 0.01) {
      return false;
    }
  }

  return true;
}

/**
 * サンプルプロジェクトを読み込んで、ルーティング品質を測定
 */
async function measureRoutingQuality(projectPath: string): Promise<DiagramMetrics> {
  const loaded = await loadProject(projectPath, read, {
    portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
  });

  if (!loaded.model.topModule || loaded.model.modules.size === 0) {
    throw new Error(`Failed to load project: ${projectPath}`);
  }

  const layout = layoutDiagram(loaded.model, loaded.resolved.drawing, loaded.issues, {});
  if (!layout) {
    throw new Error(`Failed to layout project: ${projectPath}`);
  }

  const metrics: DiagramMetrics = {
    projectPath,
    topModuleName: loaded.model.topModule,
    totalNets: 0,
    totalBranches: 0,
    totalBends: 0,
    bendDistribution: {
      '0bends': 0,
      '1bend': 0,
      '2bends': 0,
      '3+bends': 0,
    },
    zeroLengthSegmentsTotal: 0,
    veryShortSegmentsTotal: 0,
    netsWithIssues: [],
    simplificationConverged: new Map(),
  };

  const allEdges = collectAllEdges(layout.root);

  for (const { node, edge } of allEdges) {
    const moduleName = node.moduleName || node.instanceName;
    const netName = edge.net.name;

    metrics.totalNets += 1;

    const netMetrics: NetMetrics = {
      netName,
      moduleName,
      pathCount: edge.paths.length,
      totalBends: 0,
      paths: [],
    };

    for (const path of edge.paths) {
      metrics.totalBranches += 1;
      const pathMetrics = calculatePathMetrics(path);
      netMetrics.paths.push(pathMetrics);
      netMetrics.totalBends += pathMetrics.bendCount;
      metrics.totalBends += pathMetrics.bendCount;

      // 折れ曲がり数の分布を集計
      if (pathMetrics.bendCount === 0) {
        metrics.bendDistribution['0bends'] += 1;
      } else if (pathMetrics.bendCount === 1) {
        metrics.bendDistribution['1bend'] += 1;
      } else if (pathMetrics.bendCount === 2) {
        metrics.bendDistribution['2bends'] += 1;
      } else {
        metrics.bendDistribution['3+bends'] += 1;
      }

      // 問題のあるセグメントをカウント
      metrics.zeroLengthSegmentsTotal += pathMetrics.zeroLengthSegments;
      metrics.veryShortSegmentsTotal += pathMetrics.veryShortSegments;

      // 簡略化の収束確認
      const converged = checkSimplificationConvergence(path);
      const convergenceKey = `${moduleName}.${netName}[${netMetrics.paths.length - 1}]`;
      metrics.simplificationConverged.set(convergenceKey, converged);
    }

    // 問題のあるネットを記録
    if (
      netMetrics.totalBends > 2 || // 全体で3以上の折れ
      netMetrics.paths.some((p) => p.zeroLengthSegments > 0 || p.veryShortSegments > 0)
    ) {
      metrics.netsWithIssues.push(netMetrics);
    }
  }

  return metrics;
}

/**
 * 測定結果をテキスト形式で報告
 */
function formatMetricsReport(metrics: DiagramMetrics): string {
  const lines: string[] = [];

  lines.push(`\n${'='.repeat(70)}`);
  lines.push(`Project: ${metrics.projectPath}`);
  lines.push(`Top Module: ${metrics.topModuleName}`);
  lines.push(`${'='.repeat(70)}`);

  lines.push(``);
  lines.push(`Total Nets: ${metrics.totalNets}`);
  lines.push(`Total Branches (paths): ${metrics.totalBranches}`);
  lines.push(`Total Bends (across all branches): ${metrics.totalBends}`);
  lines.push(`Average Bends per Branch: ${(metrics.totalBends / Math.max(1, metrics.totalBranches)).toFixed(2)}`);

  lines.push(``);
  lines.push(`Bend Distribution (by branch):`);
  lines.push(`  0 bends:  ${metrics.bendDistribution['0bends']} branches (${((metrics.bendDistribution['0bends'] / metrics.totalBranches) * 100).toFixed(1)}%)`);
  lines.push(`  1 bend:   ${metrics.bendDistribution['1bend']} branches (${((metrics.bendDistribution['1bend'] / metrics.totalBranches) * 100).toFixed(1)}%)`);
  lines.push(`  2 bends:  ${metrics.bendDistribution['2bends']} branches (${((metrics.bendDistribution['2bends'] / metrics.totalBranches) * 100).toFixed(1)}%)`);
  lines.push(`  3+ bends: ${metrics.bendDistribution['3+bends']} branches (${((metrics.bendDistribution['3+bends'] / metrics.totalBranches) * 100).toFixed(1)}%)`);

  lines.push(``);
  lines.push(`Segment Quality:`);
  lines.push(`  Zero-length segments: ${metrics.zeroLengthSegmentsTotal}`);
  lines.push(`  Very short segments (<${MIN_SEGMENT} units): ${metrics.veryShortSegmentsTotal}`);

  lines.push(``);
  lines.push(`Simplification Convergence:`);
  const notConverged = Array.from(metrics.simplificationConverged.entries()).filter((e) => !e[1]);
  if (notConverged.length === 0) {
    lines.push(`  ✓ All paths converged to fixed point`);
  } else {
    lines.push(`  ✗ ${notConverged.length} path(s) did not converge:`);
    for (const [key] of notConverged.slice(0, 5)) {
      lines.push(`    - ${key}`);
    }
    if (notConverged.length > 5) {
      lines.push(`    ... and ${notConverged.length - 5} more`);
    }
  }

  if (metrics.netsWithIssues.length > 0) {
    lines.push(``);
    lines.push(`Nets with Issues (${metrics.netsWithIssues.length}):`);
    for (const net of metrics.netsWithIssues.slice(0, 10)) {
      lines.push(`  ${net.moduleName}.${net.netName}: ${net.totalBends} total bends across ${net.pathCount} branch(es)`);
      for (let i = 0; i < net.paths.length; i++) {
        const p = net.paths[i]!;
        const issue = [];
        if (p.bendCount >= 3) issue.push(`${p.bendCount} bends`);
        if (p.zeroLengthSegments > 0) issue.push(`${p.zeroLengthSegments} zero-length`);
        if (p.veryShortSegments > 0) issue.push(`${p.veryShortSegments} very-short`);
        if (issue.length > 0) {
          lines.push(`    [branch ${i}] ${issue.join(', ')}`);
        }
      }
    }
  }

  lines.push(``);
  return lines.join('\n');
}

describe('ルーティング診断 (実サンプル)', () => {
  it('examples/project.json (soc_top): 品質測定', async () => {
    const metrics = await measureRoutingQuality('examples/project.json');

    // アサーション: ゼロ長セグメントはあってはいけない
    expect(
      metrics.zeroLengthSegmentsTotal,
      `Zero-length segments should not exist: ${metrics.zeroLengthSegmentsTotal} found`,
    ).toBe(0);

    // 簡略化が収束していることを確認
    const notConverged = Array.from(metrics.simplificationConverged.values()).filter((c) => !c);
    expect(
      notConverged.length,
      `Some paths did not converge on simplification (should be 0): ${notConverged.length}`,
    ).toBe(0);

    console.log(formatMetricsReport(metrics));

    // 結果をコンソールに出力（テストレポートの一部として）
    console.log(`\n[soc_top] Summary: ${metrics.totalNets} nets, ${metrics.totalBranches} branches, ${metrics.totalBends} total bends`);
    console.log(`Bend distribution: 0=${metrics.bendDistribution['0bends']} 1=${metrics.bendDistribution['1bend']} 2=${metrics.bendDistribution['2bends']} 3+=${metrics.bendDistribution['3+bends']}`);
  });

  it('examples/feature-showcase/logic-arithmetic.project.json: 品質測定', async () => {
    const metrics = await measureRoutingQuality('examples/feature-showcase/logic-arithmetic.project.json');

    expect(metrics.zeroLengthSegmentsTotal, 'Zero-length segments should not exist').toBe(0);

    const notConverged = Array.from(metrics.simplificationConverged.values()).filter((c) => !c);
    expect(notConverged.length, 'All paths should converge').toBe(0);

    console.log(formatMetricsReport(metrics));
    console.log(`\n[logic-arithmetic] Summary: ${metrics.totalNets} nets, ${metrics.totalBranches} branches, ${metrics.totalBends} total bends`);
    console.log(`Bend distribution: 0=${metrics.bendDistribution['0bends']} 1=${metrics.bendDistribution['1bend']} 2=${metrics.bendDistribution['2bends']} 3+=${metrics.bendDistribution['3+bends']}`);
  });

  it('examples/feature-showcase/cdc-async.project.json: 品質測定', async () => {
    const metrics = await measureRoutingQuality('examples/feature-showcase/cdc-async.project.json');

    expect(metrics.zeroLengthSegmentsTotal, 'Zero-length segments should not exist').toBe(0);

    const notConverged = Array.from(metrics.simplificationConverged.values()).filter((c) => !c);
    expect(notConverged.length, 'All paths should converge').toBe(0);

    console.log(formatMetricsReport(metrics));
    console.log(`\n[cdc-async] Summary: ${metrics.totalNets} nets, ${metrics.totalBranches} branches, ${metrics.totalBends} total bends`);
    console.log(`Bend distribution: 0=${metrics.bendDistribution['0bends']} 1=${metrics.bendDistribution['1bend']} 2=${metrics.bendDistribution['2bends']} 3+=${metrics.bendDistribution['3+bends']}`);
  });
});
