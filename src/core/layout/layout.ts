/**
 * 配置エンジン (M3 版)。
 *
 * Net の依存関係から層を割り当て、左から右へ並べる素朴な実装。
 * 経路品質と制約適用は M5 で ELK.js + 制約ポストパスに差し替えるが、
 * 出力型 (DiagramLayout) は変えないので Renderer は影響を受けない。
 *
 * Module を展開表示するときは再帰的に内部を配置し、その外形サイズを
 * 親の1ノードとして扱う。content-padding は Header 下から測る (仕様書 §5.1)。
 */

import type { IssueCollector } from '../issues/issues';
import type { ModuleModel, PortModel, SemanticModel, SymbolModel } from '../model/semantic';
import type { DetailLevel, DrawingJson, ModulePresentationMode, Point, Rect, Side } from '../model/types';
import { instantiate, type SizeOverride, type SymbolInstance } from '../symbols/registry';
import { resolveSymbolStyle } from '../symbols/style';
import type { SymbolStyle, PortAnchor } from '../symbols/types';
import { computeConnectionPinGeometry } from '../symbols/geometry';
import { DEFAULT_ROUTING_POLICY } from '../routing/policy';
import { assertRoutingV2PortComplete } from '../symbols/types';
import { FILL_CATEGORY } from '../style/compile';
import { routeNets, resetRoutingCoverage } from '../routing/orthogonal';
import type { ElkNode } from 'elkjs/lib/elk-api';
import { applyElkLayout } from './elkAdapter';
import { applyConstraints, applyLayoutNetWaypoints, applyRouteViaConstraints, type OverlapWaiver } from './constraints';
import { translate } from './geometry';
import { decidePresentation, remainingDepth, visibleAtDetail } from './presentation';
import { buildLegend, legendProps } from './legend';
import {
  frameStyleFor,
  resolveLayoutSettings,
  visibilityOf,
  type LayoutSettings,
} from './settings';
import {
  flatten,
  type DiagramLayout,
  type LayoutEdge,
  type LayoutNode,
  type PortPlacement,
} from './types';

export interface LayoutOptions {
  /** 展開する最大深さ。 */
  maxDepth?: number;
  /** Symbol id → 表示モードの上書き (GUI からの一時操作)。 */
  presentationOverrides?: Record<string, string>;
  /** 描画の粒度 (仕様書 §5.2)。既定は rtl。 */
  detailLevel?: DetailLevel;
  /**
   * 図の起点にする Module Definition。
   * 階層ナビゲーションのドリルダウンで使う。未指定なら topModule。
   */
  rootModule?: string;
}

export interface LayoutContext {
  model: SemanticModel;
  settings: LayoutSettings;
  symbolStyle: SymbolStyle;
  drawing: DrawingJson;
  issues: IssueCollector;
  options: LayoutOptions;
}

export function layoutDiagram(
  model: SemanticModel,
  drawing: DrawingJson,
  issues: IssueCollector,
  options: LayoutOptions = {},
  finalizeOptions?: FinalizeOptions,
): DiagramLayout | undefined {
  // RTE-3 (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §7.5): Router v2 適用率の集計を
  // 1回の layoutDiagram() 呼び出し単位でリセットする。routeNets() は expanded
  // module ごとに再帰的に複数回呼ばれるため、ここでまとめて1回だけ行う。
  resetRoutingCoverage();

  const built = buildTree(model, drawing, issues, options);
  if (!built) return undefined;

  // ELK があってもなくても、制約の適用は必ず通す。
  // ELK は「どこに置くか」だけを決め、§7 の制約はこのポストパスが最終決定する。
  finalize(built.root, drawing, built.ctx.settings, issues, model, finalizeOptions);
  return toDiagram(built.root);
}

/**
 * ELK.js で置き直してから制約を適用する (仕様書 §12)。
 *
 * ELK が失敗しても素朴な配置のまま返す。図が出ないより、
 * 質が落ちてでも出る方がよい (§8 best-effort)。
 */
export async function layoutDiagramWithElk(
  model: SemanticModel,
  drawing: DrawingJson,
  issues: IssueCollector,
  elk: { layout(graph: ElkNode): Promise<ElkNode> },
  options: LayoutOptions = {},
): Promise<DiagramLayout | undefined> {
  if (resolveLayoutSettings(drawing).manualCoordinates) {
    return layoutDiagram(model, drawing, issues, options);
  }
  resetRoutingCoverage();

  const built = buildTree(model, drawing, issues, options);
  if (!built) return undefined;

  try {
    await applyElkLayout(built.root, () => elk, { settings: built.ctx.settings });
  } catch (e) {
    issues.warn({
      scope: 'document',
      code: 'elk-layout-failed',
      message: `ELK による配置に失敗した: ${e instanceof Error ? e.message : String(e)}`,
      action: 'fallback',
    });
  }

  finalize(built.root, drawing, built.ctx.settings, issues, model);
  return toDiagram(built.root);
}

