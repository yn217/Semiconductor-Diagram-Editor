# 半導体用2D CAD Web 実装計画

作成日: 2026-08-20  
要求基準: [ChatGPT会話由来の製品要求仕様](CHATGPT_CONVERSATION_PRODUCT_SPEC.md)  
低水準仕様: [不足機能の実装仕様](GAP_CLOSURE_IMPLEMENTATION_SPEC.md)  
実装開始基準: `a8d80ca`

## 1. 計画の目的

本計画は、ChatGPT会話から整理した製品要求を、依存関係のある実装Waveと受入れGateへ分割する。

既存実装を全面的に置き換えず、意味モデル、MCP transaction、Symbol Definition、Layout、Routerの既存資産を使う。

進捗はコード量やテスト件数で判定せず、production接続、自動検証、視覚承認の三状態で管理する。

## 2. 現在のBaseline

### 2.1 実装済みとして維持する項目

- 意味付きJSONモデルとv1、v2 Project読込み。
- IndexedDB autosaveとProjectWorkspace。
- MCP draft、preview、commit、discard、revision conflict、multi-file atomic transaction。
- SVG、PNG、Element Map、Stable ID query。
- clickとdrop後のselection保持。
- 右PanelのHierarchy、Inspector、CDC、Problems tab。
- Insert Ribbonの頻出Symbol表示。
- 未実装のRibbon tabとcommandをproduction UIから隠す処理。
- 固定サイズcapabilityのCanvas、Inspector、Ribbon、MCPへの適用。
- DFF、Synchronizer、Logic Cloud、ICGのVQ-2修正。
- ICGのcompact、standard、detailedの個別描画。

### 2.2 未完了の中心項目

- 配線前のGeometrySceneと配線後のRenderSceneの責務分離。
- Renderer、Router、Hit Test、Selection、Element Mapの共通Geometry利用。
- Module boundary portを含むRouter v2適用。
- lane、parallel spacing、foreign port clearance、Router適用率。
- Human-approved Goldenと画面単位の視覚回帰。
- Ribbonの配置、表示、検証、スタイル、AI tabのproduction実装。
- Insertの全記号検索パレット。
- Welcome、Recent Project、新規v2 Project。
- 再配線Undoとmanual Junction。
- AI tabからMCP workflowを利用するproduction GUI。
- Playwright browser導入とAI GUI Explorer。

## 3. 実施体制

### 3.1 Leadと実装担当を分ける

会話で採用された方針に従い、設計とAcceptanceを担当するLeadと、限定された実装単位を担当するWorkerを分ける。

Claudeを使う場合は、SonnetをLeadとVerifier、HaikuをWorkerとして使う。

Codexまたは別環境を使う場合も、役割分離は維持する。

### 3.2 Leadの責務

- 変更前のproduction data flow確認。
- 共通interfaceとownershipの決定。
- Worker間の担当ファイル分離。
- 実装diffの独立レビュー。
- 実ブラウザー確認。
- 要求ID、実装、テスト、Goldenの追跡。
- Complete、Partial、Deferredの判定。

### 3.3 Workerの責務

各Workerには次を明記する。

```text
担当要求ID:
変更してよいファイル:
変更してはいけないファイル:
利用する既存API:
追加するテスト:
Production接続点:
Acceptance条件:
```

同じ共有ファイルを複数Workerが同時編集しない。

`App.tsx`、`Ribbon.tsx`、`orthogonal.ts`、`renderScene.ts`、`documentStore`、MCP server entryはLeadが統合する。

### 3.4 Worker報告

Workerの完了報告は次の形式にする。

```text
Requirements:
Files changed:
Production path:
Tests added:
Tests run:
Visual evidence:
Known limitations:
Potential conflicts:
```

「テストが通った」だけの報告を完了根拠にしない。

## 4. Gateの構成

各Waveは次のGateを順番に通す。

### Gate A Architecture

- Source of Truthが一つである。
- 編集stateとderived geometryを混同していない。
- 既存v1、v2文書との互換方針がある。
- 変更予定ファイルと変更禁止ファイルが決まっている。

### Gate B Production

- 実際のGUI、Renderer、Router、MCP entryから到達できる。
- test helperだけに存在する実装ではない。
- silent fallbackを行わず、診断を返す。

