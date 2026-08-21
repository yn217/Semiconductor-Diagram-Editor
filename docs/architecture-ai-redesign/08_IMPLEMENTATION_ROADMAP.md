# Architecture AI Redesign — Implementation Roadmap

## 1. Strategy

既存GUI/Rendererを捨てず、その上に不足しているArchitecture理解層を追加する。

優先順位は`描画機能追加`より`抽象化・Template Fill・差分更新`を上位とする。

## 2. Work Packages

### WP0 — Architecture IR Foundation

- Stable ID
- Block/Memory/Transaction semantic model
- Architecture hierarchy
- View policy
- Repeated instance group
- PLL/Clock Domain/CDC metadata
- Designer Override

### WP1 — Template System

- Region / Slot / Lane / Anchor
- Save as Template
- Make AI Slot
- Template Fill
- Stack/Grid representation
- Overflow Proposal

### WP2 — Specification Architecture Extractor

- Requirements/Notes/Spec input
- Major Block extraction
- Memory extraction
- Data Flow / Transaction extraction
- L0/L1/L2 classification
- Uncertainty handling

### WP3 — Reference Diagram Analyzer

- Diagram purpose
- Abstraction level
- Primary Flow
- Grouping
- Memory treatment
- Repeated instance policy
- Clock visibility
- Diagram Grammar
- Template Candidate

### WP4 — RTL Architecture Analyzer

- Hierarchy analysis
- Architecture collapse/grouping
- Signal -> Transaction
- Data Flow extraction
- Memory/FIFO/Buffer recognition
- Repeat group detection
- Clock/CDC extraction
- Evidence/Confidence

### WP5 — Specification vs RTL Diff

- Missing in Specification
- Extra in Specification
- Changed
- Renamed candidate
- Implementation Detail candidate
- Uncertain
- Human decision workflow

### WP6 — Persistent Layout / Milestone Baseline

- Layout Model separation
- Protected reviewed positions
- Layout lineage
- Incremental layout
- Reserve space
- Tombstone
- Structured design/layout diff
- Previous/Current/Diff/Overlay

### WP7 — AI Modes / Permission Boundary

- Mode
- View
- Scope
- Execution Policy
- Protection Policy
- Schema-level allowed operations

### WP8 — Architecture Quality Reviewer

- Abstraction checks
- Major Data Flow checks
- Memory/PLL checks
- Reference grammar checks
- Layout stability checks
- Semantic repair proposal

## 3. Recommended Dependency Order

```text
WP0 Architecture IR
 |
 +--> WP1 Template System
 |      |
 |      +--> WP2 Specification Extractor
 |      +--> WP3 Reference Analyzer
 |
 +--> WP4 RTL Analyzer
 |      |
 |      +--> WP5 Spec vs RTL Diff
 |
 +--> WP6 Persistent Layout
 |
 +--> WP7 AI Modes / Permission
 |
 `--> WP8 Quality Reviewer
```

WP8は早期に最小版を用意し、各WPのAcceptanceで利用する。

## 4. Suggested Issue Split

1. Epic: Architecture Diagram AI Redesign
2. Architecture IR core schema and Stable ID
3. Architecture hierarchy and View Policy
4. Transaction/Data Flow semantic model
5. Repeated Instance representation and placement semantics
6. Template Region/Slot/Anchor model
7. CAD Template authoring and Save as Template
8. AI Template Fill workflow
9. Specification-to-Architecture extractor
10. Reference Diagram Analyzer and Diagram Grammar
11. RTL-to-Architecture analyzer
12. Specification vs RTL Architecture Diff
13. PLL / Clock Domain / Async Boundary model and views
14. Persistent Layout and Milestone Baseline
15. Incremental Layout and Tombstone/Diff views
16. AI Mode / Scope / Execution permission boundary
17. Architecture Quality Reviewer and E2E acceptance

## 5. Branch / PR Policy

本仕様策定Branch:

`feature/architecture-ai-redesign`

実装は原則としてIssue単位にBranchを作成し、1 Issue = 1 Branch = 1 PRとする。

Issue間の依存を本文へ明記し、巨大な一括PRを避ける。

## 6. First Vertical Slice

最初の実装検証では全機能を作らず、以下の1本を通す。

```text
Designer Notes
 -> Architecture Candidate
 -> Architecture IR
 -> Standard L0 Template
 -> Template Fill
 -> Preview
 -> Render
 -> Architecture Quality Review
```

Scenario:
- PCIe
- DMA
- NoC
- Compute Cluster x8
- Local SRAM
- L2
- HBM
- Major PLL x2

Acceptance:
- valid/readyはL0へ出さない
- Compute x8はStack表示
- Memoryを独立表示
- Major PLLを表示
- Left-to-right main flow
- Template fixed regionsを壊さない

## 7. Second Vertical Slice

```text
Existing Architecture IR
 + RTL
 -> RTL Derived Architecture
 -> Structural Diff
 -> Human decisions
 -> Incremental Diagram Update
 -> Milestone Diff View
```

Acceptance:
- 新規Architecture significant blockを検出
- Implementation detail候補を区別
- Existing reviewed positionsを維持
- Added/DeletedがDiffで見える
- Deleteで自動Compactしない

## 8. Definition of Done

本RedesignのDoneは単にGUI操作やSchemaが存在することではなく、以下を満たすこと。

- RTLなしの仕様検討からL0図をTemplate Fillで生成できる。
- ReferenceをDiagram Grammarへ変換し再利用できる。
- RTLからArchitecture Candidateを逆解析できる。
- 仕様とRTLの差分を構造的にレビューできる。
- マイルストーン間でLayout consistencyを維持できる。
- Architecture Qualityを機械的に評価できる。
- PowerPointで毎回一から描くより、再利用・更新・差分確認で明確な生産性向上がある。
