# Symbol Definition / Library 基盤

今回のSymbol機能は、回路上のInstanceと再利用可能なSymbol Definitionを分離する。

## 正本

Symbol DefinitionはJSONを正本とし、SVGはレンダリング結果とする。Definitionは次を持つ。

- `id`, `revision`, `name`, `category`, `tags`
- `defaultSize`
- `primitives`（rect、ellipse、polygon、polyline、path、text、group）
- Semantic Port（name、direction、role、width、position、orientation）
- Symbol内LayerとIcon設定

Portの`orientation`は接続方向・検査に利用するが、ロード時に座標を書き換える理由にはしない。

## Library Scope

`builtin`、`user`、`project`を独立管理する。Built-inはread-onlyとし、編集はDuplicate as Custom Symbolで行う。Default Overrideは新規配置にだけ適用し、既存InstanceのSymbol Revisionは変更しない。

## Editor基盤

`src/core/symbolLibrary/editorState.ts` はDefinitionの編集履歴を保持する。Geometry変更は明示的な編集Commandでのみ行い、Undo/RedoはDefinition単位で動作する。

UIのSymbol Editor、Primitive描画、Inspector、Test Placement、Ribbon Bindingはこの基盤の上に追加する。
