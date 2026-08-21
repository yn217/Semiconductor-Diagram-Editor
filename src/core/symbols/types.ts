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

import type { Direction, GeometryShape, PortRole, Side, Size, SymbolType } from '../model/types';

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

/**
 * ポート出射方向のベクトル型。
 * ポートは4辺（left/right/top/bottom）のいずれかに配置されるため、
 * 出射方向も4方向の単位ベクトルに限定される。
 *
 * 許可される値（正確には runtime validator で検証）:
 * - { x: -1, y: 0 }  … left, 出射方向は左
 * - { x: 1, y: 0 }   … right, 出射方向は右
 * - { x: 0, y: -1 }  … top, 出射方向は上
 * - { x: 0, y: 1 }   … bottom, 出射方向は下
 *
 * 対角線ベクトル (1,1) や零ベクトル (0,0) は無効。
 * validator がこれらの条件を実行時に強制する。
 */
export type PortNormal = { x: number; y: number };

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
  /**
   * ポート出射方向の単位ベクトル（ローカル座標系）。
   * Routing v2 で配線の方向制約に使う。
   * 値は4方向 (±1,0) または (0,±1) のいずれかに限定される。
   * 所有者: GeometryEngine (SymbolDefinition.ports() が返す相対値を絶対座標化する過程で計算)
   */
  normal?: PortNormal;
  /**
   * ポートからの最小リード長（ポート出射方向に沿う相対座標での距離、単位 px）。
   * Routing v2 で配線が必ず一定距離ポートから延びることを保証する。
   * 所有者: GeometryEngine (SymbolDefinition.ports() が返す相対値をもとに計算)
   */
  minimumLead?: number;
}

/**
 * GeometryEngine が SymbolDefinition.ports() の出力をもとに生成する、
 * 絶対座標および完全な形状情報を備えたポート。
 *
 * Routing v2 の全フィールド（normal, minimumLead）を持つ。
 * 所有者: GeometryEngine (SymbolGeometry の ports[] メンバとして返される)
 */
export type ConnectionPin = PortAnchor;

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

/**
 * Symbol のリサイズ/表示モード可否 (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §6)。
 * Canvas/Inspector/Ribbon/MCP の resize_entity が同じ判定を共有するための唯一の情報源。
 * 未指定の def は `{ resize: 'both', matchSize: true, aspectRatio: 'free' }` 相当に扱う
 * (registry 側の既定、`capability.ts` の isResizableSymbolType() と矛盾しない値)。
 */
export interface SymbolCapabilities {
  resize: 'none' | 'both';
  matchSize: boolean;
  aspectRatio: 'fixed' | 'free';
  displayModes?: readonly string[];
}

/**
 * `SymbolDef.geometry()` が返すローカル座標 (0,0 起点、`measure()` のサイズ内) の実形状。
 * GeometryEngine が LayoutNode の位置とスケールを適用して絶対座標化する (§5.3)。
 */
export interface SymbolLocalGeometry {
  visualOutline: GeometryShape[];
  hitGeometry: GeometryShape[];
  /** 省略時は visualOutline の外接矩形を GeometryEngine が計算する。 */
  selectionBounds?: { x: number; y: number; w: number; h: number };
  keepoutMargin?: number;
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
  /** Explicit routing capability for data-driven/custom symbols. */
  routingGeometryVersion?: 1 | 2;
  /** Optional lead override; the geometry engine uses the policy default when omitted. */
  routingMinimumLead?: number;
  measure(props: SymbolProps, style: SymbolStyle): Size;
  ports(props: SymbolProps, style: SymbolStyle): PortAnchor[];
  render(props: SymbolProps, style: SymbolStyle, ctx: RenderContext): SvgNode;
  /**
   * 実形状 (visualOutline/hitGeometry) を返す (§5.2)。未実装の def は、
   * GeometryEngine が移行期間の措置として外接矩形をそのまま使う
   * (Golden 必須の MUX/DFF/DFFE/2FF Synchronizer/ICG/Logic Cloud はこの
   * フォールバックを許可しない — 各 def が実装する)。
   */
  geometry?(props: SymbolProps, style: SymbolStyle, ctx: RenderContext): SymbolLocalGeometry;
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

// ---------------------------------------------------------------- Routing v2 Geometry Validator

/**
 * ポート出射方向が4方向のいずれかであることを検証する。
 *
 * 許可される値:
 * - { x: -1, y: 0 }  … left
 * - { x: 1, y: 0 }   … right
 * - { x: 0, y: -1 }  … top
 * - { x: 0, y: 1 }   … bottom
 *
 * @throws Error normal が4方向単位ベクトルのいずれでもない場合
 */
function isCanonicalPortNormal(normal: PortNormal): boolean {
  const { x, y } = normal;
  // 4方向のいずれかか検証：
  // - (±1, 0) または (0, ±1) のみ
  // - 対角線 (1,1) や (0,0) は無効
  return (
    (x === -1 && y === 0) ||
    (x === 1 && y === 0) ||
    (x === 0 && y === -1) ||
    (x === 0 && y === 1)
  );
}

/**
 * Routing v2 ポート完全性チェック。
 *
 * routingGeometryVersion === 2 のシンボルについては、normal/minimumLead が
 * 存在し、normal が4方向のいずれかであることを**実行時に強制**する
 * （型システムの optional に頼った曖昧な fallback を許さない）。
 *
 * 呼び出し箇所: GeometryEngine 内の v2 ポート生成経路（SymbolGeometry 作成時）
 * エラー時: 例外を投げて実行を停止し、geometry 欠落/不正を検出する
 *
 * @throws Error v2 ポートで normal/minimumLead が未定義、
 *               または normal が4方向単位ベクトルのいずれでもない場合
 */
export function assertRoutingV2PortComplete(
  pin: ConnectionPin
): asserts pin is Required<ConnectionPin> {
  if (pin.normal === undefined) {
    throw new Error(
      `Routing v2 port '${pin.name}' is missing 'normal' vector. ` +
        `GeometryEngine must compute direction for all v2 ports.`
    );
  }
  if (pin.minimumLead === undefined) {
    throw new Error(
      `Routing v2 port '${pin.name}' is missing 'minimumLead' distance. ` +
        `GeometryEngine must compute lead length for all v2 ports.`
    );
  }
  if (!isCanonicalPortNormal(pin.normal)) {
    throw new Error(
      `Routing v2 port '${pin.name}' has invalid 'normal' vector ${JSON.stringify(pin.normal)}. ` +
        `Must be one of: (±1,0) or (0,±1).`
    );
  }
}
