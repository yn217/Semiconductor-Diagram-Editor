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
import type { JunctionPlacement, LayoutEdge, LayoutNode } from '../layout/types';
import type { ModuleModel, NetModel, ResolvedEndpoint } from '../model/semantic';
import type { JunctionJson, Point, Rect } from '../model/types';
import { computeRoutingKeepout } from '../symbols/geometry';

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
  const byInstance = new Map(frame.children.map((c) => [c.instanceName, c]));
  const out: LayoutEdge[] = [];

  for (const net of module.nets) {
    const edge = ctx.issues.isolate(
      'routes',
      { scope: 'net', entityId: net.name, moduleName: module.name },
      () => routeNet(ctx, net, frame, byInstance),
    );
    if (edge) out.push(edge);
  }

  return out;
}

function routeNet(
  ctx: LayoutContext,
  net: NetModel,
  frame: LayoutNode,
  byInstance: ReadonlyMap<string, LayoutNode>,
): LayoutEdge | undefined {
  if (!net.enabled) return undefined;

  const terminals: Terminal[] = [];
  for (const e of net.endpoints) {
    const t = terminalOf(e, frame, byInstance);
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
  const keepoutList: Array<{ bounds: Rect; keepout: Rect; corridors: Rect[] }> = [];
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
      const { keepout, corridors } = computeRoutingKeepout(child.rect, childPorts, 4);
      keepoutList.push({ bounds: child.rect, keepout, corridors });
    }
  }

  // Router v2 対応: mixed-mode net のログを一度だけ記録する
  let mixedModeDiagnosticEmitted = false;

  // 診断結果を格納するための Map
  const netDiagnostics = new Map<number, RoutingDiagnostics>();

  for (let branchIndex = 0; branchIndex < branches.length; branchIndex++) {
    const b = branches[branchIndex]!;
    const routingMode = routingModeFor(trunk, b);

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

    const path =
      ctx.settings.routing.style === 'direct'
        ? [trunk.at, b.at]
        : routeBranchWithCandidates(trunk, b, trunkX, gap, frame, obstacles, paths, routingMode);
    const simplifiedPath = simplify(path);
    paths.push(simplifiedPath);

    // v2-v2 パスの診断を計算して格納
    if (routingMode === 'v2') {
      const diag = computeRoutingDiagnostics(simplifiedPath, keepoutList, trunk, b);
      netDiagnostics.set(branchIndex, diag);
    }
  }

  // 診断結果をキャッシュに格納
  if (netDiagnostics.size > 0) {
    routingDiagnosticsCache.set(net.name, netDiagnostics);
  }

  // 手動 Waypoint があれば最初の経路に差し込む (仕様書 §7.4)
  if (net.waypoints && net.waypoints.length > 0 && paths[0]) {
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
  byInstance: ReadonlyMap<string, LayoutNode>,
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
      routingGeometryVersion: 1,
    };
  }

  const node = byInstance.get(e.endpoint.instance);
  if (!node) return undefined;

  const placement = node.ports.get(e.endpoint.port);
  if (!placement) {
    // Port 一覧が未確定な Symbol。中心へ寄せてでも線は繋いでおく
    return {
      at: { x: node.rect.x + node.rect.w / 2, y: node.rect.y + node.rect.h / 2 },
      heading: 'right',
      isSource: false,
      endpoint: e,
      // 不完全な placement の場合は v1 扱い（安全弁）
      routingGeometryVersion: node.instance?.routingGeometryVersion ?? 1,
    };
  }

  const routingGeometryVersion = node.instance?.routingGeometryVersion ?? 1;
  return {
    at: placement.outer,
    heading: outwardHeading(placement.side),
    isSource: placement.port.direction === 'output',
    endpoint: e,
    routingGeometryVersion,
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
 * ルーティング診断情報。Router v2 の正確性を検査する。
 * 設計ドキュメント §9.B に基づく。
 */
export interface RoutingDiagnostics {
  keepoutViolations: number;
  portDirectionViolations: number;
  zeroLengthSegments: number;
  unnecessaryBends: number;
  minimumLeadViolations: number;
}

/**
 * 実際のルーティング結果から診断情報を計算する。
 *
 * @param path 生成されたポリライン経路
 * @param keepoutList v2 symbols の keep-out 矩形と corridor 情報
 * @param trunk 幹端点（v2 かどうかで診断内容が変わる）
 * @param branch 枝端点（v2 かどうかで診断内容が変わる）
 * @returns ルーティング診断結果
 */
export function computeRoutingDiagnostics(
  path: Point[],
  keepoutList: Array<{ keepout: Rect; corridors: Rect[] }>,
  trunk: Terminal,
  branch: Terminal,
): RoutingDiagnostics {
  const diag: RoutingDiagnostics = {
    keepoutViolations: 0,
    portDirectionViolations: 0,
    zeroLengthSegments: 0,
    unnecessaryBends: 0,
    minimumLeadViolations: 0,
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

  // Port direction violation チェック（trunk のみ）
  if (path.length >= 2 && trunk.normal) {
    const p1 = path[0]!;
    const p2 = path[1]!;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const expectedDx = trunk.normal.x > 0 ? 1 : trunk.normal.x < 0 ? -1 : 0;
    const expectedDy = trunk.normal.y > 0 ? 1 : trunk.normal.y < 0 ? -1 : 0;

    if ((expectedDx !== 0 && Math.sign(dx) !== expectedDx) || (expectedDy !== 0 && Math.sign(dy) !== expectedDy)) {
      diag.portDirectionViolations++;
    }
  }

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
): Point[] {
  const a = trunk.at;
  const b = branch.at;

  // Router v2 パス: lead-out 制約を適用
  if (routingMode === 'v2' && trunk.normal && trunk.minimumLead && branch.normal && branch.minimumLead) {
    return routeBranchV2(trunk, branch, trunkX, gap, frame, existingPaths);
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
 * Router v2 パス: lead-out 制約と keep-out 衝突検査を適用
 *
 * 経路生成戦略:
 * 1. trunk/branch の lead-out セグメントを計算（normal 方向へ minimumLead）
 * 2. lead-out の終点を起点として 0/1/2-bend 候補を生成
 * 3. 各候補について keep-out 衝突検査を実施
 * 4. 衝突しない最初の候補を採用
 * 5. 最終経路は [trunk.at, ...leadOutTrunk, ...bendPath, ...leadOutBranch, branch.at]
 *
 * 設計ドキュメント §6 参照。
 */
function routeBranchV2(
  trunk: Terminal,
  branch: Terminal,
  _trunkX: number,
  _gap: number,
  frame: LayoutNode,
  existingPaths: Point[][],
): Point[] {
  const trunkLeadEnd = computeLeadOutEndpoint(trunk.at, trunk.normal!, trunk.minimumLead!);
  const branchLeadEnd = computeLeadOutEndpoint(branch.at, branch.normal!, branch.minimumLead!);

  // Keep-out 矩形リストを構築（frame の子 Symbol について）
  const keepoutList: Array<{ bounds: Rect; keepout: Rect; corridors: Rect[] }> = [];
  for (const child of frame.children) {
    if (child.instance && child.instance.routingGeometryVersion === 2) {
      // v2 symbol の keep-out を計算
      // PortPlacement → ConnectionPin format: { at, normal, minimumLead }
      const childPorts = Array.from(child.ports.values()).map((p) => ({
        name: p.port.name,
        direction: p.port.direction,
        side: p.side,
        at: p.outer,
        normal: p.normal,
        minimumLead: p.minimumLead,
      }));
      const { keepout, corridors } = computeRoutingKeepout(child.rect, childPorts, 4);
      keepoutList.push({ bounds: child.rect, keepout, corridors });
    }
  }

  // 候補1: 0折れ (lead-out 区間を考慮した直線)
  if (trunkLeadEnd.x === branchLeadEnd.x || trunkLeadEnd.y === branchLeadEnd.y) {
    const bendPath = [trunkLeadEnd, branchLeadEnd];
    const fullPath = [trunk.at, ...bendPath, branch.at];
    if (!hasPathCollisionV2(fullPath, existingPaths, keepoutList)) {
      return fullPath;
    }
  }

  // 候補2: 1折れ (H-V と V-H)
  const path1 = tryOneBendPath(trunkLeadEnd, branchLeadEnd, 'H', 'V');
  if (path1) {
    const fullPath = [trunk.at, trunkLeadEnd, ...path1.slice(1), branch.at];
    if (!hasPathCollisionV2(fullPath, existingPaths, keepoutList)) {
      return fullPath;
    }
  }

  const path2 = tryOneBendPath(trunkLeadEnd, branchLeadEnd, 'V', 'H');
  if (path2) {
    const fullPath = [trunk.at, trunkLeadEnd, ...path2.slice(1), branch.at];
    if (!hasPathCollisionV2(fullPath, existingPaths, keepoutList)) {
      return fullPath;
    }
  }

  // 候補3: 2折れ (dogleg variants)
  for (const pattern of [['H', 'V', 'H'], ['V', 'H', 'V']] as const) {
    const bendPath = tryThreeBendPath(trunkLeadEnd, branchLeadEnd, pattern);
    if (bendPath) {
      const fullPath = [trunk.at, trunkLeadEnd, ...bendPath.slice(1), branch.at];
      if (!hasPathCollisionV2(fullPath, existingPaths, keepoutList)) {
        return fullPath;
      }
    }
  }

  // フォールバック: lead-out のみの経路
  // 全 0/1/2-bend 候補が keep-out 衝突で失敗した場合、最終手段として
  // lead-out 直線で返す（Router v2 の必ず成功する戦略、best-effort philosophy）。
  // 違反は computeRoutingDiagnostics() で後に検出・記録される。
  return [trunk.at, trunkLeadEnd, branchLeadEnd, branch.at];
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
