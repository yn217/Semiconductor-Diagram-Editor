/**
 * ID 単位の 3-way merge (指示A フェーズ9)。
 *
 * Base (最後に読込成功した内容) / Local (Browser 未保存編集) / External (LLM 等の
 * 外部更新) を比較し、競合しない変更は自動統合する。同一 Entity の同一 Property を
 * 両方が変更した場合だけ Conflict として報告する。配列 Index ではなく Stable ID で
 * 比較すること (指示B と同じ方針)。
 */

export interface MergeConflict {
  id: string;
  property: string;
  base: unknown;
  local: unknown;
  external: unknown;
}

export interface ThreeWayMergeResult<T> {
  merged: T[];
  conflicts: MergeConflict[];
  /** 参考情報: 追加/削除/更新の内訳。 */
  summary: { added: number; removed: number; updated: number; conflicted: number };
}

type Entity = Record<string, unknown>;

/**
 * `base`/`local`/`external` は同じ形の Entity 配列 (id で一意)。
 * 戻り値の `merged` は Conflict のある Entity について base の値を保持したまま返す
 * (呼び出し側が Conflict 解決 UI で上書きすることを想定)。
 */
export function threeWayMergeById<T extends Entity>(
  base: readonly T[],
  local: readonly T[],
  external: readonly T[],
  keyOf: (item: T) => string,
): ThreeWayMergeResult<T> {
  const baseMap = new Map(base.map((x) => [keyOf(x), x]));
  const localMap = new Map(local.map((x) => [keyOf(x), x]));
  const externalMap = new Map(external.map((x) => [keyOf(x), x]));

  const allIds = new Set([...baseMap.keys(), ...localMap.keys(), ...externalMap.keys()]);
  const merged: T[] = [];
  const conflicts: MergeConflict[] = [];
  let added = 0;
  let removed = 0;
  let updated = 0;

  for (const id of allIds) {
    const b = baseMap.get(id);
    const l = localMap.get(id);
    const e = externalMap.get(id);

    if (!b) {
      // base に無い = どちらかが新規追加した Entity
      if (l && e) {
        // 両方が同じ id で新規追加した (稀)。External を採用し local 側の意図は失われうるが、
        // 少なくとも Undefined な状態にはしない
        merged.push(mergeEntity(id, undefined, l, e, conflicts) ?? e);
        updated++;
      } else if (l) {
        merged.push(l);
        added++;
      } else if (e) {
        merged.push(e);
        added++;
      }
      continue;
    }

    if (!l && !e) {
      // 両方で削除された
      removed++;
      continue;
    }
    if (!l) {
      // Local 側で削除、External は残っている (または変更している) → 削除より変更を優先せず、
      // 「消えていない」ことを尊重して External を残す (安全側: データを失わない)
      merged.push(e!);
      updated++;
      continue;
    }
    if (!e) {
      // External 側で削除、Local は残っている → Local (未保存編集) を残す
      merged.push(l);
      updated++;
      continue;
    }

    const result = mergeEntity(id, b, l, e, conflicts);
    if (result) {
      merged.push(result);
      if (!shallowEqual(b, result)) updated++;
    }
  }

  return {
    merged,
    conflicts,
    summary: { added, removed, updated, conflicted: conflicts.length },
  };
}

function mergeEntity<T extends Entity>(
  id: string,
  base: T | undefined,
  local: T,
  external: T,
  conflicts: MergeConflict[],
): T {
  const keys = new Set([...Object.keys(local), ...Object.keys(external), ...(base ? Object.keys(base) : [])]);
  const out: Entity = { ...local };

  for (const key of keys) {
    const bv = base?.[key];
    const lv = local[key];
    const ev = external[key];

    if (deepEqual(lv, ev)) {
      out[key] = lv;
      continue;
    }
    const localChanged = !deepEqual(lv, bv);
    const externalChanged = !deepEqual(ev, bv);

    if (localChanged && externalChanged) {
      // 両方が同じ Property を別の値へ変更した → Conflict。base の値を暫定採用する
      conflicts.push({ id, property: key, base: bv, local: lv, external: ev });
      out[key] = bv;
      continue;
    }
    // どちらか一方だけが変更していれば、その変更を採用する (非競合の自動統合)
    out[key] = externalChanged ? ev : lv;
  }

  return out as T;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

function shallowEqual(a: Entity, b: Entity): boolean {
  return deepEqual(a, b);
}
