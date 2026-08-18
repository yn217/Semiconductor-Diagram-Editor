/**
 * Render API (LLM連携仕様書 Phase 7/8 相当)。
 *
 *   Semantic Model → Layout (layoutDiagram, Core と共有) → Canonical SVG
 *     ├─ render_svg
 *     ├─ Rasterizer (@resvg/resvg-js) → PNG (render_png)
 *     └─ Render Scene (renderScene.ts) → Element Map (get_element_map/get_element_at/get_elements_in_rect)
 *
 * SVG と PNG で描画ロジックを二重化しない。PNG は SVG 文字列をそのまま
 * ラスタライズするだけで、座標計算はしない。Element Map も Renderer が
 * 実際に使う LayoutNode/LayoutEdge の座標をそのまま使う (再計算しない)。
 *
 * renderId は `projectRevision + rootModule + options` から決定的に導出する
 * (sha256 の先頭32桁)。同一 revision・同一 options なら同一 renderId になり、
 * Document 変更後は必ず別の renderId になる。render_svg と render_png を同じ
 * options で呼んでも同じ renderId を指す (= 同じ Render Snapshot を共有する)。
 *
 * renderId → RenderSnapshot は LRU (最大 MAX_SNAPSHOTS 件) で保持する。
 * 古い renderId で Element Map API を呼んだ場合、Snapshot が残っていれば
 * その Snapshot 時点の内容として応答し (「古い Render への問い合わせ」として
 * 成立させる)、Snapshot が失われていれば明示的に render-not-found を返す。
 * 「曖昧に現在 Document の Element Map へ問い合わせる」ことはしない。
 */

import { createHash } from 'node:crypto';
import { Resvg } from '@resvg/resvg-js';

import { layoutDiagram } from '../../../src/core/layout/layout';
import type { DiagramLayout, LayoutNode } from '../../../src/core/layout/types';
import { resolveLayoutSettings } from '../../../src/core/layout/settings';
import { exportSvg } from '../../../src/core/io/svgExport';
import { IssueCollector } from '../../../src/core/issues/issues';
import type { Point, Rect } from '../../../src/core/model/types';
import { openProject, openProjectWithOverlay, type OpenedProject } from './projectStore';
import { getDraftFileOverlay } from './draftStore';
import {
  buildRenderScene,
  elementsInRect,
  hitTest,
  type ElementHit,
  type ElementMapEntity,
  type RenderScene,
} from './renderScene';

export interface RenderRequestOptions {
  rootModule?: string;
  pixelWidth?: number;
  viewport?: Rect;
}

export interface RenderSnapshot {
  renderId: string;
  projectId: string;
  projectRevision: string;
  rootModule: string;
  options: RenderRequestOptions;
  layout: DiagramLayout;
  scene: RenderScene;
  svg: string;
  documentWidth: number;
  documentHeight: number;
  png?: Buffer;
  pngWidth?: number;
  pngHeight?: number;
  createdAt: number;
}

export type RenderError =
  | { kind: 'not-found'; projectId: string }
  | { kind: 'layout-failed'; message: string }
  | { kind: 'render-not-found'; renderId: string }
  | { kind: 'element-not-found'; renderId: string; stableId: string };

const MAX_SNAPSHOTS = 30;
const snapshots = new Map<string, RenderSnapshot>();

function remember(snapshot: RenderSnapshot): void {
  snapshots.delete(snapshot.renderId);
  snapshots.set(snapshot.renderId, snapshot);
  while (snapshots.size > MAX_SNAPSHOTS) {
    const oldest = snapshots.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    snapshots.delete(oldest);
  }
}

export function getSnapshot(renderId: string): RenderSnapshot | undefined {
  return snapshots.get(renderId);
}

function computeRenderId(projectRevision: string, rootModule: string, options: RenderRequestOptions): string {
  const key = JSON.stringify({
    projectRevision,
    rootModule,
    pixelWidth: options.pixelWidth ?? null,
    viewport: options.viewport ?? null,
  });
  return createHash('sha256').update(key).digest('hex').slice(0, 32);
}

type SnapshotResult = { ok: true; snapshot: RenderSnapshot } | { ok: false; error: RenderError };

