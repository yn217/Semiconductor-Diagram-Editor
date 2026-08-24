import type { CadDocumentV0, CadDocumentV1, ModuleDto } from './types';
import { assertCadDocumentV1 } from './validation';

export const CURRENT_FORMAT_VERSION = 1 as const;

export class SchemaMigrationError extends Error {
  public constructor(message: string, public readonly sourceVersion: unknown) {
    super(message);
    this.name = 'SchemaMigrationError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireEnvelope(value: unknown): asserts value is Record<string, unknown> {
  if (!isRecord(value)) throw new SchemaMigrationError('CAD document must be a JSON object.', undefined);
  if (!Number.isInteger(value.formatVersion)) {
    throw new SchemaMigrationError('formatVersion must be an integer.', value.formatVersion);
  }
  for (const field of ['id', 'name', 'topModuleId'] as const) {
    if (typeof value[field] !== 'string' || value[field].length === 0) {
      throw new SchemaMigrationError(`${field} must be a non-empty string.`, value.formatVersion);
    }
  }
  if (!isRecord(value.modules)) {
    throw new SchemaMigrationError('modules must be an object keyed by stable ID.', value.formatVersion);
  }
}

function migrateModule(module: CadDocumentV0['modules'][string]): ModuleDto {
  return {
    id: module.id, name: module.name, frame: module.frame,
    ports: module.ports ?? {}, symbols: module.symbols ?? {}, instances: module.instances ?? {},
    junctions: module.junctions ?? {}, nets: module.nets ?? {}, constraints: module.constraints ?? {},
    annotations: module.annotations ?? {},
    ...(module.semanticAttributes === undefined ? {} : { semanticAttributes: module.semanticAttributes }),
  };
}

export function migrateToCurrent(value: unknown): CadDocumentV1 {
  requireEnvelope(value);
  if (value.formatVersion === CURRENT_FORMAT_VERSION) {
    assertCadDocumentV1(value);
    return value;
  }
  if (value.formatVersion !== 0) {
    throw new SchemaMigrationError(`Unsupported CAD document formatVersion: ${String(value.formatVersion)}.`, value.formatVersion);
  }
  const document = value as unknown as CadDocumentV0;
  const migrated: CadDocumentV1 = {
    formatVersion: CURRENT_FORMAT_VERSION,
    id: document.id, name: document.name, topModuleId: document.topModuleId,
    modules: Object.fromEntries(Object.entries(document.modules).map(([id, module]) => [id, migrateModule(module)])),
    styles: document.styles ?? { overrides: {} },
    metadata: document.metadata ?? {},
  };
  assertCadDocumentV1(migrated);
  return migrated;
}
