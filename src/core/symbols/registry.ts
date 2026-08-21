/**
 * Symbol 定義の登録簿と、JSON の Symbol を実体化する入口。
 */

import type { SymbolJson, SymbolType, Size } from '../model/types';
import type { PortModel, SymbolPortProvider } from '../model/semantic';
import type { PortAnchor, SvgNode, SymbolDef, SymbolLocalGeometry, SymbolProps, SymbolStyle } from './types';
import { DEFAULT_SYMBOL_STYLE } from './style';

const byKey = new Map<string, SymbolDef>();
/** variant 名だけでの逆引き。type の付け方が揺れても拾えるようにする。 */
const byVariant = new Map<string, SymbolDef[]>();

export function register(...defs: SymbolDef[]): void {
  for (const def of defs) {
    byKey.set(key(def.type, def.variant), def);
    const list = byVariant.get(def.variant) ?? [];
    list.push(def);
    byVariant.set(def.variant, list);
  }
}

function key(type: string, variant: string): string {
  return `${type}/${variant}`;
}

/**
 * 定義を引く。段階的に緩めて探す:
 *   1. type/variant の完全一致
 *   2. type の既定 (type/default)
 *   3. variant 名だけの一致 (type の付け方が仕様書と揺れている場合の救済)
 *
 * 3 を用意しているのは、Edge Detector のように「logic なのか ff なのか」が
 * 書き手によって揺れる Symbol が実在するため。見つからないより出す方がよい。
 */
export function lookup(type: SymbolType | string, variant?: string): SymbolDef | undefined {
  if (variant) {
    const exact = byKey.get(key(type, variant));
    if (exact) return exact;
  }

  const fallback = byKey.get(key(type, 'default'));
  if (fallback) return fallback;

  if (variant) {
    const candidates = byVariant.get(variant);
    if (candidates && candidates.length === 1) return candidates[0];
  }

  return undefined;
}

export function allDefs(): SymbolDef[] {
  return [...byKey.values()];
}

export function clearRegistry(): void {
  byKey.clear();
  byVariant.clear();
}

// ---------------------------------------------------------------- Routing Geometry Version

/**
 * R2 で v2 routing geometry を実装するシンボルタイプ。
 * Registry 管理の明示的リスト（§2.1のSingle Source of Truth）。
 * 拡張時はここにのみ追加し、他の関数は変更しない。
 *
 * 注意: ff は variant 単位で判定されるため、ここに 'ff' が入っていても
 * 実際には dff 系 variant のみが v2 になる（関数内で variant チェック）。
 */
/**
 * R5調査で確認済み: 以下の型はすべて port の side を left/right/top/bottom の
 * 4方向のみで表現する（diagonal side (bottom-left/bottom-right) を使う port
 * 定義は codebase 全体に存在しない）。computeConnectionPinGeometry() の
 * SIDE_TO_NORMAL はこの4方向のみをカバーするため、これらは安全に v2 化できる。
 *
 * module/legend/region は電気的シンボルではない（枠・注釈・領域）ため対象外。
 * Module境界の port 配置は layout.ts の placeModulePorts() という別経路で
 * あり本リストの対象外。
 *
 * @see R5_SYMBOL_MIGRATION_DESIGN.md §2
 */
export const ROUTING_V2_SYMBOL_TYPES = new Set<string>([
  'mux',
  'ff',
  'logic',
  'memory',
  'cdc',
  'clock',
  'io',
  'junction',
  'bus',
]);

/**
 * シンボルのルーティング幾何学バージョンを決定する。
 *
 * - ff: variant が dff で始まる場合のみ v2（dff, dff-reset, dff-enable, dff-reset-enable, dff-set-reset）
 *   latch はレベル駆動のため v1 のまま（normalの意味が曖昧になるため対象外、R5でも据え置き）
 * - ROUTING_V2_SYMBOL_TYPES に含まれるその他の型: 常に v2
 * - それ以外（module/legend/region 等）: v1
 *
 * 設計ドキュメント R2_VERTICAL_SLICE_DESIGN.md §2.1, R5_SYMBOL_MIGRATION_DESIGN.md §2 参照。
 */
export function routingGeometryVersionFor(type: string, variant: string): 1 | 2 {
  if (type === 'ff') return variant.startsWith('dff') ? 2 : 1;
  return ROUTING_V2_SYMBOL_TYPES.has(type) ? 2 : 1;
}

// ---------------------------------------------------------------- 実体化

