# GUI定量品質評価仕様書

## 1. 目的

本仕様は、Web CADのGUI変更を、スクリーンショットの主観評価だけに依存せず、DOM・SVG・Playwrightの実測値で比較・回帰検出するための基準を定める。

これはISO 9241-11におけるUsability全体を自動判定するものではない。
自動評価の対象は、Effectiveness / Efficiency / Readability / Accessibilityに関係する観測可能な指標に限定する。
SUS、満足度、初見の理解度は、別途ユーザーテストまたはレビューで評価する。

## 2. 評価対象

### 2.1 固定ビューポート

CIでは次のビューポートを標準とする。

| ID | 幅 | 高さ | 用途 |
|---|---:|---:|---|
| desktop | 1440 | 900 | 標準操作 |
| compact | 1280 | 720 | パネル重なり・Popup配置 |
| narrow | 1024 | 768 | Ribbon折返し・最小実用幅 |

フォント、deviceScaleFactor、Browserは固定する。
スクリーンショット比較は補助とし、合否は原則DOM/SVG計測値で判定する。

### 2.2 代表タスク

最低限、次の操作シナリオを計測する。

1. Sampleを開く
2. Symbolを挿入する
3. Symbolを移動する
4. PortからPortへ接続する
5. 2つ目のSinkを同一Netへ追加する
6. Zoom Areaを実行する
7. JSON/CSS Editorを開く
8. Undo/Redoで操作を復元する

## 3. 指標

### 3.1 Target Geometry

`[data-testid]` または意味のあるARIA roleを持つ操作対象について、次を収集する。

```ts
type TargetMetric = {
  id: string;
  role: string;
  rect: { x: number; y: number; width: number; height: number };
  visible: boolean;
  clipped: boolean;
};
```

基準：

| 指標 | Warning | Fail |
|---|---:|---:|
| 通常操作Targetの最小幅/高さ | 24px未満 | 20px未満 |
| 主要操作Target | 40px未満 | 32px未満 |
| Port hit area | 12px未満 | 10px未満 |
| 画面外・親OverflowによるClip | 1件 | 1件 |
| 重複Target | 1件 | 2件以上 |

視覚上のSymbol Portが小さくても、操作用Hit Areaが12px以上あれば合格とする。

### 3.2 Fitts Cost

操作対象へのポインタ移動コストを次式で計算する。

```text
ID = log2(D / W + 1)
```

- `D`: 前Target中心から次Target中心までの距離
- `W`: 移動方向におけるTarget幅

代表タスクごとに、次を保存する。

```text
pointer_distance_px
fitts_bits_total
click_count
drag_count
mode_change_count
```

回帰判定は絶対値だけでなく、基準ブランチとの差分で行う。

```text
Fail: fitts_bits_total が基準比20%以上増加
Warning: 10%以上増加
```

### 3.3 操作効率

KLMの完全な人間性能予測ではなく、UI比較用の相対スコアとして扱う。

```text
estimated_ms =
  200 * key_count +
  1100 * point_count +
  400 * click_count +
  1500 * mode_change_count +
  300 * mental_pause_count
```

係数は初期値であり、実ユーザーテスト後に変更してよい。
絶対時間を性能保証として解釈してはならない。

### 3.4 Layout Geometry

Ribbon、Toolbar、Editor、Hierarchy、Inspectorについて以下を計算する。

```text
alignment_rms_px
spacing_mean_px
spacing_coefficient_of_variation
symmetry_error
unused_area_ratio
element_density
```

初期基準：

| 指標 | Warning | Fail |
|---|---:|---:|
| 同一Group内Alignment RMS | 3px | 6px |
| 同一列のSpacing CV | 0.25 | 0.40 |
| 主要PanelのSymmetry Error | 8px | 16px |
| Text/ButtonのBounding Box重複 | 0件 | 1件 |

### 3.5 Visual Clutter

DOMから取得できる簡易指標を標準とする。

```text
element_density = occupied_area / viewport_area
control_density = visible_controls / usable_area
text_density = text_bounds_area / usable_area
color_entropy = distinct_visible_color_count / visible_element_count
```

同一画面の変更前後を比較し、主観的な「ごちゃごちゃ感」の代理指標として使う。
画像ベースのFeature CongestionやSubband Entropyは、後続のオフライン分析として追加する。

