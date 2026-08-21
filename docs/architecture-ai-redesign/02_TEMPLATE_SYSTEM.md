# Diagram Template System Specification

## 1. Purpose

AIに毎回自由なFormat/Layoutを考えさせず、**人が決めた図の型へAIがArchitecture情報を埋める**ことを標準フローとする。

PowerPointで人が一から描くより速くするため、Template作成はCAD上の通常操作から簡単に行えること。

## 2. Template Concept

Templateは固定座標だけではなく以下で構成する。

- Region: 大きな意味領域
- Slot: AIがEntityを埋める場所
- Lane: Flowや分類に基づく列/行
- Anchor: Connectionや配置の基準
- Constraint: Align / Distribution / Min Gap等
- View Policy: 表示抽象度

## 3. Example Regions

```text
+--------------------------------------------------+
| Clock / PLL Area                                 |
+-----------+----------------------+---------------+
| Input     | Processing           | Memory        |
| Region    | Region               | Region        |
+-----------+----------------------+---------------+
| External / Output Area                           |
+--------------------------------------------------+
```

AIは`DMAをどのRegionへ割り当てるか`を判断し、RendererはRegion内の座標を決める。

## 4. Template Definition Example

```json
{
  "id": "template.system_architecture.standard01",
  "name": "System Architecture Standard 01",
  "flowDirection": "left_to_right",
  "regions": [
    {"id": "input", "role": "input"},
    {"id": "processing", "role": "processing"},
    {"id": "memory", "role": "memory"},
    {"id": "output", "role": "output"},
    {"id": "clock", "role": "clock_source"}
  ]
}
```

## 5. AI Slot

CAD上の既存Block/Frame/Placeholderを`AI Slot`へ変換できること。

Slot属性例:

```json
{
  "id": "slot.processing.main",
  "slotType": "processing_block",
  "required": false,
  "repeatAllowed": true,
  "maxItems": 4,
  "acceptedRoles": ["processing", "compute"]
}
```

UIでは複雑なJSON入力を要求せず、選択要素から`Make AI Slot`等で設定可能にする。

## 6. Template Fill Mode

入力:
- Architecture IR
- Selected Template
- Target View

処理:
1. Block/Memory/PLL/TransactionをTemplate Region/SlotへSemantic Matchingする。
2. 既存固定Slotを優先する。
3. Repeated Instance representationを適用する。
4. 空きSlotへ割り当てる。
5. Overflow時のみRegion拡張または追加配置をProposalする。
6. Preview後にApplyする。

AIはTemplate構造そのものを無断変更しない。

## 7. Human-authored Template Workflow

1. Designerが通常のCAD操作で見本図を作る。
2. 必要な要素をRegion/Slot/Anchorとして指定する。
3. `Save as Template`を実行する。
4. 別のArchitecture IRへTemplate Fillを実行する。

Templateの作成・編集が複雑な設定ファイル編集になってはならない。

## 8. Reference to Template

Reference画像は毎回`これっぽく描く`ために直接使わない。

推奨フロー:

```text
Reference Image
      |
      v
Reference Analyzer
      |
      v
Template Candidate / Diagram Grammar
      |
  Human Review
      |
      v
Approved Template
```

Approved TemplateはStable IDを持ち、再利用する。

## 9. Repeated Instance Representation

Template/Slotは以下を許容する。
- stack
- row
- column
- grid
- mesh
- custom

Stackは斜めに少しずつずらし、個数を明示する。

物理/Architecture上の並びが重要なInstance GroupはStack化せず、Grid/Row/Column/Customを保持する。

## 10. Template and Milestone Layout

Templateは初期配置の型であり、マイルストーン後のPersistent Layoutを上書きしない。

優先順位:
1. Reviewed / Protected Layout
2. Designer Override
3. Existing Persistent Layout
4. Template Slot/Region
5. Auto Placement

## 11. Acceptance Criteria

- CADで作成した図をTemplateとして保存できる。
- AI Slot/RegionをGUIから指定できる。
- 同一Templateへ異なるArchitecture IRをFillできる。
- Template Fillで固定要素の位置が変わらない。
- Overflow時に全面再配置せずProposalを返す。
- Stack/Grid等のRepeated Instance表現をTemplateで指定できる。
- Template Fill結果をPreview/Apply/Cancelできる。