async function resolveSnapshot(projectId: string, options: RenderRequestOptions): Promise<SnapshotResult> {
  const opened = await openProject(projectId);
  if (!opened) return { ok: false, error: { kind: 'not-found', projectId } };
  return resolveSnapshotFromOpened(opened, projectId, options);
}

/**
 * Phase 12 (Before/After Render): Draft の Preview 状態 (commit 前、`draftStore.ts` の
 * `getDraftFileOverlay` が返す patch 後テキスト) を実際にレンダリングする。renderId は
 * commit 前の内容から決定的に導出されるため、commit 後の実ファイルに対する renderId
 * とは別物になる — 同じ draft を2回 preview レンダリングしても同じ renderId を指し、
 * commit すると新しい (別の) renderId になる (=「古い画像で誤編集しない」ための
 * revision 安全性を Draft Preview にもそのまま適用している)。
 */
async function resolveDraftSnapshot(draftId: string, options: RenderRequestOptions): Promise<SnapshotResult> {
  const draft = getDraftFileOverlay(draftId);
  if (!draft) return { ok: false, error: { kind: 'not-found', projectId: `draft:${draftId}` } };
  const opened = await openProjectWithOverlay(draft.projectId, draft.overlay);
  if (!opened) return { ok: false, error: { kind: 'not-found', projectId: draft.projectId } };
  return resolveSnapshotFromOpened(opened, draft.projectId, options);
}

async function resolveSnapshotFromOpened(
  opened: OpenedProject,
  projectId: string,
  options: RenderRequestOptions,
): Promise<SnapshotResult> {
  const rootModule = options.rootModule ?? opened.loaded.model.topModule;
  const renderId = computeRenderId(opened.revision, rootModule, options);

  const existing = snapshots.get(renderId);
  if (existing) {
    remember(existing);
    return { ok: true, snapshot: existing };
  }

  const issues = new IssueCollector();
  const layout = layoutDiagram(opened.loaded.model, opened.loaded.resolved.drawing, issues, { rootModule });
  if (!layout) {
    return {
      ok: false,
      error: { kind: 'layout-failed', message: 'layoutDiagram が図を作れなかった (Problems を確認すること)' },
    };
  }

  const settings = resolveLayoutSettings(opened.loaded.resolved.drawing);
  const svg = exportSvg(layout, settings, {
    title: `${opened.info.projectId} (${rootModule})`,
    ...(options.pixelWidth ? { pixelWidth: options.pixelWidth } : {}),
    ...(options.viewport ? { viewport: options.viewport } : {}),
  });
  const scene = buildRenderScene(layout);

  const snapshot: RenderSnapshot = {
    renderId,
    projectId,
    projectRevision: opened.revision,
    rootModule,
    options,
    layout,
    scene,
    svg,
    documentWidth: options.viewport?.w ?? layout.size.w + 48,
    documentHeight: options.viewport?.h ?? layout.size.h + 48,
    createdAt: Date.now(),
  };
  remember(snapshot);
  return { ok: true, snapshot };
}

// ---------------------------------------------------------------- render_svg

export interface RenderSvgResult {
  ok: true;
  renderId: string;
  projectRevision: string;
  rootModule: string;
  svg: string;
}

export async function renderSvg(
  projectId: string,
  options: RenderRequestOptions = {},
): Promise<RenderSvgResult | { ok: false; error: RenderError }> {
  const result = await resolveSnapshot(projectId, options);
  if (!result.ok) return result;
  const s = result.snapshot;
  return { ok: true, renderId: s.renderId, projectRevision: s.projectRevision, rootModule: s.rootModule, svg: s.svg };
}

// ---------------------------------------------------------------- render_png

export interface RenderPngResult {
  ok: true;
  renderId: string;
  projectRevision: string;
  rootModule: string;
  mimeType: 'image/png';
  width: number;
  height: number;
  resourceUri: string;
}

