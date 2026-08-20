# 半導体用2D CAD Web 不足機能実装仕様

作成日: 2026-08-20  
実装基準: `2eecf1e Add Codex spec-vs-implementation gap review`  
関連文書: `SPEC_IMPLEMENTATION_GAP_REVIEW.md`

注記: 作成中にcapability関連を含む未コミット変更を検出したため、それらを評価対象へ含めず、実装基準を上記コミットへ固定した。

進行中の変更を統合するときは、本仕様の要求IDと受入れ条件を満たすかを改めて照合する。

## 1. 目的

本仕様は、ギャップレビューで未達または部分実装と判定した機能を、開発者が実装単位へ分割できる粒度で定義する。

対象は、幾何情報の一元化、固定サイズ制約、配線品質、視覚受入れ、Ribbon、ICG表示、起動導線、編集履歴、手動Junction、reflow、E2E環境、進捗文書である。

意味モデル、v1とv2のプロジェクト読込み、IndexedDB autosave、MCPのdraftからcommitまでのトランザクションは既存実装を維持する。

直前の `eaa011a` で追加されたDFF、同期器、Logic Cloud、ICGの視覚修正は、再実装の対象にしない。

ただし、これらの記号も人によるGolden承認と画面単位の視覚受入れを通す。

## 2. 要求レベル

各要求は次の三段階で扱う。

- **必須**：視覚品質と編集整合性を成立させるため、次の完成判定までに実装する。
- **推奨**：主要ワークフローを完成させるため、必須項目の後に実装する。
- **延期可**：画面に未実装の入口を残さないことを条件に、後続リリースへ送れる。

「延期可」は、無効なボタンやプレースホルダーを表示したままにしてよいという意味ではない。

未実装の機能は、利用できるようになるまで画面から隠す。

## 3. 実装対象と依存関係

| ID | 機能 | 要求レベル | 依存先 |
|---|---|---|---|
| GEO-1 | GeometrySceneとRenderSceneの責務分離 | 必須 | なし |
| GEO-2 | 描画、配線、選択、当たり判定の共通幾何化 | 必須 | GEO-1 |
| CAP-1 | 記号capabilityの一元管理 | 必須 | GEO-1 |
| CAP-2 | 固定サイズ制約の全更新経路への適用 | 必須 | CAP-1 |
| RTE-1 | Module境界ポートのRouter v2化 | 必須 | GEO-1 |
| RTE-2 | clearance、lead、lane制約 | 必須 | RTE-1 |
| RTE-3 | Router診断と適用率の可視化 | 必須 | RTE-2 |
| VIS-1 | 承認付きGolden記号 | 必須 | GEO-2 |
| VIS-2 | 配線マイクロベンチと画面差分 | 必須 | RTE-2、VIS-1 |
| ICG-1 | ICGの3表示モード完成 | 必須 | CAP-1、VIS-1 |
| UI-1 | Ribbon command層 | 推奨 | CAP-2 |
| UI-2 | Ribbon各タブの機能接続 | 推奨 | UI-1、RTE-3 |
| UI-3 | Insertの「その他」パレット | 推奨 | UI-1 |
| PRJ-1 | 起動時のプロジェクト選択画面 | 推奨 | 既存workspace |
| HIS-1 | 再配線を含む統一Undo履歴 | 推奨 | RTE-2 |
| JCT-1 | 手動Junctionの配置、移動、保持 | 推奨 | HIS-1、RTE-2 |
| LAY-1 | `overflow: reflow` | 延期可 | HIS-1 |
| QA-1 | 再現可能なE2Eと視覚回帰 | 必須 | VIS-2、UI-2 |
| DOC-1 | 実装状態と受入れ状態の分離 | 必須 | QA-1 |

推奨する実装順は、GEO、CAP、RTE、VIS、ICG、UI、HIS、JCT、PRJ、QA、DOCである。

QAは最後にまとめて追加せず、各機能の受入れテストを実装と同じ変更へ含める。

## 4. 共通設計原則

### 4.1 意味モデルと表示モデルを分離する

`circuit.json` は接続、役割、インスタンス、表示モードなどの意味情報を保持する。

絶対座標、SVG Path、選択領域、配線経路は導出情報として扱う。

導出情報を `circuit.json` へ重複保存しない。

手動配置、waypoint、手動Junctionなど、利用者が明示した配置情報だけをlayout文書へ保存する。

### 4.2 幾何計算を二段階に分ける

