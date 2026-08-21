# Persistent Layout and Milestone Diff Specification

## 1. Purpose

開発初期から最終仕様まで、マイルストーンレビューで一度提示したArchitecture Diagramの視覚的一貫性を最大限維持する。

最新設定から毎回全面Auto Layoutを行わない。

## 2. Core Rule

Architecture Diagram生成は以下から行う。

```text
Current Architecture IR
+
Previous Persistent Layout
+
Design Diff
+
Milestone Baseline
```

## 3. Logical Model vs Layout Model

Logical Model:
- Block
- Memory
- Transaction
- Connection
- PLL
- Clock Domain
- CDC

Layout Model:
- x / y
- width / height
- region
- stack/grid placement
- connection route
- label position
- overlay geometry

回路変更と図の位置変更を別イベントとして扱う。

## 4. Milestone Baseline

例:
- M0 Concept
- M1 Architecture Review
- M2 RTL Start
- M3 Design Review
- M4 RTL Freeze
- M5 Final

Baselineには以下を保存する。
- Architecture IR version
- Layout version
- View settings
- Geometry
- Connection route
- Designer Override
- Protected elements

## 5. Layout Protection

Review済み主要Blockは原則Protectedにする。

```json
{
  "id": "block.l2",
  "layoutProtected": true,
  "reviewed": true,
  "lockedSince": "M2"
}
```

AI/Auto Layoutは明示承認なしに移動しない。

## 6. Incremental Layout Priority

1. Protected Block位置維持
2. Existing Block相対位置維持
3. Primary Data Flow方向維持
4. Existing Connection Route維持
5. New Blockを空き領域へ配置
6. New Connection追加
7. 必要な場合のみ最小限の既存要素移動をProposal

## 7. New Block Placement

優先順位:
1. Existing free space
2. Connected Block近傍
3. Reserved space
4. Same Region expansion
5. Existing Block movement proposal

## 8. Reserve Space

初期図を過度に詰めず、将来拡張用の余白を許容する。

Region単位で拡張余地を保持する。

## 9. Delete Policy

Block削除時に自動Compactしない。

```text
Before: A  B  C  D
After : A     C  D
```

`A C D`へ自動で詰めない。

CompactはDesignerの明示操作のみ。

## 10. Tombstone

削除要素の旧位置をDiff表示用に保持する。

```json
{
  "id": "block.b",
  "status": "deleted",
  "lastPosition": {"x": 500, "y": 300},
  "deletedAt": "M3"
}
```

Current Viewでは非表示、Diff Viewでは旧位置にDeletedとして表示できる。

## 11. Change Types

- added
- deleted
- modified
- renamed
- moved
- connection_added
- connection_deleted
- connection_modified

`modified`と`moved`を区別する。

## 12. Structured Diff

```json
{
  "from": "M2",
  "to": "M3",
  "addedBlocks": [],
  "deletedBlocks": [],
  "modifiedBlocks": [],
  "addedConnections": [],
  "deletedConnections": [],
  "modifiedConnections": []
}
```

画像Diffだけに依存しない。

## 13. Review Views

- Previous
- Current
- Diff
- Overlay

OverlayではPrevious/Currentを同一座標に重ね、位置維持されていれば変更箇所だけが目立つこと。

## 14. Layout Lineage

```text
M0 Layout
  -> M1 Layout
      -> M2 Layout
          -> M3 Layout
```

```json
{
  "layoutId": "top_arch_m3",
  "parentLayoutId": "top_arch_m2"
}
```

最新RTLから新規Layoutを起こすのではなく、親Layoutを継承する。

## 15. View Layout Sharing

同一Milestoneの以下Viewは同じBase Layoutを共有する。
- System Architecture
- Clock Domain
- Async Boundary
- Power Domain
- Reset Domain
- Bandwidth / Performance

Clock/CDC等はOverlayとして追加する。

## 16. Layout Change Proposal

Protected Block移動が必要な場合、自動適用しない。

Proposalに以下を含める。
- move target
- delta
- reason
- affected reviewed elements
- rerouted connections

## 17. Acceptance Criteria

- Milestone Baselineを保存できる。
- Current Architecture更新時にPrevious Layoutを継承できる。
- Protected Blockが自動で移動しない。
- Deleteで周囲を自動Compactしない。
- Added/Deleted/Modified/Movedを区別できる。
- Previous/Current/Diff/Overlayを表示できる。
- System/Clock/CDC Overlayが同一Base Layoutを共有する。
