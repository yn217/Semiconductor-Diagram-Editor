/**
 * 生成回路 (仕様書 §5.3)。
 *
 * PE 配列などは1つ1つ書き下すと JSON が膨れるので、`symbol-array` で
 * まとめて宣言し、`array-interconnect` で隣接接続を生成する。
 * prefix network (Kogge-Stone 等) は `generated-circuit` として生成する。
 *
 * 展開は意味モデルを組む **前** に行う。以降のレイヤから見れば、
 * 手で書かれた Symbol と区別が付かない普通の Symbol / Net になる。
 */

import type { IssueCollector } from '../issues/issues';
import type { CircuitJson, ModuleDefinitionJson, NetJson, SymbolJson } from './types';

export interface ExpansionResult {
  circuit: CircuitJson;
  /** 生成した Symbol と Net の数。Status に出す。 */
  generated: { symbols: number; nets: number };
}

/**
 * 生成系 Symbol を展開した circuit を返す。
 * 元の circuit は変更しない。
 */
export function expandGenerated(circuit: CircuitJson, issues: IssueCollector): ExpansionResult {
  const out = structuredClone(circuit);
  let symbols = 0;
  let nets = 0;

  for (const module of out.moduleDefinitions ?? []) {
    const expandedSymbols: SymbolJson[] = [];
    const expandedNets: NetJson[] = [...(module.nets ?? [])];

    for (const symbol of module.symbols ?? []) {
      const result = issues.isolate(
        'generated',
        { scope: 'symbol', entityId: symbol.id, moduleName: module.moduleName },
        () => expandSymbol(symbol, module, issues),
      );

      if (!result) {
        expandedSymbols.push(symbol);
        continue;
      }

      expandedSymbols.push(...result.symbols);
      expandedNets.push(...result.nets);
      if (result.symbols.length > 1 || result.nets.length > 0) {
        symbols += result.symbols.length;
        nets += result.nets.length;
      }
    }

    module.symbols = expandedSymbols;
    module.nets = expandedNets;
  }

  return { circuit: out, generated: { symbols, nets } };
}

interface Expanded {
  symbols: SymbolJson[];
  nets: NetJson[];
}

function expandSymbol(
  symbol: SymbolJson,
  module: ModuleDefinitionJson,
  issues: IssueCollector,
): Expanded {
  if (symbol.type === 'symbol-array') return expandArray(symbol, issues);
  if (symbol.type === 'generated-circuit') return expandGeneratedCircuit(symbol, module, issues);
  return { symbols: [symbol], nets: [] };
}

// ---------------------------------------------------------------- symbol-array

/**
 * `symbol-array` を展開する。
 *
 * ```json
 * { "id": "pe", "type": "symbol-array", "instanceName": "u_pe",
 *   "properties": {
 *     "element": { "type": "module", "moduleDefinition": "pe" },
 *     "rows": 4, "columns": 4,
 *     "interconnect": [{ "direction": "east", "from": "OUT_E", "to": "IN_W" }]
 *   } }
 * ```
 *
 * 生成された要素の instanceName は `u_pe_r0c1` の形になる。
 */
function expandArray(symbol: SymbolJson, issues: IssueCollector): Expanded {
  const props = symbol.properties ?? {};
  const element = props['element'] as Partial<SymbolJson> | undefined;

  const rows = countOf(props['rows'], 1);
  const columns = countOf(props['columns'], countOf(props['count'], 1));

  if (!element || typeof element.type !== 'string') {
    issues.error({
      scope: 'symbol',
      code: 'array-missing-element',
      message: `symbol-array "${symbol.instanceName}" に element が無い`,
      action: 'skip',
      entityId: symbol.id,
    });
    return { symbols: [], nets: [] };
  }

  if (rows * columns > 4096) {
    issues.error({
      scope: 'symbol',
      code: 'array-too-large',
      message: `symbol-array "${symbol.instanceName}" の要素数が多すぎる (${rows}×${columns})`,
      action: 'skip',
      entityId: symbol.id,
    });
    return { symbols: [], nets: [] };
  }

  const symbols: SymbolJson[] = [];
  const name = (r: number, c: number) =>
    rows === 1 ? `${symbol.instanceName}_${c}` : `${symbol.instanceName}_r${r}c${c}`;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      symbols.push({
        ...element,
        id: `${symbol.id}__${r}_${c}`,
        type: element.type as SymbolJson['type'],
        instanceName: name(r, c),
        properties: {
          ...(element.properties ?? {}),
          // 配置制約 (prefix-grid / grid) が使う格子座標
          row: r,
          column: c,
          arrayId: symbol.id,
        },
        ...(symbol.presentation ? { presentation: symbol.presentation } : {}),
      } as SymbolJson);
    }
  }

  const nets = buildInterconnect(symbol, props['interconnect'], rows, columns, name, issues);
  return { symbols, nets };
}

