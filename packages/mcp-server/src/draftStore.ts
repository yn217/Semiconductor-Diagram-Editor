/**
 * Draft / Preview / Commit (仕様書「LLM連携仕様書」§6.3 相当)。MCP Write Phase 2。
 *
 * Phase 1 (properties 更新のみ) から、以下へ拡張した:
 *   - Entity 作成/削除/移動/リサイズ、Port 追加/更新/削除、Net 追加/更新/削除
 *   - v2 project (`circuits`/`stylesheets`/`layout`) では `move_entity`/`resize_entity`
 *     が `layout.json` を、`update_style` が `diagram.css` (SSS) を対象にする
 *     (v1 project では従来どおり override ファイルの `layoutConstraints` へ落ちる)。
 *     override / layout.json / diagram.css の最大3ファイルを1 Draft = 1 Transaction
 *     として同時に Patch でき、Commit は atomic
 *     (書き込み前に対象ファイル全部のスナップショットを取り、1つでも失敗したら全ロールバック)
 *   - Preview は Problems 件数だけでなく、Added/Removed/Modified な Entity・Net の
 *     構造化差分 (Structured Diff) と、Layout/Style の変更・影響ファイル一覧を返す
 *   - Commit 時、Draft 作成後に外部でファイルが変わっていたら revision 不一致で
 *     即拒否するのではなく、ファイルごとに 3-way merge をまず試みる。競合しない
 *     変更は自動統合し、同一箇所を両方が変更した場合だけ Machine-readable な
 *     Conflict として返し、コミット全体を拒否する (1ファイルだけ書くことはしない)
 *   - `resolve_conflicts` で Conflict を解決してから同じ Draft を再 Commit できる
 *     (Conflict は Draft を破棄しない)
 *
 * 回路操作ロジックを複製しない (§17) ため、Patch の適用自体は Core の
 * `mergeDeep`/`threeWayMergeById` (id/name キー付きマージ)、SSS の
 * `parseStylesheet`/`serializeStylesheet`、`loadProject` をそのまま使う。
 *
 * add/update/remove_constraint (指示: MCP-Write Deferred Scope の解消) は override 層の
 * `drawing.layoutConstraints` (ConstraintJson[]、GUI の Inspector 整列/等間隔や JSON エディタが
 * 書くのと同じ場所) を直接操作する。align/distribute/position/size 等の宣言的制約で、
 * move_entity/resize_entity (layout.json への具体座標書き込み) とは別物 — 実際の座標は
 * Layout Solver が制約から都度導出する。
 *
 * update_net_route (指示: MCP-Write Deferred Scope の解消) は layout.json (v2 のみ) の
 * `nets[name].waypoints` — Route/Bend/Via が独立した Entity として存在しない現行 Data Model で
 * Net の経路を直接指定できる唯一の場所 — を Net 単位で書き換える。「Net 全体の経路 (点列) を
 * 指定する」ことはできるが、「個々の Bend Point を独立した Stable ID を持つ Entity として
 * 1点だけ動かす」ことはまだできない (そもそも Bend Point が Entity として存在しないため)。
 * v1 project や layout.json 未設定の v2 project では layout.json 自体が無いため
 * invalid-operation を返す (route-via constraint の追加/更新は add_constraint/
 * update_constraint 経由で可能)。
 *
 * Concept 詳細度で表示される内容——region (表示専用の枠、`structural.ts` の `regionDef()`) も
 * prefix network (`generate.ts` の `expandGeneratedCircuit`、kogge-stone/brent-kung/sklansky
 * 対応済み)——は両方とも普通の circuit.json Symbol (`type: "region"` / `type:
 * "generated-circuit"`) なので、既存の add_entity/update_entity/remove_entity で最初から
 * Patch できる — 新しい Patch operation は不要 (実 stdio で検証済み、
 * `tests/unit/mcpBeforeAfterRender.test.ts`)。
 *
 * `assets/schemas/concept-diagram.schema.json` (regions[]/prefixNetworks[]/legend という
 * 別ドキュメント形式) 自体には Loader/Renderer が実装に無く、Runtime が一度も読まない
 * Orphan なスキーマだが、これはこの schema が表現しようとしていた内容 (region・prefix
 * network) がどちらも既に上記の通り circuit.json 経由で完全に到達可能なため——
 * 同じ内容を表す別フォーマットの Loader をもう1つ作るのは新機能ではなく重複実装になる
 * (指示 §17/Phase 11 §11.13 の「同じ内容を表す実装を2つ持たない」原則に反する)。
 * schema ファイル自体は将来的な省略記法 (region を1行で書ける等) の入口として残せるが、
 * 「展開先が無いから機能しない」という以前の説明は不正確だった——展開先 (circuit.json の
 * region/generated-circuit Symbol) は最初から存在し、Patch も最初からできていた。
 */

import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadProject, type FileReader, type LoadedProject } from '../../../src/core/document/load';
import type { PortModel } from '../../../src/core/model/semantic';
import { threeWayMergeById, type MergeConflict } from '../../../src/core/merge/threeWayMerge';
import type { Issue, IssueCollector } from '../../../src/core/issues/issues';
import type { ConstraintJson, UserOverridesJson } from '../../../src/core/model/types';
import { isResizableSymbolType } from '../../../src/core/symbols/capability';
import { positionConstraint, removeConstraint, sizeConstraint, upsertConstraint } from '../../../src/interaction/symbolEdits';
import { parseStylesheet } from '../../../src/core/style/parser';
import { serializeStylesheet } from '../../../src/core/style/serialize';
import type { CompiledSelector } from '../../../src/core/style/types';
import { updateLayout, updateStyle } from '../../../src/core/document/styleMutation';
import { getEntity } from './query';
import { openProject, invalidateProject, getChangedFiles, type OpenedProject, type ChangedFile } from './projectStore';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../../..');
const DRAFT_TTL_MS = 15 * 60 * 1000;

// ---------------------------------------------------------------- Operation model

/** Stable ID を使った Semantic Patch API。JSON の任意編集は許さない (指示 §1)。 */
export type PatchOperation =
  | { op: 'update_entity'; entityId: string; properties: Record<string, unknown> }
  | { op: 'add_entity'; moduleName: string; entity: NewEntitySpec }
  | { op: 'remove_entity'; entityId: string }
  | { op: 'move_entity'; entityId: string; x: number; y: number }
  | { op: 'resize_entity'; entityId: string; width: number; height: number }
  | { op: 'update_net_route'; moduleName: string; netName: string; waypoints: { x: number; y: number }[] }
  | { op: 'add_port'; moduleName: string; port: NewPortSpec }
  | { op: 'update_port'; moduleName: string; portName: string; patch: Record<string, unknown> }
  | { op: 'remove_port'; moduleName: string; portName: string }
  | { op: 'add_net'; moduleName: string; net: NewNetSpec }
  | { op: 'update_net'; moduleName: string; netName: string; patch: Record<string, unknown> }
  | { op: 'remove_net'; moduleName: string; netName: string }
  | { op: 'add_junction'; moduleName: string; netName: string; junction: NewJunctionSpec }
  | { op: 'update_junction'; moduleName: string; netName: string; junctionId: string; patch: Record<string, unknown> }
  | { op: 'remove_junction'; moduleName: string; netName: string; junctionId: string }
  | { op: 'update_style'; selector: string; declarations: Record<string, string> }
  | { op: 'remove_style'; selector: string }
  | { op: 'add_constraint'; constraint: ConstraintJson }
  | { op: 'update_constraint'; constraintId: string; patch: Record<string, unknown> }
  | { op: 'remove_constraint'; constraintId: string };

export interface NewEntitySpec {
  id: string;
  type: string;
  variant?: string;
  instanceName: string;
  moduleName?: string;
  properties?: Record<string, unknown>;
  [k: string]: unknown;
}

export interface NewPortSpec {
  name: string;
  direction: 'input' | 'output' | 'inout';
  width?: number | string;
  [k: string]: unknown;
}

export interface NewNetSpec {
  name: string;
  endpoints: string[];
  width?: number | string;
  [k: string]: unknown;
}

/** Net.junctions (`JunctionJson`) と対応する、明示 Junction の Patch 対象。 */
export interface NewJunctionSpec {
  id: string;
  mode?: string;
  at?: { x: number; y: number };
  segment?: number;
  t?: number;
  relativeTo?: string;
  offset?: { x: number; y: number };
  [k: string]: unknown;
}

// ---------------------------------------------------------------- Diff / Preview

export interface ProblemCounts {
  errors: number;
  warnings: number;
  info: number;
}

export interface ProblemRef {
  severity: string;
  code: string;
  message: string;
}

/** Entity/Port の property 単位 before/after (LLM が Commit 前に何を変更するか確認できるための粒度)。 */
export interface PropertyChange {
  propertyPath: string;
  before: unknown;
  after: unknown;
}

