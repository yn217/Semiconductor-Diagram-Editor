# R3 Design Note — Router v2 本格化（lexicographic cost / false-connection / simplifier拡張）

`ARCHITECTURE_GATE.md`/`R2_VERTICAL_SLICE_DESIGN.md`の続き。R2で実装済みの
lead-out/keep-out/0-1-2-bendは変更しない。task #26のスコープに従い、
Hyperedge/Junction最適化(R4)・parallel-net nudging・Clock専用lane・R-tree空間索引は
本フェーズに含めない（元spec `04_ORTHOGONAL_ROUTER.md` §8/§10 に記載があるが、
既存タスク分割 (#26 vs #27以降) を優先し、そちらは別フェーズへ回す）。

## 1. スコープ

対象: `src/core/routing/orthogonal.ts` のv2ルーティングパス（`routeBranchV2`）のみ。
v1パスの挙動・出力は一切変更しない（既存回帰テストが担保）。

### 1.1 Lexicographic RouteScore

現在の候補選択は「最初に衝突しない候補」を無条件採用している（0→1→2-bend）。
`04_ORTHOGONAL_ROUTER.md` §3の設計を実装する:

```ts
interface RouteScore {
  invalidObstacleCount: number;   // keep-out違反セグメント数
  portDirectionViolations: number;
  falseConnectionRisk: number;    // §1.2 参照
  bendCount: number;
  overlapLength: number;          // 既存パスとの重複長
  crossingCount: number;          // 既存パスとの交差数
  totalLength: number;
}

function compareRouteScore(a: RouteScore, b: RouteScore): number; // 左要素優先、辞書式
```

v2パスは0/1/2-bend候補すべてを生成し（keep-out制約適用済み、既存の
`hasPathCollisionV2`を流用）、collision-freeでなくても**候補として保持**し、
`computeRouteScore()`で採点、`compareRouteScore()`で最小のものを採用する
（現状の「最初に成功したものを即採用」ではなく、生成できた候補すべてを
比較してから選ぶ変更）。既存の「フォールバック（無条件成功、最終手段）」は
最終候補リストの最後に追加され、他が0件のときだけ選ばれる。

### 1.2 False-Connection Risk

視覚的に誤接続に見えるリスクを検出する簡易ヒューリスティック。完全な幾何解析は
不要、以下の軸ぞろえ矩形ベースの近似で十分:
- 経路上の2つの非隣接セグメントが、Junctionのないまま**同一直線上で近接
  (閾値: 4px以内)** して並走する区間があれば`falseConnectionRisk`を加算
  （見た目上「繋がっている」ように誤認されるケース）。
- 経路が他のnetの経路と**T字に接するが端点でない**場所（=交差ではなく
  接触）があれば加算。

この関数は`RoutingDiagnostics`の`wireOutlineNearMisses`相当として実装し
（既存の`RoutingDiagnostics`型に無ければ追加。既存フィールドは変更しない、
追加のみ）、`computeRoutingDiagnostics()`から呼べるようにする。

## 2. Simplification Pipeline拡張

`src/core/routing/orthogonal.ts:777-783`の既存`simplify()`を確認した結果、
`04_ORTHOGONAL_ROUTER.md` §6の7項目のうち1〜5は**既にほぼ実装済み**：
`removeDuplicatesAndCollinear`(1,2) / `removeBacktracks`(3) /
`enforceMinimumSegmentLength`(4) / `skipUnnecessaryBends`(5)。

**重大な発見（バグ、優先修正）：** `skipUnnecessaryBends`
(orthogonal.ts:842-864) は中間点`b`を挟む`a→b→c`について、`a`と`c`が
同じx**または**yを持てば（`segmentsAreOrthogonal`）無条件に`b`を除去し
`a→c`の直線へ置き換える。これは**keep-outを一切考慮しない**。
v2パスは`routeBranchV2`内で`hasPathCollisionV2`によりkeep-out回避済みの
経路を生成しているが、`routeNet()`が最後に呼ぶ共通の`simplify(path)`
(orthogonal.ts付近92行目、`paths.push(simplify(path))`) がv1/v2問わず
同一ロジックを通すため、**意図的に迂回したbendがsimplifyで直線化され、
keep-out侵入が再発する可能性がある**（偶然`a.x===c.x`または`a.y===c.y`
となるケースに限られるため頻度は低いが、構造的なバグとして存在する）。

**修正方針：** `routeNet()`内でv2パス（`routingMode==='v2'`）についてのみ、
`simplify()`の代わりに`simplifyV2(path, keepoutList)`を呼ぶ。
`simplifyV2`は`simplify()`と同じ4ステップを踏むが、`skipUnnecessaryBends`
相当のステップでは**除去後の直線区間が`hasPathCollisionV2`をパスする場合のみ**
除去を確定する（パスしなければその bend は保持する）。v1パスの`simplify()`
本体・呼び出し箇所は一切変更しない。

その上で、以下2項目を追加する:

6. 2-bend→1-bend置換 — `simplifyV2`後、bend数が3以上残っていれば
   1-bend化を試行（中間点を1つ間引いて`hasPathCollisionV2`を再チェック）
7. 1-bend→0-bend置換 — 同様に0-bend化を試行

これらもv2パス限定・keep-outチェック必須とする。

## 3. 一般Obstacle-Aware Fallback

現状の`routeBranchV2`最終フォールバックは「lead-outのみの直線」で
keep-out違反を許容したまま返す（R2で`computeRoutingDiagnostics`によって
違反を検出できるようにした、が回避はしない）。R3では、0/1/2-bend
すべて失敗した場合に**簡易グリッド探索**（Lee algorithm相当、Dijkstra/BFS
ベースで十分、フルA*ヒューリスティックは不要）を追加し、探索空間は
lead-out終点から相手のlead-out終点までの矩形領域＋マージンに限定する
（無限グリッドを避け、計算コストを抑える）。この探索も見つからない場合のみ、
既存の「無条件フォールバック」に落ちる（実務上ほぼ到達しない想定）。

新規関数 `findObstacleAwarePath(start, end, keepoutList, bounds): Point[] | null`
を追加。既存の0/1/2-bend候補・lexicographic選択の後段に位置づける。

## 4. Acceptance

- 既存の全テスト（R1/R2で追加した`routerV2.test.ts`含む）が無改修でPASSすること
  （lexicographic選択の導入で、既存テストが期待する「単純ケースでの0/1-bend選択」の
  結果が変わらないことを確認 — 単純ケースではRouteScoreの比較結果が従来の
  「最初の成功候補」と一致するはず）
- 新規: RouteScore比較のunit test（複数候補が同時にcollision-freeな場合、
  bendCountが少ない方が選ばれることを確認）
- 新規: false-connection検出のunit test（近接並走ケースを人工的に構成）
- 新規: simplifyV2の7項目それぞれのunit test
- 新規: 一般obstacle-aware fallbackが、0/1/2-bendでは解けない人工的な
  L字/コの字keep-out配置で正しい経路を見つけることを確認するunit test
- fixture不変性チェック（`git status --short` before/after test run）を
  今回も実施する

## 5. 明示的に含めないもの

- Parallel net nudging（`04_ORTHOGONAL_ROUTER.md` §8） — 別フェーズ
- Clock/Reset専用lane（§10） — 別フェーズ
- Reroute-only公開コマンド・UI配線（§11） — 別フェーズ（R2 Migration Tableで
  既にR3以降と整理済み、本ノートでは着手しない）
- Hyperedge/Junction最適化 — R4（task #27）