interface InterconnectSpec {
  direction: 'east' | 'west' | 'north' | 'south';
  from: string;
  to: string;
  /** 端で折り返して環にするか。 */
  wrap?: boolean;
}

/**
 * `array-interconnect`: 隣接要素どうしを繋ぐ Net を生成する (仕様書 §5.3)。
 * 端の要素は接続先が無いので繋がない (wrap 指定があれば反対端へ回す)。
 */
function buildInterconnect(
  symbol: SymbolJson,
  raw: unknown,
  rows: number,
  columns: number,
  name: (r: number, c: number) => string,
  issues: IssueCollector,
): NetJson[] {
  if (!Array.isArray(raw)) return [];

  const nets: NetJson[] = [];

  for (const [i, item] of raw.entries()) {
    const spec = item as Partial<InterconnectSpec>;
    if (!spec.direction || !spec.from || !spec.to) {
      issues.warn({
        scope: 'net',
        code: 'interconnect-incomplete',
        message: `symbol-array "${symbol.instanceName}" の interconnect[${i}] に direction/from/to が揃っていない`,
        action: 'skip',
        entityId: symbol.id,
      });
      continue;
    }

    const delta = DELTAS[spec.direction];
    if (!delta) {
      issues.warn({
        scope: 'net',
        code: 'interconnect-bad-direction',
        message: `未知の direction: ${String(spec.direction)}`,
        action: 'skip',
        entityId: symbol.id,
      });
      continue;
    }

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        let nr = r + delta.dr;
        let nc = c + delta.dc;

        if (spec.wrap === true) {
          nr = (nr + rows) % rows;
          nc = (nc + columns) % columns;
        } else if (nr < 0 || nr >= rows || nc < 0 || nc >= columns) {
          // 端は繋がない
          continue;
        }

        nets.push({
          name: `${symbol.instanceName}_${spec.direction}_${r}_${c}`,
          endpoints: [`${name(r, c)}.${spec.from}`, `${name(nr, nc)}.${spec.to}`],
        });
      }
    }
  }

  return nets;
}

const DELTAS: Record<string, { dr: number; dc: number }> = {
  east: { dr: 0, dc: 1 },
  west: { dr: 0, dc: -1 },
  south: { dr: 1, dc: 0 },
  north: { dr: -1, dc: 0 },
};

// ---------------------------------------------------------------- generated-circuit

/**
 * `generated-circuit` を展開する。今は prefix network に対応する。
 *
 * ```json
 * { "id": "ks", "type": "generated-circuit", "instanceName": "u_ks",
 *   "properties": { "generator": "kogge-stone", "width": 8 } }
 * ```
 */
function expandGeneratedCircuit(
  symbol: SymbolJson,
  module: ModuleDefinitionJson,
  issues: IssueCollector,
): Expanded {
  const props = symbol.properties ?? {};
  const generator = typeof props['generator'] === 'string' ? props['generator'] : '';

  switch (generator) {
    case 'kogge-stone':
    case 'brent-kung':
    case 'sklansky':
      return prefixNetwork(symbol, generator, issues);
    default:
      issues.error({
        scope: 'symbol',
        code: 'unknown-generator',
        message: `generated-circuit "${symbol.instanceName}" の generator が未対応: "${generator}"`,
        action: 'placeholder',
        entityId: symbol.id,
        moduleName: module.moduleName,
      });
      return { symbols: [], nets: [] };
  }
}

