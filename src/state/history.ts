/**
 * Undo / Redo。
 *
 * 編集対象は解決前のレイヤだけで、解決済みモデルには一切書き込まない。
 * 「配置結果ではなく制約を JSON の正本とする」(仕様書 §3.2) を守るための要で、
 * ここを崩すと保存しても再現しない図ができてしまう。
 *
 * 逆パッチを組み立てるより前後のスナップショットを持つ方が確実で、
 * 実装も読み手も間違えにくい。図の JSON はこの用途では十分小さい。
 */

import type { CircuitJson, DrawingJson, UserOverridesJson } from '../core/model/types';
import type { DiagramLayout } from '../core/layout/types';

/**
 * 履歴が持つ状態。編集できるレイヤをまとめてスナップショットする。
 *
 * overrides だけでは足りない。JSON エディタや rename は circuit /
 * drawing-defaults を触るので、そこも含めないと Undo が効かない。
 */
export interface EditableLayers {
  circuit: Partial<CircuitJson> | undefined;
  drawingDefaults: Partial<DrawingJson> | undefined;
  overrides: UserOverridesJson;
  /**
   * v2 project の style/layout ファイルへの編集オーバーレイ (repo-relative path →
   * パッチ後テキスト)。Style Inspector / v2 の Canvas drag・resize がここへ積む
   * (Phase 11 §11.2/§11.3)。history はこの中身を意味づけせず、そのまま
   * snapshot/restore するだけ (既存の circuit/drawingDefaults/overrides と同じ扱い)。
   */
  fileOverlay: Record<string, string>;
  layout?: DiagramLayout;
}

export interface HistoryEntry {
  /** UI に出す操作名。「元に戻す: Symbol を移動」のように使う。 */
  label: string;
  before: EditableLayers;
  after: EditableLayers;
  /** 連続した同種の操作をまとめるための鍵。ドラッグ中の連続更新など。 */
  mergeKey?: string;
  at: number;
  /** Layout-only edits (currently explicit Reroute) are restored without rerunning the router. */
  layoutBefore?: DiagramLayout;
  layoutAfter?: DiagramLayout;
}

export interface History {
  past: HistoryEntry[];
  future: HistoryEntry[];
}

export const EMPTY_HISTORY: History = { past: [], future: [] };

/** 同じ mergeKey の操作をまとめる猶予 (ms)。 */
const MERGE_WINDOW = 600;

/** 履歴の上限。長い編集セッションでメモリを食い続けないように。 */
const LIMIT = 200;

export function pushHistory(
  history: History,
  entry: Omit<HistoryEntry, 'at'>,
  now = Date.now(),
): History {
  const last = history.past[history.past.length - 1];

  // 直前と同じ mergeKey が短時間で続いたら、1手にまとめる。
  // ドラッグ1回が数十手の Undo になるのを防ぐ。
  if (
    last &&
    entry.mergeKey !== undefined &&
    last.mergeKey === entry.mergeKey &&
    now - last.at < MERGE_WINDOW
  ) {
    const merged: HistoryEntry = { ...last, after: entry.after, at: now };
    return { past: [...history.past.slice(0, -1), merged], future: [] };
  }

  const past = [...history.past, { ...entry, at: now }];
  // 新しい操作をしたら redo は捨てる
  return { past: past.slice(-LIMIT), future: [] };
}

export interface UndoResult {
  history: History;
  layers: EditableLayers;
  label: string;
  layout: DiagramLayout | undefined;
}

export function undo(history: History): UndoResult | undefined {
  const entry = history.past[history.past.length - 1];
  if (!entry) return undefined;

  return {
    history: { past: history.past.slice(0, -1), future: [entry, ...history.future] },
    layers: entry.before,
    label: entry.label,
    // 通常の編集 entry も before.layout に直前の派生 layout を保持する。
    // layout-only entry だけを特別扱いすると、Reroute -> Style/Move -> Undo
    // の混在履歴で rerouted snapshot が失われる。
    layout: entry.layoutBefore ?? entry.before.layout,
  };
}

export function redo(history: History): UndoResult | undefined {
  const entry = history.future[0];
  if (!entry) return undefined;

  return {
    history: { past: [...history.past, entry], future: history.future.slice(1) },
    layers: entry.after,
    label: entry.label,
    layout: entry.layoutAfter ?? entry.after.layout,
  };
}

export function canUndo(history: History): boolean {
  return history.past.length > 0;
}

export function canRedo(history: History): boolean {
  return history.future.length > 0;
}

export function undoLabel(history: History): string | undefined {
  return history.past[history.past.length - 1]?.label;
}

export function redoLabel(history: History): string | undefined {
  return history.future[0]?.label;
}
