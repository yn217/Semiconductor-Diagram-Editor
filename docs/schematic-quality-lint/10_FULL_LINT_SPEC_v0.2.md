# 半導体回路図 定量評価・Schematic Lint 仕様書 (v0.2, chat経由で受領した完全版)

作成日: 2026-08-20
関連: `docs/schematic-quality-lint/00_README.md` 以下の ZIP 版 (v0.1) を置き換え・拡張する、
チャットで直接提示された57節構成の詳細仕様。ZIP版 (`01_SCHEMATIC_QUALITY_LINT_SPEC.md` 等) と
内容が重なる部分は本書がより詳細・具体的 (Rule ID、閾値、JSON例、Phase分割、Acceptance Criteria
まで踏み込んでいる)。実装時はまず本書を正とし、ZIP版の `02`〜`04`/`06`〜`09` (Pipeline
Stage/Latency解析、JSON Schema拡張、実装アーキテクチャ、テスト計画、参考文献) を補完として使う。

## 1. 目的

本仕様は、半導体チップの仕様書・設計資料で使用する回路図、ブロック図、データパス図について、
人間の主観だけに依存せず、機械的・定量的に図の品質を評価する仕組みを定義する。

対象とする図は以下を含む。

- Module / Subsystem
- Logic Block
- AND / OR / XOR / NOT
- MUX / DEMUX
- Adder / Comparator
- DFF / Register / Pipeline Register
- SRAM / ROM / FIFO / Register File
- Clock / Reset
- ICG / PLL / Divider
- CDC Circuit
- Input / Output Port
- Bus / Net / Junction
- Hierarchical Module
- Combination Logic Cloud
- Annotation / Signal Label

本機能は一般的な回路DRCとは異なり、「回路として正しいか」だけではなく、
「人間が見たときに読みやすいか、構造を理解しやすいか、誤解しにくいか」を評価対象とする。

## 2. 基本方針

### 2.1 評価の3層

回路図品質を以下の3層に分離して評価する。

**Layer A: Semantic Correctness** — 回路としての意味・接続が妥当か。
例: InputがOutput側につながっていないか、ClockがData端子につながっていないか、
Widthが一致しているか、Module Portが正しくmappingされているか。
既存のElectrical / Structural Validationに近い。

**Layer B: Diagram Quality** — 同じ回路内容でも、図として理解しやすいか。
例: 信号が左から右へ流れている、Wire crossingが少ない、配線のbendが少ない、
Blockが整列している、間隔が均一、Port名が重なっていない、MUX形状が規格形状に近い。
本仕様の中心となる。

**Layer C: Human Comprehensibility** — 図全体を人間が短時間で理解できるか。
例: Data Flowが明確、Pipeline Stageが分かる、Clock Domainが分かる、Module Hierarchyが分かる、
Feedback Pathと通常Data Pathを区別できる、CDC位置がすぐ分かる。
Layer Cについては完全な数値化だけに依存せず、ルール評価と必要に応じてVision/LLM評価を併用する。

## 3. 参考思想・標準

- IEC 60617 (電気・電子図記号)
- ISO 81714 (Graphical Symbol Design Rules)
- IEEE 91 / 91a (Logic Symbols)
- IEEE 991 (Logic Circuit Diagram)
- Graph Drawing Aesthetics / Crossing Minimization / Bend Minimization / Layered Graph Drawing / Orthogonal Routing
- Aesthetic Evaluation Metric (AEM)
- Eclipse ELK Layered Layout
- Graph Drawing Benchmark

ただし、本ツールでは半導体RTL・仕様書向けに独自ルールを追加する。

## 4. 評価アーキテクチャ

```text
Circuit JSON
   ↓
Semantic Graph
   ↓
Geometry Extraction
   ↓
Symbol Evaluation
   ↓
Placement Evaluation
   ↓
Routing Evaluation
   ↓
Label Evaluation
   ↓
Hierarchy Evaluation
   ↓
Semiconductor-specific Evaluation
   ↓
Metrics
   ↓
ERROR / WARN / INFO
   ↓
Quality Score
```

