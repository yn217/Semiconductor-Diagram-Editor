/**
 * 配置制約の適用 (仕様書 §7)。
 *
 * ELK.js は階層と直交配線には強いが、`align` / `distribute` / `same-size` といった
 * §7.1 の制約群を直接は表現できない。そこで **ELK 出力に対する決定論的な
 * ポストパス** として制約を適用する。
 *
 * 適用順は strength の強い順 (required > strong > preferred > weak)。
 * 同順位は priority、さらに同じなら宣言順。強い制約を後から弱い制約が
 * 壊さないよう、強いものを先に確定させてから弱いものを載せる。
 *
 * `disabled` と `enabled: false` は適用しない (仕様書 §3.1)。
 */

import type { IssueCollector } from '../issues/issues';
import type {
  ConstraintJson,
  ConstraintStrength,
  Measure,
  Rect,
  SelectorJson,
} from '../model/types';
import type { SvgNode } from '../symbols/types';
import { resolveMeasure, type LayoutSettings } from './settings';
import { flatten, type LayoutNode } from './types';
import { translate } from './geometry';

const STRENGTH_RANK: Record<ConstraintStrength, number> = {
  required: 0,
  strong: 1,
  preferred: 2,
  weak: 3,
  disabled: 99,
};

export interface ConstraintResult {
  /** 適用した制約の数。 */
  applied: number;
  /** 対象が見つからないなどで無視した制約の数。 */
  skipped: number;
  /** 検出した重なり。Waiver で消されなかったものだけ。 */
  overlaps: OverlapPair[];
}

export interface OverlapPair {
  a: string;
  b: string;
  area: number;
}

/** Pair 単位の Waiver (仕様書 §7.3「重なり: 警告しつつ描画。Pair 単位 Waiver」)。 */
export interface OverlapWaiver {
  a: string;
  b: string;
  reason: string;
}

export interface ApplyOptions {
  waivers?: readonly OverlapWaiver[];
}

export function applyConstraints(
  root: LayoutNode,
  constraints: readonly ConstraintJson[],
  settings: LayoutSettings,
  issues: IssueCollector,
  options: ApplyOptions = {},
): ConstraintResult {
  const nodes = flatten(root);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  // instanceName でも引けるようにする。JSON は id / instanceName どちらでも書ける
  for (const n of nodes) if (!byId.has(n.instanceName)) byId.set(n.instanceName, n);

  const ordered = [...constraints]
    .filter((c) => isActive(c, issues))
    .sort(byStrength);

  let applied = 0;
  let skipped = 0;

  for (const c of ordered) {
    const targets = resolveTargets(c, byId, nodes);

    if (targets.length === 0) {
      skipped++;
      // 仕様書 §8: 不正 Constraint はその制約だけ無視し、他は適用し続ける
      issues.warn({
        scope: 'constraint',
        code: 'constraint-no-targets',
        message: `制約 "${c.id}" (${c.type}) の対象が見つからない`,
        action: 'skip',
        entityId: c.id,
      });
      continue;
    }

    const ok = issues.isolate(
      'constraints',
      { scope: 'constraint', entityId: c.id },
      () => applyOne(c, targets, settings, root),
    );

    if (ok) applied++;
    else skipped++;
  }

  const overlaps = detectOverlaps(root, options.waivers ?? [], issues);
  return { applied, skipped, overlaps };
}

function isActive(c: ConstraintJson, issues: IssueCollector): boolean {
  if (c.$delete === true) return false;
  if (c.enabled === false) return false;
  if (c.strength === 'disabled') return false;

  if (typeof c.id !== 'string' || c.id === '') {
    issues.warn({
      scope: 'constraint',
      code: 'constraint-missing-id',
      message: 'id の無い制約を無視した',
      action: 'skip',
    });
    return false;
  }
  return true;
}

function byStrength(a: ConstraintJson, b: ConstraintJson): number {
  // 弱い制約を先に適用し、強い制約を後に適用する。各制約は同じLayoutNodeを
  // 直接更新するため、強い制約を先に実行すると後続のposition等に上書きされ、
  // strengthの意味が逆転してしまう。
  const s = STRENGTH_RANK[b.strength ?? 'preferred'] - STRENGTH_RANK[a.strength ?? 'preferred'];
  if (s !== 0) return s;
  return (b.priority ?? 0) - (a.priority ?? 0);
}

