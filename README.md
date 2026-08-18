# Semiconductor Diagram Web Editor

半導体仕様書向けの図を、回路 JSON と描画設定 JSON からブラウザで描画し、
GUI で微調整して JSON へ保存するエディタ。

仕様は [docs/IMPLEMENTATION_SPEC.md](docs/IMPLEMENTATION_SPEC.md)、
受け入れ条件は [docs/ACCEPTANCE_CHECKLIST.md](docs/ACCEPTANCE_CHECKLIST.md)。
実装上の判断と仕様書からのずれは [docs/NOTES.md](docs/NOTES.md) に記録する。

## コマンド

```bash
npm run dev
```

```bash
npm run test
```

```bash
npm run typecheck
```

## 構成

```
src/core/        React 非依存。Worker と Vitest から素で使える
  schema/        JSON Schema 検証 + tolerant parser
  merge/         キー付きマージ・$delete・enabled
  document/      読込順序の適用とプロジェクト読み込み
  model/         Semantic Model・端点解決・階層検証・生成回路の展開
  symbols/       パラメトリック Symbol ライブラリ (measure/ports/render)
  layout/        配置エンジン・制約ソルバ・ELK 連携・表示モード・凡例
  routing/       直交配線と Junction
  checks/        信号グラフと CDC 検査
  issues/        Best-effort の Issue 収集基盤
  io/            保存・SVG 出力・rename・Autosave
src/render/      SvgNode → React 変換、SVG Renderer
src/interaction/ 入力プロファイル・viewBox 操作
src/state/       Zustand ストア + Undo 履歴
src/ui/          画面
assets/schemas/  同梱 JSON Schema
examples/        サンプルプロジェクト (テストのフィクスチャ兼用)
reference/       シンボルの見た目の参照 (描画には使わない)
tests/unit/      Vitest
```

## 画面

- `#/` … 回路図 Canvas、階層パネル、CDC、Problems、Status
- `#/catalog` … シンボル一覧 (仕様書 §6 の目視照合用)

## 設計の背骨

**JSON の正本は「配置結果」ではなく「制約」** (仕様書 §3.2)。
`computedLayout` は再生成可能なキャッシュに過ぎない。
したがって GUI 操作は解決済みモデルを直接書き換えず、override レイヤへの差分として
記録し、そこから再解決する。この一方向データフローを崩さないこと。

```
project.json ─┬─ circuit.json
              ├─ drawing-defaults.json
              └─ user-overrides.json
                      ↓  parse (tolerant) → validate
                      ↓  読込順序6段のマージ
              ResolvedDocument
                      ↓
              SemanticModel ──→ Issue[] ──→ Problems / Status
```

## 進捗

| | マイルストーン | 状態 |
|---|---|---|
| M1 | 雛形 + Schema/Parser/Merge | 完了 |
| M2 | パラメトリック Symbol ライブラリ | 完了 |
| M3 | Module/Port/Net/Junction 描画 | 完了 |
| M4 | Selection/Pan/Zoom/Undo | 完了 |
| M5 | Constraint/Auto Layout | 完了 |
| M6 | 階層ナビゲーション/expanded frame | 完了 |
| M7 | JSON エディタ round trip | 完了 |
| M8 | Best Effort / Problems パネル | 完了 |
| M9 | CDC Check | 完了 |
| M10 | Concept 図/配列/prefix network | 完了 |
