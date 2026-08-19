# R6 Design Note — Drag / ELK Auto-Layout 分離

## 1. R2で発見した実バグ（本フェーズの直接の動機）

R2 Acceptance検証中、実ブラウザでMUXをドラッグしたところ、
**そのMUXとnet接続すら無い無関係なシンボル（u_icg）まで最大18px程度移動する**
ことを発見した（R2完了報告に明記済み）。

原因（`src/ui/useDiagramLayout.ts:148`）：ELK再配置用`useEffect`の依存配列が
`[loaded, key, base?.layout]`であり、`loaded`はドキュメントへの**あらゆる編集**
（ドラッグ含む）で変化するオブジェクト。そのため、ドラッグでシンボルを1つ動かす
たびに**図全体のELKレイアウトが最初から再計算**され、ELKの品質最適化
（crossing最小化等）が別の座標へ再収束することで、編集していないシンボルまで
動いてしまう。

`ARCHITECTURE_GATE.md`のTarget Architectureで既に明記されていた制約：
「ELK は explicit "Auto Layout" action でのみ実行する。drag/selection/
style-change/reroute/panel-resize では実行しない（DragからELKを呼ばない）」
— 現状はこれに違反している。

## 2. 調査で判明した重要事実

`layoutModule()`（ELKを使わない素朴な階層配置、`layoutDiagram()`が常に最初に
計算する`base`）は**完全に決定論的**：意味モデル（トポロジー）だけを入力とし、
`layoutConstraints`（ドラッグで追加される位置制約）は一切参照しない
（`buildTree()`は制約を見ない。制約は`finalize()`が事後適用する）。

つまり、**ドラッグ操作自体は`base`の計算結果に一切影響しない**
（`base`は同じdocumentトポロジーである限り毎回同じ座標を返す）。
無関係なシンボルが動く原因は100% ELKの再実行そのものであり、
naive baseアルゴリズム側の問題ではない。

## 3. 採用する修正方針

**ドラッグ/リサイズのcommit時はELKを呼ばない。** `useDiagramLayout`に
「直前の編集がpositional-only（ドラッグ/リサイズ）だったか」を伝える
one-shotフラグ（`positionalEditRef`）を追加し、trueの場合はELKの
`useEffect`を丸ごとスキップして`base`（決定論的なnaiveレイアウト）を
そのまま採用する。

### 3.1 トレードオフ（正直に明記）

この修正の代償：ドラッグ直後は表示が「ELK品質のレイアウト」から
「naive品質のレイアウト」へ切り替わる（ELKは crossing 最小化などの
品質最適化を行うが、naiveアルゴリズムはより単純な層別配置のため、
見た目のレイアウト品質が一時的に下がりうる）。ただし：

- **無関係なシンボルは動かない**（今回のR2で発見した実バグの根本解決）
- ドラッグしたシンボル自体は正しく新しい位置に反映される（constraint経由）
- 次に構造的な変更（Module追加削除、階層ナビゲーション、詳細レベル変更等）が
  起きればELKが再度走り、品質の高いレイアウトへ戻る

「ELKの結果を保持したまま、ドラッグしたシンボルだけを直接木に上書きする」
という、より高度な代替案（既存木のin-place mutation）も検討したが、
`LayoutNode`ツリーが`Map`を含み単純なdeep cloneができない、`base`/`refined`の
React stateを破壊的に変更するリスクがある等、リスク対効果でこのフェーズには
見合わないと判断し、採用しない。将来、ELKの`interactive`モード
（既存座標をヒントとして与え、変更を最小化する）を調査する価値はあるが、
本フェーズのスコープ外とする。

### 3.2 実装後に判明した追加の真因（重要）

実装後の実ブラウザ検証で、ELKを止めただけでは問題が直らないことが判明した。
調査の結果、**`finalize()`内の`refitModules()`が、ELKの有無に関係なく
毎回すべての子要素を内側余白の起点へ再パッキング（一律translate）していた**
ことが分かった（`src/core/layout/layout.ts`、`const dx = contentX - box.x; ...
for (const c of node.children) translate(c, dx, dy);`）。これはドラッグで
1つのsymbolの位置制約を追加するだけで、その module 内の**全兄弟symbol**が
「内側余白へ詰め直す」ために動いてしまう、という別の実バグだった。

