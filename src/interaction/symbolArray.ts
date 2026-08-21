import type { CircuitJson, SymbolJson } from '../core/model/types';

export interface RepeatSymbolOptions {
  moduleName: string;
  templateId: string;
  rows: number;
  columns: number;
  spacingX: number;
  spacingY: number;
  namePattern?: string;
}

function formatName(pattern: string, n: number, row: number, column: number): string {
  return pattern.replaceAll('{n}', String(n)).replaceAll('{row}', String(row)).replaceAll('{col}', String(column));
}

/** Clone a template symbol deterministically; never copies Nets. */
export function repeatSymbolMutator(options: RepeatSymbolOptions): (current: CircuitJson) => CircuitJson {
  return (current) => {
    const moduleIndex = current.moduleDefinitions.findIndex((module) => module.moduleName === options.moduleName);
    if (moduleIndex < 0) return current;
    const module = current.moduleDefinitions[moduleIndex]!;
    const template = module.symbols.find((symbol) => symbol.id === options.templateId);
    if (!template) return current;
    const rows = Math.max(1, Math.min(64, Math.floor(options.rows)));
    const columns = Math.max(1, Math.min(64, Math.floor(options.columns)));
    if (rows * columns > 1024) return current;
    const usedIds = new Set(current.moduleDefinitions.flatMap((item) => item.symbols.map((symbol) => symbol.id)));
    const usedNames = new Set(module.symbols.map((symbol) => symbol.instanceName));
    const pattern = options.namePattern ?? `${template.instanceName}_{n}`;
    const copies: SymbolJson[] = [];
    let n = 0;
    for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) {
      let id = `${template.id}_r${row}c${column}`;
      let suffix = 2;
      while (usedIds.has(id)) id = `${template.id}_r${row}c${column}_${suffix++}`;
      usedIds.add(id);
      let instanceName = formatName(pattern, n++, row, column);
      suffix = 2;
      while (usedNames.has(instanceName)) instanceName = `${formatName(pattern, n - 1, row, column)}_${suffix++}`;
      usedNames.add(instanceName);
      copies.push({ ...structuredClone(template), id, instanceName, properties: { ...(template.properties ?? {}), arrayRow: row, arrayColumn: column, arrayX: column * options.spacingX, arrayY: row * options.spacingY } });
    }
    const moduleDefinitions = [...current.moduleDefinitions];
    moduleDefinitions[moduleIndex] = { ...module, symbols: [...module.symbols, ...copies] };
    return { ...current, moduleDefinitions };
  };
}
