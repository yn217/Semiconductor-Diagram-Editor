/**
 * 直交配線 (仕様書 §7.4) — 改良版
 *
 * 1本の Net は複数端点を持つ。出力側を幹として、各入力へ枝を伸ばす。
 * 枝が共通の縦線 (trunk) を通るので、分岐点が自然に一箇所へ集まる。
 *
 * 丸を描くのは **明示 Junction だけ**。線が交差しただけでは接続を意味しない
 * ——これは受け入れ条件に明記されている。交差点に勝手に丸を置かないこと。
 *
 * ルーティング戦略の改良:
 * 1. 候補ファースト (0/1/2折れ曲がり) を試してから汎用探索へフォールバック
 * 2. 辞書式コスト関数 (折れ曲がり数 >> 交差数 >> 経路長)
 * 3. ポート方向の考慮 (出口/入口の向き優先)
 * 4. 経路簡略化パス (冗長点削除、最短化)
 */

import type { LayoutContext } from '../layout/layout';
import { visibilityOf } from '../layout/settings';
import type { JunctionPlacement, LayoutEdge, LayoutNode, SymbolGeometry } from '../layout/types';
import { symbolGeometryOf } from '../layout/renderScene';
import type { ModuleModel, NetModel, ResolvedEndpoint } from '../model/semantic';
import type { JunctionJson, Point, Rect } from '../model/types';
import { computeRoutingKeepout } from '../symbols/geometry';
import { routeOnRoutingGrid } from './routingGrid';
import { DEFAULT_ROUTING_POLICY } from './policy';

/** 端点の実座標と、その端点が線を出す向き。 */
interface Terminal {
  at: Point;
  /** 線が伸びる向き。ポートが載っている辺から決まる。 */
  heading: 'left' | 'right' | 'up' | 'down';
  isSource: boolean;
  endpoint: ResolvedEndpoint;
  /** Routing geometry version (R2: 1 = legacy, 2 = with normal/minimumLead). */
  routingGeometryVersion: 1 | 2;
  /** Port出射方向の単位ベクトル (v2 symbols のみ)。 */
  normal?: { x: number; y: number };
  /** ポートからの最小リード長 (v2 symbols のみ)。 */
  minimumLead?: number;
}

/**
 * ルーティング診断の格納。テスト用に routeNet() の動作を検査できるようにする。
 * Map<netName, Map<branchIndex, RoutingDiagnostics>>
 */
const routingDiagnosticsCache = new Map<string, Map<number, RoutingDiagnostics>>();

/**
 * Router v2 の適用率 (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §7.5/RTE-3)。
 *
 * 「Router v2 を作っただけでは Complete ではない。Production 回路の大多数が
 * 実際に Router v2 を通っていることを確認する」(VQ-4) の計測部分だけを担う —
 * 挙動は一切変えず、routingModeFor() が既に出している判定を集計するだけ。
 * lane 分離や段階的制約緩和 (RTE-2) はまだ実装しておらず、このカウンタも
 * それらを測っていない (v2RoutedBranches はあくまで routingMode==='v2' の枝数)。
 */
export interface RoutingCoverage {
  totalBranches: number;
  v2Branches: number;
  v1Branches: number;
  mixedBranches: number;
  /** Branches that required constraint relaxation to find a valid route (RTE-2). */
  relaxedBranches: Array<{
    netName: string;
    branchIndex: number;
    relaxedRules: string[];
  }>;
}

let routingCoverage: RoutingCoverage = {
  totalBranches: 0,
  v2Branches: 0,
  v1Branches: 0,
  mixedBranches: 0,
  relaxedBranches: [],
};

/** 直近の routeNets() 呼び出しで集計した Router v2 適用率を返す。 */
export function getRoutingCoverage(): RoutingCoverage {
  return { ...routingCoverage };
}

/**
 * Router v2 適用率（パーセンテージ）を計算する。
 * @param coverage getRoutingCoverage() から取得したRoutingCoverage
 * @returns v2Branches / totalBranches の比率（0.0〜1.0）、またはtotalBranchesが0の場合は0
 */
export function getRoutingApplicationRate(coverage: RoutingCoverage): number {
  if (coverage.totalBranches === 0) return 0;
  return coverage.v2Branches / coverage.totalBranches;
}

/**
 * 集計をリセットする。`routeNets()` は expanded module ごとに複数回呼ばれるため
 * (再帰的に子 Module の中身も配線する)、1回の layoutDiagram() 呼び出し全体で
 * 累積させる必要がある — ここでのリセットは module 単位ではなく、
 * layoutDiagram() の入口で1回だけ呼ぶ。
 */
export function resetRoutingCoverage(): void {
  routingCoverage = {
    totalBranches: 0,
    v2Branches: 0,
    v1Branches: 0,
    mixedBranches: 0,
    relaxedBranches: [],
  };
}

/**
 * 指定 Net のルーティング診断を取得する。
 * @param netName Net 名
 * @param branchIndex 枝の番号（複数枝がある場合）
 * @returns ルーティング診断、または undefined（計算されていない）
 */
export function getRoutingDiagnostics(netName: string, branchIndex: number): RoutingDiagnostics | undefined {
  return routingDiagnosticsCache.get(netName)?.get(branchIndex);
}

/**
 * ルーティング診断キャッシュをクリアする（テスト間での状態隔離用）。
 */
export function clearRoutingDiagnosticsCache(): void {
  routingDiagnosticsCache.clear();
}

export function routeNets(
  ctx: LayoutContext,
  module: ModuleModel,
  frame: LayoutNode,
): LayoutEdge[] {
  // GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.5 移行完了条件「Routerが
  // LayoutNode.ports から端子制約を再構築する処理」を禁止する項目に対応する。
  // symbolGeometryOf() (PR-1 の GeometryEngine、Renderer/Debug Overlay と
  // 同じ関数) を唯一の情報源にし、frame の子ノードぶんだけこのモジュールの
  // 配線パス全体で1回だけ計算する (子ノードごとに複数回呼ばれるのを避ける)。
  const geometryByInstance = new Map(frame.children.map((c) => [c.instanceName, symbolGeometryOf(c)]));
  const out: LayoutEdge[] = [];

  for (const net of module.nets) {
    const edge = ctx.issues.isolate(
      'routes',
      { scope: 'net', entityId: net.name, moduleName: module.name },
      () => routeNet(ctx, net, frame, geometryByInstance),
    );
    if (edge) out.push(edge);
  }

  return out;
}

