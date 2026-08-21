# Acceptance Checklist

> 2026-08-21: このチェックリストの基礎機能項目は、既存の単体テスト
> (`tests/unit/*.test.ts`, 1436件) と実ブラウザでの検証記録を根拠としている。
> 後続IssueのImplemented / Verified / Visually Approved状態はREADMEの最新ステータス表を正本とする。
> 各項目のあとに根拠となるテストファイルを付記する。テストが無かった2項目
> (Module への任意数 Port 追加 / 内部への FF・Logic・Memory・下位 Module 配置)
> は `tests/unit/arbitraryScale.test.ts` を新規に書いて確認した。

## JSON/保存

- [x] circuit/drawing/user overridesを分離して読込可能 — `loadExamples.test.ts`
- [x] ID/Nameベースで差分マージし、配列丸ごと置換を避ける — `merge.ts` の `DEFAULT_ARRAY_KEYS` (位置に意味がある `depthStyles` 等は意図的に置換)
- [x] 保存→再読込で階層、接続、Waypoint、Junction、制約、表示設定を保持 — `roundTrip.test.ts`「Waypoint / Junction / 制約 / 表示設定が保持される」
- [x] Instance/Port renameで接続文字列を一括更新 — `endpoints.test.ts`, `roundTrip.test.ts`

## Module/階層

- [x] Moduleへ任意数のinput/output/inoutを追加可能 — `arbitraryScale.test.ts` (40 Port で確認、上限なし)
- [x] Module内部へFF、Logic、Memory、下位Moduleを配置可能 — `arbitraryScale.test.ts` (3階層ネストまで確認)
- [x] Module名とInstance名を独立表示ON/OFF — `sss.test.ts`, `migration.test.ts`, `DiagramView.tsx`/`svgExport.ts` の `showModuleName`/`showInstanceName`
- [x] inset-tab Portが枠内側へ隙間0で密着 — `layout.test.ts`、実ブラウザ DOM 計測 (tab が frame 境界と厳密に一致)
- [x] collapsed/expanded/depth表示 — `HierarchyPanel.tsx` の5モード、実ブラウザで確認
- [x] 循環参照を検出し、他の描画を継続 — `bestEffort.test.ts`, `semantic.test.ts`

## Symbol

- [x] MUXは細型、0/1/SEL/Y、SEL三角なし — `muxFidelity.test.ts`
- [x] AND/OR/XOR等はIEEE特徴形状＋内部文字 — `symbols.test.ts`
- [x] CMP条件が切替可能 — `symbols.test.ts` (eq/ne/lt/gt/le/ge 全演算)
- [x] SRAM 1P/2Pを区別 — `symbols.test.ts`
- [x] ICGがOR→Latch→AND、TESTENを表示 — `clock.ts`、実ブラウザで内部ラベル重なりを修正済み
- [x] 2FF/3FF内部段数が正しい — `cdc.test.ts`、`cdc.ts` の帯レイアウト修正済み
- [x] Rising/Falling Detector内部論理が正しい — `symbols.test.ts`
- [x] Async FIFO左右Clock Domain表示 — `cdc.ts` fifoRender (Write/Read Domain 色分け)

## 配置

- [x] 複数選択の上下左右/中央揃え — `constraints.test.ts` align (left/right/top/bottom/vertical-center)
- [x] auto/fixed間隔 — `constraints.test.ts` distribute
- [x] %/絶対値サイズ、縦横比維持/無視 — `constraints.test.ts` aspectRatio preserve/ignore
- [x] 全体/type/個別のOverride優先順位 — `sss.test.ts` cascade (builtinDefault < global < type < variant < moduleName < instancePath < stableId < layoutOverride < guiPreview)
- [x] Module内側余白の上下左右指定 — `layout.test.ts` content-padding
- [x] Symbol overlap検出と強制描画 — `constraints.test.ts`、実ブラウザの実ドラッグで確認 (Problems へ warning + force-render)

## Net/Junction

- [x] instance.portと$self.port接続 — `endpoints.test.ts`, `loadExamples.test.ts`
- [x] Module移動/Resize後に端点追従 — `portAnchorConsistency.test.ts` (全 Net で数値一致)、実ブラウザドラッグで確認
- [x] 直交配線と手動Waypoint — `layout.test.ts`, `layoutDocument.test.ts`
- [x] Junctionだけ丸表示、単純交差は丸なし — `layout.test.ts`
- [x] 不正Endpointだけスキップして残りを描画 — `bestEffort.test.ts`, `semantic.test.ts`

## CDC

- [x] Source FF→Sync初段間のLogic警告 — `cdc.test.ts`
- [x] Sync FF段間のLogicエラー — `cdc.test.ts`
- [x] Reconvergence depth 2で候補検出 — `cdc.test.ts`
- [x] Gray/Async FIFOルール — `cdc.test.ts`
- [x] WaiverはPath限定＋理由必須 — `cdc.test.ts`「理由の無い Waiver は効かない」「Path 限定でない Waiver は効かない」

## 操作

- [x] Shift+z Zoom In — `interaction.test.ts`
- [x] z Zoom Out — `interaction.test.ts`
- [x] f/F Fit All — `interaction.test.ts`
- [x] Ctrl+F Fit Selection — `interaction.test.ts`
- [x] Ctrl+Wheel Dynamic Zoom — `interaction.test.ts`
- [x] Wheel縦Scroll、Shift+Wheel横Scroll — `interaction.test.ts`
- [x] H Hand、Esc Selectへ復帰 — `interaction.test.ts`
- [x] Text入力中に単キーShortcutを奪わない — `interaction.test.ts` (input へフォーカス中は resolveKeyCommand が undefined を返す)

## Best Effort

- [x] Symbol/Net/Constraint単位で例外隔離 — `bestEffort.test.ts`
- [x] Error PlaceholderまたはSkip — `bestEffort.test.ts`
- [x] Last valid render保持 — `useDiagramLayout.ts` の `preserveLastValidRender`、`bestEffort.test.ts` renderPolicy
- [x] 件数と処理結果をProblems/Statusへ表示 — `IssueCollector.summary()`、`StatusBar.tsx`/`ProblemsPanel.tsx`
