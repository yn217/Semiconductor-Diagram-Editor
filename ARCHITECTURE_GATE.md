# Wave 1 Architecture Gate — Symbol Geometry / Routing v2 統合設計

R0 (`ROUTING_GEOMETRY_AUDIT.md`) と A0 (`AI_GUI_ACCEPTANCE_AUDIT.md`) の結果を
1つの意思決定として統合する。**この文書の承認まで実装（R1/A1以降）は開始しない。**

> **改訂履歴：** 初版をユーザーがレビューし、Router切替方式・`__CAD_DEBUG__`の
> Source of Truth分離・Visual Acceptanceの必須化・座標系正規化の4点について
> 修正指示を受け、§6/§7/§8を本改訂で反映済み（大筋は初版のまま承認）。

R0/A0はいずれもHaikuサブエージェントの成果物だが、以下の主張はSonnetがgrepで直接
裏取り済み：
- `orthogonal.ts:195,240` — `_obstacles` パラメータが未使用（obstacle setは作られるが使われない）
- `mux.ts:52,55` — コメントで明示的に「共通の `distributeOnSide` とは意図的に異なる」custom実装
- `App.tsx` — `useEffect` が複数箇所にあり、L326前後に既存フックがある（挿入点として妥当）
- `types.ts:35` (symbols) — `PortAnchor` に `normal`/`minimumLead` が存在しない
- `layout/types.ts:34-49` — `LayoutNode.rect`/`ports: Map<string, PortPlacement>` が
  SVG描画・Element Map・Drag Previewオフセット適用のすべてで共有される単一構造である
  （`renderScene.ts`がこれを直接再利用しているというR0の「正しいパターン」判定と一致）

---

## 1. Current Architecture（現状）

```
                    ┌─────────────────┐
                    │  SymbolDef       │  measure() / ports() / render()
                    │  (12 files)      │  ← 6 files: distributeOnSide (共通)
                    │                  │  ← 4 files: custom ad-hoc (mux/clock/cdc/edgeDetector)
                    └────────┬─────────┘
                             │ instantiate()
                             ▼
                    ┌─────────────────┐
                    │  layout.ts       │  layoutModule() / collapsedNode() / refitModules()
                    │  LayoutNode.rect │  placeModulePorts()（Module portのみ再計算、
                    │  LayoutNode.ports│   Symbol portはresize時に再計算されない）
                    └────────┬─────────┘
                 ┌───────────┼──────────────┬─────────────────┐
                 ▼           ▼              ▼                 ▼
        ┌────────────┐ ┌──────────┐ ┌──────────────┐ ┌─────────────────┐
        │DiagramView │ │orthogonal│ │useCanvasInter-│ │renderScene.ts   │
        │.tsx (SVG)  │ │.ts       │ │action.ts      │ │(MCP)            │
        │            │ │(Router)  │ │Drag/HitTest   │ │Element Map      │
        │rect直接使用│ │obstacle  │ │rect直接使用   │ │rect/ports直接   │
        │            │ │未使用    │ │normal無し     │ │使用 ← 唯一の    │
        │            │ │keepout無│ │hitGeometry無  │ │  "正しいパターン"│
        └────────────┘ └──────────┘ └──────────────┘ └─────────────────┘
```

**問題点：**
- `LayoutNode.rect`/`.ports` は事実上の共有データではあるが、そこに至る計算
  （measure/ports関数）が symbol defごとにバラバラ（6 standard + 4 custom）。
- Port `normal`（配線の出射方向）と `minimumLead` がどこにも存在しない
  → MUX SEL / Synchronizer CLK のようなバグが個別パッチでしか直せない根本原因。
- Drag Preview は `rect` にオフセットを足すだけで `ports` を再計算しない
  （`useCanvasInteraction.ts:632-636`）→ data-dependent port（MUX等）では
  ドラッグ中のプレビューが実体とズレる余地がある。
- Router (`orthogonal.ts`) は raw `rect` を obstacle として持つが未使用、
  かつ keep-out（margin）概念が存在しない。
- Element Map (`renderScene.ts`) だけが正しく `LayoutNode` を再利用している
  ＝ **これは「他の経路も本来ここに合流すべき」という既存の実証済みパターン**。

---

## 2. Target Architecture（目標）

