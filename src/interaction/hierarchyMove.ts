/**
 * Symbol の Module Definition 間移動。
 *
 * owner は独立フィールドではなく、ModuleDefinitionJson.symbols の包含関係で表す。
 * UI の Drag 中はこの純粋関数で検証だけを行い、Drop 時にだけ circuit を置換する。
 * Instance 行への Drop も、その Instance が参照する Module Definition の編集として扱う。
 */

import { parseEndpoint, SELF } from '../core/model/endpoints';
import type { CircuitJson, ModuleDefinitionJson, NetJson, SymbolJson } from '../core/model/types';

export type HierarchyMoveErrorCode =
  | 'empty-selection'
  | 'unknown-symbol'
  | 'unknown-destination'
  | 'same-module'
  | 'locked-symbol'
  | 'duplicate-instance-name'
  | 'hierarchy-cycle'
  | 'cross-hierarchy-connection'
  | 'invalid-connection'
  | 'duplicate-net-name';

export interface HierarchyMoveError {
  code: HierarchyMoveErrorCode;
  message: string;
}

export interface HierarchyMovePlan {
  symbolIds: string[];
  destinationModuleName: string;
  sourceModuleNames: string[];
  /** 選択要素だけで閉じており、Symbol と一緒に移動できる Net。 */
  netsToMove: Array<{ sourceModuleName: string; net: NetJson }>;
}

export type HierarchyMoveValidation =
  | { ok: true; plan: HierarchyMovePlan }
  | { ok: false; error: HierarchyMoveError };

export type HierarchyMoveResult =
  | { ok: true; circuit: CircuitJson; plan: HierarchyMovePlan }
  | { ok: false; error: HierarchyMoveError };

interface LocatedSymbol {
  module: ModuleDefinitionJson;
  symbol: SymbolJson;
}

export function validateHierarchyMove(
  circuit: CircuitJson,
  requestedIds: readonly string[],
  destinationModuleName: string,
): HierarchyMoveValidation {
  const symbolIds = [...new Set(requestedIds)];
  if (symbolIds.length === 0) {
    return failure('empty-selection', '移動するシンボルが選択されていません');
  }

  const destination = circuit.moduleDefinitions.find((d) => d.moduleName === destinationModuleName);
  if (!destination) {
    return failure('unknown-destination', `移動先 Module Definition "${destinationModuleName}" がありません`);
  }

  const located = new Map<string, LocatedSymbol>();
  for (const module of circuit.moduleDefinitions) {
    for (const symbol of module.symbols ?? []) {
      if (symbolIds.includes(symbol.id) && !located.has(symbol.id)) located.set(symbol.id, { module, symbol });
    }
  }
  const missing = symbolIds.find((id) => !located.has(id));
  if (missing) return failure('unknown-symbol', `シンボル "${missing}" が見つかりません`);

  if ([...located.values()].every((v) => v.module.moduleName === destinationModuleName)) {
    return failure('same-module', `すでに ${destinationModuleName} に所属しています`);
  }

  for (const { symbol } of located.values()) {
    const locked = symbol['locked'] === true || symbol.properties?.['locked'] === true || symbol.properties?.['readOnly'] === true;
    if (locked) return failure('locked-symbol', `${symbol.instanceName} はロックされているため移動できません`);
  }

  const movingInstanceNames = new Set([...located.values()].map((v) => v.symbol.instanceName));
  const destinationNames = new Set(
    (destination.symbols ?? [])
      .filter((s) => !symbolIds.includes(s.id))
      .map((s) => s.instanceName),
  );
  const duplicate = [...movingInstanceNames].find((name) => destinationNames.has(name));
  if (duplicate) {
    return failure('duplicate-instance-name', `${destinationModuleName} には instanceName "${duplicate}" が既にあります`);
  }
  if (movingInstanceNames.size !== located.size) {
    return failure('duplicate-instance-name', '選択したシンボル同士の instanceName が重複しています');
  }

  const movingEdges = new Set(
    [...located.values()]
      .filter((v) => v.symbol.moduleName)
      .map((v) => `${v.module.moduleName}\u0000${v.symbol.id}`),
  );
  for (const { symbol } of located.values()) {
    if (!symbol.moduleName) continue;
    if (symbol.moduleName === destinationModuleName || reachesModule(circuit, symbol.moduleName, destinationModuleName, movingEdges)) {
      return failure(
        'hierarchy-cycle',
        `${symbol.instanceName} を ${destinationModuleName} へ移動すると階層循環が発生します`,
      );
    }
  }

  const netsToMove: HierarchyMovePlan['netsToMove'] = [];
  for (const source of uniqueModules(located)) {
    const selectedInSource = new Set(
      [...located.values()]
        .filter((v) => v.module.moduleName === source.moduleName)
        .map((v) => v.symbol.instanceName),
    );
    for (const net of source.nets ?? []) {
      const endpointInstances: string[] = [];
      for (const raw of net.endpoints ?? []) {
        const parsed = parseEndpoint(raw);
        if (!parsed.ok) {
          return failure('invalid-connection', `${source.moduleName}.${net.name} に解析できない接続があります`);
        }
        endpointInstances.push(parsed.endpoint.instance);
      }
      if (!endpointInstances.some((name) => selectedInSource.has(name))) continue;

      const crossesBoundary = endpointInstances.some(
        (name) => name === SELF || !selectedInSource.has(name),
      );
      if (crossesBoundary) {
        const count = endpointInstances.filter((name) => name === SELF || !selectedInSource.has(name)).length;
        return failure(
          'cross-hierarchy-connection',
          `${source.moduleName}.${net.name}: ${count} connection(s) が移動先階層をまたぐため移動できません`,
        );
      }
      netsToMove.push({ sourceModuleName: source.moduleName, net });
    }
  }

  const destinationNetNames = new Set(destination.nets.map((n) => n.name));
  for (const { net } of netsToMove) {
    if (destinationNetNames.has(net.name)) {
      return failure('duplicate-net-name', `${destinationModuleName} には Net "${net.name}" が既にあります`);
    }
    destinationNetNames.add(net.name);
  }

  return {
    ok: true,
    plan: {
      symbolIds,
      destinationModuleName,
      sourceModuleNames: [...new Set([...located.values()].map((v) => v.module.moduleName))],
      netsToMove,
    },
  };
}

