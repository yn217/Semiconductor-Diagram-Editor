# R5 Design Note — 残りSymbolのGeometry Engine移行

## 1. 前提調査（実装前の裏取り）

`grep`で全Symbol Def（`src/core/symbols/defs/*.ts`）のport `side`値を確認した結果、
**diagonal side（`bottom-left`/`bottom-right`）を実際に使うport定義は皆無**
（`geometry.ts`の`pointOnSide()`ヘルパーに定義があるだけで、どのsymbol defも
呼び出していない）。全symbol defのportは`left`/`right`/`top`/`bottom`の
4方向のみを使う。

これは重要な発見：`computeConnectionPinGeometry()`（R2で実装、
`src/core/symbols/geometry.ts`）の`SIDE_TO_NORMAL`マップは4方向のみを
カバーしており、diagonal sideには対応しない
（`SIDE_TO_NORMAL[side] ?? {x:0,y:0}`で零ベクトルにフォールバックし、
`assertRoutingV2PortComplete`が例外を投げる）。しかし実際にはdiagonal side
を使うportが存在しないため、**全symbol typeが安全にv2昇格できる**。

## 2. 対象

`src/core/symbols/registry.ts`の`ROUTING_V2_SYMBOL_TYPES`を拡張する:

| type | 現状 | 昇格後 | 備考 |
|---|---|---|---|
| mux | v2（既存） | v2 | 変更なし |
| ff (dff系variant) | v2（既存） | v2 | 変更なし |
| ff (latch variant) | v1（意図的） | **v1のまま** | R2設計doc §2.2の判断を維持（levelSensitiveでnormalの意味論的位置づけが未整理のため、本フェーズでは触れない） |
| logic (gates/cloud/arithmetic共有) | v1 | v2 | 全てdistributeOnSide/明示left-right-top-bottomのみ使用、確認済み |
| memory | v1 | v2 | 同上 |
| cdc | v1 | v2 | 同上（custom配置だがside値は4方向のみ） |
| clock | v1 | v2 | 同上 |
| io | v1 | v2 | 同上 |
| junction | v1 | v2 | 4点十字（left/right/top/bottom）のみ、diagonal未使用 |
| bus | v1 | v2 | left/right のみ |
| module, legend, region | v1のまま | v1のまま | 電気的symbolではない（枠・注釈・領域）。Module境界のport配置は`layout.ts`の`placeModulePorts()`という別経路（本フェーズでは触れない、Migration Table通りR5後続スコープ） |

## 3. 実装

```ts
// registry.ts
export const ROUTING_V2_SYMBOL_TYPES = new Set<string>([
  'mux', 'ff', 'logic', 'memory', 'cdc', 'clock', 'io', 'junction', 'bus',
]);

export function routingGeometryVersionFor(type: string, variant: string): 1 | 2 {
  if (type === 'ff') return variant.startsWith('dff') ? 2 : 1; // latchはv1のまま
  return ROUTING_V2_SYMBOL_TYPES.has(type) ? 2 : 1;
}
```

## 4. Acceptance

- 既存の全テストが無改修でPASS（v2化はGeometry Engineへ`normal`/`minimumLead`が
  追加されるだけで、既存の`rect`/`ports.at`等の座標値は一切変わらないため、
  既存のSVGスナップショット的なテストは影響を受けないはず）
- 新規: 昇格した各typeについて、少なくとも1つのsample circuit経由で
  `assertRoutingV2PortComplete`が例外を投げないことを確認する
  （実際に`layoutDiagram()`を実行し、例外なく完走することで間接的に検証）
- 新規: 昇格後、既存sample circuit（`examples/feature-showcase/circuits/*.json`、
  `examples/circuit.json`）のレンダリングSVGが**1px も変わらない**ことを確認
  （既存の`svgExport`を使い、昇格前後でdiffを取る）
- Router v1/mixed pathの既存挙動は無変更（v2昇格したsymbol同士のnetは
  Router v2パスへ切り替わるため、既存の配線経路が変わる可能性はある —
  これは意図的な変更であり、「経路が変わらないこと」は保証しない。
  保証するのは「symbol自体の形状・サイズ・port絶対座標が変わらないこと」）

## 5. 明示的に含めないもの

- Module境界（Module Port）のv2化 — `layout.ts`の`placeModulePorts()`という
  別経路であり、本フェーズの対象外（将来的にR6以降で検討）
- `bus`/`junction`のkeep-out margin調整等の見た目改善 — 別フェーズ
- latch のv2昇格判断の見直し — 別フェーズ（levelSensitive symbolの
  port方向意味論を再整理してから判断する）