function buildTree(
  model: SemanticModel,
  drawing: DrawingJson,
  issues: IssueCollector,
  options: LayoutOptions,
): { root: LayoutNode; ctx: LayoutContext } | undefined {
  // ドリルダウン中は起点 Module が topModule と異なる (仕様書 §5.1)
  const rootName = options.rootModule ?? model.topModule;
  const top = model.modules.get(rootName);
  if (!top) {
    issues.error({
      scope: 'document',
      code: 'layout-no-top-module',
      message: `Module "${rootName}" を配置できない`,
      action: 'skip',
    });
    return undefined;
  }

  const ctx: LayoutContext = {
    model,
    settings: resolveLayoutSettings(drawing),
    symbolStyle: resolveSymbolStyle(drawing),
    drawing,
    issues,
    options,
  };

  return { root: layoutModule(ctx, top, 0, undefined, new Set()), ctx };
}

export function toDiagram(root: LayoutNode): DiagramLayout {
  return { root, size: { w: root.rect.w, h: root.rect.h }, flat: flatten(root) };
}

/**
 * R6: positional-only edit (drag/resize commit) のとき、`refitModules()` の
 * 子要素再パッキング (dx/dy 一律 translate) をスキップし、フレームの成長のみで
 * 対応する。これが無いと ELK を止めても drag のたびに全ての子要素が
 * 内側余白の起点へ再センタリングされ、無関係な symbol まで動いてしまう
 * (R6_INTERACTION_SEPARATION_DESIGN.md §2.2 参照 — refitModules() が真因)。
 */
export interface FinalizeOptions {
  /** 通常の図形移動/リサイズではModule枠を再計算しない。 */
  skipModuleRefit?: boolean;
  preserveChildPositions?: boolean;
}

/**
 * 制約ポストパス → 原点合わせ → 配線の引き直し。
 * ELK を通した後にも同じ処理が要るので切り出してある。
 */
export function finalize(
  root: LayoutNode,
  drawing: DrawingJson,
  settings: LayoutSettings,
  issues: IssueCollector,
  model: SemanticModel,
  finalizeOptions?: FinalizeOptions,
): void {
  const allConstraints = drawing.layoutConstraints ?? [];
  // route-via は Net 対象で LayoutNode 対象ではないため、ノード向けの適用からは除外し
  // applyRouteViaConstraints() で Semantic Model 側へ直接反映する
  const nodeConstraints = allConstraints.filter((c) => c.type !== 'route-via');

  applyConstraints(root, nodeConstraints, settings, issues, {
    waivers: overlapWaiversOf(model),
  });

  // 制約で子が動いた結果、枠に収まらなくなることがある。
  // 仕様書 §7.3 の overflow 設定に従って枠を測り直す
  if (!settings.manualCoordinates && !finalizeOptions?.skipModuleRefit) {
    refitModules(root, settings, issues, finalizeOptions?.preserveChildPositions ?? false);
  }

  // Net の経由点 (route-via) は配線を引き直す前に反映する
  applyRouteViaConstraints(model.modules, allConstraints, issues);

  // layout.json (v2, 指示B) の Net 手動経路。route-via より後に適用し、
  // 指示書 §5.4 の「layout.json の個別 Override が最優先」を満たす
  const layoutNetOverrides = drawing['layoutNetOverrides'] as
    | Record<string, { x: number; y: number }[]>
    | undefined;
  if (layoutNetOverrides) {
    applyLayoutNetWaypoints(model.modules, new Map(Object.entries(layoutNetOverrides)));
  }

  // 位置が確定してから配線を引き直す。先に引くと端点がずれる
  if (!settings.manualCoordinates && settings.routing.mode !== 'manual') {
    rerouteAll(root, { model, settings, symbolStyle: resolveSymbolStyle(drawing), drawing, issues, options: {} });
  }

  // 最上位を原点へ。制約で負の座標へ動いていることがある
  const box = contentBox(root);
  translate(root, -box.x, -box.y);
  root.rect = { ...root.rect, w: Math.max(root.rect.w, box.w), h: Math.max(root.rect.h, box.h) };
}

/**
 * 展開 Module の枠を、実際の子の位置に合わせて測り直す (仕様書 §7.3)。
 *
 * 制約 (§7.1) は子を自由に動かすので、先に決めた枠のままでは
 * 内側余白が保てなくなる。子から親へ (post-order) 積み上げ直す。
 *
 * overflow の扱い:
 *   expand-container … 枠を広げて余白を保つ (既定)
 *   report-conflict  … 枠を変えず、収まらないことを Issue として報告する
 *   reflow           … 枠を拡張せず、子を内側領域へ決定的に再配置する
 *
 * @param preserveChildPositions R6: true の場合、子を内側余白の起点へ
 *   再パッキング (一律 translate) しない。フレームを子の現在位置に合わせて
 *   growのみで対応する (子が既に contentX/contentY より内側にある場合のみ。
 *   そうでなければ安全側に倒れて従来通り再パッキングする)。
 *   drag/resize commit で無関係な symbol まで動いてしまう問題の対策
 *   (R6_INTERACTION_SEPARATION_DESIGN.md §2.2)。
 */
