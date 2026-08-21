/**
 * Insert Ribbonで常時表示するSymbolの一覧。
 *
 * 各エントリの`type`/`variant`/`properties`は`InsertSymbolSpec`
 * (src/interaction/symbolInsert.ts)としてそのまま`instantiate()`へ渡され、
 * Ribbon iconのプレビュー(`SymbolPreview`)と実際にCanvasへ挿入される
 * Symbolが完全に同じGeometry Engineを通る — アイコンだけ別に手描きしない。
 *
 * ドロップダウン詳細(仕様書の"▼"以下)は本フェーズのスコープ外。
 * まずは頻出Symbolを常時表示することを優先する。
 */

import type { InsertSymbolSpec } from '../interaction/symbolInsert';

export interface InsertPaletteItem extends InsertSymbolSpec {
  label: string;
}

export interface InsertPaletteGroup {
  title: string;
  items: InsertPaletteItem[];
}

export const INSERT_PALETTE: InsertPaletteGroup[] = [
  {
    title: 'ブロック',
    items: [
      { type: 'io', variant: 'input', shortName: 'in', label: 'Port In', properties: {} },
      { type: 'io', variant: 'output', shortName: 'out', label: 'Port Out', properties: {} },
      { type: 'io', variant: 'inout', shortName: 'io', label: 'Port InOut', properties: {} },
      { type: 'junction', shortName: 'jct', label: 'Junction', properties: {} },
      { type: 'constant', variant: 'default', shortName: 'const', label: 'Constant', properties: { value: 0, width: 1, radix: 'dec' } },
    ],
  },
  {
    title: 'ロジック',
    items: [
      { type: 'mux', variant: 'selector', shortName: 'mux', label: 'MUX', properties: { inputCount: 2, width: 1 } },
      { type: 'logic', variant: 'and', shortName: 'and', label: 'AND', properties: { width: 1 } },
      { type: 'logic', variant: 'or', shortName: 'or', label: 'OR', properties: { width: 1 } },
      { type: 'logic', variant: 'xor', shortName: 'xor', label: 'XOR', properties: { width: 1 } },
      { type: 'logic', variant: 'not', shortName: 'not', label: 'NOT', properties: { width: 1 } },
      { type: 'logic', variant: 'cmp', shortName: 'cmp', label: 'CMP', properties: { width: 8 } },
    ],
  },
  {
    title: 'FF / メモリ',
    items: [
      { type: 'ff', variant: 'dff', shortName: 'ff', label: 'DFF', properties: { width: 1 } },
      { type: 'ff', variant: 'dff-reset-enable', shortName: 'reg', label: 'Register', properties: { width: 8 } },
      { type: 'memory', variant: 'sram1p', shortName: 'sram', label: 'SRAM', properties: {} },
      { type: 'memory', variant: 'rom', shortName: 'rom', label: 'ROM', properties: {} },
      { type: 'memory', variant: 'fifo', shortName: 'fifo', label: 'FIFO', properties: {} },
      { type: 'clock', variant: 'icg', shortName: 'icg', label: 'ICG', properties: {} },
    ],
  },
  {
    title: 'CDC',
    items: [
      { type: 'cdc', variant: 'synchronizer', shortName: 'sync2', label: '2FF Sync', properties: { stages: 2 } },
      { type: 'cdc', variant: 'synchronizer', shortName: 'sync3', label: '3FF Sync', properties: { stages: 3 } },
      { type: 'cdc', variant: 'pulse-sync', shortName: 'psync', label: 'PulseSync', properties: {} },
      { type: 'cdc', variant: 'async-fifo', shortName: 'afifo', label: 'AsyncFIFO', properties: {} },
    ],
  },
  {
    title: '変換 / 検出',
    items: [
      { type: 'cdc', variant: 'binary-gray', shortName: 'b2g', label: 'B→G', properties: { width: 4 } },
      { type: 'cdc', variant: 'gray-binary', shortName: 'g2b', label: 'G→B', properties: { width: 4 } },
      { type: 'logic', variant: 'rising-edge', shortName: 'redge', label: 'Rise', properties: {} },
      { type: 'logic', variant: 'falling-edge', shortName: 'fedge', label: 'Fall', properties: {} },
    ],
  },
  {
    title: '注釈',
    items: [
      { type: 'legend', shortName: 'legend', label: 'Legend', properties: {} },
      { type: 'region', shortName: 'region', label: 'Region', properties: {} },
    ],
  },
];