```
SymbolDefinition (静的形状定義)
        │  measure() / ports() → ConnectionPin[] { anchor, normal, minimumLead, role }
        ▼
GeometryEngine (絶対座標への変換 — layout.tsが吸収)
        │  SymbolGeometry { bounds, fixedSize, ports: ConnectionPin[],
        │                    visualOutline, routingKeepout, selectionBounds, hitGeometry }
        ▼
RenderScene (LayoutNodeツリーを唯一の正とする、既存 renderScene.ts パターンの一般化)
        │  { symbols, ports, nets, junctions, labels, keepouts }
        │
   ┌────┼────────────┬──────────────┬───────────────┬─────────────────┐
   ▼    ▼             ▼              ▼               ▼                 ▼
 SVG   PNG          Router         Drag Preview   Element Map      __CAD_DEBUG__
Renderer Renderer  (obstacle=      (offset適用後  (MCP, 既存の     (dev-only,
(既存    (MCP)      routingKeepout, RenderSceneを  正しいパターン   RenderSceneの
DiagramView)        lexicographic   再照会)        をそのまま拡張) 純粋な読み取り
                     cost)                                          専用。独自計算禁止)
```

**すべての消費者は `RenderScene` を読むだけで、誰も独自にport座標やboundsを
再計算しない。** これが今回の設計のただ1つの守るべき制約。

---

## 3. Duplicate Geometry Calculation Map（重複計算マップ）

| 情報 | 現在の計算箇所（複数） | 重複の実態 |
|---|---|---|
| Port座標 | `distributeOnSide`（6ファイル）+ `mux.ts:55 inputAnchors`/`clock.ts computeMetrics`/`cdc.ts`/`edgeDetector.ts`（各ファイル固有ロジック） | 論理的には同じ「port配置」だが4種の異なる実装。**normalベクトルはどこにも存在しない**ため今後追加する新規計算であり、既存重複ではなく既存欠落。 |
| Symbol bounds | `measure()`（12ファイル個別）+ `minimumBox()`ヘルパー（6ファイルが共有）+ `mux.ts:41-48`/`clock.ts:104-107`/`cdc.ts:63-69`/`edgeDetector.ts`（個別定数） | 標準6ファイルは実質1つの計算（`minimumBox`）。custom4ファイルが真の重複源。 |
| Drag Preview座標 | `useCanvasInteraction.ts:632-636`（rectへのoffset加算のみ、ports再計算なし） | 重複ではなく**欠落**（portが取り残される）。 |
| Element Map bounds | `renderScene.ts:61-96`（`LayoutNode.rect`/`.ports`を直接参照） | 重複なし。既に正しい。**これを他の消費者の模範とする。** |
| Hit Test | `useCanvasInteraction.ts:385-394`（rect直接）+ `renderScene.ts:136-150`（`NET_HIT_RADIUS`/`PORT_HIT_RADIUS`という別のtolerance定数） | 同じ「当たり判定」に2つの独立したtolerance値。将来 `hitGeometry` に統合すべき対象。 |
| Routing Obstacle | `orthogonal.ts:240 buildObstacleSet()`（未使用） | 重複ではないが、`routingKeepout`という新概念と統合が必要。 |

**結論：現時点で致命的な「同一情報の二重計算」は主に custom 4symbol defs
（mux/clock/cdc/edgeDetector）に閉じている。** Element Mapは既に正しいので、
Vertical Sliceでは「Element Mapのパターンを他へ広げる」ことが主作業になる。

---

## 4. Ownership Table

| 情報 | Owner |
|---|---|
| Semantic topology（誰と誰が繋がっているか） | Document Model (`semantic.ts`) |
| Manual position（ユーザードラッグ結果） | Layout (`layout.ts`, `SizeOverride`/`layoutConstraints`) |
| Symbol local shape（symbol内部の相対形状） | `SymbolDefinition`（各 `defs/*.ts` の `measure`/`ports`） |
| 絶対座標への変換 | `GeometryEngine`（新設、`layout.ts`内に実装。SymbolDefinitionの相対座標→`LayoutNode.rect`絶対座標への変換を一元化） |
| Port anchor / normal | `GeometryEngine`（`ConnectionPin`として、`SymbolDefinition.ports()`が返す相対値をGeometryEngineが絶対化） |
| Routing obstacle（keep-out込み） | `RenderScene`（`SymbolGeometry.routingKeepout`として保持、Routerはこれを読むだけ） |
| Route geometry（配線の実座標） | `Router`（v2 `orthogonal.ts`拡張、Hyperedge/Junctionモデル） |
| Screen coordinate（パン/ズーム後の画面座標） | `Viewport`（既存、変更なし） |