## 5. 入力データ

評価器は原則としてスクリーンショットではなく、元のDiagram JSONを使用する。
最低限以下の情報を取得できること。

### 5.1 Element

```json
{
  "id": "u_mux0",
  "type": "mux",
  "x": 420,
  "y": 180,
  "width": 80,
  "height": 120,
  "rotation": 0
}
```

### 5.2 Port

```json
{
  "id": "u_mux0.in0",
  "direction": "input",
  "semantic": "data",
  "x": 420,
  "y": 210
}
```

### 5.3 Net

```json
{
  "id": "net_001",
  "source": "u_reg0.q",
  "targets": ["u_mux0.in0"],
  "segments": []
}
```

### 5.4 Hierarchy

```text
Top
 ├─ u_cpu
 │   ├─ u_decode
 │   └─ u_execute
 └─ u_memory
```

Instance ID / Instance Pathを保持する。Module名だけでHierarchyを識別してはならない。

## 6. 評価結果

各Ruleは以下を返す。

```json
{
  "rule": "ROUTE-004",
  "severity": "warning",
  "element": "net_001",
  "score": 0.72,
  "message": "Net has excessive detour.",
  "actual": 2.71,
  "recommended": "<=1.5"
}
```

Severityは `ERROR` / `WARNING` / `INFO`。将来的に `STYLE` を追加してよい。

## 7. Symbol評価

- **SYMBOL-001 Standard Symbol Shape**: 規格化されたSymbol (AND/OR/XOR/NOT/MUX/DFF/Clock/Ground等) について Reference Shape との差を評価する。Reference SVGまたはNormalized Geometryを保持する。
- **7.2 Shape Normalization**: 比較前に Position / Scale / Stroke Width を正規化する。ただしAspect Ratioは評価対象とする。
- **SYMBOL-002 Aspect Ratio**: `error = abs(actual_ratio - reference_ratio)`。推奨: PASS <=5%、WARNING <=10%、ERROR >10%。Symbol種類ごとに閾値を変更可能とする。
- **SYMBOL-003 Contour Difference**: Reference Contourとの差 (Hausdorff Distance / Chamfer Distance候補)。0に近いほどReferenceに近い。
- **SYMBOL-004 Port Position**: Port位置をNormalized Coordinateで評価する (例: MUXの Data Input=Left, Output=Right, Select=Bottom)。Reference位置に対して許容範囲を設定する。
- **SYMBOL-005 Stroke Consistency**: 同カテゴリSymbol間で Stroke Width / Corner Style / Font / Arrow Style が統一されていること。
- **SYMBOL-006 Internal Label Clearance**: Symbol内部文字が外枠、Wire、Portと重ならないこと。
- **SYMBOL-007 Symbol Discriminability**: 異なる種類のSymbol同士 (Comparator/AND/Logic Cloud/MUX等) が過度に似ていないか評価する。将来的には画像特徴量またはShape Distanceを使用してよい。

## 8. Port評価

- **PORT-001 Input Side**: 標準Data FlowではInput Portを左側とする。
- **PORT-002 Output Side**: 標準Data FlowではOutput Portを右側とする。
- **PORT-003 Control Port Position**: Clock/Reset/Enable/SelectについてSymbol別の推奨位置を使用する (MUX: Data→Left, Output→Right, SEL→Bottom / Register: D→Left, Q→Right, CLK→Left/Bottom-left, RESET→Left/Bottom)。
- **PORT-004 Port Spacing**: 同一辺のPort間隔が最低値以上 (例: minimum=12px, recommended=16px)。Zoom非依存のLogical Unitによる定義を推奨する。
- **PORT-005 Port Distribution**: 同一種類のPortを可能な限り均等配置する。`CV = std(spacing) / mean(spacing)` を使用可能。
- **PORT-006 Port Label Collision**: Port Labelが他Port Label/Symbol/Wire/Borderと重ならないこと。