function routeNet(
  ctx: LayoutContext,
  net: NetModel,
  frame: LayoutNode,
  geometryByInstance: ReadonlyMap<string, SymbolGeometry>,
): LayoutEdge | undefined {
  if (!net.enabled) return undefined;

  const terminals: Terminal[] = [];
  for (const e of net.endpoints) {
    const t = terminalOf(e, frame, geometryByInstance);
    if (t) terminals.push(t);
  }

  // 端点が1つ以下なら線にならない。意味モデル側で既に警告済み
  if (terminals.length < 2) return undefined;

  const visible = visibilityOf(ctx.settings, net.role) === 'full';
  const gap = ctx.settings.spacing.edge;

  // 出力側を幹にする。出力が無い Net (input どうしの接続など) は
  // 最も左の端点を代用の幹にして、線が繋がる状態を保つ
  const sources = terminals.filter((t) => t.isSource);
  const trunk = sources[0] ?? [...terminals].sort((a, b) => a.at.x - b.at.x)[0]!;
  const branches = terminals.filter((t) => t !== trunk);

  const trunkX = chooseTrunkX(trunk, branches, gap);
  const paths: Point[][] = [];
  const obstacles = buildObstacleSet(frame);

  // Router v2 対応: keep-out リストを一度だけ構築
  const keepoutList: RoutingKeepout[] = [];
  if (ctx.settings.routing.avoidSymbols) {
    for (const child of frame.children) {
      if (child.instance && child.instance.routingGeometryVersion === 2) {
        const childPorts = Array.from(child.ports.values()).map((p) => ({
          name: p.port.name,
          direction: p.port.direction,
          side: p.side,
          at: p.outer,
          normal: p.normal,
          minimumLead: p.minimumLead,
        }));
        const { keepout, corridors } = computeRoutingKeepout(
          child.rect,
          childPorts,
          DEFAULT_ROUTING_POLICY.symbolClearance,
        );
        keepoutList.push({ bounds: child.rect, keepout, corridors, ports: childPorts.map((port) => port.at) });
      }
    }
  }

  // Router v2 対応: mixed-mode net のログを一度だけ記録する
  let mixedModeDiagnosticEmitted = false;

  // 診断結果を格納するための Map
  const netDiagnostics = new Map<number, RoutingDiagnostics>();

  for (let branchIndex = 0; branchIndex < branches.length; branchIndex++) {
    const b = branches[branchIndex]!;
    const routingMode = routingModeFor(trunk, b);

    routingCoverage.totalBranches++;
    if (routingMode === 'v2') routingCoverage.v2Branches++;
    else if (routingMode === 'v1') routingCoverage.v1Branches++;
    else routingCoverage.mixedBranches++;

    // mixed mode の場合、診断ログを1回だけ記録（§2.3、§2.4）
    if (routingMode === 'mixed' && !mixedModeDiagnosticEmitted) {
      ctx.issues.info({
        scope: 'net',
        code: 'mixed-routing-geometry',
        message: `Mixed routing geometry detected: ${trunk.endpoint.endpoint?.instance ?? 'module'}.${trunk.endpoint.endpoint?.port} (v${trunk.routingGeometryVersion}) → ${b.endpoint.endpoint?.instance ?? 'module'}.${b.endpoint.endpoint?.port} (v${b.routingGeometryVersion}). Constraints (keep-out, lead-out) not applied.`,
        action: 'none',
        entityId: net.name,
      });
      mixedModeDiagnosticEmitted = true;
    }

    const routeStyle = net.routeStyle ?? ctx.settings.routing.style;
    const path =
      routeStyle === 'direct'
        ? [trunk.at, b.at]
        : routeStyle === 'polyline' && net.waypoints && net.waypoints.length > 0
          ? [trunk.at, ...net.waypoints, b.at]
        : routeBranchWithCandidates(
            trunk,
            b,
            trunkX,
            gap,
            frame,
            obstacles,
            paths,
            routingMode,
            ctx.settings.routingGrid,
            keepoutList,
            (relaxedRules) => {
              if (relaxedRules.length > 0) {
                routingCoverage.relaxedBranches.push({ netName: net.name, branchIndex, relaxedRules });
              }
            },
            (rules) => {
              ctx.issues.warn({
                scope: 'net',
                code: 'routing-hard-constraint-unresolved',
                message: `No route satisfies hard constraints for ${net.name} branch ${branchIndex}; retained fallback with: ${rules.join(', ')}.`,
                action: 'fallback',
                entityId: net.name,
              });
            },
          );

    // Priority 1: Use simplifyV2 for v2 paths to preserve keep-out-avoiding bends
    const simplifiedPath = routingMode === 'v2' ? simplifyV2(path, keepoutList) : simplify(path);
    paths.push(simplifiedPath);

    // v2-v2 パスの診断を計算して格納
    if (routingMode === 'v2') {
      const diag = computeRoutingDiagnostics(simplifiedPath, keepoutList, trunk, b, paths);
      netDiagnostics.set(branchIndex, diag);
    }
  }

  // 診断結果をキャッシュに格納
  if (netDiagnostics.size > 0) {
    routingDiagnosticsCache.set(net.name, netDiagnostics);
  }

  // 手動 Waypoint があれば最初の経路に差し込む (仕様書 §7.4)
  if (net.routeStyle !== 'polyline' && net.waypoints && net.waypoints.length > 0 && paths[0]) {
    paths[0] = simplify(insertWaypoints(paths[0], net.waypoints));
  }

  return {
    net,
    paths,
    junctions: placeJunctions(ctx, net, { x: trunkX, y: trunk.at.y }, paths),
    visible,
  };
}

/**
 * 端点の座標を引く。
 *
 * Module 自身の Port は **内側の接続点** を使う。外側は親の図が使う点なので、
 * ここで外側を使うと線が枠を突き抜けてしまう (仕様書 §4.4)。
 *
 * R2: terminal に routingGeometryVersion, normal, minimumLead を保持（§2.3）
 * Module self-port は常に v1、Symbol instance は node.instance?.routingGeometryVersion から取得
 */
function terminalOf(
  e: ResolvedEndpoint,
  frame: LayoutNode,
  geometryByInstance: ReadonlyMap<string, SymbolGeometry>,
): Terminal | undefined {
  if (e.target.kind === 'self-port') {
    const p = frame.ports.get(e.target.port.name);
    if (!p) return undefined;
    return {
      at: p.inner,
      heading: inwardHeading(p.side),
      // Module の input Port は内部から見ると信号源
      isSource: e.target.port.direction === 'input',
      endpoint: e,
      // Module 自身のポート (self-port) は常に v1
      routingGeometryVersion: p.normal && p.minimumLead !== undefined ? 2 : 1,
      normal: p.normal,
      minimumLead: p.minimumLead,
    };
  }

  // GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.5 移行完了条件「Routerが
  // LayoutNode.ports から端子制約を再構築する処理」を禁止する項目に対応する。
  // symbolGeometryOf() (renderScene.ts、Renderer/Debug Overlay と同じ関数) が
  // 唯一の情報源。bounds/ports/routingGeometryVersion はすべてここから読む。
  const geom = geometryByInstance.get(e.endpoint.instance);
  if (!geom) return undefined;

  const placement = geom.ports.find((p) => p.name === e.endpoint.port);
  if (!placement) {
    // Port 一覧が未確定な Symbol。中心へ寄せてでも線は繋いでおく
    return {
      at: { x: geom.bounds.x + geom.bounds.w / 2, y: geom.bounds.y + geom.bounds.h / 2 },
      heading: 'right',
      isSource: false,
      endpoint: e,
      // 不完全な placement の場合は v1 扱い（安全弁）
      routingGeometryVersion: geom.routingGeometryVersion,
    };
  }

  return {
    at: placement.at,
    heading: outwardHeading(placement.side),
    isSource: placement.direction === 'output',
    endpoint: e,
    routingGeometryVersion: geom.routingGeometryVersion,
    // v2 symbol のみ normal/minimumLead を保持
    normal: placement.normal,
    minimumLead: placement.minimumLead,
  };
}

/** Symbol から外へ出る向き。 */
function outwardHeading(side: string): Terminal['heading'] {
  if (side === 'left') return 'left';
  if (side === 'right') return 'right';
  if (side === 'top') return 'up';
  return 'down';
}

/** Module の枠から内へ入る向き。外向きの逆。 */
function inwardHeading(side: string): Terminal['heading'] {
  if (side === 'left') return 'right';
  if (side === 'right') return 'left';
  if (side === 'top') return 'down';
  return 'up';
}

/**
 * Router v2 の路線制御（仕様書 §2.3）。
 *
 * trunk と branch の routingGeometryVersion を比較して、
 * どのルーティング戦略を採るかを決定する。
 *
 * - v2-v2: Router v2 パス（keep-out/lead-out制約あり）
 * - v1-v1: 既存Router v1 パス（制約なし）
 * - mixed: アダプタパス（keep-out制約なし、診断ログ付き）
 */
function routingModeFor(trunk: Terminal, branch: Terminal): 'v2' | 'v1' | 'mixed' {
  const tv = trunk.routingGeometryVersion;
  const bv = branch.routingGeometryVersion;
  if (tv === 2 && bv === 2) return 'v2';
  if (tv === 1 && bv === 1) return 'v1';
  return 'mixed';
}

/**
 * Priority 2: Lexicographic RouteScore for v2 candidate selection
 *
 * Candidates are scored and compared lexicographically (left-to-right).
 * Lower scores are better. Crossing avoidance takes precedence over bend and length reduction.
 */
export interface RouteScore {
  invalidObstacleCount: number;   // hard body-penetration violations
  portDirectionViolations: number;
  /** Expanded symbol-clearance violations (soft; body penetration remains hard). */
  symbolClearanceViolations?: number;
  /** Soft proximity violations near an unrelated Symbol Port. */
  foreignPortClearanceViolations?: number;
  falseConnectionRisk: number;    // Priority 3 implementation
  bendCount: number;
  /** Soft preference penalty for exceeding RoutingPolicy.maxPreferredBends. */
  preferredBendExcess?: number;
  overlapLength: number;          // total length overlapping any path in existingPaths
  crossingCount: number;          // count of crossings with any path in existingPaths
  totalLength: number;
}

export interface PortDirectionConstraint {
  at: Point;
  normal?: { x: number; y: number };
  minimumLead?: number;
}

/** Count source departure and destination approach violations for a route. */
export function countPortDirectionViolations(
  path: Point[],
  source?: PortDirectionConstraint,
  destination?: PortDirectionConstraint,
): number {
  if (path.length < 2) return 0;
  let violations = 0;
  const first = path.findIndex((point, index) => index > 0 && (point.x !== path[0]!.x || point.y !== path[0]!.y));
  const last = [...path].reverse().findIndex((point, index) => index > 0 && (point.x !== path[path.length - 1]!.x || point.y !== path[path.length - 1]!.y));

  if (source?.normal && first > 0) {
    const next = path[first]!;
    const dx = Math.sign(next.x - source.at.x);
    const dy = Math.sign(next.y - source.at.y);
    if (dx !== source.normal.x || dy !== source.normal.y) violations++;
  }

  if (destination?.normal && last > 0) {
    const previous = path[path.length - 1 - last]!;
    const dx = Math.sign(destination.at.x - previous.x);
    const dy = Math.sign(destination.at.y - previous.y);
    if (dx !== -destination.normal.x || dy !== -destination.normal.y) violations++;
  }

  return violations;
}

