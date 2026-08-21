import { describe, expect, it } from 'vitest';
import { SymbolLibrary } from '../../src/core/symbolLibrary/library';
import { createSymbolEditor, editSymbol, redoSymbol, undoSymbol } from '../../src/core/symbolLibrary/editorState';
import { validateSymbolDefinition } from '../../src/core/symbolLibrary/validate';
import type { SymbolDefinition } from '../../src/core/symbolLibrary/types';
import { parseSymbolDefinition, serializeSymbolDefinition, symbolFileName, parseSymbolLibrary, serializeSymbolLibrary, upsertSymbolLibrary } from '../../src/core/symbolLibrary/storage';
import { bindingsForGroup, upsertButtonBinding } from '../../src/core/symbolLibrary/bindings';
import { portsCompatible, testPlacement } from '../../src/core/symbolLibrary/testPlacement';
import { duplicatePrimitive, movePrimitiveZ } from '../../src/core/symbolLibrary/editCommands';
import { clearPrimitiveImageFill, setPrimitiveImageFill } from '../../src/core/symbolLibrary/appearance';
import { canUpdateInstance, createImagePlacement, pinSymbolRevision, updateInstanceExplicitly } from '../../src/core/symbolLibrary/instancePolicy';
import { addVariant, duplicateVariant, removeVariant } from '../../src/core/symbolLibrary/variantCommands';
import { getCustomRoutingDiagnostics, registerCustomDefinition } from '../../src/core/symbols/customRegistry';
import { lookup } from '../../src/core/symbols/registry';
import { instantiate } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
const mux: SymbolDefinition = { format: 'semiconductor-symbol', version: '1.0', id: 'logic.mux', revision: 1, name: 'MUX', category: 'logic', defaultSize: { width: 80, height: 120 }, primitives: [{ id: 'body', type: 'polygon', points: [{ x: 0, y: 0 }, { x: 80, y: 60 }, { x: 0, y: 120 }] }], ports: [{ id: 'a', name: 'A', direction: 'input', position: { x: 0, y: 30 }, orientation: 'left' }] };
describe('symbol definition/library/editor', () => {
  it('validates JSON and keeps built-in read-only', () => { expect(validateSymbolDefinition(mux)).toEqual([]); const library = new SymbolLibrary(); expect(library.add(mux, 'builtin').readOnly).toBe(true); });
  it('duplicates without mutating source and supports override', () => { const library = new SymbolLibrary(); library.add(mux, 'builtin'); const custom = library.duplicateAsCustom('logic.mux', 'company.mux'); library.setDefaultOverride('logic.mux', custom.definition.id); expect(library.get('logic.mux')?.definition.id).toBe('company.mux'); });
  it('supports undo/redo', () => { let state = createSymbolEditor(mux); state = editSymbol(state, (d) => ({ ...d, name: 'MUX2' })); state = undoSymbol(state); expect(state.definition.name).toBe('MUX'); state = redoSymbol(state); expect(state.definition.name).toBe('MUX2'); });
  it('round-trips the file representation deterministically', () => { const text = serializeSymbolDefinition(mux); expect(parseSymbolDefinition(text)).toEqual(mux); expect(symbolFileName(mux)).toBe('logic.mux.json'); });
  it('round-trips a multi-symbol user library and replaces by stable id', () => { const other = { ...mux, id: 'logic.other', name: 'Other' }; const text = serializeSymbolLibrary([mux, other]); expect(parseSymbolLibrary(text)).toEqual([mux, other]); expect(upsertSymbolLibrary([mux], { ...mux, name: 'MUX v2', revision: 2 })).toEqual([{ ...mux, name: 'MUX v2', revision: 2 }]); });
  it('stores custom Ribbon bindings as data', () => { const binding = upsertButtonBinding([], { buttonId: 'insert.my-mux', symbolId: mux.id, label: 'My MUX', group: 'My Symbols', order: 1 }); expect(bindingsForGroup(binding, 'My Symbols')[0]?.symbolId).toBe(mux.id); });
  it('exposes every semantic port in test placement', () => { expect(testPlacement(mux)).toMatchObject([{ portId: 'a', connected: true, compatible: true }]); });
  it('rejects same-direction and mismatched-width connections', () => { const input = mux.ports[0]!; expect(portsCompatible(input, input).compatible).toBe(false); expect(portsCompatible({ ...input, width: 8 }, { ...mux.ports[0]!, direction: 'output', width: 1 }).compatible).toBe(false); });
  it('duplicates and reorders primitives without mutating the source', () => { const copy = duplicatePrimitive(mux, 'body', 'body_copy'); expect(copy.primitives.map((p) => p.id)).toContain('body_copy'); const front = movePrimitiveZ(copy, 'body_copy', 'front'); expect(front.primitives.at(-1)?.id).toBe('body_copy'); });
  it('validates all supported primitive families', () => { const valid = { ...mux, primitives: [{ id: 'e', type: 'ellipse', x: 1, y: 1, width: 10, height: 10 }, { id: 'p', type: 'polygon', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }] as SymbolDefinition['primitives'] }; expect(validateSymbolDefinition(valid)).toEqual([]); expect(validateSymbolDefinition({ ...mux, primitives: [{ id: 'bad', type: 'polygon', points: [] }] as SymbolDefinition['primitives'] }).some((issue) => issue.path.includes('points'))).toBe(true); });
  it('changes image appearance without changing primitive geometry', () => { const filled = setPrimitiveImageFill(mux, 'body', { type: 'image', source: 'data:image/png;base64,x', mode: 'fit', opacity: 0.8 }); expect(filled.primitives[0]).toMatchObject({ id: 'body' }); expect(clearPrimitiveImageFill(filled, 'body').primitives[0]).not.toHaveProperty('imageFill'); });
  it('pins revisions and requires explicit instance updates', () => { const instance = pinSymbolRevision(mux); const next = { ...mux, revision: 2 }; expect(canUpdateInstance(instance, next)).toBe(true); expect(updateInstanceExplicitly(instance, next).revision).toBe(2); expect(createImagePlacement('logo.png', { x: 1, y: 2, width: 10, height: 20 })).toMatchObject({ mode: 'fit', x: 1, height: 20 }); });
  it('adds, duplicates, and removes visual variants explicitly', () => { const detailed = addVariant(mux, { id: 'detailed', name: 'Detailed' }); const compact = duplicateVariant(detailed, 'detailed', 'compact', 'Compact'); expect(compact.variants?.map((v) => v.id)).toEqual(['detailed', 'compact']); expect(removeVariant(compact, 'detailed').variants?.map((v) => v.id)).toEqual(['compact']); });
  it('bridges a custom JSON definition into the runtime symbol registry', () => { const grouped = { ...mux, id: 'logic.grouped', primitives: [{ id: 'body', type: 'rect', x: 0, y: 0, width: 80, height: 120 }, { id: 'group', type: 'group', children: ['body'] }], variants: [{ id: 'compact', name: 'Compact', primitives: [{ id: 'compact-body', type: 'ellipse', x: 5, y: 5, width: 70, height: 110 }] }] } as SymbolDefinition; registerCustomDefinition(grouped); const def = lookup('custom', grouped.id); expect(def?.title).toBe('MUX'); expect(def?.measure({}, {} as never)).toEqual({ w: 80, h: 120 }); expect(def?.ports({}, {} as never)[0]?.name).toBe('A'); const instance = instantiate({ type: 'custom', variant: grouped.id, properties: {} }, DEFAULT_SYMBOL_STYLE); const compact = instantiate({ type: 'custom', variant: grouped.id, properties: { variantId: 'compact' } }, DEFAULT_SYMBOL_STYLE); expect(instance?.size).toEqual({ w: 80, h: 120 }); expect(instance?.ports[0]?.name).toBe('A'); expect(instance?.node.tag).toBe('g'); expect(instance?.node.children).toHaveLength(2); expect(compact?.node.children?.[0]?.tag).toBe('ellipse'); });
  it('promotes valid custom ports to routing v2 in all four orientations', () => {
    const definition: SymbolDefinition = {
      ...mux,
      id: 'logic.four-way-custom',
      routing: { minimumLead: 22 },
      ports: [
        { id: 'l', name: 'L', direction: 'input', position: { x: 0, y: 20 }, orientation: 'left' },
        { id: 'r', name: 'R', direction: 'output', position: { x: 80, y: 20 }, orientation: 'right' },
        { id: 't', name: 'T', direction: 'input', position: { x: 40, y: 0 }, orientation: 'top' },
        { id: 'b', name: 'B', direction: 'output', position: { x: 40, y: 120 }, orientation: 'bottom' },
      ],
    };
    registerCustomDefinition(definition);
    const runtime = lookup('custom', definition.id)!;
    expect(runtime.routingGeometryVersion).toBe(2);
    expect(runtime.ports({}, {} as never).map((port) => port.normal)).toEqual([
      { x: -1, y: 0 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: 0, y: 1 },
    ]);
    expect(runtime.ports({}, {} as never).every((port) => port.minimumLead === 22)).toBe(true);
    expect(getCustomRoutingDiagnostics(definition.id)).toEqual([]);
    expect(instantiate({ type: 'custom', variant: definition.id, properties: {} }, DEFAULT_SYMBOL_STYLE)?.routingGeometryVersion).toBe(2);
  });
  it('falls back to v1 with a diagnostic for incomplete custom routing data', () => {
    const definition = { ...mux, id: 'logic.invalid-custom', ports: [{ ...mux.ports[0]!, orientation: 'diagonal' as never }] };
    registerCustomDefinition(definition);
    expect(lookup('custom', definition.id)?.routingGeometryVersion).toBe(1);
    expect(getCustomRoutingDiagnostics(definition.id).length).toBeGreaterThan(0);
    expect(() => instantiate({ type: 'custom', variant: definition.id, properties: {} }, DEFAULT_SYMBOL_STYLE)).not.toThrow();
  });
});
