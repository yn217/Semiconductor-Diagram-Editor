# 半導体仕様書向けWeb Diagram Editor 実装仕様書

## 1. 目的

Verilog/SystemVerilogに近い意味構造をJSONで記述し、ブラウザで自動描画・微調整・再保存できる半導体仕様書向けエディタを実装する。概要ブロック図、Module階層図、RTL/ゲート図、CDC図、Architecture Concept Diagramを同一モデルで扱う。

## 2. 非目標

- Transistor/Layout編集
- 論理合成やSTAの代替
- CDC Sign-offツールの代替
- `Subsystem`、`Generic Block`という独立Symbol type

## 3. ファイル分離と上書き

### 3.1 読込順序

1. アプリ内蔵既定値
2. `drawing-defaults.json`
3. `circuit.json`
4. Diagram固有設定
5. `user-overrides.json`
6. GUI一時状態

後勝ちでマージする。配列は丸ごと置換せず、次のキーでマージする。

| 対象 | キー |
|---|---|
| Module Definition | `moduleName` |
| Symbol | `id` |
| Net | `name` |
| Constraint | `id` |
| Clock Domain | `id` |
| Waiver | `id` |

削除は `{ "$delete": true }`、一時無効化は `{ "enabled": false }`。

### 3.2 派生データ

`computedLayout`は再生成可能なキャッシュであり正本ではない。`layoutConstraints`が正本。

## 4. 回路モデル

### 4.1 Module Definition

Moduleは任意数のinput/output/inout、内部Symbol、内部Net、下位Module Instanceを持つ。Definitionは再利用し、Instanceは親Module内で固有の`instanceName`を持つ。循環参照は禁止する。

### 4.2 Symbol共通形式

```json
{
  "id": "ff-001",
  "type": "ff",
  "variant": "dff",
  "instanceName": "u_ff0",
  "properties": {}
}
```

主要`type`:

- `module`
- `ff`
- `logic`
- `mux`
- `memory`
- `clock`
- `cdc`
- `io`
- `junction`
- `region`
- `bus`
- `legend`
- `symbol-array`

### 4.3 Module Instance

```json
{
  "id": "cpu-001",
  "type": "module",
  "moduleName": "cpu_core",
  "moduleDefinition": "cpu_core",
  "instanceName": "u_cpu0"
}
```

Module名とInstance名は独立して表示ON/OFF可能。優先度はInstance > Diagram > Document。

### 4.4 Port

- `name`, `displayName`
- `direction`: `input | output | inout`
- `width`または`range.msb/lsb`
- `role`: data, clock, reset, select, enable, test-enable等
- `side`: left, right, top, bottom
- `order`

Module Portの既定表示は枠内側へ密着する`inset-tab`。外部接続点はModule境界、内部接続点はTab内端。

### 4.5 Net

接続端点の正式表記は`instanceName.portName`。現在Module自身は`$self.portName`。

```json
{
  "name": "pipeline0",
  "width": 32,
  "endpoints": ["u_ff0.Q", "u_mux0.I0"]
}
```

階層を直接貫通する`u_a.u_b.port`は禁止し、Module Portを経由する。bit/range表記を許可する。

## 5. 表示・階層

### 5.1 Module表示

- `collapsed`
- `expanded`
- `expanded-depth`
- `inline`
- `blackbox`

枠は深度ごとに線幅・色を変え、HeaderにModule名とInstance名を表示する。Header下から内側余白を計測する。

### 5.2 Detail Level

- `concept`
- `architecture`
- `rtl`
- `gate`

同一Moduleは複数Diagramを持てる。

### 5.3 Architecture要素

PE配列などは`symbol-array`で生成し、`array-interconnect`で隣接接続を生成する。`region`はVerilog階層を作らない表示領域。`legend`はConnection Classから自動生成する。

## 6. Symbol仕様

### 6.1 IEEE/ANSI特徴形状

AND、OR、XOR、NOT、NAND、NOR、XNORをDistinctive Shapeで描く。形状内部へ`AND`等の機能名を表示する。小型化時はフォント縮小し、勝手に非表示にしない。

### 6.2 MUX

- 縦長の細型台形（既定32×128論理単位）
- 入力表示`0`、`1`
- 下側`SEL`は直線入力。三角を付けない
- 右側`Y`

### 6.3 Comparator

上段`CMP`、下段に`=`, `≠`, `<`, `>`, `≤`, `≥`。演算は`eq/ne/lt/gt/le/ge`。

### 6.4 Register

専用のN-bit Register、Pipeline Registerアイコンは作らない。DFFの`width`と複数DFF配列で表現する。Register File専用アイコンも作らずModuleで表現する。

### 6.5 Memory

SRAM 1P、SRAM 2P、ROM、FIFO、Async FIFOを用意する。

### 6.6 ICG

`ICG (Clock Gating Cell)`。内部を`OR(EN, TESTEN) → Latch → AND(CLK) → GCLK`として表示し、Latch文字とLow-level制御バブルを明示する。