---

## 5. Migration Table（既存ファイルの処遇）

| ファイル | 処遇 | 理由 |
|---|---|---|
| `src/core/symbols/geometry.ts` (`distributeOnSide`, `minimumBox`) | **migrate-to-new-geometry** | `normal`/`minimumLead`を返すよう拡張。標準6 symbol defsは呼び出し側の変更のみで済む。 |
| `ff.ts` / `memory.ts` / `logicGates.ts` / `logicCloud.ts` / `arithmetic.ts` / `structural.ts` | **adapter-wrapped → migrate** | `distributeOnSide`拡張後、自動的に`normal`を得られる（呼び出し元の型を`ConnectionPin[]`に合わせるだけ）。Vertical Slice外なのでR1では型だけ合わせ、実処理はR5で移行。 |
| `mux.ts`（`inputAnchors`） | **migrate-to-new-geometry（Vertical Slice対象）** | SEL問題の根本原因ファイル。R2で`ConnectionPin`ベースへ全面書き換え。 |
| `clock.ts` / `cdc.ts` / `edgeDetector.ts` | **scheduled-for-deletion（custom計算） → migrate-to-new-geometry（R5）** | Vertical Slice外。既存custom実装はR5まで温存（動作は変えない）が、最終的に`computeMetrics`的な独自ロジックは廃止しConnectionPinベースに統一。 |
| `src/core/layout/layout.ts`（`layoutModule`/`collapsedNode`/`refitModules`/`placeModulePorts`） | **adapter-wrapped（Vertical Slice内はDFF/MUXのみ影響）** | `LayoutNode`構造自体は維持。内部でGeometryEngine呼び出しに置き換えるが、外部インターフェース（`LayoutNode.rect`/`.ports`）は不変 = 他の消費者への影響を最小化。 |
| `src/core/routing/orthogonal.ts` | **migrate-to-new-geometry（R2でVertical Slice分のみ、R3で全面）** | `buildObstacleSet`を`routingKeepout`ベースに置き換え、lexicographic cost実装はR3。R2ではMUX→Net→DFFの1本のnetが通ればよいので、既存0/1-bend探索ロジックへ`routingKeepout`によるバリデーションだけ追加。 |
| `src/interaction/useCanvasInteraction.ts`（drag preview部分, L632-636） | **migrate-to-new-geometry（Vertical Slice対象）** | MUX/DFFドラッグ時にportがrectに追従することが12点Acceptanceの(1)(2)に直結するため、Vertical Sliceで必ず修正。 |
| `src/packages/mcp-server/src/renderScene.ts` | **reuse-as-is → 軽微拡張** | 既に正しいパターン。`SymbolGeometry`が導入されたら、その一般化された形を読むだけに変更（ロジック変更なし、参照先の型が変わるのみ）。 |
| `src/ui/App.tsx` | **adapter-wrapped** | `__CAD_DEBUG__`をuseEffectとして追加するのみ（Wave 2, A1）。既存ロジック変更なし。 |
| `src/ui/Ribbon.tsx`（再配線ボタン） | **reuse-as-is（R2までは無変更）** | `rerouteAll`のpublic化はR3のスコープ。Vertical Sliceでは触らない。 |
| `src/render/DiagramView.tsx` | **reuse-as-is** | `LayoutNode.rect`/`.ports`を描画するだけの既存インターフェースを維持。GeometryEngine導入後もこのファイルの入力形は変えない（出力側の互換性を保つのがGate上の必須制約）。 |

---

## 6. MUX → Net → DFF Vertical Slice 設計

**対象：** 1つのMUX、1本のNet、1つのDFFのみ。他のsymbol/net/sample図は一切変更しない。

**通過するレンダラー：**
1. `mux.ts` の `ports()` を `ConnectionPin[]`（`normal`+`minimumLead`付き）を返すよう書き換え
   （custom `inputAnchors` はGeometryEngineが要求する契約に合わせて内部実装のみ変更、
   外部シグネチャ`SymbolDef.ports()`は維持）。
2. `ff.ts` のD-FF側も同様に`ConnectionPin[]`を返すよう最小限拡張
   （既存`distributeOnSide`ベースなので変更は小さい）。