/**
 * 制約の対象ノードを解決する。
 * `entities` が最優先、無ければ `selector` を使う (仕様書 §7.2 のスコープ指定)。
 */
function resolveTargets(
  c: ConstraintJson,
  byId: ReadonlyMap<string, LayoutNode>,
  all: readonly LayoutNode[],
): LayoutNode[] {
  const ids = c.entities ?? c.selector?.entities;
  if (ids && ids.length > 0) {
    return ids.map((id) => byId.get(id)).filter((n): n is LayoutNode => n !== undefined);
  }
  return bySelector(c.selector, all);
}

function bySelector(sel: SelectorJson | undefined, all: readonly LayoutNode[]): LayoutNode[] {
  if (!sel) return [];

  switch (sel.scope) {
    case 'document':
      return [...all];
    case 'module-definition':
      return all.filter((n) => n.moduleName === sel.target);
    case 'instance':
      return all.filter((n) => n.instanceName === sel.target || n.id === sel.target);
    case 'entities':
      return [];
    default:
      // symbolTypes 指定は scope 無しでも使える
      if (sel.symbolTypes && sel.symbolTypes.length > 0) {
        const types = new Set(sel.symbolTypes);
        return all.filter((n) => types.has(n.symbol.type));
      }
      return [];
  }
}

// ---------------------------------------------------------------- 各制約

function applyOne(
  c: ConstraintJson,
  targets: LayoutNode[],
  settings: LayoutSettings,
  root: LayoutNode,
): true | undefined {
  switch (c.type) {
    case 'align':
      return align(c, targets);
    case 'distribute':
      return distribute(c, targets, settings);
    case 'position':
      return position(c, targets, root);
    case 'size':
      return resize(c, targets);
    case 'same-size':
      return sameSize(targets);
    case 'order':
      return order(c, targets, settings);
    case 'grid':
      return grid(c, targets, settings);
    case 'prefix-grid':
      return prefixGrid(c, targets, settings);
    case 'edge-distance':
      return edgeDistance(c, targets, root);
    case 'match-axis-position':
      return matchAxis(c, targets);
    case 'contain':
      return contain(c, targets, root);
    case 'avoid-overlap':
      return avoidOverlap(targets, settings);
    case 'content-padding':
      // content-padding は Module の内部余白で、配置段階 (layout.ts) で
      // 既に効いている。ここでは何もしないのが正しい
      return true;
    case 'port-side':
      return portSide(c, targets);
    case 'aspect-ratio':
      return aspectRatioConstraint(c, targets);
    case 'route-via':
      // Net 単位の制約でノード対象ではないため、ここでは何もしない。
      // 実際の適用は applyRouteViaConstraints() が Semantic Model 側で行う
      return true;
    default:
      return undefined;
  }
}

/** 仕様書拡張 port-side: 指定 Port を強制的に別の辺へ移す。 */
function portSide(c: ConstraintJson, targets: LayoutNode[]): true | undefined {
  const portName = c['port'] as string | undefined;
  const side = c['side'] as 'left' | 'right' | 'top' | 'bottom' | undefined;
  if (!portName || !side) return undefined;

  let touched = false;
  for (const t of targets) {
    const placement = t.ports.get(portName);
    if (!placement) continue;
    const r = t.rect;
    const outer =
      side === 'left'
        ? { x: r.x, y: r.y + r.h / 2 }
        : side === 'right'
          ? { x: r.x + r.w, y: r.y + r.h / 2 }
          : side === 'top'
            ? { x: r.x + r.w / 2, y: r.y }
            : { x: r.x + r.w / 2, y: r.y + r.h };
    const inset = Math.min(6, r.w / 4, r.h / 4);
    const inner =
      side === 'left'
        ? { x: r.x + inset, y: outer.y }
        : side === 'right'
          ? { x: r.x + r.w - inset, y: outer.y }
          : side === 'top'
            ? { x: outer.x, y: r.y + inset }
            : { x: outer.x, y: r.y + r.h - inset };
    t.ports.set(portName, { ...placement, outer, inner, port: { ...placement.port, side } });
    touched = true;
  }
  return touched ? true : undefined;
}

