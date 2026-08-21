# 半導体用2D CAD Web 製品要求仕様

作成日: 2026-08-20  
会話ソース: [ChatGPT会話「半導体用2D CAD web」](chatgpt-conversation://6a832664-3e08-83ee-aef0-207d7b4c2dbf)  
会話ID: `6a832664-3e08-83ee-aef0-207d7b4c2dbf`  
実装確認基準: `a8d80ca`  
関連文書: [不足機能の実装仕様](GAP_CLOSURE_IMPLEMENTATION_SPEC.md)、[仕様と実装の差分レビュー](SPEC_IMPLEMENTATION_GAP_REVIEW.md)

## 1. 文書の役割

本書は、ChatGPTとの会話で繰り返し示された要求を、製品機能、操作性、GUI品質、受入れ条件へ整理する。

低水準の型定義、Router定数、移行手順は[不足機能の実装仕様](GAP_CLOSURE_IMPLEMENTATION_SPEC.md)を参照する。

会話中の提案は、すべて確定要求として扱うわけではない。

利用者が明示的に要求した内容、後続発言で承認または再要求した内容、製品として成立させるために必要な設計判断を区別する。

| 区分 | 意味 |
|---|---|
| Confirmed | 利用者が明示的に要求したか、後続発言で繰り返し確認した内容 |
| Derived | Confirmed要求を成立させるために必要な設計上の帰結 |
| Proposed | 会話内で提案されたが、製品要件として再承認が必要な内容 |

同じ対象について会話内で要求が変わった場合は、新しい発言を優先する。

## 2. 製品の目的

本製品は、半導体仕様書へ掲載する回路図、ブロック図、CDC図、概念図を、一つの意味モデルから編集、保存、検証、出力するWeb CADである。

対象図は、単なるSVG画像ではなく、Module、Symbol、Port、Net、Clock Domain、Junction、Styleを識別できる構造化文書とする。

利用者はGUIで図を編集し、Claude、CodexなどのMCPクライアントも同じStable IDと意味モデルを使って安全に変更する。

完成品質は「JSONとして正しい」だけでは判定しない。

半導体設計者が接続関係を誤読せず、手動配置が予想どおり動き、図面全体が仕様書として整っていることまでを判定対象とする。

## 3. 想定利用者

- 半導体の仕様書を作成する論理設計者。
- RTL、CDC、クロック、リセット構成をレビューする設計者。
- 構造化された回路図を生成または修正するMCPクライアント。
- 記号、配線、レイアウト、GUIの回帰を確認する開発者。

操作設計は、汎用ドローソフトの自由度より、回路図の意味保持と誤接続防止を優先する。

## 4. 製品原則

### 4.1 意味を保持する

Port名、方向、role、bit width、Net endpoint、Clock Domainは、表示モードや配置変更で変化させない。

compact表示やcollapsed表示は、意味モデルを削除せず表示量だけを減らす。

### 4.2 手動配置を尊重する

利用者がドラッグして確定した位置は、再描画、再配線、Panel切替、選択変更では動かさない。

Symbol位置を変えるAuto Layoutは、利用者が明示的に実行した場合に限る。

### 4.3 誤読を防ぐ

論理的に未接続の線が、別のPortやSymbolへ接続して見える配置を不合格とする。

配線距離の短さより、接続先の追いやすさ、port approachの分離、crossingとjunctionの区別を優先する。

### 4.4 操作場所を予測できるようにする

上部はPowerPoint型Ribbon、右側は目的別タブとし、同じ操作を複数の場所へ重複配置しない。

属性編集はInspector、複数選択へのcommandはRibbon、階層移動はHierarchy Panelへ置く。

### 4.5 人の承認を品質ゲートにする

単体テスト、型検査、SVGバイト比較だけで、記号や配線の見た目を完成扱いにしない。

Golden画像、実ブラウザー、画面単位の目視確認を独立した受入れゲートにする。

## 5. 主要利用フロー

### 5.1 プロジェクトを開く

1. 利用者はwelcome画面またはRibbonからプロジェクトフォルダ、project JSON、circuit JSONを開く。
2. アプリはv1またはv2を判定し、参照ファイルを読み込む。
3. autosaveがある場合は、復元するか破棄するかを利用者へ確認する。
4. 通常画面ではSample selectorを表示しない。
5. Sampleはdevelopment buildまたは明示的な「サンプルを開く」操作から利用する。

### 5.2 図を編集する

1. 利用者はInsert Ribbonから記号を選ぶ。
2. 頻出記号は最初から小さいアイコンで表示し、全記号は「その他」から検索する。
3. 記号をCanvasへ置き、選択、移動、複数選択、整列を行う。
4. 標準回路記号は移動できるが、自由resizeできない。
5. 配線を整理する場合は「再配線」を実行する。
6. 全体配置を変更する場合だけ「自動レイアウト」を実行する。

### 5.3 階層を移動する

1. 利用者はHierarchy Panelでcurrent hierarchyを確認する。
2. 選択中entityとcurrent hierarchyは別の表示状態を持つ。
3. Focusを実行すると、指定した階層だけをtree rootとして表示する。
4. Back、Forward、Parent、Focus解除はHierarchy Panel内で操作する。
5. Focusはview stateであり、document dirtyとUndo履歴へ影響しない。

### 5.4 AIへ変更を依頼する

1. 利用者はAIタブで対象scopeと要求を入力する。
2. MCPクライアントはqueryまたはelement mapからStable IDを特定する。
3. 変更はdraftとして作成し、文書へ即時反映しない。
4. 利用者は構造化diff、Problems、beforeとafter renderを確認する。
5. Commit後に一つのUndo単位として履歴へ追加する。
6. revision競合がある場合は、解決するまでCommitしない。

### 5.5 図面品質を確認する

1. Catalogで記号単体の見た目とport anchorを確認する。
2. Routing micro-benchで最小回路の配線を確認する。
3. 代表projectで画面全体の縮尺、読み順、label、panelを確認する。
4. Golden statusがapprovedになった対象だけを完成扱いにする。

## 6. 機能要求

### 6.1 プロジェクトと永続化

#### PRJ-001 Project中心の起動

要求区分: Confirmed

起動時にdebug用Sampleを自動選択せず、ProjectまたはJSONを開く入口を表示する。

#### PRJ-002 v1とv2の互換読込み

要求区分: Confirmed

既存v1文書と、`project.json` から複数ファイルを参照するv2文書を開けるようにする。

#### PRJ-003 保存先の意味を分ける

要求区分: Derived

「開く」「保存」「JSON編集」「CSS編集」「SVG出力」は別commandとして表示する。

#### PRJ-004 autosave recovery

要求区分: Derived

autosaveを通常Projectと混同せず、復元、破棄、別Projectを開くという選択肢を提示する。

#### PRJ-005 開発用Sampleの維持

要求区分: Confirmed

Sample dataとCI fixtureは削除せず、production UIからだけ外す。

#### PRJ-006 起動コマンド

要求区分: Confirmed

Windowsでは `npm start` で開発サーバーを起動できるようにする。

5173を同一projectのViteが使用している場合だけ停止し、別processならPIDとcommand lineを表示して終了する。

### 6.2 Symbolと図面要素

#### SYM-001 標準Symbol library

要求区分: Confirmed

MUX、DFF、DFFE、Latch、Synchronizer、ICG、Logic gate、Comparator、Adder、Logic Cloud、FIFO、Async FIFO、SRAM、ROM、Gray converter、Edge detector、Module、I/Oを提供する。

#### SYM-002 固定サイズ

要求区分: Confirmed

標準回路記号はLibraryが決めた自然サイズを使い、利用者の自由resizeを禁止する。

Module、Region、Legend、Text、Calloutなどのcontainerまたはannotationはresizeできる。

#### SYM-003 内容に基づく自然サイズ

要求区分: Confirmed

Logic Cloudのport数やICGのdisplay modeなど、意味propertyに応じた自然サイズ変更は自由resizeと区別する。

#### SYM-004 QN variant

要求区分: Confirmed

標準DFFではQNを表示せず、反転出力が必要なvariantだけで表示する。

#### SYM-005 bit width表記

要求区分: Confirmed

registerのbit widthは `×32` ではなく `32bit` のように表示する。

#### SYM-006 Logic Cloud port数

要求区分: Confirmed

Logic Cloudはinputとoutputを固定本数にせず、0からN本を扱う。

inputは左、outputは右に配置し、port数に応じて高さを段階的に増やす。

#### SYM-007 Symbol Definitionの共通利用

要求区分: Confirmed

Canvas、Catalog、Ribbon preview、Exportは同じSymbol DefinitionとGeometryを使う。

Catalog専用またはRibbon専用の別SVGを持たない。

### 6.3 ICG

#### ICG-001 表示モード

要求区分: Confirmed

ICGはcompact、standard、detailedを持ち、既定値をstandardとする。

#### ICG-002 semantic portの維持

要求区分: Confirmed

全モードでCLK、EN、TESTEN、GCLKのname、direction、roleを維持する。

compactでTESTENを省略表示しても、`testEnable: true` の意味portは保持する。

#### ICG-003 表示内容

要求区分: Confirmed

compactは外枠、ICG名、最小限のport labelだけを表示する。

standardはLatchとCLK gatingの関係を簡略表示する。

detailedはOR、Latch、low-active表現、AND、内部配線を表示する。

#### ICG-004 内部stub

要求区分: Confirmed

compactとstandardでは、portから内部へ長い水平stubを描かない。

外部接続は外枠anchorで表現する。

### 6.4 CDC

#### CDC-001 Synchronizer表示

要求区分: Confirmed

2FF、3FF、将来のN-stage Synchronizerは共通実装を使う。

内部FF間はDからQへのdata pathを表示し、段間矢印は必須としない。

#### CDC-002 CLK表現

要求区分: Confirmed

通常SynchronizerのCLKは左側外部portだけを表示し、FF下部の共通CLK trunk、vertical stub、junction dotを表示しない。

FF内部のclock triangleは残してよい。

#### CDC-003 Pulse Synchronizer

要求区分: Derived

Pulse Synchronizerはsourceとdestinationの二つのclock domainを持つため、通常Synchronizerと同じ省略規則を機械適用しない。

### 6.5 LayoutとJunction

#### LAY-001 Manual placement

要求区分: Confirmed

drag後のxとyを確定位置とし、再描画や再配線で変更しない。

未接続Symbolは完全な自由配置を許可する。

#### LAY-002 Placement ownership

要求区分: Derived

配置状態はautoとmanualを区別する。

一度dragされたentityは、明示的なAuto Layoutまでmanualとして扱う。

#### LAY-003 RerouteとAuto Layoutの分離

要求区分: Confirmed

再配線はnet routeだけを変更し、Symbol、Module、viewportを変更しない。

Auto Layoutは利用者が明示実行した場合だけSymbol位置を変更できる。

#### LAY-004 Manual Junction

要求区分: Confirmed

JunctionはStable IDを持ち、利用者が追加、移動、削除できる。

再配線後もmanual positionを保持する。

crossingをJunctionへ自動変換しない。

#### LAY-005 One-shot command

要求区分: Derived

Align、Distribute、Match Sizeは一回のcommandとして適用し、永続constraintへ暗黙変換しない。

### 6.6 Style

#### STY-001 JSONとCSSの分離

要求区分: Confirmed

意味モデル、layout、styleを分離し、v2では `diagram.css` を正式なstyle sourceとして扱う。

#### STY-002 Style Inspector

要求区分: Confirmed

GUIの構造化style編集とCSS editorは、同じparser、cascade、mutation、serializerを使う。

#### STY-003 双方向同期

要求区分: Confirmed

Style Inspectorの変更はCSS editorへ反映し、CSS editorの適用結果はCanvasとStyle Inspectorへ反映する。

#### STY-004 エラー表示

要求区分: Confirmed

CSS構文エラーはエディタ位置とProblemsへ表示し、無言で無視しない。

## 7. 操作性要求

### 7.1 選択

#### OPS-SEL-001 click後の選択保持

要求区分: Confirmed

Symbolをclickし、mouse buttonを離しても選択を維持する。

#### OPS-SEL-002 drag後の選択保持

要求区分: Confirmed

dragしてdropした後も、selection outlineとInspector内容を維持する。

#### OPS-SEL-003 選択解除

要求区分: Confirmed

空白Canvas clickでselectionを解除する。

Ctrl+clickは選択をtoggleする。

Escapeはinteraction cancelとselection clearを別commandとして扱う。

### 7.2 Drag

#### OPS-DRG-001 操作対象だけを動かす

要求区分: Confirmed

drag中は掴んでいるSymbolだけをpreview移動する。

他のSymbol、Module、label、viewportを動かさない。

#### OPS-DRG-002 接続endpointの追従

要求区分: Confirmed

drag対象へ直接接続するnetは、port endpointだけをpreview anchorへ追従させる。

drag中にglobal rerouteとAuto Layoutを実行しない。

#### OPS-DRG-003 drop後の更新

要求区分: Confirmed

drop時はmanual positionをcommitする。

既定では既存routeを維持し、必要な場合だけ軽量endpoint追従を確定する。

正式なroute cleanupは「再配線」で実行する。

#### OPS-DRG-004 Viewport固定

要求区分: Confirmed

drag開始から終了までzoom、pan、fit状態を変更しない。

#### OPS-DRG-005 Module bounds固定

要求区分: Confirmed

drag中と通常drop後にModuleを自動resizeしない。

childが外へ出た場合はwarningまたは明示的な「内容に合わせる」を使う。

### 7.3 Resize

#### OPS-RSZ-001 fixed symbol handle

要求区分: Confirmed

固定サイズSymbolを選択してもresize handleを表示しない。

corner付近のpointerdownはresize modeへ入らない。

#### OPS-RSZ-002 Inspector

要求区分: Confirmed

固定サイズSymbolのwidth、height、aspect ratioを編集不可にする。

#### OPS-RSZ-003 Match Size

要求区分: Confirmed

複数選択に固定Symbolが含まれる場合、幅揃え、高さ揃え、サイズ揃えを無効にする。

AlignとDistributeは許可する。

### 7.4 UndoとRedo

#### OPS-HIS-001 command単位

要求区分: Confirmed

一回のdrag、align、distribute、style変更、AI commit、rerouteをそれぞれ一つのUndo単位とする。

#### OPS-HIS-002 exact restore

要求区分: Derived

Undo時に再計算して似た状態を作るのではなく、確定したdocumentとlayout状態を復元する。

## 8. Routing要求

### 8.1 接続点

#### RTE-001 Port anchor

要求区分: Confirmed

Renderer、Router、Drag Preview、Element Mapは同じport anchorを使う。

接続線の終端を見た目境界から独自推定しない。

#### RTE-002 Port normal

要求区分: Confirmed

各portはleft、right、top、bottomの出射方向を持つ。

最初の一定距離はnormal方向へ直進する。

#### RTE-003 Minimum lead

要求区分: Confirmed

port直後に90度屈曲しないよう、16pxから20px相当のminimum leadを確保する。

最終値は低水準実装仕様のRoutingPolicyへ集約する。

### 8.2 障害物と余白

#### RTE-004 Symbol keepout

要求区分: Confirmed

配線は接続先以外のSymbol外形から十分なclearanceを取る。

#### RTE-005 Foreign port clearance

要求区分: Confirmed

無関係なport stubと一直線または近接する経路を避ける。

#### RTE-006 Module boundary

要求区分: Confirmed

Module境界を長距離なぞるrouteを避ける。

boundary port label、枠線、netを重ねない。

### 8.3 経路品質

#### RTE-007 Bend優先

要求区分: Confirmed

衝突しない候補の中で、0 bend、1 bend、2 bendsの順に優先する。

一般探索後にもsimplificationを実行する。

#### RTE-008 False connection avoidance

要求区分: Confirmed

未接続netがSymbol境界、port stub、別port approachへ接続して見える経路を避ける。

#### RTE-009 DとCLKの分離

要求区分: Confirmed

FF直前ではDとCLKの最終進入laneを分ける。

Dはdata帯、CLKは下側のclock帯として追えるようにする。

#### RTE-010 Clock lane

要求区分: Confirmed

clock netはLogic Cloudなど無関係なSymbolの直下または直上を近接通過しない。

#### RTE-011 Fan-out

要求区分: Confirmed

複数sinkへのnetはmain trunkとbranchとして描き、branch開始点をsink位置へ合わせる。

#### RTE-012 Parallel spacing

要求区分: Confirmed

異なるnetの平行segmentを重ねず、識別可能な間隔を取る。

#### RTE-013 Dataとcarry

要求区分: Confirmed

adder chainではdata pathとcarry chainのlaneを分け、carryを短い連続線として追えるようにする。

#### RTE-014 CrossingとJunction

要求区分: Confirmed

crossingはmarkerなし、明示Junctionはmarkerありとする。

### 8.4 Router適用範囲

#### RTE-015 Module portを含むv2

要求区分: Derived

Module boundary portをv1へ固定せず、解決済みの電気端子へRouter v2制約を適用する。

#### RTE-016 適用率

要求区分: Derived

Router v2の存在ではなく、production branchの適用率を診断する。

代表projectではeligible branchの90%以上を目標とする。

## 9. GUI要求

### 9.1 Ribbon

#### GUI-RBN-001 二段構成

要求区分: Confirmed

上段をtab列、下段を選択tabのcommand groupとする。

tabはホーム、挿入、配置、表示、検証、スタイル、AIを基本とする。

#### GUI-RBN-002 group

要求区分: Confirmed

commandをツール、編集、整列、配線、ファイルなどのgroupへ分ける。

group境界とlabelを表示する。

#### GUI-RBN-003 二行小アイコン

要求区分: Confirmed

整列commandと頻出Symbolは、小さいアイコンを二行で表示する。

#### GUI-RBN-004 初期表示とdropdown

要求区分: Confirmed

頻出Symbolをdropdownの中だけに入れず、最初から並べる。

全variantは「その他」またはgroup dropdownから検索できるようにする。

#### GUI-RBN-005 固定位置

要求区分: Confirmed

選択数によりボタン自体を追加または削除せず、enabled状態だけを変える。

#### GUI-RBN-006 dead control

要求区分: Derived

未実装tab、説明不能なdisabled button、将来用の空buttonをproduction UIへ表示しない。

### 9.2 右Panel

#### GUI-PNL-001 Tab構成

要求区分: Confirmed

右PanelはHierarchy、Inspector、CDC、Problemsのtabを持つ。

選択tabの本文だけを表示する。

#### GUI-PNL-002 外形固定

要求区分: Confirmed

tab切替、selection変更、Inspector内容量によってPanel幅とCanvas領域を変えない。

本文が長い場合はtab本文だけをscrollする。

#### GUI-PNL-003 Inspector常設

要求区分: Confirmed

未選択時もInspector tabを維持し、「選択されていません」と表示する。

selectionによってPanelをmountまたはunmountしない。

### 9.3 Hierarchy

#### GUI-HIE-001 三状態

要求区分: Confirmed

current hierarchy、selected entity、focus rootを別stateとして扱う。

#### GUI-HIE-002 視覚表現

要求区分: Confirmed

current hierarchyは強い背景またはleft accentで示し、selectionとは別の色またはmarkerを使う。

#### GUI-HIE-003 Navigation

要求区分: Confirmed

Back、Forward、Parent、Focus、Focus解除をHierarchy headerへ置く。

#### GUI-HIE-004 Currentの可視性

要求区分: Confirmed

current rowがscroll範囲外へ出た場合は、見える位置へ移動する。

Focus中もcurrent hierarchyへの手掛かりを失わない。

#### GUI-HIE-005 Instance path

要求区分: Derived

同じModule Definitionが複数instance化されるため、current hierarchyはModule名ではなくinstance pathまたはnavigation node IDで保持する。

### 9.4 GUI品質

#### GUI-QLT-001 Layout stability

要求区分: Confirmed

selection、Panel tab、Inspector内容、Ribbon enabled状態の変化でCanvasをずらさない。

#### GUI-QLT-002 Responsive Ribbon

要求区分: Confirmed

横幅が足りない場合はgroupをoverflow menuへ移し、ボタンを途中で切らない。

#### GUI-QLT-003 Tooltip

要求区分: Confirmed

アイコン中心のcommandには日本語tooltipと無効理由を表示する。

#### GUI-QLT-004 表示密度

要求区分: Derived

大きなcommandはopen、save、reroute、auto layoutなどに限定し、反復commandは小アイコンへまとめる。

#### GUI-QLT-005 Accessibility

要求区分: Derived

Button、tab、inputへaria label、keyboard focus、selected状態を与える。

High Contrastでcurrent、selection、warningを色だけに依存せず区別する。

## 10. AI連携要求

### 10.1 MCP編集

#### AI-MCP-001 Draft

要求区分: Confirmed

AI変更はdraftとして作成し、commit前にdiskへ書かない。

#### AI-MCP-002 Structured preview

要求区分: Confirmed

property path、before、after、affected files、Problems差分、beforeとafter renderを返す。

#### AI-MCP-003 Atomic commit

要求区分: Confirmed

複数ファイル変更は原子的にcommitし、途中失敗時は全ファイルを元へ戻す。

#### AI-MCP-004 Revision conflict

要求区分: Confirmed

draft作成後の外部変更を検出し、silent overwriteを行わない。

#### AI-MCP-005 Element map

要求区分: Confirmed

render結果のentity、port、net segment、junctionをStable IDへ対応付ける。

### 10.2 AI GUI

#### AI-GUI-001 AI tab

要求区分: Confirmed

AI tabはprompt、scope、draft diff、Problems、beforeとafter、Commit、Discard、Conflictを表示する。

#### AI-GUI-002 Explicit commit

要求区分: Confirmed

AI応答を受け取っただけでdocumentを変更しない。

#### AI-GUI-003 Caption fallback

要求区分: Confirmed

画像認識できないMCPクライアント向けに、決定論的captionとelement mapを提供する。

画像内容の認識自体はvision-capable callerの責務とする。

## 11. 品質保証要求

### 11.1 Golden Symbol

#### QA-VIS-001 Symbol Gallery

要求区分: Confirmed

Catalogに主要Symbolを配線なしで並べ、normal、selected、port anchor状態を確認できるようにする。

#### QA-VIS-002 Human approval

要求区分: Confirmed

Goldenにはapproved status、reviewer、date、spec versionを記録する。

AIが生成した形を、人の確認なしでGoldenへ登録しない。

#### QA-VIS-003 初期対象

要求区分: Confirmed

MUX、DFF、DFFE、2FFと3FF Synchronizer、ICG、Logic gate、Comparator、Adder、Logic Cloud、FIFO、Async FIFO、SRAM、ROM、Gray converter、Edge detectorを順次承認する。

### 11.2 Routing micro-bench

#### QA-RTE-001 最小4回路

要求区分: Confirmed

次の4回路を固定fixtureにする。

1. InputからMUX、DFF、Outputへつなぎ、SELとCLKを別入力にする。
2. 一つのsourceから二つ以上のDFFへfan-outする。
3. Module PortからLogic、DFF、Module Portへつなぐ。
4. 2FF Synchronizerを使う。

#### QA-RTE-002 代表projectへ戻る条件

要求区分: Confirmed

4回路で配線品質を承認してから `soc_top`、`logic_arithmetic_demo`、`cdc_async_demo` を確認する。

### 11.3 AI GUI Explorer

#### QA-AI-001 Mission型操作

要求区分: Confirmed

AI testerへ、Manual Placement、Routing Readability、CDC、Hierarchy、Ribbon、Multi-select、Undo、Free Explorationのmissionを与える。

#### QA-AI-002 Evidence

要求区分: Confirmed

問題候補はscreenshot、geometry evidence、再現手順を持つ。

別の実行主体が再現した問題だけをConfirmedへ進める。

#### QA-AI-003 Regression

要求区分: Confirmed

Confirmed issueをPlaywright regressionへ昇格する。

### 11.4 Debug API

#### QA-DBG-001 Read-only API

要求区分: Confirmed

development buildで `window.__CAD_DEBUG__` を公開する。

最低限、scene、symbol geometry、port geometry、net route、routing diagnostics、selection、viewport、module boundsを読めるようにする。

#### QA-DBG-002 Canonical coordinate

要求区分: Confirmed

debug API、element map、sceneの比較座標をdocument coordinateへ統一する。

SVGはCTMを逆変換して比較する。

### 11.5 E2E

#### QA-E2E-001 Real pointer

要求区分: Confirmed

selection、drag、drop、resize拒否、tab、Undo、rerouteを実Pointer操作で検証する。

stateを直接書き換えるテストで代用しない。

#### QA-E2E-002 Artifact

要求区分: Confirmed

失敗時にscreenshot、video、trace、console errorを保存する。

#### QA-E2E-003 Fixture integrity

要求区分: Confirmed

テスト前後のworking treeを比較し、tracked fixtureを書き換えた場合は失敗とする。

## 12. 非機能要求

### NFR-001 決定論

同じdocument、layout、style、routing policyから同じGeometrySceneとrouteを生成する。

### NFR-002 性能

drag中は対象symbolと接続endpointのpreviewに処理を限定し、全体layoutを実行しない。

大規模図ではspatial indexを使い、全symbolとの総当たり判定を避ける。

### NFR-003 互換性

未知propertyと将来schema fieldをround tripで失わない。

v1文書の読込みを維持し、v2へ暗黙で破壊変換しない。

### NFR-004 診断可能性

fallback、constraint緩和、未知port、orphan Junction、固定Symbolへのsize overrideをProblemsまたはdebug diagnosticsへ出す。

### NFR-005 セキュリティ

MCP draftは指定Projectの範囲外へ書き込まない。

AI commitは利用者の明示操作とrevision検査を必要とする。

## 13. GUI品質の受入れ基準

GUIの完成度は、次の画面状態を並べて評価する。

| 状態 | 確認内容 |
|---|---|
| 未選択 | Inspector tabが残り、Canvas幅が変わらない |
| Symbol選択 | outline、Inspector、Ribbon enableが同期する |
| 複数選択 | Align、Distribute、Match Sizeの可否が仕様どおりになる |
| Drag中 | 対象以外、Module、viewportが動かない |
| Drop後 | selectionとInspectorが残る |
| Panel切替 | Canvas位置、zoom、panが変わらない |
| Narrow window | Ribbon buttonが切れず、overflowへ移る |
| Hierarchy Focus | current、selected、focusを区別できる |
| Problems選択 | 対象entityへ移動し、問題箇所を特定できる |
| AI Preview | before、after、diff、Commit、Discardが一画面で追える |

## 14. 現在の実装状態

`a8d80ca` では、会話要求のうち次が実装済みである。

- clickとdrop後のselection保持。
- CanvasのModule限定resize handle。
- 固定サイズcapabilityのCanvas、Inspector、Ribbon、MCPへの適用。
- Insert Ribbonの頻出Symbol表示。
- 未実装のRibbon tabとcommandをproduction UIから隠す処理。
- DFF、Synchronizer、Logic Cloud、ICGのVQ-2修正。
- ICGのcompact、standard、detailedの異なる描画。
- 右Panelのtab構成。
- MCPのdraft、preview、commit、conflict、multi-file transaction、render、element map。

次は存在するが、完成条件を満たしていない。

- RenderSceneとGeometryのproduction共通化。
- Module boundary portを含むRouter v2適用。
- Golden Symbolの承認管理と画面差分。
- Ribbonの配置、表示、検証、スタイル、AI tabのproduction実装。
- Insertの「その他」検索パレット。
- welcome画面とSample自動読込みの除去。
- 再配線Undoとmanual Junction GUI。
- Playwrightの再現可能な実行環境。

## 15. 会話ログ追跡表

| Source ID | Conversation turn | 主な要求 | 対応する要求ID |
|---|---|---|---|
| LOG-01 | `37b6880a-3649-419f-9b72-2bdd75e29179` | Manual placement、drag後に飛ばさない | LAY-001、OPS-DRG-003 |
| LOG-02 | `953d5f4b-e668-4f65-a397-8942f733a8aa` | 再配線button、viewportとModule固定 | LAY-003、OPS-DRG-004、OPS-DRG-005 |
| LOG-03 | `cd6ce37c-b165-4ccf-bb70-47b9dbd0d254` | pointerup後のselection保持 | OPS-SEL-001から003 |
| LOG-04 | `ba262b4a-0fa3-44d5-ba05-0e2733a889cd` | 標準Symbol resize禁止 | SYM-002、OPS-RSZ-001から003 |
| LOG-05 | `27e93394-b051-4b5e-a82f-ca9aec98c8be` | 右Panel tab化とlayout固定 | GUI-PNL-001から003 |
| LOG-06 | `24c9160c-ad8c-4031-aec2-face0ec81a19` | Hierarchy current、selection、focus | GUI-HIE-001から005 |
| LOG-07 | `8f92a870-8e8d-4a25-aec9-e55c7af30ba3` | PowerPoint型Ribbon | GUI-RBN-001、002 |
| LOG-08 | `dedcebe4-29f5-47f7-9fb5-002901b62574` ほか | 整列とSymbolを二行小アイコン表示 | GUI-RBN-003から005 |
| LOG-09 | `bfb434e6-2340-495f-b997-a7bc95a27587` | Sample selectorを外しJSON中心にする | PRJ-001、003、005 |
| LOG-10 | `2222b427-9afb-456b-8d7a-f787580b45c1` | MUX、Logic Cloud、port吸着、drag preview | SYM-006、SYM-007、RTE-001、OPS-DRG-001から003 |
| LOG-11 | `10e14f3d-d4fb-41a6-b02b-4eae4dbcfec1` | Synchronizer CLK内部配線省略 | CDC-001から003 |
| LOG-12 | `882abaf0-9faf-4fd0-94cb-080da5b16b6b` | ICG 3モード、既定standard | ICG-001から004 |
| LOG-13 | `4774b3e4-afa8-4eee-a899-1ba0ec95e497` | bend削減 | RTE-007 |
| LOG-14 | `e5aa173d-e128-4dc5-8d29-b8703ae3db1a` | DとCLK、Logic Cloud付近の誤接続防止 | RTE-008から010 |
| LOG-15 | `779d5cbd-fe08-45df-97b1-65a49c5cc26f` | fan-out、parallel net、carry、boundary label | RTE-006、011から013 |
| LOG-16 | `c573e174-a060-4dd3-9b6e-5f613ee59383` | Geometryの単一Source of Truth | SYM-007、RTE-001 |
| LOG-17 | `56f3ff6a-def6-4464-81e1-a418b15f51e7` | Visual Quality Closure、Gallery、4 routing cases | QA-VIS-001から003、QA-RTE-001、002 |
| LOG-18 | `32b75011-c795-4605-9d1b-4a2953361819` | VQ-2 Symbol確定 | SYM-004から006、ICG-004、CDC-001 |
| LOG-19 | `254dae80-b8a9-4ad6-8919-3cd4f4fdff08` | AI GUI ExplorerとDebug API | QA-AI-001から003、QA-DBG-001 |
| LOG-20 | `929b88a7-7244-496a-b77a-f03a6f3b7a95` ほか | Geometry consistency、visual acceptance、document座標 | QA-DBG-002、QA-E2E-001 |
| LOG-21 | `5d901fef-5b52-46f2-8543-f069c3df66f7` | `npm start` と安全なport処理 | PRJ-006 |

## 16. 完成判定

製品要求の完成は、次の三状態を分けて判定する。

- **Implemented**：production code pathへ接続されている。
- **Verified**：単体、integration、E2Eがクリーン環境で成功する。
- **Visually Approved**：人がGoldenまたは代表画面を承認している。

GUIまたは図面表示を持つ要求は、三状態がすべて成立した時点で完成とする。

AIやMCPの内部処理など、画面を持たない要求ではVisually ApprovedをN/Aとする。
