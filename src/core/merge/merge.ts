/**
 * Override / Merge Resolver (仕様書 §3.1)。
 *
 * 読込順序は後勝ちだが、配列を丸ごと置換しない点が肝になる。
 * 配列は下表のキーで要素を対応付け、要素ごとに深くマージする。
 *
 *   Module Definition : moduleName
 *   Symbol            : id
 *   Net               : name
 *   Constraint        : id
 *   Clock Domain      : id
 *   Waiver            : id
 *
 * 削除は `{ "$delete": true }`、一時無効化は `{ "enabled": false }`。
 * 無効化はマージでは落とさない — 意味モデル側が enabled を見て判断するため、
 * ユーザーが再び有効化できるようデータは残す。
 */

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type JsonObject = { [k: string]: unknown };

/**
 * 「このパスの配列はこのキーで対応付ける」表。
 * パスは `.` 区切りで、`*` は任意の配列添字またはオブジェクトキーに一致する。
 *
 * ここに無い配列は丸ごと置換される。endpoints や waypoints のように
 * 順序そのものが意味を持つ配列は、意図的に載せていない。
 */
export const DEFAULT_ARRAY_KEYS: ReadonlyArray<readonly [string, string]> = [
  ['moduleDefinitions', 'moduleName'],
  ['moduleDefinitions.*.ports', 'name'],
  ['moduleDefinitions.*.symbols', 'id'],
  ['moduleDefinitions.*.symbols.*.ports', 'name'],
  ['moduleDefinitions.*.nets', 'name'],
  ['moduleDefinitions.*.nets.*.junctions', 'id'],
  ['clockDomains', 'id'],
  ['waivers', 'id'],
  ['layoutConstraints', 'id'],
  // user-overrides は circuit / drawing 配下に同じ構造をぶら下げる
  ['circuit.moduleDefinitions', 'moduleName'],
  ['circuit.moduleDefinitions.*.ports', 'name'],
  ['circuit.moduleDefinitions.*.symbols', 'id'],
  ['circuit.moduleDefinitions.*.symbols.*.ports', 'name'],
  ['circuit.moduleDefinitions.*.nets', 'name'],
  ['circuit.moduleDefinitions.*.nets.*.junctions', 'id'],
  ['circuit.clockDomains', 'id'],
  ['circuit.waivers', 'id'],
  ['drawing.layoutConstraints', 'id'],
];

export interface MergeOptions {
  arrayKeys?: ReadonlyArray<readonly [string, string]>;
  /** マージ中に気づいたことを報告する口。Issue 収集器へ橋渡しする。 */
  onNotice?: (notice: MergeNotice) => void;
}

export interface MergeNotice {
  code: 'array-replaced' | 'delete-missing-target' | 'type-mismatch' | 'duplicate-key';
  path: string;
  message: string;
}

const DELETE_MARKER = '$delete';

/** パスパターンを `*` 込みで照合する。 */
function matches(pattern: string, path: readonly string[]): boolean {
  const p = pattern.split('.');
  if (p.length !== path.length) return false;
  return p.every((seg, i) => seg === '*' || seg === path[i]);
}

function keyForPath(
  path: readonly string[],
  table: ReadonlyArray<readonly [string, string]>,
): string | undefined {
  for (const [pattern, key] of table) {
    if (matches(pattern, path)) return key;
  }
  return undefined;
}

function isPlainObject(v: unknown): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function markedForDeletion(v: unknown): boolean {
  return isPlainObject(v) && v[DELETE_MARKER] === true;
}

/**
 * base に patch を後勝ちで重ねる。base / patch とも破壊しない。
 *
 * - plain object 同士は再帰マージ
 * - キー表に載る配列は要素キーでマージ (base の順序を保ち、新規は末尾へ)
 * - それ以外は patch の値で置換
 */
export function mergeDeep<T>(base: T, patch: unknown, options: MergeOptions = {}): T {
  const table = options.arrayKeys ?? DEFAULT_ARRAY_KEYS;
  return mergeAt(base, patch, [], table, options.onNotice) as T;
}