export interface SymbolInstance {
  def: SymbolDef;
  /** def が返した自然サイズ。 */
  natural: Size;
  /** 拡大縮小を適用した最終サイズ。 */
  size: Size;
  scale: { x: number; y: number };
  /** 最終サイズ基準のポートアンカー。配線はこれを使う。 */
  ports: PortAnchor[];
  /** 拡大縮小を含めた描画ツリー。 */
  node: SvgNode;
  /** Routing geometry version (1 = legacy, 2 = with normal/minimumLead). */
  routingGeometryVersion: 1 | 2;
  /**
   * `def.geometry()` が返したローカル座標 (natural サイズ基準、scale 適用前) の実形状。
   * def が geometry() を実装していなければ undefined
   * (GeometryEngine 側で bounds フォールバックを使う、§5.2)。
   */
  localGeometry?: SymbolLocalGeometry;
}

/** symbolOverrides などから来るサイズ指定 (仕様書 §7.2)。 */
export interface SizeOverride {
  size?: { mode?: 'percent' | 'absolute'; scale?: number; width?: number; height?: number };
  aspectRatio?: { mode?: 'preserve' | 'ignore' | 'custom'; value?: number };
}

/**
 * Symbol を実体化する。
 *
 * def は常に自然サイズで描き、拡大縮小は外側の transform で行う。
 * こうすると図形定義が単純なまま `preserve / ignore` の縦横比指定を両方扱え、
 * `vector-effect: non-scaling-stroke` で線幅も崩れない。
 */
export function instantiate(
  symbol: Pick<SymbolJson, 'type' | 'variant' | 'properties'>,
  style: SymbolStyle = DEFAULT_SYMBOL_STYLE,
  override?: SizeOverride,
): SymbolInstance | undefined {
  const def = lookup(symbol.type, symbol.variant);
  if (!def) return undefined;

  const props: SymbolProps = symbol.properties ?? {};
  const natural = def.measure(props, style);
  const scale = resolveScale(natural, override);
  const size = { w: natural.w * scale.x, h: natural.h * scale.y };

  const localPorts = def.ports(props, style);
  const renderCtx = { size: natural, ports: localPorts, style };
  const body = def.render(props, style, renderCtx);
  const localGeometry = def.geometry?.(props, style, renderCtx);

  const node: SvgNode =
    scale.x === 1 && scale.y === 1
      ? body
      : { tag: 'g', attrs: { transform: `scale(${round(scale.x)} ${round(scale.y)})` }, children: [body] };

  const ports = localPorts.map((p) => ({
    ...p,
    at: { x: p.at.x * scale.x, y: p.at.y * scale.y },
  }));

  const routingGeometryVersion = def.routingGeometryVersion ?? routingGeometryVersionFor(symbol.type, symbol.variant ?? 'default');

  return { def, natural, size, scale, ports, node, routingGeometryVersion, localGeometry };
}

function resolveScale(natural: Size, o: SizeOverride | undefined): { x: number; y: number } {
  if (!o?.size) return { x: 1, y: 1 };

  const mode = o.size.mode ?? 'percent';
  const ratio = o.aspectRatio?.mode ?? 'preserve';

  if (mode === 'percent') {
    // percent は縦横同率なので、比率指定に関わらず等方
    const s = (o.size.scale ?? 100) / 100;
    return { x: s, y: s };
  }

  const w = o.size.width;
  const h = o.size.height;
  if (w === undefined && h === undefined) return { x: 1, y: 1 };

  const sx = w !== undefined ? w / natural.w : undefined;
  const sy = h !== undefined ? h / natural.h : undefined;

  if (ratio === 'ignore') {
    return { x: sx ?? sy ?? 1, y: sy ?? sx ?? 1 };
  }

  if (ratio === 'custom' && o.aspectRatio?.value) {
    // 指定比率を保ったまま、与えられた側に合わせる
    const base = sx ?? sy ?? 1;
    return { x: base, y: base / o.aspectRatio.value };
  }

  // preserve: 片方だけ指定なら等方、両方指定なら小さい方に合わせて収める
  const s = sx !== undefined && sy !== undefined ? Math.min(sx, sy) : (sx ?? sy ?? 1);
  return { x: s, y: s };
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

// ---------------------------------------------------------------- 意味モデルへの供給

/**
 * 意味モデルへ Port 一覧を渡すアダプタ。
 * 未登録の type/variant には `undefined` を返し、端点検査を保留させる
 * (誤った「ポートが無い」エラーを出さないため)。
 */
export function createPortProvider(style: SymbolStyle = DEFAULT_SYMBOL_STYLE): SymbolPortProvider {
  return {
    portsOf(symbol: SymbolJson): PortModel[] | undefined {
      const def = lookup(symbol.type, symbol.variant);
      if (!def) return undefined;
      return def.ports(symbol.properties ?? {}, style).map(toPortModel);
    },
  };
}

function toPortModel(a: PortAnchor): PortModel {
  const m: PortModel = {
    name: a.name,
    direction: a.direction,
    width: a.width ?? 1,
    source: 'symbol-library',
  };
  if (a.role !== undefined) m.role = a.role;
  if (a.side !== undefined) m.side = a.side;
  if (a.activeLevel !== undefined) m.activeLevel = a.activeLevel;
  return m;
}