3. `layout.ts` 内でGeometryEngineが`ConnectionPin`を絶対座標化し、
   `LayoutNode.ports`に格納（**型は`PortPlacement`を`ConnectionPin`ベースに拡張**、
   後方互換のため既存フィールドは維持し`normal`/`minimumLead`を追加するだけ）。
4. `orthogonal.ts` のMUX-Net-DFF間ルーティングだけ、`routingKeepout`（MUX/DFFの
   bounds + margin）を障害物として使う0/1-bend探索に変更。他のnetのルーティングは
   既存ロジックのまま（Router v1/v2混在を許すのはVertical Sliceの一時的スコープのみ）。
5. `useCanvasInteraction.ts` のdrag previewで、MUX/DFFドラッグ時に
   `LayoutNode.ports`をoffset付きで再計算（既存の「rectだけ動かす」実装を拡張）。
6. Element Map (`renderScene.ts`) は変更不要 — 既に`LayoutNode`を正しく再利用しているため、
   `ports`に`normal`/`minimumLead`が増えても自動的に反映される。

**Router v1/v2切替点（修正版）：** `routingKeepout`プロパティの有無で暗黙に
切り替える設計は**採用しない**（geometry属性の欠落がアルゴリズム選択まで
変えてしまい、設定ミス時に旧Routerへsilent fallbackする危険があるため）。

代わりに、`SymbolGeometry`に明示的なバージョンフィールドを持たせる：

```ts
interface SymbolGeometry {
  // ...
  routingGeometryVersion: 1 | 2;   // 明示。省略不可（デフォルト値に頼らない）
}
```

Symbol Registry側（`src/core/symbols/registry.ts`）で、どのsymbol typeが
v2 geometryを実装しているかを明示的にリストで管理する：

```ts
// registry.ts 内、新設
const ROUTING_V2_SYMBOL_TYPES = new Set(['mux', 'dff']); // Vertical Slice時点

function routingGeometryVersionFor(symbolType: string): 1 | 2 {
  return ROUTING_V2_SYMBOL_TYPES.has(symbolType) ? 2 : 1;
}
```

`orthogonal.ts`のRouterは`node.symbolGeometry.routingGeometryVersion`を見て
経路探索アルゴリズムを選ぶ。`routingKeepout`が存在するかどうかは結果であって
判定条件にしない。Vertical Slice時点では「MUX/DFF → v2、その他 → v1」を
Registryのリストで明示し、以降の拡張（R5で他symbolをv2化）もこのリストへの
追加という一箇所の変更で完結させる。

**旧/新geometryの共存防止：** `routingGeometryVersion`は`SymbolDef`単位で
一意に決まり、1つのsymbolが新旧両方の座標系を同時に持つことはない
（Registryのリストがsingle source of truth）。

**Element Map / Debug API接続点：** どちらも`LayoutNode`を読むだけなので、
Vertical Slice時点でMUX/DFFの新geometryが自動的に両方へ伝播する
（＝Acceptance項目(11)(12)の検証対象）。

---

## 7. `__CAD_DEBUG__` 統合設計（Wave 2 / A1、Vertical Sliceと並行実装可）

A0監査の提案（App.tsx、既存useEffect群の直後に追加）を採用するが、
**`getLayout()`と`getScene()`を明確に分離する（修正版）：**

```ts
interface CADDebug {
  // 保存されているDocument/Layout（= diagram.layout.flat, App.tsx:244）
  // GeometryEngineを一切通っていない、入力側のSource of Truth。
  getLayout(): { flat: LayoutNode[]; size: { w: number; h: number } } | null;

  // 実際にSVG描画へ渡されたRenderScene（GeometryEngineの出力側）。
  // DiagramViewが読むのと同一のRenderSceneインスタンスを返す。
  // 独自計算は一切行わない（RenderSceneの参照を返すだけ）。
  getScene(): RenderScene | null;

  // RenderScene由来。id指定でSymbolGeometryを取得。
  getSymbolGeometry(id: string): SymbolGeometry | null;

  // RenderScene由来。symbolId+portName指定でConnectionPinを取得。
  getPortGeometry(symbolId: string, portName: string): ConnectionPin | null;

  getSelection(): string[];
  getViewport(): Viewport;
  getDragPreview(): { offsets: Map<string, Delta> } | null;
  // ...（CSS/Undo/Redo等はA0提案のまま）
}
```