export interface EntityDiffEntry {
  id: string;
  moduleName: string;
  instanceName?: string;
  type?: string;
  /** @deprecated `changes[].propertyPath` (`properties.` を外したもの) と同じ集合。後方互換のため残す。 */
  changedProperties?: string[];
  /** property 単位の before/after。modifiedEntities のときだけ入る。 */
  changes?: PropertyChange[];
}

export interface NetDiffEntry {
  moduleName: string;
  name: string;
  changedFields?: string[];
}

export interface PortDiffEntry {
  moduleName: string;
  name: string;
  direction?: string;
  width?: number | string;
  /** property 単位の before/after。modifiedPorts のときだけ入る。 */
  changes?: PropertyChange[];
}

export interface LayoutChangeEntry {
  /** position/size のときは Symbol の Stable ID、route のときは Net 名。 */
  entityId: string;
  field: 'position' | 'size' | 'route';
  before: unknown;
  after: unknown;
}

export interface StyleChangeEntry {
  selector: string;
  property: string;
  before: string | undefined;
  after: string | null; // null represents deletion
}

export interface StructuredDiff {
  addedEntities: EntityDiffEntry[];
  removedEntities: EntityDiffEntry[];
  modifiedEntities: EntityDiffEntry[];
  addedNets: NetDiffEntry[];
  removedNets: NetDiffEntry[];
  modifiedNets: NetDiffEntry[];
  addedPorts: PortDiffEntry[];
  removedPorts: PortDiffEntry[];
  modifiedPorts: PortDiffEntry[];
  layoutChanges: LayoutChangeEntry[];
  styleChanges: StyleChangeEntry[];
  /** この Draft が実際に書き込む対象ファイル (repo-root からの相対パス)。 */
  affectedFiles: string[];
  problemsBefore: ProblemCounts;
  problemsAfter: ProblemCounts;
  newProblems: ProblemRef[];
  resolvedProblems: ProblemRef[];
}

export interface DraftSummary {
  draftId: string;
  projectId: string;
  baseRevision: string;
  operations: PatchOperation[];
  diff: StructuredDiff;
}

// ---------------------------------------------------------------- Conflict model

export interface PatchConflict {
  entityId: string;
  propertyPath: string;
  baseValue: unknown;
  currentValue: unknown;
  proposedValue: unknown;
  conflictType: 'both-modified' | 'delete-vs-update';
}

export type DraftError =
  | { kind: 'not-found'; projectId: string }
  | { kind: 'revision-conflict'; expected: string; actual: string }
  | { kind: 'no-overrides-file' }
  | { kind: 'unknown-entity'; entityId: string }
  | { kind: 'unknown-module'; moduleName: string }
  | { kind: 'invalid-operation'; message: string }
  | { kind: 'draft-not-found'; draftId: string }
  | { kind: 'draft-expired'; draftId: string }
  | { kind: 'commit-conflict'; conflicts: PatchConflict[] }
  | { kind: 'write-failed'; message: string }
  | { kind: 'duplicate-entity'; entityId: string };

export type DraftResult = { ok: true; draft: DraftSummary } | { ok: false; error: DraftError };
export type PreviewResult =
  | { ok: true; draft: DraftSummary; stale: boolean }
  | { ok: false; error: DraftError };
export type CommitResult =
  | { ok: true; projectId: string; newRevision: string; threeWayMerged: boolean }
  | { ok: false; error: DraftError };

interface FileWrite {
  /** repo-root からの相対パス。 */
  relPath: string;
  text: string;
}

export type FileKind = 'overrides' | 'layout' | 'style';

/** Draft が対象とする1ファイル分の状態。`baseText` が 3-way merge の Base になる。 */
interface FileTarget {
  relPath: string;
  kind: FileKind;
  /** Draft 作成時点でのファイル内容 (3-way merge の Base)。 */
  baseText: string;
  /** patch を当てた結果 (3-way merge の Proposed / commit 時に書く既定の内容)。resolve_conflicts で書き換わる。 */
  patchedText: string;
}

interface DraftRecord {
  projectId: string;
  baseRevision: string;
  files: FileTarget[];
  operations: PatchOperation[];
  diff: StructuredDiff;
  createdAt: number;
}

const drafts = new Map<string, DraftRecord>();

/**
 * Draft が保持する各ファイルの patch 後テキストを、`FileReader` へ差し込める形の
 * overlay (repo-relative path → テキスト) として取り出す (Phase 12: Before/After Render)。
 * `render_draft_svg`/`render_draft_png` が「Commit 前の Preview 状態」を実際にレンダリング
 * するために使う — commit せずに Before/After を見比べられる。
 */
export function getDraftFileOverlay(draftId: string): { projectId: string; overlay: Record<string, string> } | undefined {
  const draft = drafts.get(draftId);
  if (!draft) return undefined;
  const overlay: Record<string, string> = {};
  for (const f of draft.files) overlay[f.relPath] = f.patchedText;
  return { projectId: draft.projectId, overlay };
}

// ---------------------------------------------------------------- createDraft