### 6.7 CDC

- 2FF Synchronizer
- 3FF Synchronizer
- Binary→Gray
- Gray→Binary
- Pulse Synchronizer
- Async FIFO

Async FIFOはCollapsed/Architecture/Detailedを持つ。Architectureでは2-port SRAM、Write/Read Address、Full/Empty Logic、Gray変換、双方向2FF Pointer Sync、Clock Domain境界を表示する。

### 6.8 Edge Detector

- Rising: `sig & ~sig_d`
- Falling: `~sig & sig_d`
- Both: `sig ^ sig_d`

Rising/FallingはDFFとANDの内部構造を枠内表示する。

### 6.9 Logic Cloud

省略した組合せ論理を雲形で表示。`abstract/collapsed/expanded`を持ち、collapsed時は隠したSymbol/Netを参照できる。

## 7. 配置制約

### 7.1 共通

- `align`
- `distribute`
- `size`
- `position`
- `order`
- `contain`
- `content-padding`
- `edge-distance`
- `same-size`
- `grid`
- `avoid-overlap`

間隔は`auto`または`fixed`。fixedは`value`と`unit`を持つ。単位はptを既定、px/%も許可。

### 7.2 サイズ

`percent | absolute`、`preserve | ignore | custom`の縦横比。Document全体、type別、Module別、Instance個別に設定できる。

### 7.3 Module内側余白

FF、論理、下位Module、配線ラベルに適用する`content-padding`。上下左右をauto/fixedで個別指定。境界Portは対象外。Moduleサイズは`expand-container/reflow/report-conflict`を選択。

### 7.4 Junction

論理Netは複数端点を持ち、視覚分岐は明示Junctionで丸表示。交差だけなら丸なし。位置は`auto/segment-relative/entity-relative/port-relative/absolute`。可能な限り相対制約を保存する。

## 8. ValidationとBest Effort Rendering

既定は`best-effort`。Document > Module > Symbol > Net > Endpoint > Junction > Constraint単位でエラーを隔離する。

- 不正Symbol: スキップまたはPlaceholder
- 不正Endpoint: 端点だけ除外し、残りを描画
- 不正Constraint: その制約だけ無視
- 循環階層: 循環InstanceをPlaceholder表示
- 重なり: 警告しつつ描画。Pair単位Waiver
- JSON構文エラー: 復旧Parserと最後の正常ASTを利用

Statusへ`Rendered 84/87 symbols`等を表示し、問題には「スキップ」「Fallback」「強制描画」を明記する。

## 9. CDC Check

- Source FFとSynchronizer初段間の組合せ論理: Warning
- Synchronizer段間の組合せ論理: Error
- 別Synchronizer後の関連信号再収束: Warning/Potential
- Logic Cloudは保守的に組合せ論理とみなす
- Convergence depth既定2、最大推奨4
- Async FIFOは正規多bit CDCとして別ルール

図面ベースCDCはSign-offではない。Detected/Potentialを区別する。

## 10. 表示設定

Resetは論理接続を保持したまま`full/port-only/hidden`。非表示でもValidationを継続する。Module/Instance/Port/Net名も独立表示可能。

## 11. 操作

Verdi Schematicプロファイル:

| 操作 | 入力 |
|---|---|
| Zoom In | Shift+z |
| Zoom Out | z |
| Fit All | f/F |
| Fit Selection | Ctrl+F |
| Dynamic Zoom | Ctrl+Mouse Wheel |
| 縦Scroll | Mouse Wheel |
| 横Scroll | Shift+Mouse Wheel |
| Pan | 中ボタンドラッグ |
| Hand Tool | H |
| Zoom Area | Tool選択後左ドラッグ |
| Cancel | Esc |

Canvas focus時だけ適用。JSON/Inspector入力中は通常入力を優先する。

## 12. 推奨アーキテクチャ

- TypeScript + React
- SVG Renderer（Document Modelから分離）
- ZustandまたはRedux
- ELK.js（階層/直交配置）
- Web Worker（Layout/Validation）
- Monaco Editor（JSON）
- JSON Schema + tolerant parser
- IndexedDB（Autosave/last-valid AST）
- File System Access API
- Playwright + Vitest

主要レイヤー:

1. Parser/Schema
2. Semantic Model
3. Override/Merge Resolver
4. Constraint Solver
5. Router
6. SVG Renderer
7. Interaction Controller
8. Validator/CDC Checker
9. Import/Export

## 13. 実装順序

1. Schema/Parser/Merge
2. SVG Symbol Renderer
3. Module/Port/Net/Junction
4. Selection/Pan/Zoom/Undo
5. Constraint/Auto Layout
6. Hierarchy navigation/expanded frame
7. JSON editor round trip
8. Best effort/Problems
9. CDC checks
10. Concept diagrams/arrays/prefix networks

