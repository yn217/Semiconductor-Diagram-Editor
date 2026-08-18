/**
 * CDC 検査のための信号グラフ (仕様書 §9)。
 *
 * 意味モデルから「どの端子からどの端子へ信号が流れるか」を取り出す。
 * Net は無向のデータだが、Port の direction を使って向きを与える。
 *
 * 分類の要点:
 *   - 順序素子 (FF、Synchronizer、メモリ) は信号の流れを **せき止める**
 *   - 組合せ素子 (ゲート、MUX、Logic Cloud) は素通しする
 *
 * Logic Cloud は中身が分からないので、保守的に「組合せ論理あり」とみなす。
 * これは仕様書 §9 が明示的に要求している扱い。
 */

import type { ModuleModel, SymbolModel } from '../model/semantic';

/** Symbol の性質。CDC 判定の分岐はすべてここに集約する。 */
export type SymbolKind =
  | 'sequential'
  | 'combinational'
  | 'synchronizer'
  | 'async-fifo'
  | 'gray-converter'
  | 'memory'
  | 'clock'
  | 'passthrough'
  | 'opaque';

export function classify(symbol: SymbolModel): SymbolKind {
  const v = symbol.variant ?? '';

  switch (symbol.type) {
    case 'ff':
      // エッジ検出器は内部に FF を持つが、出力はパルスなので順序素子扱い
      return 'sequential';

    case 'cdc':
      if (v === 'synchronizer' || v === '' || v === 'default') return 'synchronizer';
      if (v === 'async-fifo') return 'async-fifo';
      if (v === 'binary-gray' || v === 'gray-binary') return 'gray-converter';
      if (v === 'pulse-sync') return 'synchronizer';
      return 'synchronizer';

    case 'memory':
      return v === 'async-fifo' ? 'async-fifo' : 'memory';

    case 'logic':
      // Rising/Falling/Both は内部に FF を持つので順序素子
      if (v.endsWith('-edge')) return 'sequential';
      return 'combinational';

    case 'mux':
      return 'combinational';

    case 'clock':
      return 'clock';

    case 'io':
    case 'junction':
    case 'bus':
      return 'passthrough';

    case 'module':
      // 中身が展開できない Module は素性が分からない
      return 'opaque';

    default:
      return 'opaque';
  }
}

/** グラフの節点。1つの Symbol の1つの Port。 */
export interface Terminal {
  /** `instanceName.portName`。`$self.portName` は Module 境界。 */
  key: string;
  instance: string;
  port: string;
  symbol: SymbolModel | undefined;
  kind: SymbolKind;
  role: string | undefined;
}

export interface SignalGraph {
  module: ModuleModel;
  /** 端子 key → その端子から到達できる端子。信号の流れる向き。 */
  successors: ReadonlyMap<string, string[]>;
  terminals: ReadonlyMap<string, Terminal>;
  /** Symbol 内部の通過関係 (入力 → 出力)。 */
  through: ReadonlyMap<string, string[]>;
}

export function buildSignalGraph(module: ModuleModel): SignalGraph {
  const terminals = new Map<string, Terminal>();
  const successors = new Map<string, string[]>();
  const through = new Map<string, string[]>();

  const add = (from: string, to: string, map: Map<string, string[]>) => {
    const list = map.get(from) ?? [];
    if (!list.includes(to)) list.push(to);
    map.set(from, list);
  };

  const register = (instance: string, port: string, symbol: SymbolModel | undefined): string => {
    const key = `${instance}.${port}`;
    if (!terminals.has(key)) {
      terminals.set(key, {
        key,
        instance,
        port,
        symbol,
        kind: symbol ? classify(symbol) : 'passthrough',
        role: symbol?.portsByName.get(port)?.role ?? module.portsByName.get(port)?.role,
      });
    }
    return key;
  };

  // --- Symbol 内部の通過関係 -----------------------------------------------
  for (const symbol of module.symbols) {
    if (!symbol.enabled) continue;

    const inputs = symbol.ports.filter((p) => p.direction !== 'output');
    const outputs = symbol.ports.filter((p) => p.direction !== 'input');

    for (const inPort of inputs) {
      const from = register(symbol.instanceName, inPort.name, symbol);
      for (const outPort of outputs) {
        const to = register(symbol.instanceName, outPort.name, symbol);
        add(from, to, through);
        // クロック入力は信号経路ではない。ここを繋ぐと全ての FF が
        // クロック経由で繋がってしまい、解析が意味を成さなくなる
        if (inPort.role === 'clock' || inPort.role === 'reset') continue;
        add(from, to, successors);
      }
    }
  }

  // --- Net による接続 -------------------------------------------------------
  for (const net of module.nets) {
    if (!net.enabled) continue;

    const sources: string[] = [];
    const sinks: string[] = [];

    for (const e of net.endpoints) {
      const instance = e.endpoint.instance;
      const port = e.endpoint.port;

      if (e.target.kind === 'self-port') {
        const key = register('$self', port, undefined);
        // Module の input は内部から見れば源、output は吸い込み
        (e.target.port.direction === 'input' ? sources : sinks).push(key);
        continue;
      }

      const symbol = e.target.kind === 'symbol-port' ? e.target.symbol : e.target.symbol;
      const key = register(instance, port, symbol);
      const direction =
        e.target.kind === 'symbol-port' ? e.target.port.direction : 'input';
      (direction === 'output' ? sources : sinks).push(key);
    }

    for (const from of sources) {
      for (const to of sinks) add(from, to, successors);
    }
  }

  return { module, successors, terminals, through };
}

/** その端子で信号が止まるか (順序素子の出力側)。 */
export function isSequentialBoundary(t: Terminal): boolean {
  return t.kind === 'sequential' || t.kind === 'synchronizer' || t.kind === 'memory';
}
