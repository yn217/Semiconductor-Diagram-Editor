# RTL to Architecture Analyzer Specification

## 1. Purpose

検証・解析フェーズでRTLが存在する場合に、RTLから仕様書向けのArchitecture Candidateを逆解析し、既存Specification Architectureとの不整合・不足を発見する。

RTL解析結果をそのまま仕様書へ表示してはならない。

## 2. Inputs

- Verilog / SystemVerilog RTL
- Optional SDC
- Existing Architecture IR
- Existing Specification
- Designer Overrides

## 3. Analysis Targets

- Module / Instance hierarchy
- Port / Signal direction and width
- Major Data Flow
- Memory / FIFO / Buffer / Register File
- Repeated Instance groups
- Request / Response relationships
- Arbitration / MUX path where architecturally meaningful
- PLL / Clock source references where available
- Clock Domain
- CDC boundary
- Reset domain where useful

## 4. RTL Hierarchy != Architecture Hierarchy

例:

```text
u_fifo_ctrl
u_fifo_mem
u_fifo_ptr
u_fifo_status
```

はArchitecture上`FIFO` 1 BlockへCollapseできる。

逆に単一RTL Module内部でも、仕様書上重要なSub Blockを複数Architecture Elementへ分割する場合がある。

## 5. Signal to Transaction Grouping

個別Signalを意味的TransactionへGroupingする。

例:

```text
ARADDR / ARLEN / ARVALID / ARREADY + RDATA / RVALID / RREADY
    -> Memory Read
```

L0/L1ではTransactionとして表示し、L2で個別Signalへ展開可能とする。

## 6. Data Flow Extraction

AI/解析器は単なるnet connectivityではなく、可能な範囲で以下を推定する。

- Producer
- Consumer
- Read / Write direction
- Request / Response
- Buffered path
- Memory access
- Main datapath vs control path

ConfidenceとEvidenceを保持すること。

## 7. Repeated Instance Analysis

同一/類似Instance群を検出し、以下を推定する。
- count
- logical grouping
- stack candidate
- row/column/grid/mesh candidate
- physical/architectural orderingの有無

RTL arrayだからGridと決めつけない。

## 8. Clock / CDC Analysis

可能な範囲で以下を抽出する。
- Clock input/source
- PLL / Divider / Clock MUX / ICG
- Clock Domain membership
- Frequency from SDC/spec when available
- Async relationship
- CDC method candidate

Clock Domain ViewではL0と同じBlock位置を使い、Frequency/Async BoundaryをOverlayする。

## 9. Specification vs RTL Diff

RTL Derived ArchitectureとExisting Specification Architectureを比較する。

分類:
- Missing in Specification
- Extra in Specification
- Changed
- Renamed candidate
- Potential Implementation Detail
- Uncertain

例:

```text
Specification:
DMA -> NoC -> L2

RTL Derived:
DMA -> Packet Buffer -> NoC -> System Cache -> L2

Result:
+ Packet Buffer: Potential Implementation Detail
+ System Cache: Missing in Specification / Architecturally Significant Candidate
```

## 10. Human Decision

AIは差分を自動で仕様書へ反映しない。

Designerは各差分に対して以下を選択できる。
- Add to Architecture
- Keep hidden as implementation detail
- Merge into parent
- Rename existing entity
- Ignore
- Investigate

## 11. Evidence and Confidence

各推定には可能な限り以下を持たせる。

```json
{
  "candidate": "System Cache",
  "confidence": 0.82,
  "evidence": [
    "module top.u_sys_cache",
    "shared read/write datapath between NoC and L2"
  ]
}
```

低Confidenceの推定を確定Architectureとして扱わない。

## 12. Acceptance Criteria

- RTLからArchitecture Candidateを生成できる。
- RTL hierarchyをそのまま表示せずCollapse/Grouping候補を作れる。
- Signal群をTransaction候補へまとめられる。
- Memory/FIFO/Bufferを検出できる。
- Repeated Instanceを検出できる。
- Existing SpecificationとのStructural Diffを出せる。
- Implementation Detail候補とArchitecture Significant候補を区別できる。
- 差分はDesigner承認後にのみArchitecture IRへ反映する。
