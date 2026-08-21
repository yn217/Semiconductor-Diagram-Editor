import type { SymbolDefinition } from './types';
import { assertSymbolDefinition } from './validate';

export function serializeSymbolDefinition(definition: SymbolDefinition): string {
  assertSymbolDefinition(definition);
  return `${JSON.stringify(definition, null, 2)}\n`;
}

export function parseSymbolDefinition(text: string): SymbolDefinition {
  const value: unknown = JSON.parse(text);
  assertSymbolDefinition(value);
  return value;
}

export function symbolFileName(definition: Pick<SymbolDefinition, 'id'>): string {
  return `${definition.id.replace(/[^a-zA-Z0-9._-]+/g, '_')}.json`;
}

export const SYMBOL_LIBRARY_STORAGE_KEY = 'semiconductor-symbol-library';

export function parseSymbolLibrary(text: string): SymbolDefinition[] {
  const value: unknown = JSON.parse(text);
  if (!Array.isArray(value)) throw new Error('Symbol Library JSON must be an array');
  return value.map((item) => { assertSymbolDefinition(item); return item; });
}

export function serializeSymbolLibrary(definitions: readonly SymbolDefinition[]): string {
  definitions.forEach(assertSymbolDefinition);
  return `${JSON.stringify(definitions, null, 2)}\n`;
}

export function upsertSymbolLibrary(definitions: readonly SymbolDefinition[], definition: SymbolDefinition): SymbolDefinition[] {
  const next = definitions.filter((item) => item.id !== definition.id);
  next.push(structuredClone(definition));
  return next;
}