現在の `RenderScene` は、Routerが作るnet経路を含むため、Router自身が完成済みRenderSceneを入力にすると循環依存になる。

この循環を避けるため、配線前の **GeometryScene** と配線後の **RenderScene** を分ける。

```text
Document + LayoutDocument + Style
                 ↓
          GeometryEngine
                 ↓
           GeometryScene
          ├─→ Router
          ├─→ HitTest
          └─→ DragPreview
                 ↓
        NetRouteGeometry[]
                 ↓
           RenderScene
          ├─→ SVG Renderer
          ├─→ Selection Overlay
          ├─→ Element Map
          └─→ Debug Overlay
```

RouterはGeometrySceneのsymbol、module、port、keepoutを読む。

RendererはRenderSceneだけを読み、`LayoutNode.instance.node` を直接描画しない。

### 4.3 更新入口をCommandへ集約する

Canvas、Inspector、Ribbon、キーボードショートカット、MCPは、同じ編集Commandまたは同じ検証関数を使う。

UIごとにリサイズ可否や選択条件を再実装しない。

MCPはUIを経由しないため、最終的な制約検査をcoreのCommand境界で実行する。

### 4.4 互換性を壊す変更は診断可能にする

古い文書に固定サイズ記号のサイズ上書きがある場合、そのプロパティを読込み時に削除しない。

描画では自然サイズを使い、Problemsへ `FIXED_SYMBOL_SIZE_OVERRIDE_IGNORED` を追加する。

利用者が修正操作を選んだ場合だけ、該当する上書きを文書から除去する。

## 5. GeometryScene仕様

### 5.1 データ型

`src/core/layout/types.ts` に次の型を追加する。

型名は実装時に既存の命名規則へ合わせて変更してよいが、責務を統合してはならない。

```ts
export type GeometryShape =
  | { kind: 'rect'; rect: Rect; radius?: number }
  | { kind: 'circle'; center: Point; radius: number }
  | { kind: 'polygon'; points: Point[] }
  | { kind: 'path'; d: string; transform?: Matrix2D };

export interface SymbolCapabilities {
  resize: 'none' | 'both';
  matchSize: boolean;
  aspectRatio: 'fixed' | 'free';
  displayModes?: readonly string[];
}

export interface ScenePort {
  name: string;
  direction: Direction;
  role?: PortRole;
  side: Side;
  at: Point;
  normal: PortNormal;
  minimumLead: number;
  width?: number | string;
  ownerId: string;
  ownerKind: 'module' | 'symbol';
}

export interface SceneSymbol {
  id: string;
  bounds: Rect;
  renderNode: SvgNode;
  visualOutline: GeometryShape[];
  selectionBounds: Rect;
  hitGeometry: GeometryShape[];
  routingKeepout: Rect;
  ports: ScenePort[];
  capabilities: SymbolCapabilities;
  routingGeometryVersion: 1 | 2;
}

export interface SceneModule {
  id: string;
  bounds: Rect;
  innerBounds: Rect;
  ports: ScenePort[];
  capabilities: SymbolCapabilities;
}

export interface GeometryScene {
  symbols: SceneSymbol[];
  modules: SceneModule[];
  symbolById: ReadonlyMap<string, SceneSymbol>;
  portByEndpoint: ReadonlyMap<string, ScenePort>;
}

export interface RenderScene extends GeometryScene {
  nets: NetRouteGeometry[];
  labels: SceneLabel[];
}
```

`ReadonlyMap` をJSON出力へ直接含めない。

MCPのelement mapとdebug APIでは、配列またはplain objectへ変換する。

### 5.2 SymbolDefの拡張

`SymbolDef` へcapabilityとローカル幾何の供給関数を追加する。

```ts
export interface SymbolLocalGeometry {
  visualOutline: GeometryShape[];
  hitGeometry: GeometryShape[];
  selectionBounds?: Rect;
  keepoutMargin?: number;
}

export interface SymbolDef {
  // existing fields
  capabilities: SymbolCapabilities;
  geometry?(
    props: SymbolProps,
    style: SymbolStyle,
    ctx: RenderContext,
  ): SymbolLocalGeometry;
}
```

`geometry()` が未実装の記号は、移行期間だけ外接矩形をvisualOutlineとhitGeometryに使う。

必須Golden対象のMUX、DFF、DFFE、2FF同期器、ICG、Logic Cloudでは、矩形フォールバックを許可しない。

`geometry()` と `render()` が別の寸法を再計算しないよう、両方へ同じ `RenderContext` を渡す。

### 5.3 絶対座標化

