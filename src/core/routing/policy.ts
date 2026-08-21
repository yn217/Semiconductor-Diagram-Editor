/**
 * 配線の数値パラメータを1箇所へ集約する (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §7.2)。
 *
 * これまで `minimumLead=14` (symbols/geometry.ts) や keepout margin=4
 * (symbols/geometry.ts の computeRoutingKeepout 既定引数) のように、個別関数の
 * 数値リテラルとして散らばっていた。ここへ集約することで、後続の
 * lane 分離・clearance 強化 (RTE-2/PR-5) が「どの値をどこで変えればいいか」を
 * この1ファイルだけ見れば分かるようにする。
 *
 * 値そのものは現状 (14px 一律) を保っている。仕様書が提案する
 * `{ default: 18, clock: 20, reset: 20 }` への引き上げは意図的に見送った —
 * `minimumLead: 14` は tests/unit/routerV2.test.ts と
 * tests/unit/routingGeometryVersion.test.ts の双方に、計算結果としてだけでなく
 * 手動構築した fixture (ConnectionPin) の値としても数十箇所埋め込まれており、
 * 値を変えるだけで機械的に更新できる範囲を超える。まずは「1箇所に集約する」
 * ことだけをこの変更のスコープとし、数値の見直しは別途の変更として行う。
 *
 * symbolClearance / parallelSpacing / nearMissThreshold / maxPreferredBends は
 * RouterまたはSchematic Lintで参照する。foreignPortClearanceはLintの
 * ROUTE-014で参照する。候補の段階的緩和は、hard constraintを弱めない前提で
 * Router v2のフォールバック診断に記録する。
 */
export interface RoutingPolicy {
  minimumLead: {
    default: number;
    clock: number;
    reset: number;
  };
  /** Minimum straight escape channel for Module boundary ports. */
  modulePortLead: number;
  symbolClearance: number;
  foreignPortClearance: number;
  parallelSpacing: number;
  nearMissThreshold: number;
  maxPreferredBends: number;
}

export const DEFAULT_ROUTING_POLICY: RoutingPolicy = {
  minimumLead: { default: 14, clock: 18, reset: 20 },
  // Keep the final bend away from a Module boundary. This is the default
  // port pitch (20) and is intentionally independent of symbol lead length.
  modulePortLead: 20,
  // computeRoutingKeepout() の既定 margin と同じ値。
  symbolClearance: 4,
  foreignPortClearance: 12,
  parallelSpacing: 8,
  nearMissThreshold: 8,
  maxPreferredBends: 2,
};