```text
Fail: control_density または element_density が基準比25%以上増加
Warning: 15%以上増加
```

### 3.6 Accessibility Quality Gate

Playwright上でaxe-coreを実行し、次を合否対象とする。

- critical: 0件
- serious: 0件
- form controlのaccessible name欠落: 0件
- キーボード操作不能な主要操作: 0件
- Popup / DialogのEscape終了不能: 0件
- focusが画面外へ消えるケース: 0件

TargetサイズはWCAGの補助指標として記録するが、CADのPort操作では専用の12px基準も併記する。

## 4. CAD固有の品質指標

### 4.1 接続操作

接続タスクでは次を記録する。

```text
source_to_destination_pointer_distance
port_hit_area_px
connection_preview_latency_ms
invalid_connection_feedback_ms
connection_click_count
connection_mode_changes
```

基準：

- Port Hit Area: 12×12px以上
- Invalid理由表示: 500ms以内
- Source選択からPreview表示: 100ms以内
- クリック→クリック接続: 2クリック
- 接続成功後もConnection Toolを維持

### 4.2 Module / Hierarchy

- Symbol移動でModule Frameが変化しない
- Nested Moduleの祖先Frameが変化しない
- PopupがEditor/Hierarchyに隠れない
- Hierarchy Drag中のDrop候補が一意に判定できる

Frameの変化量は次で検査する。

```text
abs(before.x - after.x) +
abs(before.y - after.y) +
abs(before.width - after.width) +
abs(before.height - after.height)
```

通常移動では0でなければFailとする。

### 4.3 Routing

- 接続確定後のPathが直交している
- Routing Gridの整数倍座標に吸着している
- Symbol Keep-outを横切らない
- Module BoundaryをPort以外で横切らない
- CrossingだけではJunctionを作らない

## 5. Report形式

CIはJSONとMarkdownの両方を出力する。

```json
{
  "commit": "<git sha>",
  "viewport": "desktop",
  "scores": {
    "layout": 0,
    "motorEfficiency": 0,
    "taskEfficiency": 0,
    "readability": 0,
    "accessibility": 0
  },
  "metrics": {},
  "violations": []
}
```

スコアは説明用の集約値であり、合否は個別のFail条件を優先する。

## 6. 実装計画

### Phase 1: Geometry Collector

`e2e/helpers/guiMetrics.ts` を作成し、Playwright Pageから次を収集する。

- visible elementのRect
- target size
- clipping判定
- overlap判定
- computed color / font / overflow
- SVG Port、Module Frame、Net pathの座標

### Phase 2: Task Trace Collector

Playwright操作ヘルパーに次を記録する。

- pointerdown / pointerup
- click
- key press
- tool change
- model mutation
- status feedback

操作ログは次の共通形式にする。

```ts
type GuiTraceEvent = {
  kind: 'pointer' | 'keyboard' | 'click' | 'tool' | 'mutation' | 'feedback';
  timestamp: number;
  target?: string;
  x?: number;
  y?: number;
  detail?: string;
};
```

### Phase 3: Metric Calculator

純粋関数として、Fitts、KLM相対時間、density、alignment、spacing、clippingを計算する。
入力はJSONに限定し、ブラウザ依存処理と計算処理を分離する。

### Phase 4: Accessibility Gate

Playwrightへaxe-coreを導入し、主要画面のcritical/serious違反をCIでFailにする。

### Phase 5: Regression Baseline

`tests/fixtures/gui-metrics-baseline.json` に基準値を保存する。
基準更新はGUI変更と同じPull Requestで明示的に行う。

## 7. CI合否ルール

```text
Fail:
  critical/serious accessibility issue > 0
  target clipping > 0
  required task failed
  module frame changed during ordinary symbol move
  Fitts cost increase >= 20%
  task click count increase >= 2
  connection preview latency > 100ms

Warning:
  warning accessibility issue > 0
  target below 24px
  Fitts cost increase 10-20%
  density increase 15-25%
  spacing CV > 0.25
```

## 8. 解釈上の注意

機械評価は、UIの比較・回帰検出・明白な欠陥の発見に使う。
「使いやすさ」の最終判断、学習容易性、満足度、意味理解は、代表ユーザーによるタスクテストと併用する。
KLM、Fitts、clutter、集約スコアを単独でリリース判断の根拠にしてはならない。
