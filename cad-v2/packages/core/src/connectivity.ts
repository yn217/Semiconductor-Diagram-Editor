import type { CadDocumentV1, EntityId } from '@cad-v2/schema';
import { assertValidCadDocument } from './validation';

export interface ModuleConnectivityIndex {
  readonly moduleId: EntityId;
  readonly netToPortIds: ReadonlyMap<EntityId, readonly EntityId[]>;
  readonly portToNetIds: ReadonlyMap<EntityId, readonly EntityId[]>;
}

export function buildModuleConnectivityIndex(document: CadDocumentV1, moduleId: EntityId): ModuleConnectivityIndex {
  assertValidCadDocument(document);
  const module = document.modules[moduleId];
  if (!module) throw new RangeError(`Module ${moduleId} does not exist.`);
  const netToPortIds = new Map<EntityId, readonly EntityId[]>();
  const mutablePortToNets = new Map<EntityId, EntityId[]>();
  for (const net of Object.values(module.nets)) {
    netToPortIds.set(net.id, [...net.portIds]);
    for (const portId of net.portIds) {
      const netIds = mutablePortToNets.get(portId) ?? [];
      netIds.push(net.id);
      mutablePortToNets.set(portId, netIds);
    }
  }
  return {
    moduleId,
    netToPortIds,
    portToNetIds: new Map([...mutablePortToNets].map(([portId, netIds]) => [portId, [...netIds].sort()])),
  };
}