/**
 * Compare two RouteScores lexicographically (left-to-right).
 * Returns negative if a < b (a is better), positive if a > b (b is better), 0 if equal.
 *
 * Exported for direct unit testing of the lexicographic ordering itself
 * (candidate selection behavior is otherwise only observable indirectly,
 * through full router output).
 */
export function compareRouteScore(a: RouteScore, b: RouteScore): number {
  if (a.invalidObstacleCount !== b.invalidObstacleCount) {
    return a.invalidObstacleCount - b.invalidObstacleCount;
  }
  if (a.portDirectionViolations !== b.portDirectionViolations) {
    return a.portDirectionViolations - b.portDirectionViolations;
  }
  const aPortClearance = a.foreignPortClearanceViolations ?? 0;
  const bPortClearance = b.foreignPortClearanceViolations ?? 0;
  if (aPortClearance !== bPortClearance) return aPortClearance - bPortClearance;
  const aClearance = a.symbolClearanceViolations ?? 0;
  const bClearance = b.symbolClearanceViolations ?? 0;
  if (aClearance !== bClearance) return aClearance - bClearance;
  if (a.falseConnectionRisk !== b.falseConnectionRisk) {
    return a.falseConnectionRisk - b.falseConnectionRisk;
  }
  if (a.crossingCount !== b.crossingCount) {
    return a.crossingCount - b.crossingCount;
  }
  if (a.overlapLength !== b.overlapLength) {
    return a.overlapLength - b.overlapLength;
  }
  const aPreferredBendExcess = a.preferredBendExcess ?? Math.max(0, a.bendCount - DEFAULT_ROUTING_POLICY.maxPreferredBends);
  const bPreferredBendExcess = b.preferredBendExcess ?? Math.max(0, b.bendCount - DEFAULT_ROUTING_POLICY.maxPreferredBends);
  if (aPreferredBendExcess !== bPreferredBendExcess) {
    return aPreferredBendExcess - bPreferredBendExcess;
  }
  if (a.bendCount !== b.bendCount) {
    return a.bendCount - b.bendCount;
  }
  return a.totalLength - b.totalLength;
}

/**
 * ルーティング診断情報。Router v2 の正確性を検査する。
 * 設計ドキュメント §9.B に基づく。
 */
export interface RoutingDiagnostics {
  keepoutViolations: number;
  portDirectionViolations: number;
  zeroLengthSegments: number;
  unnecessaryBends: number;
  minimumLeadViolations: number;
  wireOutlineNearMisses?: number;  // Priority 3: false-connection risk
}

/**
 * Priority 3: Compute false-connection risk heuristic
 *
 * Detects wire segments that appear to touch visually without an explicit junction.
 * Counts collinear segment pairs (one from path, one from existingPaths) that run
 * within the configured near-miss threshold without a shared endpoint.
 *
 * @param path current path segments
 * @param existingPaths list of previously routed paths
 * @returns count of near-miss parallel runs (false-connection risk)
 */
export function computeFalseConnectionRisk(path: Point[], existingPaths: Point[][]): number {
  const PROXIMITY_THRESHOLD = DEFAULT_ROUTING_POLICY.nearMissThreshold;
  let riskCount = 0;

  for (let i = 0; i < path.length - 1; i++) {
    const p1 = path[i]!;
    const p2 = path[i + 1]!;

    for (const existingPath of existingPaths) {
      for (let j = 0; j < existingPath.length - 1; j++) {
        const e1 = existingPath[j]!;
        const e2 = existingPath[j + 1]!;

        // Check if segments are collinear and run parallel
        // Both must be horizontal or both vertical
        const pHorizontal = Math.abs(p1.y - p2.y) < 0.01;
        const eHorizontal = Math.abs(e1.y - e2.y) < 0.01;

        if (pHorizontal && eHorizontal) {
          // Both horizontal: check if they're at similar y and overlap in x
          const yDiff = Math.abs(p1.y - e1.y);
          if (yDiff <= PROXIMITY_THRESHOLD) {
            // Check for x-range overlap
            const pMinX = Math.min(p1.x, p2.x);
            const pMaxX = Math.max(p1.x, p2.x);
            const eMinX = Math.min(e1.x, e2.x);
            const eMaxX = Math.max(e1.x, e2.x);

            // Overlap in x-range (not just touching at endpoints)
            if (pMinX < eMaxX && pMaxX > eMinX) {
              // Check they don't share endpoints
              const sharesEndpoint =
                (Math.abs(p1.x - e1.x) < 0.01 && Math.abs(p1.y - e1.y) < 0.01) ||
                (Math.abs(p1.x - e2.x) < 0.01 && Math.abs(p1.y - e2.y) < 0.01) ||
                (Math.abs(p2.x - e1.x) < 0.01 && Math.abs(p2.y - e1.y) < 0.01) ||
                (Math.abs(p2.x - e2.x) < 0.01 && Math.abs(p2.y - e2.y) < 0.01);

              if (!sharesEndpoint) {
                riskCount++;
              }
            }
          }
        } else if (!pHorizontal && !eHorizontal) {
          // Both vertical: check if they're at similar x and overlap in y
          const xDiff = Math.abs(p1.x - e1.x);
          if (xDiff <= PROXIMITY_THRESHOLD) {
            // Check for y-range overlap
            const pMinY = Math.min(p1.y, p2.y);
            const pMaxY = Math.max(p1.y, p2.y);
            const eMinY = Math.min(e1.y, e2.y);
            const eMaxY = Math.max(e1.y, e2.y);

            // Overlap in y-range (not just touching at endpoints)
            if (pMinY < eMaxY && pMaxY > eMinY) {
              // Check they don't share endpoints
              const sharesEndpoint =
                (Math.abs(p1.x - e1.x) < 0.01 && Math.abs(p1.y - e1.y) < 0.01) ||
                (Math.abs(p1.x - e2.x) < 0.01 && Math.abs(p1.y - e2.y) < 0.01) ||
                (Math.abs(p2.x - e1.x) < 0.01 && Math.abs(p2.y - e1.y) < 0.01) ||
                (Math.abs(p2.x - e2.x) < 0.01 && Math.abs(p2.y - e2.y) < 0.01);

              if (!sharesEndpoint) {
                riskCount++;
              }
            }
          }
        }
      }
    }
  }

  return riskCount;
}

/**
 * Priority 2: Compute RouteScore for a candidate path
 *
 * Scores a path based on multiple criteria in lexicographic priority order.
 *
 * @param path candidate path to score
 * @param keepoutList v2 symbols' keep-out rectangles with corridors
 * @param existingPaths previously routed paths
 * @param bendCount number of bends in this candidate
 * @returns RouteScore for lexicographic comparison
 */
