# R7 Design Note — Debug Overlay (dev-only 可視化)

## 1. スコープ

v2 symbol (routingGeometryVersion=2) の `routingKeepout` と各portの`normal`を
SVG上に可視化する、dev-only（`import.meta.env.DEV`）のトグル可能なオーバーレイ。
`Alt+G`で切替。

## 2. 設計原則（ARCHITECTURE_GATE.md §7の可視化レイヤーへの適用）

`__CAD_DEBUG__`が「RenderSceneの純粋な消費者であり、独自計算をしない」のと
同じ制約を、画面上の可視化コンポーネント`DebugOverlay.tsx`にも適用する。
App.tsxで`buildRenderScene(diagram.layout)`を`renderScene`という1つの
`useMemo`に集約し、`__CAD_DEBUG__`と`DebugOverlay`の両方がこの同一の
派生値を読む（別々に計算しない）。

## 3. `routingKeepout`の実データ化（前提修正）

R1〜R5では`SymbolGeometry.routingKeepout`が常に`undefined`のままだった
（「後続フェーズで実装」という明示的なTODOとして残されていた）。
本フェーズで`symbolGeometryOf()`が、v2 symbolについてのみ
`computeRoutingKeepout()`（Router (`orthogonal.ts`) が経路探索時に使う
のと全く同じ pure 関数）を呼んで埋めるよう修正した。

**これは「二重計算」ではない**：同一の決定論的関数を2箇所目から呼んでいる
だけであり、同じ入力に対して常に同じ出力を返すため、RouterとRenderSceneが
食い違うkeep-out値を持つことは構造上あり得ない。真に理想的な形は
Routerがこの値をRenderSceneから読むよう一本化することだが、それは
Router自体の大きな再設計を要するため本フェーズのスコープ外とする
（Migration Table的にはR9以降の技術的負債として認識しておく）。

## 4. 表示内容

- v2 symbolの`routingKeepout`：オレンジの破線矩形
- 各portの`normal`：出射方向を示す矢印（青、長さ16px固定、視覚的な目安）
- `minimumLead`：矢印上、その距離の点

## 5. 明示的に含めないもの

- Port corridorの可視化（`routingKeepout`同様、`corridors`は
  `SymbolGeometry`型に含まれていないため、まず型を拡張する必要がある — 
  別フェーズ）
- v1 symbolの可視化（v1はkeepout/normalの概念自体を持たない）
- Junction/Net経路の可視化
- 本番ビルドへの露出（`import.meta.env.DEV`ガードにより開発ビルドのみ）

## 6. Acceptance

- 実ブラウザで`Alt+G`によりoverlayが表示/非表示切り替わることを確認済み
  （`.debug-overlay__keepout`が5個描画される = 現在のsample circuitのv2
  symbol数と一致）
- 既存全テストが無改修でPASS（`routingKeepout`のundefined前提テストは
  v2/v1で分岐する形に更新）
