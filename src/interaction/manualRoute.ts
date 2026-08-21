import type { CircuitJson, NetJson, Point } from '../core/model/types';

function updateNet(circuit: CircuitJson, moduleName: string, netName: string, update: (net: NetJson) => NetJson): CircuitJson {
  const moduleIndex = circuit.moduleDefinitions.findIndex((module) => module.moduleName === moduleName);
  if (moduleIndex < 0) return circuit;
  const module = circuit.moduleDefinitions[moduleIndex]!;
  const netIndex = module.nets.findIndex((net) => net.name === netName);
  if (netIndex < 0) return circuit;
  const nets = [...module.nets];
  nets[netIndex] = update({ ...nets[netIndex]!, waypoints: nets[netIndex]!.waypoints?.map((point) => ({ ...point })) });
  const moduleDefinitions = [...circuit.moduleDefinitions];
  moduleDefinitions[moduleIndex] = { ...module, nets };
  return { ...circuit, moduleDefinitions };
}

function validPoint(point: Point): boolean { return Number.isFinite(point.x) && Number.isFinite(point.y); }

/** Replace the user-owned interior route. Endpoints remain semantic Port endpoints. */
export function setManualWaypointsMutator(moduleName: string, netName: string, waypoints: readonly Point[]): (current: CircuitJson) => CircuitJson {
  return (current) => {
    if (waypoints.some((point) => !validPoint(point))) return current;
    return updateNet(current, moduleName, netName, (net) => ({ ...net, waypoints: waypoints.map((point) => ({ ...point })) }));
  };
}

/** Set the visual flow indicator without changing Net endpoints or geometry. */
export function setNetArrowMutator(moduleName: string, netName: string, arrow: NetJson['arrow'], arrowSize?: number): (current: CircuitJson) => CircuitJson {
  return (current) => updateNet(current, moduleName, netName, (net) => ({
    ...net,
    arrow,
    ...(arrowSize !== undefined ? { arrowSize } : {}),
  }));
}

export function addManualWaypointMutator(moduleName: string, netName: string, index: number, point: Point): (current: CircuitJson) => CircuitJson {
  return (current) => updateNet(current, moduleName, netName, (net) => {
    if (!validPoint(point)) return net;
    const waypoints = [...(net.waypoints ?? [])];
    const insertAt = Math.max(0, Math.min(waypoints.length, Math.floor(index)));
    waypoints.splice(insertAt, 0, { ...point });
    return { ...net, waypoints };
  });
}

export function moveManualWaypointMutator(moduleName: string, netName: string, index: number, point: Point): (current: CircuitJson) => CircuitJson {
  return (current) => updateNet(current, moduleName, netName, (net) => {
    if (!validPoint(point)) return net;
    const waypoints = [...(net.waypoints ?? [])];
    if (index < 0 || index >= waypoints.length) return net;
    waypoints[index] = { ...point };
    return { ...net, waypoints };
  });
}

export function deleteManualWaypointMutator(moduleName: string, netName: string, index: number): (current: CircuitJson) => CircuitJson {
  return (current) => updateNet(current, moduleName, netName, (net) => {
    const waypoints = [...(net.waypoints ?? [])];
    if (index < 0 || index >= waypoints.length) return net;
    waypoints.splice(index, 1);
    return { ...net, waypoints };
  });
}

/** Move an orthogonal segment while keeping its two neighboring route points aligned. */
export function moveManualSegmentMutator(moduleName: string, netName: string, segmentIndex: number, coordinate: number): (current: CircuitJson) => CircuitJson {
  return (current) => updateNet(current, moduleName, netName, (net) => {
    const waypoints = [...(net.waypoints ?? [])].map((point) => ({ ...point }));
    if (!Number.isFinite(coordinate) || segmentIndex < 0 || segmentIndex + 1 >= waypoints.length) return net;
    const a = waypoints[segmentIndex]!;
    const b = waypoints[segmentIndex + 1]!;
    if (a.y === b.y) { a.y = coordinate; b.y = coordinate; }
    else if (a.x === b.x) { a.x = coordinate; b.x = coordinate; }
    else return net;
    return { ...net, waypoints };
  });
}