## 9. Signal Flow評価

- **FLOW-001 Primary Flow Direction**: 通常Data Pathは原則として Left→Right とする。Architecture Diagram等では Top→Bottom モードを選択可能とする。
- **9.2 Forward Flow Ratio**: `forward_flow_ratio = forward_edges / (forward_edges + backward_edges)`。Feedback Netを除外する。初期推奨: >=95% PASS, 85-95% WARNING, <85% ERROR。プロジェクトで変更可能とする。
- **FLOW-002 Backward Edge**: 通常Data Signalが右→左に流れる場合警告。ただし Feedback/Handshake Return/Ack/Status/Interrupt/Credit/Flow Control は除外可能 (Signal semanticによって判定)。
- **FLOW-003 Pipeline Flow**: Pipeline Register群は原則としてFlow Directionと直交する一列に配置する (例: Logic→FF→Logic→FF→Logic)。

## 10. Routing評価

Routingは特に重要なQuality指標とする。

- **ROUTE-001 Wire Crossing**: Wire同士の交差数 (`crossing_count`)。JunctionはCrossingとして扱わない。
- **10.2 Crossing Density**: `crossing_density = crossing_count / net_count`。Net数の異なる図を比較するために使用する。
- **ROUTE-002 Crossing Angle**: Crossingが不可避の場合、可能な限り90°に近づける。`crossing_angle_error = abs(90° - actual_angle)`。Orthogonal Routerの場合通常0になる。
- **ROUTE-003 Bend Count**: Net単位でbend数を計測する。推奨: 0-2=PASS, 3=WARNING, >=4=WARNING/ERROR。Net長やFanoutにより例外許可。
- **ROUTE-004 Detour Ratio**: `R = L_actual / L_manhattan`、`L_manhattan = |x_s-x_t| + |y_s-y_t|`。初期推奨: <=1.25 PASS, <=1.50 ACCEPTABLE, <=2.00 WARNING, >2.00 ERROR。Fanout NetについてはSteiner Tree近似等へ拡張可能。
- **ROUTE-005 Very Short Segment**: 極端に短いWire Segmentを禁止または警告する (例: segment < 6px)。
- **ROUTE-006 Zero Length Segment**: 長さ0のSegmentはERROR。
- **ROUTE-007 Collinear Segment Merge**: 連続した同一方向Segmentは1本へ正規化する。
- **ROUTE-008 Symbol Intersection**: Netが接続対象ではないSymbol内部を横切ってはならない。
- **ROUTE-009 Label Intersection**: WireがSignal Label文字列を横切らないこと。
- **ROUTE-010 Wire Overlap**: 異なるNetが同一座標上で長距離重ならないこと (Bus等の意図的表現を除外)。
- **ROUTE-011 Parallel Wire Spacing**: 並行Wire間隔が一定値未満にならないこと。
- **ROUTE-012 Junction Ambiguity**: CrossingとJunctionの区別が視覚的に曖昧でないこと。Junctionは明示Dotを付与する。

## 11. Placement評価

- **PLACE-001 Component Overlap**: Symbol同士のBBox overlap禁止。
- **PLACE-002 Minimum Spacing**: Symbol間に最低間隔を設定する (例: horizontal>=20, vertical>=16)。Symbol Size依存ルールも可。
- **PLACE-003 Alignment Error**: `alignment_error = RMS(position - group_reference)`。
- **PLACE-004 Grid Alignment**: `grid_error = distance_to_nearest_grid`。
- **PLACE-005 Equal Spacing**: `spacing_variance` / `spacing_cv`。
- **PLACE-006 Match Size**: 同一種類/同一RoleのBlockについてSize差を評価する。
- **PLACE-007 Visual Balance**: Canvas中央に対するElement massの偏りを評価する。必須Fail条件とはせずMetricとして扱う。
- **PLACE-008 Whitespace**: 過密領域、過疎領域を検出する。

## 12. Label評価