GeometryEngineは、記号定義が返したローカル座標を一度だけ絶対座標へ変換する。

回転またはscaleが存在する場合、outline、hitGeometry、port normalへ同じ変換行列を適用する。

scaleは、capabilityが許可した記号にだけ適用する。

固定サイズ記号に保存済みscaleがあっても、scaleを1としてGeometrySceneを生成する。

### 5.4 選択と当たり判定

選択枠は `selectionBounds` を使う。

細線や曲線を持つ記号のクリック判定は `hitGeometry` を使い、視認可能な線の周囲へ4px以上の許容幅を持たせる。

ポートの当たり判定は記号本体より優先する。

重なった候補がある場合の優先順位は、port、junction、symbol body、net segment、moduleの順とする。

当たり判定の結果には `entityId`、`hitKind`、`portName` または `netName` を含める。

### 5.5 移行完了条件

次の直接参照を移行完了後に禁止する。

- `DiagramView` から `LayoutNode.instance.node` を直接描画する処理。
- Routerが `LayoutNode.ports` から端子制約を再構築する処理。
- 選択枠が `node.rect` から独自にmarginを計算する処理。
- CanvasがSymbol typeを直接比較してリサイズ可否を決める処理。

ESLintのrestricted importまたはarchitecture testで、この依存方向を検査する。

### 5.6 受入れ条件

- 同一SceneSymbolのport座標を、Renderer、Router、HitTest、Element Mapが共有する。
- MUXとLogic Cloudの選択枠が視覚外形を含み、過剰な空白を12px以上含まない。
- DFFのD、Q、CLKをクリックした結果が、表示されている端子と一致する。
- debug overlayがvisualOutline、hitGeometry、selectionBounds、keepoutを別色で表示する。
- `SymbolGeometry.visualOutline` と `hitGeometry` に `unknown` 型が残らない。
- GeometrySceneの生成は同じ入力に対して同じ結果を返す。

## 6. 記号capabilityと固定サイズ制約

### 6.1 capabilityの既定値

capabilityはtype名の条件分岐ではなく、各 `SymbolDef` が宣言する。

既定値は安全側へ倒し、未指定の場合を `resize: 'none'` とする。

| 対象 | resize | matchSize | aspectRatio |
|---|---|---|---|
| ff、mux、logic、clock、cdc、memory、arithmetic、comparator、io、bus | none | false | fixed |
| junction | none | false | fixed |
| module | both | true | free |
| region | both | true | free |
| legend | both | true | free |

`generated-circuit`、`symbol-array`、`structural` は定義ごとに明示する。

capabilityを未定義のまま登録した場合は、開発モードで警告を出す。

### 6.2 更新経路の制約

次の全経路で `capabilities.resize` を検査する。

- Canvasのリサイズハンドル表示。
- ドラッグによるリサイズ開始。
- Inspectorの幅、高さ、縦横比入力。
- Ribbonの幅揃え、高さ揃え、サイズ揃え。
- キーボード操作。
- JSON GUI補助操作。
- MCPのsymbol property更新。

固定サイズ記号へのサイズ変更は、無視ではなく構造化エラーとして返す。

```ts
interface CommandRejected {
  code: 'FIXED_SIZE_SYMBOL';
  entityIds: string[];
  message: string;
}
```

複数選択に固定サイズ記号が一つでも含まれる場合、match-sizeを無効にする。

位置揃えと均等配置はサイズを変更しないため、固定サイズ記号にも許可する。

### 6.3 Inspector表示

固定サイズ記号の幅と高さは読取り専用で表示する。

読取り専用値には「記号ライブラリの自然サイズ」という説明を付ける。

`displayMode` やbit widthなど、自然サイズへ影響する意味プロパティは編集できる。

意味プロパティを変更して自然サイズが変わった場合は、同じ中心または固定anchorを保って再配置し、netだけを再配線する。

### 6.4 受入れ条件

- DFFを単独選択してもリサイズハンドルが出ない。
- DFFのInspectorから幅と高さを変更できない。
- DFFとModuleを同時選択するとmatch-sizeが無効になる。
- Moduleだけを複数選択するとmatch-sizeが有効になる。
- MCPからDFFのabsolute widthを変更すると、commit前に `FIXED_SIZE_SYMBOL` を返す。
- 既存文書のDFF size overrideを読んでもデータを失わず、Problemsに診断が出る。

## 7. Router v2仕様

### 7.1 Router v2の適用対象

座標が解決できた電気端子は、Module境界ポートを含めてv2とする。

