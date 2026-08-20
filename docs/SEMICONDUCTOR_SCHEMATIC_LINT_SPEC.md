# 半導体回路図Schematic Lint仕様書

## 1. 目的

本仕様は、半導体ブロック図と電子回路図を、回路構造と配置結果の両方から機械評価するためのルールを定める。

評価器は、単一の総合点だけを出力しない。
各ルールの `ERROR`、`WARN`、`METRIC` と、計算に使った証拠値を出力する。

人間による「読みやすさ」の判断を完全に代替する仕様ではない。
総合スコアを導入する場合は、評価済みの図面を蓄積し、人間評価との相関を確認した後に重みを固定する。

## 2. 入力と評価単位

### 評価の3層

評価結果は、異なる種類の問題を一つの点数へ混ぜない。

#### Semantic Correctness

回路構造と接続の妥当性を評価する。

- Port direction
- Width consistency
- Driver数
- Module Port mapping
- Hierarchy boundary
- Clock、Reset、CDCの接続条件

#### Diagram Quality

同じ回路構造を、どの程度読みやすく配置・配線しているかを評価する。

- Signal Flow
- Crossing
- Bend
- Detour
- Alignment
- Spacing
- Label clearance
- Symbol geometry

#### Human Comprehensibility

Pipeline、Clock Domain、Feedback、Hierarchyなどを短時間で識別できるかを評価する。
この層は機械指標だけで確定せず、ルール診断と人間評価、必要に応じてVisionレビューを併用する。

### 2.1 入力

評価器は、次の3層を入力とする。

```text
circuit.json  回路構造、Symbol、Port、Net、Hierarchy
drawing.json  Symbol、Module、Guide、Gridの表示配置
diagram.css   色、線幅、文字、表示状態
```

Rendererが生成した`DiagramLayout`を受け取る場合は、入力JSONと同じ意味を持つ派生値として扱う。
画面画像だけから形状や接続を推定する処理は標準経路にしない。

### 2.2 評価単位

| 単位 | 主な検査 |
|---|---|
| Symbol | 形状、縦横比、線幅、Port位置、ラベル余白 |
| Port | 方向、側、整列、幅、混雑 |
| Net | Flow、長さ、Bend、Crossing、Junction、Detour |
| Module | 境界、包含、階層、Port経由接続 |
| Label | 重なり、可読性、Netとの距離 |
| Diagram | 空白、整列、密度、全体のFlow |

## 3. 診断レベル

### 3.1 ERROR

回路図の意味または編集契約を破壊する状態を示す。

例：

- Symbolが参照形状の許容範囲を外れる
- 無効なPort方向を接続している
- Module境界をPort以外で横切る
- Symbolが所属Moduleの外側にある
- Netの端点が存在しない
- Labelまたは配線が重なり、対象を判別できない

### 3.2 WARNING

意味は保持するが、読みやすさまたは保守性を下げる状態を示す。

例：

- Signal Flowが逆方向
- 配線の迂回率が高い
- Bend数が多い
- 同一グループの間隔が不均一
- Port周辺の配線が混雑している

### 3.3 INFO

改善候補や検討材料を示す。

### 3.4 METRIC

合否を直接決めず、リリース間比較と将来の重み付けに使う値を示す。

## 4. Symbolルール

### SYM-001 評価用AABB

LintにおけるSymbol Geometryは、原則としてAABBで表現する。
描画用SVGの曲線や台形を交差判定へ使用しない。

```text
renderBBox    描画領域
collisionBBox Symbol本体の評価領域
clearanceBBox collisionBBoxを最低離隔分だけ拡張した領域
```

### SYM-002 参照形状

Symbolの輪郭を標準またはプロジェクト内の参照形状と比較する。
比較は正規化した座標で行い、位置や表示倍率の差を除外する。

```text
shape_error =
  w_contour * normalized_hausdorff_error +
  w_aspect  * aspect_ratio_error +
  w_stroke  * stroke_width_error
```

初期閾値：

```text
ERROR: shape_error >= 0.20
WARN : shape_error >= 0.10
```

### SYM-003 縦横比

固定形状Symbolの縦横比を参照値と比較する。
Moduleや明示的にResize可能なSymbolは対象外とする。

### SYM-004 線幅

同一Symbol内の外形、Port、補助線の線幅差を検査する。
極端な線幅差は、縮小表示時の識別性を下げるため警告する。

