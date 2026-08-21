import type { CircuitJson, Direction, ModuleDefinitionJson, PortJson } from '../core/model/types';

export type ModulePortPatch = Partial<Pick<PortJson, 'name' | 'displayName' | 'direction' | 'width' | 'range' | 'role' | 'side' | 'order'>>;

export function modulePortReferences(circuit: CircuitJson, moduleName: string, portName: string): string[] {
  const instances = new Map<string, string>();
  for (const definition of circuit.moduleDefinitions) {
    for (const symbol of definition.symbols) {
      if (symbol.moduleName === moduleName || symbol.moduleDefinition === moduleName) instances.set(`${definition.moduleName}.${symbol.instanceName}`, symbol.instanceName);
    }
  }
  const references: string[] = [];
  for (const definition of circuit.moduleDefinitions) {
    for (const net of definition.nets) {
      for (const endpoint of net.endpoints) {
        const instanceKey = `${definition.moduleName}.${endpoint.split('.')[0]}`;
        if (endpoint === `$self.${portName}` || (instances.has(instanceKey) && endpoint === `${instances.get(instanceKey)}.${portName}`)) {
          references.push(`${definition.moduleName}.${net.name}:${endpoint}`);
        }
      }
    }
  }
  return references;
}

function updateDefinition(circuit: CircuitJson, moduleName: string, update: (definition: ModuleDefinitionJson) => ModuleDefinitionJson): CircuitJson {
  const index = circuit.moduleDefinitions.findIndex((definition) => definition.moduleName === moduleName);
  if (index < 0) return circuit;
  const moduleDefinitions = [...circuit.moduleDefinitions];
  moduleDefinitions[index] = update(moduleDefinitions[index]!);
  return { ...circuit, moduleDefinitions };
}

export function addModulePortMutator(moduleName: string, port: PortJson) {
  return (circuit: CircuitJson): CircuitJson => updateDefinition(circuit, moduleName, (definition) =>
    definition.ports.some((candidate) => candidate.name === port.name)
      ? definition
      : { ...definition, ports: [...definition.ports, { ...port }] },
  );
}

export function updateModulePortMutator(moduleName: string, portName: string, patch: ModulePortPatch) {
  return (circuit: CircuitJson): CircuitJson => updateDefinition(circuit, moduleName, (definition) => ({
    ...definition,
    ports: definition.ports.map((port) => port.name === portName ? { ...port, ...patch } : port),
  }));
}

export function removeModulePortMutator(moduleName: string, portName: string) {
  return (circuit: CircuitJson): CircuitJson => {
    if (modulePortReferences(circuit, moduleName, portName).length > 0) return circuit;
    return updateDefinition(circuit, moduleName, (definition) => ({
      ...definition,
      ports: definition.ports.filter((port) => port.name !== portName),
    }));
  };
}

export function reorderModulePortMutator(moduleName: string, portName: string, direction: 'up' | 'down') {
  return (circuit: CircuitJson): CircuitJson => updateDefinition(circuit, moduleName, (definition) => {
    const ports = [...definition.ports];
    const index = ports.findIndex((port) => port.name === portName);
    if (index < 0) return definition;
    const side = ports[index]!.side;
    const candidates = ports.map((port, i) => ({ port, index: i })).filter(({ port }) => port.side === side);
    const local = candidates.findIndex(({ index: candidateIndex }) => candidateIndex === index);
    const target = direction === 'up' ? local - 1 : local + 1;
    if (local < 0 || target < 0 || target >= candidates.length) return definition;
    const otherIndex = candidates[target]!.index;
    [ports[index], ports[otherIndex]] = [ports[otherIndex]!, ports[index]!];
    return { ...definition, ports: ports.map((port, i) => ({ ...port, order: i })) };
  });
}

export const defaultModulePort = (direction: Direction, name: string): PortJson => ({
  name,
  direction,
  width: 1,
  role: 'data',
  side: direction === 'output' ? 'right' : 'left',
});
