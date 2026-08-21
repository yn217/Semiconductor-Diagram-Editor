# Reference Diagram Analyzer Specification

## 1. Purpose

Reference画像を単なる見た目の模倣対象として使うのではなく、仕様書向けDiagramの**抽象度、情報階層、省略ルール、Grouping、Flow、配置Grammar**へ変換し、再利用可能なTemplate Candidateを生成する。

## 2. Problem Statement

現状の`Reference Image -> LLM -> CAD Patch`では、Referenceが示している本質的な設計意図が構造化されず、以下が再現しにくい。

- 何を省略しているか
- 何を主要Blockとしているか
- SignalかTransactionか
- Memoryを独立Blockにしているか
- Repeated Instanceの表現
- Primary Flow方向
- Hierarchy depth
- PLL/Clock情報の表示レベル
- Whitespace / density

## 3. Required Output

Reference Analyzerはまず図を描かず、解析結果を返す。

例:

```text
Diagram Type: System Architecture
Abstraction: High / L0
Primary Flow: Left -> Right
Major Regions: Input / Compute / Memory
Max Hierarchy Depth: 1
Connection Level: Transaction
Control Signals: Hidden
Memory: Independent blocks
Repeated Blocks: Diagonal stack
Clock: Major PLL only
Detailed Clock Tree: Hidden
Whitespace: Large
```

## 4. Diagram Grammar

最低限以下を抽出する。

### Semantic Grammar
- Diagram purpose
- Abstraction level
- Major block roles
- Memory treatment
- Transaction vs individual signal
- Repeated instance policy
- Clock/Reset visibility

### Spatial Grammar
- Primary flow direction
- Region ordering
- Relative block ordering
- Alignment pattern
- Group containment
- Stack/Grid pattern
- Preferred whitespace

### Visual Grammar
- Block emphasis hierarchy
- Label placement policy
- Connection emphasis
- Overlay treatment

Visual GrammarはCSS/styleと分離し、Architecture meaningを優先する。

## 5. Reference Analysis Review UI

Reference解析直後に生成へ進まず、Designerが解析結果を確認できること。

Actions:
- Accept
- Edit
- Reject item
- Mark as Template rule
- Mark as visual-only style

## 6. Template Candidate

Approved analysisからTemplate Candidateを生成する。

例:

```json
{
  "id": "template_candidate.ref001",
  "flowDirection": "left_to_right",
  "maxHierarchyDepth": 1,
  "connectionLevel": "transaction",
  "memoryRepresentation": "independent_block",
  "repeatRepresentation": "stack",
  "clockDetail": "pll_only",
  "controlSignalVisibility": "hidden",
  "density": "low"
}
```

## 7. Approved Reference Template

DesignerがCandidateを修正・承認した後、Stable Template IDを付与して保存する。

次回以降はReference画像そのものではなく、Approved Templateを利用する。

例:

```text
Template: ARCH_OVERVIEW_01
```

## 8. Reference vs Current Diagram Review

Referenceはピクセル一致のGolden Imageとしてのみ評価しない。

評価軸:
- Abstraction match
- Semantic grouping match
- Major flow match
- Region/layout grammar match
- Memory representation match
- Repeat representation match
- Information density match

## 9. Non-Goals

- 画像上の全座標をそのまま複製することを必須としない。
- Referenceに存在する装飾をArchitecture意味と誤認しない。
- Reference画像から読み取れない回路意味を確定値として捏造しない。

## 10. Acceptance Criteria

- Referenceから生成前にDiagram Grammarを表示できる。
- Designerが解析結果を修正できる。
- Approved AnalysisからTemplateを保存できる。
- 同一Templateを別Architecture IRへ再利用できる。
- Referenceの抽象度と接続粒度を評価できる。
- Referenceにない細かいSignalをL0へ勝手に追加しない。
