# R2 Vertical Slice Design — MUX → Net → DFF

Design Gate文書。**この文書の承認まで実装（Haiku委任含む）は開始しない。**
`ARCHITECTURE_GATE.md`§6/§11の続き。対象は既存コードを直接読んで裏取り済みの
実ファイル・実関数のみを参照する。

---

## 1. Production Data Flow（実関数単位）

```
Circuit/Document (CircuitJson)
    │
    ▼
buildSemanticModel()  src/core/model/semantic.ts
    │  SemanticModel { modules, symbols(SymbolModel), nets, ... }
    ▼
layoutDiagram(model, drawing, issues, options)  src/core/layout/layout.ts:63
    │
    ├─ buildTree() → layoutModule() (再帰) → collapsedNode()  layout.ts:454
    │   │
    │   │  collapsedNode() 内:
    │   │    instance = instantiate(symbol, style, override)  src/core/symbols/registry.ts:90
    │   │        │  def = lookup(type, variant)  registry.ts:36
    │   │        │  natural = def.measure(props, style)        ← mux.ts:41 / ff.ts:62
    │   │        │  localPorts = def.ports(props, style)        ← mux.ts:66 / ff.ts:70
    │   │        │  ports = localPorts.map(scale適用)           registry.ts:111-114
    │   │        └─ SymbolInstance { def, natural, size, scale, ports: PortAnchor[], node }
    │   │
    │   │    node.rect = { x:0, y:0, w:instance.size.w, h:instance.size.h }   layout.ts:492
    │   │    for (anchor of instance.ports):                                  layout.ts:505-515
    │   │      node.ports.set(anchor.name, {
    │   │        port, side: anchor.side,
    │   │        outer: {...anchor.at}, inner: {...anchor.at},   ← ★GeometryEngineの
    │   │        visible                                            絶対座標化ポイント
    │   │      })
    │   │
    │   └─ 親から translate(node, dx, dy)  src/core/layout/geometry.ts:14
    │       → node.rect / port.outer / port.inner を絶対座標へシフト
    │         （normalは方向ベクトルなので translate では変更しない = 無修正でよい）
    │
    ├─ finalize(root, drawing, settings, issues, model)  layout.ts:148
    │   ├─ applyConstraints()             （制約ポストパス、本Sliceでは無変更）
    │   ├─ refitModules()                 layout.ts:200
    │   ├─ rerouteAll(root, ctx)          layout.ts:257
    │   │     → routeNets(ctx, module, frame)  src/core/routing/orthogonal.ts:32
    │   │         → routeNet() → terminalOf() (orthogonal.ts:109) が
    │   │           node.ports.get(port).outer を読んで配線始点/終点を決める
    │   └─ translate(root, -box.x, -box.y)
    │
    └─ toDiagram(root) → DiagramLayout { root, size, flat: flatten(root) }  layout.ts:140-142
        │
        ▼
useDiagramLayout(loaded, options)  src/ui/useDiagramLayout.ts:40
    │  useMemo(() => layoutDiagram(...))  useDiagramLayout.ts:52-98   ← 派生値(state化しない)
    │  ELK差し替え後も同じ DiagramLayout 型  useDiagramLayout.ts:104-148
    ▼
diagram.layout: DiagramLayout   src/ui/App.tsx:203 (const diagram = useDiagramLayout(...))
    │
    ├─→ DiagramView({ layout: diagram.layout, dragPreview, ... })  src/render/DiagramView.tsx:26
    │     NodeView() が node.rect / node.ports を直接描画                DiagramView.tsx:56-97
    │
    ├─→ buildRenderScene(layout)  packages/mcp-server/src/renderScene.ts:61
    │     node.rect / placement.outer を直接コピー（MCP Element Map）
    │
    ├─→ useCanvasInteraction 内の hit test / drag              src/interaction/useCanvasInteraction.ts:385-414, 632-636
    │
    └─→ (R2で新設) window.__CAD_DEBUG__.getScene()             src/ui/App.tsx（新規 useEffect）
```

**結論：`node.ports.set(...)` (layout.ts:505-515) が唯一の「相対→絶対」変換点。**
GeometryEngineをここに実装する。既存の型 (`LayoutNode`/`PortPlacement`) は
維持し、内部で計算する値が増えるだけ — Renderer/Router/ElementMapは
既存フィールド (`rect`, `ports.outer/inner`) を読み続けるため無改修で済む。

---

## 2. v1/v2境界（明示、silent fallback禁止）

