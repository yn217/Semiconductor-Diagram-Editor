# Semiconductor Diagram Web Editor — Implementation Package

半導体チップ仕様書向けの図を、回路JSONと描画設定JSONからブラウザ描画し、GUIで微調整してJSONへ保存するエディタの実装仕様一式です。

## Claudeへ渡す順序

1. `docs/IMPLEMENTATION_SPEC.md`
2. `docs/ACCEPTANCE_CHECKLIST.md`
3. `schemas/*.schema.json`
4. `examples/project.json` と参照先JSON
5. `mockup/index.html`
6. `icons/symbols.svg`

## モックアップ起動

静的ファイルなので、簡易HTTPサーバーで開けます。

```bash
cd mockup
python -m http.server 8080
```

ブラウザで `http://localhost:8080` を開いてください。

## JSONの責務

- `circuit.json`: Module、Symbol、Port、Net、Clock Domain、CDC属性
- `drawing-defaults.json`: 全体の色、サイズ、余白、配線、表示、操作設定
- `user-overrides.json`: ユーザーによる差分上書き
- `project.json`: 上記ファイルの参照と読込順序

## 主要方針

- 接続表記は `instanceName.portName`、Module境界は `$self.portName`
- Module DefinitionとModule Instanceを分離
- Module内にFF、論理、Memory、下位Moduleをネスト可能
- 配置結果ではなく制約をJSONの正本とする
- エラー箇所だけスキップし、可能な限り描画を継続
- SVGを第一級Renderer/Export形式とする
- `Subsystem`、`Generic Block`は実装しない

## SVG

- `icons/symbols.svg`: `<symbol>`をまとめたSprite
- `icons/svg/*.svg`: 個別ファイル（スクリプトで生成）
- `icons/catalog.html`: ブラウザ確認用一覧

## 参考画像

- `assets/gui-concept.png`: GUIコンセプト画像
- `assets/symbol-catalog-concept.png`: シンボル一覧コンセプト画像

SVGとHTMLを実装上の正本とし、PNGは画面構成・配色の参考として使用してください。