v1は、未知の記号、port placementが解決できない記号、旧形式を明示的に保持する互換モードに限定する。

`self-port` を常にv1へ設定する現在の分岐を削除する。

Module境界ポートは、現在のframeから見た内向きnormalを持つ。

Moduleの外枠全体を内部配線の障害物にすると内部領域へ入れなくなるため、self-portには外枠keepoutを適用しない。

代わりに、端子方向、minimum lead、他のModule portのclearanceを適用する。

### 7.2 RoutingPolicy

配線定数を個別関数の数値リテラルにせず、次のpolicyへ集約する。

```ts
export interface RoutingPolicy {
  minimumLead: {
    default: number;
    clock: number;
    reset: number;
  };
  symbolClearance: number;
  foreignPortClearance: number;
  parallelSpacing: number;
  nearMissThreshold: number;
  maxPreferredBends: number;
}

export const DEFAULT_ROUTING_POLICY: RoutingPolicy = {
  minimumLead: { default: 18, clock: 20, reset: 20 },
  symbolClearance: 12,
  foreignPortClearance: 12,
  parallelSpacing: 8,
  nearMissThreshold: 8,
  maxPreferredBends: 2,
};
```

roleが `clock` または `reset` の端子には20pxを使う。

その他のroleには18pxを使う。

CSS上のpxとmodel上のptを混在させず、layout座標系の単位へ正規化してからpolicyを適用する。

### 7.3 候補生成

各branchは、始点と終点のlead segmentを先に固定してから中間経路を生成する。

lead segment内に屈曲点を置かない。

候補経路はsymbol keepout、他端子のclearance領域、明示waypoint、手動Junctionを考慮する。

同じ方向へ走る既存segmentから8px未満の候補は、接続を共有する同一netを除いて生成しない。

clock、reset、enable、dataの順序をrole laneへ割り当てる。

laneは絶対座標へ固定せず、対象symbol間の空きcorridor内で相対的に並べる。

DとCLKが同じsymbolへ入る場合、CLKをDより下側のlaneへ優先配置する。

### 7.4 候補評価

既存のlexicographic評価順を維持する。

```ts
interface RouteScore {
  invalidObstacleCount: number;
  portDirectionViolations: number;
  falseConnectionRisk: number;
  bendCount: number;
  overlapLength: number;
  crossingCount: number;
  totalLength: number;
}
```

laneとparallel spacingは候補生成時の制約として扱い、score項目を増やさない。

候補が一つも残らない場合だけ制約を段階的に緩和する。

緩和順は、parallel spacing、preferred bend count、foreign-port clearance、symbol clearanceとする。

obstacle貫通とport逆方向は最後まで緩和しない。

緩和を使ったbranchにはdiagnosticを残す。

### 7.5 RouterDiagnostics

現在の診断へ次を追加する。

```ts
interface RoutingDiagnostics {
  // existing fields
  v2EligibleBranches: number;
  v2RoutedBranches: number;
  mixedBranches: number;
  parallelSpacingViolations: number;
  foreignPortClearanceViolations: number;
  laneOrderViolations: number;
  relaxedBranches: Array<{
    netName: string;
    branchIndex: number;
    relaxedRules: string[];
  }>;
}
```

適用率は `v2RoutedBranches / v2EligibleBranches` で計算する。

座標未解決のbranchはeligibleに含めず、別件数として記録する。

代表プロジェクトでは適用率90%以上を必須とする。

### 7.6 配線マイクロベンチ

次の4回路をfixtureとして固定する。

1. inputからMUX、DFF、outputへ接続し、SELとCLKを別方向から入れる回路。
2. 一つのsourceから3個のsinkへfanoutする回路。
3. Module inputからlogic、DFF、Module outputへ接続する回路。
4. 非同期入力を2FF同期器へ通す回路。

各fixtureは、意味JSON、layout JSON、期待するdiagnostic上限、承認スクリーンショットを持つ。

### 7.7 受入れ条件

- 4マイクロベンチの全eligible branchがv2で配線される。
- 端子から最初の屈曲まで、roleに応じて18pxまたは20px以上ある。
- 配線が接続先以外のsymbol keepoutへ入らない。
- 配線が接続先以外のportから12px未満を通らない。
- 異なるnetの平行segment間隔が8px以上ある。
- DとCLKが同一laneに重ならない。
- crossingへjunction markerを描かない。
- 明示Junctionだけにmarkerを描く。
- 標準マイクロベンチのbranchは2屈曲以内に収まる。
- 制約緩和が発生した場合はProblemsとdebug overlayからbranchを特定できる。

