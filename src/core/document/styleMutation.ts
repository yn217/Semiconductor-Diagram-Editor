/**
 * Semantic Style / Layout Mutation (Phase 11 §11.3)。
 *
 * GUI (Style Inspector / Canvas drag・resize) と MCP (`update_style`/`move_entity`/
 * `resize_entity`) が同じ関数を呼ぶ。どちらかが「自分専用の CSS 書き換えロジック」
 * や「自分専用の Layout Object Model」を別に持たないことが Phase 11 の核心の一つ
 * (指示: 「GUI が直接 CSS 文字列を編集し、MCP が別の Object Model を編集する構造には
 * しないこと」の裏返し — 実際には逆で、MCP 側 (`draftStore.ts`) に先に実装されていた
 * 純粋関数をここへ引き上げ、GUI側から共有する)。
 *
 * ここは isomorphic (Node 依存なし)。ファイルの読み書き自体は呼び出し側
 * (MCP: `node:fs/promises`、GUI: File System Access API) がそれぞれ担当する。
 */

import { parseStylesheet } from '../style/parser';
import { serializeStylesheet } from '../style/serialize';
import type { AtConstraint, CompiledSelector, Declaration, Rule } from '../style/types';

// ---------------------------------------------------------------- Style (diagram.css)

/** Style mutation operation — semantic, not raw text. */
export type StyleUpdateOp =
  | { selector: string; declarations: Record<string, string> } // add/update rule
  | { op: 'remove-rule'; selector: string }
  | { op: 'remove-declaration'; selector: string; property: string }
  | { op: 'replace-stylesheet'; rules: readonly Rule[]; atConstraints: readonly AtConstraint[] };

export type StyleMutationResult = { ok: true; text: string } | { ok: false; error: { message: string } };

/**
 * `diagram.css` (SSS) へ Selector 単位で宣言を追加/更新/削除する。
 * 既存 Rule と Selector が完全一致すれば declarations をマージ (無いキーは追加、
 * あれば上書き)、無ければ新規 Rule を追加する。CSS テキストの直接置換ではなく、
 * SSS Parser で AST 化した上で `serializeStylesheet` により再構成する。
 *
 * 新しい operation 型:
 *   - `remove-rule`: selector に完全一致する Rule を削除
 *   - `remove-declaration`: selector 内の特定 property を削除 (空になったら Rule ごと削除)
 *   - `replace-stylesheet`: 全体を置き換え (semantic level での置き換え、raw string ではない)
 */
export function updateStyle(baseText: string, ops: readonly StyleUpdateOp[]): StyleMutationResult {
  const sheet = parseStylesheet(baseText);
  let nextOrder = 1 + Math.max(0, ...sheet.rules.map((r) => r.order), ...sheet.atConstraints.map((c) => c.order));

  for (const op of ops) {
    if ('op' in op && op.op === 'replace-stylesheet') {
      // 完全置換: rules と @constraint の両方を置き換える
      // order 値は parse 時に保持されているため、そのまま使用する
      sheet.rules = op.rules as Rule[];
      sheet.atConstraints = op.atConstraints as AtConstraint[];
      continue;
    }

    if ('op' in op && op.op === 'remove-rule') {
      sheet.rules = sheet.rules.filter((r) => r.selector.raw !== op.selector);
      continue;
    }

    if ('op' in op && op.op === 'remove-declaration') {
      const rule = sheet.rules.find((r) => r.selector.raw === op.selector);
      if (rule) {
        rule.declarations = rule.declarations.filter((d) => d.property !== op.property);
        // Rule が空になったら削除
        if (rule.declarations.length === 0) {
          sheet.rules = sheet.rules.filter((r) => r !== rule);
        }
      }
      continue;
    }

    // add/update case: op has no 'op' property
    const addUpdateOp = op as { selector: string; declarations: Record<string, string> };
    const existing = sheet.rules.find((r) => r.selector.raw === addUpdateOp.selector);
    if (existing) {
      for (const [property, value] of Object.entries(addUpdateOp.declarations)) {
        const decl = existing.declarations.find((d) => d.property === property);
        if (decl) decl.value = value;
        else existing.declarations.push({ property, value, line: existing.line } satisfies Declaration);
      }
      continue;
    }

    const selector = parseSelectorOnly(addUpdateOp.selector);
    if (!selector) {
      return { ok: false, error: { message: `不正な selector: "${addUpdateOp.selector}"` } };
    }
    sheet.rules.push({
      selector,
      declarations: Object.entries(addUpdateOp.declarations).map(([property, value]) => ({ property, value, line: 0 })),
      line: 0,
      order: nextOrder++,
    });
  }

  return { ok: true, text: serializeStylesheet(sheet) };
}

