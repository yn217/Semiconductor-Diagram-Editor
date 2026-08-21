# 完全手動・座標保存型CAD 方針

## 不変条件

1. `circuit.json` は回路の意味、`drawing.json` は描画Geometry、CSSは外観だけを管理する。
2. 保存済みGeometryはロード時に再配置・再サイズ・再配線しない。
3. ユーザーが明示的に操作していないObjectを変更しない。
4. DRCは診断だけを行い、自動修正しない。
5. Locked LayerまたはそのLocked Groupに属するObjectを変更しない。
6. 1操作の対象にLocked Objectが1つでも含まれる場合、操作全体を拒否する。

## モード

`drawing.json` に次を指定すると手動モードになる。

```json
{
  "layout": {
    "mode": "manual",
    "routing": { "mode": "manual" }
  }
}
```

手動モードでは、ELK配置、Module Frameの自動Fit、通常確定処理での自動再配線を実行しない。
既存ファイルとの互換性のため、指定のないファイルは従来の自動配置モードとして扱う。

## 描画データ

`DrawingJson` は `layers`、`moduleFrames`、`symbolPlacements`、`portPlacements`、`netRoutes` を保持できる。
配線は `netRoutes[].nodes` と `segments` のNode + Segment表現とし、bend/junction/endpointを明示する。

## Layer Lock

Layerの `locked` と `visible` は親Groupへ再帰的に適用する。編集APIは変更予定Objectを全て事前検査し、1つでも拒否対象があれば部分適用せずAtomicに拒否する。

## 残作業

既存の旧 `layoutConstraints` / `layoutNetOverrides` を新しい描画エンティティへ移行する変換処理、Layer Panel UI、Wire Node編集UI、全編集CommandへのLayer Policy適用は次段階で実装する。
