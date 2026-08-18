/**
 * 読込順序の適用 (仕様書 §3.1)。
 *
 *   1. アプリ内蔵既定値
 *   2. drawing-defaults.json
 *   3. circuit.json
 *   4. Diagram 固有設定
 *   5. user-overrides.json
 *   6. GUI 一時状態
 *
 * 後勝ち。ただし配列は merge 層のキー表で要素単位にマージする。
 * GUI 一時状態を最後に置くのが要で、ドラッグ中のプレビューを
 * 保存対象のレイヤ (5) に書き込まずに済む。
 */

import { mergeDeep, type MergeNotice } from '../merge/merge';
import type { IssueCollector } from '../issues/issues';
import type { CircuitJson, DrawingJson, UserOverridesJson } from '../model/types';
import { BUILTIN_DRAWING_DEFAULTS } from './builtinDefaults';

/** 各レイヤの実体。circuit と drawing の双方に差分を持てる。 */
export interface DocumentLayer {
  circuit?: Partial<CircuitJson>;
  drawing?: Partial<DrawingJson>;
}

export interface ResolveInput {
  drawingDefaults?: Partial<DrawingJson>;
  circuit?: Partial<CircuitJson>;
  /** Diagram 固有設定。同一 Module に複数 Diagram を持たせるための層 (§5.2)。 */
  diagram?: DocumentLayer;
  /** user-overrides.json。複数指定でき、記載順に重ねる。 */
  userOverrides?: readonly UserOverridesJson[];
  /** GUI 一時状態。保存されない。 */
  transient?: DocumentLayer;
}

/** 全レイヤを畳んだ結果。以降の意味モデル構築はここだけを見る。 */
export interface ResolvedDocument {
  circuit: CircuitJson;
  drawing: DrawingJson;
}

export function resolveDocument(input: ResolveInput, issues: IssueCollector): ResolvedDocument {
  const notice = (n: MergeNotice) => reportMergeNotice(n, issues);

  const layers: DocumentLayer[] = [
    { drawing: BUILTIN_DRAWING_DEFAULTS },
    { drawing: input.drawingDefaults },
    { circuit: input.circuit },
    input.diagram ?? {},
    ...(input.userOverrides ?? []).map(toLayer),
    input.transient ?? {},
  ];

  let acc: DocumentLayer = {};
  for (const layer of layers) {
    if (!layer.circuit && !layer.drawing) continue;
    acc = mergeDeep(acc, stripUndefined(layer), { onNotice: notice });
  }

  const circuit = (acc.circuit ?? {}) as CircuitJson;
  circuit.moduleDefinitions ??= [];

  return { circuit, drawing: (acc.drawing ?? {}) as DrawingJson };
}

/**
 * user-overrides.json は `{ circuit, drawing }` を直接持つ形なので、
 * そのままレイヤとして扱える。format/version などのメタキーは落とす。
 */
function toLayer(o: UserOverridesJson): DocumentLayer {
  return { circuit: o.circuit, drawing: o.drawing };
}

function stripUndefined(layer: DocumentLayer): DocumentLayer {
  const out: DocumentLayer = {};
  if (layer.circuit) out.circuit = layer.circuit;
  if (layer.drawing) out.drawing = layer.drawing;
  return out;
}

/**
 * マージ層の気づきを Issue へ変換する。
 * 配列の丸ごと置換は情報が失われうるので、黙って通さず必ず記録する。
 */
function reportMergeNotice(n: MergeNotice, issues: IssueCollector): void {
  switch (n.code) {
    case 'duplicate-key':
      issues.warn({
        scope: 'document',
        code: 'merge-duplicate-key',
        message: `${n.path}: ${n.message}`,
        action: 'fallback',
        pointer: pathToPointer(n.path),
      });
      return;
    case 'delete-missing-target':
      issues.info({
        scope: 'document',
        code: 'merge-delete-missing',
        message: `${n.path}: ${n.message}`,
        action: 'none',
        pointer: pathToPointer(n.path),
      });
      return;
    case 'type-mismatch':
      issues.warn({
        scope: 'document',
        code: 'merge-type-mismatch',
        message: `${n.path}: ${n.message}`,
        action: 'fallback',
        pointer: pathToPointer(n.path),
      });
      return;
    case 'array-replaced':
      issues.info({
        scope: 'document',
        code: 'merge-array-replaced',
        message: `${n.path}: ${n.message}`,
        action: 'none',
        pointer: pathToPointer(n.path),
      });
      return;
  }
}

function pathToPointer(path: string): string {
  if (path === '') return '/';
  return '/' + path.split('.').join('/');
}
