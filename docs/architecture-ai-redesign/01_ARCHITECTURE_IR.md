# Architecture IR Specification

## 1. Purpose

Architecture IRは、仕様書、設計メモ、RTL解析、Reference解析の結果を共通化し、Diagram ViewやTemplateへ流し込むための中間表現である。

## 2. Separation

Architecture IRは以下を分離する。

- Logical Model: 何が存在し、どう関係するか
- Layout Model: どこに、どの大きさで、どう配線して描くか
- View Policy: どの抽象度で何を表示するか
- Change Metadata: いつ、何が追加・削除・変更されたか

## 3. Top-Level Shape

```json
{
  "blocks": [],
  "instanceGroups": [],
  "memories": [],
  "transactions": [],
  "connections": [],
  "clockSources": [],
  "plls": [],
  "clockDomains": [],
  "cdcBoundaries": [],
  "powerDomains": [],
  "resetDomains": [],
  "hierarchy": [],
  "viewPolicies": [],
  "layouts": [],
  "milestones": [],
  "diffs": []
}
```

## 4. Stable ID

全ての主要EntityにStable IDを付与する。

例:

```json
{
  "id": "block.dma0",
  "name": "DMA"
}
```

Rename後も同一EntityならIDを維持する。

Stable IDは以下に利用する。
- Persistent Layout
- Milestone Diff
- Rename判定
- Designer Override
- Semantic Patch
- Reference/RTLとの対応付け

## 5. Block

```json
{
  "id": "block.dma0",
  "name": "DMA",
  "type": "module",
  "rtlPath": "top.u_dma",
  "architectureParent": "top",
  "architectureRole": "data_movement",
  "importance": "major",
  "minViewLevel": "L0",
  "region": "io",
  "placementSemantics": "architectural"
}
```

### importance
- major
- normal
- detail

### placementSemantics
- none: 位置に意味なし
- architectural: 相対位置/順番に意味あり
- physical: Physical Design上の位置関係に意味あり

## 6. Architecture Hierarchy

RTL hierarchyとは独立して保持する。

例:

```text
RTL: u_fifo_ctrl + u_fifo_mem + u_fifo_ptr + u_fifo_status
Architecture: FIFO
```

AIはArchitecture Candidateを提案できるが、Designer Override可能とする。

## 7. Memory

Memoryは通常Blockとは区別可能にする。

対象例:
- SRAM
- ROM
- FIFO
- Register File
- Cache
- CAM
- Scratchpad
- Local Memory
- DDR
- HBM

```json
{
  "id": "memory.local_sram",
  "name": "Local SRAM",
  "memoryType": "SRAM",
  "capacity": "2MB",
  "ports": 2,
  "importance": "major"
}
```

## 8. Semantic Connection

```json
{
  "id": "conn.dma_l2.write",
  "source": "block.dma0",
  "destination": "memory.l2",
  "semanticRole": "data",
  "importance": "major",
  "transaction": "transaction.dma_write"
}
```

semanticRole候補:
- data
- address
- command
- request
- response
- control
- status
- interrupt
- clock
- reset
- test

## 9. Transaction

個別SignalをL0/L1で束ねる意味単位。

```json
{
  "id": "transaction.mem_read",
  "name": "Memory Read",
  "source": "block.compute",
  "destination": "memory.l2",
  "signals": ["araddr", "arvalid", "arready", "rdata", "rvalid", "rready"],
  "importance": "major"
}
```

L0では`Memory Read`の1本として表示し、L2で個別信号へ展開可能にする。

## 10. Repeated Instance Group

```json
{
  "id": "group.compute_array",
  "instanceType": "ComputeCore",
  "instanceCount": 64,
  "representation": "grid",
  "placementSemantics": "architectural",
  "rows": 8,
  "columns": 8,
  "viewRepresentation": {
    "L0": "stack",
    "L1": "grid",
    "L2": "grid"
  }
}
```

representation:
- single
- stack
- row
- column
- grid
- mesh
- custom

RTL arrayであることだけを理由にGrid化してはならない。

## 11. PLL / Clock Domain

```json
{
  "id": "pll.cpu",
  "name": "CPU PLL",
  "importance": "major",
  "visibleInViews": ["L0", "ClockDomain"],
  "drives": ["clock_domain.cpu"]
}
```

```json
{
  "id": "clock_domain.cpu",
  "name": "CPU_CLK",
  "frequency": "2.0GHz",
  "source": "pll.cpu",
  "members": ["block.cpu_cluster"]
}
```

## 12. CDC Boundary

```json
{
  "id": "cdc.cpu_to_noc",
  "sourceBlock": "block.cpu_cluster",
  "destinationBlock": "block.noc",
  "sourceDomain": "clock_domain.cpu",
  "destinationDomain": "clock_domain.noc",
  "crossingType": "async",
  "cdcMethod": "async_fifo"
}
```

cdcMethod候補:
- sync_2ff
- sync_3ff
- async_fifo
- pulse_sync
- gray
- handshake
- custom
- unknown

## 13. View Policy

例:

```json
{
  "view": "L0",
  "includeImportance": ["major"],
  "includeSemanticRoles": ["data", "request", "response"],
  "showMajorPll": true,
  "showClockTree": false,
  "showHandshakeSignals": false
}
```

## 14. Designer Override

Designer OverrideはAI推定より常に優先する。

Override可能対象:
- Architecture Parent
- Block Name
- Importance
- View Level
- Transaction
- Representation
- Placement Semantics
- Clock Domain
- CDC Method
- Layout Lock
- Connection Route

## 15. Hidden Elements

AIが省略した情報を記録する。

```json
{
  "element": "dma_valid",
  "hiddenIn": "L0",
  "reason": "Handshake signal excluded from L0"
}
```

省略を追跡可能にし、重要要素の誤削除をレビューできること。
