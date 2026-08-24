import { loadCadDocument, saveCadDocument } from '@cad-v2/core';
import type { CadDocumentV1, EntityId, JsonValue } from '@cad-v2/schema';
import type {
  AcceptedCommandPlan, CommandPlan, CommandPreview, CommandRejection, DomainCommand, ExecuteResult,
  HistoryResult, PreviewResult, SessionState, Transaction,
} from './types';

function cloneDocument(document: CadDocumentV1): CadDocumentV1 {
  return loadCadDocument(saveCadDocument(document));
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function uniqueSorted(values: readonly EntityId[]): readonly EntityId[] {
  return [...new Set(values)].sort();
}

function rejection(code: CommandRejection['code'], message: string, entityIds: readonly EntityId[] = []): CommandRejection {
  return { code, message, entityIds };
}

interface PlannedCommit extends AcceptedCommandPlan {
  readonly canonicalSource: string;
}

export class ApplicationSession {
  #document: CadDocumentV1;
  #revision = 0;
  #transactionSequence = 0;
  #previewSequence = 0;
  #cleanSource: string;
  #currentSource: string;
  readonly #undo: Transaction[] = [];
  readonly #redo: Transaction[] = [];

  public constructor(initialDocument: CadDocumentV1) {
    const source = saveCadDocument(initialDocument);
    this.#document = deepFreeze(loadCadDocument(source));
    this.#cleanSource = source;
    this.#currentSource = source;
  }

  public get state(): SessionState {
    return Object.freeze({
      document: this.#document,
      revision: this.#revision,
      dirty: this.#currentSource !== this.#cleanSource,
      undoDepth: this.#undo.length,
      redoDepth: this.#redo.length,
    });
  }

  public get undoTransactions(): readonly Transaction[] { return Object.freeze([...this.#undo]); }
  public get redoTransactions(): readonly Transaction[] { return Object.freeze([...this.#redo]); }

  #plan(command: DomainCommand, base: CadDocumentV1): PlannedCommit | { readonly accepted: false; readonly reasons: readonly CommandRejection[] } {
    const beforeSource = saveCadDocument(base);
    let plan: CommandPlan;
    try { plan = command.plan(cloneDocument(base)); }
    catch (error) {
      return { accepted: false, reasons: [rejection('COMMAND_FAILED', error instanceof Error ? error.message : String(error))] };
    }
    if (!plan.accepted) return plan;
    try {
      const canonicalSource = saveCadDocument(plan.document);
      if (canonicalSource === beforeSource) return { accepted: false, reasons: [rejection('NO_CHANGES', 'Command produced no persistent document change.', plan.changedEntityIds)] };
      return { ...plan, document: deepFreeze(loadCadDocument(canonicalSource)), canonicalSource };
    } catch (error) {
      return { accepted: false, reasons: [rejection('VALIDATION_FAILED', error instanceof Error ? error.message : String(error), plan.changedEntityIds)] };
    }
  }

  #commit(commandId: string, description: string, before: CadDocumentV1, plan: PlannedCommit): ExecuteResult {
    const transaction: Transaction = deepFreeze({
      id: `tx_${String(++this.#transactionSequence).padStart(6, '0')}`,
      commandId, description,
      before: deepFreeze(cloneDocument(before)), after: plan.document,
      changedEntityIds: uniqueSorted(plan.changedEntityIds),
      affectedNetIds: uniqueSorted(plan.affectedNetIds ?? []),
      ...(plan.previewMetadata === undefined ? {} : { previewMetadata: plan.previewMetadata }),
    });
    this.#document = transaction.after;
    this.#currentSource = plan.canonicalSource;
    this.#undo.push(transaction);
    this.#redo.splice(0);
    this.#revision += 1;
    return { status: 'committed', transaction };
  }

  public execute(command: DomainCommand): ExecuteResult {
    const before = this.#document;
    const plan = this.#plan(command, before);
    return plan.accepted ? this.#commit(command.id, command.description, before, plan) : { status: 'rejected', reasons: plan.reasons };
  }

  public executeBatch(id: string, description: string, commands: readonly DomainCommand[]): ExecuteResult {
    if (commands.length === 0) return { status: 'rejected', reasons: [rejection('NO_CHANGES', 'Batch contains no commands.')] };
    const before = this.#document;
    let working = before;
    const changed: EntityId[] = [];
    const affected: EntityId[] = [];
    const metadata: Record<string, JsonValue> = { operation: 'batch', commandIds: commands.map(({ id: commandId }) => commandId) };
    for (const command of commands) {
      const plan = this.#plan(command, working);
      if (!plan.accepted) return { status: 'rejected', reasons: plan.reasons };
      working = plan.document;
      changed.push(...plan.changedEntityIds);
      affected.push(...(plan.affectedNetIds ?? []));
    }
    const canonicalSource = saveCadDocument(working);
    if (canonicalSource === this.#currentSource) {
      return { status: 'rejected', reasons: [rejection('NO_CHANGES', 'Batch produced no persistent document change.', changed)] };
    }
    return this.#commit(id, description, before, {
      accepted: true, document: working, canonicalSource,
      changedEntityIds: changed, affectedNetIds: affected, previewMetadata: metadata,
    });
  }

  public preview(command: DomainCommand): PreviewResult {
    const plan = this.#plan(command, this.#document);
    if (!plan.accepted) return { status: 'rejected', reasons: plan.reasons };
    const preview: CommandPreview = deepFreeze({
      id: `preview_${String(++this.#previewSequence).padStart(6, '0')}`,
      commandId: command.id, description: command.description, baseRevision: this.#revision,
      document: plan.document, changedEntityIds: uniqueSorted(plan.changedEntityIds),
      affectedNetIds: uniqueSorted(plan.affectedNetIds ?? []),
      ...(plan.previewMetadata === undefined ? {} : { previewMetadata: plan.previewMetadata }),
    });
    return { status: 'previewed', preview };
  }

  public applyPreview(preview: CommandPreview): ExecuteResult {
    if (preview.baseRevision !== this.#revision) {
      return { status: 'rejected', reasons: [rejection('STALE_PREVIEW', 'Preview is based on an obsolete document revision.', preview.changedEntityIds)] };
    }
    const plan: PlannedCommit = {
      accepted: true, document: preview.document, canonicalSource: saveCadDocument(preview.document),
      changedEntityIds: preview.changedEntityIds, affectedNetIds: preview.affectedNetIds,
      ...(preview.previewMetadata === undefined ? {} : { previewMetadata: preview.previewMetadata }),
    };
    return this.#commit(preview.commandId, preview.description, this.#document, plan);
  }

  public cancelPreview(_preview: CommandPreview): { readonly status: 'canceled' } {
    return { status: 'canceled' };
  }

  public undo(): HistoryResult {
    const transaction = this.#undo.pop();
    if (!transaction) return { status: 'empty' };
    this.#document = transaction.before;
    this.#currentSource = saveCadDocument(transaction.before);
    this.#redo.push(transaction);
    this.#revision += 1;
    return { status: 'applied', transaction };
  }

  public redo(): HistoryResult {
    const transaction = this.#redo.pop();
    if (!transaction) return { status: 'empty' };
    this.#document = transaction.after;
    this.#currentSource = saveCadDocument(transaction.after);
    this.#undo.push(transaction);
    this.#revision += 1;
    return { status: 'applied', transaction };
  }
}
