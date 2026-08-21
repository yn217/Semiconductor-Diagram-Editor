# LayoutとRoutingの改善計画

## 1. 優先順位

### P0

1. Module Port AnchorをFrame境界へ固定する。
2. 通常のSymbol MoveとAuto Layoutを分離する。
3. 非Feedback信号の論理Layerを左から右へ配置する。
4. Port、Symbol、Labelの関係を壊さないRoutingを行う。
5. CrossingとJunctionを明確に区別する。

### P1

1. SymbolとWireのClearanceを確保する。
2. 並列Wireの間隔を一定にする。
3. Port数に応じてMemory、FIFO、ICGの最小サイズを決める。
4. Label専用領域を設ける。
5. 選択、Net Highlight、接続先Highlightを別表現にする。

### P2

1. Canvas、Editor、Hierarchyの表示比率を改善する。
2. Ribbon Groupの折りたたみとDisabled Commandの整理を行う。
3. Current Module、Selected Instance、Focus Rootを別状態として表示する。

## 2. Module Portの不変条件

`PortModel.side`は配置候補ではなく、Port Anchorの境界位置を決める制約として扱う。

```text
left   : outer.x = frame.x
right  : outer.x = frame.x + frame.width
top    : outer.y = frame.y
bottom : outer.y = frame.y + frame.height
```

Port LabelはFrame内側へ配置してよいが、Port Anchorは境界から離さない。
Port Side制約を適用した後に、次を検証する。

```text
PORT-BOUNDARY-001
Port Anchor is not on the requested Module boundary.
```

## 3. 通常編集とAuto Layout

### 3.1 通常Symbol Move

通常のDragでは次の値を変更しない。

- 対象Symbol以外の位置
- 所属Module Frameの位置とサイズ
- 祖先Module Frameの位置とサイズ
- Port AnchorのSide

MouseUp後は、変更対象Netだけを再Routingする。

### 3.2 Auto Layout

Auto Layoutでは、回路Graphから論理Layerを先に計算する。
単純な空き領域へのPackingを、最終配置の根拠にしない。

```text
source / input
    ↓
clock control / combinational logic
    ↓
register / memory
    ↓
downstream logic
    ↓
output
```

非Feedback Netについて、次を満たすことを初期条件とする。

```text
source.x < destination.x
```

Clock NetはData Flowの例外として扱うが、Clock source、ICG、memory/registerの順序は保持する。

## 4. Routing評価関数

Routerの候補比較では、最短距離だけを使わない。

```text
cost =
  crossingPenalty * crossingCount +
  symbolPenalty   * symbolClearanceViolation +
  labelPenalty    * labelClearanceViolation +
  bendPenalty     * bendCount +
  reversePenalty  * reverseFlowCount +
  lengthPenalty   * routeLength
```

初期の優先順位は次のとおりとする。

```text
Crossing回避 > Symbol回避 > Label回避 > Bend削減 > Length削減
```

Routing Grid、Symbol Keep-out、Module Boundary、既存Netを候補生成時の禁止条件にする。

## 5. Clearance初期値

```text
wireClearance      >= 8
symbolClearance    >= 16
labelClearance     >= 4
parallelWireGap    >= 8
veryShortSegment   < 6  warning
```

Symbol評価はAABBで行い、`collisionBBox`と`clearanceBBox`を使い分ける。
接続先Port Anchorへ向かう最終LeadだけはSymbol侵入の例外とする。

## 6. 受け入れテスト

### Port

- `PortAnchorOnModuleBorder`
- `PortSideConstraintIsHard`
- `PortLabelDoesNotMoveAnchor`
- `ParentOutputPortIsPlacedOnRightBorder`

### 編集安定性

- `NormalDragMovesOnlyTarget`
- `NormalDragKeepsModuleFrameStable`
- `NormalDragKeepsAncestorFramesStable`
- `UndoMoveRestoresOnlySymbolPosition`

### Auto Layout

- `AutoLayoutIsDeterministic`
- `AutoLayoutPreservesPortSide`
- `AutoLayoutKeepsNonFeedbackFlowForward`
- `ClockControlPrecedesMemoryClockInput`

### Routing

- `WireDoesNotCrossUnrelatedSymbol`
- `PortLeadMayEnterTargetSymbol`
- `WireClearanceIsMaintained`
- `ParallelWiresKeepMinimumGap`
- `CrossingWithoutJunctionIsReported`
- `ExplicitJunctionIsNotReportedAsCrossing`
- `LongDetourIsReported`

## 7. 実装順序

1. Port境界のUnit TestとLayout後のInvariant Checkを追加する。
2. Auto LayoutのLayer計算へClock、Reset、Feedbackのsemanticを渡す。
3. Routing候補のCostへCrossing、Clearance、Label近接Penaltyを追加する。
4. AABBベースのSchematic Lintへ受け入れ条件を接続する。
5. Problems PanelとOverlayで違反位置を表示する。

配置を変えるアルゴリズムの修正は、通常Dragの不変条件テストを通過した後に行う。
