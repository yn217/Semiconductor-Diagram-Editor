/**
 * Schema拡張 (arithmetic/comparator/interconnect/prefix-network/structural) の
 * Symbol type エイリアス登録。
 *
 * これらは仕様書 §6 に専用シンボルデザインが定義されていない (Comparator/加算器は
 * 既に `type:'logic'` の variant として実装済み、interconnect/prefix-network/structural は
 * 概念上 bus/logic-gate/region の再利用で表現できる)。よって新規シンボル形状は作らず、
 * 既存 def を新しい type 名でも引けるようにするだけ (registry.lookup の type/variant 完全一致対応)。
 * JSON の `symbol.type` にこれらの値を書いても schema validation を通り、かつ描画できることが目的。
 */

import { lookup, register } from '../registry';
import type { SymbolDef } from '../types';
import type { SymbolType } from '../../model/types';

function alias(newType: SymbolType, newVariant: string, source: SymbolDef | undefined): SymbolDef | undefined {
  if (!source) return undefined;
  return { ...source, type: newType, variant: newVariant };
}

export function registerSchemaAliases(): void {
  const cmp = lookup('logic', 'cmp');
  const halfAdder = lookup('logic', 'half-adder');
  const fullAdder = lookup('logic', 'full-adder');
  const bus = lookup('bus', 'default');
  const region = lookup('region', 'default');
  const andGate = lookup('logic', 'and');

  const defs = [
    // arithmetic: 加算器を 'arithmetic' type でも引けるようにする
    alias('arithmetic', 'half-adder', halfAdder),
    alias('arithmetic', 'full-adder', fullAdder),
    alias('arithmetic', 'default', fullAdder),
    // comparator: 既存 CMP (type:'logic', variant:'cmp') のエイリアス
    alias('comparator', 'default', cmp),
    alias('comparator', 'cmp', cmp),
    // interconnect: 複数信号のまとめ配線という点で bus と同じ見た目を使う
    alias('interconnect', 'default', bus),
    // prefix-network: 各セルは論理ゲート (AND) で表現し、格子配置は
    // layout の `prefix-grid` constraint (既存) が担当する
    alias('prefix-network', 'default', andGate),
    alias('prefix-network', 'cell', andGate),
    // structural: 表示専用のグルーピングという意味で region と同じ見た目を使う
    alias('structural', 'default', region),
  ].filter((d): d is SymbolDef => d !== undefined);

  register(...defs);
}