function computeRouteScore(
  path: Point[],
  keepoutList: Array<{ bounds: Rect; keepout: Rect; corridors: Rect[]; ports?: Point[] }>,
  existingPaths: Point[][],
  bendCount: number,
  source?: PortDirectionConstraint,
  destination?: PortDirectionConstraint,
): RouteScore {
  // Count keep-out violations (segments violating keep-out)
  let invalidObstacleCount = 0;
  let symbolClearanceViolations = 0;
  let foreignPortClearanceViolations = 0;
  for (const item of keepoutList) {
    for (let i = 0; i < path.length - 1; i++) {
      const p1 = path[i]!;
      const p2 = path[i + 1]!;

      if (segmentIntersectsRect(p1, p2, item.keepout)) {
        const inCorridor = item.corridors.some((c) => segmentIntersectsRect(p1, p2, c));
        if (!inCorridor) {
          // The actual symbol body is a hard obstacle. The expanded area is a
          // quality clearance and may only be relaxed at the final RTE-2 stage.
          if (segmentIntersectsRect(p1, p2, item.bounds)) invalidObstacleCount++;
          else symbolClearanceViolations++;
        }
      }
    }
  }

  const portDirectionViolations = countPortDirectionViolations(path, source, destination);

  // A near pass to an unrelated port is a soft false-connection risk. Count
  // each port once; the two endpoints of this branch are explicitly exempt.
  const endpointAt = [source?.at, destination?.at].filter((point): point is Point => point !== undefined);
  for (const item of keepoutList) {
    for (const port of item.ports ?? []) {
      if (endpointAt.some((endpoint) => Math.hypot(endpoint.x - port.x, endpoint.y - port.y) < 0.01)) continue;
      if (path.some((from, index) => index < path.length - 1 && pointToSegmentDistance(port, from, path[index + 1]!) < DEFAULT_ROUTING_POLICY.foreignPortClearance)) {
        foreignPortClearanceViolations++;
      }
    }
  }

  // False-connection risk
  const falseConnectionRisk = computeFalseConnectionRisk(path, existingPaths);

  // Compute overlap length (total length of segments overlapping existingPaths)
  let overlapLength = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const p1 = path[i]!;
    const p2 = path[i + 1]!;

    for (const existingPath of existingPaths) {
      for (let j = 0; j < existingPath.length - 1; j++) {
        const e1 = existingPath[j]!;
        const e2 = existingPath[j + 1]!;

        // Simple overlap check: both horizontal or both vertical, within the
        // configured parallel spacing.
        const pHorizontal = Math.abs(p1.y - p2.y) < 0.01;
        const eHorizontal = Math.abs(e1.y - e2.y) < 0.01;

        if (pHorizontal && eHorizontal && Math.abs(p1.y - e1.y) < DEFAULT_ROUTING_POLICY.parallelSpacing) {
          // Same horizontal level, check x overlap
          const pMinX = Math.min(p1.x, p2.x);
          const pMaxX = Math.max(p1.x, p2.x);
          const eMinX = Math.min(e1.x, e2.x);
          const eMaxX = Math.max(e1.x, e2.x);
          const overlapStart = Math.max(pMinX, eMinX);
          const overlapEnd = Math.min(pMaxX, eMaxX);
          if (overlapStart < overlapEnd) {
            overlapLength += overlapEnd - overlapStart;
          }
        } else if (!pHorizontal && !eHorizontal && Math.abs(p1.x - e1.x) < DEFAULT_ROUTING_POLICY.parallelSpacing) {
          // Same vertical line, check y overlap
          const pMinY = Math.min(p1.y, p2.y);
          const pMaxY = Math.max(p1.y, p2.y);
          const eMinY = Math.min(e1.y, e2.y);
          const eMaxY = Math.max(e1.y, e2.y);
          const overlapStart = Math.max(pMinY, eMinY);
          const overlapEnd = Math.min(pMaxY, eMaxY);
          if (overlapStart < overlapEnd) {
            overlapLength += overlapEnd - overlapStart;
          }
        }
      }
    }
  }

  // Count crossings with existing paths
  let crossingCount = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const p1 = path[i]!;
    const p2 = path[i + 1]!;
    for (const existingPath of existingPaths) {
      for (let j = 0; j < existingPath.length - 1; j++) {
        const e1 = existingPath[j]!;
        const e2 = existingPath[j + 1]!;
        if (segmentCrossesSegment(p1, p2, e1, e2)) {
          crossingCount++;
        }
      }
    }
  }

  // Compute total path length
  let totalLength = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const p1 = path[i]!;
    const p2 = path[i + 1]!;
    totalLength += Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2);
  }

  return {
    invalidObstacleCount,
    portDirectionViolations,
    symbolClearanceViolations,
    foreignPortClearanceViolations,
    falseConnectionRisk,
    bendCount,
    preferredBendExcess: Math.max(0, bendCount - DEFAULT_ROUTING_POLICY.maxPreferredBends),
    overlapLength,
    crossingCount,
    totalLength,
  };
}

/**
 * 実際のルーティング結果から診断情報を計算する。
 *
 * @param path 生成されたポリライン経路
 * @param keepoutList v2 symbols の keep-out 矩形と corridor 情報
 * @param trunk 幹端点（v2 かどうかで診断内容が変わる）
 * @param branch 枝端点（v2 かどうかで診断内容が変わる）
 * @param existingPaths 既に生成された経路群（false-connection risk 計算用）
 * @returns ルーティング診断結果
 */
export function computeRoutingDiagnostics(
  path: Point[],
  keepoutList: Array<{ keepout: Rect; corridors: Rect[] }>,
  trunk: Terminal,
  branch: Terminal,
  existingPaths: Point[][] = [],
): RoutingDiagnostics {
  const diag: RoutingDiagnostics = {
    keepoutViolations: 0,
    portDirectionViolations: 0,
    zeroLengthSegments: 0,
    unnecessaryBends: 0,
    minimumLeadViolations: 0,
    wireOutlineNearMisses: 0,  // Priority 3: false-connection risk
  };

  if (path.length < 2) return diag;

  // v1 paths は診断対象外
  if (trunk.routingGeometryVersion !== 2 || branch.routingGeometryVersion !== 2) {
    return diag;
  }

  // Zero-length segment チェック
  for (let i = 0; i < path.length - 1; i++) {
    const p1 = path[i]!;
    const p2 = path[i + 1]!;
    const dist = Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2);
    if (dist < 0.01) {
      diag.zeroLengthSegments++;
    }
  }

  // Keep-out violation チェック
  for (const item of keepoutList) {
    for (let i = 0; i < path.length - 1; i++) {
      const p1 = path[i]!;
      const p2 = path[i + 1]!;

      if (segmentIntersectsRect(p1, p2, item.keepout)) {
        // Corridor 内なら許可
        const inCorridor = item.corridors.some((c) => segmentIntersectsRect(p1, p2, c));
        if (!inCorridor) {
          diag.keepoutViolations++;
        }
      }
    }
  }

  // Port direction violation は候補採点と同じ source/destination 定義を使う。
  diag.portDirectionViolations = countPortDirectionViolations(path, trunk, branch);

  // Minimum lead violation チェック（trunk のみ）
  if (trunk.minimumLead && trunk.normal && path.length >= 2) {
    const p1 = path[0]!;
    const p2 = path[1]!;
    const dist = Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2);
    if (dist < trunk.minimumLead - 0.01) {
      diag.minimumLeadViolations++;
    }
  }

  // Unnecessary bends チェック（3+ fold になっていないか）
  const bendCount = Math.max(0, path.length - 2);
  if (bendCount >= 3) {
    // 0/1/2-bend で解けるはずなら unnecessary
    diag.unnecessaryBends++;
  }

  // Priority 3: Wire outline near misses (false-connection risk)
  diag.wireOutlineNearMisses = computeFalseConnectionRisk(path, existingPaths);

  return diag;
}

/**
 * Lead-out の終点を計算する（normal 方向へ minimumLead 分移動）
 */
function computeLeadOutEndpoint(at: Point, normal: { x: number; y: number }, minimumLead: number): Point {
  return {
    x: at.x + normal.x * minimumLead,
    y: at.y + normal.y * minimumLead,
  };
}

/**
 * 線分が矩形と交差しているか（軸ぞろえ矩形のみ）
 */
function segmentIntersectsRect(p1: Point, p2: Point, rect: Rect): boolean {
  // 線分が水平か垂直
  const isHorizontal = Math.abs(p1.y - p2.y) < 0.01;
  const isVertical = Math.abs(p1.x - p2.x) < 0.01;

  if (!isHorizontal && !isVertical) {
    // 斜線の場合は簡略化のため交差判定をスキップ（Router v2 は常に直交経路）
    return false;
  }

  // 線分の AABB
  const segMinX = Math.min(p1.x, p2.x);
  const segMaxX = Math.max(p1.x, p2.x);
  const segMinY = Math.min(p1.y, p2.y);
  const segMaxY = Math.max(p1.y, p2.y);

  // 矩形の AABB
  const rectMinX = rect.x;
  const rectMaxX = rect.x + rect.w;
  const rectMinY = rect.y;
  const rectMaxY = rect.y + rect.h;

  // AABB 交差テスト
  return !(segMaxX < rectMinX || segMinX > rectMaxX || segMaxY < rectMinY || segMinY > rectMaxY);
}

/** 枝が共有する縦線の x。幹と枝の中間に置く。 */
function chooseTrunkX(trunk: Terminal, branches: readonly Terminal[], gap: number): number {
  if (branches.length === 0) return trunk.at.x + gap;

  const targets = branches.map((b) => b.at.x);
  const nearest = trunk.heading === 'left' ? Math.max(...targets) : Math.min(...targets);

  const mid = (trunk.at.x + nearest) / 2;
  // 幹の真上に重ならないよう最低限の逃げを確保する
  if (trunk.heading === 'right') return Math.max(mid, trunk.at.x + gap);
  if (trunk.heading === 'left') return Math.min(mid, trunk.at.x - gap);
  return mid;
}