### Gate C Verification

- mainとMCPのtypecheckが成功する。
- 対象unitとintegration testが成功する。
- full regressionが成功する。
- テスト前後でtracked fixtureが変化しない。

### Gate D Visual

- 実ブラウザーでPointer操作を確認する。
- screenshotとdebug geometryを保存する。
- 対象Goldenを人が承認する。
- 画面全体で誤接続、label衝突、layout shiftがない。

## 5. Wave 0 要求とAcceptance基盤

### 5.1 目的

以降の実装が「コードを追加したから完了」へ戻らないよう、要求ID、fixture、Golden、状態管理を先に固定する。

### 5.2 実装項目

#### W0-1 Requirement registry

`CHATGPT_CONVERSATION_PRODUCT_SPEC.md` の要求IDを機械読込みできるmanifestへ転記する。

最低限、ID、title、priority、status、test、golden、ownerを持たせる。

#### W0-2 Status model

各要求をImplemented、Verified、Visually Approvedの三列で管理する。

#### W0-3 Golden manifest

Symbolと画面Goldenのstatus、reviewer、date、spec versionを管理する。

#### W0-4 Routing fixtures

MUXからDFF、fan-out、Module boundary、2FF Synchronizerの4 fixtureを固定する。

#### W0-5 Browser setup

Playwright Chromiumの導入commandとCI setupを追加する。

### 5.3 成果物

- `requirements/requirements.json` または同等manifest。
- `tests/golden/manifest.json`。
- `tests/fixtures/routing-microbench/`。
- `npm run test:e2e:install`。
- statusを表示するMarkdownまたはCI report。

### 5.4 完了Gate

- 全Confirmed要求がmanifestに存在する。
- 存在しないtestまたはGoldenへの参照をCIが検出する。
- クリーン環境でChromiumを導入して空のE2E smoke testを実行できる。

## 6. Wave 1 Geometry ownership

### 6.1 対象要求

SYM-007、RTE-001、QA-DBG-001、QA-DBG-002、NFR-001。

### 6.2 目的

Symbol外形、port、selection、hit region、keepoutを一度だけ生成し、全consumerへ渡す。

Routerが完成済みRenderSceneを入力にする循環を避けるため、配線前のGeometrySceneを導入する。

### 6.3 実装単位

#### W1-1 GeometryScene type

Symbol、Module、Port、visual outline、selection bounds、hit geometry、keepout、capabilityを持つserializableな型を追加する。

`unknown` 型のoutlineとhit geometryを具体型へ置き換える。

#### W1-2 Geometry compiler

Document、Layout、Style、Symbol DefinitionからGeometrySceneを決定論的に生成するpure functionを実装する。

#### W1-3 Mandatory Symbol geometry

MUX、DFF、DFFE、2FF Synchronizer、ICG、Logic Cloudのlocal geometryを実装する。

その他は一時的にbounds fallbackを許す。

#### W1-4 Renderer migration

`DiagramView` はRenderSceneのrender nodeとgeometryを使う。

`LayoutNode.instance.node` の直接描画を削除する。

#### W1-5 Hit TestとSelection migration

Canvasのhit testとselection outlineをGeometrySceneへ移行する。

#### W1-6 Debug API

GeometrySceneとRenderSceneを分けて取得できるread-only APIを追加する。

### 6.4 並列化

- Worker A: typeとcompiler skeleton。
- Worker B: mandatory Symbol local geometry。
- Worker C: Debug APIとarchitecture tests。
- Lead: Renderer、Hit Test、Selection統合。

Worker Aのinterfaceが確定するまで、BとCをproduction branchへ統合しない。

### 6.5 完了Gate

- SVG、Scene、Element Map、Debug APIのport座標がdocument coordinateで一致する。
- Renderer、Hit Test、SelectionがLayoutNodeからvisual geometryを再計算しない。
- mandatory Symbolのselection outlineが見た目と一致する。
- panとzoomを変えても逆変換後の座標差が0.5px未満になる。

## 7. Wave 2 Router production closure

### 7.1 対象要求

RTE-002から016、LAY-003、QA-RTE-001、QA-RTE-002。

### 7.2 目的

Router v2を「存在する実装」から、Module boundaryを含むproduction routeの標準経路へ移す。