## 8. 視覚品質とGolden仕様

### 8.1 Goldenの対象

第一段階の必須対象は次の6記号とする。

- MUX。
- DFF。
- DFFE。
- 2FF Synchronizer。
- ICGのcompact、standard、detailed。
- Logic Cloud。

第二段階では、Catalogに表示する全記号へ拡張する。

### 8.2 Golden manifest

`tests/golden/manifest.json` を追加する。

```json
{
  "version": 1,
  "entries": [
    {
      "id": "ff-dff-default",
      "source": "human-approved",
      "specVersion": "1.0",
      "svg": "symbols/ff-dff.svg",
      "states": ["normal", "selected"],
      "themes": ["light", "dark", "high-contrast"],
      "status": "approved",
      "approvedBy": "reviewer-name",
      "approvedAt": "YYYY-MM-DD"
    }
  ]
}
```

`approvedBy` を空文字のままapprovedにできないvalidatorを用意する。

生成AIが出した候補をGoldenへ直接登録せず、人がSVGとブラウザー表示を確認してapprovedへ変更する。

### 8.3 比較方法

SVGのバイト比較は、属性順や小数表記だけの差を検出するため、主判定にしない。

SVGを正規化した構造比較と、PlaywrightによるPNG差分を併用する。

PNG差分は、全体の差分率だけでなく、文字、port anchor、選択枠を別領域として報告する。

差分閾値を上げて合格させる変更には、manifestの更新理由と再承認を必要とする。

### 8.4 Catalogの承認表示

Catalogは記号ごとに `draft`、`review-needed`、`approved` を表示する。

通常表示、選択表示、port anchor表示を切り替えられるようにする。

ICGなどvariant内にdisplay modeを持つ記号は、modeごとにカードを表示する。

### 8.5 受入れ条件

- 必須6記号の全状態がmanifestでapprovedになっている。
- Light、Dark、High Contrastで文字と線が背景に埋もれない。
- 100%、125%、150%の表示倍率でラベルが重ならない。
- 選択枠が視覚外形と一致する。
- port anchor表示と実配線の接続点が一致する。
- 4マイクロベンチのスクリーンショットがapprovedになっている。

## 9. ICG表示モード仕様

### 9.1 現在の実装との差

現在の実装は `displayMode` を読み、既定値をstandardとしている。

しかし、compactとstandardが同じmeasureとrender分岐を共有するため、利用者から見た3段階の差がない。

本項では、各モードの情報量と操作方法を確定する。

### 9.2 表示内容

| モード | 表示内容 | 用途 |
|---|---|---|
| compact | 外枠、ICG名、EN、CLK、GCLK、任意のTE略記 | 大規模block図 |
| standard | 外枠、EN保持を表すLatch記号、CLKとのAND、全port名 | RTL仕様図の既定 |
| detailed | OR、Latch、Low-active bubble、AND、内部配線、全port名 | 動作説明 |

standardでは、ORの内部入力構造を省略する。

standardでは、ENを保持するLatchとCLKとのANDを視覚的に区別できる形で描く。

detailedでは、TESTENが有効な場合にOR入力として表示する。

compactでTESTENを表示する場合は `TE` と略記してよいが、意味上のport名は `TESTEN` のまま保持する。

### 9.3 意味契約

全モードでportのname、direction、role、widthを同じにする。

`testEnable: false` の場合だけTESTEN portを除外する。

モード切替でnet endpoint文字列を変更しない。

モード切替で自然サイズが変わる場合はsymbol中心を保ち、接続netだけを再配線する。

### 9.4 UI

Inspectorに「表示モード」のselectを追加する。

選択肢は「コンパクト」「標準」「詳細」とする。

新規挿入時の既定値はstandardとする。

Insertの展開メニューから、各モードを指定して挿入できるようにする。

### 9.5 受入れ条件

- compact、standard、detailedのスクリーンショットが目視で区別できる。
- propertyを省略したICGはstandardで描画される。
- モード切替前後でendpoint解決エラーが発生しない。
- モード切替をUndoとRedoできる。
- detailedの内部文字と線が100%表示で重ならない。

## 10. Ribbon実装仕様

### 10.1 Command層

Ribbonから直接documentやlayoutを変更せず、Commandを呼ぶ。

```ts
interface EditorCommand<T = void> {
  id: string;
  label: string;
  canExecute(ctx: EditorCommandContext): boolean;
  disabledReason?(ctx: EditorCommandContext): string | undefined;
  execute(ctx: EditorCommandContext, arg: T): CommandResult;
}
```

