# Schematic Lint Engineアーキテクチャ

## 1. 設計方針

回路図品質の判定は、画像認識を標準経路にしない。
編集器が保持するJSON、DiagramLayout、SVG Geometry、Circuit Graphを入力として、決定的な計算を行う。

画像からは判定できるが、座標またはグラフから判定できない項目だけを、将来のVisionレビューへ渡す。

```text
1. JSON / Circuit Graph
2. Geometry Engine
3. SVG actual geometry
4. Vision review
```

## 2. コンポーネント境界

```text
Diagram JSON
      │
      ├──────────────┐
      ↓              ↓
Geometry Engine  Circuit Graph Engine
      │              │
      │              ├─ FF depth
      │              ├─ Fixed latency
      │              ├─ Reconvergence
      │              ├─ CDC
      │              └─ Signal flow
      │
      ├─ overlap
      ├─ crossing
      ├─ clearance
      ├─ alignment
      ├─ spacing
      └─ route metrics
             │
             ↓
      Schematic Lint
             │
             ├─ ERROR / WARNING / INFO
             ├─ Metrics
             └─ Problems / Overlay / CLI
```

### 2.1 Geometry Engine

Geometry Engineは、図面の見た目と空間関係だけを扱う。
回路の意味、FF段数、Clock Domainを推定しない。

入力：

- Symbol Bounds
- Symbol actual geometry
- Port anchor
- Label Bounds
- Net segment
- Junction
- Module Frame

出力：

- Rect、Segment、Pointの交差
- Clearance
- Crossing
- Bend
- Length
- Detour
- Alignment
- Spacing
- Grid error

### 2.2 Circuit Graph Engine

Circuit Graph Engineは、図面上の座標を直接解釈せず、回路構造と属性を扱う。
配線の長さや交差はGeometry Engineの責務とする。

入力：

- Module
- Symbol
- Port
- Net
- Clock Domain
- Latency metadata
- Hierarchy path

出力：

- Directed Graph
- Driver / Sink
- FF depth
- Stage index
- Fixed latency
- Reconvergence
- Pipeline balance
- CDC path
- Flow direction

## 3. Geometry判定の段階化

### 3.0 評価形状はAABBに限定する

Schematic LintのSymbol評価は、原則としてAxis-Aligned Bounding Box（AABB）で行う。
曲線、台形、SVG Path、Polygonの形状は、Lintの交差判定へ持ち込まない。
これは、評価器の計算量と結果の再現性を優先するためである。

```ts
type SymbolGeometry = {
  renderBBox: Rect;
  collisionBBox: Rect;
  clearanceBBox: Rect;
};
```

`renderBBox`は描画上の矩形、`collisionBBox`はSymbol本体の評価矩形、`clearanceBBox`は周囲の最低離隔を含む評価矩形とする。

```text
clearanceBBox = collisionBBox.expand(symbolClearance)
```

この近似により、実形状の空白部分をWireが通過していても、Symbol近傍への侵入として警告できる。
Lintでは保守的な警告を優先し、SVG Pathによる例外判定は行わない。

### 3.1 Rectangle Check

Spatial Indexから候補を抽出し、矩形と線分の交差で判定する。

```text
wire BBox
    ↓
Spatial Index query
    ↓
候補Symbolを取得
    ↓
Segment / Rectangle intersection
```

Candidate extractionと最終判定の両方でAABBを使う。
評価結果へ精度種別を付ける必要はなく、`geometry: "aabb"`を共通値とする。

### 3.3 接続部分の例外

WireがSymbol外形と交差しても、その交差点が接続先Portの許容範囲内なら違反にしない。

```text
if intersectsSymbol && nearestPortDistance > tolerance:
  ROUTE-008 ERROR
```

Module Boundaryは、Module Portの外側接続点だけを通過可能とする。

## 4. Spatial Index

初期実装は均一GridまたはSpatial Hashを使う。
入力図面の規模が増えた場合は、R-treeまたはQuadtreeへ置き換えられるAPIにする。

```ts
interface SpatialIndex<T> {
  insert(id: string, bounds: Rect, value: T): void;
  query(bounds: Rect): T[];
  clear(): void;
}
```

全要素の総当たりを標準実装にしない。