### SYM-005 識別性

異なるSymbol種別が、正規化輪郭とPort配置の両方で過度に類似する場合に警告する。
単純な画像類似度だけで種別同一と判定しない。
Variant、ラベル、Port semanticを併用する。

## 5. Portルール

### PORT-001 方向と側

Portのsemantic directionと配置側を検査する。

標準の初期規則は次のとおりとする。

```text
input  : 左側を推奨
output : 右側を推奨
clock  : Symbol定義で指定された側を使用
reset  : Symbol定義で指定された側を使用
inout  : Symbol定義の標準側を使用
```

配置側だけからPort方向を推定してはならない。

### PORT-002 Port整列

同一辺に並ぶPortの座標を検査する。

```text
alignment_error = max_deviation_from_expected_pitch
```

初期閾値は、Port pitchの25%をWARN、50%をERRORとする。

### PORT-003 Portとラベルの余白

Port marker、Port label、Symbol輪郭の最小距離を検査する。
距離が0以下の場合はERROR、設定されたlabel clearance未満の場合はWARNとする。

### PORT-004 Port混雑

Port近傍のNet segment数と異なる方向の配線密度を記録する。
混雑は一律にERRORとせず、同一Symbol内のPort数と比較して判定する。

## 5.5 半導体Symbol固有ルール

### MUX-001 MUX Port配置

MUXのData inputは入力側、Outputは出力側、Selectは制御側へ配置する。
Select labelが外形や配線と重なる場合はERRORとする。

### REG-001 Register Port配置

RegisterのD、Q、CLK、Resetの配置はSymbol定義の標準位置と比較する。
Pipeline Register群は主信号Flowに対して同一方向へ整列させる。

### CLK-001 Clock表示

Clock Netは通常Data Flowの集計から除外し、Stroke、Color、Label、Clock Portの位置を専用規則で検査する。

### RESET-001 Reset表示

ResetのPolarityとAsync/Sync属性を、Port semanticとAnnotationの両方から検査する。

### CDC-001 Synchronizer可視性

2FFまたは3FF Synchronizerの段数を図から確認できることを要求する。
Synchronizer段間にCombinational Logicが存在する場合はERRORとする。

## 6. Signal Flowルール

### FLOW-001 主信号の方向

通常のData Netについて、SourceからSinkへ向かう図面上の主方向を計算する。
Feedback、Clock、Reset、同期化回路など、例外属性を持つNetは別集計にする。

```text
forward_flow_ratio = forward_edges / (forward_edges + backward_edges)
```

初期閾値：

```text
PASS: ratio >= 0.95
WARN: 0.85 <= ratio < 0.95
ERROR: ratio < 0.85
```

### FLOW-002 逆方向Net

逆方向のNetを列挙し、Net名、Source、Sink、座標、例外属性を診断情報へ含める。
逆方向であることだけを理由に自動修正してはならない。

## 7. Routingルール

### ROUTE-001 直交性

Orthogonal routingでは各Segmentが水平または垂直であることを検査する。
斜線SegmentはERRORとする。

### ROUTE-002 Routing Grid

Port lead、Bend、Waypoint、Junctionの座標がRouting Gridへ吸着しているかを検査する。

```text
grid_error(p) = min(abs(p.x % grid), grid - abs(p.x % grid))
```

許容誤差は0.01とする。

### ROUTE-003 Bend数

NetごとのBend数と、Netあたりの平均Bend数を出力する。

初期閾値：

```text
WARN : 1 Netあたり4 Bend以上
ERROR: 1 Netあたり8 Bend以上
```

### ROUTE-004 Detour率

実配線長を、端点間のManhattan最短距離で割る。

```text
detour_ratio = actual_route_length / manhattan_distance(source, sink)
```

同一Netに複数Sinkがある場合は、Sourceから各SinkへのPathごとに計算する。

```text
WARN : detour_ratio >= 2.0
ERROR: detour_ratio >= 4.0
```

### ROUTE-005 Crossing

異なるNetのSegment交差を検出する。
端点一致、同一Net内の連続Segment、明示Junctionは交差数へ含めない。

Crossingには次の属性を付与する。

```text
net_a
net_b
point
angle
is_explicit_junction
```

### ROUTE-006 Segment重複

異なるNetが同一線分を共有する場合、重複長を記録する。
重複長が0より大きい場合はERRORとする。

### ROUTE-008 Symbol AABB侵入