/** 仕様書拡張 aspect-ratio: 指定比率へサイズを合わせる (size 制約の独立版)。 */
function aspectRatioConstraint(c: ConstraintJson, targets: LayoutNode[]): true | undefined {
  const ratio = c['ratio'] as number | undefined;
  if (!ratio || ratio <= 0) return undefined;
  const basis = (c['basis'] as 'width' | 'height' | undefined) ?? 'width';

  for (const t of targets) {
    const w = basis === 'width' ? t.rect.w : t.rect.h * ratio;
    const h = basis === 'width' ? t.rect.w / ratio : t.rect.h;
    scaleNode(t, w, h);
  }
  return true;
}

/**
 * route-via 制約 (仕様書拡張) を Net の waypoints へ適用する。
 * applyConstraints の対象は LayoutNode (Symbol/Module) であって Net ではないため、
 * ここだけ Semantic Model を直接触る別経路にしている。routing (routeNets) より前、
 * layout.ts の finalize() から呼ぶこと。
 */
export function applyRouteViaConstraints(
  modules: ReadonlyMap<string, { nets: { name: string; waypoints?: { x: number; y: number }[] }[] }>,
  constraints: readonly ConstraintJson[],
  issues: IssueCollector,
): void {
  for (const c of constraints) {
    if (c.type !== 'route-via') continue;
    if (!isActive(c, issues)) continue;

    const via = c['via'] as { x: number; y: number }[] | undefined;
    const names = c.entities ?? c.selector?.entities;
    if (!via || via.length === 0 || !names || names.length === 0) {
      issues.warn({
        scope: 'constraint',
        code: 'constraint-no-targets',
        message: `制約 "${c.id}" (route-via) の対象 Net または via 点が指定されていない`,
        action: 'skip',
        entityId: c.id,
      });
      continue;
    }

    let matched = 0;
    for (const module of modules.values()) {
      for (const net of module.nets) {
        if (!names.includes(net.name)) continue;
        net.waypoints = via.map((p) => ({ ...p }));
        matched++;
      }
    }
    if (matched === 0) {
      issues.warn({
        scope: 'constraint',
        code: 'constraint-no-targets',
        message: `制約 "${c.id}" (route-via) の対象 Net "${names.join(', ')}" が見つからない`,
        action: 'skip',
        entityId: c.id,
      });
    }
  }
}

/**
 * layout.json の nets[].waypoints を Semantic Model へ反映する。
 * route-via 制約と同じ仕組み (NetModel.waypoints への直接代入) を使う。
 * layout.json は route-via より後に適用し、両方が同じ Net を指す場合は
 * layout.json 側 (GUI で確定した値) を勝たせること。
 */
export function applyLayoutNetWaypoints(
  modules: ReadonlyMap<string, { nets: { name: string; waypoints?: { x: number; y: number }[] }[] }>,
  entries: ReadonlyMap<string, { x: number; y: number }[]>,
): void {
  if (entries.size === 0) return;
  for (const module of modules.values()) {
    for (const net of module.nets) {
      const via = entries.get(net.name);
      if (via) net.waypoints = via.map((p) => ({ ...p }));
    }
  }
}

type Alignment =
  | 'left' | 'right' | 'top' | 'bottom'
  | 'horizontal-center' | 'vertical-center'
  | 'center';