## 5. Geometryデータ型

```ts
type GeometryElement = {
  id: string;
  kind: 'symbol' | 'module' | 'port' | 'label' | 'wire' | 'junction';
  bounds: Rect;
  ownerModulePath?: string;
};

type WireSegment = {
  netName: string;
  index: number;
  from: Point;
  to: Point;
  ownerModulePath: string;
};
```

Geometry Engineは、入力を変更せずに結果を返す純粋関数として実装する。
標準APIはRectangle、Segment、Pointの演算だけを提供する。

## 6. Graph解析

### 6.1 Graph構築

NetのendpointをGraphのEdgeへ変換する。
SymbolまたはModule PortをVertexとし、NetのDriverからSinkへ向きを付ける。

複数Driver、未接続Endpoint、階層境界違反はGraph構築時に診断する。

### 6.2 Stage伝播

Data Portから探索を開始し、次の規則でStageを伝播する。

```text
stage = source.stage
FF / Register        stage += 1
fixedLatencyBlock    stage += block.fixedLatency
combinational logic  stage += 0
```

同一の`alignmentGroup`へ到達する入力は、Stage差を比較する。
無関係な入力同士のStage差はエラーにしない。

```text
PIPE-001 ERROR
Reconvergent inputs arrive at different pipeline stages.
```

### 6.3 Latencyの分離

次の3値を混同しない。

```text
visibleFfDepth  図上で通過したFF/Register数
stageIndex      S0、S1、S2などの論理Stage
fixedLatency    FF、SRAM、Multiplier、Pipeline IPを含むcycle数
```

出力PortごとにPath単位のLatencyを保持する。
MUXなど複数経路を持つ要素では経路ごとに比較する。

## 7. Schematic Lintとの接続

Lint Ruleは、Geometry結果とGraph結果を直接参照する。
同じ幾何計算やGraph探索をRuleごとに重複実装しない。

```ts
interface LintContext {
  geometry: GeometrySnapshot;
  graph: CircuitGraph;
  config: LintConfig;
}

interface Diagnostic {
  ruleId: string;
  severity: 'ERROR' | 'WARNING' | 'INFO';
  targetId?: string;
  message: string;
  evidence?: Record<string, unknown>;
}
```

## 8. 実装順序

### Phase 1

- Segment長
- Zero-length Segment
- Bend数
- Segment交差
- Junction除外
- Wire-Symbol候補交差
- Symbol overlap
- Label overlap
- Grid error

### Phase 2

- AABB collision / clearance
- Clearance
- Parallel wire spacing
- Detour ratio
- Spatial Index
- Flow direction

### Phase 3

- Circuit Graph
- Driver / Sink
- FF depth
- Stage index
- Fixed latency
- Reconvergence

### Phase 4

- CDC
- Clock / Reset
- MUX / Register専用Rule
- Problems Panel連携
- Overlay表示
- CLI / CI

## 9. 決定的判定とVision判定の境界

次の項目は座標またはGraphから判定し、Visionへ渡さない。

- 交差
- 重複
- Clearance
- Bend
- Detour
- Gridずれ
- FF段数
- Latency差
- Width不一致
- Module境界違反

次の項目は、機械指標を出したうえでVisionを補助的に使える。

- Hierarchyが直感的に見えるか
- 図全体が過密に見えるか
- Symbolが人間に意図どおり識別されるか
- Data Pathのまとまりが理解しやすいか

Vision結果だけでERRORを発生させない。
初期実装ではINFOまたはREVIEWとして出力する。

## 10. 受け入れ条件

- Geometry EngineとCircuit Graph Engineが独立してテストできる
- Geometry計算が入力JSONまたはLayoutを変更しない
- renderBBox、collisionBBox、clearanceBBoxを区別できる
- JunctionをCrossingとして誤検出しない
- Port接続部分だけをSymbol交差の例外にできる
- Spatial Index有無で診断結果が変わらない
- 同じGraphから同じStageとLatencyが得られる
- `alignmentGroup`が異なる入力をStage mismatchにしない
- SVG Pathや画像認識を使わず、AABBだけで同じ診断結果が得られる
- 診断にRule ID、対象、実測値、推奨値が含まれる
