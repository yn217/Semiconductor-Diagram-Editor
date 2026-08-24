import type { CadDocumentV1, EntityId, JsonValue } from '@cad-v2/schema';

export interface CommandRejection {
  readonly code: 'ENTITY_NOT_FOUND' | 'INVALID_ARGUMENT' | 'VALIDATION_FAILED' | 'NO_CHANGES' | 'COMMAND_FAILED' | 'STALE_PREVIEW';
  readonly message: string;
  readonly path?: string;
  readonly entityIds: readonly EntityId[];
}

export interface AcceptedCommandPlan {
  readonly accepted: true;
  readonly document: CadDocumentV1;
  readonly changedEntityIds: readonly EntityId[];
  readonly affectedNetIds?: readonly EntityId[];
  readonly previewMetadata?: Readonly<Record<string, JsonValue>>;
}

export interface RejectedCommandPlan {
  readonly accepted: false;
  readonly reasons: readonly CommandRejection[];
}

export type CommandPlan = AcceptedCommandPlan | RejectedCommandPlan;

export interface DomainCommand {
  readonly id: string;
  readonly description: string;
  plan(document: CadDocumentV1): CommandPlan;
}

export interface Transaction {
  readonly id: string;
  readonly commandId: string;
  readonly description: string;
  readonly before: CadDocumentV1;
  readonly after: CadDocumentV1;
  readonly changedEntityIds: readonly EntityId[];
  readonly affectedNetIds: readonly EntityId[];
  readonly previewMetadata?: Readonly<Record<string, JsonValue>>;
}

export interface CommittedResult {
  readonly status: 'committed';
  readonly transaction: Transaction;
}

export interface RejectedResult {
  readonly status: 'rejected';
  readonly reasons: readonly CommandRejection[];
}

export type ExecuteResult = CommittedResult | RejectedResult;

export interface CommandPreview {
  readonly id: string;
  readonly commandId: string;
  readonly description: string;
  readonly baseRevision: number;
  readonly document: CadDocumentV1;
  readonly changedEntityIds: readonly EntityId[];
  readonly affectedNetIds: readonly EntityId[];
  readonly previewMetadata?: Readonly<Record<string, JsonValue>>;
}

export type PreviewResult = { readonly status: 'previewed'; readonly preview: CommandPreview } | RejectedResult;
export type HistoryResult = { readonly status: 'applied'; readonly transaction: Transaction } | { readonly status: 'empty' };
export interface SessionState {
  readonly document: CadDocumentV1;
  readonly revision: number;
  readonly dirty: boolean;
  readonly undoDepth: number;
  readonly redoDepth: number;
}