Canvasのコンテキストメニューとキーボードショートカットも同じCommandを使う。

無効なボタンは、理由をtitleまたはtooltipへ表示する。

### 10.2 タブ構成

#### ホーム

Homeには、選択、Hand、Zoom Area、Undo、Redo、基本整列、再配線、Auto Layout、開く、保存、エクスポートを残す。

固定サイズ記号を含む場合のmatch-size無効化はCAP-2に従う。

#### 挿入

頻出記号は現在どおり2段以内に表示する。

各groupの末尾に「その他」を置き、検索可能なpopoverを開く。

popoverはtype、variant、表示モード、主要property presetを一覧表示する。

#### 配置

位置揃え、均等配置、前面と背面、Module内へ移動、Auto Layout、再配線を配置する。

未実装のgroup操作を追加しない。

#### 表示

Zoom、Fit All、grid表示、snap有効化、右パネル、source navigation、Geometry debug overlayを配置する。

grid sizeは8、10、16、20から選択でき、既定値を8とする。

snapは移動開始時ではなく、drop確定時に適用する。

Altまたは設定済み一時解除キーを押している間はsnapを無効にする。

#### 検証

全検証実行、CDC、Problems、Router diagnostics、次の問題、前の問題を配置する。

Router diagnosticsにはv2適用率とrelaxed branch数を表示する。

問題を選択すると、対象entityまたはnetを選択して画面中央へ移動する。

#### スタイル

選択対象のstroke、fill、文字サイズ、表示mode、diagram CSS presetを編集する。

自由入力のCSS editorは既存機能を使い、Styleタブは構造化されたpropertyだけを編集する。

未対応propertyは書込み前に拒否し、無視しない。

#### AI

AIタブは既存MCPのdraft、preview、commit契約を使う。

画面にはprompt、対象scope、変更ファイル、差分、diagnostic、Commit、Discardを表示する。

AIの応答を受け取っただけでは文書を変更しない。

Commit前にbase revisionを検査し、競合時は現在版、提案版、共通baseを表示する。

複数ファイル変更は一つのUndo単位として扱う。

### 10.3 未実装ボタンの扱い

「名前を付けて保存」は、File System Access APIまたはdownload fallbackを実装してから表示する。

「印刷」は、印刷用CSSとpreviewを実装してから表示する。

「CSS設計」はStyleタブの構造化editorへ統合し、別ボタンを残さない。

実装まで延期する機能はdisabled表示ではなく非表示にする。

### 10.4 受入れ条件

- 表示中の全Ribbonタブに「未実装です」が出ない。
- 表示中のボタンは、実行可能または無効理由を説明できる。
- 同じ操作をRibbonとショートカットから実行して同じ履歴entryが作られる。
- Insertの「その他」からCatalog内の全記号を検索して挿入できる。
- AI提案はCommitを押すまでdocumentへ反映されない。
- AIの複数ファイルcommitを一回のUndoで戻せる。

## 11. 起動とプロジェクト選択

### 11.1 初期状態

起動時に `SAMPLE_PROJECT_PATH` を自動で開かない。

保存済みautosaveがある場合は、復元、破棄、別プロジェクトを開くという選択肢を表示する。

autosaveがない場合はwelcome画面を表示する。

### 11.2 Welcome画面

welcome画面には次の操作を置く。

- プロジェクトフォルダを開く。
- `circuit.json` を開く。
- 新規プロジェクトを作成する。
- 最近使ったプロジェクトを開く。
- サンプルを開く。

サンプルは明示操作でのみ開く。

最近使った項目には表示名、最終利用日時、v1またはv2を表示する。

ブラウザーがFile System Access APIに対応しない場合は、file inputとdownloadによるfallbackを使う。

### 11.3 新規プロジェクト

新規作成時の既定形式はv2複数ファイルprojectとする。

最低限 `project.json`、`circuit.json`、`drawing-defaults.json`、`diagram.css`、`user-overrides.json` を生成する。

プロジェクト名とtop module名を入力させ、空文字と重複識別子を検証する。

### 11.4 受入れ条件

- クリーン起動でv1サンプルが自動表示されない。
- サンプルはwelcome画面から一操作で開ける。
- v2プロジェクトを開くとCSS編集とCSS設計相当のStyle機能が有効になる。
- autosaveがある場合に利用者の選択なしで上書きしない。
- fallback環境でもJSON読込みとdownload保存ができる。