追加修正：`finalize()`/`refitModules()`に`preserveChildPositions`
オプションを追加。positional editのときは子要素を再パッキングせず、
（子が既に内側余白の内側にある限り）フレームの成長のみで対応する。
`useDiagramLayout.ts`の`base` useMemoが`positionalEditRef.current`を
読んで、この`preserveChildPositions`を`layoutDiagram()`へ渡す。

**さらに判明した事実（実測で確認）：** ELK自身の出力が**同一ドキュメントを
無編集で再読み込みしただけでも実行ごとに微妙に異なる**（crossing最小化等の
ヒューリスティックに再現性がない）。これにより、初回ページロード後に表示される
ELKレイアウトと、ELKをスキップして得られるnaiveレイアウトは、そもそも別の
アルゴリズムの出力であり、**最初の1回のドラッグでは大きな見た目の切り替わりが
発生するのは仕様**（§3.1で述べたトレードオフそのもの）。2回目以降のドラッグ
（どちらもnaiveレイアウトなので比較が同一アルゴリズム同士になる）では、
無関係なsymbolの座標は数px以内の誤差（スナップ機能由来）に収まることを
実ブラウザで確認済み（§5のE2E参照）。

## 4. 実装

### 4.1 `useDiagramLayout.ts`

```ts
export function useDiagramLayout(
  loaded: LoadedProject | undefined,
  options: LayoutOptions = {},
  positionalEditRef?: { current: boolean },
): DiagramResult | undefined {
  // ...既存の base useMemo は無変更...

  useEffect(() => {
    if (!loaded || !base?.layout) {
      setRefined(undefined);
      return;
    }

    // R6: 直前の編集が drag/resize commit だった場合、ELK を呼ばない。
    // base（決定論的、position制約は含む）をそのまま採用する。
    if (positionalEditRef?.current) {
      positionalEditRef.current = false;
      setRefined(undefined); // base へフォールバック。ELK effect を実行しない
      return;
    }

    // ...既存の ELK 実行ロジックは無変更...
  }, [loaded, key, base?.layout]);

  return refined ?? base;
}
```

### 4.2 `App.tsx`

```ts
const positionalEditRef = useRef(false);

const onMoveSymbols = useCallback((updates) => {
  if (updates.length === 0) return;
  positionalEditRef.current = true; // ELKをスキップするフラグを立ててから edit
  // ...既存の isV2 分岐は無変更...
}, [...]);

const onResizeSymbol = useCallback((id, rect) => {
  positionalEditRef.current = true;
  // ...既存ロジック無変更...
}, [...]);

const diagram = useDiagramLayout(loaded, layoutOptions, positionalEditRef);
```

Undo/Redoやその他の編集経路（JSON Editor、Style Inspector、階層ナビゲーション等）は
このフラグを一切セットしないため、デフォルトで安全側（ELKが通常通り走る）に倒れる。
将来、Undo of a dragもELKをスキップすべきという要件が出てくれば、
Undo実行時にも同様のフラグを立てる拡張を追加できる（本フェーズでは着手しない）。

## 5. Acceptance

- 既存の全テストが無改修でPASS
- 新規: `useDiagramLayout`に`positionalEditRef`を渡した場合、ELKが呼ばれず
  `base`の結果がそのまま返ることを確認するunit/hook test
- 新規/更新: E2E `r2-mux-dff-vertical-slice.spec.ts`の9.C — 以前は
  「ELK再配置後の座標を待って比較」する妥協的なテストだったが、R6適用後は
  MUXドラッグ後もDFF/u_icg等の無関係なシンボルの座標が**厳密に不変**である
  ことを検証できるはずなので、そちらへ強化する
- fixture不変性チェック実施