- **LABEL-001 Text Overlap**: Text同士のBBox intersection禁止。
- **LABEL-002 Symbol Overlap**: Labelが意図せずSymbol外形と重ならないこと。
- **LABEL-003 Wire Overlap**: TextをWireが横切らないこと。
- **LABEL-004 Clipping**: TextがCanvas/Module/Symbol境界によってclipされないこと。
- **LABEL-005 Signal Naming Position**: Signal名は原則として対応するWireに近接し、別Wireとの関連を誤解させないこと。
- **LABEL-006 Duplicate Ambiguity**: 同一画面内で同じLabelが複数存在し、どのNetを意味するか不明確な場合警告。
- **LABEL-007 Bit Width Label**: Bus Width表記がPortまたはNetから一定距離以内に配置されること。

## 13. Module / Hierarchy評価

- **HIER-001 Containment**: Child ElementはParent Moduleの内部に配置する。
- **HIER-002 Internal Margin**: Module Borderと内部Elementとの最低Marginを設定する (例: left>=24, right>=24, top>=32, bottom>=24)。
- **HIER-003 Boundary Port**: External PortはModule Boundaryとの関係が明確であること。
- **HIER-004 Parent / Child Visibility**: Expanded Module表示の場合、Module Name/Instance Name/Boundary/Internal Logicを視覚的に区別可能とする。
- **HIER-005 Nested Boundary**: Nested ModuleのBoundaryが親Boundaryと視覚的に区別できること。
- **HIER-006 Hierarchy Path Integrity**: Navigation情報はModule NameではなくInstance Pathを使用する (例: `/top/u_cpu/u_core/u_alu`)。

## 14. Clock評価

- **CLK-001 Clock Port**: Clock NetはClock Semanticを持つPortだけに接続する。
- **CLK-002 Clock Direction**: Clock distributionはData Flow評価から除外する。
- **CLK-003 Clock Visual Consistency**: Clock NetのStroke/Color/Label/Port Symbolを統一する。
- **CLK-004 Clock Pin Geometry**: RegisterのClock Pin位置はLibrary標準位置に合わせる。
- **CLK-005 Internal Clock Simplification**: 簡易表示モードでは内部Clock Wiringを省略可能。外部Clock PortからClocked Blockであることが判断できる表示を維持する。

## 15. Reset評価

ResetについてもClockと同様にSemanticを持たせる。評価項目:
`RESET-001` Reset Port / `RESET-002` Reset Style Consistency / `RESET-003` Reset Polarity Display /
`RESET-004` Async/Sync Visibility / `RESET-005` Reset Wiring Simplification。

## 16. MUX評価

```text
MUX-001 Data inputs are on input side
MUX-002 Output is on output side
MUX-003 Select is on control side
MUX-004 SEL label does not overlap outline
MUX-005 SEL connection aligns with select port
MUX-006 Standard MUX contour
MUX-007 Input order is deterministic
MUX-008 Optional logical input labels use 0/1
```

2:1 MUXの場合、`SEL=0 → Input 0`, `SEL=1 → Input 1` の対応を明確にする。

## 17. Register / FF評価

```text
REG-001 D input side
REG-002 Q output side
REG-003 Clock port location
REG-004 Reset port location
REG-005 Pipeline register alignment
REG-006 Multi-bit width visibility
REG-007 Register chain spacing
```

## 18. CDC評価

CDCは一般Diagram Qualityより強いRuleを適用する。

- **CDC-001 Domain Identification**: Source/Destination Clock Domainを判別可能にする。
- **CDC-002 Synchronizer Visibility**: 2FF/3FF SynchronizerはFF数を視覚的に確認できること。
- **CDC-003 Logic Between Synchronizer FFs**: Synchronizer FF間にCombinational Logicが存在する場合ERROR。
- **CDC-004 Async Styling**: CDC区間を通常Data Pathと区別できるStyleを使用する。
- **CDC-005 Pulse Synchronizer**: Pulse Syncは通常2FF Syncと異なるSymbol/Internal Structureを使用する。
- **CDC-006 Gray Code**: Gray Encode/DecodeをSymbolまたはAnnotationで識別可能にする。