/**
 * 幹から枝への直交経路 — 改良版
 *
 * 候補ファースト戦略:
 * 1. 0折れ候補 (直線) を試す
 * 2. 1折れ候補 (H-V, V-H) を試す
 * 3. 2折れ候補 (dogleg) を試す
 * 4. 上記すべて失敗時のみ汎用フォールバック
 *
 * 各候補は衝突チェック済み。最初に衝突しない候補を採用。
 *
 * R2: routingMode が 'v2' の場合、lead-out と keep-out 制約を適用。
 * mixed/v1 の場合は従来通り（制約なし）。
 */
function routeBranchWithCandidates(
  trunk: Terminal,
  branch: Terminal,
  trunkX: number,
  gap: number,
  frame: LayoutNode,
  _obstacles: ObstacleSet,
  existingPaths: Point[][],
  routingMode: 'v2' | 'v1' | 'mixed' = 'v1',
  routingGrid = 8,
  keepoutList: Array<{ bounds: Rect; keepout: Rect; corridors: Rect[] }> = [],
  onRelaxed?: (rules: string[]) => void,
  onHardFailure?: (rules: string[]) => void,
): Point[] {
  const a = trunk.at;
  const b = branch.at;

  // Router v2 パス: lead-out 制約を適用
  if (routingMode === 'v2' && trunk.normal && trunk.minimumLead && branch.normal && branch.minimumLead) {
    return routeBranchV2(trunk, branch, trunkX, gap, frame, existingPaths, routingGrid, keepoutList, onRelaxed, onHardFailure);
  }

  // Router v1/mixed パス: 従来通り（制約なし）
  // 候補1: 0折れ (直線)
  if (a.x === b.x || a.y === b.y) {
    const candidate = [a, b];
    if (!hasPathCollision(candidate, existingPaths)) {
      return candidate;
    }
  }

  // 候補2: 1折れ (H-V と V-H)
  const path1 = tryOneBendPath(a, b, 'H', 'V');
  if (path1 && !hasPathCollision(path1, existingPaths)) {
    return path1;
  }

  const path2 = tryOneBendPath(a, b, 'V', 'H');
  if (path2 && !hasPathCollision(path2, existingPaths)) {
    return path2;
  }

  // 候補3: 2折れ (dogleg variants)
  for (const pattern of [['H', 'V', 'H'], ['V', 'H', 'V']] as const) {
    const path = tryThreeBendPath(a, b, pattern);
    if (path && !hasPathCollision(path, existingPaths)) {
      return path;
    }
  }

  // フォールバック: 従来の幹経由の手法
  return orthogonalPathFallback(trunk, branch, trunkX, gap, frame);
}

/**
 * Priority 4: Grid-based BFS maze router for obstacle-aware fallback
 *
 * Simple Lee-algorithm BFS over an orthogonal grid confined to searchBounds.
 * Grid cell size ~8-10px. Used when simple 0/1/2-bend candidates all hit obstacles.
 *
 * @param start start point
 * @param end end point
 * @param keepoutList keep-out rectangles with corridors
 * @param searchBounds bounding rect for the search space
 * @returns valid path avoiding all keep-outs, or null if no path found
 *
 * Exported for direct unit testing (constructing an obstacle-between-two-
 * symbols scenario and asserting the detour is found and keep-out-free),
 * rather than only observable indirectly through full router output.
 */
export function findObstacleAwarePath(
  start: Point,
  end: Point,
  keepoutList: Array<{ bounds: Rect; keepout: Rect; corridors: Rect[] }>,
  searchBounds: Rect,
): Point[] | null {
  const GRID_CELL = DEFAULT_ROUTING_POLICY.parallelSpacing;
  const MAX_ITERATIONS = 2000; // Prevent infinite loops

  // Grid indices for a point
  const toGridIndex = (p: Point): { gx: number; gy: number } => ({
    gx: Math.floor((p.x - searchBounds.x) / GRID_CELL),
    gy: Math.floor((p.y - searchBounds.y) / GRID_CELL),
  });

  const fromGridIndex = (gx: number, gy: number): Point => ({
    x: searchBounds.x + gx * GRID_CELL + GRID_CELL / 2,
    y: searchBounds.y + gy * GRID_CELL + GRID_CELL / 2,
  });

  // Grid extent of searchBounds itself — the BFS must never step outside
  // this range, or it degenerates into exploring an effectively unbounded
  // plane (searchBounds exists specifically to keep this search local and
  // fast; without this check, open space just outside the two symbols'
  // vicinity is indistinguishable from "free" and the search wastes its
  // iteration budget wandering there instead of finding the real detour).
  const minGx = 0;
  const minGy = 0;
  const maxGx = Math.floor(searchBounds.w / GRID_CELL);
  const maxGy = Math.floor(searchBounds.h / GRID_CELL);
  const inBounds = (gx: number, gy: number): boolean => gx >= minGx && gx <= maxGx && gy >= minGy && gy <= maxGy;

  // Check if a grid cell is within bounds and obstacle-free
  const isCellFree = (gx: number, gy: number): boolean => {
    if (!inBounds(gx, gy)) return false;

    const cellPoint = fromGridIndex(gx, gy);
    const cellRadius = GRID_CELL / 2;

    for (const item of keepoutList) {
      // Check if cell overlaps with keep-out (excluding corridors)
      const cellRect: Rect = {
        x: cellPoint.x - cellRadius,
        y: cellPoint.y - cellRadius,
        w: GRID_CELL,
        h: GRID_CELL,
      };

      if (rectsOverlap(cellRect, item.keepout)) {
        // Check if entirely in corridor
        const inCorridor = item.corridors.some((c) => rectsOverlap(cellRect, c));
        if (!inCorridor) {
          return false;
        }
      }
    }

    return true;
  };

  const startGrid = toGridIndex(start);
  const endGrid = toGridIndex(end);

  // BFS
  const queue: Array<{ gx: number; gy: number }> = [startGrid];
  const visited = new Map<string, boolean>();
  const parent = new Map<string, { gx: number; gy: number }>();
  visited.set(`${startGrid.gx},${startGrid.gy}`, true);

  let iterations = 0;
  while (queue.length > 0 && iterations < MAX_ITERATIONS) {
    iterations++;
    const current = queue.shift()!;

    if (current.gx === endGrid.gx && current.gy === endGrid.gy) {
      // Reconstruct path
      const path: Point[] = [];
      let node: { gx: number; gy: number } | undefined = current;

      while (node) {
        path.unshift(fromGridIndex(node.gx, node.gy));
        node = parent.get(`${node.gx},${node.gy}`);
      }

      // Smoothen path: replace grid points with actual start/end
      if (path.length > 0) {
        path[0] = start;
        path[path.length - 1] = end;
      }

      // Simplify path: remove collinear points
      return simplifyGridPath(path);
    }

    // Try 4 neighbors (up, down, left, right)
    for (const [dx, dy] of [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ] as const) {
      const nx = current.gx + dx;
      const ny = current.gy + dy;
      const key = `${nx},${ny}`;

      if (!visited.get(key) && isCellFree(nx, ny)) {
        visited.set(key, true);
        parent.set(key, current);
        queue.push({ gx: nx, gy: ny });
      }
    }
  }

  return null; // No path found
}

/**
 * Helper: Check if two axis-aligned rectangles overlap
 */
function rectsOverlap(r1: Rect, r2: Rect): boolean {
  return !(r1.x + r1.w <= r2.x || r2.x + r2.w <= r1.x || r1.y + r1.h <= r2.y || r2.y + r2.h <= r1.y);
}

/**
 * Simplify grid-based path by removing collinear points
 */
function simplifyGridPath(points: Point[]): Point[] {
  if (points.length <= 2) return points;

  const result: Point[] = [points[0]!];

  for (let i = 1; i < points.length - 1; i++) {
    const prev = result[result.length - 1]!;
    const curr = points[i]!;
    const next = points[i + 1]!;

    // Check if curr is collinear with prev-next
    const collinearX = Math.abs(prev.x - curr.x) < 0.01 && Math.abs(curr.x - next.x) < 0.01;
    const collinearY = Math.abs(prev.y - curr.y) < 0.01 && Math.abs(curr.y - next.y) < 0.01;

    if (!collinearX && !collinearY) {
      result.push(curr);
    }
  }

  result.push(points[points.length - 1]!);
  return result;
}

/**
 * Priority 2 + Priority 4: Router v2 パス with lexicographic score selection
 *
 * 経路生成戦略:
 * 1. trunk/branch の lead-out セグメントを計算（normal 方向へ minimumLead）
 * 2. lead-out の終点を起点として 0/1/2-bend 候補をすべて生成（keep-out制約適用済み）
 * 3. 各候補を RouteScore で採点
 * 4. lexicographic 比較で最小スコアを採用
 * 5. すべての bend 候補が invalidObstacleCount > 0 の場合、Priority 4 の grid-based BFS fallback を試行
 * 6. 最終フォールバック: lead-out のみの経路
 *
 * 設計ドキュメント §1.1, §3 参照。
 */
