import type { SymbolDefinition, SymbolLibraryEntry, SymbolLibraryScope } from './types';
import { assertSymbolDefinition } from './validate';
export class SymbolLibrary {
  private readonly entries = new Map<string, SymbolLibraryEntry>(); private readonly defaults = new Map<string, string>();
  add(definition: SymbolDefinition, scope: SymbolLibraryScope): SymbolLibraryEntry { assertSymbolDefinition(definition); const entry = { definition: structuredClone(definition), scope, readOnly: scope === 'builtin' } satisfies SymbolLibraryEntry; this.entries.set(definition.id, entry); return structuredClone(entry); }
  get(id: string): SymbolLibraryEntry | undefined { const entry = this.entries.get(this.defaults.get(id) ?? id); return entry ? structuredClone(entry) : undefined; }
  list(scope?: SymbolLibraryScope): SymbolLibraryEntry[] { return [...this.entries.values()].filter((entry) => !scope || entry.scope === scope).map((entry) => structuredClone(entry)); }
  duplicateAsCustom(id: string, newId: string, scope: 'user' | 'project' = 'user'): SymbolLibraryEntry { const source = this.entries.get(id); if (!source) throw new Error(`Unknown symbol: ${id}`); return this.add({ ...source.definition, id: newId, revision: 1, name: newId }, scope); }
  setDefaultOverride(builtinId: string, replacementId: string): void { if (!this.entries.has(replacementId)) throw new Error(`Unknown replacement symbol: ${replacementId}`); this.defaults.set(builtinId, replacementId); }
  clearDefaultOverride(builtinId: string): void { this.defaults.delete(builtinId); }
}