### 2.1 Registry側のバージョン管理

`src/core/symbols/registry.ts` に新設：

```ts
// registry.ts
const ROUTING_V2_SYMBOL_TYPES = new Set<string>(['mux', 'ff']); // R2時点。ffはDFF系variantのみ対象(§2.2)

export function routingGeometryVersionFor(type: string, variant: string): 1 | 2 {
  // ff type は variant 単位で判定 (dff系はv2、latch等は将来判断。R2ではdff/dff-*のみv2)
  if (type === 'mux') return ROUTING_V2_SYMBOL_TYPES.has(type) ? 2 : 1;
  if (type === 'ff' && variant.startsWith('dff')) return 2;
  return 1;
}
```

`instantiate()` (registry.ts:90) が返す `SymbolInstance` に
`routingGeometryVersion: 1 | 2` を追加（`routingGeometryVersionFor(symbol.type, symbol.variant)`
の結果）。`collapsedNode()` (layout.ts:454) がこれを `LayoutNode.symbolGeometry.routingGeometryVersion`
として引き継ぐ（`SymbolGeometry`型はR1で定義済み、R2でここに実データを入れる）。

### 2.2 Symbol Geometryのv1/v2切替点

- `mux.ts` の `ports()` (mux.ts:66): v2。`ConnectionPin`の`normal`/`minimumLead`を
  GeometryEngine側で付与（`ports()`自体は変更しない。§3参照）。
- `ff.ts` の `ports()` (ff.ts:70): **`SPECS`のうち`variant`が`dff`/`dff-reset`/
  `dff-enable`/`dff-reset-enable`/`dff-set-reset`のみv2**。`latch`はv1のまま
  （levelSensitiveでnormalの意味が曖昧になるため、R2スコープ外）。
- それ以外のsymbol defs（logicGates/memory/logicCloud/arithmetic/structural/clock/cdc/
  edgeDetector）はv1のまま、無変更（R5まで温存、Migration Table通り）。

### 2.3 Routerのv1/v2切替点

`src/core/routing/orthogonal.ts` の `routeNet()` (orthogonal.ts:52) 内、
`terminalOf()` (orthogonal.ts:109) が返す`Terminal`に、endpoint側の
`routingGeometryVersion`を持たせる（`node.symbolGeometry.routingGeometryVersion`から取得。
Module自身のport(`self-port`)は常にv1として扱う — Module境界のv2化はR2スコープ外）。

`routeBranchWithCandidates()` (orthogonal.ts:189) 呼び出し前に、
`trunk`/`branch`双方のversionを見て分岐する新関数を追加：

```ts
function routingModeFor(trunk: Terminal, branch: Terminal): 'v2' | 'v1' | 'mixed' {
  const tv = trunk.routingGeometryVersion;
  const bv = branch.routingGeometryVersion;
  if (tv === 2 && bv === 2) return 'v2';
  if (tv === 1 && bv === 1) return 'v1';
  return 'mixed';
}
```

| ケース | 挙動 |
|---|---|
| v2-v2 (MUX.Y → DFF.D 等) | Router v2パス：`routingKeepout`を障害物として使う0/1-bend探索＋`RoutingDiagnostics`記録 |
| v1-v1 (既存symbol同士) | 既存Router v1パス（無変更） |
| mixed（v2 symbolがv1 symbolと繋がる場合） | **silent fallbackしない。** 明示的adapterパスを通す：
v2側のConnectionPin座標はそのまま使うが、keep-out/lead-out制約は**適用しない**
（v1側にkeep-out概念がないため）。`ctx.issues.info()`で`code: 'mixed-routing-geometry'`の
診断を必ず1net=1回記録する（サイレントに落とさない）。R2のMUX/DFF vertical slice内で
mixed edgeは基本発生しない設計（MUX.Y→DFF.Dの1netのみ対象）が、他のnetがMUX/DFFの
別portに触れるケース（例：DFFのRST等未使用port）はv1のまま繋がらないので対象外。 |

### 2.4 R2で正式対応する範囲

**`MUX.Y → (1 Net) → DFF.D` の1本のみ**をv2ルーティングの検証対象とする。
同じMUX/DFFインスタンスの他のport（I0/I1/SEL、CLK/Q等）にnetが繋がっていても、
それらは個別に`routingModeFor()`で判定される（MUX.I0が別のv1 symbolから来ていれば
mixedとして扱われ、上表の通り診断ログ付きでv1同等の経路になる）。

---

