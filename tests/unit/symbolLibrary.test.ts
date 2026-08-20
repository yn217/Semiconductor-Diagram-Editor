import { describe, expect, it } from 'vitest';
import { SymbolLibrary } from '../../src/core/symbolLibrary/library';
import { createSymbolEditor, editSymbol, redoSymbol, undoSymbol } from '../../src/core/symbolLibrary/editorState';
import { validateSymbolDefinition } from '../../src/core/symbolLibrary/validate';
import type { SymbolDefinition } from '../../src/core/symbolLibrary/types';
import { parseSymbolDefinition, serializeSymbolDefinition, symbolFileName } from '../../src/core/symbolLibrary/storage';
import { bindingsForGroup, upsertButtonBinding } from '../../src/core/symbolLibrary/bindings';
import { portsCompatible, testPlacement } from '../../src/core/symbolLibrary/testPlacement';
const mux: SymbolDefinition = { format: 'semiconductor-symbol', version: '1.0', id: 'logic.mux', revision: 1, name: 'MUX', category: 'logic', defaultSize: { width: 80, height: 120 }, primitives: [{ id: 'body', type: 'polygon', points: [{ x: 0, y: 0 }, { x: 80, y: 60 }, { x: 0, y: 120 }] }], ports: [{ id: 'a', name: 'A', direction: 'input', position: { x: 0, y: 30 }, orientation: 'left' }] };
describe('symbol definition/library/editor', () => {
  it('validates JSON and keeps built-in read-only', () => { expect(validateSymbolDefinition(mux)).toEqual([]); const library = new SymbolLibrary(); expect(library.add(mux, 'builtin').readOnly).toBe(true); });
  it('duplicates without mutating source and supports override', () => { const library = new SymbolLibrary(); library.add(mux, 'builtin'); const custom = library.duplicateAsCustom('logic.mux', 'company.mux'); library.setDefaultOverride('logic.mux', custom.definition.id); expect(library.get('logic.mux')?.definition.id).toBe('company.mux'); });
  it('supports undo/redo', () => { let state = createSymbolEditor(mux); state = editSymbol(state, (d) => ({ ...d, name: 'MUX2' })); state = undoSymbol(state); expect(state.definition.name).toBe('MUX'); state = redoSymbol(state); expect(state.definition.name).toBe('MUX2'); });
  it('round-trips the file representation deterministically', () => { const text = serializeSymbolDefinition(mux); expect(parseSymbolDefinition(text)).toEqual(mux); expect(symbolFileName(mux)).toBe('logic.mux.json'); });
  it('stores custom Ribbon bindings as data', () => { const binding = upsertButtonBinding([], { buttonId: 'insert.my-mux', symbolId: mux.id, label: 'My MUX', group: 'My Symbols', order: 1 }); expect(bindingsForGroup(binding, 'My Symbols')[0]?.symbolId).toBe(mux.id); });
  it('exposes every semantic port in test placement', () => { expect(testPlacement(mux)).toMatchObject([{ portId: 'a', connected: true, compatible: true }]); });
  it('rejects same-direction and mismatched-width connections', () => { const input = mux.ports[0]!; expect(portsCompatible(input, input).compatible).toBe(false); expect(portsCompatible({ ...input, width: 8 }, { ...mux.ports[0]!, direction: 'output', width: 1 }).compatible).toBe(false); });
});
