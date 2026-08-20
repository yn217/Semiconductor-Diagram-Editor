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
