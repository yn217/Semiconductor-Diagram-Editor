# R4 Design Note — Hyperedge / Junction / RenderScene拡張

## 1. 既存実態の確認（元spec `05_HYPEREDGE_JUNCTION.md` との差分）

元spec (`docs/05_HYPEREDGE_JUNCTION.md`) が要求する概念の多くは、実は
**v1ルーティング (`src/core/routing/orthogonal.ts`) に既に実装済み**：

- `routeNet()` (orthogonal.ts:65-165) — 出力側をtrunk、他をbranchとして扱う
  trunk-and-branches モデル（spec §2の`Net{endpoints,junctions,branches}`に相当）
- `placeJunctions()` (orthogonal.ts:1422) — 明示Junctionのみを配置し、
  単なる線の交差からは推測しない（spec §5 "Crossing != Junction" を既に満たす）
- `LayoutEdge.junctions: JunctionPlacement[]` (types.ts:78-89) — 安定id・座標・
  直径を持つ既存Junction型（spec §2の`Junction{id,position}`に相当）

**R4で新規に作る必要はない部分：** trunk/branchモデル自体、Crossing/Junction区別。
これらは既存実装をそのまま活用する。

## 2. R4で実際に不足している部分

1. **`RenderScene`が`nets`/`junctions`を持たない** — R1の設計doc自身が
   「R1時点では最小限（symbolsのみ）。R2+でNets/Junctions/Labelsを追加」と
   明記していたTODO。`__CAD_DEBUG__`/Element Mapが配線経路を一律に検査できない。
2. **v2-v2 fan-out（1つのv2 Symbolの出力が複数のv2 Symbolへ分岐する場合）が
   未検証** — R2/R3のテストは単一branch（MUX.Y→DFF.Dの1対1）のみ。
   `routeNet()`は元々複数branchをループ処理する設計だが、各branchが
   独立に`routeBranchV2`を呼ぶため、v2のkeep-out/lead-out制約が
   fan-out時も正しく機能するかは未確認。

## 3. スコープ

### 3.1 RenderSceneへのnets/junctions追加

```ts
// src/core/layout/types.ts に追加（既存フィールドは変更しない）
export interface NetRouteGeometry {
  netName: string;
  paths: Point[][];       // LayoutEdge.pathsをそのまま
  junctions: JunctionPlacement[];
  visible: boolean;
}

export interface RenderScene {
  symbols: SymbolGeometry[];
  nets: NetRouteGeometry[];   // 追加。既存のsymbolsは変更なし
}
```

`buildRenderScene()` (src/core/layout/renderScene.ts) で
`allEdges(layout.root)`（既存ヘルパー、types.ts:112-116）を使い、
LayoutEdgeを`NetRouteGeometry`へ変換するだけ（再計算なし、コピーのみ）。

`RenderScene.nets`を追加することで型が変わるため、`RenderScene`を
既存で構築している箇所（`tests/unit/geometryTypes.test.ts`のリテラル、
`renderScene.test.ts`）を確認し、必要な箇所だけ追従させる。

### 3.2 v2 fan-out検証

既存の`examples/circuit.json`にfan-outするv2-v2 netがなければ、
テスト内で最小限の合成シナリオ（1つのv2 MUXの出力を2つのv2 DFFへ接続）を
構築し、両方のbranchが個別にlead-out/keep-outを守ることを確認する
unit testを追加する。production回路への新規追加は行わない
（既存sample circuitは変更しない）。

## 4. 明示的に含めないもの

- Manual Junction位置のreroute間保持（`05_HYPEREDGE_JUNCTION.md` §4）—
  既存の`net.waypoints`による手動経路の仕組み（orthogonal.ts、finalize()内
  "手動 Waypoint があれば最初の経路に差し込む"）で概ね代替されており、
  Junction単位での独立した manual flag は本フェーズでは追加しない
  （既存機能で要求を満たしていない具体的な不満が確認できるまで、
  新規状態を追加しない）。
- Fan-out branchの joint optimization（trunk全体を1つの最適化問題として
  解く） — 各branch独立routingのままとする。既存v1もこの設計。
- Branch clarity/spacingの高度化（spec §7） — 別フェーズ。

## 5. Acceptance

- 既存全テストが無改修でPASS
- 新規: `buildRenderScene()`が`nets`を正しく含むことを確認するunit test
  （既存`renderScene.test.ts`の対応するdescribeブロックへ追加）
- 新規: v2-v2 fan-out（1 MUX→2 DFF相当）で両branchがlead-out/keep-out
  invariantを守ることを確認するunit test
- fixture不変性チェック実施