## 19. ICG評価

```text
ICG-001 Clock input identifiable
ICG-002 Enable identifiable
ICG-003 TESTEN identifiable
ICG-004 Gated clock output identifiable
ICG-005 Detailed/simple representation consistent
```

詳細表示ではLatch/TESTEN OR等を表示可能。簡易表示ではICG Blockへ縮約する。

## 20. Bus評価

- **BUS-001 Bus Width**: Busには可能な限りWidthを表示する。
- **BUS-002 Width Consistency**: 接続元/接続先Width不一致はSemantic ERROR。
- **BUS-003 Bus Alignment**: 複数Busを平行に配置する場合間隔を統一。
- **BUS-004 Bus Crossing**: Widthの大きいMain BusほどCrossing Costを高く評価可能とする。

## 21. Fanout評価

- **FANOUT-001 Branch Clarity**: 1本のNetが複数Destinationへ分岐する場合、Branch Pointを明確化する。
- **FANOUT-002 Excessive Branch**: 過度なFanoutで図が読みにくい場合、Hierarchical/Label Connectionへの変更を提案する。
- **FANOUT-003 Junction Dot**: 分岐点には明示Junctionを使用する。

## 22. Graph-Based Metrics

DiagramをDirected Graph `G=(V,E)` として扱う。取得可能とする項目:
Node Count / Edge Count / Average Degree / Maximum Fanout / Crossing Count /
Backward Edge Count / Longest Visual Path / Hierarchy Depth / Connected Components。

## 23. Routing Cost

Net単位のRouting Costを定義する。

```text
C_r = w_l*L + w_b*B + w_c*C + w_d*D + w_o*O
```

`L` = normalized wire length, `B` = bend count, `C` = crossing count,
`D` = detour ratio, `O` = overlap penalty。Weightはconfigurable。

## 24. Symbol Score

```text
S_s = 100 * (w_c*E_contour + w_a*E_aspect + w_p*E_port + w_l*E_label)
```

0〜100へNormalizeする。

## 25. Diagram Score

初期バージョンでは総合点を主判定に使用しない。Symbol/Placement/Routing/Flow/Label/Hierarchy/
Semiconductor Rulesを個別表示する (例: Symbol 96, Placement 91, Routing 82, Flow 97, Label 88,
Hierarchy 95, CDC 100)。

## 26. 総合Score

十分なHuman Evaluation Dataが蓄積された後に導入する。

```text
Q = w_s*S_symbol + w_p*S_placement + w_r*S_routing + w_f*S_flow + w_l*S_label + w_h*S_hierarchy
```

初期Weight例: Symbol 0.15, Placement 0.15, Routing 0.25, Flow 0.20, Label 0.15, Hierarchy 0.10。
ただし固定値を仕様として確定しない。

## 27. Human Calibration

Metric Weightは人間評価でCalibrationする。

- **27.1 Dataset**: 50〜200枚以上を目標とする。同じCircuitについて Layout A/B/C を作成すると比較しやすい。
- **27.2 Human Rating**: 「Signal Flowが理解しやすい」「Connectionを追いやすい」「Module構造が理解しやすい」「図が整理されている」を1〜5で評価者に回答してもらう。
- **27.3 Pairwise Comparison**: 絶対点より「Which is easier to understand? A / B」というPairwise比較を推奨する。

## 28. Linter Configuration

```json
{
  "flowDirection": "left-to-right",
  "maxCrossingsPerNet": 0.1,
  "maxBends": 3,
  "maxDetourRatio": 1.5,
  "minimumComponentSpacing": 20,
  "minimumPortSpacing": 12,
  "gridSize": 8
}
```

## 29. Rule Override

Ruleは Project / Module Definition / Module Instance / Element / Net の単位でOverride可能とする。
上位Ruleを継承する。

## 30. Suppression

意図的な違反をSuppress可能とする。

