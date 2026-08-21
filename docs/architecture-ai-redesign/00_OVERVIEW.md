# Architecture Diagram AI Redesign — Overview

## 1. Goal

半導体チップ仕様書向けCADを、AIが自由に座標を生成して図を描く方式から、**AIがArchitectureを理解し、人が決めた図の型を埋め、既存レイアウトを維持しながら差分更新する方式**へ再設計する。

本機能は次の2つの利用フェーズを同一Architecture Modelで支える。

1. **仕様検討・設計フェーズ**: RTLが存在しない状態で、要求、設計メモ、仕様書、設計者入力からArchitecture Diagramを作る。
2. **検証・解析フェーズ**: RTLが存在する状態で、RTLからHierarchy、Data Flow、Memory、Clock/CDC等を逆解析し、既存仕様との不整合や不足を発見する。

## 2. Non-Goal

- RTLをAND/ORゲートへ展開したGate-Level Schematicの自動生成を主目的にしない。
- AIに毎回ゼロから最適レイアウトを考えさせない。
- RTL hierarchyをそのまま仕様書のArchitecture hierarchyとして採用しない。
- Reference画像を単なる見た目の模倣として扱わない。

## 3. Core Concept

```text
Requirements / Notes / Specification       RTL / SDC
                  |                           |
                  v                           v
       Spec Architecture Extractor     RTL Architecture Analyzer
                  |                           |
                  +------------+--------------+
                               v
                       Architecture IR
                               |
                      Template / View Rules
                               |
                               v
                         Layout Model
                               |
                               v
                              CAD
                               |
                         Visual Reviewer
```

## 4. Diagram Views

### L0 — System Architecture

表示:
- Major Block
- Major Memory
- External Interface
- Major Data Flow / Transaction
- Major PLL / Clock Sourceの所在

原則非表示:
- valid / ready等の細かいHandshake
- 個別Register signal
- 詳細Clock Tree
- Gate-Level Logic

### L1 — Block Architecture

表示:
- Major Sub Block
- FIFO / Buffer / Register File / SRAM / Cache
- Major Data Flow / Control Flow

### L2 — Datapath / Interface

表示可能:
- DATA / ADDRESS / COMMAND / REQUEST / RESPONSE
- valid / ready / credit / status
- width / direction

### Clock Domain & Async Boundary View

L0と同じBlock配置を維持し、Overlayとして以下を表示する。
- Clock Domain
- Frequency
- PLL source
- Async Boundary
- CDC methodの簡易表現

### Clock Constraint / SDC View

- Clock Source
- PLL
- Divider
- Clock MUX
- ICG
- Generated Clock
- create_clock / create_generated_clock / set_clock_groups等に対応できる詳細度

## 5. Primary Design Principles

1. Architecture meaningとdrawing geometryを分離する。
2. SignalではなくTransactionをL0/L1の主要単位とする。
3. RTL hierarchyとArchitecture hierarchyを分離する。
4. Memoryを主要Architecture Elementとして扱う。
5. Repeated InstanceはStack / Row / Column / Grid / Meshを使い分ける。
6. Physical/Architectural orderingに意味がある場合はAIの自由な並べ替えを禁止する。
7. Human-authored TemplateをAIが埋めることを標準フローにする。
8. ReferenceはDiagram Grammar / Templateへ変換し、毎回画像を再解釈させない。
9. Milestone Review済みレイアウトはPersistent Layoutとして保護する。
10. 最新設定から毎回全面Auto Layoutしない。
11. Added / Deleted / Modified / Renamed / Movedを区別する。
12. AI変更はSemantic PatchとしてPreview可能にする。

## 6. Target Workflow

### Specification-first

```text
Requirements / Notes
        |
        v
Architecture Candidate
        |
  Human Review
        |
        v
Architecture IR
        |
Template Fill
        |
        v
Specification Diagram
```

### RTL-analysis

```text
RTL
 |
 v
RTL Derived Architecture
 |
 +---- compare ---- Existing Specification Architecture
                     |
                     v
             Missing / Extra / Changed /
             Implementation Detail / Uncertain
```

## 7. Success Criteria

- PowerPointで一から描くより、既存TemplateへAIが情報を埋める方が速い。
- 同じTemplateを複数チップ/ブロックで再利用できる。
- L0/L1/L2/Clock等で一貫したArchitecture Modelを共有できる。
- Milestone間で既存Block位置を維持し、変更点がすぐ分かる。
- RTLがなくても仕様書用図を作れる。
- RTLがある場合は仕様との差分解析に利用できる。
- Reference Diagramの抽象度、Grouping、省略ルール、Flowを構造化して再利用できる。