/** 仕様書 §7.1 align: 上下左右/中央揃え。 */
function align(c: ConstraintJson, targets: LayoutNode[]): true | undefined {
  if (targets.length < 2) return undefined;
  const a = (c['alignment'] as Alignment | undefined) ?? 'left';
  const rects = targets.map((t) => t.rect);

  switch (a) {
    case 'left': {
      const x = Math.min(...rects.map((r) => r.x));
      move(targets, (t) => ({ dx: x - t.rect.x, dy: 0 }));
      return true;
    }
    case 'right': {
      const x = Math.max(...rects.map((r) => r.x + r.w));
      move(targets, (t) => ({ dx: x - (t.rect.x + t.rect.w), dy: 0 }));
      return true;
    }
    case 'top': {
      const y = Math.min(...rects.map((r) => r.y));
      move(targets, (t) => ({ dx: 0, dy: y - t.rect.y }));
      return true;
    }
    case 'bottom': {
      const y = Math.max(...rects.map((r) => r.y + r.h));
      move(targets, (t) => ({ dx: 0, dy: y - (t.rect.y + t.rect.h) }));
      return true;
    }
    case 'horizontal-center': {
      // 横方向の中心を揃える = 縦一列に並ぶ
      const cx = average(rects.map((r) => r.x + r.w / 2));
      move(targets, (t) => ({ dx: cx - (t.rect.x + t.rect.w / 2), dy: 0 }));
      return true;
    }
    case 'vertical-center': {
      // 縦方向の中心を揃える = 横一列に並ぶ
      const cy = average(rects.map((r) => r.y + r.h / 2));
      move(targets, (t) => ({ dx: 0, dy: cy - (t.rect.y + t.rect.h / 2) }));
      return true;
    }
    case 'center': {
      const cx = average(rects.map((r) => r.x + r.w / 2));
      const cy = average(rects.map((r) => r.y + r.h / 2));
      move(targets, (t) => ({
        dx: cx - (t.rect.x + t.rect.w / 2),
        dy: cy - (t.rect.y + t.rect.h / 2),
      }));
      return true;
    }
    default:
      return undefined;
  }
}

/** 仕様書 §7.1 distribute: auto / fixed 間隔で並べる。 */
function distribute(c: ConstraintJson, targets: LayoutNode[], settings: LayoutSettings): true | undefined {
  if (targets.length < 2) return undefined;

  const axis = (c['axis'] as string | undefined) ?? 'horizontal';
  const spacing = c['spacing'] as Measure | undefined;
  const horizontal = axis !== 'vertical';

  const sorted = [...targets].sort((a, b) =>
    horizontal ? a.rect.x - b.rect.x : a.rect.y - b.rect.y,
  );

  if (spacing?.mode === 'fixed') {
    const gap = resolveMeasure(spacing, settings.spacing.node);
    let cursor = horizontal ? sorted[0]!.rect.x : sorted[0]!.rect.y;
    for (const t of sorted) {
      const delta = cursor - (horizontal ? t.rect.x : t.rect.y);
      translate(t, horizontal ? delta : 0, horizontal ? 0 : delta);
      cursor += (horizontal ? t.rect.w : t.rect.h) + gap;
    }
    return true;
  }

  // auto: 両端を固定し、間の空白を均等割りする
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const span = horizontal
    ? last.rect.x + last.rect.w - first.rect.x
    : last.rect.y + last.rect.h - first.rect.y;
  const used = sorted.reduce((s, t) => s + (horizontal ? t.rect.w : t.rect.h), 0);
  const gap = (span - used) / (sorted.length - 1);

  let cursor = horizontal ? first.rect.x : first.rect.y;
  for (const t of sorted) {
    const delta = cursor - (horizontal ? t.rect.x : t.rect.y);
    translate(t, horizontal ? delta : 0, horizontal ? 0 : delta);
    cursor += (horizontal ? t.rect.w : t.rect.h) + gap;
  }
  return true;
}

/** 仕様書 §7.1 position: 絶対位置で固定する。 */
function position(c: ConstraintJson, targets: LayoutNode[], root: LayoutNode): true | undefined {
  const at = c['at'] as { x?: number; y?: number } | undefined;
  if (!at) return undefined;

  const relative = c['relativeTo'] === 'parent';
  const originX = relative ? root.rect.x : 0;
  const originY = relative ? root.rect.y : 0;

  for (const t of targets) {
    const dx = at.x === undefined ? 0 : originX + at.x - t.rect.x;
    const dy = at.y === undefined ? 0 : originY + at.y - t.rect.y;
    translate(t, dx, dy);
  }
  return true;
}

/**
 * 仕様書 §7.2 size: percent / absolute。
 * 実体化時に既に反映されている場合もあるが、ここでは矩形だけ調整する。
 */