/** SVG (canonical) をラスタライズするだけ。座標計算・別 Renderer は作らない。 */
export async function renderPng(
  projectId: string,
  options: RenderRequestOptions = {},
): Promise<RenderPngResult | { ok: false; error: RenderError }> {
  const result = await resolveSnapshot(projectId, options);
  if (!result.ok) return result;
  const s = result.snapshot;

  if (!s.png) {
    const resvg = new Resvg(s.svg, {
      font: { loadSystemFonts: false },
    });
    const rendered = resvg.render();
    s.png = rendered.asPng();
    s.pngWidth = rendered.width;
    s.pngHeight = rendered.height;
    remember(s);
  }

  return {
    ok: true,
    renderId: s.renderId,
    projectRevision: s.projectRevision,
    rootModule: s.rootModule,
    mimeType: 'image/png',
    width: s.pngWidth!,
    height: s.pngHeight!,
    resourceUri: `schematic://render/${s.renderId}/png`,
  };
}

// ---------------------------------------------------------------- Draft Preview Render (Phase 12: Before/After)

export interface RenderDraftSvgResult {
  ok: true;
  draftId: string;
  renderId: string;
  projectRevision: string;
  rootModule: string;
  svg: string;
}

/**
 * commit 前の Draft (Preview 状態) を SVG としてレンダリングする。`render_svg(projectId)`
 * (commit 前の実ファイル = Before) と組み合わせて Before/After 比較に使う。
 * commit していないので実ファイルには一切触れない。
 */
export async function renderDraftSvg(
  draftId: string,
  options: RenderRequestOptions = {},
): Promise<RenderDraftSvgResult | { ok: false; error: RenderError }> {
  const result = await resolveDraftSnapshot(draftId, options);
  if (!result.ok) return result;
  const s = result.snapshot;
  return {
    ok: true,
    draftId,
    renderId: s.renderId,
    projectRevision: s.projectRevision,
    rootModule: s.rootModule,
    svg: s.svg,
  };
}

export interface RenderDraftPngResult {
  ok: true;
  draftId: string;
  renderId: string;
  projectRevision: string;
  rootModule: string;
  mimeType: 'image/png';
  width: number;
  height: number;
  resourceUri: string;
}

export async function renderDraftPng(
  draftId: string,
  options: RenderRequestOptions = {},
): Promise<RenderDraftPngResult | { ok: false; error: RenderError }> {
  const result = await resolveDraftSnapshot(draftId, options);
  if (!result.ok) return result;
  const s = result.snapshot;

  if (!s.png) {
    const resvg = new Resvg(s.svg, { font: { loadSystemFonts: false } });
    const rendered = resvg.render();
    s.png = rendered.asPng();
    s.pngWidth = rendered.width;
    s.pngHeight = rendered.height;
    remember(s);
  }

  return {
    ok: true,
    draftId,
    renderId: s.renderId,
    projectRevision: s.projectRevision,
    rootModule: s.rootModule,
    mimeType: 'image/png',
    width: s.pngWidth!,
    height: s.pngHeight!,
    resourceUri: `schematic://render/${s.renderId}/png`,
  };
}

// ---------------------------------------------------------------- Element Map (Phase 8)

export interface ElementMapResult {
  ok: true;
  renderId: string;
  projectRevision: string;
  rootModule: string;
  entities: ElementMapEntity[];
  ports: RenderScene['ports'];
  nets: RenderScene['nets'];
}

export function getElementMap(renderId: string): ElementMapResult | { ok: false; error: RenderError } {
  const s = snapshots.get(renderId);
  if (!s) return { ok: false, error: { kind: 'render-not-found', renderId } };
  return {
    ok: true,
    renderId: s.renderId,
    projectRevision: s.projectRevision,
    rootModule: s.rootModule,
    entities: s.scene.entities,
    ports: s.scene.ports,
    nets: s.scene.nets,
  };
}

export interface ElementAtResult {
  ok: true;
  renderId: string;
  projectRevision: string;
  hits: ElementHit[];
}

export function getElementAt(
  renderId: string,
  point: Point,
): ElementAtResult | { ok: false; error: RenderError } {
  const s = snapshots.get(renderId);
  if (!s) return { ok: false, error: { kind: 'render-not-found', renderId } };
  return { ok: true, renderId: s.renderId, projectRevision: s.projectRevision, hits: hitTest(s.scene, point) };
}