Wire Segmentが無関係Symbolの`collisionBBox`へ侵入した場合はERRORとする。
`clearanceBBox`へ侵入した場合はWARNINGとする。
接続先Symbolの指定Port Anchorへ向かう侵入だけを例外として許可する。

```text
wire → target Port Anchor       PASS
wire → target Symbolの別領域   ERROR
wire → unrelated collisionBBox  ERROR
wire → unrelated clearanceBBox  WARNING
```

曲線Symbolの空白部分を通るWireも、AABBへ侵入した時点で警告またはエラーとする。
この保守的な判定により、Symbol近傍の配線を避ける配置を促す。

## 8. FanoutとJunctionルール

### NET-001 Fanout構造

1つのSourceから複数Sinkへ接続するNetを、単一Netとして保持しているか検査する。
同じSourceとSink群が複数Netへ分割されている場合はWARNとする。

### NET-002 明示Junction

既存Netから分岐する点には明示Junctionを要求する。
単なる交差を自動的にJunctionへ変換してはならない。

### NET-003 Driver数

通常NetのDriver数を検査する。

```text
ERROR: output/inout Driverが2個以上
WARN : Driverが0個
```

Clock、Reset、inout専用Netは属性による例外を許可する。

## 9. ModuleとHierarchyルール

### HIER-001 包含

Symbolの全Boundsが所属Module Frame内にあることを検査する。
通常のSymbol移動でFrameを自動拡張してはならない。

### HIER-002 境界通過

NetがModule境界を通過できる位置は、Module Portの外側接続点に限定する。

### HIER-003 階層間接続

異なるModule所有者間の直接NetをERRORとする。
親子間の接続は、親側Module Portと子側Module Portを介している場合だけ許可する。

### HIER-004 Frame安定性

通常のSymbol Move前後で、対象Moduleと祖先ModuleのFrameが変化していないことをE2Eで検査する。

```text
frame_delta = abs(dx) + abs(dy) + abs(dw) + abs(dh)
ERROR: frame_delta > 0 during ordinary move
```

## 10. Labelルール

### TEXT-001 Label重複

次の組み合わせを矩形交差で検査する。

- LabelとLabel
- LabelとSymbol
- LabelとNet
- Port LabelとPort marker

Net名やPort名が重なり、どの対象を示すか判断できない場合はERRORとする。

### TEXT-002 Label距離

Labelと対象SymbolまたはNetの距離が設定値を超える場合はWARNとする。

### TEXT-003 Bus幅

Bus幅、Range、Width labelの値がNetモデルと一致することを検査する。
表示値が存在する場合、文字列だけでなく数値または式を正規化して比較する。

## 11. 配置と空白

### LAYOUT-001 整列

同一Groupまたは同一Layer内のSymbolについて、中心座標のDeviationを計算する。

### LAYOUT-002 間隔分散

隣接Symbol間の間隔について、変動係数を計算する。

```text
spacing_cv = standard_deviation(spacing) / mean(spacing)
WARN : spacing_cv > 0.25
ERROR: spacing_cv > 0.40
```

### LAYOUT-003 Grid誤差

Symbolの位置とサイズがPlacement Gridへ吸着しているか検査する。
Grid非依存のSymbolや自由配置が指定された場合は対象外にする。

### LAYOUT-004 空白の偏り

Module内の左右、上下の空白量を比較する。
空白の偏りだけでERRORにせず、主信号FlowとGroup境界を合わせてWARNを出す。

## 12. 指標出力

評価器は次の形式で結果を出力する。

```json
{
  "format": "semiconductor-schematic-lint/v1",
  "document": "examples/project.json",
  "summary": {
    "errors": 0,
    "warnings": 0,
    "metrics": {
      "forwardFlowRatio": 0.0,
      "crossingCount": 0,
      "bendCount": 0,
      "meanDetourRatio": 0.0,
      "labelOverlapCount": 0
    }
  },
  "diagnostics": []
}
```

診断は次の形式にする。

```json
{
  "severity": "WARN",
  "ruleId": "ROUTE-004",
  "message": "Net n18 detour ratio = 2.71",
  "moduleName": "soc_top",
  "netName": "n18",
  "location": { "x": 240, "y": 160 },
  "evidence": { "actual": 271, "minimum": 100, "ratio": 2.71 }
}
```

## 12.1 Dashboard

