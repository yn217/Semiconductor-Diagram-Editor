# 機能別JSONとCSSサンプル

各 `*.project.json` はv2 Projectで、回路JSON、配置JSON、Schematic Style Sheetを同時に読み込む。

| Sample | 回路JSONで確認する内容 | CSSで確認する内容 |
|---|---|---|
| `style-cascade` | Symbol type、variant、tag、Stable ID | global、type、tag、IDのカスケード |
| `routing-junctions` | fan-out、Waypoint、Junction、clock net | Module port、Symbol type、Junction径、signal visibility |
| `hierarchy` | expanded、collapsed、複数階層 | Module、Module label、Module port、reset visibility |
| `icg-modes` | compact、standard、detailed | type共通StyleとStable ID上書き |

アプリ起動後のWelcome画面で、対応するカードを選択する。

JSONまたはCSSを編集する場合は、プロジェクトフォルダとして `examples/feature-samples` の親を直接開くのではなく、確認対象を独立したフォルダへコピーして使用する。