**理由：** `getLayout()`（＝保存Layout）と`getScene()`（＝実描画Geometry）を
同一視すると、「保存Layoutは正しいのにGeometryEngineでの変換過程でズレる」
というバグを検出できなくなる。両者を分離し、Acceptance測定（§8）では
`getScene()`/`getSymbolGeometry()`/`getPortGeometry()`側のみを比較対象とする。

- `getScene()`は`DiagramView.tsx`がレンダリングに使うRenderSceneインスタンスを
  そのまま返す（コピーや再計算をしない、参照を返すだけ）。
- Vertical Slice（R2）でRenderScene型が正式導入されるまでの過渡期は、
  `getScene()`が暫定的に「GeometryEngineが生成した`LayoutNode[]`＋
  `SymbolGeometry`マップ」を返す実装で構わないが、**`getLayout()`とは
  別の変数・別の計算経路から取得すること**を必須とする（同じ`diagram.layout`
  参照を2つのメソッド名で返すことを禁止する）。
- `getElementMap()`相当の機能を追加する場合、MCPの`renderScene.ts`とロジックを
  共有させる（copy-pasteしない）。

**実装順序：** Vertical Slice（R2）と`__CAD_DEBUG__`基本実装（A1）は独立ファイルなので
並行実装可能。ただし`getScene()`が意味を持つのはR2でRenderScene生成経路が
存在してから。R2完了前は`getScene()`は`getLayout()`と同じ値を返す暫定実装でもよいが、
その場合はコード内に `// TODO(R2): getScene must diverge from getLayout once
GeometryEngine exists` を明記し、R2完了時に必ず分離すること。

---

## 8. Acceptance測定計画（3系統、Visualは補助ではなく必須）

Acceptanceを1つの数値比較に矮小化しない。**Geometry Consistency / Routing
Invariants / Visual Schematic Readability の3系統を独立した必須項目とする。**
機械判定だけでは「電気的に非接続なのに人間には接続して見える」問題
（例：CLK線とD線が視覚的に交差しているだけなのに繋がって見える）を検出できないため。

### 8.0 Canonical Coordinate System（座標系の正規化）

比較の前提として、**すべての座標を document coordinate（pan/zoom/viewBox/
devicePixelRatio適用前の、Documentモデルが持つ論理座標系）へ正規化してから
比較する。**

```
RenderScene / Element Map / __CAD_DEBUG__.getScene()
    → 元々document coordinateで保持されている（変換不要）

SVG DOM上の実描画座標
    → SVG要素のCTM（Current Transformation Matrix）を取得し、
      getScreenCTM().inverse() で screen座標 → document座標へ逆変換してから比較
      （pan/zoom/CSS transform/devicePixelRatioの影響をここで除去する）
```

比較はすべてdocument coordinate上で行う。screen座標同士やviewBox座標同士の
比較（正規化前の比較）は禁止する。

許容誤差：`abs(dx) < 0.5 && abs(dy) < 0.5`。通常ケースは浮動小数誤差以外は
完全一致を狙い、0.5pxはSVG座標変換・CTM逆変換に伴う丸め誤差のみを吸収する
toleranceとして扱う（設計上の誤差を隠すための緩いthresholdにしない）。

### 8.A Geometry Consistency（機械判定）

```
1. window.__CAD_DEBUG__.getScene() → MUX/DFFの port anchor 座標を取得（A）
2. SVG DOM の <path> 始点を getScreenCTM().inverse() で document座標へ逆変換（B）
3. MCPサーバーの get_element_map（renderScene.ts経由）で同じportのanchor取得（C）
4. assert A === B === C（§8.0の許容誤差内）
```

12点Acceptanceのうち(11)(12)はこれに該当。(1)〜(10)はドラッグ前後で
同じ比較を実施し「座標が変化しないこと/意図通りにのみ変化すること」を検証する。

### 8.B Routing Invariants（機械判定）

`RoutingDiagnostics`相当の値を`__CAD_DEBUG__`経由で取得し、以下を assert する：
- `keepoutViolations === 0`（配線がMUX/DFFのoutline/keep-outへ侵入していない）
- `portDirectionViolations === 0`（配線の出射方向がport normalと矛盾していない）
- `nearForeignPortViolations === 0`（無関係なportへの近接がない）

### 8.C Visual Schematic Readability（Vision + Sonnet実ブラウザ確認、必須）

機械判定だけでは検出できない「見た目上の誤接続に見える」問題を扱う。
補助情報ではなく独立した必須Acceptance項目とする。運用は以下の順：