## 12. Undo履歴と再配線

### 12.1 履歴entry

document変更とlayout変更を同じ履歴へ格納できるようにする。

```ts
interface EditorHistoryEntry {
  id: string;
  label: string;
  before: {
    documentRevision: string;
    documentPatch?: JsonPatch[];
    layoutSnapshot?: LayoutSnapshot;
    selection?: string[];
  };
  after: {
    documentRevision: string;
    documentPatch?: JsonPatch[];
    layoutSnapshot?: LayoutSnapshot;
    selection?: string[];
  };
}
```

実際の実装でsnapshotを差分圧縮してよい。

Undo時にRouterを再実行せず、確定時の経路を復元する。

これにより、Routerの改善後でも過去のUndo結果が変わらない。

### 12.2 再配線Command

再配線はlayout-onlyのhistory entryを一件作る。

ノード位置、Module枠、viewport、選択状態を変更しない。

再配線結果が現在経路と同じ場合は履歴を追加しない。

### 12.3 受入れ条件

- 再配線後のUndoで全net経路が実行前へ戻る。
- Redoで同一座標の経路が復元される。
- 再配線前後でsymbolとModuleのboundsが一致する。
- AIの複数ファイルcommitとlayout再計算を一つの履歴entryにまとめられる。

## 13. 手動Junction

### 13.1 作成

net segmentを選択して「Junctionを追加」を実行すると、クリック位置へJunctionを作成する。

IDは文書内で安定したUUIDまたは既存のstable ID生成規則を使う。

初期modeは `segment-relative` とし、segment indexと `t` を保存する。

単なるcrossingからJunctionを自動生成しない。

### 13.2 移動

Junction markerを直接ドラッグできるようにする。

ドラッグ確定時は `mode: 'absolute'` と `at` を保存する。

Shiftを押しながらdropした場合は最寄りsegmentへ再接続し、`segment-relative` として保存する。

移動操作は一件のUndo履歴にする。

### 13.3 Routerとの契約

absolute Junctionは、Routerが通過すべきhard waypointとして扱う。

segment-relative Junctionは、対象segmentが再生成された後に `t` から位置を再計算する。

対象segmentが消失した場合は最寄りの同一net segmentへ再接続し、Problemsへ `JUNCTION_REATTACHED` を出す。

再接続先がない場合は位置を保持し、`JUNCTION_ORPHANED` を出す。

### 13.4 受入れ条件

- Junctionを追加、移動、削除できる。
- 再配線後もabsolute Junctionの座標が変わらない。
- segment-relative Junctionは対象segment上に残る。
- crossingにはmarkerが追加されない。
- Junction操作をUndoとRedoできる。
- JSON保存と再読込み後もIDとmodeが維持される。

## 14. `overflow: reflow`

### 14.1 動作

`reflow` はModule内の未固定ノードだけを移動し、内容を枠内へ収める。

手動でpinされたノード、absolute waypoint、absolute Junctionは移動しない。

目的関数は、重なり違反、枠外面積、元位置からのManhattan移動量、整列崩れの順に最小化する。

実行は明示的なAuto LayoutまたはReflow操作に限定し、通常のドラッグ後には起動しない。

### 14.2 不可能な場合

固定要素だけで枠内へ収まらない場合、`expand-container` へ暗黙fallbackしない。

`REFLOW_INFEASIBLE` を返し、Module拡張、固定解除、キャンセルを利用者に選ばせる。

### 14.3 受入れ条件

- reflow後もpinされたノードの座標が変わらない。
- 未固定ノードが互いに重ならない。
- 実行前後を一回のUndoとRedoで切り替えられる。
- 不可能なfixtureでModuleが自動拡張されない。

## 15. E2Eと視覚回帰

### 15.1 環境構築

`package.json` にブラウザー導入用scriptを追加する。

```json
{
  "scripts": {
    "test:e2e:install": "playwright install chromium",
    "test:e2e": "playwright test",
    "test:visual": "playwright test tests/visual"
  }
}
```

CIはlockfileから依存を導入した後、Playwright Chromiumを明示的に導入する。

ブラウザーがない場合のエラーは、導入scriptを案内する文面にする。

### 15.2 E2E対象

最低限、次の操作を実ブラウザーで検証する。

- 起動とwelcome画面。
- v2プロジェクト読込み。
- 選択保持と空白クリック解除。
- 固定サイズ記号のリサイズ拒否。
- Moduleのリサイズ。
- ICG mode切替とUndo。
- 再配線とUndo。
- Junctionの追加、移動、再配線後の保持。
- Ribbonの全表示タブ。
- AI draft、preview、discard、commit、conflict。
- SVG export。