### 7.3 実装単位

#### W2-1 Module boundary port

self-portへ内向きnormalとminimum leadを与え、v2 eligibleにする。

#### W2-2 RoutingPolicy

minimum lead、symbol clearance、foreign port clearance、parallel spacing、near-miss thresholdを一箇所へ集約する。

初期値は低水準仕様に従い、default lead 18、clockとreset 20、clearance 12、parallel spacing 8とする。

#### W2-3 Candidate generation

lead segmentを固定してから0 bend、1 bend、2 bends、general searchの順に候補を作る。

#### W2-4 False connection

無関係なport stub、Symbol境界、別port approachへの近接候補を除外する。

#### W2-5 Lane

D、CLK、reset、enableをport直前で分離する。

adder fixtureではdataとcarryを別laneへ置く。

#### W2-6 Fan-outとJunction

fan-outをtrunkとbranchとしてrouteし、明示Junctionだけにmarkerを置く。

#### W2-7 Diagnostics

eligible branch、v2 routed branch、mixed branch、constraint緩和、spacing違反、lane違反を記録する。

#### W2-8 Simplifier

探索結果から不要bend、zero-length、very-short segmentを除去する。

### 7.4 並列化

- Worker A: Module port v2とRoutingPolicy。
- Worker B: laneとspacing candidate generator。
- Worker C: diagnosticsとmicro-bench assertions。
- Lead: `orthogonal.ts` integration、fan-out、fallback policy。

`orthogonal.ts` を複数Workerが同時編集しない。

Workerはhelper moduleとtestを作り、LeadがRouter本体へ接続する。

### 7.5 完了Gate

- 4 micro-benchのeligible branchがすべてv2を使う。
- 代表projectでv2適用率90%以上を達成する。
- minimum lead、12px clearance、8px parallel spacingを満たす。
- MUXからDFF.DとCLKからDFF.CLKを目で別経路として追える。
- Logic Cloud付近を通るclockが接続して見えない。
- crossingとJunctionを区別できる。
- reroute前後でSymbol、Module、viewportが変化しない。

## 8. Wave 3 Visual Quality Closure

### 8.1 対象要求

SYM-001から007、ICG-001から004、CDC-001から003、QA-VIS-001から003。

### 8.2 目的

Symbol Definitionが正しいことと、仕様書図として見やすいことを別々に検査し、後者を人の承認で閉じる。

### 8.3 実装単位

#### W3-1 Gallery review mode

Catalogへnormal、selected、port anchor、dark、high contrastの表示切替を追加する。

#### W3-2 Approval status

各Symbolとdisplay modeへdraft、review-needed、approvedを表示する。

#### W3-3 Initial Golden

MUX、DFF、DFFE、2FF、3FF、ICG 3モード、Logic Cloudを最初に承認する。

MUXは会話上で一旦承認済みだが、現在のproduction出力と選択枠を再確認してからapprovedへ登録する。

#### W3-4 Library expansion

Logic gate、Comparator、Adder、FIFO、Async FIFO、SRAM、ROM、Gray converter、Edge detectorへ対象を広げる。

#### W3-5 Screen Golden

4 routing micro-benchと3代表projectの画面Goldenを追加する。

### 8.4 Symbol別確認点

| Symbol | 確認点 |
|---|---|
| MUX | 0、1、Y、SELの関係、SEL stub、2、4、8入力 |
| DFF | DとQの高さ、CLK separation、bit表記、QN variant |
| DFFE | ENとCLKの間隔、label衝突 |
| Synchronizer | 横幅、stage間隔、CLK内部trunkなし |
| ICG | mode差、TESTEN二重表示なし、詳細内部線 |
| Logic Cloud | port数、横長outline、中央label、左右anchor |

### 8.5 完了Gate

- 初期対象のGolden statusがapprovedになる。
- Canvas、Catalog、Ribbon preview、SVG exportが同じshape versionを使う。
- 100%、125%、150%でlabelが重ならない。
- selection outlineとport anchorが見た目に一致する。
- Golden更新にreviewerと理由が必要になる。

## 9. Wave 4 InteractionとHistory

### 9.1 対象要求

LAY-001から005、OPS-SEL-001から003、OPS-DRG-001から005、OPS-HIS-001、002。