```
1. Vision Reviewer（スクリーンショット、AI GUI Acceptance Frameworkの手法）が
   問題候補を検出（例：「D線とCLK線が接続しているように見える」）
2. 候補についてGeometry Consistency / Routing Invariantsの数値を確認
   （視覚的な指摘が実際のgeometry異常を伴うか、それとも意匠上の近接に過ぎないかを判定）
3. Sonnetが実ブラウザで再現・最終確認してからConfirmed/Rejectedを判定
   （Issue Lifecycle: candidate → reproducing → confirmed/rejected、理由なしRejected禁止）
```

Visionの指摘のみでPASS/FAILを決めない。ただし「Visionが疑わしいと判定した
候補をGeometry上問題なしとして握り潰す」ことも禁止し、必ずSonnetの実画面確認を
経由する。

すべてPlaywrightスペックとして`e2e/`配下に永続化する。スクリーンショットは
§8.Cの証跡として、またユーザーへの提示用として`Send`する。

### 8.D テスト実行のtracked file不変性（TEST-INFRA-001対応）

R1完了時に判明：一部のテスト（`mcpMultiFileTransaction.test.ts`）が
tracked fixture（`examples/_mcp-multifile-test/`配下）へ直接書き込む副作用を持ち、
テスト実行のたびにgit working treeが汚染される（バックログ`TEST-INFRA-001`として
別途登録済み、根本修正はfixtureをtemp copyへ切り替えること）。

恒久修正が入るまでの運用として、**フルテストスイート実行の前後で
`git status --short`を比較し、差分があればAcceptance FAILとする**チェックを
すべてのAcceptance手順（R2以降）に含める。差分が出た場合は「本物の回帰」との
混同を避けるため、まずfixture汚染の可能性を切り分けてから判定する。

---

## 9. Files Expected to Change（R1/R2/A1）

- `src/core/symbols/types.ts` — `PortAnchor`/`ConnectionPin`型拡張
- `src/core/symbols/geometry.ts` — `distributeOnSide`に`normal`/`minimumLead`追加
- `src/core/symbols/defs/mux.ts` — `inputAnchors`をConnectionPin対応に書き換え
- `src/core/symbols/defs/ff.ts` — D-FF側の対応するvariantのみ最小拡張
- `src/core/layout/types.ts` — `PortPlacement`に`normal`/`minimumLead`追加
- `src/core/layout/layout.ts` — GeometryEngine呼び出し部分（MUX/DFF経路のみ）
- `src/core/routing/orthogonal.ts` — `routingKeepout`対応の0/1-bend探索（MUX-DFF net限定）
- `src/interaction/useCanvasInteraction.ts` — drag preview のport追従（L632-636周辺）
- `src/ui/App.tsx` — `window.__CAD_DEBUG__`追加（新規useEffect、既存ロジック非変更）
- `src/types/debug.ts`（新規） — `CADDebug`インターフェース定義
- `e2e/` 配下 — Vertical Slice用の新規Acceptanceスペック追加

## 10. Files Explicitly NOT to Change Yet

- `clock.ts` / `cdc.ts` / `edgeDetector.ts`（R5まで custom実装のまま温存）
- `logicGates.ts` / `memory.ts` / `logicCloud.ts` / `arithmetic.ts` / `structural.ts`
  （標準パターンのsymbol defsは型シグネチャの整合以外、R5まで無変更）
- `src/packages/mcp-server/src/renderScene.ts`（既に正しいので無変更。RenderScene型が
  正式導入されるR1後半〜R2以降で参照先の型を差し替えるのみ）
- `src/render/DiagramView.tsx`（`LayoutNode`の既存インターフェースを維持する限り無変更）
- `src/ui/Ribbon.tsx`（再配線ボタンの有効化はR3スコープ）
- `playwright.config.ts` の Windows起動まわり（A0が指摘した`start-dev.ps1`未統合は
  別Issueとして扱い、Vertical Sliceでは対応しない）

---

## 承認依頼（改訂版）

上記1〜10で以下4点を確定したい：

1. **Geometry Source-of-Truth の依存方向**：SymbolDefinition→GeometryEngine→RenderScene→
   {Router/ElementMap/HitTest/DragPreview/`__CAD_DEBUG__`}、逆参照・重複計算なし（§2, §7）