function mergeAt(
  base: unknown,
  patch: unknown,
  path: readonly string[],
  table: ReadonlyArray<readonly [string, string]>,
  notice: MergeOptions['onNotice'],
): unknown {
  if (patch === undefined) return base;

  if (markedForDeletion(patch)) return undefined;

  // base が undefined (= 該当パスがまだ存在しない) でも、patch がキー付き配列なら
  // 空配列を base として mergeKeyed に通す。そうしないと $delete マーカーが
  // 「対応する base 要素が無い」まま clone() に落ち、clone() が $delete キーだけを
  // 黙って剥がして id だけの幽霊要素を残してしまう (削除が反映されない実バグになる)。
  if (Array.isArray(patch) && (Array.isArray(base) || base === undefined)) {
    const key = keyForPath(path, table);
    if (key === undefined) {
      notice?.({
        code: 'array-replaced',
        path: path.join('.'),
        message: `キー未定義の配列のため丸ごと置換した (${patch.length} 要素)`,
      });
      return clone(patch);
    }
    return mergeKeyed(Array.isArray(base) ? base : [], patch, key, path, table, notice);
  }

  if (isPlainObject(base) && isPlainObject(patch)) {
    const out: JsonObject = { ...base };
    for (const [k, v] of Object.entries(patch)) {
      if (k === DELETE_MARKER) continue;
      const childPath = [...path, k];
      if (markedForDeletion(v)) {
        if (!(k in out)) {
          notice?.({
            code: 'delete-missing-target',
            path: childPath.join('.'),
            message: '削除対象が base に存在しない',
          });
        }
        delete out[k];
        continue;
      }
      const merged = mergeAt(out[k], v, childPath, table, notice);
      if (merged === undefined) delete out[k];
      else out[k] = merged;
    }
    return out;
  }

  if (base !== undefined && patch !== null && typeof base !== typeof patch) {
    notice?.({
      code: 'type-mismatch',
      path: path.join('.'),
      message: `型が異なるため置換した (${typeName(base)} → ${typeName(patch)})`,
    });
  }

  return clone(patch);
}

/**
 * キー付き配列のマージ。仕様書 §3.1 の中心的な振る舞い。
 *
 * base の並び順を保ったまま同キー要素を深くマージし、patch にしかないものを
 * 末尾へ追加する。`$delete` された要素は結果から落ちる。
 */
export function mergeKeyed(
  base: readonly unknown[],
  patch: readonly unknown[],
  key: string,
  path: readonly string[],
  table: ReadonlyArray<readonly [string, string]>,
  notice: MergeOptions['onNotice'],
): unknown[] {
  const order: string[] = [];
  const byKey = new Map<string, unknown>();
  /** キーを持たない要素は対応付けようがないので、順序を保って素通しする。 */
  const keyless: unknown[] = [];

  for (const item of base) {
    const k = keyOf(item, key);
    if (k === undefined) {
      keyless.push(clone(item));
      continue;
    }
    if (byKey.has(k)) {
      notice?.({
        code: 'duplicate-key',
        path: `${path.join('.')}[${key}=${k}]`,
        message: 'base 内でキーが重複している。後の要素で上書きした',
      });
    } else {
      order.push(k);
    }
    byKey.set(k, clone(item));
  }

  for (const item of patch) {
    const k = keyOf(item, key);
    if (k === undefined) {
      keyless.push(clone(item));
      continue;
    }
    const childPath = [...path, '*'];
    if (markedForDeletion(item)) {
      if (!byKey.has(k)) {
        notice?.({
          code: 'delete-missing-target',
          path: `${path.join('.')}[${key}=${k}]`,
          message: '削除対象が base に存在しない',
        });
      }
      byKey.delete(k);
      const at = order.indexOf(k);
      if (at >= 0) order.splice(at, 1);
      continue;
    }
    if (byKey.has(k)) {
      byKey.set(k, mergeAt(byKey.get(k), item, childPath, table, notice));
    } else {
      order.push(k);
      byKey.set(k, clone(item));
    }
  }

  const out = order.map((k) => byKey.get(k));
  return keyless.length > 0 ? [...out, ...keyless] : out;
}

function keyOf(item: unknown, key: string): string | undefined {
  if (!isPlainObject(item)) return undefined;
  const v = item[key];
  return typeof v === 'string' || typeof v === 'number' ? String(v) : undefined;
}

function typeName(v: unknown): string {
  if (v === null) return 'null';
  return Array.isArray(v) ? 'array' : typeof v;
}

function clone<T>(v: T): T {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(clone) as unknown as T;
  const out: JsonObject = {};
  for (const [k, x] of Object.entries(v as JsonObject)) {
    if (k === DELETE_MARKER) continue;
    out[k] = clone(x);
  }
  return out as T;
}

/** 読込順序を並べて畳み込むだけの薄い入口 (仕様書 §3.1 の6段)。 */
export function mergeLayers<T>(layers: readonly unknown[], options: MergeOptions = {}): T {
  let acc: unknown = {};
  for (const layer of layers) {
    if (layer === undefined || layer === null) continue;
    acc = mergeDeep(acc, layer, options);
  }
  return acc as T;
}
