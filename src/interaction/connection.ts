import type { CircuitJson, Direction, NetJson } from '../core/model/types';

export interface ConnectionPort {
  endpoint: string;
  moduleName: string;
  direction: Direction;
  width?: number | string;
}

export type ConnectionResult = { ok: true } | { ok: false; reason: string };

export type ConnectionBatchMode = 'one-to-one' | 'broadcast' | 'fanin';

export interface ConnectionBatchOptions {
  mode: ConnectionBatchMode;
  sources: readonly ConnectionPort[];
  destinations: readonly ConnectionPort[];
}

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

function batchPairs(options: ConnectionBatchOptions): Array<[ConnectionPort, ConnectionPort]> | undefined {
  if (options.mode === 'one-to-one') {
    if (options.sources.length !== options.destinations.length || options.sources.length === 0) return undefined;
    return options.sources.map((source, index) => [source, options.destinations[index]!] as [ConnectionPort, ConnectionPort]);
  }
  if (options.mode === 'broadcast') {
    if (options.sources.length !== 1 || options.destinations.length === 0) return undefined;
    return options.destinations.map((destination) => [options.sources[0]!, destination]);
  }
  if (options.sources.length === 0 || options.destinations.length !== 1) return undefined;
  return options.sources.map((source) => [source, options.destinations[0]!] as [ConnectionPort, ConnectionPort]);
}

/**
 * Explicit batch wiring for repeated lanes. Pairing is declared by the caller;
 * geometry and port order are never used to infer a connection.
 */
export function connectPortBatchMutator(options: ConnectionBatchOptions): (current: CircuitJson) => CircuitJson {
  return (current) => {
    const pairs = batchPairs(options);
    if (!pairs) return current;
    for (const [source, destination] of pairs) if (!validateConnection(source, destination).ok) return current;
    const moduleNames = new Set(pairs.flatMap(([source, destination]) => [source.moduleName, destination.moduleName]));
    if (moduleNames.size !== 1) return current;
    const moduleName = [...moduleNames][0]!;
    const moduleIndex = current.moduleDefinitions.findIndex((module) => module.moduleName === moduleName);
    if (moduleIndex < 0) return current;
    const module = current.moduleDefinitions[moduleIndex]!;
    const nets = module.nets.map((net) => ({ ...net, endpoints: [...net.endpoints] }));
    for (const [source, destination] of pairs) {
      const endpoints = [source.endpoint, destination.endpoint];
      const matching = nets.filter((net) => endpoints.some((endpoint) => net.endpoints.includes(endpoint)));
      const first = matching[0];
      if (first) {
        first.endpoints = [...new Set([...first.endpoints, ...endpoints])];
        for (const duplicate of matching.slice(1)) {
          first.endpoints = [...new Set([...first.endpoints, ...duplicate.endpoints])];
          nets.splice(nets.indexOf(duplicate), 1);
        }
      } else {
        nets.push({ name: nextNetName({ ...current, moduleDefinitions: current.moduleDefinitions.map((item, index) => index === moduleIndex ? { ...item, nets } : item) }), endpoints });
      }
    }
    const moduleDefinitions = [...current.moduleDefinitions];
    moduleDefinitions[moduleIndex] = { ...module, nets };
    return { ...current, moduleDefinitions };
  };
}