```json
{
  "rule": "FLOW-002",
  "target": "feedback_net",
  "suppress": true,
  "reason": "Feedback path"
}
```

Reasonを必須とすることを推奨。

## 31. Severity Policy

- **ERROR**: 誤読につながる / Connectionが不明確 / Geometry破綻 / Semantic inconsistency
- **WARNING**: 読みにくさ / 過度なbend / Detour / Flow逆行 / Spacing不足
- **INFO**: 改善余地 / Style inconsistency / Alignment微差

## 32. CLI

```bash
schematic-lint soc_top.json
```

出力:

```text
Schematic Quality Report
========================

Symbol       95
Placement    92
Routing      81
Flow         97
Label        88
Hierarchy    96

ERROR   2
WARNING 7
INFO    11
```

## 33. Detailed CLI Output

```text
ERROR ROUTE-008
Net n48 intersects u_fifo.

WARNING ROUTE-004
Net n18 detour ratio = 2.71.
Recommended <= 1.50.

WARNING FLOW-002
u_dma.out -> u_fifo.in is drawn right-to-left.

WARNING LABEL-001
Signal label "req_valid" overlaps "req_ready".

INFO PLACE-003
Pipeline registers differ in X alignment by 3.4 px.
```

## 34. GUI表示

Problems Panelへ表示する: Severity / Rule / Element / Message / Actual / Recommended。
RuleをクリックするとCanvas上の対象へZoomする。

## 35. Overlay Mode

Diagram上へ評価結果をOverlay可能とする (例: Crossing=×, Excessive Bend=△, Backward Net=←,
Label Collision=red box, Alignment Error=guideline)。

## 36. Heatmap

将来的にQuality Heatmap表示を追加可能。局所的にRouting Congestion/Label Congestion/
Crossing/Densityを表示する。

## 37. Auto Fix

安全に修正可能な項目のみAuto Fix対象とする (Merge collinear segments, Remove zero-length
segment, Snap to grid, Align elements, Equal spacing, Move label, Normalize symbol size)。

## 38. Auto Fix禁止項目

意味が変わる可能性があるものは自動変更しない (Reconnect port, Change hierarchy, Reorder
functional blocks, Change MUX input semantics, Change Clock/Reset relationship)。Previewを必須とする。

## 39. Auto Layoutとの関係

Auto Layout EngineはQuality MetricsをObjective Functionとして使用可能にする。

```text
Cost = 10*C_crossing + 4*C_bend + 3*C_backward + 2*C_detour + C_spacing
```

Cost最小化を目標とする。

## 40. CI Integration

Pull Request/Commitごとに評価可能とする (例: Previous Routing Score=91, Current=82,
Regression=-9)。一定以上のRegressionでCI Failureにできる。

## 41. Regression Rules

```text
New ERROR > 0            → FAIL
Crossing Count +5以上     → FAIL
Routing Score -10以上     → FAIL
Backward Flow +10%       → WARNING
```

## 42. Golden Diagram

重要CircuitについてGolden Referenceを保持可能とする。ただしPixel Perfect比較だけに依存しない。
比較対象: Topology / Position / Relative Position / Symbol Geometry / Port Position /
Crossing / Bend / Flow / Label。

## 43. Relative Geometry Comparison

Absolute Pixel Differenceではなく、「A is left of B」「A aligned with C」
「B spacing C = approximately X」のようなRelative Constraintを優先する。

## 44. Vision Evaluation