function parseSelectorOnly(selectorText: string): CompiledSelector | undefined {
  const sheet = parseStylesheet(`${selectorText} {}`);
  return sheet.rules[0]?.selector;
}

// ---------------------------------------------------------------- Layout (layout.json, v2)

export type LayoutMutationOp =
  | { op: 'move'; entityId: string; x: number; y: number }
  | { op: 'resize'; entityId: string; width: number; height: number }
  | { op: 'set-net-waypoints'; netName: string; waypoints: readonly { x: number; y: number }[] }
  | { op: 'set-port-placement'; portRef: string; x: number; y: number }
  | { op: 'set-net-label-anchor'; netId: string; labelId: string; x: number; y: number };

/**
 * `layout.json` (v2) の `symbols[id].position/size` / `nets[name].waypoints` を更新する。
 * `nets[name].waypoints` は Route/Bend/Via が独立した Entity として存在しない現行 Data Model で、
 * Net の経路 (bend point) を直接指定できる唯一の場所 (`layoutDocument.ts` の
 * `layoutNetWaypoints`/`applyLayoutNetWaypoints` が Semantic Model の `NetModel.waypoints` へ
 * 反映する)。net 名は現行実装では Module をまたいで一致判定される (同名 Net が複数
 * Module にあると両方に適用される) — layout.json 自体の既存挙動をそのまま受け継ぐだけで、
 * ここで新しい曖昧さを作っているわけではない。
 */
export function updateLayout(base: Record<string, unknown>, ops: readonly LayoutMutationOp[]): Record<string, unknown> {
  const out = { ...base };
  const symbols: Record<string, unknown> = {
    ...(isPlainObject(out['symbols']) ? (out['symbols'] as Record<string, unknown>) : {}),
  };
  const nets: Record<string, unknown> = {
    ...(isPlainObject(out['nets']) ? (out['nets'] as Record<string, unknown>) : {}),
  };
  const portPlacements: Record<string, unknown> = {
    ...(isPlainObject(out['portPlacements']) ? (out['portPlacements'] as Record<string, unknown>) : {}),
  };
  let netsChanged = false;
  let portPlacementsChanged = false;
  const netLabels = Array.isArray(out['netLabels']) ? [...(out['netLabels'] as unknown[])] : [];
  let netLabelsChanged = false;

  for (const op of ops) {
    if (op.op === 'set-net-waypoints') {
      const existing = isPlainObject(nets[op.netName]) ? { ...(nets[op.netName] as Record<string, unknown>) } : {};
      existing.waypoints = op.waypoints.map((p) => ({ x: p.x, y: p.y }));
      nets[op.netName] = existing;
      netsChanged = true;
      continue;
    }
    if (op.op === 'set-port-placement') {
      portPlacements[op.portRef] = { x: op.x, y: op.y };
      portPlacementsChanged = true;
      continue;
    }
    if (op.op === 'set-net-label-anchor') {
      const index = netLabels.findIndex((item) => isPlainObject(item) && item['id'] === op.labelId && item['netId'] === op.netId);
      const next = { id: op.labelId, netId: op.netId, anchor: { x: op.x, y: op.y } };
      if (index >= 0) netLabels[index] = { ...(netLabels[index] as Record<string, unknown>), anchor: next.anchor };
      else netLabels.push(next);
      netLabelsChanged = true;
      continue;
    }
    const existing = isPlainObject(symbols[op.entityId]) ? { ...(symbols[op.entityId] as Record<string, unknown>) } : {};
    if (op.op === 'move') existing.position = { x: op.x, y: op.y };
    else existing.size = { width: op.width, height: op.height };
    symbols[op.entityId] = existing;
  }
  out['symbols'] = symbols;
  if (netsChanged) out['nets'] = nets;
  if (portPlacementsChanged) out['portPlacements'] = portPlacements;
  if (netLabelsChanged) out['netLabels'] = netLabels;
  return out;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
