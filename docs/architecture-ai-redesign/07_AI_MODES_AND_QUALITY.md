# AI Modes, Scope, Execution Policy, and Quality Review

## 1. Purpose

AI操作を1種類の自由編集として扱わず、**何を変えるか / どこを変えるか / どの抽象度か / どこまで自動適用するか**を分離する。

## 2. AI Command Model

```text
AI Command
|- Mode
|- View Level
|- Scope
|- Execution Policy
`- Protection Policy
```

## 3. Mode

### Analyze
図/Architectureを解析し、変更しない。

### Architecture Edit
- Block追加/削除
- Architecture hierarchy
- Memory
- Transaction
- Repeated group

Layoutの無断全面変更は禁止。

### Template Fill
Approved TemplateのSlot/RegionへArchitecture IRを割り当てる。

### Layout Edit
- Move
- Align
- Distribute
- Size
- Route
- Label placement

Logical Architecture変更は禁止。

### Interface Detail
L2向けPort/Signal/Handshake/Width等を扱う。

### Clock / CDC
- PLL
- Clock Domain
- Frequency
- Async Boundary
- CDC annotation

### Review / Check
- Architecture Quality
- Rule violations
- Diff review
- Reference grammar match

### Milestone Update
Previous Baseline + Current IRからIncremental Updateを行う。

## 4. View Level

- L0 System Architecture
- L1 Block Architecture
- L2 Datapath / Interface
- Clock Domain & Async Boundary
- Clock Constraint / SDC

ModeとViewは別軸とする。

例:

```text
Mode = Architecture Edit
View = L0
```

ではvalid/ready等のdetail信号を追加しない。

## 5. Scope

- Selection
- Current Block
- Current Hierarchy
- Current View
- Whole Chip
- Changed Since Milestone

## 6. Execution Policy

### Analyze Only
変更なし。

### Preview
Semantic Patchを生成し、Apply/Cancel可能にする。標準。

### Auto Apply
安全で機械的な変更だけに制限する。

例:
- Grid snap
- Simple align
- Label overlap correction
- zero-length cleanup

Architecture変更は原則Previewとする。

## 7. Schema-level Permission

Promptだけで禁止せず、Modeごとに許可operationをSchema/APIレベルで制限する。

例:

Layout Editで許可:
- move
- resize
- align
- route

拒否:
- add_block
- delete_block
- change_architecture_parent

## 8. Protection Policy

標準:
- Preserve reviewed positions = ON
- Preserve physical ordering = ON
- Do not compact deleted space = ON
- Designer Override wins = ON

Milestone Updateではこれらを強制可能にする。

## 9. Architecture Quality Reviewer

既存のCAD correctness testとは別に、Architecture Diagram Qualityを評価する。

### Semantic checks
- L0へdetail signalsが混入していないか
- Major Memoryが欠落していないか
- Major PLL locationが必要なのに欠落していないか
- RTL hierarchyを過剰に露出していないか
- TransactionへまとめるべきSignalが分散していないか
- Repeated Instance表現が意味に合っているか

### Flow checks
- Primary Data Flowを追跡できるか
- Data source / processing / memory / outputの関係が理解できるか
- Control lineがMain Data Flowを圧迫していないか

### Layout checks
- Major Flow directionがView/Template policyと一致するか
- Protected positionsが維持されているか
- Physical/Architectural orderingを壊していないか

### Reference checks
- Abstraction match
- Grouping match
- Connection granularity match
- Information density match
- Memory/repeat representation match

## 10. Reviewer Output

単なるPASS/FAILだけでなく、修正可能なIssueを返す。

例:

```json
{
  "severity": "major",
  "rule": "L0_DETAIL_SIGNAL_LEAK",
  "element": "dma_valid",
  "message": "valid signal is visible in L0 System Architecture",
  "suggestedAction": "hide_in_L0"
}
```

## 11. AI Self-Repair Loop

```text
Architecture Plan
    -> Template/Layout
    -> Render
    -> Quality Review
    -> Semantic/Layout Patch
    -> Preview
```

無限修正を避けるため回数上限を持つ。

## 12. Acceptance Criteria

- Mode/View/Scope/Executionを独立指定できる。
- Layout ModeでLogical Model変更operationを拒否できる。
- Architecture ModeでProtected Layoutを無断変更しない。
- Milestone Updateで保護Policyを適用できる。
- Architecture Quality checksをCAD geometry checksと別系列で実行できる。
- Reference grammarとのSemantic差分を検出できる。
- Reviewer結果からPreview Patchを生成できる。