JSON/Geometryで検出できない項目だけVision Modelへ渡す (例: "Does hierarchy look visually
obvious?", "Does MUX look like a MUX?", "Is the diagram visually confusing?", "Are there
ambiguous connection points?")。Vision判定はERRORの唯一の根拠にしない。初期はINFO/REVIEW扱いを推奨。

## 45. Rule Categories

```text
SYMBOL, PORT, FLOW, ROUTE, PLACE, LABEL, HIER, CLOCK, RESET,
MUX, REGISTER, MEMORY, CDC, ICG, BUS, FANOUT, STYLE
```

## 46. Rule ID命名

`<CATEGORY>-<3桁番号>` (例: `ROUTE-001`, `MUX-003`, `CDC-004`)。
一度公開したIDは意味を変更しない。

## 47. Rule Metadata

```json
{
  "id": "ROUTE-004",
  "title": "Excessive Route Detour",
  "category": "routing",
  "severity": "warning",
  "enabled": true,
  "threshold": 1.5,
  "reference": ["Graph Drawing", "AEM"]
}
```

## 48. Phase 1 実装範囲

最初に以下だけ実装することを推奨する。

- Geometry: Component overlap / Label overlap / Wire-symbol crossing / Zero length / Very short segment
- Routing: Crossing / Bend / Wire length / Detour ratio
- Placement: Grid / Alignment / Spacing
- Flow: Left-to-right / Backward edge
- Symbol: Port position / Aspect ratio

## 49. Phase 2

Reference Shape comparison / Hierarchy / Clock/Reset / MUX-specific / Register-specific / Bus / Fanout

## 50. Phase 3

CDC-specific / ICG / Aesthetic metrics / Human calibration / Quality Score

## 51. Phase 4

Auto Fix / Auto Layout optimization / Vision Evaluation / CI Regression / Golden Comparison

## 52. Acceptance Criteria — Phase 1

最低限以下を満たすこと。

- Wire Crossingを100%再現性ありで検出できる
- JunctionをCrossingと誤判定しない
- Zero Lengthを検出できる
- Bend CountをNet単位で取得できる
- Detour Ratioを計算できる
- Element Overlapを検出できる
- Label Overlapを検出できる
- Grid Alignment Errorを取得できる
- Equal Spacing Errorを取得できる
- Backward Flowを検出できる
- Feedbackを除外できる
- MUX Port位置を検査できる
- JSONで結果取得可能
- CLIで結果取得可能
- GUIから問題箇所へ移動可能
- 同じDocumentでは同じ評価結果になる

## 53. テスト

Unit Test: Crossing detection / Junction exclusion / Bend counting / Manhattan distance /
Detour ratio / Overlap / Alignment / Grid / Port position / Backward flow。
Fixtureとして小さなGolden Circuitを用意する。

## 54. E2E Test

ブラウザ上で: 1. Test Diagramを開く 2. Lint実行 3. Problems確認 4. Ruleクリック
5. 対象Element選択 6. Auto Fix可能項目を修正 7. 再Lint 8. 問題消滅確認 まで検証する。

## 55. Non-Goals

初期版では以下を対象外とする: SPICE electrical correctness / Timing analysis /
Physical implementation DRC / LVS / STA / Power Analysis。
本システムは「回路図・仕様図としての品質」に特化する。

## 56. 最終目標

最終的には `Circuit Correctness + Diagram Readability + Semiconductor Design Rules +
Human Comprehensibility` を統合し、Design Rule Checkとは別に Diagram Quality Check を実現する。

理想的な開発フロー:

```text
JSON編集 → Render → Semantic Validation → Schematic Lint → Quality Metrics
  → Auto Fix / Manual Fix → Re-evaluate → Golden / CI
```

これにより、「回路としては正しいが、図として非常に分かりにくい」状態を機械的に検出できることを
目標とする。

## 57. 推奨初期Quality Dashboard

```text
SCHEMATIC QUALITY
──────────────────────
Symbol Compliance      96
Signal Flow            97
Placement              91
Routing                82
Labels                 88
Hierarchy              95
Clock / Reset          100
CDC                    100

Crossings               3
Bends / Net             1.8
Backward Nets           2
Route Detour Avg        1.23
Label Collisions        1
Symbol Overlaps         0

Errors                  1
Warnings                6
Information            9
```

初期開発では総合点より、個別Metricと具体的な違反内容を重視すること。
人間評価との相関データが十分蓄積された後にのみ、Overall Quality Scoreを正式指標として採用する。
