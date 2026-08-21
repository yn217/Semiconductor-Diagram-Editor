/**
 * Canvas でのドラッグ移動/リサイズを override レイヤへ書き戻すヘルパー。
 *
 * 「配置結果ではなく制約が正本」(仕様書 §3.2) の方針どおり、GUI 操作は
 * 解決済みモデルを直接書き換えず、`overrides.drawing.layoutConstraints` へ
 * position/size 制約として記録し、そこから再解決させる。
 * id は `gui-position-<symbolId>` / `gui-size-<symbolId>` で固定し、
 * 同じ図形への再ドラッグは新規追加ではなく上書きになるようにする
 * (merge.ts の `drawing.layoutConstraints ← id` キー付きマージに乗る)。
 */

import type { ConstraintJson, UserOverridesJson } from '../core/model/types';

export function upsertConstraint(current: UserOverridesJson, constraint: ConstraintJson): UserOverridesJson {
  const drawing = current.drawing ?? {};
  const list = drawing.layoutConstraints ?? [];
  const idx = list.findIndex((c) => c.id === constraint.id);
  const nextList = idx >= 0 ? list.map((c, i) => (i === idx ? constraint : c)) : [...list, constraint];
  return { ...current, drawing: { ...drawing, layoutConstraints: nextList } };
}

export function positionConstraint(symbolId: string, x: number, y: number): ConstraintJson {
  return {
    id: `gui-position-${symbolId}`,
    type: 'position',
    entities: [symbolId],
    at: { x, y },
  };
}

export function sizeConstraint(
  symbolId: string,
  width: number,
  height: number,
  aspectMode: 'preserve' | 'ignore' = 'ignore',
): ConstraintJson {
  return {
    id: `gui-size-${symbolId}`,
    type: 'size',
    entities: [symbolId],
    size: { mode: 'absolute', width, height },
    aspectRatio: { mode: aspectMode },
  };
}

/** Inspector の複数選択タブ: 整列。id は選択集合ごとに固定し、選び直すたびに上書きする。 */
export function alignConstraint(ids: readonly string[], alignment: string): ConstraintJson {
  return {
    id: `gui-align-${ids.slice().sort().join(',')}`,
    type: 'align',
    entities: [...ids],
    alignment,
    strength: 'strong',
  };
}

/** Inspector の複数選択タブ: 等間隔配置。 */
export function distributeConstraint(ids: readonly string[], axis: 'horizontal' | 'vertical'): ConstraintJson {
  return {
    id: `gui-distribute-${ids.slice().sort().join(',')}`,
    type: 'distribute',
    entities: [...ids],
    axis,
    spacing: { mode: 'auto' },
    strength: 'strong',
  };
}

/** 制約を override レイヤから取り除く (「Auto Routeへ戻す」等)。 */
export function removeConstraint(current: UserOverridesJson, id: string): UserOverridesJson {
  const drawing = current.drawing ?? {};
  const list = drawing.layoutConstraints ?? [];
  if (!list.some((c) => c.id === id)) return current;
  return { ...current, drawing: { ...drawing, layoutConstraints: list.filter((c) => c.id !== id) } };
}
