import type { SymbolDefinition, SymbolVariant } from './types';

export function addVariant(definition: SymbolDefinition, variant: SymbolVariant): SymbolDefinition { return { ...definition, variants: [...(definition.variants ?? []).filter((item) => item.id !== variant.id), structuredClone(variant)] }; }
export function duplicateVariant(definition: SymbolDefinition, sourceId: string, newId: string, name = newId): SymbolDefinition { const source = definition.variants?.find((variant) => variant.id === sourceId); if (!source) return definition; return addVariant(definition, { ...structuredClone(source), id: newId, name }); }
export function removeVariant(definition: SymbolDefinition, variantId: string): SymbolDefinition { return { ...definition, variants: (definition.variants ?? []).filter((variant) => variant.id !== variantId) }; }
