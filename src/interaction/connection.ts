import type { CircuitJson, Direction, NetJson } from '../core/model/types';

export interface ConnectionPort {
  endpoint: string;
  moduleName: string;
  direction: Direction;
  width?: number | string;
}

export type ConnectionResult = { ok: true } | { ok: false; reason: string };

function isDriver(direction: Direction): boolean { return direction === 'output' || direction === 'inout'; }
function isReceiver(direction: Direction): boolean { return direction === 'input' || direction === 'inout'; }

export function validateConnection(source: ConnectionPort, destination: ConnectionPort): ConnectionResult {
  if (source.moduleName !== destination.moduleName) return { ok: false, reason: '階層をまたぐ直接接続はできません。Module Portを経由してください。' };
  if (!isDriver(source.direction) || !isReceiver(destination.direction)) return { ok: false, reason: `${source.direction} → ${destination.direction} は接続できません。` };
  if (source.width !== undefined && destination.width !== undefined && String(source.width) !== String(destination.width)) {
    return { ok: false, reason: `width mismatch: ${source.width} → ${destination.width}` };
  }
  if (source.endpoint === destination.endpoint) return { ok: false, reason: '同じPortには接続できません。' };
  return { ok: true };
}

function nextNetName(circuit: CircuitJson): string {
  const names = new Set(circuit.moduleDefinitions.flatMap((m) => m.nets.map((n) => n.name)));
  let i = 1;
  while (names.has(`net-${String(i).padStart(3, '0')}`)) i++;
  return `net-${String(i).padStart(3, '0')}`;
}

export function connectPortsMutator(source: ConnectionPort, destination: ConnectionPort): (current: CircuitJson) => CircuitJson {
  return (current) => {
    if (validateConnection(source, destination).ok === false) return current;
    const moduleIndex = current.moduleDefinitions.findIndex((m) => m.moduleName === source.moduleName);
    if (moduleIndex < 0) return current;
    const module = current.moduleDefinitions[moduleIndex]!;
    const existingIndex = module.nets.findIndex((net) => net.endpoints.includes(source.endpoint));
    const nets = [...module.nets];
    if (existingIndex >= 0) {
      const net = nets[existingIndex]!;
      if (net.endpoints.includes(destination.endpoint)) return current;
      nets[existingIndex] = { ...net, endpoints: [...net.endpoints, destination.endpoint] };
    } else {
      const net: NetJson = { name: nextNetName(current), endpoints: [source.endpoint, destination.endpoint] };
      nets.push(net);
    }
    const moduleDefinitions = [...current.moduleDefinitions];
    moduleDefinitions[moduleIndex] = { ...module, nets };
    return { ...current, moduleDefinitions };
  };
}