function resize(c: ConstraintJson, targets: LayoutNode[]): true | undefined {
  const size = c['size'] as
    | { mode?: string; scale?: number; width?: number; height?: number }
    | undefined;
  if (!size) return undefined;

  const preserve = (c['aspectRatio'] as { mode?: string } | undefined)?.mode !== 'ignore';

  for (const t of targets) {
    let w = t.rect.w;
    let h = t.rect.h;

    if (size.mode === 'percent' && size.scale !== undefined) {
      const s = size.scale / 100;
      w *= s;
      h *= s;
    } else {
      if (size.width !== undefined) w = size.width;
      if (size.height !== undefined) h = size.height;
      if (preserve && size.width !== undefined && size.height === undefined) {
        h = t.rect.h * (w / t.rect.w);
      }
      if (preserve && size.height !== undefined && size.width === undefined) {
        w = t.rect.w * (h / t.rect.h);
      }
    }

    scaleNode(t, w, h);
  }
  return true;
}

/** 仕様書 §7.1 same-size: 最大寸法に揃える。 */
function sameSize(targets: LayoutNode[]): true | undefined {
  if (targets.length < 2) return undefined;
  const w = Math.max(...targets.map((t) => t.rect.w));
  const h = Math.max(...targets.map((t) => t.rect.h));
  for (const t of targets) scaleNode(t, w, h);
  return true;
}

/** 仕様書 §7.1 order: 指定順に並べ替える。位置だけを入れ替える。 */
function order(c: ConstraintJson, targets: LayoutNode[], settings: LayoutSettings): true | undefined {
  if (targets.length < 2) return undefined;
  const axis = (c['axis'] as string | undefined) ?? 'horizontal';
  const horizontal = axis !== 'vertical';

  // 元の並び位置を取り出し、指定順のノードへ割り当て直す
  const slots = [...targets]
    .map((t) => (horizontal ? t.rect.x : t.rect.y))
    .sort((a, b) => a - b);

  targets.forEach((t, i) => {
    const delta = slots[i]! - (horizontal ? t.rect.x : t.rect.y);
    translate(t, horizontal ? delta : 0, horizontal ? 0 : delta);
  });

  void settings;
  return true;
}

/** 仕様書 §7.1 grid: 格子状に整列する。 */
function grid(c: ConstraintJson, targets: LayoutNode[], settings: LayoutSettings): true | undefined {
  if (targets.length === 0) return undefined;

  const columns = Math.max(1, Math.round((c['columns'] as number | undefined) ?? Math.ceil(Math.sqrt(targets.length))));
  const gapX = resolveMeasure(c['columnSpacing'] as Measure | undefined, settings.spacing.layer);
  const gapY = resolveMeasure(c['rowSpacing'] as Measure | undefined, settings.spacing.node);

  const cellW = Math.max(...targets.map((t) => t.rect.w));
  const cellH = Math.max(...targets.map((t) => t.rect.h));
  const originX = Math.min(...targets.map((t) => t.rect.x));
  const originY = Math.min(...targets.map((t) => t.rect.y));

  targets.forEach((t, i) => {
    const col = i % columns;
    const row = Math.floor(i / columns);
    const x = originX + col * (cellW + gapX);
    const y = originY + row * (cellH + gapY);
    translate(t, x - t.rect.x, y - t.rect.y);
  });
  return true;
}

/**
 * 仕様書 §7.1 prefix-grid: prefix network (Kogge-Stone 等) の格子配置。
 *
 * 通常の grid と違い、段 (stage) が縦、ビット位置が横に対応する。
 * ノードの properties から `stage` と `bit` を読み、無ければ順番から割り出す。
 */
function prefixGrid(c: ConstraintJson, targets: LayoutNode[], settings: LayoutSettings): true | undefined {
  if (targets.length === 0) return undefined;

  const gapX = resolveMeasure(c['columnSpacing'] as Measure | undefined, settings.spacing.node);
  const gapY = resolveMeasure(c['rowSpacing'] as Measure | undefined, settings.spacing.layer);
  const width = Math.max(1, Math.round((c['width'] as number | undefined) ?? targets.length));

  const cellW = Math.max(...targets.map((t) => t.rect.w));
  const cellH = Math.max(...targets.map((t) => t.rect.h));
  const originX = Math.min(...targets.map((t) => t.rect.x));
  const originY = Math.min(...targets.map((t) => t.rect.y));

  targets.forEach((t, i) => {
    const props = t.symbol.properties;
    const stage = numberProp(props, 'stage') ?? Math.floor(i / width);
    const bit = numberProp(props, 'bit') ?? i % width;

    // ビット0を右端に置く。桁の並びを回路図の慣用に合わせる
    const x = originX + (width - 1 - bit) * (cellW + gapX);
    const y = originY + stage * (cellH + gapY);
    translate(t, x - t.rect.x, y - t.rect.y);
  });
  return true;
}