/**
 * Prefix network を生成する (仕様書 §5.3 の prefix network)。
 *
 * Kogge-Stone は各段で `2^stage` 離れたビットと結合する。
 * 生成した各ノードは `stage` / `bit` を properties に持ち、
 * `prefix-grid` 制約 (§7.1) がそれを見て格子状に並べる。
 */
function prefixNetwork(
  symbol: SymbolJson,
  generator: string,
  issues: IssueCollector,
): Expanded {
  const props = symbol.properties ?? {};
  const width = countOf(props['width'], 8);

  if (width < 2 || width > 128) {
    issues.error({
      scope: 'symbol',
      code: 'prefix-bad-width',
      message: `prefix network "${symbol.instanceName}" の width が範囲外: ${width}`,
      action: 'skip',
      entityId: symbol.id,
    });
    return { symbols: [], nets: [] };
  }

  const stages = Math.ceil(Math.log2(width));
  const symbols: SymbolJson[] = [];
  const nets: NetJson[] = [];

  /** 各ビットの、現時点で最新のノード名。段が進むごとに更新する。 */
  const current: string[] = [];
  for (let b = 0; b < width; b++) current[b] = `${symbol.instanceName}_in${b}`;

  // 入力段
  for (let b = 0; b < width; b++) {
    symbols.push(node(symbol, 'in', 0, b, 'PG'));
  }

  for (let s = 0; s < stages; s++) {
    const span = spanOf(s);

    for (let b = 0; b < width; b++) {
      const partner = b - span;
      if (partner < 0) continue;
      if (!appliesAt(generator, b, span)) continue;

      const name = `${symbol.instanceName}_s${s + 1}b${b}`;
      symbols.push(node(symbol, `s${s + 1}b`, s + 1, b, 'PG'));

      // 上位側 (自分) と下位側 (partner) を結合する
      nets.push({
        name: `${name}_hi`,
        endpoints: [`${current[b]}.G`, `${name}.GI`],
      });
      nets.push({
        name: `${name}_lo`,
        endpoints: [`${current[partner]}.G`, `${name}.GJ`],
      });
      current[b] = name;
    }
  }

  return { symbols, nets };
}

/**
 * 段ごとの結合距離。
 * Kogge-Stone / Sklansky / Brent-Kung のいずれも 2^stage 離れたビットと結合する。
 * 違いは「どのビットで結合するか」(appliesAt) の方に現れる。
 */
function spanOf(stage: number): number {
  return 2 ** stage;
}

/** その段・そのビットで結合を行うか。 */
function appliesAt(generator: string, bit: number, span: number): boolean {
  switch (generator) {
    case 'kogge-stone':
      // 全ビットが毎段結合する。段数は少ないが配線が多い
      return true;
    case 'sklansky':
      // ブロック内の上半分だけが結合する
      return Math.floor(bit / span) % 2 === 1;
    case 'brent-kung':
      // 前半は上りツリー。ここでは上り部分のみを生成する
      return (bit + 1) % (span * 2) === 0;
    default:
      return true;
  }
}

function node(
  parent: SymbolJson,
  prefix: string,
  stage: number,
  bit: number,
  variant: string,
): SymbolJson {
  return {
    id: `${parent.id}__${prefix}${stage}_${bit}`,
    type: 'logic',
    variant: 'and',
    instanceName: stage === 0 ? `${parent.instanceName}_in${bit}` : `${parent.instanceName}_s${stage}b${bit}`,
    properties: {
      // prefix-grid 制約が読む格子座標 (§7.1)
      stage,
      bit,
      prefixRole: variant,
      generatedFrom: parent.id,
    },
    // 個々のノードはゲートだが、prefix network は構造そのものを見せるための図。
    // 既定の粒度 (rtl) で消えてしまうと、わざわざ書いた意味が無くなる
    presentation: { detailLevel: 'architecture' },
    ports: [
      { name: 'GI', direction: 'input', width: 1 },
      { name: 'GJ', direction: 'input', width: 1 },
      { name: 'G', direction: 'output', width: 1 },
    ],
  };
}

function countOf(v: unknown, fallback: number): number {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return Math.round(v);
  if (typeof v === 'string') {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return Math.round(n);
  }
  return fallback;
}
