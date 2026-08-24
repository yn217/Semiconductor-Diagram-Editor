import { migrateToCurrent } from './migration';
import type { CadDocumentV1, JsonValue } from './types';

function sortJson(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(sortJson);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, sortJson(child)]));
}

export function serializeCadDocument(document: CadDocumentV1): string {
  return `${JSON.stringify(sortJson(document as unknown as JsonValue), null, 2)}\n`;
}

export function deserializeCadDocument(source: string): CadDocumentV1 {
  let parsed: unknown;
  try { parsed = JSON.parse(source) as unknown; }
  catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new SyntaxError(`Invalid CAD document JSON: ${detail}`);
  }
  return migrateToCurrent(parsed);
}