### 9.2 現在の扱い

selection lifecycleと固定サイズ制約は実装済みであり、本Waveでは回帰対象とする。

新規実装の中心はdrag previewのGeometry統合、再配線Undo、manual Junction、placement ownershipである。

### 9.3 実装単位

#### W4-1 Placement ownership

manualとautoを区別し、drag commitでmanualへ変更する。

#### W4-2 Drag preview

committed Sceneへpreview transformを適用し、対象Symbolと接続endpointだけを動かす。

#### W4-3 Unified history

document、layout、route、selectionを一つのhistory entryへ格納できるようにする。

#### W4-4 Reroute Undo

reroute結果のexact route snapshotを履歴へ追加する。

#### W4-5 Manual Junction

net segmentからJunctionを追加し、drag、delete、reroute後のposition保持を実装する。

### 9.4 完了Gate

- drag中に対象以外のboundsとviewportが変化しない。
- drop後もselectionとInspectorが残る。
- rerouteをUndoすると全routeが実行前の座標へ戻る。
- manual Junctionを再配線してもabsolute positionが変わらない。
- 操作前後でModuleが自動resizeしない。

## 10. Wave 5 GUI shell

### 10.1 対象要求

GUI-RBN-001から006、GUI-PNL-001から003、GUI-HIE-001から005、GUI-QLT-001から005。

### 10.2 目的

PowerPoint型の外形だけでなく、表示しているtabとbuttonをproduction commandへ接続する。

### 10.3 Command layer

Ribbon、shortcut、context menu、Inspectorが共通Editor Commandを呼ぶようにする。

Commandは `canExecute` と `disabledReason` を持つ。

### 10.4 Tab実装

#### W5-1 Home

選択、Hand、Zoom、Undo、Redo、整列、再配線、Auto Layout、open、save、exportを整理する。

整列と均等配置は二行小アイコンにする。

#### W5-2 Insert

頻出Symbolを最初から表示し、「その他」から全Catalogを検索できるようにする。

#### W5-3 Arrange

Align、Distribute、front、back、Module内配置、reroute、Auto Layoutを接続する。

#### W5-4 View

Zoom、Fit、Grid、Snap、right Panel、source navigation、debug overlayを接続する。

#### W5-5 Verify

CDC、Problems、Router diagnostics、next issue、previous issueを接続する。

#### W5-6 Style

構造化style propertyとdisplay modeを編集し、既存SSS mutationへ流す。

#### W5-7 AI shell

prompt、scope、diff、before、after、Commit、Discard、Conflictの画面骨格を作る。

MCP接続はWave 7で行う。

#### W5-8 Responsive behavior

狭幅時にgroupをoverflow menuへ移す。

disabled buttonは位置を保ち、無効理由をtooltipへ表示する。

### 10.5 Hierarchy

instance pathをnavigation stateのkeyにする。

current、selected、focusへ別の視覚tokenを割り当てる。

Focus中もcurrent hierarchyへのbreadcrumbまたはmarkerを表示する。

### 10.6 完了Gate

- 表示中tabに「未実装です」がない。
- production UIに将来用disabled buttonがない。
- selection数を変えてもRibbonとCanvasが動かない。
- Panel tabを切り替えてもCanvas、zoom、panが変わらない。
- narrow viewportでbuttonが切れない。
- keyboardだけでtab、command、Panelを操作できる。

## 11. Wave 6 Project UX

### 11.1 対象要求

PRJ-001から006、STY-001から004。

### 11.2 実装単位

#### W6-1 Welcome

Open Folder、Open JSON、New Project、Recent Project、Open Sampleを表示する。

#### W6-2 Startup policy

`SAMPLE_PROJECT_PATH` の自動openを削除する。

development buildではSample menuを利用できるようにする。

#### W6-3 New v2 Project

project、circuit、drawing defaults、diagram CSS、user overrides、layoutを生成する。

#### W6-4 Recent Project

display name、last opened、v1またはv2を表示する。

File System Access handleを保存できない環境ではfile input fallbackを使う。

#### W6-5 Recovery

autosaveの復元、破棄、別Projectを開くを選べるようにする。

#### W6-6 Style workflow

Style tab、CSS editor、Canvas、save、reopenの双方向同期をE2E化する。

#### W6-7 Start command

