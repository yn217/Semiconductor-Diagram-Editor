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
 * symbolClearance / foreignPortClearance / parallelSpacing / nearMissThreshold /
 * maxPreferredBends は仕様書の提案値をそのまま記録しているが、
 * まだどのコードからも参照されていない (lane 分離・段階的緩和が未実装のため)。
 * 「宣言はあるが未使用」であることを偽らないよう、このコメントで明示する。
 */
export interface RoutingPolicy {
  minimumLead: {
    default: number;
    clock: number;
    reset: number;
  };
  symbolClearance: number;
  foreignPortClearance: number;
  parallelSpacing: number;
  nearMissThreshold: number;
  maxPreferredBends: number;
}

export const DEFAULT_ROUTING_POLICY: RoutingPolicy = {
  // 現状の実装 (computeConnectionPinGeometry) は role を区別しないため、
  // 3つとも同じ 14px にしてある。role別の引き上げは別変更で行う。
  minimumLead: { default: 14, clock: 14, reset: 14 },
  // computeRoutingKeepout() の既定 margin と同じ値。
  symbolClearance: 4,
  // 仕様書の提案値。未実装 (どのコードからも参照されていない)。
  foreignPortClearance: 12,
  parallelSpacing: 8,
  nearMissThreshold: 8,
  maxPreferredBends: 2,
};