export async function createDraft(
  projectId: string,
  expectedRevision: string,
  operations: readonly PatchOperation[],
): Promise<DraftResult> {
  evictExpired();

  if (operations.length === 0) {
    return { ok: false, error: { kind: 'invalid-operation', message: 'operations が空' } };
  }

  invalidateProject(projectId);
  const opened = await openProject(projectId);
  if (!opened) return { ok: false, error: { kind: 'not-found', projectId } };
  if (opened.revision !== expectedRevision) {
    return { ok: false, error: { kind: 'revision-conflict', expected: expectedRevision, actual: opened.revision } };
  }

  const overridesRel = lastOverridesPath(opened);
  const layoutRel = layoutJsonPath(opened);
  const styleRel = stylesheetPath(opened);

  // Operation をファイル種別ごとに振り分ける。move/resize は layout.json があれば
  // そちらへ、無ければ (v1 project) 従来どおり override の layoutConstraints へ。
  // add/update/remove_constraint は type を問わず override の layoutConstraints へ書く
  // (v2 でも drawing.overrides ファイルは併用できるため、v1/v2 共通の経路)。
  const circuitOps: PatchOperation[] = [];
  const layoutOps: Extract<PatchOperation, { op: 'move_entity' | 'resize_entity' | 'update_net_route' }>[] = [];
  const styleOps: (Extract<PatchOperation, { op: 'update_style' }> | Extract<PatchOperation, { op: 'remove_style' }>)[] =
    [];
  const constraintOps: Extract<
    PatchOperation,
    { op: 'add_constraint' | 'update_constraint' | 'remove_constraint' }
  >[] = [];

  for (const op of operations) {
    if (op.op === 'resize_entity') {
      // 標準回路 Symbol は固定サイズ。GUI (Canvas/Inspector/Ribbon) と同じ判定
      // (isResizableSymbolType) を通し、MCP 経由だけリサイズできてしまう抜け道を
      // 塞ぐ (Codexレビュー P0-4)。
      const entity = getEntity(opened, op.entityId);
      if (!entity) return { ok: false, error: { kind: 'unknown-entity', entityId: op.entityId } };
      if (!isResizableSymbolType(entity.type, entity.variant)) {
        return {
          ok: false,
          error: {
            kind: 'invalid-operation',
            message: `Entity "${op.entityId}" (type=${entity.type}${entity.variant ? `, variant=${entity.variant}` : ''}) は固定サイズの標準回路 Symbol であり、resize_entity の対象にできない (Module のみリサイズ可能)`,
          },
        };
      }
    }
    if (op.op === 'update_style' || op.op === 'remove_style') {
      styleOps.push(op);
    } else if (op.op === 'add_constraint' || op.op === 'update_constraint' || op.op === 'remove_constraint') {
      constraintOps.push(op);
    } else if ((op.op === 'move_entity' || op.op === 'resize_entity' || op.op === 'update_net_route') && layoutRel) {
      layoutOps.push(op);
    } else if (op.op === 'update_net_route') {
      // layoutRel が無い (v1 project、または layout.json 未設定の v2) — Route/Via/bend point の
      // 直接編集には layout.json (nets[name].waypoints) が必須。route-via 制約 (@constraint) は
      // まだこの経路では代替しない (Deferred として明示。invalid-operation で拒否する)
      return { ok: false, error: { kind: 'invalid-operation', message: 'update_net_route には layout.json (project.json の layout フィールド) が必要' } };
    } else {
      circuitOps.push(op);
    }
  }

  if (styleOps.length > 0 && !styleRel) {
    return {
      ok: false,
      error: { kind: 'invalid-operation', message: 'このプロジェクトには stylesheet (diagram.css) が設定されていない' },
    };
  }

  const files: FileTarget[] = [];

  if (circuitOps.length > 0 || constraintOps.length > 0) {
    if (!overridesRel) return { ok: false, error: { kind: 'no-overrides-file' } };
    const overridesAbs = path.join(REPO_ROOT, overridesRel);
    const baseText = await readFile(overridesAbs, 'utf-8').catch(() => '{}');
    let workingJson = JSON.parse(baseText) as UserOverridesJson;

    if (circuitOps.length > 0) {
      const built = await buildCircuitPatch(opened, circuitOps);
      if (!built.ok) return { ok: false, error: built.error };
      workingJson = applyOverridesPatch(workingJson, built.patch);
    }

    for (const op of constraintOps) {
      if (op.op === 'add_constraint') {
        workingJson = upsertConstraint(workingJson, op.constraint);
      } else if (op.op === 'update_constraint') {
        const current = workingJson.drawing?.layoutConstraints?.find((c) => c.id === op.constraintId);
        if (!current) {
          return {
            ok: false,
            error: { kind: 'invalid-operation', message: `constraint "${op.constraintId}" が override 層に見つからない (add_constraint で作った、あるいは元々 override 層にあるものだけ update できる)` },
          };
        }
        workingJson = upsertConstraint(workingJson, { ...current, ...op.patch, id: op.constraintId } as ConstraintJson);
      } else {
        workingJson = removeConstraint(workingJson, op.constraintId);
      }
    }

    files.push({
      relPath: overridesRel,
      kind: 'overrides',
      baseText,
      patchedText: `${JSON.stringify(workingJson, null, 2)}\n`,
    });
  }

  if (layoutOps.length > 0) {
    for (const op of layoutOps) {
      if (op.op === 'update_net_route') {
        const mod = opened.loaded.model.modules.get(op.moduleName);
        if (!mod) return { ok: false, error: { kind: 'unknown-module', moduleName: op.moduleName } };
        if (!mod.nets.some((n) => n.name === op.netName)) {
          return {
            ok: false,
            error: { kind: 'invalid-operation', message: `Net "${op.netName}" が Module "${op.moduleName}" に見つからない` },
          };
        }
        continue;
      }
      const entity = getEntity(opened, op.entityId);
      if (!entity) return { ok: false, error: { kind: 'unknown-entity', entityId: op.entityId } };
    }
    const layoutAbs = path.join(REPO_ROOT, layoutRel!);
    const baseText = await readFile(layoutAbs, 'utf-8').catch(() => '{}');
    const baseJson = JSON.parse(baseText) as Record<string, unknown>;
    files.push({
      relPath: layoutRel!,
      kind: 'layout',
      baseText,
      patchedText: `${JSON.stringify(applyLayoutOps(baseJson, layoutOps), null, 2)}\n`,
    });
  }

  if (styleOps.length > 0) {
    const styleAbs = path.join(REPO_ROOT, styleRel!);
    const baseText = await readFile(styleAbs, 'utf-8').catch(() => '');
    const applied = applyStyleOps(baseText, styleOps);
    if (!applied.ok) return { ok: false, error: applied.error };
    files.push({ relPath: styleRel!, kind: 'style', baseText, patchedText: applied.text });
  }

  if (files.length === 0) {
    return { ok: false, error: { kind: 'invalid-operation', message: '有効な operation が無かった' } };
  }

  const patchedReader: FileReader = async (p) => {
    const f = files.find((x) => x.relPath === p);
    if (f) return f.patchedText;
    return readFile(path.join(REPO_ROOT, p), 'utf-8');
  };
  const patchedLoaded = await loadProject(opened.info.projectPath, patchedReader);

  const diff = computeStructuredDiff(opened.loaded, patchedLoaded);
  diff.affectedFiles = files.map((f) => f.relPath);
  diff.layoutChanges = computeLayoutChanges(files.find((f) => f.kind === 'layout'), layoutOps);
  diff.styleChanges = computeStyleChanges(files.find((f) => f.kind === 'style'), styleOps);

  const draftId = randomUUID();
  drafts.set(draftId, {
    projectId,
    baseRevision: expectedRevision,
    files,
    operations: [...operations],
    diff,
    createdAt: Date.now(),
  });

  return {
    ok: true,
    draft: { draftId, projectId, baseRevision: expectedRevision, operations: [...operations], diff },
  };
}

/** Circuit-domain Operation 群を1つの override patch (mergeDeep でそのまま当てられる形) へ組み立てる。 */
async function buildCircuitPatch(
  opened: OpenedProject,
  operations: readonly PatchOperation[],
): Promise<{ ok: true; patch: Record<string, unknown> } | { ok: false; error: DraftError }> {
  const byModule = new Map<string, { ports: Record<string, unknown>[]; symbols: Record<string, unknown>[]; nets: Record<string, unknown>[] }>();
  const bucket = (m: string) => {
    let b = byModule.get(m);
    if (!b) {
      b = { ports: [], symbols: [], nets: [] };
      byModule.set(m, b);
    }
    return b;
  };

  let workingOverrides: UserOverridesJson = { drawing: {} };
  // add_entity 内で同じ Draft 内の重複追加も検出できるよう、同一 Draft で
  // 追加された id をここへ積んでいく (Core の keyed merge に委ねると黙って上書きになるため)
  const addedInThisDraft = new Set<string>();

  for (const op of operations) {
    switch (op.op) {
      case 'update_entity': {
        const entity = getEntity(opened, op.entityId);
        if (!entity) return { ok: false, error: { kind: 'unknown-entity', entityId: op.entityId } };
        bucket(entity.moduleName).symbols.push({ id: op.entityId, properties: op.properties });
        break;
      }
      case 'remove_entity': {
        const entity = getEntity(opened, op.entityId);
        if (!entity) return { ok: false, error: { kind: 'unknown-entity', entityId: op.entityId } };
        bucket(entity.moduleName).symbols.push({ id: op.entityId, $delete: true });
        break;
      }
      case 'add_entity': {
        if (!opened.loaded.model.modules.has(op.moduleName)) {
          return { ok: false, error: { kind: 'unknown-module', moduleName: op.moduleName } };
        }
        const { id, type, variant, instanceName, properties, ...rest } = op.entity;
        if (!id || !type || !instanceName) {
          return { ok: false, error: { kind: 'invalid-operation', message: 'add_entity には id/type/instanceName が必須' } };
        }
        if (getEntity(opened, id) || addedInThisDraft.has(id)) {
          return { ok: false, error: { kind: 'duplicate-entity', entityId: id } };
        }
        addedInThisDraft.add(id);
        bucket(op.moduleName).symbols.push({
          id,
          type,
          ...(variant !== undefined ? { variant } : {}),
          instanceName,
          properties: properties ?? {},
          ...rest,
        });
        break;
      }
      case 'add_port': {
        if (!opened.loaded.model.modules.has(op.moduleName)) {
          return { ok: false, error: { kind: 'unknown-module', moduleName: op.moduleName } };
        }
        bucket(op.moduleName).ports.push({ ...op.port });
        break;
      }
      case 'update_port': {
        bucket(op.moduleName).ports.push({ name: op.portName, ...op.patch });
        break;
      }
      case 'remove_port': {
        bucket(op.moduleName).ports.push({ name: op.portName, $delete: true });
        break;
      }
      case 'add_net': {
        if (!opened.loaded.model.modules.has(op.moduleName)) {
          return { ok: false, error: { kind: 'unknown-module', moduleName: op.moduleName } };
        }
        bucket(op.moduleName).nets.push({ ...op.net });
        break;
      }
      case 'update_net': {
        bucket(op.moduleName).nets.push({ name: op.netName, ...op.patch });
        break;
      }
      case 'remove_net': {
        bucket(op.moduleName).nets.push({ name: op.netName, $delete: true });
        break;
      }
      case 'add_junction': {
        if (!opened.loaded.model.modules.has(op.moduleName)) {
          return { ok: false, error: { kind: 'unknown-module', moduleName: op.moduleName } };
        }
        bucket(op.moduleName).nets.push({ name: op.netName, junctions: [{ ...op.junction }] });
        break;
      }
      case 'update_junction': {
        bucket(op.moduleName).nets.push({ name: op.netName, junctions: [{ id: op.junctionId, ...op.patch }] });
        break;
      }
      case 'remove_junction': {
        bucket(op.moduleName).nets.push({ name: op.netName, junctions: [{ id: op.junctionId, $delete: true }] });
        break;
      }
      case 'move_entity': {
        // layout.json が無い (v1) project のときだけここへ来る
        const entity = getEntity(opened, op.entityId);
        if (!entity) return { ok: false, error: { kind: 'unknown-entity', entityId: op.entityId } };
        workingOverrides = upsertConstraint(workingOverrides, positionConstraint(op.entityId, op.x, op.y));
        break;
      }
      case 'resize_entity': {
        const entity = getEntity(opened, op.entityId);
        if (!entity) return { ok: false, error: { kind: 'unknown-entity', entityId: op.entityId } };
        workingOverrides = upsertConstraint(workingOverrides, sizeConstraint(op.entityId, op.width, op.height));
        break;
      }
      case 'update_style':
      case 'remove_style':
        // ここには来ない (createDraft で styleOps へ振り分け済み)
        break;
    }
  }

  const moduleDefinitions = [...byModule.entries()]
    .map(([moduleName, b]) => {
      const entry: Record<string, unknown> = { moduleName };
      if (b.ports.length > 0) entry.ports = b.ports;
      if (b.symbols.length > 0) entry.symbols = b.symbols;
      if (b.nets.length > 0) entry.nets = b.nets;
      return entry;
    })
    .filter((e) => Object.keys(e).length > 1);

  const patch: Record<string, unknown> = {};
  if (moduleDefinitions.length > 0) patch.circuit = { moduleDefinitions };
  if (workingOverrides.drawing && Object.keys(workingOverrides.drawing).length > 0) {
    patch.drawing = workingOverrides.drawing;
  }

  return { ok: true, patch };
}