function routeBranchV2(
  trunk: Terminal,
  branch: Terminal,
  _trunkX: number,
  _gap: number,
  _frame: LayoutNode,
  existingPaths: Point[][],
  routingGrid: number,
  keepoutList: Array<{ bounds: Rect; keepout: Rect; corridors: Rect[] }>,
  onRelaxed?: (rules: string[]) => void,
  onHardFailure?: (rules: string[]) => void,
): Point[] {
  const trunkLeadEnd = computeLeadOutEndpoint(trunk.at, trunk.normal!, trunk.minimumLead!);
  const branchLeadEnd = computeLeadOutEndpoint(branch.at, branch.normal!, branch.minimumLead!);

  // Priority 2: Generate and score all candidates
  const candidates: Array<{ path: Point[]; score: RouteScore; bendCount: number }> = [];

  // 候補1: 0折れ (lead-out 区間を考慮した直線)
  if (trunkLeadEnd.x === branchLeadEnd.x || trunkLeadEnd.y === branchLeadEnd.y) {
    const bendPath = [trunkLeadEnd, branchLeadEnd];
    const fullPath = [trunk.at, ...bendPath, branch.at];
    const score = computeRouteScore(fullPath, keepoutList, existingPaths, 0, trunk, branch);
    candidates.push({ path: fullPath, score, bendCount: 0 });
  }

  // 候補2: 1折れ (H-V と V-H)
  const path1 = tryOneBendPath(trunkLeadEnd, branchLeadEnd, 'H', 'V');
  if (path1) {
    const fullPath = [trunk.at, trunkLeadEnd, ...path1.slice(1), branch.at];
    if (!violatesLeadEscape(fullPath, trunk, branch)) {
      const score = computeRouteScore(fullPath, keepoutList, existingPaths, 1, trunk, branch);
      candidates.push({ path: fullPath, score, bendCount: 1 });
    }
  }

  const path2 = tryOneBendPath(trunkLeadEnd, branchLeadEnd, 'V', 'H');
  if (path2) {
    const fullPath = [trunk.at, trunkLeadEnd, ...path2.slice(1), branch.at];
    if (!violatesLeadEscape(fullPath, trunk, branch)) {
      const score = computeRouteScore(fullPath, keepoutList, existingPaths, 1, trunk, branch);
      candidates.push({ path: fullPath, score, bendCount: 1 });
    }
  }

  // 候補3: 2折れ (dogleg variants)
  for (const pattern of [['H', 'V', 'H'], ['V', 'H', 'V']] as const) {
    const bendPath = tryThreeBendPath(trunkLeadEnd, branchLeadEnd, pattern);
    if (bendPath) {
      const fullPath = [trunk.at, trunkLeadEnd, ...bendPath.slice(1), branch.at];
      if (!violatesLeadEscape(fullPath, trunk, branch)) {
        const score = computeRouteScore(fullPath, keepoutList, existingPaths, 2, trunk, branch);
        candidates.push({ path: fullPath, score, bendCount: 2 });
      }
    }
  }

  // Priority 2: Pick candidate with lexicographically lowest score
  if (candidates.length > 0) {
    // When both lead-outs face one another but an intermediate keep-out blocks
    // every direct candidate, add explicit top/bottom doglegs. This keeps the
    // self-port v2 path deterministic and avoids falling straight through a
    // symbol or taking a grid maze with many incidental bends.
    if (candidates.every((candidate) => candidate.score.invalidObstacleCount > 0)) {
      for (const item of keepoutList) {
        for (const y of [item.keepout.y - 1, item.keepout.y + item.keepout.h + 1]) {
          const detour = [
            trunk.at,
            trunkLeadEnd,
            { x: trunkLeadEnd.x, y },
            { x: branchLeadEnd.x, y },
            branchLeadEnd,
            branch.at,
          ];
          candidates.push({
            path: detour,
            score: computeRouteScore(detour, keepoutList, existingPaths, 3, trunk, branch),
            bendCount: 3,
          });
        }
      }
    }
    // RTE-2: keep body penetration and port-direction correctness hard, and
    // relax only quality constraints in the documented order. A candidate is
    // re-scored for each stage instead of mutating the original score, so the
    // strict result remains available for diagnostics and later comparisons.
    const stages: readonly { name: string; score: (score: RouteScore) => RouteScore }[] = [
      { name: '', score: (score) => score },
      { name: 'parallel-spacing', score: (score) => ({ ...score, falseConnectionRisk: 0 }) },
      { name: 'preferred-bend-count', score: (score) => ({ ...score, falseConnectionRisk: 0, preferredBendExcess: 0 }) },
      { name: 'foreign-port-clearance', score: (score) => ({ ...score, falseConnectionRisk: 0, preferredBendExcess: 0, foreignPortClearanceViolations: 0 }) },
      { name: 'symbol-clearance', score: (score) => ({ ...score, falseConnectionRisk: 0, preferredBendExcess: 0, foreignPortClearanceViolations: 0, symbolClearanceViolations: 0 }) },
    ];
    let bestCandidate: { path: Point[]; score: RouteScore; bendCount: number } | undefined;
    for (let stageIndex = 0; stageIndex < stages.length; stageIndex++) {
      const stage = stages[stageIndex]!;
      const viable = candidates
        .filter((candidate) => candidate.score.invalidObstacleCount === 0
          && candidate.score.portDirectionViolations === 0
          && (stageIndex >= 3 || (candidate.score.foreignPortClearanceViolations ?? 0) === 0)
          && (stageIndex >= 4 || (candidate.score.symbolClearanceViolations ?? 0) === 0))
        .map((candidate) => ({ ...candidate, score: stage.score(candidate.score) }))
        .sort((a, b) => compareRouteScore(a.score, b.score));
      if (viable.length === 0) continue;
      bestCandidate = viable[0]!;
      if (stageIndex > 0) onRelaxed?.(stages.slice(1, stageIndex + 1).map((item) => item.name));
      return bestCandidate.path;
    }

    // No hard-valid candidate survived the simple bend search.
    candidates.sort((a, b) => compareRouteScore(a.score, b.score));
    bestCandidate = candidates[0];
    if (!bestCandidate) return [trunk.at, trunkLeadEnd, branchLeadEnd, branch.at];

    // All bend candidates have keep-out collisions:
    // Priority 4: Try grid-based BFS maze router
    const searchMargin = 40;
    const searchBounds: Rect = {
      x: Math.min(trunk.at.x, branch.at.x) - searchMargin,
      y: Math.min(trunk.at.y, branch.at.y) - searchMargin,
      w: Math.abs(branch.at.x - trunk.at.x) + 2 * searchMargin,
      h: Math.abs(branch.at.y - trunk.at.y) + 2 * searchMargin,
    };

    const bfsPath = routeOnRoutingGrid(
      trunkLeadEnd,
      branchLeadEnd,
      keepoutList.map((item) => ({ keepout: item.keepout, corridors: item.corridors })),
      searchBounds,
      { spacing: routingGrid },
    );
    if (bfsPath) {
      const fullPath = [trunk.at, ...bfsPath, branch.at];
      const bfsScore = computeRouteScore(fullPath, keepoutList, existingPaths, bfsPath.length - 2, trunk, branch);
      // Hard-valid BFS results always win over a hard-invalid bend candidate.
      // Soft quality differences must never force the router to retain body
      // penetration or a wrong port direction.
      if (bfsScore.invalidObstacleCount === 0 && bfsScore.portDirectionViolations === 0) {
        onRelaxed?.(relaxationRulesFor(bfsScore));
        return fullPath;
      }
    }

    // Return best bend candidate even with collisions
    onHardFailure?.([
      ...(bestCandidate.score.invalidObstacleCount > 0 ? ['symbol-body-penetration'] : []),
      ...(bestCandidate.score.portDirectionViolations > 0 ? ['port-direction'] : []),
    ]);
    return bestCandidate.path;
  }

  // No bend candidates could be constructed: fallback to lead-out only
  // (Practically should not reach here for orthogonal routing)
  return [trunk.at, trunkLeadEnd, branchLeadEnd, branch.at];
}

interface RoutingKeepout {
  bounds: Rect;
  keepout: Rect;
  corridors: Rect[];
  ports: Point[];
}

function pointToSegmentDistance(point: Point, from: Point, to: Point): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared <= 0.000001) return Math.hypot(point.x - from.x, point.y - from.y);
  const t = Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (from.x + t * dx), point.y - (from.y + t * dy));
}

/**
 * Reject a candidate that immediately backtracks inside a port escape channel.
 * A longer lead is useless if the next candidate segment turns back toward the
 * port before the first bend; this is the failure mode that made Module output
 * ports bend only a few pixels from the boundary.
 */