function refitModules(
  node: LayoutNode,
  settings: LayoutSettings,
  issues: IssueCollector,
  preserveChildPositions = false,
): void {
  for (const c of node.children) refitModules(c, settings, issues, preserveChildPositions);

  if (node.kind !== 'module-expanded' || node.children.length === 0) return;

  const pad = settings.contentPadding;
  const box = boundingBox(node.children);
  const contentX = node.rect.x + pad.left;
  const contentY = node.rect.y + node.headerHeight + pad.top;

  // R6: 子が既に内側余白の内側にあるなら、再パッキングせずフレームの成長だけで
  // 対応できる。子の絶対位置を一切動かさないため、無関係な symbol は不変。
  if (preserveChildPositions && box.x >= contentX - 0.01 && box.y >= contentY - 0.01) {
    const neededGrowOnly = {
      w: box.x + box.w - node.rect.x + pad.right,
      h: box.y + box.h - node.rect.y + pad.bottom,
    };
    const fitsGrowOnly =
      neededGrowOnly.w <= node.rect.w + 0.01 && neededGrowOnly.h <= node.rect.h + 0.01;
    if (!fitsGrowOnly) {
      node.rect = {
        ...node.rect,
        w: Math.max(neededGrowOnly.w, node.rect.w),
        h: Math.max(neededGrowOnly.h, node.rect.h),
      };
      const ports = [...node.ports.values()].map((p) => p.port);
      node.ports.clear();
      placeModulePorts(settings, node, ports);
    }
    return;
  }

  const needed = {
    w: pad.left + box.w + pad.right,
    h: node.headerHeight + pad.top + box.h + pad.bottom,
  };
  const fits = needed.w <= node.rect.w + 0.01 && needed.h <= node.rect.h + 0.01;

  if (!fits && settings.overflow === 'report-conflict') {
    issues.warn({
      scope: 'module',
      code: 'content-overflow',
      message: `Module "${node.moduleName ?? node.instanceName}" の内容が枠に収まらない (必要 ${Math.round(needed.w)}×${Math.round(needed.h)}、現在 ${Math.round(node.rect.w)}×${Math.round(node.rect.h)})`,
      action: 'force-render',
      entityId: node.id,
      moduleName: node.moduleName,
    });
    // 枠は変えない。溢れたまま描いて問題を見せる
    return;
  }

  if (!fits && settings.overflow === 'reflow') {
    reflowChildren(node, settings);
    issues.info({
      scope: 'module',
      code: 'overflow-reflow-applied',
      message: `Module "${node.moduleName ?? node.instanceName}" の内容を既存の枠内へ再配置した`,
      action: 'none',
      entityId: node.id,
    });
    return;
  }

  // 子を内側余白の起点へ寄せ直し、枠をその大きさに合わせる
  const dx = contentX - box.x;
  const dy = contentY - box.y;
  for (const c of node.children) translate(c, dx, dy);

  node.rect = {
    ...node.rect,
    w: Math.max(needed.w, 120),
    h: Math.max(needed.h, 60),
  };

  // 枠が変わったので Port を置き直す
  const ports = [...node.ports.values()].map((p) => p.port);
  node.ports.clear();
  placeModulePorts(settings, node, ports);
}

/** Reflow children inside an existing Module frame without resizing the frame. */
function reflowChildren(node: LayoutNode, settings: LayoutSettings): void {
  const pad = settings.contentPadding;
  const left = node.rect.x + pad.left;
  const top = node.rect.y + node.headerHeight + pad.top;
  const right = node.rect.x + node.rect.w - pad.right;
  const gap = settings.spacing.node;

  let x = left;
  let y = top;
  let rowHeight = 0;
  for (const child of node.children) {
    if (x > left && x + child.rect.w > right + 0.01) {
      x = left;
      y += rowHeight + gap;
      rowHeight = 0;
    }
    translate(child, x - child.rect.x, y - child.rect.y);
    x += child.rect.w + gap;
    rowHeight = Math.max(rowHeight, child.rect.h);
  }
}

/** 全階層の配線を引き直す。 */
function rerouteAll(node: LayoutNode, ctx: LayoutContext): void {
  if (node.moduleName) {
    const module = ctx.model.modules.get(node.moduleName);
    if (module) node.edges = routeNets(ctx, module, node);
  }
  for (const c of node.children) rerouteAll(c, ctx);
}

/**
 * R6/R8: 再配線のみを行う公開コマンド (docs/10_ACCEPTANCE_TESTS.md §F)。
 *
 * 既存のツリーの `rect` (Symbol position/Module bounds) には一切触れず、
 * `edges` (配線経路) だけを引き直す。`applyConstraints`/`refitModules` を
 * 再度通さないため、位置は完全に不変であることが保証される
 * (§F「Symbol positions byte-for-byte/coordinate-equal」「Module bounds不変」)。
 */
export function rerouteOnly(
  layout: DiagramLayout,
  model: SemanticModel,
  settings: LayoutSettings,
  drawing: DrawingJson,
  issues: IssueCollector,
): DiagramLayout {
  rerouteAll(layout.root, {
    model,
    settings,
    symbolStyle: resolveSymbolStyle(drawing),
    drawing,
    issues,
    options: {},
  });
  return toDiagram(layout.root);
}

