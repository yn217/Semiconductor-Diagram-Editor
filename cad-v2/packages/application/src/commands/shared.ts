import type { CadDocumentV1, EntityId, ModuleDto, SymbolInstanceDto } from '@cad-v2/schema';
import type { CommandRejection } from '../types';

export interface LocatedSymbol {
  readonly module: ModuleDto;
  readonly symbol: SymbolInstanceDto;
}

export function findSymbol(document: CadDocumentV1, moduleId: EntityId, symbolId: EntityId): LocatedSymbol | CommandRejection {
  const module = document.modules[moduleId];
  if (!module) return { code: 'ENTITY_NOT_FOUND', message: `Module ${moduleId} does not exist.`, entityIds: [moduleId] };
  const symbol = module.symbols[symbolId];
  if (!symbol) return { code: 'ENTITY_NOT_FOUND', message: `Symbol ${symbolId} does not exist in module ${moduleId}.`, entityIds: [moduleId, symbolId] };
  return { module, symbol };
}

export function replaceSymbol(document: CadDocumentV1, module: ModuleDto, symbol: SymbolInstanceDto): CadDocumentV1 {
  return {
    ...document,
    modules: {
      ...document.modules,
      [module.id]: { ...module, symbols: { ...module.symbols, [symbol.id]: symbol } },
    },
  };
}

export function affectedNets(module: ModuleDto, symbol: SymbolInstanceDto): readonly EntityId[] {
  const ports = new Set(symbol.portIds);
  return Object.values(module.nets).filter((net) => net.portIds.some((id) => ports.has(id))).map(({ id }) => id).sort();
}