/** `layout.json` の `symbols[entityId].position/size` へ move/resize を適用する。 */
/**
 * `updateLayout`/`updateStyle` (`src/core/document/styleMutation.ts`) の薄いラッパー。
 * ロジック本体は GUI (Style Inspector / Canvas drag・resize) と共有しており、
 * ここで独自の CSS/Layout 書き換えを再実装しない (Phase 11 §11.3)。
 */
function applyLayoutOps(
  base: Record<string, unknown>,
  ops: readonly Extract<PatchOperation, { op: 'move_entity' | 'resize_entity' | 'update_net_route' }>[],
): Record<string, unknown> {
  return updateLayout(
    base,
    ops.map((op) => {
      if (op.op === 'move_entity') return { op: 'move', entityId: op.entityId, x: op.x, y: op.y };
      if (op.op === 'resize_entity') return { op: 'resize', entityId: op.entityId, width: op.width, height: op.height };
      return { op: 'set-net-waypoints', netName: op.netName, waypoints: op.waypoints };
    }),
  );
}

function applyStyleOps(
  baseText: string,
  ops: readonly (Extract<PatchOperation, { op: 'update_style' }> | Extract<PatchOperation, { op: 'remove_style' }>)[],
): { ok: true; text: string } | { ok: false; error: DraftError } {
  const styleUpdateOps = ops.map((op) => {
    if (op.op === 'remove_style') {
      return { op: 'remove-rule', selector: op.selector } as const;
    }
    return { selector: op.selector, declarations: op.declarations };
  });
  const result = updateStyle(baseText, styleUpdateOps);
  if (!result.ok) return { ok: false, error: { kind: 'invalid-operation', message: result.error.message } };
  return result;
}

function parseSelectorOnly(selectorText: string): CompiledSelector | undefined {
  const sheet = parseStylesheet(`${selectorText} {}`);
  return sheet.rules[0]?.selector;
}

function computeLayoutChanges(
  file: FileTarget | undefined,
  ops: readonly Extract<PatchOperation, { op: 'move_entity' | 'resize_entity' | 'update_net_route' }>[],
): LayoutChangeEntry[] {
  if (!file || ops.length === 0) return [];
  const base = safeParse(file.baseText);
  const baseSymbols = isPlainObject(base['symbols']) ? (base['symbols'] as Record<string, unknown>) : {};
  const baseNets = isPlainObject(base['nets']) ? (base['nets'] as Record<string, unknown>) : {};

  return ops.map((op) => {
    if (op.op === 'update_net_route') {
      const existing = isPlainObject(baseNets[op.netName]) ? (baseNets[op.netName] as Record<string, unknown>) : {};
      return { entityId: op.netName, field: 'route', before: existing['waypoints'], after: op.waypoints };
    }
    const existing = isPlainObject(baseSymbols[op.entityId]) ? (baseSymbols[op.entityId] as Record<string, unknown>) : {};
    if (op.op === 'move_entity') {
      return { entityId: op.entityId, field: 'position', before: existing['position'], after: { x: op.x, y: op.y } };
    }
    return { entityId: op.entityId, field: 'size', before: existing['size'], after: { width: op.width, height: op.height } };
  });
}

function computeStyleChanges(
  file: FileTarget | undefined,
  ops: readonly (Extract<PatchOperation, { op: 'update_style' }> | Extract<PatchOperation, { op: 'remove_style' }>)[],
): StyleChangeEntry[] {
  if (!file || ops.length === 0) return [];
  const baseSheet = parseStylesheet(file.baseText);
  const out: StyleChangeEntry[] = [];
  for (const op of ops) {
    if (op.op === 'remove_style') {
      // Rule 削除: 全 declaration を before → null として記録
      const rule = baseSheet.rules.find((r) => r.selector.raw === op.selector);
      if (rule) {
        for (const decl of rule.declarations) {
          out.push({ selector: op.selector, property: decl.property, before: decl.value, after: null });
        }
      }
      continue;
    }
    // update_style
    const rule = baseSheet.rules.find((r) => r.selector.raw === op.selector);
    for (const [property, value] of Object.entries(op.declarations)) {
      const before = rule?.declarations.find((d) => d.property === property)?.value;
      out.push({ selector: op.selector, property, before, after: value });
    }
  }
  return out;
}

/**
 * `built.patch` (buildPatch の出力) を override ファイルの現在の内容へ重ねて、
 * 書き込む JSON を作る。
 *
 * Core の `mergeDeep` を素朴に使わない理由: `mergeDeep` の `clone()` フォールバックは
 * 「マージ対象の base が存在しない (=undefined)」場合に `$delete` マーカーを黙って
 * 落とす (§3.1 の意味論では「削除対象が無ければ何もしない」で正しい)。しかし
 * override ファイルは新規または symbols 配列が未着手のことが多く、そのケースに
 * ここで `mergeDeep` を通すと `$delete` マーカーがファイルへ書き込まれる前に
 * 消えてしまい、後段 (`resolveDocument` が circuit.json と本当にマージする段階) で
 * 削除が effect を持たなくなる。実際にこの不具合を作り込んで
 * `remove_entity`/`remove_net`/`remove_port` が一切効かないことを発見した
 * (テストで検出・修正)。ここでは `$delete` マーカーを「まだ解釈せず、ファイルへ
 * 書き込む生データ」として扱う専用の keyed upsert を使う。
 */
function applyOverridesPatch(baseJson: UserOverridesJson, patch: Record<string, unknown>): UserOverridesJson {
  let out: UserOverridesJson = { ...baseJson };

  const patchCircuit = patch['circuit'] as { moduleDefinitions?: Record<string, unknown>[] } | undefined;
  if (patchCircuit?.moduleDefinitions) {
    const existingCircuit = (out.circuit ?? {}) as Record<string, unknown>;
    const existingDefs = asRecordArray(existingCircuit['moduleDefinitions']);
    const byName = new Map(existingDefs.map((d) => [String(d['moduleName']), { ...d }]));

    for (const patchDef of patchCircuit.moduleDefinitions) {
      const moduleName = String(patchDef['moduleName']);
      const existing = byName.get(moduleName) ?? { moduleName };
      const merged: Record<string, unknown> = { ...existing };
      if (Array.isArray(patchDef['ports'])) {
        merged.ports = upsertKeyedPreservingDelete(existing['ports'], patchDef['ports'] as Record<string, unknown>[], 'name');
      }
      if (Array.isArray(patchDef['symbols'])) {
        merged.symbols = upsertKeyedPreservingDelete(existing['symbols'], patchDef['symbols'] as Record<string, unknown>[], 'id');
      }
      if (Array.isArray(patchDef['nets'])) {
        merged.nets = upsertKeyedPreservingDelete(existing['nets'], patchDef['nets'] as Record<string, unknown>[], 'name');
      }
      byName.set(moduleName, merged);
    }

    out = { ...out, circuit: { ...existingCircuit, moduleDefinitions: [...byName.values()] } as UserOverridesJson['circuit'] };
  }

  const patchDrawing = patch['drawing'] as { layoutConstraints?: Record<string, unknown>[] } | undefined;
  if (patchDrawing?.layoutConstraints) {
    const existingDrawing = (out.drawing ?? {}) as Record<string, unknown>;
    const mergedConstraints = upsertKeyedPreservingDelete(
      existingDrawing['layoutConstraints'],
      patchDrawing.layoutConstraints,
      'id',
    );
    out = { ...out, drawing: { ...existingDrawing, layoutConstraints: mergedConstraints } as UserOverridesJson['drawing'] };
  }

  return out;
}