function numberProp(props: Record<string, unknown>, key: string): number | undefined {
  const v = props[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

/** 仕様書 §7.1 edge-distance: 親の端からの距離を固定する。 */
function edgeDistance(c: ConstraintJson, targets: LayoutNode[], root: LayoutNode): true | undefined {
  const edge = c['edge'] as string | undefined;
  const distance = resolveMeasure(c['distance'] as Measure | undefined, 0);
  if (!edge) return undefined;

  for (const t of targets) {
    switch (edge) {
      case 'left':
        translate(t, root.rect.x + distance - t.rect.x, 0);
        break;
      case 'right':
        translate(t, root.rect.x + root.rect.w - distance - (t.rect.x + t.rect.w), 0);
        break;
      case 'top':
        translate(t, 0, root.rect.y + distance - t.rect.y);
        break;
      case 'bottom':
        translate(t, 0, root.rect.y + root.rect.h - distance - (t.rect.y + t.rect.h));
        break;
      default:
        return undefined;
    }
  }
  return true;
}

/** 仕様書 §7.1 match-axis-position: 指定軸の位置を先頭に合わせる。 */
function matchAxis(c: ConstraintJson, targets: LayoutNode[]): true | undefined {
  if (targets.length < 2) return undefined;
  const horizontal = (c['axis'] as string | undefined) !== 'vertical';
  const anchor = targets[0]!;

  for (const t of targets.slice(1)) {
    const delta = horizontal ? anchor.rect.x - t.rect.x : anchor.rect.y - t.rect.y;
    translate(t, horizontal ? delta : 0, horizontal ? 0 : delta);
  }
  return true;
}

/** 仕様書 §7.1 contain: 親の内側へ押し戻す。 */
function contain(c: ConstraintJson, targets: LayoutNode[], root: LayoutNode): true | undefined {
  const pad = resolveMeasure(c['padding'] as Measure | undefined, 0);
  const box: Rect = {
    x: root.rect.x + pad,
    y: root.rect.y + pad,
    w: root.rect.w - pad * 2,
    h: root.rect.h - pad * 2,
  };

  for (const t of targets) {
    if (t === root) continue;
    const dx =
      t.rect.x < box.x
        ? box.x - t.rect.x
        : t.rect.x + t.rect.w > box.x + box.w
          ? box.x + box.w - (t.rect.x + t.rect.w)
          : 0;
    const dy =
      t.rect.y < box.y
        ? box.y - t.rect.y
        : t.rect.y + t.rect.h > box.y + box.h
          ? box.y + box.h - (t.rect.y + t.rect.h)
          : 0;
    translate(t, dx, dy);
  }
  return true;
}

/** 仕様書 §7.1 avoid-overlap: 重なった対を離す。 */
function avoidOverlap(targets: LayoutNode[], settings: LayoutSettings): true | undefined {
  const gap = settings.spacing.edge;

  // 少数の対象を想定した単純な反復。収束しなくても回数で打ち切る
  for (let pass = 0; pass < 8; pass++) {
    let moved = false;
    for (let i = 0; i < targets.length; i++) {
      for (let j = i + 1; j < targets.length; j++) {
        const a = targets[i]!;
        const b = targets[j]!;
        const o = overlapOf(a.rect, b.rect);
        if (!o) continue;

        // 食い込みの浅い軸へ押し出す。図の形を崩しにくい
        if (o.dx <= o.dy) {
          const shift = (o.dx + gap) / 2;
          translate(a, a.rect.x < b.rect.x ? -shift : shift, 0);
          translate(b, a.rect.x < b.rect.x ? shift : -shift, 0);
        } else {
          const shift = (o.dy + gap) / 2;
          translate(a, 0, a.rect.y < b.rect.y ? -shift : shift);
          translate(b, 0, a.rect.y < b.rect.y ? shift : -shift);
        }
        moved = true;
      }
    }
    if (!moved) break;
  }
  return true;
}

// ---------------------------------------------------------------- 重なり検出

/**
 * 重なりを検出する (仕様書 §7.3)。
 * 検出しても描画は止めない——警告しつつ強制描画するのが方針。
 * Pair 単位の Waiver で個別に黙らせられる。
 */
export function detectOverlaps(
  root: LayoutNode,
  waivers: readonly OverlapWaiver[],
  issues: IssueCollector,
): OverlapPair[] {
  const out: OverlapPair[] = [];
  const waived = new Set(waivers.map((w) => pairKey(w.a, w.b)));

  const check = (parent: LayoutNode) => {
    const kids = parent.children;
    for (let i = 0; i < kids.length; i++) {
      for (let j = i + 1; j < kids.length; j++) {
        const a = kids[i]!;
        const b = kids[j]!;
        const o = overlapOf(a.rect, b.rect);
        if (!o) continue;

        if (waived.has(pairKey(a.id, b.id)) || waived.has(pairKey(a.instanceName, b.instanceName))) {
          continue;
        }

        const area = o.dx * o.dy;
        out.push({ a: a.id, b: b.id, area });
        issues.warn({
          scope: 'symbol',
          code: 'symbol-overlap',
          message: `"${a.instanceName}" と "${b.instanceName}" が重なっている`,
          // 重なっても描画は続ける
          action: 'force-render',
          entityId: a.id,
          moduleName: parent.moduleName,
          detail: { other: b.id, area },
        });
      }
    }
    for (const k of kids) check(k);
  };

  check(root);
  return out;
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function overlapOf(a: Rect, b: Rect): { dx: number; dy: number } | undefined {
  const dx = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const dy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return dx > 0.01 && dy > 0.01 ? { dx, dy } : undefined;
}

// ---------------------------------------------------------------- 補助

function move(targets: LayoutNode[], delta: (t: LayoutNode) => { dx: number; dy: number }): void {
  for (const t of targets) {
    const d = delta(t);
    translate(t, d.dx, d.dy);
  }
}

/**
 * ノードの矩形を目標サイズへ変える。
 * 子とポートも同じ倍率で追随させないと、配線の端点がずれる。
 */
function scaleNode(node: LayoutNode, w: number, h: number): void {
  const sx = node.rect.w === 0 ? 1 : w / node.rect.w;
  const sy = node.rect.h === 0 ? 1 : h / node.rect.h;
  if (Math.abs(sx - 1) < 1e-6 && Math.abs(sy - 1) < 1e-6) return;

  const ox = node.rect.x;
  const oy = node.rect.y;

  const apply = (n: LayoutNode) => {
    n.rect = {
      x: ox + (n.rect.x - ox) * sx,
      y: oy + (n.rect.y - oy) * sy,
      w: n.rect.w * sx,
      h: n.rect.h * sy,
    };
    for (const p of n.ports.values()) {
      p.outer = { x: ox + (p.outer.x - ox) * sx, y: oy + (p.outer.y - oy) * sy };
      p.inner = { x: ox + (p.inner.x - ox) * sx, y: oy + (p.inner.y - oy) * sy };
    }
    for (const e of n.edges) {
      e.paths = e.paths.map((path) =>
        path.map((pt) => ({ x: ox + (pt.x - ox) * sx, y: oy + (pt.y - oy) * sy })),
      );
      e.junctions = e.junctions.map((j) => ({
        ...j,
        at: { x: ox + (j.at.x - ox) * sx, y: oy + (j.at.y - oy) * sy },
      }));
    }
    for (const c of n.children) apply(c);
  };

  apply(node);

  // 実体化済みシンボルは描画用の scale も更新する
  if (node.instance) {
    node.instance = {
      ...node.instance,
      size: { w, h },
      scale: { x: node.instance.scale.x * sx, y: node.instance.scale.y * sy },
      node: {
        tag: 'g',
        attrs: { transform: `scale(${round(node.instance.scale.x * sx)} ${round(node.instance.scale.y * sy)})` },
        children: [unwrapScale(node.instance.node)],
      },
    };
  }
}

/** instantiate が被せた scale の g を剥がす。倍率が二重に掛からないように。 */
function unwrapScale(n: SvgNode): SvgNode {
  const transform = n.attrs?.['transform'];
  if (n.tag === 'g' && typeof transform === 'string' && transform.startsWith('scale(')) {
    return n.children?.[0] ?? n;
  }
  return n;
}

function average(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}
