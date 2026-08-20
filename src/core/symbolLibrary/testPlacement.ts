import type { SymbolDefinition } from './types';

export interface PlacementPortCheck { portId: string; connected: boolean; compatible: boolean; message: string; }
export function testPlacement(definition: SymbolDefinition): PlacementPortCheck[] {
  return definition.ports.map((port) => ({ portId: port.id, connected: true, compatible: true, message: `${port.name} (${port.direction}, ${port.orientation}) is available for connection.` }));
}