### 15.3 視覚環境

スクリーンショットのviewport、device scale factor、font、locale、timezoneを固定する。

通常の差分実行はChromiumを基準にする。

Light、Dark、High Contrastと、100%、125%、150%を受入れ対象にする。

OS依存のfont差分を避けるため、テスト用fontをリポジトリまたは固定dependencyから読み込む。

### 15.4 受入れ条件

- クリーンなWindows環境で導入手順からE2Eを再現できる。
- E2E失敗時に動画、スクリーンショット、traceを保存する。
- Golden更新にはmanifestの再承認を必要とする。
- 単体テスト成功だけで視覚受入れを完了扱いにしない。

## 16. 進捗文書

### 16.1 状態の定義

機能の状態を次の三列で記録する。

| 状態 | 意味 |
|---|---|
| Implemented | 対象コードがmain branchに存在する |
| Verified | 自動テストがクリーン環境で成功する |
| Visually Approved | 人がGoldenまたは代表画面を承認した |

三列を一つの「完了」へまとめない。

視覚要素を持たないMCP内部処理では `Visually Approved` を `N/A` とする。

### 16.2 自動生成情報

テスト件数をMarkdownへ手入力しない。

CI結果またはテストレポートへのリンクを記載する。

存在しない文書へのリンクをCIで検出する。

READMEのマイルストーン表は、受入れチェックリストから生成するか、同じ状態ファイルを読む。

### 16.3 受入れ条件

- READMEと受入れ文書で状態が一致する。
- 未承認の視覚機能が「完了」とだけ表示されない。
- Markdown内のローカルリンク切れをCIが検出する。
- テスト数が増減しても文書修正を必要としない。

## 17. 実装単位

変更を次のPull Request単位へ分ける。

| PR | 内容 | 完了条件 |
|---|---|---|
| PR-1 | GeometryScene型と生成器 | 既存表示を変えず、debug APIが新Sceneを返す |
| PR-2 | Renderer、HitTest、SelectionのScene移行 | LayoutNode直接参照を削除する |
| PR-3 | capabilityと固定サイズ制約 | Canvas、Inspector、Ribbon、MCPが同じ判定を使う |
| PR-4 | Module port v2とRoutingPolicy | 4マイクロベンチの構造テストが通る |
| PR-5 | lane、clearance、diagnostics | v2適用率と違反件数を画面で確認できる |
| PR-6 | Golden manifestと必須記号承認 | 必須6記号がapprovedになる |
| PR-7 | ICG 3モード | 3モードの意味契約と画像差分が通る |
| PR-8 | Ribbon command層と各タブ | プレースホルダーを除去する |
| PR-9 | Welcomeと新規v2 project | サンプル自動読込みを除去する |
| PR-10 | 統一履歴と再配線Undo | 経路を正確にUndoとRedoできる |
| PR-11 | 手動Junction | 配置、移動、保持、永続化が通る |
| PR-12 | E2E、視覚CI、文書状態 | クリーン環境で全受入れを再現できる |

`overflow: reflow` はPR-10の履歴基盤が安定した後、独立PRとして実装する。

各PRは既存の単体テストを維持し、新しい要求IDに対応するテストを追加する。

## 18. 完成判定

次の条件をすべて満たした時点で、本仕様の必須範囲を完成と判定する。

- GeometrySceneが描画前の唯一のsymbol、module、port幾何情報源になっている。
- RenderSceneがRenderer、Selection、Element Map、Debug Overlayの入力になっている。
- 固定サイズ記号を全更新経路からリサイズできない。
- Module境界を含むeligible branchの90%以上がRouter v2を使う。
- 4マイクロベンチでlead、clearance、parallel spacing、lane、junctionの条件を満たす。
- 必須6記号と4マイクロベンチが人に承認されている。
- ICGのcompact、standard、detailedが異なる情報量を持つ。
- 表示中のRibbonにプレースホルダーと説明不能なdisabledボタンがない。
- Playwright E2Eと視覚回帰をクリーン環境で再現できる。
- READMEがImplemented、Verified、Visually Approvedを区別している。

推奨範囲は、Ribbon全機能、welcome画面、再配線Undo、手動Junctionまでを完成条件とする。

`overflow: reflow` は延期できるが、未実装中は `expand-container` へ暗黙fallbackせず、選択可能な機能として表示しない。
