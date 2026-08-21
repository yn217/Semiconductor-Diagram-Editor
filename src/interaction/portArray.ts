import type { CircuitJson, Direction, PortJson, PortRole, Side } from '../core/model/types';

export interface PortArrayOptions {
  moduleName: string;
  side: Side;
  count: number;
  direction: Direction;
  width?: number | string;
  role?: PortRole;
  namePattern?: string;
  startIndex?: number;
  pitch?: number;
  marginStart?: number;
  marginEnd?: number;
}

function nameFor(pattern: string, index: number): string {
  return pattern.replace(/\{n\}/g, String(index));
}

/** Add ordinary semantic Module ports; geometry-derived auto-connect is intentionally absent. */
export function createPortArrayMutator(options: PortArrayOptions): (current: CircuitJson) => CircuitJson {
  return (current) => {
    const moduleIndex = current.moduleDefinitions.findIndex((module) => module.moduleName === options.moduleName);
    if (moduleIndex < 0) return current;
    const definition = current.moduleDefinitions[moduleIndex]!;
    const count = Math.max(1, Math.min(256, Math.floor(options.count)));
    const start = Math.floor(options.startIndex ?? 0);
    const pattern = options.namePattern ?? `lane{n}`;
    const existing = new Set(definition.ports.map((port) => port.name));
    const generated: PortJson[] = [];
    for (let i = 0; i < count; i += 1) {
      const index = start + i;
      const base = nameFor(pattern, index);
      let name = base;
      let suffix = 2;
      while (existing.has(name)) name = `${base}_${suffix++}`;
      existing.add(name);
      generated.push({
        name,
        direction: options.direction,
        width: options.width ?? 1,
        role: options.role ?? 'data',
        side: options.side,
        order: definition.ports.length + i,
        arrayIndex: index,
        arraySide: options.side,
        arrayPitch: options.pitch,
        arrayMarginStart: options.marginStart,
        arrayMarginEnd: options.marginEnd,
      });
    }
    const moduleDefinitions = [...current.moduleDefinitions];
    moduleDefinitions[moduleIndex] = { ...definition, ports: [...definition.ports, ...generated] };
    return { ...current, moduleDefinitions };
  };
}
