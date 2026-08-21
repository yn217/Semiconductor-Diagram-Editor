import type { SymbolDefinition, SymbolPrimitive } from './types';

export function duplicatePrimitive(definition: SymbolDefinition, primitiveId: string, newId = `${primitiveId}_copy`): SymbolDefinition {
  const source = definition.primitives.find((primitive) => primitive.id === primitiveId);
  if (!source) return definition;
  const copy = { ...source, id: newId, ...('x' in source ? { x: source.x + 10, y: source.y + 10 } : {}) } as SymbolPrimitive;
  return { ...definition, primitives: [...definition.primitives, copy] };
}

export function movePrimitiveZ(definition: SymbolDefinition, primitiveId: string, direction: 'front' | 'back'): SymbolDefinition {
  const index = definition.primitives.findIndex((primitive) => primitive.id === primitiveId);
  if (index < 0) return definition;
  const primitives = [...definition.primitives]; const [item] = primitives.splice(index, 1);
  if (item) direction === 'front' ? primitives.push(item) : primitives.unshift(item);
  return { ...definition, primitives };
}