/**
 * 1つのキー付き配列 (ports/symbols/nets/layoutConstraints) へ Patch 項目を反映する。
 * `$delete: true` の項目は「解釈せずそのまま残す/追加する」(実際の削除は
 * `resolveDocument` が circuit.json と混ぜるときに Core の `mergeKeyed` が行う)。
 * それ以外は既存項目と浅くマージし、`properties` だけ1段深くマージする。
 */
function upsertKeyedPreservingDelete(
  base: unknown,
  patchItems: readonly Record<string, unknown>[],
  key: string,
): Record<string, unknown>[] {
  const out = asRecordArray(base).map((x) => ({ ...x }));
  for (const item of patchItems) {
    const k = item[key];
    const idx = out.findIndex((x) => x[key] === k);

    if (item['$delete'] === true) {
      if (idx >= 0) out[idx] = item;
      else out.push(item);
      continue;
    }

    if (idx >= 0) {
      const existing = out[idx]!;
      const merged: Record<string, unknown> = { ...existing, ...item };
      if (isPlainObject(item['properties']) && isPlainObject(existing['properties'])) {
        merged.properties = { ...(existing['properties'] as object), ...(item['properties'] as object) };
      }
      out[idx] = merged;
    } else {
      out.push(item);
    }
  }
  return out;
}

function deepEqualJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asRecordArray(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
}

// ---------------------------------------------------------------- Structured diff

function countProblems(issues: IssueCollector): ProblemCounts {
  return {
    errors: issues.bySeverity('error').length,
    warnings: issues.bySeverity('warning').length,
    info: issues.bySeverity('info').length,
  };
}

function issueKey(i: Issue): string {
  return `${i.code}:${i.entityId ?? ''}:${i.message}`;
}

function computeStructuredDiff(before: LoadedProject, after: LoadedProject): StructuredDiff {
  const addedEntities: EntityDiffEntry[] = [];
  const removedEntities: EntityDiffEntry[] = [];
  const modifiedEntities: EntityDiffEntry[] = [];
  const addedNets: NetDiffEntry[] = [];
  const removedNets: NetDiffEntry[] = [];
  const modifiedNets: NetDiffEntry[] = [];
  const addedPorts: PortDiffEntry[] = [];
  const removedPorts: PortDiffEntry[] = [];
  const modifiedPorts: PortDiffEntry[] = [];

  const moduleNames = new Set([...before.model.modules.keys(), ...after.model.modules.keys()]);
  for (const moduleName of moduleNames) {
    const beforeModule = before.model.modules.get(moduleName);
    const afterModule = after.model.modules.get(moduleName);

    const beforeSymbols = new Map((beforeModule?.symbols ?? []).map((s) => [s.id, s]));
    const afterSymbols = new Map((afterModule?.symbols ?? []).map((s) => [s.id, s]));
    for (const [id, sym] of afterSymbols) {
      if (!beforeSymbols.has(id)) {
        addedEntities.push({ id, moduleName, instanceName: sym.instanceName, type: sym.type });
      }
    }
    for (const [id, sym] of beforeSymbols) {
      if (!afterSymbols.has(id)) {
        removedEntities.push({ id, moduleName, instanceName: sym.instanceName, type: sym.type });
      }
    }
    for (const [id, afterSym] of afterSymbols) {
      const beforeSym = beforeSymbols.get(id);
      if (!beforeSym) continue;
      const changes = entityPropertyChanges(
        beforeSym.properties as Record<string, unknown>,
        afterSym.properties as Record<string, unknown>,
      );
      if (changes.length > 0) {
        modifiedEntities.push({
          id,
          moduleName,
          instanceName: afterSym.instanceName,
          type: afterSym.type,
          changedProperties: changes.map((c) => c.propertyPath.replace(/^properties\./, '')),
          changes,
        });
      }
    }

    const beforeNets = new Map((beforeModule?.nets ?? []).map((n) => [n.name, n]));
    const afterNets = new Map((afterModule?.nets ?? []).map((n) => [n.name, n]));
    for (const name of afterNets.keys()) {
      if (!beforeNets.has(name)) addedNets.push({ moduleName, name });
    }
    for (const name of beforeNets.keys()) {
      if (!afterNets.has(name)) removedNets.push({ moduleName, name });
    }
    for (const [name, afterNet] of afterNets) {
      const beforeNet = beforeNets.get(name);
      if (!beforeNet) continue;
      const beforeEndpoints = beforeNet.endpoints.map((e) => `${e.endpoint.instance}.${e.endpoint.port}`).sort();
      const afterEndpoints = afterNet.endpoints.map((e) => `${e.endpoint.instance}.${e.endpoint.port}`).sort();
      if (JSON.stringify(beforeEndpoints) !== JSON.stringify(afterEndpoints)) {
        modifiedNets.push({ moduleName, name, changedFields: ['endpoints'] });
      }
    }

    const beforePorts = new Map((beforeModule?.ports ?? []).map((p) => [p.name, p]));
    const afterPorts = new Map((afterModule?.ports ?? []).map((p) => [p.name, p]));
    for (const [name, port] of afterPorts) {
      if (!beforePorts.has(name)) addedPorts.push({ moduleName, name, direction: port.direction, width: port.width });
    }
    for (const [name, port] of beforePorts) {
      if (!afterPorts.has(name)) removedPorts.push({ moduleName, name, direction: port.direction, width: port.width });
    }
    for (const [name, afterPort] of afterPorts) {
      const beforePort = beforePorts.get(name);
      if (!beforePort) continue;
      const changes = portPropertyChanges(beforePort, afterPort);
      if (changes.length > 0) {
        modifiedPorts.push({ moduleName, name, direction: afterPort.direction, width: afterPort.width, changes });
      }
    }
  }

  const beforeKeys = new Set(before.issues.all().map(issueKey));
  const afterKeys = new Set(after.issues.all().map(issueKey));
  const newProblems = after.issues.all().filter((i) => !beforeKeys.has(issueKey(i))).map(toProblemRef);
  const resolvedProblems = before.issues.all().filter((i) => !afterKeys.has(issueKey(i))).map(toProblemRef);

  return {
    addedEntities,
    removedEntities,
    modifiedEntities,
    addedNets,
    removedNets,
    modifiedNets,
    addedPorts,
    removedPorts,
    modifiedPorts,
    // createDraft がファイル一覧確定後に埋める (この関数は意味モデルの Before/After しか見ない)
    layoutChanges: [],
    styleChanges: [],
    affectedFiles: [],
    problemsBefore: countProblems(before.issues),
    problemsAfter: countProblems(after.issues),
    newProblems,
    resolvedProblems,
  };
}

function toProblemRef(i: Issue): ProblemRef {
  return { severity: i.severity, code: i.code, message: i.message };
}

/** Entity.properties の property 単位 before/after (`properties.` プレフィックス付き propertyPath)。 */
function entityPropertyChanges(
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown> | undefined,
): PropertyChange[] {
  const b = before ?? {};
  const a = after ?? {};
  const keys = new Set([...Object.keys(b), ...Object.keys(a)]);
  const out: PropertyChange[] = [];
  for (const k of keys) {
    if (JSON.stringify(b[k]) !== JSON.stringify(a[k])) out.push({ propertyPath: `properties.${k}`, before: b[k], after: a[k] });
  }
  return out;
}

/** get_element_at 等の LLM 連携で意味のある Port 属性だけを比較する (`source` は内部情報なので除外)。 */
const PORT_DIFF_FIELDS = ['direction', 'width', 'role', 'side', 'displayName', 'activeLevel', 'order'] as const;

function portPropertyChanges(before: PortModel, after: PortModel): PropertyChange[] {
  const out: PropertyChange[] = [];
  for (const field of PORT_DIFF_FIELDS) {
    const b = before[field];
    const a = after[field];
    if (JSON.stringify(b) !== JSON.stringify(a)) out.push({ propertyPath: field, before: b, after: a });
  }
  return out;
}

// ---------------------------------------------------------------- previewDraft

export function previewDraft(draftId: string): PreviewResult {
  evictExpired();
  const rec = drafts.get(draftId);
  if (!rec) return { ok: false, error: { kind: 'draft-not-found', draftId } };
  return {
    ok: true,
    draft: { draftId, projectId: rec.projectId, baseRevision: rec.baseRevision, operations: rec.operations, diff: rec.diff },
    stale: false,
  };
}

// ---------------------------------------------------------------- commitDraft