## 3. `ConnectionPin`生成責務（唯一の生成点）

**`anchor`/`normal`/`minimumLead`は`collapsedNode()`内、`node.ports.set()`
(layout.ts:505-515) のループ内で1回だけ計算する。** これがGeometryEngineの
実装場所そのもの。

```ts
// layout.ts, collapsedNode() 内の該当ループを置き換え
for (const anchor of instance.ports) {
  const port = symbol.portsByName.get(anchor.name);
  if (!port) continue;

  const geometry = instance.routingGeometryVersion === 2
    ? computeConnectionPinGeometry(anchor, instance.symbolStyle) // ★新設、GeometryEngine本体
    : undefined; // v1はnormal/minimumLeadを付与しない

  node.ports.set(anchor.name, {
    port,
    side: anchor.side,
    outer: { ...anchor.at },
    inner: { ...anchor.at },
    visible: visibilityOf(ctx.settings, port.role) !== 'hidden',
    ...(geometry ? { normal: geometry.normal, minimumLead: geometry.minimumLead } : {}),
  });
}
```

`computeConnectionPinGeometry(anchor: PortAnchor, style: SymbolStyle): { normal: PortNormal; minimumLead: number }`
は新規関数（`src/core/symbols/geometry.ts`に追加。既存の`distributeOnSide`/`pointOnSide`と
同じファイル＝ownership上も自然）。中身は`anchor.side`から`normal`を機械的に決定：

```ts
const SIDE_TO_NORMAL: Record<'left'|'right'|'top'|'bottom', PortNormal> = {
  left: { x: -1, y: 0 }, right: { x: 1, y: 0 },
  top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 },
};
```

`minimumLead`はrole別デフォルト（ARCHITECTURE_GATE.md記載の推奨値：
data=14, select=16, clock/reset=18）をstyleに追加するか、まずは固定定数
（R2では`14`固定、role別の細分化はR3以降）とする。

**呼び出し後、`assertRoutingV2PortComplete()`(R1で実装済み、src/core/symbols/types.ts)を
`computeConnectionPinGeometry`の返り値に対して必ず通す**（v2 symbolでnormal/minimumLead
欠落があればここで例外— R1で作ったvalidatorをR2で初めて実戦投入する）。

**禁止（厳守）：**
- `mux.ts`/`ff.ts`の`ports()`関数自体は変更しない（相対座標のみ返す既存契約を維持）。
- `orthogonal.ts`のRouterは`node.ports.get(name).normal`を**読むだけ**。独自にnormalを
  再計算・推測しない。
- `renderScene.ts`のElement Mapは`placement.outer`をそのままコピーするだけ（既存通り、無改修）。
- `useCanvasInteraction.ts`のDrag Previewは§5の通りtransform適用のみ。

---

## 4. `RenderScene`の生成タイミングとownership

**ユーザー推奨（derived value、第2のstateにしない）を採用する。**

- `RenderScene`（R1で`{ symbols: SymbolGeometry[] }`として定義済み）は
  **独立したReact stateを持たない**。`DiagramLayout`（既に`useDiagramLayout`の
  `useMemo`/`useState`から作られる派生値、useDiagramLayout.ts:52-98）から
  都度導出する**pure関数**として実装する：

  ```ts
  // 新設: src/core/layout/renderScene.ts (MCPのbuildRenderSceneとは別、
  // ただし考え方は同一 — LayoutNodeツリーを歩いてコピーするだけ)
  export function buildRenderScene(layout: DiagramLayout): RenderScene {
    const symbols: SymbolGeometry[] = [];
    const walk = (node: LayoutNode) => {
      symbols.push(symbolGeometryOf(node)); // node.rect/ports/symbolGeometryVersionを読むだけ
      node.children.forEach(walk);
    };
    walk(layout.root);
    return { symbols };
  }
  ```

- **所有者：** `src/core/layout/`（GeometryEngineと同じ層）。App.tsx側は
  `useMemo(() => buildRenderScene(diagram.layout), [diagram.layout])`として
  参照するのみで、生成ロジックは持たない。
- **再生成タイミング：** `diagram.layout`が変わるたび（redraw毎ではなく、
  layout結果が変わった時のみ — `useMemo`の依存配列が保証）。
  ドラッグ中のプレビューはRenderSceneを再生成しない（§5参照、offsetは別経路）。
