/**
 * Insert Ribbon (仕様: Insert Ribbon + Symbol Preview Renderer フェーズ)。
 *
 * 新規 Symbol を現在のModuleへ追加する。配置(位置)は与えない —
 * net未接続のSymbolは`layoutModule()`が自動的に左端レイヤーへ置く
 * (src/core/layout/layout.ts の `placeChildren`/`assignLayers`、
 * トポロジー駆動で決定論的)ため、ここではドキュメントへ追記するだけでよい。
 */

import type { CircuitJson, ModuleDefinitionJson, SymbolJson, SymbolType } from '../core/model/types';

export interface InsertSymbolSpec {
  type: SymbolType;
  variant?: string;
  /** 表示用ラベル。id/instanceNameの接頭辞にも使う。 */
  shortName: string;
  properties?: Record<string, unknown>;
}

/**
 * `moduleName`のModule内で衝突しない instanceName/id を生成する。
 * `u_<shortName><N>`形式、Nは0から昇順で最初に空いている番号。
 */
function nextInstanceName(module: ModuleDefinitionJson, shortName: string): string {
  const used = new Set(module.symbols.map((s) => s.instanceName));
  let n = 0;
  while (used.has(`u_${shortName}${n}`)) n++;
  return `u_${shortName}${n}`;
}

/** 全Module横断で衝突しない id を生成する。 */
function nextSymbolId(circuit: CircuitJson, shortName: string): string {
  const used = new Set(circuit.moduleDefinitions.flatMap((m) => m.symbols.map((s) => s.id)));
  let n = 1;
  while (used.has(`${shortName}-${String(n).padStart(3, '0')}`)) n++;
  return `${shortName}-${String(n).padStart(3, '0')}`;
}

/**
 * `editCircuit()`へ渡す純粋な mutate 関数を作る。
 * `targetModuleName`が現在のCircuitJsonに存在しなければ何もしない
 * (呼び出し元がModule切り替え中などで一時的に不整合な場合の安全弁)。
 */
export function insertSymbolMutator(
  targetModuleName: string,
  spec: InsertSymbolSpec,
): (current: CircuitJson) => CircuitJson {
  return (current: CircuitJson): CircuitJson => {
    const moduleIndex = current.moduleDefinitions.findIndex((m) => m.moduleName === targetModuleName);
    if (moduleIndex === -1) return current;

    const targetModule = current.moduleDefinitions[moduleIndex]!;
    const instanceName = nextInstanceName(targetModule, spec.shortName);
    const id = nextSymbolId(current, spec.shortName);

    const newSymbol: SymbolJson = {
      id,
      type: spec.type,
      instanceName,
      ...(spec.variant ? { variant: spec.variant } : {}),
      ...(spec.properties ? { properties: spec.properties } : {}),
    };

    const moduleDefinitions = [...current.moduleDefinitions];
    moduleDefinitions[moduleIndex] = { ...targetModule, symbols: [...targetModule.symbols, newSymbol] };

    return { ...current, moduleDefinitions };
  };
}