GUIは、総合点を最上段へ表示せず、カテゴリ別の値と違反数を表示する。

```text
SCHEMATIC QUALITY
Symbol Compliance       96
Signal Flow              97
Placement                91
Routing                  82
Labels                   88
Hierarchy                95
Clock / Reset           100
CDC                     100

Crossings                 3
Bends / Net               1.8
Backward Nets             2
Route Detour Avg          1.23
Label Collisions          1
Symbol Overlaps           0
```

カテゴリ値は説明用の集約値であり、個別ERRORの代わりにしてはならない。

## 13. 実装計画

### Phase 1: 純粋な幾何計算

`src/core/quality/geometryMetrics.ts` に次を実装する。

- Segment長
- Bend数
- Manhattan距離
- Detour率
- Segment交差
- Segment重複
- Rect重複
- Alignment Error
- Spacing CV

### Phase 2: 回路意味の検査

`src/core/quality/schematicLint.ts` に次を実装する。

- Port direction
- Driver数
- Net width
- Module owner
- Hierarchy boundary
- Fanout
- Junction
- Clock、Reset、CDC例外

### Phase 3: Symbol評価

Reference geometryをSymbol定義へ追加し、輪郭、Port、Stroke、Label clearanceを比較する。
Reference未登録のSymbolは、形状評価をSKIPし、他のPortと配置検査は継続する。

### Phase 4: CLIとCI

次のCLIを追加する。

```text
npm run schematic:lint -- examples/project.json
npm run schematic:lint -- --format markdown examples/project.json
npm run schematic:lint -- --fail-on error examples/project.json
```

CIでは、まずERROR/WARN/METRICを保存する。
総合点によるFail判定は、人間評価済みの図面が十分に集まってから導入する。

### Phase 5: Problems連携

Problems PanelへRule、Severity、Element、Actual、Recommendedを表示する。
Ruleをクリックすると、対象Elementへ選択とZoomを行う。
評価結果のOverlayでは、Crossing、Label collision、Backward Net、Alignment errorを図上へ表示する。

### Phase 6: 安全なAuto Fix

意味を変更しない修正だけをPreview付きで自動適用する。

- Zero-length Segmentの削除
- Collinear Segmentの統合
- GridへのSnap
- Elementの整列
- Equal spacing
- Labelの移動

次の操作はAuto Fixの対象外とする。

- Portの再接続
- Hierarchy変更
- MUX入力の並べ替え
- Clock、Reset接続の変更
- Netの統合または分割

### Phase 7: Golden比較

重要回路について、Pixel Perfectだけでなく、Topology、Relative Position、Port Position、Crossing、Bend、Flow、Labelを比較する。
絶対座標より、`A is left of B`、`A aligned with C` のような相対関係を優先する。

## 14. 受け入れ条件

- 有効なSampleに対して、評価器がJSONを出力する
- ERRORとWARNにrule IDが付く
- Crossingと明示Junctionを区別する
- 1対多Netを1本のNetとして評価する
- Module境界違反を検出する
- Signal Flowの例外Netを除外できる
- Detour率とBend数をNet単位で出力する
- Label、Symbol、Netの重なりを検出する
- 同じ入力から同じ結果が得られる
- 評価器が配置を変更しない
- Problemsから対象Elementへ移動できる
- JunctionをCrossingと誤判定しない
- Feedback、Handshake、Ack、Statusを通常Data Flowから除外できる
- MUXとRegisterの専用ルールを評価できる
- 既知の安全なAuto FixをPreview付きで適用できる
- 同一回路のGolden比較でTopologyを維持できる

## 14.1 Phase 1の最低実装範囲

初期実装では、次のルールを優先する。

```text
GEOMETRY: Component overlap / Label overlap / Wire-Symbol crossing / Zero length
ROUTE: Crossing / Bend / Wire length / Detour ratio
PLACE: Grid / Alignment / Spacing
FLOW: Left-to-right / Backward edge / Feedback exclusion
SYMBOL: Port position / Aspect ratio
```

Phase 1では総合Quality ScoreをCIの主判定に使わない。

## 15. 運用方針

最初のリリースでは、総合点を品質保証の根拠にしない。
開発者はERRORを修正し、WARNとMETRICをリリース間で比較する。

評価済みの図面を50枚以上蓄積した後、各指標と人間評価の相関を調べる。
相関が確認できた指標だけを総合点へ採用し、重みと閾値をバージョン管理する。