- **MCPの`renderScene.ts`との関係：** 概念は同じだが実装は共有しない
  （MCPは別プロセス、Node.js側でファイルから`DiagramLayout`相当を作る）。
  ただし**型定義は共有する** — MCP版の`ElementMapEntity`等は将来的に
  `src/core/layout/types.ts`の`SymbolGeometry`を参照する形へ寄せる
  （R2ではMCP側は無改修、Migration Table通り）。
- **`window.__CAD_DEBUG__.getScene()`は、この`buildRenderScene(diagram.layout)`の
  結果をそのまま返す。** 独自計算はしない（ARCHITECTURE_GATE.md§7の設計通り）。

---

## 5. Drag Preview設計

現状（`useCanvasInteraction.ts:632-636`）は`offsets: Map<id, {dx,dy}>`を作り、
`DiagramView.tsx`の`NodeView`が`transform="translate(...)"`で描画位置だけ動かす
（`node.rect`はコミット前で不変、SVGのtransformで見た目だけ動かす）。

**R2でもこの構造を維持する。** Port側も同じtransformの中に描かれているため、
**Dragの間はConnectionPinの絶対座標を再計算する必要が元々ない**
（SVGの`<g transform>`が子要素ごと平行移動するため、port位置もvisualには
自動的に追従している）。R0監査の「drag previewはport再計算をしない」という
指摘は、**Element Map / `__CAD_DEBUG__`側がoffset適用前の座標を返してしまう**
という問題であって、SVG描画自体は正しく追従している（要目視確認、Acceptance§6.3で検証）。

したがってR2で追加するのは：

```
committed SymbolGeometry (diagram.layout由来、node.rect / node.ports)
        │
        ▼
dragPreview.offsets.get(node.id) = {dx, dy}   (useCanvasInteraction.ts:632-636、無改修)
        │
        ▼
SVG描画: <g transform="translate(rect.x+dx, rect.y+dy)">   (DiagramView.tsx:66-68、無改修)
        │
        └─ ConnectionPinはこのtransformの子要素として自動追従（既存で正しい）
```

**新規に必要な作業：** `__CAD_DEBUG__.getSymbolGeometry(id)`/`getPortGeometry(...)`が
ドラッグ中に呼ばれた場合、`committed`座標にdragPreviewのoffsetを**同一のtransform**で
加算してから返す（`useCanvasInteraction`が持つ`dragPreview`stateを`__CAD_DEBUG__`が
読めるようApp.tsx経由で渡す）。Router側の`reroute`は**呼ばない**
（ユーザー指示通り、`pointermove → Router v2 full reroute`は禁止）。

Acceptance(1)(2)（MUX/DFFドラッグでport位置がズレない）は、SVGの
`<g transform>`構造そのものが保証するため、**実際に検証すべきはtransform適用の
有無ではなく、offset計算前の基準座標(`node.rect`/`node.ports`)がGeometryEngine由来で
正しいかどうか**（§8.A Geometry Consistency）に帰着する。

---

## 6. Router v2 R2限定スコープ

R2で実装するのは以下のみ（`orthogonal.ts`内、v2判定パスのみに追加）：

1. `ConnectionPin`からの開始点取得（`terminalOf()`の`normal`/`minimumLead`利用）
2. minimum lead-out生成：`normal`方向へ`minimumLead`分だけ直進する強制セグメントを
   経路の最初/最後に挿入
3. 0-bend候補（既存`routeBranchWithCandidates()`の候補1、orthogonal.ts:201-207、
   ただしlead-out区間を考慮した始点/終点補正を追加）
4. 1-bend候補（既存の候補2、orthogonal.ts:209-218、同様の補正）
5. 2-bend候補（既存の候補3、orthogonal.ts:220-226、同様の補正）
6. 単純矩形keep-out：`node.rect`にmargin（既定4px）を加えた矩形のみを障害物とする。
   `buildObstacleSet()`(orthogonal.ts:240)をv2パスでは`routingKeepout`ベースに置き換え、
   `hasPathCollision()`(orthogonal.ts:252)がkeep-out矩形との交差もチェックするよう拡張。

**R2で入れないもの（ユーザー指示通り）：** Hyperedge、Junction最適化、
parallel-net nudging、R-tree空間索引、汎用A*探索、Clock専用router、
manual checkpoint。これらはR3/R4スコープのまま。

---

## 7. Keep-out / Port Corridorの定義

MUX/DFFのみ、以下3層を`SymbolGeometry`（R1定義済み）へ実データとして埋める：

