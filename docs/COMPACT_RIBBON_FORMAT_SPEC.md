# Compact Ribbon / Format UI 仕様

## 基本方針

- Ribbonは頻繁な操作を小さなアイコンと短いラベルで密度高く表示する。
- `ホーム / 挿入 / 表示 / シンボル / 検証` を基本タブとする。
- Text、Shape、Wire、Moduleの選択時はContext Tabを追加する。
- RibbonのFormat操作はAppearanceだけを変更し、位置・サイズ・Port・Wire経路・Bend・Module Frameを変更しない。
- GeometryはInspectorまたは明示的なGeometry Commandだけが変更する。

## 現在の実装

- Home Ribbonにcompact modeのレイアウトを追加。
- 選択対象1件時に `図形の書式`、`線の書式`、`Moduleの書式` のContext Tabを表示。
- `シンボル` TabにSymbol Definition/Libraryの入口を追加。
- Fill、Outline、Line Width、Dash、Layer LockのFormat項目を共通表示。
- Layer Lock表示をContext Format UIに明示。

## 今後の拡張

色パレット、RGB/HEX/HSL/Alpha入力、画像Fill、画像書式、実際のStyle Command接続は、既存のCSS/Style Mutation APIと統合して追加する。すべてのStyle Commandは対象LayerのLockを事前検査し、対象Geometryを変更しない。