2. **既存ファイルの移行区分**：§5のMigration Table通り
3. **Vertical Sliceの境界**：§6の通り、MUX/DFF/1net限定。Router v1/v2は
   `SymbolGeometry.routingGeometryVersion`（Registry管理の明示的リスト）で選択し、
   geometry属性の欠落によるsilent fallbackを構造的に禁止する
4. **Acceptance測定計画**：§8の通り、Geometry Consistency / Routing Invariants /
   Visual Schematic Readabilityの3系統。座標比較はdocument coordinateへ正規化した上で
   実施し、`__CAD_DEBUG__`は`getLayout()`（保存Layout）と`getScene()`（実描画Geometry）を
   分離してGeometryEngineの変換過程のズレも検出可能にする

**Approved.** R1（共通Geometry型追加：ownershipとGeometry Engineの型定義のみ）から着手する。
R1ではRouter改善・個別Symbolの見た目修正には入らない。MUX/DFF Vertical Sliceは
R1完了後の次のGateとして扱う。

---

## 11. R1 Scope（型とownershipの骨格のみ）

R1では以下のみを行う。MUX/DFF実ロジック変更・Router変更・`__CAD_DEBUG__`実装は含めない。

### 11.1 追加する型

- `src/core/symbols/types.ts` — `ConnectionPin`型を新設。既存`PortAnchor`は
  維持したまま`normal`/`minimumLead`フィールドを追加する（`PortAnchorV2`のような
  並行型は作らない。既存型の段階的拡張とする）。
- `src/core/layout/types.ts` — `PortPlacement`へ同様に`normal`/`minimumLead`を追加。
  `SymbolGeometry`型を新設するが、Junction/Visual overlay等は含めず、
  Symbol/Port/Net/Boundsの共通Geometry契約のみに絞る（巨大万能型にしない）。
- `RenderScene`型は「将来のフル形」を先取りしない。R1時点では
  `{ symbols: SymbolGeometry[] }`程度の最小契約に留め、Net/Junction/Labelは
  R2以降で必要になった時点で追加する。

### 11.2 `normal`/`minimumLead`の必須化ルール

- 型定義上は既存型への`optional`追加とする（後方互換のため）。
- ただし`routingGeometryVersion === 2`のsymbolについては、型システムのoptionalに
  頼った曖昧なfallbackを許さない。**validator/type guard関数**
  （例：`assertRoutingV2PortComplete(pin: ConnectionPin): asserts pin is
  Required<ConnectionPin>`）を用意し、v2 symbolのport生成経路でこれを通す。
  `normal`/`minimumLead`が欠落したv2 symbolはvalidatorが例外を投げる
  （実行時に検出、型だけでなく実装で保証する）。

### 11.3 R1で作らないもの

- Junction/Hyperedge型（R4スコープ）
- Visual overlay / Debug表示用の型（R7スコープ）
- Router実装の変更（R2/R3スコープ）
- MUX/DFFの`ports()`実装変更（R2スコープ）
- `__CAD_DEBUG__`実装（A1スコープ、並行実装可だがR1ファイルとは分離）

### 11.4 R1 Acceptance（この全項目を満たすまでR1は閉じない）

- [ ] メインの typecheck PASS
- [ ] MCP typecheck PASS
- [ ] 既存フルテストスイート PASS
- [ ] behavior変更なし（型追加のみ、ロジック分岐の追加・変更なし）
- [ ] rendered SVG差分なし（既存sample circuitsのSVG出力が1pxも変わらない）
- [ ] routing差分なし
- [ ] drag behavior差分なし
- [ ] persistence format差分なし（保存JSON形式に変更なし）
- [ ] 新しい共通型に対するunit/type testsを追加
- [ ] `routingGeometryVersion === 2`の場合に`normal`/`minimumLead`欠落を検出する
      validatorのテストを追加
- [ ] R1で追加した型のSource of TruthとOwnershipモジュールを本ファイルまたは
      コード内docコメントに文書化

### 11.5 レビュー手順

Haiku実装完了後、Sonnetが`git diff`で以下を確認してからR1をcloseする：
- 型定義ファイル・テストファイル以外に変更がないこと
- 既存の`measure()`/`ports()`/`render()`関数本体にロジック変更がないこと
  （シグネチャ・返り値の型拡張のみで、計算内容は不変であること）
- 新設した`SymbolGeometry`/`RenderScene`がどこからも呼ばれていない
  （R1時点では未接続の型定義のみであり、既存のrender/layoutパスは
  一切これらの新型を経由しない）ことを確認する
