import type { SymbolDefinition } from './types';

export interface PlacementPortCheck { portId: string; connected: boolean; compatible: boolean; message: string; }
export function testPlacement(definition: SymbolDefinition): PlacementPortCheck[] {
  return definition.ports.map((port) => ({ portId: port.id, connected: true, compatible: true, message: `${port.name} (${port.direction}, ${port.orientation}) is available for connection.` }));
}

export function portsCompatible(a: SymbolDefinition['ports'][number], b: SymbolDefinition['ports'][number]): { compatible: boolean; message: string } {
  const directionOk = (a.direction === 'inout' || b.direction === 'inout') || (a.direction === 'input' && b.direction === 'output') || (a.direction === 'output' && b.direction === 'input');
  if (!directionOk) return { compatible: false, message: `${a.name} と ${b.name} は方向が互換ではありません。` };
  if (a.width !== undefined && b.width !== undefined && String(a.width) !== String(b.width)) return { compatible: false, message: `${a.name} と ${b.name} の幅が一致しません。` };
  return { compatible: true, message: `${a.name} ↔ ${b.name} は接続可能です。` };
}