export async function commitDraft(draftId: string, expectedRevision: string): Promise<CommitResult> {
  const rec = drafts.get(draftId);
  if (!rec) return { ok: false, error: { kind: 'draft-not-found', draftId } };
  if (Date.now() - rec.createdAt > DRAFT_TTL_MS) {
    drafts.delete(draftId);
    return { ok: false, error: { kind: 'draft-expired', draftId } };
  }
  if (expectedRevision !== rec.baseRevision) {
    return { ok: false, error: { kind: 'revision-conflict', expected: expectedRevision, actual: rec.baseRevision } };
  }

  // 対象ファイルすべてについて Base/Current を突き合わせる。1ファイルでも Conflict が
  // 出たら、他のファイルが競合していなくても Commit 全体を拒否する (部分書き込みしない)。
  const allConflicts: PatchConflict[] = [];
  const finalWrites: FileWrite[] = [];
  let threeWayMerged = false;

  for (const f of rec.files) {
    const abs = path.join(REPO_ROOT, f.relPath);
    const currentText = await readFile(abs, 'utf-8').catch(() => f.baseText);

    if (currentText === f.baseText) {
      finalWrites.push({ relPath: f.relPath, text: f.patchedText });
      continue;
    }

    threeWayMerged = true;
    const merge =
      f.kind === 'overrides'
        ? threeWayMergeOverrides(f.baseText, f.patchedText, currentText)
        : f.kind === 'layout'
          ? threeWayMergeLayoutJson(f.baseText, f.patchedText, currentText)
          : threeWayMergeStyle(f.baseText, currentText, styleOpsOf(rec.operations));

    if (!merge.ok) {
      allConflicts.push(...merge.conflicts);
      continue;
    }
    finalWrites.push({ relPath: f.relPath, text: merge.mergedText });
  }

  if (allConflicts.length > 0) {
    return { ok: false, error: { kind: 'commit-conflict', conflicts: allConflicts } };
  }

  const result = await writeAtomic(finalWrites);
  if (!result.ok) {
    return { ok: false, error: { kind: 'write-failed', message: result.message } };
  }

  invalidateProject(rec.projectId);
  drafts.delete(draftId);

  const updated = await openProject(rec.projectId);
  return { ok: true, projectId: rec.projectId, newRevision: updated?.revision ?? 'unknown', threeWayMerged };
}

function styleOpsOf(
  operations: readonly PatchOperation[],
): (Extract<PatchOperation, { op: 'update_style' }> | Extract<PatchOperation, { op: 'remove_style' }>)[] {
  return operations.filter(
    (o): o is Extract<PatchOperation, { op: 'update_style' }> | Extract<PatchOperation, { op: 'remove_style' }> =>
      o.op === 'update_style' || o.op === 'remove_style',
  );
}

/**
 * `layout.json` の Base/Proposed/Current を `symbols` (Stable ID キー) 単位で 3-way merge する。
 * 各 Entity の `position`/`size` は 1個の property として比較する (`properties` と同じ粒度)。
 */
function threeWayMergeLayoutJson(
  baseText: string,
  proposedText: string,
  currentText: string,
): { ok: true; mergedText: string } | { ok: false; conflicts: PatchConflict[] } {
  const base = safeParse(baseText);
  const proposed = safeParse(proposedText);
  const current = safeParse(currentText);

  const baseSymbols = isPlainObject(base['symbols']) ? (base['symbols'] as Record<string, unknown>) : {};
  const proposedSymbols = isPlainObject(proposed['symbols']) ? (proposed['symbols'] as Record<string, unknown>) : {};
  const currentSymbols = isPlainObject(current['symbols']) ? (current['symbols'] as Record<string, unknown>) : {};

  const ids = new Set([...Object.keys(baseSymbols), ...Object.keys(proposedSymbols), ...Object.keys(currentSymbols)]);
  const conflicts: PatchConflict[] = [];
  const mergedSymbols: Record<string, unknown> = {};

  for (const id of ids) {
    const nested = reconcileNestedObjectConflict(baseSymbols[id], proposedSymbols[id], currentSymbols[id]);
    for (const c of nested.conflicts) {
      conflicts.push({
        entityId: `$layout.${id}`,
        propertyPath: c.key,
        baseValue: c.base,
        currentValue: c.external,
        proposedValue: c.local,
        conflictType: 'both-modified',
      });
    }
    if (Object.keys(nested.merged).length > 0) mergedSymbols[id] = nested.merged;
  }

  if (conflicts.length > 0) return { ok: false, conflicts };

  const merged = { ...current, symbols: mergedSymbols };
  return { ok: true, mergedText: `${JSON.stringify(merged, null, 2)}\n` };
}

/**
 * `diagram.css` の Base/Current を、この Draft が実際に触った Selector×Property 単位で
 * 突き合わせる (Rule 全体や CSS ファイル全体を丸ごと diff しない、指示の「テキスト全体の
 * 置換にしない」を text-based ファイルでも守るための最小限の粒度)。競合が無ければ、
 * Draft の Style Operation を Current の内容へ再適用したものを Merge 結果とする
 * (Current 側の別 Selector への変更は保持される)。
 */
function threeWayMergeStyle(
  baseText: string,
  currentText: string,
  styleOps: readonly (Extract<PatchOperation, { op: 'update_style' }> | Extract<PatchOperation, { op: 'remove_style' }>)[],
): { ok: true; mergedText: string } | { ok: false; conflicts: PatchConflict[] } {
  const baseSheet = parseStylesheet(baseText);
  const currentSheet = parseStylesheet(currentText);
  const conflicts: PatchConflict[] = [];

  for (const op of styleOps) {
    const b = baseSheet.rules.find((r) => r.selector.raw === op.selector);
    const c = currentSheet.rules.find((r) => r.selector.raw === op.selector);

    if (op.op === 'remove_style') {
      // Rule 削除の場合: current で rule が存在し、変更されていたら競合
      if (c && b) {
        // Base にあって Current でも同じなら OK (単純削除)
        // Base にあって Current で変更されていたら競合
        if (JSON.stringify(b.declarations) !== JSON.stringify(c.declarations)) {
          conflicts.push({
            entityId: `$style.${op.selector}`,
            propertyPath: '*',
            baseValue: JSON.stringify(b.declarations),
            currentValue: JSON.stringify(c.declarations),
            proposedValue: null,
            conflictType: 'delete-vs-update',
          });
        }
      }
      continue;
    }

    // update_style
    for (const property of Object.keys(op.declarations)) {
      const baseValue = b?.declarations.find((d) => d.property === property)?.value;
      const currentValue = c?.declarations.find((d) => d.property === property)?.value;
      if (baseValue !== currentValue) {
        conflicts.push({
          entityId: `$style.${op.selector}`,
          propertyPath: property,
          baseValue,
          currentValue,
          proposedValue: op.declarations[property],
          conflictType: 'both-modified',
        });
      }
    }
  }

  if (conflicts.length > 0) return { ok: false, conflicts };

  const applied = applyStyleOps(currentText, styleOps);
  if (!applied.ok) {
    // ここに来るのは selector 構文が createDraft 時点の検証をすり抜けた場合のみ (通常起きない)
    return {
      ok: false,
      conflicts: [
        {
          entityId: '$style',
          propertyPath: '*',
          baseValue: undefined,
          currentValue: undefined,
          proposedValue: undefined,
          conflictType: 'both-modified',
        },
      ],
    };
  }
  return { ok: true, mergedText: applied.text };
}

/**
 * `user-overrides.json` の Base/Proposed/Current テキストを Stable ID 単位で 3-way merge する。
 * 対象は `circuit.moduleDefinitions[].{ports,symbols,nets}` と `drawing.layoutConstraints`
 * (`DEFAULT_ARRAY_KEYS` と同じキー付け)。競合しない変更は自動統合し、同一 Entity の
 * 同一 Property を両方が変更していた場合だけ Conflict として拒否する。
 */
