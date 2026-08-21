/**
 * 手動 Junction の追加 (仕様書 §7.4、GAP_CLOSURE_IMPLEMENTATION_SPEC.md §13.1)。
 *
 * 「net segmentをダブルクリックすると、クリック位置へ Junction を作成する」の
 * データ層。座標からどの segment/t かを決める幾何計算は呼び出し側
 * (DiagramView の hit-test) が行い、ここは Circuit JSON への追記だけを担う —
 * insertSymbolMutator (symbolInsert.ts) と同じ形の「純粋な mutate 関数を返す」
 * パターンに揃えてある。
 *
 * 初期 mode は `segment-relative` に固定する (§13.1: 「単なる crossing から
 * Junction を自動生成しない」「初期 mode は segment-relative」)。
 */

import type { CircuitJson, NetJson } from '../core/model/types';

/** 文書内で衝突しない Junction id を生成する (`jct-001` 形式)。 */
function nextJunctionId(circuit: CircuitJson): string {
  const used = new Set(
    circuit.moduleDefinitions.flatMap((m) => m.nets.flatMap((n) => (n.junctions ?? []).map((j) => j.id))),
  );
  let n = 1;
  while (used.has(`jct-${String(n).padStart(3, '0')}`)) n++;
  return `jct-${String(n).padStart(3, '0')}`;
}

/**
 * `moduleName` の `netName` へ、指定した segment/t の位置に segment-relative
 * Junction を1つ追加する `editCircuit()` 向け mutate 関数を作る。
 *
 * Module または Net が見つからない場合は何もしない (呼び出し元が Module 切替中
 * などで一時的に不整合な場合の安全弁。insertSymbolMutator と同じ方針)。
 */
export function addJunctionMutator(
  targetModuleName: string,
  netName: string,
  segment: number,
  t: number,
  at?: { x: number; y: number },
): (current: CircuitJson) => CircuitJson {
  return (current: CircuitJson): CircuitJson => {
    const moduleIndex = current.moduleDefinitions.findIndex((m) => m.moduleName === targetModuleName);
    if (moduleIndex === -1) return current;

    const targetModule = current.moduleDefinitions[moduleIndex]!;
    const netIndex = targetModule.nets.findIndex((n) => n.name === netName);
    if (netIndex === -1) return current;

    const id = nextJunctionId(current);
    const targetNet = targetModule.nets[netIndex]!;
    const nets: NetJson[] = [...targetModule.nets];
    nets[netIndex] = {
      ...targetNet,
      junctions: [...(targetNet.junctions ?? []), { id, mode: 'segment-relative', segment, t, ...(at ? { at } : {}) }],
    };

    const moduleDefinitions = [...current.moduleDefinitions];
    moduleDefinitions[moduleIndex] = { ...targetModule, nets };

    return { ...current, moduleDefinitions };
  };
}

/**
 * `moduleName` の `netName` にある Junction `junctionId` を、絶対座標 `at` へ
 * 移動する mutate 関数を作る (§13.2: 「ドラッグ確定時は mode: 'absolute' と
 * at を保存する」)。既に absolute な Junction の再ドラッグにも同じ経路を使う。
 */
export function moveJunctionMutator(
  targetModuleName: string,
  netName: string,
  junctionId: string,
  at: { x: number; y: number },
): (current: CircuitJson) => CircuitJson {
  return (current: CircuitJson): CircuitJson => {
    const moduleIndex = current.moduleDefinitions.findIndex((m) => m.moduleName === targetModuleName);
    if (moduleIndex === -1) return current;

    const targetModule = current.moduleDefinitions[moduleIndex]!;
    const netIndex = targetModule.nets.findIndex((n) => n.name === netName);
    if (netIndex === -1) return current;

    const targetNet = targetModule.nets[netIndex]!;
    const junctionIndex = (targetNet.junctions ?? []).findIndex((j) => j.id === junctionId);
    if (junctionIndex === -1) return current;

    const junctions = [...(targetNet.junctions ?? [])];
    junctions[junctionIndex] = { ...junctions[junctionIndex]!, mode: 'absolute', at, segment: undefined, t: undefined };

    const nets: NetJson[] = [...targetModule.nets];
    nets[netIndex] = { ...targetNet, junctions };

    const moduleDefinitions = [...current.moduleDefinitions];
    moduleDefinitions[moduleIndex] = { ...targetModule, nets };

    return { ...current, moduleDefinitions };
  };
}
