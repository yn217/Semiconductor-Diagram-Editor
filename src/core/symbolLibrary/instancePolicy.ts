import type { SymbolDefinition, SymbolImagePlacement, SymbolInstanceRef } from './types';

export function pinSymbolRevision(definition: SymbolDefinition, variantId?: string): SymbolInstanceRef { return { id: definition.id, revision: definition.revision, ...(variantId ? { variantId } : {}) }; }
export function canUpdateInstance(instance: SymbolInstanceRef, definition: SymbolDefinition): boolean { return instance.id === definition.id && instance.revision !== definition.revision; }
export function updateInstanceExplicitly(instance: SymbolInstanceRef, definition: SymbolDefinition, variantId = instance.variantId): SymbolInstanceRef { if (!canUpdateInstance(instance, definition)) return instance; return { id: definition.id, revision: definition.revision, ...(variantId ? { variantId } : {}) }; }
export function createImagePlacement(source: string, geometry: Pick<SymbolImagePlacement, 'x' | 'y' | 'width' | 'height'>): SymbolImagePlacement { return { id: `image_${Date.now()}`, source, ...geometry, mode: 'fit', opacity: 1 }; }