function threeWayMergeOverrides(
  baseText: string,
  proposedText: string,
  currentText: string,
): { ok: true; mergedText: string } | { ok: false; conflicts: PatchConflict[] } {
  const base = safeParse(baseText);
  const proposed = safeParse(proposedText);
  const current = safeParse(currentText);

  const conflicts: PatchConflict[] = [];

  const moduleNames = new Set<string>([
    ...modDefs(base).map((m) => String(m.moduleName)),
    ...modDefs(proposed).map((m) => String(m.moduleName)),
    ...modDefs(current).map((m) => String(m.moduleName)),
  ]);

  const mergedModuleDefs: Record<string, unknown>[] = [];
  for (const moduleName of moduleNames) {
    const b = findModDef(base, moduleName);
    const p = findModDef(proposed, moduleName);
    const c = findModDef(current, moduleName);

    const ports = mergeArraysThreeWay(b?.['ports'], p?.['ports'], c?.['ports'], 'name', moduleName, conflicts);
    const symbols = mergeArraysThreeWay(b?.['symbols'], p?.['symbols'], c?.['symbols'], 'id', moduleName, conflicts);
    const nets = mergeArraysThreeWay(b?.['nets'], p?.['nets'], c?.['nets'], 'name', moduleName, conflicts);

    const entry: Record<string, unknown> = { moduleName };
    if (ports.length > 0) entry.ports = ports;
    if (symbols.length > 0) entry.symbols = symbols;
    if (nets.length > 0) entry.nets = nets;
    if (Object.keys(entry).length > 1) mergedModuleDefs.push(entry);
  }

  const baseConstraints = (base['drawing'] as Record<string, unknown> | undefined)?.['layoutConstraints'];
  const proposedConstraints = (proposed['drawing'] as Record<string, unknown> | undefined)?.['layoutConstraints'];
  const currentConstraints = (current['drawing'] as Record<string, unknown> | undefined)?.['layoutConstraints'];
  const mergedConstraints = mergeArraysThreeWay(
    baseConstraints,
    proposedConstraints,
    currentConstraints,
    'id',
    '$drawing',
    conflicts,
  );

  if (conflicts.length > 0) return { ok: false, conflicts };

  const merged: Record<string, unknown> = { ...current };
  if (mergedModuleDefs.length > 0) {
    merged.circuit = { ...(current['circuit'] as object | undefined), moduleDefinitions: mergedModuleDefs };
  }
  if (mergedConstraints.length > 0) {
    merged.drawing = { ...(current['drawing'] as object | undefined), layoutConstraints: mergedConstraints };
  }

  return { ok: true, mergedText: `${JSON.stringify(merged, null, 2)}\n` };
}