```
visualOutline   = symbol本体の描画形状そのもの（mux.tsのmuxShapePath / ff.tsのrect）
                  → 変更なし、既存render()の出力そのまま参照するだけ

routingKeepout  = bounds (node.rect) を全周 margin=4px 拡張した矩形
                  ただし「Port Corridor」区間だけは keep-out から除外する：
                  各ConnectionPinについて、
                    anchor.at から normal方向へ minimumLead 分だけ伸ばした
                    幅=2px程度の帯（corridor）を routingKeepout から差し引く
                  → Routerはこの corridor を通ってのみ symbol の keep-out へ
                    接近できる（lead-out経路以外からの侵入は許さない）

selectionBounds = R2では bounds と同一（拡張なし、R2スコープ外）
```

実装：`src/core/symbols/geometry.ts`に`computeRoutingKeepout(bounds: Rect, ports: ConnectionPin[], margin: number): { keepout: Rect; corridors: Rect[] }`を新設。
Routerの`hasPathCollision`拡張（§6-6）はこの`keepout`本体との交差のみを見て、
`corridors`内を通る区間は`keepout`判定から除外する。

---

## 8. `__CAD_DEBUG__`実装（R2で実装、A1をR2と同時に進める）

ARCHITECTURE_GATE.md§7の設計通り、`getLayout()`/`getScene()`を分離した状態で実装する。

```ts
// src/types/debug.ts (新規)
interface CADDebug {
  getLayout(): { flat: LayoutNode[]; size: Size } | null;   // diagram.layout由来
  getScene(): RenderScene | null;                            // buildRenderScene(diagram.layout)由来
  getSymbolGeometry(id: string): SymbolGeometry | null;      // getScene().symbols から検索するだけ
  getPortGeometry(symbolId: string, portName: string): ConnectionPin | null; // 同上
  getSelection(): string[];
  getViewport(): Viewport;
  getDragPreview(): { offsets: Record<string, {dx:number;dy:number}> } | null;
}
```

`App.tsx`内、既存`useEffect`群の直後（A0監査が特定した挿入点）に新設。
`getScene()`は§4で定義した`buildRenderScene(diagram.layout)`を呼ぶだけ
（Appのrender毎に計算済みの`useMemo`結果を返すのみ、独自計算なし）。

R2 Acceptance（§9）でこの`__CAD_DEBUG__`を実際に使うため、Vertical Sliceの
実装と同時に用意する（ユーザー指示通り、A1をR2と並行実装）。

---

## 9. R2 Acceptance（実装前に固定）

### 9.A Geometry Consistency

対象ポート：MUX(`I0`,`I1`,`Y`,`SEL`) / DFF(`D`,`CLK`,`Q`)。以下4系統が
document coordinate（ARCHITECTURE_GATE.md§8.0）で`< 0.5px`一致：

```
GeometryEngine (node.ports の outer)
RenderScene (buildRenderScene(diagram.layout).symbols[].ports)
Element Map (MCP get_element_map)
__CAD_DEBUG__.getPortGeometry(...)
SVG → document座標 (getScreenCTM().inverse()で逆変換)
```

### 9.B Routing Invariants

MUX.Y → DFF.D の1 netについて：
- keep-out violation = 0（配線がMUX/DFF matplotlib矩形＋marginへ侵入しない、
  Port Corridor経由の侵入のみ許可）
- port direction violation = 0（配線の最初のセグメントが`normal`と一致する向きで出る）
- zero-length segment = 0
- unnecessary 3+ bend = 0（0/1/2-bend候補のいずれかで解けるはずの配置）
- minimumLead violation = 0（lead-out区間の直進距離が`minimumLead`未満にならない）

### 9.C Interaction

実Pointerで以下を実施し、他Symbol位置・Module bounds・Viewportが不変であることを確認：
- MUXドラッグ → I0/I1/Y/SELがGeometry Consistencyを保ったまま追従
- DFFドラッグ → D/CLK/Qが同様
- Undo → ドラッグ前の座標に完全復帰（§9.A基準で再検証）
- Redo → ドラッグ後の座標に再度一致
- Reroute（現状UIから未実装のため、`rerouteAll()`をテストコードから直接呼ぶ形で検証。
  Ribbon UIへの露出はR3スコープ）→ MUX/DFFの位置は不変、配線のみ変わる

### 9.E テスト基盤の不変性チェック（fixture汚染防止）