function violatesLeadEscape(path: Point[], source: Terminal, destination: Terminal): boolean {
  if (path.length < 4) return false;
  const firstLead = path[1]!;
  const firstAfterLead = path[2]!;
  const sourceNormal = source.normal;
  if (sourceNormal) {
    const dx = firstAfterLead.x - firstLead.x;
    const dy = firstAfterLead.y - firstLead.y;
    if (dx * sourceNormal.x + dy * sourceNormal.y < -0.01) return true;
  }

  const branchLead = path[path.length - 2]!;
  const beforeBranchLead = path[path.length - 3]!;
  const destinationNormal = destination.normal;
  if (destinationNormal) {
    const finalDx = path[path.length - 1]!.x - branchLead.x;
    const finalDy = path[path.length - 1]!.y - branchLead.y;
    const incomingDx = branchLead.x - beforeBranchLead.x;
    const incomingDy = branchLead.y - beforeBranchLead.y;
    // Incoming and final lead must not point in opposite directions at the
    // boundary; otherwise the route enters and immediately exits the corridor.
    if (incomingDx * finalDx + incomingDy * finalDy < -0.01) return true;
  }
  return false;
}

/**
 * Convert soft quality degradation in a selected route into stable diagnostics.
 * Obstacle and port-direction violations are deliberately excluded: they are
 * hard constraints and must never be reported as an accepted relaxation.
 */
function relaxationRulesFor(score: RouteScore): string[] {
  const rules: string[] = [];
  if (score.falseConnectionRisk > 0) rules.push('parallel-spacing');
  if ((score.preferredBendExcess ?? Math.max(0, score.bendCount - DEFAULT_ROUTING_POLICY.maxPreferredBends)) > 0) {
    rules.push('preferred-bend-count');
  }
  if ((score.foreignPortClearanceViolations ?? 0) > 0) rules.push('foreign-port-clearance');
  if ((score.symbolClearanceViolations ?? 0) > 0) rules.push('symbol-clearance');
  return rules;
}

/**
 * 障害物セット: シンボルの矩形リスト
 * 実装の簡素化のため、M3 では明示的な衝突チェックは軽微にとどめる
 */
interface ObstacleSet {
  symbolRects: Rect[];
}

function buildObstacleSet(frame: LayoutNode): ObstacleSet {
  const symbolRects: Rect[] = [];
  for (const child of frame.children) {
    symbolRects.push(child.rect);
  }
  return { symbolRects };
}

/**
 * Router v2 パスの衝突チェック：既存経路 + keep-out 矩形
 *
 * keep-out 矩形内の交差は許可されないが、corridor 内の交差なら許可。
 */
function hasPathCollisionV2(
  path: Point[],
  existingPaths: Point[][],
  keepoutList: Array<{ bounds: Rect; keepout: Rect; corridors: Rect[] }>,
): boolean {
  // 既存経路との交差チェック（従来通り）
  if (hasPathCollision(path, existingPaths)) {
    return true;
  }

  // Keep-out 矩形との交差チェック
  for (const item of keepoutList) {
    for (let i = 0; i < path.length - 1; i++) {
      const p1 = path[i]!;
      const p2 = path[i + 1]!;

      if (segmentIntersectsRect(p1, p2, item.keepout)) {
        // Corridor 内なら許可
        const inCorridor = item.corridors.some((c) => segmentIntersectsRect(p1, p2, c));
        if (!inCorridor) {
          return true; // Keep-out violation
        }
      }
    }
  }

  return false;
}

/**
 * 経路が既存経路と衝突しているか
 * M3 は詳細な衝突チェックを避けるため、簡易版のみ実装
 */
function hasPathCollision(
  path: Point[],
  existingPaths: Point[][],
): boolean {
  // 既存経路との過度な交差をチェック (簡易版)
  for (const existingPath of existingPaths) {
    for (let i = 0; i < path.length - 1; i++) {
      const p1 = path[i]!;
      const p2 = path[i + 1]!;
      for (let j = 0; j < existingPath.length - 1; j++) {
        const p3 = existingPath[j]!;
        const p4 = existingPath[j + 1]!;
        if (segmentCrossesSegment(p1, p2, p3, p4)) {
          return true;
        }
      }
    }
  }
  return false;
}

/** 2つの線分が交差しているか (端点での接触は除外) */
function segmentCrossesSegment(a1: Point, a2: Point, b1: Point, b2: Point): boolean {
  // 直交経路なので、セグメントは常に水平または垂直
  const aHorizontal = Math.abs(a1.y - a2.y) < 0.01;
  const bHorizontal = Math.abs(b1.y - b2.y) < 0.01;

  // 同じ向きの線分は交差しない
  if (aHorizontal === bHorizontal) return false;

  if (aHorizontal && !bHorizontal) {
    // a は水平、b は垂直
    const y = a1.y;
    const x = b1.x;
    const aMinX = Math.min(a1.x, a2.x);
    const aMaxX = Math.max(a1.x, a2.x);
    const bMinY = Math.min(b1.y, b2.y);
    const bMaxY = Math.max(b1.y, b2.y);
    return x > aMinX && x < aMaxX && y > bMinY && y < bMaxY;
  } else {
    // a は垂直、b は水平
    const y = b1.y;
    const x = a1.x;
    const bMinX = Math.min(b1.x, b2.x);
    const bMaxX = Math.max(b1.x, b2.x);
    const aMinY = Math.min(a1.y, a2.y);
    const aMaxY = Math.max(a1.y, a2.y);
    return x > bMinX && x < bMaxX && y > aMinY && y < aMaxY;
  }
}

/** 1折れ経路を試す (例: H-V または V-H) */
function tryOneBendPath(a: Point, b: Point, firstDir: 'H' | 'V', secondDir: 'H' | 'V'): Point[] | null {
  if (firstDir === 'H' && secondDir === 'V') {
    return [a, { x: b.x, y: a.y }, b];
  } else if (firstDir === 'V' && secondDir === 'H') {
    return [a, { x: a.x, y: b.y }, b];
  }
  return null;
}

/** 2折れ (3セグメント) 経路を試す */
function tryThreeBendPath(
  a: Point,
  b: Point,
  pattern: readonly ['H' | 'V', 'H' | 'V', 'H' | 'V'],
): Point[] | null {
  const [d1, d2, d3] = pattern;

  // H-V-H パターン
  if (d1 === 'H' && d2 === 'V' && d3 === 'H') {
    const midX = (a.x + b.x) / 2;
    return [a, { x: midX, y: a.y }, { x: midX, y: b.y }, b];
  }

  // V-H-V パターン
  if (d1 === 'V' && d2 === 'H' && d3 === 'V') {
    const midY = (a.y + b.y) / 2;
    return [a, { x: a.x, y: midY }, { x: b.x, y: midY }, b];
  }

  return null;
}

/**
 * フォールバック: 従来の幹経由の手法
 * 素直に右へ進める場合は 3 折れ、後戻り (フィードバック) が必要な場合は
 * 図の外側を回り込む 5 折れにする。
 */
function orthogonalPathFallback(
  trunk: Terminal,
  branch: Terminal,
  trunkX: number,
  gap: number,
  frame: LayoutNode,
): Point[] {
  const a = trunk.at;
  const b = branch.at;

  const forward =
    (trunk.heading === 'right' && b.x >= a.x) || (trunk.heading === 'left' && b.x <= a.x);

  if (trunk.heading === 'up' || trunk.heading === 'down') {
    // 縦向きに出る幹はまず縦へ抜けてから横移動する
    const midY = trunk.heading === 'down' ? Math.max(a.y, b.y) + gap : Math.min(a.y, b.y) - gap;
    return [a, { x: a.x, y: midY }, { x: b.x, y: midY }, b];
  }

  if (forward) {
    return [a, { x: trunkX, y: a.y }, { x: trunkX, y: b.y }, b];
  }

  // 後戻り: 図の下端を回る。枠の内側に収める
  const detourY = frame.rect.y + frame.rect.h - gap;
  const outX = trunk.heading === 'right' ? a.x + gap : a.x - gap;
  const inX = branch.heading === 'left' ? b.x - gap : b.x + gap;

  return [
    a,
    { x: outX, y: a.y },
    { x: outX, y: detourY },
    { x: inX, y: detourY },
    { x: inX, y: b.y },
    b,
  ];
}

/** 手動 Waypoint を経路へ差し込む。始点の直後に順に通す。 */
function insertWaypoints(path: Point[], waypoints: readonly Point[]): Point[] {
  const first = path[0]!;
  const last = path[path.length - 1]!;
  return [first, ...waypoints.map((w) => ({ ...w })), last];
}