既存 `npm start` の同一project Vite判定をテストし、READMEの起動手順を一つにする。

### 11.3 完了Gate

- clean startでSampleを自動表示しない。
- v2 Projectをopen、edit、save、reopenできる。
- autosaveを利用者確認なしでProjectへ上書きしない。
- Style InspectorとCSS editorの変更が双方向に一致する。
- Windowsで `npm start` の未起動、同一Vite起動済み、別process占有を判定できる。

## 12. Wave 7 AI GUI integration

### 12.1 対象要求

AI-MCP-001から005、AI-GUI-001から003、QA-AI-001から003。

### 12.2 目的

完成済みのMCP backendを、利用者がpreviewして承認できるGUIへ接続する。

### 12.3 実装単位

#### W7-1 MCP client adapter

AI tabからdraft、preview、commit、discard、resolve conflictを呼ぶadapterを作る。

MCP serverの内部関数を直接importせず、production protocolと同じ契約を使う。

#### W7-2 Scope selection

Current hierarchy、selected entity、whole projectをscopeとして選べるようにする。

#### W7-3 Structured diff

affected files、entity、property beforeとafter、Problems差分を表示する。

#### W7-4 Visual preview

beforeとafter image、Element Map、captionを対応付ける。

#### W7-5 Conflict

base、current、proposedを表示し、resolve後に再previewする。

#### W7-6 History

複数ファイルcommitと必要なlayout更新を一つのUndo単位にする。

#### W7-7 AI Explorer

8種類のmissionを実行し、candidate issueをevidence付きで保存する。

### 12.4 完了Gate

- AI応答だけではdocumentが変わらない。
- Discard後にfile、document、layoutが変わらない。
- Commit後にsaveとreopenで変更が残る。
- external editを行うとconflictが表示される。
- AI commitを一回のUndoで戻せる。
- Confirmed issueをPlaywright testへ昇格できる。

## 13. Wave 8 Release Acceptance

### 13.1 対象要求

QA-VIS、QA-RTE、QA-AI、QA-DBG、QA-E2E、全NFR。

### 13.2 自動検証

- Main typecheck。
- MCP typecheck。
- Unit test。
- Integration test。
- Production build。
- Playwright E2E。
- Screenshot regression。
- Broken local link check。
- Tracked fixture mutation check。

### 13.3 実ブラウザーMission

#### Mission A Manual Placement

Symbolをdrag、cancel、drop、Undo、Redoし、対象以外が動かないことを確認する。

#### Mission B Routing Readability

4 micro-benchをrerouteし、lead、clearance、lane、Junctionを確認する。

#### Mission C CDC

SynchronizerとICG modeを切り替え、意味portと見た目を確認する。

#### Mission D Hierarchy

Back、Forward、Parent、Focus、selectionを切り替え、三状態を確認する。

#### Mission E RibbonとPanel

全tab、narrow viewport、Panel切替、tooltip、keyboardを確認する。

#### Mission F Multi-select

Align、Distribute、fixed Symbol混在、Module match-sizeを確認する。

#### Mission G AI

Draft、Preview、Discard、Commit、Conflict、Undoを確認する。

#### Mission H Free Exploration

AI testerが自由操作し、screenshotとGeometryから問題候補を記録する。

### 13.4 Release Gate

- Confirmed要求がImplementedかつVerifiedである。
- 視覚対象がVisually Approvedである。
- 4 micro-benchと3代表projectがapprovedである。
- P0またはP1のConfirmed issueが残っていない。
- READMEとstatus manifestが一致する。
- clean checkoutからsetup、start、test、buildを再現できる。

## 14. PR分割案