function safeParse(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function modDefs(obj: Record<string, unknown>): Record<string, unknown>[] {
  const circuit = obj['circuit'] as Record<string, unknown> | undefined;
  const list = circuit?.['moduleDefinitions'];
  return Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
}

function findModDef(obj: Record<string, unknown>, moduleName: string): Record<string, unknown> | undefined {
  return modDefs(obj).find((m) => m['moduleName'] === moduleName);
}

/** 1つの配列 (ports/symbols/nets/layoutConstraints) を Stable ID 単位で 3-way merge する。 */
function mergeArraysThreeWay(
  base: unknown,
  local: unknown,
  external: unknown,
  key: 'id' | 'name',
  moduleName: string,
  outConflicts: PatchConflict[],
): Record<string, unknown>[] {
  const b = asRecordArray(base);
  const l = asRecordArray(local);
  const e = asRecordArray(external);
  if (b.length === 0 && l.length === 0 && e.length === 0) return [];

  const keyOf = (item: Record<string, unknown>) => String(item[key] ?? '');
  const entityId = (id: string) => (moduleName === '$drawing' ? id : `${moduleName}.${id}`);

  // delete-vs-update: `threeWayMergeById` の汎用ロジック (mergeEntity) は $delete を
  // 「1個の property」としてしか見ないため、削除側が (たまたま) 他の property でも
  // "変更している" 扱いにならない限り、削除が黙って勝ってしまう (実際にこの挙動で
  // 削除がテストなしに通っていたことを、この Acceptance 拡張で発見した)。
  // ここで明示的に「片方が削除、もう片方が base に対して何かを変えている」ケースを
  // 検出し、Conflict として報告する (どちらかを機械的に勝たせない)。
  for (const k of new Set([...l.map(keyOf), ...e.map(keyOf)])) {
    const localItem = l.find((x) => keyOf(x) === k);
    const externalItem = e.find((x) => keyOf(x) === k);
    const baseItem = b.find((x) => keyOf(x) === k);
    const localDeleted = localItem?.['$delete'] === true;
    const externalDeleted = externalItem?.['$delete'] === true;

    if (localDeleted && externalItem && !externalDeleted && !deepEqualJson(externalItem, baseItem)) {
      outConflicts.push({
        entityId: entityId(k),
        propertyPath: '*',
        baseValue: baseItem,
        currentValue: externalItem,
        proposedValue: '$delete',
        conflictType: 'delete-vs-update',
      });
    } else if (externalDeleted && localItem && !localDeleted && !deepEqualJson(localItem, baseItem)) {
      outConflicts.push({
        entityId: entityId(k),
        propertyPath: '*',
        baseValue: baseItem,
        currentValue: '$delete',
        proposedValue: localItem,
        conflictType: 'delete-vs-update',
      });
    }
  }

  const result = threeWayMergeById(b, l, e, keyOf);

  for (const c of result.conflicts) {
    // `properties` は Symbol 固有フィールドを詰め込む単なる Object なので、`threeWayMergeById`
    // (トップレベルの key 単位でしか比較しない) はここを1個の property として扱ってしまい、
    // 「双方が properties 内の "別の" キーを変更しただけ」でも丸ごと衝突として報告する。
    // ここだけ1段掘り下げて、実際に同じキーを変更した場合だけ Conflict にする。
    if (c.property === 'properties') {
      const nested = reconcileNestedObjectConflict(c.base, c.local, c.external);
      if (nested.conflicts.length === 0) {
        const idx = result.merged.findIndex((m) => String(m[key]) === c.id);
        if (idx >= 0) result.merged[idx] = { ...result.merged[idx], properties: nested.merged };
        continue;
      }
      for (const nc of nested.conflicts) {
        outConflicts.push({
          entityId: entityId(c.id),
          propertyPath: `properties.${nc.key}`,
          baseValue: nc.base,
          currentValue: nc.external,
          proposedValue: nc.local,
          conflictType: 'both-modified',
        });
      }
      continue;
    }

    outConflicts.push({
      entityId: entityId(c.id),
      propertyPath: c.property,
      baseValue: c.base,
      currentValue: c.external,
      proposedValue: c.local,
      conflictType: 'both-modified',
    });
  }

  return result.merged;
}

/** `properties` オブジェクト同士を1段だけ 3-way merge する (キー単位)。 */
function reconcileNestedObjectConflict(
  base: unknown,
  local: unknown,
  external: unknown,
): { merged: Record<string, unknown>; conflicts: { key: string; base: unknown; local: unknown; external: unknown }[] } {
  const b = isPlainObject(base) ? base : {};
  const l = isPlainObject(local) ? local : {};
  const e = isPlainObject(external) ? external : {};
  const keys = new Set([...Object.keys(b), ...Object.keys(l), ...Object.keys(e)]);

  const merged: Record<string, unknown> = { ...e };
  const conflicts: { key: string; base: unknown; local: unknown; external: unknown }[] = [];

  for (const k of keys) {
    const bv = b[k];
    const lv = l[k];
    const ev = e[k];
    if (JSON.stringify(lv) === JSON.stringify(ev)) {
      merged[k] = lv;
      continue;
    }
    const localChanged = JSON.stringify(lv) !== JSON.stringify(bv);
    const externalChanged = JSON.stringify(ev) !== JSON.stringify(bv);
    if (localChanged && externalChanged) {
      conflicts.push({ key: k, base: bv, local: lv, external: ev });
    } else {
      merged[k] = externalChanged ? ev : lv;
    }
  }

  return { merged, conflicts };
}

// ---------------------------------------------------------------- atomic write

/**
 * 複数ファイルへの書き込みを "論理的に1 Transaction" として扱う (指示 §2)。
 * 書き込み前に対象ファイルの元内容をスナップショットし、1つでも書き込みに
 * 失敗したら、既に書いた分を元の内容へ戻す (ベストエフォートのロールバック。
 * ディスク I/O 自体が全滅した場合の保証まではしないが、アプリケーションロジック
 * 由来の失敗では disk 上の内容を変えないことを保証する)。
 */
async function writeAtomic(writes: readonly FileWrite[]): Promise<{ ok: true } | { ok: false; message: string }> {
  const snapshots: { abs: string; original: string | undefined }[] = [];
  try {
    for (const w of writes) {
      const abs = path.join(REPO_ROOT, w.relPath);
      const original = await readFile(abs, 'utf-8').catch(() => undefined);
      snapshots.push({ abs, original });
    }
    for (const w of writes) {
      const abs = path.join(REPO_ROOT, w.relPath);
      await writeFile(abs, w.text, 'utf-8');
    }
    return { ok: true };
  } catch (e) {
    for (const s of snapshots) {
      if (s.original !== undefined) await writeFile(s.abs, s.original, 'utf-8').catch(() => undefined);
    }
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

// ---------------------------------------------------------------- Conflict Resolution API (指示 §5)

/**
 * `commit-conflict` の各 Conflict に対する解決案。`propertyPath`/`entityId` は
 * `PatchConflict` が返したものをそのまま使う。`value` には Conflict の
 * `currentValue` (Current 採用) / `proposedValue` (Proposed 採用) / 任意の新しい値
 * のいずれかを呼び出し側が選んで渡す。
 */
export interface ConflictResolution {
  entityId: string;
  propertyPath: string;
  value: unknown;
}

export type ResolveConflictsResult = { ok: true; draft: DraftSummary } | { ok: false; error: DraftError };

/**
 * Draft の内容を解決案で書き換え、同じ draftId のまま Commit を再試行できるようにする。
 * Conflict が起きても Draft 自体は破棄されない (commitDraft は conflict では
 * `drafts.delete` しない) ので、これを呼んでからもう一度 `commitDraft` を呼べばよい。
 */
export async function resolveDraftConflicts(
  draftId: string,
  resolutions: readonly ConflictResolution[],
): Promise<ResolveConflictsResult> {
  const rec = drafts.get(draftId);
  if (!rec) return { ok: false, error: { kind: 'draft-not-found', draftId } };
  if (Date.now() - rec.createdAt > DRAFT_TTL_MS) {
    drafts.delete(draftId);
    return { ok: false, error: { kind: 'draft-expired', draftId } };
  }
  if (resolutions.length === 0) {
    return { ok: false, error: { kind: 'invalid-operation', message: 'resolutions が空' } };
  }

  for (const r of resolutions) {
    if (r.entityId.startsWith('$style.')) {
      const selector = r.entityId.slice('$style.'.length);
      const file = rec.files.find((f) => f.kind === 'style');
      if (!file) return { ok: false, error: { kind: 'invalid-operation', message: 'この Draft は style を対象にしていない' } };
      const sheet = parseStylesheet(file.patchedText);
      const rule = sheet.rules.find((rr) => rr.selector.raw === selector);
      if (rule) {
        const decl = rule.declarations.find((d) => d.property === r.propertyPath);
        if (decl) decl.value = String(r.value);
        else rule.declarations.push({ property: r.propertyPath, value: String(r.value), line: rule.line });
      } else {
        const parsedSelector = parseSelectorOnly(selector);
        if (!parsedSelector) {
          return { ok: false, error: { kind: 'invalid-operation', message: `不正な selector: "${selector}"` } };
        }
        const nextOrder = 1 + Math.max(0, ...sheet.rules.map((rr) => rr.order), ...sheet.atConstraints.map((c) => c.order));
        sheet.rules.push({
          selector: parsedSelector,
          declarations: [{ property: r.propertyPath, value: String(r.value), line: 0 }],
          line: 0,
          order: nextOrder,
        });
      }
      file.patchedText = serializeStylesheet(sheet);
      continue;
    }

    if (r.entityId.startsWith('$layout.')) {
      const id = r.entityId.slice('$layout.'.length);
      const file = rec.files.find((f) => f.kind === 'layout');
      if (!file) return { ok: false, error: { kind: 'invalid-operation', message: 'この Draft は layout を対象にしていない' } };
      const json = JSON.parse(file.patchedText) as Record<string, unknown>;
      const symbols = isPlainObject(json['symbols']) ? (json['symbols'] as Record<string, unknown>) : {};
      const entry = isPlainObject(symbols[id]) ? { ...(symbols[id] as Record<string, unknown>) } : {};
      setNestedPath(entry, r.propertyPath, r.value);
      symbols[id] = entry;
      json['symbols'] = symbols;
      file.patchedText = `${JSON.stringify(json, null, 2)}\n`;
      continue;
    }

    // それ以外は override (circuit ドメイン)。entityId は "moduleName.id" 形式
    const dotIdx = r.entityId.indexOf('.');
    if (dotIdx < 0) {
      return {
        ok: false,
        error: { kind: 'invalid-operation', message: `entityId "${r.entityId}" は "moduleName.id" 形式である必要がある` },
      };
    }
    const moduleName = r.entityId.slice(0, dotIdx);
    const id = r.entityId.slice(dotIdx + 1);
    const file = rec.files.find((f) => f.kind === 'overrides');
    if (!file) return { ok: false, error: { kind: 'invalid-operation', message: 'この Draft は circuit/override を対象にしていない' } };

    const json = JSON.parse(file.patchedText) as Record<string, unknown>;
    const circuit = (json['circuit'] ??= {}) as Record<string, unknown>;
    const defs = asRecordArray(circuit['moduleDefinitions']);
    let def = defs.find((d) => d['moduleName'] === moduleName);
    if (!def) {
      def = { moduleName, symbols: [] };
      defs.push(def);
    }
    circuit['moduleDefinitions'] = defs;

    const symbols = asRecordArray(def['symbols']);
    let sym = symbols.find((s) => s['id'] === id);
    if (!sym) {
      sym = { id };
      symbols.push(sym);
    }
    def['symbols'] = symbols;

    setNestedPath(sym, r.propertyPath, r.value);
    file.patchedText = `${JSON.stringify(json, null, 2)}\n`;
  }

  // Diff を再計算して Draft Summary を更新する (Preview が解決後の内容を正しく反映するように)
  const opened = await openProject(rec.projectId);
  if (opened) {
    const patchedReader: FileReader = async (p) => {
      const f = rec.files.find((x) => x.relPath === p);
      if (f) return f.patchedText;
      return readFile(path.join(REPO_ROOT, p), 'utf-8');
    };
    const patchedLoaded = await loadProject(opened.info.projectPath, patchedReader);
    const diff = computeStructuredDiff(opened.loaded, patchedLoaded);
    diff.affectedFiles = rec.files.map((f) => f.relPath);
    diff.layoutChanges = rec.diff.layoutChanges;
    diff.styleChanges = rec.diff.styleChanges;
    rec.diff = diff;
  }

  return {
    ok: true,
    draft: { draftId, projectId: rec.projectId, baseRevision: rec.baseRevision, operations: rec.operations, diff: rec.diff },
  };
}

function setNestedPath(obj: Record<string, unknown>, dotPath: string, value: unknown): void {
  const parts = dotPath.split('.');
  let cur: Record<string, unknown> = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i]!;
    if (!isPlainObject(cur[k])) cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  cur[parts[parts.length - 1]!] = value;
}

// ---------------------------------------------------------------- misc

export function discardDraft(draftId: string): boolean {
  return drafts.delete(draftId);
}

/**
 * File Watcher の代替となる poll API (指示 §6)。呼ぶたびに強制再読込して現在の revision を返す。
 * `changedFiles` は「以前この Server プロセスが `knownRevision` を見ていた場合」だけ
 * added/modified/removed 単位で埋まる。見たことが無い revision (プロセス再起動後など) では
 * 比較対象が無いため空配列になる (`changed` は revision の異同で判定できるので有効なまま)。
 */
export async function checkForChanges(
  projectId: string,
  knownRevision: string,
): Promise<
  | { changed: boolean; oldRevision: string; newRevision: string; changedFiles: ChangedFile[] }
  | undefined
> {
  const result = await getChangedFiles(projectId, knownRevision);
  if (!result) return undefined;
  return {
    changed: result.newRevision !== knownRevision,
    oldRevision: knownRevision,
    newRevision: result.newRevision,
    changedFiles: result.changedFiles,
  };
}

/** `project.drawing.overrides` の最後のファイルを Patch 先とする (後勝ちマージの最終層)。 */
function lastOverridesPath(opened: OpenedProject): string | undefined {
  const project = opened.loaded.project;
  const overrides = project?.drawing?.overrides;
  if (!Array.isArray(overrides) || overrides.length === 0) return undefined;
  const base = path.posix.dirname(opened.info.projectPath.replace(/\\/g, '/'));
  const rel = String(overrides[overrides.length - 1]);
  return path.posix.normalize(path.posix.join(base, rel));
}

/** v2 project の `layout` (単一パス)。v1 project や layout 未設定なら undefined。 */
function layoutJsonPath(opened: OpenedProject): string | undefined {
  const rel = opened.loaded.project?.layout;
  if (typeof rel !== 'string' || rel.length === 0) return undefined;
  const base = path.posix.dirname(opened.info.projectPath.replace(/\\/g, '/'));
  return path.posix.normalize(path.posix.join(base, rel));
}

/** v2 project の `stylesheets` の最後のファイル (後勝ちマージの最終層、override と同じ考え方)。 */
function stylesheetPath(opened: OpenedProject): string | undefined {
  const sheets = opened.loaded.project?.stylesheets;
  if (!Array.isArray(sheets) || sheets.length === 0) return undefined;
  const base = path.posix.dirname(opened.info.projectPath.replace(/\\/g, '/'));
  const rel = String(sheets[sheets.length - 1]);
  return path.posix.normalize(path.posix.join(base, rel));
}

function evictExpired(): void {
  const now = Date.now();
  for (const [id, rec] of drafts) {
    if (now - rec.createdAt > DRAFT_TTL_MS) drafts.delete(id);
  }
}

// re-export for callers that want the raw conflict shape
export type { MergeConflict };