R1完了時、`examples/_mcp-multifile-test/`配下のtracked fixtureが
`mcpMultiFileTransaction.test.ts`実行の副作用で書き換わり、後続の`vitest run`が
偽陽性の失敗を報告する事象が2回発生した（`TEST-INFRA-001`としてバックログ登録済み、
本Slice内での修正は必須ではないが、根本修正までは以下の運用チェックで代替する）。

**R2以降、フルテストスイート実行前後で`git status --short`を比較し、差分があれば
Acceptance FAILとする：**

```bash
git status --short > /tmp/before.txt
npx vitest run
git status --short > /tmp/after.txt
diff /tmp/before.txt /tmp/after.txt   # 空でなければ Acceptance FAIL
```

差分が出た場合、根本原因（fixture汚染）を先に切り分けてから
（`git stash`でHEAD相当に戻し同テストを再実行して pre-existing か判定する等）、
「本物の回帰」との混同を避ける。`TEST-INFRA-001`の恒久修正が入るまでは、
このチェックをHaiku/Sonnetいずれの検証手順にも含めること。

### 9.D Visual Schematic Readability

実ブラウザスクリーンショットでSonnetが確認：
- SEL線とMUX outlineが重ならない
- D線とCLK線が誤接続に見えない
- Port直後で急に上下へ折れない（lead-out区間が視認できる）
- NetがSymbol枠へ沿って走らない
- MUX→DFVの接続がsource→destinationとして追いやすい

Visionでの候補検出→Geometry確認→Sonnet実ブラウザ確認、というARCHITECTURE_GATE.md§8.C
のフローに従う。Geometry PASSでもこの確認は省略しない。

---

## 10. Haiku分割方針（並列は限定的に）

```
Haiku A（並列可）: GeometryEngine + MUX/DFF ConnectionPin計算
  対象: src/core/symbols/geometry.ts (computeConnectionPinGeometry, computeRoutingKeepout),
        src/core/layout/layout.ts (collapsedNode()内のnode.ports.set()拡張のみ),
        src/core/symbols/registry.ts (routingGeometryVersionFor, instantiate()への付与)

Haiku B（並列可）: Router v2 pure functions + tests
  対象: src/core/routing/orthogonal.ts (v2判定・lead-out・keep-out境界判定のみ、
        既存関数のロジックは温存し追加分岐として実装)
  ※ Haiku Aの型変更を前提にするため、Haiku A完了後に着手（完全並列ではなく
    「Aの型定義部分だけ先にマージしてからBを走らせる」の方が安全）

Haiku C（並列可）: Acceptance/debug test utilities
  対象: src/core/layout/renderScene.ts (buildRenderScene新設),
        tests/unit/ 配下の新規テスト,
        e2e/ 配下のR2 Acceptance準備（実装は後続、テストの型・helperのみ先行可）
```

その後、直列で：

```
Sonnet または Production統合専用Haiku（単独）:
  対象: src/ui/App.tsx (__CAD_DEBUG__ useEffect追加),
        src/types/debug.ts (新規)
  ※ App.tsx / DiagramView.tsx / renderScene.ts (MCP) は複数Agent同時編集禁止。
    この統合フェーズは1エージェントのみが担当する。
```

---

## 承認依頼

上記1〜10で以下を確定したい：

1. **Production data flow**：`collapsedNode()`(layout.ts:505-515)を唯一の
   ConnectionPin生成点とする（§1, §3）
2. **v1/v2境界**：Registry管理の明示的バージョン、mixed edgeは診断ログ付きv1同等扱い
   （silent fallbackしない）（§2）
3. **RenderScene ownership**：`DiagramLayout`からのpure derived function、
   第2のeditable stateにしない（§4）
4. **Drag Preview**：既存transform構造を維持、Router再呼び出しなし（§5）
5. **Router v2スコープ**：lead-out + 0/1/2-bend + 単純矩形keep-outのみ、
   Hyperedge/Junction/nudging/R-tree/A*/Clock専用routerは含めない（§6）
6. **Keep-out/Port Corridor**：visualOutline/routingKeepout/selectionBoundsの分離、
   corridor除外ロジック（§7）
7. **`__CAD_DEBUG__`**：`getLayout()`/`getScene()`分離を実装、R2と同時実装（§8）
8. **Acceptance**：§9の4系統（Geometry Consistency / Routing Invariants /
   Interaction / Visual Schematic Readability）
9. **Haiku分割**：App.tsx/DiagramView.tsx/renderScene.ts(MCP)の同時複数編集禁止（§10）

この設計で問題なければHaiku実装へ進みます。修正が必要な箇所があれば指摘してください。