| PR | 内容 | 主な要求ID | 依存 |
|---|---|---|---|
| PR-A1 | Requirement、Golden、fixture manifest | QA-VIS、QA-RTE | なし |
| PR-A2 | Playwright installとsmoke | QA-E2E | PR-A1 |
| PR-B1 | GeometryScene typeとcompiler | SYM-007、RTE-001 | PR-A1 |
| PR-B2 | Mandatory Symbol geometry | SYM-001から007 | PR-B1 |
| PR-B3 | Renderer、Hit Test、Selection migration | QA-DBG | PR-B1、B2 |
| PR-C1 | Module port v2とRoutingPolicy | RTE-002から006、015 | PR-B1 |
| PR-C2 | Lane、spacing、false connection | RTE-008から013 | PR-C1 |
| PR-C3 | Fan-out、Junction、diagnostics | RTE-011、014、016 | PR-C2 |
| PR-D1 | Initial Symbol Golden | QA-VIS | PR-B3 |
| PR-D2 | Routing screen Golden | QA-RTE | PR-C3、D1 |
| PR-E1 | Placement ownershipとdrag preview | LAY-001、OPS-DRG | PR-B3 |
| PR-E2 | Unified historyとreroute Undo | OPS-HIS | PR-E1、C3 |
| PR-E3 | Manual Junction | LAY-004 | PR-E2 |
| PR-F1 | Editor CommandとRibbon Home、Insert | GUI-RBN | PR-E2 |
| PR-F2 | Ribbon Arrange、View、Verify | GUI-RBN、GUI-QLT | PR-F1、C3 |
| PR-F3 | Ribbon Style、AI shell | STY、AI-GUI | PR-F1 |
| PR-F4 | Hierarchy三状態とresponsive UI | GUI-HIE、GUI-PNL | PR-F1 |
| PR-G1 | Welcome、Recent、新規v2 Project | PRJ | PR-F1 |
| PR-G2 | Style round trip E2E | STY | PR-F3、G1 |
| PR-H1 | AI tab MCP adapterとdiff | AI-MCP、AI-GUI | PR-F3 |
| PR-H2 | Conflict、History、AI Explorer | AI-GUI、QA-AI | PR-H1、E2 |
| PR-I1 | Full visual、E2E、release docs | 全QA | 全PR |

PR番号は既存commitの `PR-3`、`PR-7` と衝突するため、実際のbranchやissueでは別prefixを付ける。

## 15. 優先順位

### P0

- Geometry ownership。
- Router production closure。
- Goldenとvisual acceptance。
- Reproducible E2E。

これらが未完了の間は、Symbol追加と新しいlayout algorithmを増やさない。

### P1

- Unified history。
- Manual Junction。
- Ribbon全tab。
- Hierarchy三状態。
- WelcomeとProject workflow。
- AI GUI integration。

### P2

- `overflow: reflow`。
- Print preview。
- 高度なCSS designer。
- Streamable HTTP、Auth、REST fallback。
- RTLと仕様書integration adapter。

P2機能はproduction UIへ無効buttonを出さず、実装開始まで非表示にする。

## 16. リスクと対策

| リスク | 発生機構 | 対策 |
|---|---|---|
| Geometryの二重管理が残る | 移行中に旧LayoutNode参照を残す | architecture testとrestricted import |
| Router変更で既存図が崩れる | 全Symbolを同時移行する | 4 micro-benchから段階移行 |
| Goldenが現在出力の追認になる | renderer出力を自動承認する | reviewerとapproval dateを必須化 |
| GUIが横にあふれる | commandを全て常時表示する | group overflowと二行小アイコン |
| AIが無確認で変更する | responseをdocumentへ直結する | draft、preview、explicit commit |
| Undo結果が変わる | Undo時にRouterを再実行する | exact layout and route snapshot |
| E2Eがfixtureを汚染する | tracked projectを直接保存する | temp copyとgit status check |
| 並列Workerが競合する | shared fileを同時編集する | helper分離、Leadによる共有file統合 |
| 完了文書が先行する | test数や自己申告で完了扱いする | 三状態statusとCI source |

## 17. 完成の定義

各要求は次を満たして初めてDoneとする。

1. 要求IDに対応するproduction実装がある。
2. unitまたはintegration testがある。
3. GUI要求には実Pointer E2Eがある。
4. 視覚要求にはapproved Goldenがある。
5. Error、fallback、constraint緩和が診断可能である。
6. v1、v2互換性を確認している。
7. mainとMCPのtypecheck、full regression、buildが成功する。
8. テスト実行後のworking treeがcleanである。
9. READMEとstatus manifestが実態と一致する。

Wave 1から3のGateを通るまでは、内部アーキテクチャが改善されても「GUI品質完了」と報告しない。

Wave 5から7のGateを通るまでは、tabやbuttonの外形が存在しても「機能実装済み」と報告しない。