/**
 * 経路の簡略化・最適化パス
 *
 * 処理:
 * 1. 重複点を削除
 * 2. 一直線上の中間点を削除
 * 3. 180度反転 (バックトラッキング) を削除
 * 4. 可能な限り中間の折れ曲がり点をスキップして短縮化
 * 5. 極短いセグメントを排除
 */
export function simplify(points: readonly Point[]): Point[] {
  let out = removeDuplicatesAndCollinear(Array.from(points));
  out = removeBacktracks(out);
  out = skipUnnecessaryBends(out);
  out = enforceMinimumSegmentLength(out);
  return out;
}

/**
 * Router v2 専用: Keep-out を考慮した経路簡略化 (Priority 1 bug fix)
 *
 * simplify() と同じ 4 ステップを踏むが、skipUnnecessaryBends() 相当のステップでは
 * **除去後の直線区間が hasPathCollisionV2 をパスする場合のみ** 除去を確定する。
 * パスしなければ bend は保持される（keep-out 回避が無駄にならない）。
 *
 * @param points 生成されたポリライン経路
 * @param keepoutList v2 symbols の keep-out 矩形と corridor 情報
 * @returns 簡略化済みの経路（keep-out 安全）
 */
export function simplifyV2(
  points: readonly Point[],
  keepoutList: Array<{ bounds: Rect; keepout: Rect; corridors: Rect[] }>,
): Point[] {
  let out = removeDuplicatesAndCollinear(Array.from(points));
  out = removeBacktracks(out);
  // Priority 1: Keep-out aware bend skipping
  out = skipUnnecessaryBendsV2(out, keepoutList);
  out = enforceMinimumSegmentLength(out);
  return out;
}

/** 重複点と一直線上の中間点を削除 */
function removeDuplicatesAndCollinear(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const prev = out[out.length - 1];
    if (prev && Math.abs(prev.x - p.x) < 0.01 && Math.abs(prev.y - p.y) < 0.01) continue;
    out.push({ x: round(p.x), y: round(p.y) });
  }

  for (let i = out.length - 2; i >= 1; i--) {
    const a = out[i - 1]!;
    const b = out[i]!;
    const c = out[i + 1]!;
    const collinearX = Math.abs(a.x - b.x) < 0.01 && Math.abs(b.x - c.x) < 0.01;
    const collinearY = Math.abs(a.y - b.y) < 0.01 && Math.abs(b.y - c.y) < 0.01;
    if (collinearX || collinearY) out.splice(i, 1);
  }

  return out;
}

/** 180度反転 (即座のバックトラッキング) を削除 */
function removeBacktracks(points: Point[]): Point[] {
  const eps = 0.01;
  const out: Point[] = [];
  let prevDir: 'H' | 'V' | null = null;

  for (let i = 0; i < points.length; i++) {
    if (i === 0 || i === points.length - 1) {
      out.push(points[i]!);
      continue;
    }

    const prev = points[i - 1]!;
    const cur = points[i]!;
    const next = points[i + 1]!;

    const isHorizontal = Math.abs(cur.y - prev.y) < eps;
    const isVertical = Math.abs(cur.x - prev.x) < eps;
    const nextIsHorizontal = Math.abs(next.y - cur.y) < eps;
    const nextIsVertical = Math.abs(next.x - cur.x) < eps;

    // 180度反転を検出 (e.g., 右→左 または 上→下)
    const isBacktrack =
      (isHorizontal && nextIsHorizontal && Math.sign(cur.x - prev.x) !== Math.sign(next.x - cur.x)) ||
      (isVertical && nextIsVertical && Math.sign(cur.y - prev.y) !== Math.sign(next.y - cur.y));

    if (!isBacktrack) {
      out.push(cur);
    }
    prevDir = isHorizontal ? 'H' : isVertical ? 'V' : prevDir;
  }

  return out;
}

/** 可能な限り中間の折れ曲がり点をスキップ */
function skipUnnecessaryBends(points: Point[]): Point[] {
  if (points.length < 3) return points;

  let improved = true;
  let out = Array.from(points);

  while (improved) {
    improved = false;
    for (let i = 1; i < out.length - 1; i++) {
      const a = out[i - 1]!;
      const c = out[i + 1]!;

      // 点 i を取り除いて a → c の直線を試す
      if (segmentsAreOrthogonal(a, c)) {
        out.splice(i, 1);
        improved = true;
        break; // 再スキャン
      }
    }
  }

  return out;
}

/**
 * Router v2 専用: Keep-out を考慮した中間点スキップ (Priority 1 bug fix)
 *
 * 従来の skipUnnecessaryBends() と同じロジックだが、点 i を除去する際に
 * 直線区間 a → c が hasPathCollisionV2 をパスするかチェックする。
 * パスしなければ（keep-out 侵入リスク）、bend は保持される。
 */
function skipUnnecessaryBendsV2(
  points: Point[],
  keepoutList: Array<{ bounds: Rect; keepout: Rect; corridors: Rect[] }>,
): Point[] {
  if (points.length < 3) return points;

  let improved = true;
  let out = Array.from(points);

  while (improved) {
    improved = false;
    for (let i = 1; i < out.length - 1; i++) {
      const a = out[i - 1]!;
      const c = out[i + 1]!;

      // 点 i を取り除いて a → c の直線を試す
      if (segmentsAreOrthogonal(a, c)) {
        // Priority 1: Keep-out collision check before removing bend
        const directPath = [a, c];
        if (!hasPathCollisionV2(directPath, [], keepoutList)) {
          // Safe to remove: direct segment doesn't violate keep-out
          out.splice(i, 1);
          improved = true;
          break; // 再スキャン
        }
        // Keep-out collision detected: preserve bend
      }
    }
  }

  return out;
}

/** 経路セグメントが直交要件を満たしているか */
function segmentsAreOrthogonal(a: Point, b: Point): boolean {
  const eps = 0.01;
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  return dx < eps || dy < eps; // 水平または垂直
}

/** 極短いセグメント (スタブ) を排除・統合 */
function enforceMinimumSegmentLength(points: Point[]): Point[] {
  const MIN_SEGMENT = 2; // 最小セグメント長 (グリッド単位)
  const out: Point[] = [];

  for (let i = 0; i < points.length; i++) {
    if (i === 0 || i === points.length - 1) {
      out.push(points[i]!);
      continue;
    }

    const prev = out[out.length - 1]!;
    const cur = points[i]!;
    const dist = Math.sqrt((cur.x - prev.x) ** 2 + (cur.y - prev.y) ** 2);

    if (dist >= MIN_SEGMENT) {
      out.push(cur);
    }
    // スタブは除外 (次のセグメントに吸収させる)
  }

  return out;
}

// ---------------------------------------------------------------- Junction

/**
 * 明示 Junction を配置する (仕様書 §7.4)。
 *
 * 位置は auto / segment-relative / entity-relative / port-relative / absolute。
 * 可能な限り相対指定のまま保つのが方針なので、絶対座標へ潰すのはここ (描画時) だけ。
 */
function placeJunctions(
  ctx: LayoutContext,
  net: NetModel,
  branchPoint: Point,
  paths: readonly Point[][],
): JunctionPlacement[] {
  if (!ctx.settings.junctions.show) return [];

  const diameter = ctx.settings.junctions.diameter;
  const out: JunctionPlacement[] = [];

  for (const j of net.junctions) {
    const at = ctx.issues.isolate(
      'junctions',
      { scope: 'junction', entityId: j.id, moduleName: undefined },
      () => junctionPoint(j, branchPoint, paths),
    );
    if (at) out.push({ id: j.id, at, diameter });
  }

  return out;
}

function junctionPoint(
  j: JunctionJson,
  branchPoint: Point,
  paths: readonly Point[][],
): Point | undefined {
  switch (j.mode ?? 'auto') {
    case 'absolute':
      return j.at ? { ...j.at } : branchPoint;

    case 'segment-relative': {
      // segment/tは意味上の参照として保持しつつ、ユーザーが配置した絶対座標が
      // 保存されている場合はそれを優先する。再配線やUndoで経路が変わっても、
      // 明示的に置いたJunctionを別位置へ移動させない。
      if (j.at) return { ...j.at };
      const path = paths[0];
      if (!path || path.length < 2) return branchPoint;
      const i = Math.max(0, Math.min(path.length - 2, j.segment ?? 0));
      const a = path[i]!;
      const b = path[i + 1]!;
      const t = j.t ?? 0.5;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }

    case 'entity-relative':
    case 'port-relative': {
      // 基準の解決は配置後にしかできない。ここでは分岐点からのオフセットで代用する
      const o = j.offset ?? { x: 0, y: 0 };
      return { x: branchPoint.x + o.x, y: branchPoint.y + o.y };
    }

    case 'auto':
    default:
      // 枝が分かれる点。交差点ではないので、ここだけが丸になる
      return branchPoint;
  }
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