export interface ElementsInRectResult {
  ok: true;
  renderId: string;
  projectRevision: string;
  entities: ElementMapEntity[];
}

export function getElementsInRect(
  renderId: string,
  rect: Rect,
): ElementsInRectResult | { ok: false; error: RenderError } {
  const s = snapshots.get(renderId);
  if (!s) return { ok: false, error: { kind: 'render-not-found', renderId } };
  return { ok: true, renderId: s.renderId, projectRevision: s.projectRevision, entities: elementsInRect(s.scene, rect) };
}

// ---------------------------------------------------------------- Caption (Vision Integration の代替: 決定的テキスト記述)

/**
 * LayoutNode から決定的な (画像解析・LLM 呼び出しを一切しない) キャプション文字列を組み立てる。
 * RenderSnapshot が既に持つ `DiagramLayout.flat` の座標・Symbol 情報・Port 一覧をそのままテキスト化するだけで、
 * Renderer/Element Map と同じデータソースを再利用する (二重実装しない、というこのファイル冒頭の方針に合わせる)。
 */
function buildNodeCaption(node: LayoutNode): string {
  const typeVariant = node.symbol.variant ? `${node.symbol.type}/${node.symbol.variant}` : node.symbol.type;
  const parts: string[] = [`${node.instanceName} (${typeVariant})`];
  if (node.moduleName) parts.push(`module: ${node.moduleName}`);
  parts.push(`at (${node.rect.x}, ${node.rect.y}), size ${node.rect.w}×${node.rect.h}`);

  const portNames = [...node.ports.entries()].sort(([a], [b]) => a.localeCompare(b));
  if (portNames.length > 0) {
    const portsStr = portNames.map(([name, placement]) => `${name}(${placement.port.direction})`).join(' ');
    parts.push(`ports: ${portsStr}`);
  } else {
    parts.push('ports: none');
  }

  return parts.join(', ');
}

export interface ElementCaptionResult {
  ok: true;
  renderId: string;
  projectRevision: string;
  rootModule: string;
  stableId: string;
  caption: string;
}

/**
 * renderId + stableId (Element Map の Entity ID) から、その要素の決定的なキャプションを組み立てる。
 * 画像解析は一切行わない — RenderSnapshot が既に持つ `layout.flat` の LayoutNode をそのままテキスト化するだけ。
 * stableId が今回の render の `layout.flat` に無い場合は element-not-found を返す (render-not-found とは区別する:
 * renderId 自体は有効だが、その中にその要素が無い、という状態)。
 */
export function getElementCaption(
  renderId: string,
  stableId: string,
): ElementCaptionResult | { ok: false; error: RenderError } {
  const s = snapshots.get(renderId);
  if (!s) return { ok: false, error: { kind: 'render-not-found', renderId } };
  const node = s.layout.flat.find((n) => n.id === stableId);
  if (!node) return { ok: false, error: { kind: 'element-not-found', renderId, stableId } };
  return {
    ok: true,
    renderId: s.renderId,
    projectRevision: s.projectRevision,
    rootModule: s.rootModule,
    stableId,
    caption: buildNodeCaption(node),
  };
}

export interface RenderCaptionsResult {
  ok: true;
  renderId: string;
  projectRevision: string;
  rootModule: string;
  captions: { stableId: string; caption: string }[];
}

/**
 * renderId が持つ `layout.flat` の全要素について、一括でキャプションを組み立てる。
 * 画像全体の Alt-Text/Asset Manifest として使うことを想定 (1要素ずつ get_element_caption を
 * 呼ぶ代わりに、全体をまとめて取得する)。
 */
export function getRenderCaptions(renderId: string): RenderCaptionsResult | { ok: false; error: RenderError } {
  const s = snapshots.get(renderId);
  if (!s) return { ok: false, error: { kind: 'render-not-found', renderId } };
  return {
    ok: true,
    renderId: s.renderId,
    projectRevision: s.projectRevision,
    rootModule: s.rootModule,
    captions: s.layout.flat.map((node) => ({ stableId: node.id, caption: buildNodeCaption(node) })),
  };
}
