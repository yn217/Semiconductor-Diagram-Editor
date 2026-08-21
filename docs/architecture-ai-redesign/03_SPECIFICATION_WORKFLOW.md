# Specification-First Architecture Workflow

## 1. Purpose

RTLがまだ存在しない仕様検討・アーキテクチャ設計段階で、要求、設計メモ、仕様書断片、設計者入力から仕様書向けArchitecture Diagramを生成する。

本フローでは、AIは`図を直接描く`のではなく、まずArchitecture Candidateを作る。

## 2. Inputs

- Requirements
- Design Notes
- Existing Specification
- Meeting Notes
- Designer Instructions
- Optional Reference Diagram / Approved Template

RTLは必須ではない。

## 3. Processing Stages

```text
Text / Notes / Specification
          |
          v
Semantic Extraction
          |
          v
Architecture Candidate
          |
          v
Human Review / Designer Override
          |
          v
Architecture IR
          |
          v
Template Fill
          |
          v
Diagram Preview
```

## 4. Extracted Information

AIは最低限以下を抽出・推定する。

- Major Functional Blocks
- Major Memories
- External Interfaces
- Major Data Sources / Destinations
- Main Data Flow
- Request / Response relationships
- Repeated Instance groups
- Major PLL / Clock Source if specified
- Clock Domain / Frequency if specified
- Async relationship if specified
- Architecture hierarchy
- Uncertain / Missing Information

## 5. Architecture Candidate

AIは座標ではなく意味構造を返す。

例:

```text
Primary Story:
PCIeから入力したDataをDMA/NoC経由でCompute Clusterへ供給し、結果をL2経由でHBMへ保存する。

Blocks:
- PCIe Interface
- DMA
- NoC
- Compute Cluster x8
- L2 Cache
- HBM Controller

Memory:
- Local SRAM per Compute Cluster
- L2 Cache
- HBM

Clock:
- PLL0 -> Compute 1.5GHz
- PLL1 -> NoC/L2 1.0GHz
```

## 6. Uncertainty

情報がない場合、AIは勝手に埋めず以下として扱う。

- unknown
- unspecified
- inferred with reason
- requires designer decision

Architecture Diagramに影響する推定はPreview/Proposal対象とする。

## 7. L0 Policy

L0では以下を優先する。

Include:
- Major Block
- Memory Block
- External I/F
- Major Data Flow / Transaction
- Major PLL location

Exclude by default:
- valid / ready
- detailed handshake
- individual registers
- implementation-only submodules
- detailed clock tree
- gate-level logic

## 8. L1/L2 Expansion

L0で確定したArchitecture hierarchyを基準に、Block章ではL1へ展開する。

L2ではInterface/Datapath詳細としてvalid/ready、address、command、response等を表示可能とする。

L0/L1/L2は別々の図モデルを持つのではなく、同一Architecture IRのViewとして扱う。

## 9. Human Review Gate

Template Fill前に以下を確認できること。

- AIが抽出したBlock
- Grouping
- Memory
- Primary Data Flow
- Repeated Instance representation
- Hidden elements
- Uncertain items

DesignerはArchitecture Candidateを修正し、その結果をArchitecture IRへ確定する。

## 10. Acceptance Criteria

- RTLなしでArchitecture Candidateを作れる。
- 図を描く前に抽出結果をレビューできる。
- L0で細かいHandshakeを自動的に除外できる。
- Major Memoryを独立Architecture Elementとして扱える。
- Major PLL locationをL0へ含められる。
- Repeated InstanceをStack/Grid等として提案できる。
- Uncertain情報を明示し、推測を確定値として扱わない。
- Approved TemplateへArchitecture IRをFillできる。