/** 枠と、はみ出した子を含めた外接矩形。 */
function contentBox(root: LayoutNode): Rect {
  const all = flatten(root);
  let minX = root.rect.x;
  let minY = root.rect.y;
  let maxX = root.rect.x + root.rect.w;
  let maxY = root.rect.y + root.rect.h;
  for (const n of all) {
    minX = Math.min(minX, n.rect.x);
    minY = Math.min(minY, n.rect.y);
    maxX = Math.max(maxX, n.rect.x + n.rect.w);
    maxY = Math.max(maxY, n.rect.y + n.rect.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** circuit の waivers から、重なり Waiver を取り出す (仕様書 §7.3)。 */
function overlapWaiversOf(model: SemanticModel): OverlapWaiver[] {
  const out: OverlapWaiver[] = [];
  for (const w of model.waivers) {
    if (w.code !== undefined && w.code !== 'symbol-overlap') continue;
    const pair = w.path && w.path.length >= 2 ? [w.path[0]!, w.path[1]!] : [w.from, w.to];
    if (typeof pair[0] === 'string' && typeof pair[1] === 'string') {
      out.push({ a: pair[0], b: pair[1], reason: String(w.reason ?? '') });
    }
  }
  return out;
}

// ---------------------------------------------------------------- Module

/**
 * 1つの Module を展開配置する。返す rect は原点基準の内部座標で、
 * 親が最終位置へ平行移動する。
 */
function layoutModule(
  ctx: LayoutContext,
  module: ModuleModel,
  depth: number,
  instanceSymbol: SymbolModel | undefined,
  ancestors: ReadonlySet<string>,
  depthBudget?: number,
): LayoutNode {
  const s = ctx.settings;
  const nextAncestors = new Set(ancestors).add(module.name);

  // --- 子ノードを作る -----------------------------------------------------
  const detail = ctx.options.detailLevel ?? 'rtl';
  const children: LayoutNode[] = [];

  for (const symbol of module.symbols) {
    if (!symbol.enabled) continue;

    // Detail Level に満たない Symbol は描かない (仕様書 §5.2)。
    // 論理接続は意味モデルに残るので、Validation と CDC 検査は続く
    if (!visibleAtDetail(symbol, detail)) continue;

    const node = ctx.issues.isolate(
      'layout-nodes',
      { scope: 'symbol', entityId: symbol.id, moduleName: module.name },
      () => layoutSymbol(ctx, symbol, depth + 1, nextAncestors, depthBudget),
    );
    if (!node) continue;

    // inline は枠を描かず、中身を親へ直接ぶら下げる (§5.1)
    if (node.kind === 'module-expanded' && node.symbol.presentation.mode === 'inline') {
      children.push(...node.children);
    } else {
      children.push(node);
    }
  }

  // --- 層を割り当てて並べる -----------------------------------------------
  placeChildren(ctx, module, children);

  // --- 内容の外接矩形から Module のサイズを決める -------------------------
  const content = boundingBox(children);
  const innerW = Math.max(content.w, 120);
  const innerH = Math.max(content.h, 60);

  const contentLeft = s.contentPadding.left;
  // 仕様書 §5.1: 内側余白は Header 下から測る
  const contentTop = s.headerHeight + s.contentPadding.top;

  // 子を content 原点へ寄せる
  for (const c of children) {
    translate(c, contentLeft - content.x, contentTop - content.y);
  }

  const frameW = contentLeft + innerW + s.contentPadding.right;
  const frameH = contentTop + innerH + s.contentPadding.bottom;

  const node: LayoutNode = {
    id: instanceSymbol?.id ?? `$module:${module.name}`,
    instanceName: instanceSymbol?.instanceName ?? module.name,
    kind: 'module-expanded',
    symbol: instanceSymbol ?? syntheticSymbol(module),
    rect: { x: 0, y: 0, w: frameW, h: frameH },
    depth,
    ports: new Map(),
    children,
    edges: [],
    moduleName: module.name,
    headerHeight: s.headerHeight,
  };

  // --- 自身の Port を枠へ配置 ---------------------------------------------
  placeModulePorts(ctx.settings, node, module.ports);

  // --- 内部配線 -----------------------------------------------------------
  node.edges = routeNets(ctx, module, node);

  return node;
}

/** Module Definition から作る仮の Symbol。最上位 Module には Instance が無いため。 */
function syntheticSymbol(module: ModuleModel): SymbolModel {
  return {
    id: `$module:${module.name}`,
    type: 'module',
    instanceName: module.name,
    moduleName: module.name,
    properties: {},
    ports: module.ports,
    portsByName: module.portsByName,
    presentation: { mode: 'expanded' },
    enabled: true,
    portsUnknown: false,
  };
}

// ---------------------------------------------------------------- Symbol

function layoutSymbol(
  ctx: LayoutContext,
  symbol: SymbolModel,
  depth: number,
  ancestors: ReadonlySet<string>,
  parentBudget: number | undefined,
): LayoutNode {
  // Placeholder は展開せず、そのまま箱として置く (仕様書 §8)
  if (symbol.placeholder) {
    return placeholderNode(ctx, symbol, depth);
  }

  if (symbol.type !== 'module' || !symbol.moduleName) {
    return collapsedNode(ctx, symbol, depth);
  }

  const child = ctx.model.modules.get(symbol.moduleName);
  if (!child) return collapsedNode(ctx, symbol, depth);

  if (ancestors.has(child.name)) {
    // 循環は意味モデルで検出済みだが、配置側でも二重に守る
    ctx.issues.warn({
      scope: 'symbol',
      code: 'layout-cycle-guard',
      message: `"${symbol.instanceName}" の展開が循環するため collapsed で描いた`,
      action: 'fallback',
      entityId: symbol.id,
    });
    return collapsedNode(ctx, symbol, depth);
  }

  const mode = presentationMode(ctx, symbol);
  const symbolDepth =
    typeof symbol.presentation.depth === 'number' ? symbol.presentation.depth : undefined;

  const decision = decidePresentation(mode, depth, {
    depth: symbolDepth ?? parentBudget,
    maxDepth: ctx.options.maxDepth ?? 8,
  });

  if (!decision.expand) return collapsedNode(ctx, symbol, depth, mode);

  const budget = remainingDepth(mode, parentBudget, symbolDepth);
  const node = layoutModule(ctx, child, depth, symbol, ancestors, budget);
  // inline は親側で中身を吸い上げる。判定用にモードを残しておく
  node.symbol = { ...node.symbol, presentation: { ...node.symbol.presentation, mode } };
  return node;
}

function presentationMode(ctx: LayoutContext, symbol: SymbolModel): ModulePresentationMode {
  const override = ctx.options.presentationOverrides?.[symbol.id];
  const raw = override ?? symbol.presentation.mode ?? 'collapsed';
  return raw as ModulePresentationMode;
}

/** Symbol ライブラリで描くノード。Module の collapsed / blackbox もここへ来る。 */
function collapsedNode(
  ctx: LayoutContext,
  symbol: SymbolModel,
  depth: number,
  mode?: ModulePresentationMode,
): LayoutNode {
  const override = sizeOverrideFor(ctx, symbol);
  // legend は Connection Class から自動生成する (仕様書 §5.3)。
  // JSON に entries が書かれていればそちらを優先する
  const properties =
    symbol.type === 'module'
      ? modulePropsFor(symbol, mode === 'blackbox')
      : symbol.type === 'legend' && !Array.isArray(symbol.properties['entries'])
        ? { ...symbol.properties, ...legendProps(buildLegend(ctx.model, ctx.settings)) }
        : symbol.properties;

  const instance = instantiate(
    { type: symbol.type, variant: symbol.variant, properties },
    styleOverrideFor(ctx, symbol),
    override,
  );

  if (!instance) {
    ctx.issues.warn({
      scope: 'symbol',
      code: 'layout-unknown-symbol',
      message: `Symbol "${symbol.instanceName}" (${symbol.type}/${symbol.variant ?? 'default'}) を描画できない`,
      action: 'placeholder',
      entityId: symbol.id,
    });
    return placeholderNode(ctx, symbol, depth);
  }

  const rotation = (ctx.settings.symbolRotations[symbol.id] ?? 0) as 0 | 90 | 180 | 270;
  const renderedInstance = rotateSymbolInstance(instance, rotation);

  const node: LayoutNode = {
    id: symbol.id,
    instanceName: symbol.instanceName,
    kind: symbol.type === 'module' ? 'module-collapsed' : 'symbol',
    symbol,
    rect: { x: 0, y: 0, w: renderedInstance.size.w, h: renderedInstance.size.h },
    depth,
    instance: renderedInstance,
    ports: new Map(),
    children: [],
    edges: [],
    headerHeight: 0,
    rotation,
    zIndex: ctx.drawing.symbolPlacements?.find((placement) => (placement.instanceId ?? placement.id) === symbol.id)?.zIndex,
  };
  if (symbol.moduleName) node.moduleName = symbol.moduleName;
  if (mode) node.symbol = { ...symbol, presentation: { ...symbol.presentation, mode } };

  // Symbol ライブラリのアンカーをそのまま配置とする。
  // collapsed なので inner と outer は同一点。
  // Routing v2 symbols は computeConnectionPinGeometry で normal/minimumLead を計算する。
  for (const anchor of renderedInstance.ports) {
    const port = symbol.portsByName.get(anchor.name);
    if (!port) continue;

    const geometry =
      renderedInstance.routingGeometryVersion === 2
        ? computeConnectionPinGeometry(anchor)
        : undefined;

    // v2 ポートの場合、validator を通して normal/minimumLead の完全性を検証
    if (geometry) {
      const pin: PortAnchor = { ...anchor, ...geometry };
      assertRoutingV2PortComplete(pin);
    }

    node.ports.set(anchor.name, {
      port,
      side: anchor.side,
      outer: { ...anchor.at },
      inner: { ...anchor.at },
      visible: visibilityOf(ctx.settings, port.role) !== 'hidden',
      ...(geometry ? { normal: geometry.normal, minimumLead: geometry.minimumLead } : {}),
    });
  }

  return node;
}

/** collapsed Module の箱に、Port 一覧を props として渡す。 */
function modulePropsFor(symbol: SymbolModel, blackbox = false): Record<string, unknown> {
  return {
    ...symbol.properties,
    moduleName: symbol.moduleName ?? '',
    instanceName: symbol.instanceName,
    // blackbox は「中身を見せない」の意思表示なので、箱にもそれと分かる印を出す
    blackbox,
    ports: symbol.ports.map((p) => ({
      name: p.name,
      displayName: p.displayName,
      direction: p.direction,
      width: p.width,
      role: p.role,
      side: p.side,
      order: p.order,
    })),
  };
}

function placeholderNode(ctx: LayoutContext, symbol: SymbolModel, depth: number): LayoutNode {
  const reason = placeholderReason(symbol);
  const instance = instantiate(
    {
      type: 'module',
      variant: '$placeholder',
      properties: { instanceName: symbol.instanceName, reason },
    },
    ctx.symbolStyle,
  )!;

  return {
    id: symbol.id,
    instanceName: symbol.instanceName,
    kind: 'placeholder',
    symbol,
    rect: { x: 0, y: 0, w: instance.size.w, h: instance.size.h },
    depth,
    instance,
    ports: new Map(),
    children: [],
    edges: [],
    headerHeight: 0,
  };
}

function placeholderReason(symbol: SymbolModel): string {
  switch (symbol.placeholder?.kind) {
    case 'cyclic-hierarchy':
      return '循環参照';
    case 'missing-module':
      return `Module 未定義: ${symbol.placeholder.moduleName}`;
    case 'unknown-symbol':
      return `未知の Symbol: ${symbol.placeholder.type}`;
    default:
      return '描画不能';
  }
}

/**
 * symbolOverrides から Instance 単位の fill/stroke/stroke-width 上書きを取り出し、
 * `ctx.symbolStyle` (Document 全体で共有される既定値) に対して該当 category だけを
 * 差し替えた `SymbolStyle` を返す。上書きが無ければ `ctx.symbolStyle` をそのまま返す
 * (毎回複製しない — 大半の Symbol には Instance 単位の Style 上書きが無いため)。
 *
 * `compile.ts` の `applyInstanceStyleOverrides` が `#id { fill: ...; stroke: ...; }`
 * (SSS の Instance 単位 Rule、cascade.ts の `stableId` origin) をここで読む形へ
 * 書き出す。Phase 11 §11.0 監査で判明した「Instance 単位 Style Rule が
 * Parser/Cascade/Serializer までは通るが描画に一切反映されない」Orphan を解消する。
 */
function styleOverrideFor(ctx: LayoutContext, symbol: SymbolModel): SymbolStyle {
  const raw = ctx.drawing.symbolOverrides?.[symbol.id] as
    | { fill?: string; stroke?: string; strokeWidth?: number }
    | undefined;
  if (!raw || (raw.fill === undefined && raw.stroke === undefined && raw.strokeWidth === undefined)) {
    return ctx.symbolStyle;
  }
  const category = (FILL_CATEGORY[symbol.type] ?? symbol.type) as keyof SymbolStyle['fills'];
  const base = ctx.symbolStyle;
  return {
    ...base,
    fills: raw.fill !== undefined ? { ...base.fills, [category]: raw.fill } : base.fills,
    strokes: raw.stroke !== undefined ? { ...base.strokes, [category]: raw.stroke } : base.strokes,
    strokeWidths:
      raw.strokeWidth !== undefined ? { ...base.strokeWidths, [category]: raw.strokeWidth } : base.strokeWidths,
  };
}

/** symbolOverrides からサイズ指定を取り出す (仕様書 §7.2)。 */
function sizeOverrideFor(ctx: LayoutContext, symbol: SymbolModel): SizeOverride | undefined {
  const bySymbol = ctx.drawing.symbolOverrides?.[symbol.id] as SizeOverride | undefined;
  if (bySymbol?.size || bySymbol?.aspectRatio) return bySymbol;

  // type 別 → Document 全体、の順に緩める
  const byType = (ctx.drawing.symbols as Record<string, unknown> | undefined)?.[symbol.type] as
    | SizeOverride
    | undefined;
  if (byType?.size) return byType;

  const doc = ctx.drawing.symbols?.defaultSize;
  if (doc && doc.mode === 'percent' && doc.scale !== undefined && doc.scale !== 100) {
    return { size: doc, aspectRatio: ctx.drawing.symbols?.aspectRatio };
  }
  return undefined;
}

// ---------------------------------------------------------------- 層別配置

/**
 * Net の向きから層を決め、左から右へ並べる。
 *
 * 出力 → 入力の辺で有向グラフを作り、最長路で層を割り当てる。
 * 循環があっても訪問済み集合で打ち切るので停止する。
 */
function placeChildren(ctx: LayoutContext, module: ModuleModel, children: LayoutNode[]): void {
  if (children.length === 0) return;

  const byInstance = new Map(children.map((c) => [c.instanceName, c]));
  const successors = buildGraph(module, byInstance);
  const layers = assignLayers(children, successors);

  const s = ctx.settings;
  const groups = new Map<number, LayoutNode[]>();
  for (const c of children) {
    const l = layers.get(c.instanceName) ?? 0;
    const list = groups.get(l) ?? [];
    list.push(c);
    groups.set(l, list);
  }

  const sortedLayers = [...groups.keys()].sort((a, b) => a - b);

  // 各層の高さを求め、最も高い層に合わせて縦中央揃えにする
  const layerHeights = sortedLayers.map((l) => {
    const nodes = groups.get(l)!;
    return nodes.reduce((sum, n) => sum + n.rect.h, 0) + (nodes.length - 1) * s.spacing.node;
  });
  const maxHeight = Math.max(...layerHeights, 0);

  let x = 0;
  sortedLayers.forEach((l, i) => {
    const nodes = groups.get(l)!;
    const layerW = Math.max(...nodes.map((n) => n.rect.w));
    let y = (maxHeight - layerHeights[i]!) / 2;

    for (const n of nodes) {
      // 層内では横中央揃え。幅の違うシンボルが混在しても軸が揃う
      translate(n, x + (layerW - n.rect.w) / 2 - n.rect.x, y - n.rect.y);
      y += n.rect.h + s.spacing.node;
    }
    x += layerW + s.spacing.layer;
  });
}

/** 出力側インスタンス → 入力側インスタンスの隣接表を作る。 */
function buildGraph(
  module: ModuleModel,
  byInstance: ReadonlyMap<string, LayoutNode>,
): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();

  for (const net of module.nets) {
    if (!net.enabled) continue;

    const sources: string[] = [];
    const sinks: string[] = [];

    for (const e of net.endpoints) {
      if (e.target.kind === 'self-port') {
        // Module 入力は左端の源、Module 出力は右端の吸い込み
        continue;
      }
      const name = e.endpoint.instance;
      if (!byInstance.has(name)) continue;

      const direction =
        e.target.kind === 'symbol-port' ? e.target.port.direction : guessDirection(e.endpoint.port);
      if (direction === 'output') sources.push(name);
      else sinks.push(name);
    }

    for (const from of sources) {
      for (const to of sinks) {
        if (from === to) continue;
        const set = out.get(from) ?? new Set();
        set.add(to);
        out.set(from, set);
      }
    }
  }

  return out;
}

/** Port 一覧が未確定なときの向き推定。名前の慣用に頼る最後の手段。 */
function guessDirection(portName: string): 'input' | 'output' {
  return /^(q|y|o|out|dout|gclk|rdata)/i.test(portName) ? 'output' : 'input';
}

/** 最長路で層を割り当てる。循環は訪問中集合で打ち切る。 */
function assignLayers(
  children: readonly LayoutNode[],
  successors: ReadonlyMap<string, Set<string>>,
): Map<string, number> {
  const layer = new Map<string, number>();
  const visiting = new Set<string>();

  const visit = (name: string): number => {
    const cached = layer.get(name);
    if (cached !== undefined) return cached;
    if (visiting.has(name)) return 0; // 循環: これ以上たどらない

    visiting.add(name);
    let depth = 0;
    for (const [from, tos] of successors) {
      if (tos.has(name)) depth = Math.max(depth, visit(from) + 1);
    }
    visiting.delete(name);
    layer.set(name, depth);
    return depth;
  };

  for (const c of children) visit(c.instanceName);
  return layer;
}

// ---------------------------------------------------------------- Module Port

/**
 * Module 自身の Port を枠へ配置する (仕様書 §4.4)。
 *
 * inset-tab は枠内側へ隙間0で密着し、外部接続点は Module 境界、
 * 内部接続点は Tab の内端になる。この2点があるので、階層をまたぐ配線が
 * 枠を突き抜けない。
 */
function placeModulePorts(s: LayoutSettings, node: LayoutNode, ports: readonly PortModel[]): void {
  const bySide = new Map<Side, PortModel[]>();

  for (const port of ports) {
    const side = port.side ?? defaultSide(port);
    const list = bySide.get(side) ?? [];
    list.push(port);
    bySide.set(side, list);
  }

  const depth = s.portPresentation === 'inset-tab' ? s.portMarker.depth : 0;
  const gap = s.portGap;

  for (const [side, list] of bySide) {
    // order 指定があればそれに従う
    const sorted = [...list].sort(
      (a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER),
    );

    const positions = modulePortPositions(s, node.rect, side, sorted.length, node.headerHeight);

    sorted.forEach((port, i) => {
      const manual = s.portPlacements[`${node.moduleName ?? node.instanceName}.${port.name}`];
      const alongPosition = manual
        ? (side === 'left' || side === 'right' ? manual.y - node.rect.y : manual.x - node.rect.x)
        : positions[i]!;
      const { outer, inner } = portPoints(node.rect, side, alongPosition, depth + gap);
      node.ports.set(port.name, {
        port,
        side,
        outer,
        inner,
        visible: visibilityOf(s, port.role) !== 'hidden',
        normal: inwardNormal(side),
        minimumLead: Math.max(
          DEFAULT_ROUTING_POLICY.modulePortLead,
          port.role === 'clock'
            ? DEFAULT_ROUTING_POLICY.minimumLead.clock
            : port.role === 'reset'
              ? DEFAULT_ROUTING_POLICY.minimumLead.reset
              : DEFAULT_ROUTING_POLICY.minimumLead.default,
        ),
      });
    });
  }
}

function rotateSymbolInstance(instance: SymbolInstance, rotation: 0 | 90 | 180 | 270): SymbolInstance {
  if (rotation === 0) return instance;
  const w = instance.size.w;
  const h = instance.size.h;
  const point = (p: Point): Point => {
    switch (rotation) {
      case 90: return { x: h - p.y, y: p.x };
      case 180: return { x: w - p.x, y: h - p.y };
      case 270: return { x: p.y, y: w - p.x };
    }
  };
  const side = (value: Side): Side => {
    const sides: Side[] = ['left', 'top', 'right', 'bottom'];
    const index = sides.indexOf(value);
    return index < 0 ? value : sides[(index + rotation / 90) % 4]!;
  };
  const transform = rotation === 90
    ? `translate(${h} 0) rotate(90)`
    : rotation === 180
      ? `translate(${w} ${h}) rotate(180)`
      : `translate(0 ${w}) rotate(270)`;
  return {
    ...instance,
    size: rotation === 90 || rotation === 270 ? { w: h, h: w } : instance.size,
    ports: instance.ports.map((port) => ({ ...port, at: point(port.at), side: side(port.side) })),
    node: { tag: 'g', attrs: { transform }, children: [instance.node] },
  };
}

/**
 * Return deterministic positions along one module edge.
 *
 * Module ports are layout anchors, not free-floating symbols: when snapping is
 * enabled their coordinate along the edge must be on the routing grid, while
 * the edge coordinate itself must remain exactly on the frame.  `portPitch`
 * is treated as the requested minimum spacing; dense groups are compressed
 * only when the available edge cannot accommodate that spacing.
 */
function modulePortPositions(
  s: LayoutSettings,
  rect: Rect,
  side: Side,
  count: number,
  headerHeight: number,
): number[] {
  if (count === 0) return [];

  const along = side === 'left' || side === 'right' ? rect.h - headerHeight : rect.w;
  const origin = side === 'left' || side === 'right' ? headerHeight : 0;
  const absoluteOrigin = (side === 'left' || side === 'right' ? rect.y : rect.x) + origin;
  const grid = Math.max(0.0001, s.routingGrid);
  const pitch = Math.max(grid, s.portPitch);
  const margin = Math.min(pitch, along / (count + 1));
  const usable = Math.max(0, along - margin * 2);
  const requestedStep = count > 1 ? Math.min(pitch, usable / (count - 1)) : 0;

  return Array.from({ length: count }, (_, i) => {
    const raw = count === 1 ? origin + along / 2 : origin + margin + requestedStep * i;
    // Snap the coordinate along the edge only. The perpendicular coordinate
    // is still supplied by portPoints() as the exact frame boundary.
    const snapped = s.view.snapToGrid ? Math.round((absoluteOrigin + raw - origin) / grid) * grid - (absoluteOrigin - origin) : raw;
    const min = origin;
    const max = origin + along;
    return Math.min(max, Math.max(min, snapped));
  });
}

function inwardNormal(side: Side): { x: number; y: number } {
  switch (side) {
    case 'left': return { x: 1, y: 0 };
    case 'right': return { x: -1, y: 0 };
    case 'top': return { x: 0, y: 1 };
    case 'bottom':
    case 'bottom-left':
    case 'bottom-right': return { x: 0, y: -1 };
  }
}

function defaultSide(port: PortModel): Side {
  if (port.direction === 'output') return 'right';
  return 'left';
}

/**
 * 枠上の位置。縦方向は Header を避けて分布させる。
 * outer は枠線上、inner は Tab の内端。
 */
function portPoints(
  rect: Rect,
  side: Side,
  alongPosition: number,
  inset: number,
): { outer: Point; inner: Point } {
  // rect は図全体の座標系。枠を測り直した後にも呼ばれるので原点を足す
  const ox = rect.x;
  const oy = rect.y;
  const y = oy + alongPosition;
  const x = ox + alongPosition;

  switch (side) {
    case 'left':
      return { outer: { x: ox, y }, inner: { x: ox + inset, y } };
    case 'right':
      return { outer: { x: ox + rect.w, y }, inner: { x: ox + rect.w - inset, y } };
    case 'top':
      return { outer: { x, y: oy }, inner: { x, y: oy + inset } };
    case 'bottom':
      return { outer: { x, y: oy + rect.h }, inner: { x, y: oy + rect.h - inset } };
    case 'bottom-left':
      return {
        outer: { x: ox + alongPosition, y: oy + rect.h },
        inner: { x: ox + alongPosition, y: oy + rect.h - inset },
      };
    case 'bottom-right':
      return {
        outer: { x: ox + alongPosition, y: oy + rect.h },
        inner: { x: ox + alongPosition, y: oy + rect.h - inset },
      };
  }
}

function boundingBox(nodes: readonly LayoutNode[]): Rect {
  if (nodes.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.rect.x);
    minY = Math.min(minY, n.rect.y);
    maxX = Math.max(maxX, n.rect.x + n.rect.w);
    maxY = Math.max(maxY, n.rect.y + n.rect.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export { frameStyleFor, boundingBox };
export type { LayoutEdge, LayoutNode, PortPlacement, DiagramLayout };
