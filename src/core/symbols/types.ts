/**
 * Symbol ライブラリの契約 (仕様書 §6)。
 *
 * 本プロジェクトで最も重要なインターフェース。配線が成立するかどうかは
 * ここが `ports()` で返すアンカー座標に懸かっている。同梱 SVG スプライトは
 * ポート座標を持たないため描画には使わず、見た目の基準としてのみ参照する。
 *
 * 3点セットの役割:
 *   measure() … props からシンボルの自然サイズを決める
 *   ports()   … そのサイズにおけるポートアンカーをローカル座標で返す
 *   render()  … 副作用の無い SVG ノードツリーを返す
 *
 * `render()` はサイズとポートを引数で受け取る。自分で measure/ports を
 * 呼び直さないことで、3者が食い違う余地を無くしている。
 */

import type { Direction, PortRole, Side, Size, SymbolType } from '../model/types';

// ---------------------------------------------------------------- SVG ノード

/**
 * フレームワーク非依存の SVG ノード。React 描画にも文字列書き出し (SVG Export) にも
 * 同じツリーを使う。core を React から独立させるための中間表現。
 */
export interface SvgNode {
  tag: string;
  attrs?: Record<string, string | number | undefined>;
  children?: SvgNode[];
  /** テキストノードの中身。`tag: 'text'` などで使う。 */
  text?: string;
}

// ---------------------------------------------------------------- ポート

export interface PortAnchor {
  /** ポート名。Net の端点 `instanceName.portName` はこの名前と突き合わせる。 */
  name: string;
  direction: Direction;
  side: Side;
  /** シンボルローカル座標。接続点そのもの。 */
  at: { x: number; y: number };
  role?: PortRole;
  /** Low active を丸で示すか (仕様書 §6.6 の TESTEN など)。 */
  activeLevel?: 'high' | 'low';
  /** ビット幅。props から決まるものは各 def が埋める。 */
  width?: number | string;
  /** 表示ラベル。省略時は name を使う。 */
  label?: string;
  /** 図形上ラベルを描かない (MUX の 0/1 のように本体側で描く場合)。 */
  labelHidden?: boolean;
}

// ---------------------------------------------------------------- スタイル

/** DrawingJson.symbols から解決した描画スタイル。全 def が共有する。 */
export interface SymbolStyle {
  /** 既定/フォールバックの stroke。type 単位の上書きが無い場合はこれを使う。 */
  stroke: string;
  strokeWidth: number;
  fontFamily: string;
  fills: {
    default: string;
    sequential: string;
    logic: string;
    memory: string;
    cdc: string;
    mux: string;
    cloud: string;
    placeholder: string;
  };
  /**
   * type (fills と同じ category 分類) 単位の stroke 上書き。`symbol[type="ff"] { stroke: ... }`
   * のような SSS Rule は compile.ts でここへ畳み込まれる (Phase 11 §11.5/§11.11 で
   * 「stroke は全 symbol type 共通の1値にしかならない」という Schema/Runtime 不整合を
   * 発見し、fills と同じ per-category 構造へ揃えた)。上書きが無い category は `stroke`
   * (fallback) と同じ値になる — 単一 category しか描かない Symbol Def (ff/mux/memory/
   * logic-gates/logic-cloud) だけがこれを参照する。複数 category を1つの図形内で
   * 混在させる複合 Symbol (cdc/clock/arithmetic/structural/edge-detector) は、
   * 意図的に `stroke` (共通の輪郭色) のまま — 複合図形内で部分ごとに輪郭色を変える
   * ことは現状の Symbol Def 側の設計として想定していない (Deferred として明示)。
   */
  strokes: {
    default: string;
    sequential: string;
    logic: string;
    memory: string;
    cdc: string;
    mux: string;
    cloud: string;
    placeholder: string;
  };
  /** `strokes` と同じ理由・同じ category 分類の per-type stroke-width 上書き。 */
  strokeWidths: {
    default: number;
    sequential: number;
    logic: number;
    memory: number;
    cdc: number;
    mux: number;
    cloud: number;
    placeholder: number;
  };
  /** IEEE Distinctive Shape を使うか (仕様書 §6.1)。 */
  logicStandard: 'ieee-distinctive' | 'ieee-rectangular';
  /** ゲート内部の機能名表示。show:false でも縮小はするが自動非表示にはしない。 */
  internalLabel: { show: boolean; min: number; max: number };
  /** 既定寸法。 */
  gate: Size;
  ff: Size;
  mux: Size;
  memory: Size;
  /** ポートの標準間隔。 */
  portPitch: number;
}

// ---------------------------------------------------------------- props

/** JSON 由来なので型は緩い。各 def は `num()` `str()` `bool()` で読み出す。 */
export type SymbolProps = Record<string, unknown>;

/** render() が受け取る、measure/ports と整合済みの情報。 */
export interface RenderContext {
  size: Size;
  ports: readonly PortAnchor[];
  style: SymbolStyle;
}

// ---------------------------------------------------------------- 定義

export interface SymbolDef {
  type: SymbolType;
  /** 同一 type 内の識別子。type の既定を担うものは `'default'`。 */
  variant: string;
  /** カタログとインスペクタでの表示名。 */
  title: string;
  /** 仕様書のどの節に対応するか。カタログに出して照合しやすくする。 */
  specRef?: string;
  /**
   * 形状の承認バージョン (Symbol Shape Fidelity)。承認済み Path/Port anchor を
   * 変更するときはここを上げる。Canvas/Catalog/Export は同じ def を参照するため、
   * ここを更新すれば全画面へ一括反映される (画面ごとに別の SVG Path は持たない)。
   */
  specVersion?: string;
  measure(props: SymbolProps, style: SymbolStyle): Size;
  ports(props: SymbolProps, style: SymbolStyle): PortAnchor[];
  render(props: SymbolProps, style: SymbolStyle, ctx: RenderContext): SvgNode;
}

// ---------------------------------------------------------------- props 読み出し

export function num(props: SymbolProps, key: string, fallback: number): number {
  const v = props[key];
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

export function str(props: SymbolProps, key: string, fallback: string): string {
  const v = props[key];
  return typeof v === 'string' && v !== '' ? v : fallback;
}

export function bool(props: SymbolProps, key: string, fallback: boolean): boolean {
  const v = props[key];
  return typeof v === 'boolean' ? v : fallback;
}

/**
 * ビット幅。数値でなければ (`WIDTH-1:0` のようなパラメータ式) 文字列のまま返す。
 * 表示には使えるが寸法計算には使えないため、呼び出し側で分岐する。
 */
export function widthProp(props: SymbolProps, fallback: number | string = 1): number | string {
  const v = props['width'];
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v !== '') return v;
  return fallback;
}