export function moveSymbolsToModule(
  circuit: CircuitJson,
  symbolIds: readonly string[],
  destinationModuleName: string,
): HierarchyMoveResult {
  const validation = validateHierarchyMove(circuit, symbolIds, destinationModuleName);
  if (!validation.ok) return validation;
  const { plan } = validation;
  const ids = new Set(plan.symbolIds);
  const movedSymbols = circuit.moduleDefinitions.flatMap((d) => d.symbols.filter((s) => ids.has(s.id)));
  const movedNetKeys = new Set(plan.netsToMove.map((v) => `${v.sourceModuleName}\u0000${v.net.name}`));

  const moduleDefinitions = circuit.moduleDefinitions.map((module) => {
    const isDestination = module.moduleName === destinationModuleName;
    const symbols = module.symbols.filter((s) => !ids.has(s.id));
    const nets = module.nets.filter((n) => !movedNetKeys.has(`${module.moduleName}\u0000${n.name}`));
    return {
      ...module,
      symbols: isDestination ? [...symbols, ...movedSymbols] : symbols,
      nets: isDestination ? [...nets, ...plan.netsToMove.map((v) => v.net)] : nets,
    };
  });

  return { ok: true, circuit: { ...circuit, moduleDefinitions }, plan };
}

function uniqueModules(located: ReadonlyMap<string, LocatedSymbol>): ModuleDefinitionJson[] {
  const out = new Map<string, ModuleDefinitionJson>();
  for (const { module } of located.values()) out.set(module.moduleName, module);
  return [...out.values()];
}

function reachesModule(
  circuit: CircuitJson,
  start: string,
  target: string,
  excludedEdges: ReadonlySet<string>,
): boolean {
  const defs = new Map(circuit.moduleDefinitions.map((d) => [d.moduleName, d]));
  const seen = new Set<string>();
  const visit = (name: string): boolean => {
    if (name === target) return true;
    if (seen.has(name)) return false;
    seen.add(name);
    const def = defs.get(name);
    if (!def) return false;
    return def.symbols.some((s) => {
      if (!s.moduleName || excludedEdges.has(`${name}\u0000${s.id}`)) return false;
      return visit(s.moduleName);
    });
  };
  return visit(start);
}

function failure(code: HierarchyMoveErrorCode, message: string): { ok: false; error: HierarchyMoveError } {
  return { ok: false, error: { code, message } };
}
