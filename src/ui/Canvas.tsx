/**
 * 図を表示する SVG キャンバス。
 *
 * Pan / Zoom は viewBox を動かすだけで、モデル座標には触らない。
 * 単キーショートカットを受けるため tabIndex を持ち、
 * フォーカスがある間だけ入力プロファイルが効く (仕様書 §11)。
 */

import type { MouseEvent, ReactElement } from 'react';

import type { DiagramLayout } from '../core/layout/types';
import type { LayoutSettings } from '../core/layout/settings';
import type { Point, Rect } from '../core/model/types';
import { clientToModel } from '../interaction/viewport';
import { DiagramView } from '../render/DiagramView';
import type { CanvasInteraction } from '../interaction/useCanvasInteraction';
import type { ConnectionPort } from '../interaction/connection';

export interface CanvasProps {
  layout: DiagramLayout;
  settings: LayoutSettings;
  interaction: CanvasInteraction;
  selection?: ReadonlySet<string>;
  onSelect?: (id: string, additive: boolean, alt: boolean) => void;
  children?: ReactElement | ReactElement[];
  onPortClick?: (port: ConnectionPort) => void;
  onPortPointerDown?: (port: ConnectionPort, pointerId: number, point?: Point) => void;
  onPortPointerMove?: (pointerId: number, point?: Point, port?: ConnectionPort) => void;
  onPortPointerUp?: (port: ConnectionPort, pointerId: number) => void;
  onModulePortPointerDown?: (port: ConnectionPort, pointerId: number, point?: Point) => void;
  onModulePortPointerMove?: (pointerId: number, point?: Point) => void;
  onModulePortPointerUp?: (port: ConnectionPort, pointerId: number, point?: Point) => void;
  modulePortPreview?: Point;
  onEdgeContextMenu?: (moduleName: string, netName: string, path: readonly Point[], event: MouseEvent<SVGPolylineElement>) => void;
  onEdgeDoubleClick?: (moduleName: string, netName: string, path: readonly Point[], event: MouseEvent<SVGPolylineElement>) => void;
  onNetLabelPointerDown?: (netId: string, labelId: string, pointerId: number) => void;
  onNetLabelPointerMove?: (pointerId: number, point: Point) => void;
  onNetLabelPointerUp?: (pointerId: number, point: Point) => void;
  onAnnotationDoubleClick?: (annotationId: string) => void;
  onAnnotationPointerDown?: (annotationId: string, pointerId: number, point: Point) => void;
  onAnnotationPointerMove?: (pointerId: number, point: Point) => void;
  onAnnotationPointerUp?: (pointerId: number, point: Point) => void;
  onShapePointerDown?: (shapeId: string, pointerId: number, point: Point) => void;
  onShapePointerMove?: (pointerId: number, point: Point) => void;
  onShapePointerUp?: (pointerId: number, point: Point) => void;
  shapeDragPreview?: { id: string; dx: number; dy: number };
  onShapeDoubleClick?: (shapeId: string) => void;
  onAssetPointerDown?: (assetId: string, pointerId: number, point: Point) => void;
  onAssetPointerMove?: (pointerId: number, point: Point) => void;
  onAssetPointerUp?: (pointerId: number, point: Point) => void;
  assetDragPreview?: { id: string; dx: number; dy: number };
  onAssetDoubleClick?: (assetId: string) => void;
  connectionPreview?: { source: Point; target: Point };
}

export function Canvas({
  layout,
  settings,
  interaction,
  selection,
  onSelect,
  children,
  onPortClick,
  onPortPointerDown,
  onPortPointerMove,
  onPortPointerUp,
  onModulePortPointerDown,
  onModulePortPointerMove,
  onModulePortPointerUp,
  modulePortPreview,
  onEdgeContextMenu,
  onEdgeDoubleClick,
  onNetLabelPointerDown,
  onNetLabelPointerMove,
  onNetLabelPointerUp,
  onAnnotationDoubleClick,
  onAnnotationPointerDown,
  onAnnotationPointerMove,
  onAnnotationPointerUp,
  onShapePointerDown,
  onShapePointerMove,
  onShapePointerUp,
  shapeDragPreview,
  onShapeDoubleClick,
  onAssetPointerDown,
  onAssetPointerMove,
  onAssetPointerUp,
  assetDragPreview,
  onAssetDoubleClick,
  connectionPreview,
}: CanvasProps) {
  const {
    viewport: v,
    handlers,
    tool,
    areaPreview,
    marqueePreview,
    marqueeSelectionMode,
    snapGuides,
    dragPreview,
    areaZoomMode,
    resizeHandles,
    hierarchyDropPreview,
    junctionPreview,
  } = interaction;

  return (
    <svg
      className={`canvas canvas--${tool}`}
      viewBox={`${round(v.x)} ${round(v.y)} ${round(v.w)} ${round(v.h)}`}
      preserveAspectRatio="xMidYMid meet"
      onClickCapture={handlers.onClickCapture}
      tabIndex={0}
      role="application"
      aria-label="回路図"
      ref={handlers.ref}
      onKeyDown={handlers.onKeyDown}
      onWheel={handlers.onWheel}
      onPointerDown={handlers.onPointerDown}
      onPointerMove={(event) => { handlers.onPointerMove(event); const point = clientToModel(v, event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY); onPortPointerMove?.(event.pointerId, point); onModulePortPointerMove?.(event.pointerId, point); }}
      onPointerUp={handlers.onPointerUp}
      onContextMenu={handlers.onContextMenu}
    >
      <rect
        className="canvas__background"
        x={v.x}
        y={v.y}
        width={v.w}
        height={v.h}
        fill={settings.background}
      />

      {settings.view.showGrid && <VisualGrid spacing={settings.grid} viewport={v} />}
      {settings.view.showGuides && <PersistentGuides guides={settings.guides} viewport={v} />}

      <DiagramView layout={layout} settings={settings} dragPreview={dragPreview} selection={selection} onSelect={onSelect} onPortClick={onPortClick} onPortPointerDown={onPortPointerDown} onPortPointerMove={onPortPointerMove} onPortPointerUp={onPortPointerUp} onModulePortPointerDown={onModulePortPointerDown} onModulePortPointerMove={onModulePortPointerMove} onModulePortPointerUp={onModulePortPointerUp} onEdgeContextMenu={onEdgeContextMenu} onEdgeDoubleClick={onEdgeDoubleClick} onNetLabelPointerDown={onNetLabelPointerDown} onNetLabelPointerMove={onNetLabelPointerMove} onNetLabelPointerUp={onNetLabelPointerUp} onAnnotationDoubleClick={onAnnotationDoubleClick} onAnnotationPointerDown={onAnnotationPointerDown} onAnnotationPointerMove={onAnnotationPointerMove} onAnnotationPointerUp={onAnnotationPointerUp} onShapePointerDown={onShapePointerDown} onShapePointerMove={onShapePointerMove} onShapePointerUp={onShapePointerUp} onShapeDoubleClick={onShapeDoubleClick} shapeDragPreview={shapeDragPreview} onAssetPointerDown={onAssetPointerDown} onAssetPointerMove={onAssetPointerMove} onAssetPointerUp={onAssetPointerUp} onAssetDoubleClick={onAssetDoubleClick} assetDragPreview={assetDragPreview} connectionPreview={connectionPreview} />

      {snapGuides && <SnapGuideLines guides={snapGuides} viewport={v} />}
      {resizeHandles && <ResizeHandles handles={resizeHandles} viewport={v} />}
      {areaPreview && <AreaPreview rect={areaPreview} mode={areaZoomMode} />}
      {marqueePreview && <MarqueePreview rect={marqueePreview} mode={marqueeSelectionMode} />}
      {hierarchyDropPreview?.rect && <HierarchyDropPreview feedback={hierarchyDropPreview} />}
      {junctionPreview && <circle className="canvas__junction-preview" cx={junctionPreview.at.x} cy={junctionPreview.at.y} r={5} pointerEvents="none" />}
      {modulePortPreview && <circle className="canvas__module-port-preview" cx={modulePortPreview.x} cy={modulePortPreview.y} r={7} pointerEvents="none" />}

      {children}
    </svg>
  );
}

function VisualGrid({ spacing, viewport }: { spacing: number; viewport: { x: number; y: number; w: number; h: number } }) {
  const startX = Math.floor(viewport.x / spacing) * spacing;
  const startY = Math.floor(viewport.y / spacing) * spacing;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let x = startX; x <= viewport.x + viewport.w; x += spacing) xs.push(x);
  for (let y = startY; y <= viewport.y + viewport.h; y += spacing) ys.push(y);
  return <g className="canvas__visual-grid" pointerEvents="none">
    {xs.map((x) => <line key={`x-${x}`} x1={x} y1={viewport.y} x2={x} y2={viewport.y + viewport.h} vectorEffect="non-scaling-stroke" />)}
    {ys.map((y) => <line key={`y-${y}`} x1={viewport.x} y1={y} x2={viewport.x + viewport.w} y2={y} vectorEffect="non-scaling-stroke" />)}
  </g>;
}

function PersistentGuides({ guides, viewport }: { guides: readonly import('../core/model/types').GuideJson[]; viewport: { x: number; y: number; w: number; h: number } }) {
  return <g className="canvas__persistent-guides" pointerEvents="none">
    {guides.map((guide) => guide.orientation === 'vertical'
      ? <line key={guide.id} x1={guide.position} y1={viewport.y} x2={guide.position} y2={viewport.y + viewport.h} vectorEffect="non-scaling-stroke" />
      : <line key={guide.id} x1={viewport.x} y1={guide.position} x2={viewport.x + viewport.w} y2={guide.position} vectorEffect="non-scaling-stroke" />)}
  </g>;
}

function HierarchyDropPreview({ feedback }: { feedback: NonNullable<CanvasInteraction['hierarchyDropPreview']> }) {
  const rect = feedback.rect!;
  return (
    <g className={`canvas__hierarchy-drop ${feedback.valid ? 'is-valid' : 'is-invalid'}`}>
      <rect
        x={rect.x}
        y={rect.y}
        width={rect.w}
        height={rect.h}
        vectorEffect="non-scaling-stroke"
      />
      <text x={rect.x + 8} y={rect.y + 18}>{feedback.valid ? `Move to ${feedback.label}` : feedback.message}</text>
    </g>
  );
}

/** Zoom Area のドラッグ中プレビュー。 */
function AreaPreview({ rect, mode }: { rect: Rect; mode: 'in' | 'out' | undefined }) {
  return <g className={`canvas__area-preview canvas__area-preview--${mode ?? 'in'}`}>
    <rect x={rect.x} y={rect.y} width={rect.w} height={rect.h} vectorEffect="non-scaling-stroke" />
    {rect.w > 12 && rect.h > 12 && <text x={rect.x + 8} y={rect.y + 18}>{mode === 'out' ? 'Zoom Out −' : 'Zoom In +'}</text>}
  </g>;
}

/** 範囲選択 (空白ドラッグ) の途中経過。 */
function MarqueePreview({ rect, mode }: { rect: Rect; mode: 'window' | 'crossing' | undefined }) {
  return <g className={`canvas__marquee-preview canvas__marquee-preview--${mode ?? 'window'}`}>
    <rect x={rect.x} y={rect.y} width={rect.w} height={rect.h} vectorEffect="non-scaling-stroke" />
    {rect.w > 16 && rect.h > 16 && <text x={rect.x + 8} y={rect.y + 18}>{mode === 'crossing' ? 'Crossing Select' : 'Window Select'}</text>}
  </g>;
}

const HANDLE_SIZE = 8;

/** 単一選択中の8個の Resize Handle。 */
function ResizeHandles({
  handles,
}: {
  handles: readonly { id: string; rect: Rect }[];
  viewport: { x: number; y: number; w: number; h: number };
}) {
  return (
    <g className="canvas__handles">
      {handles.map((h) => (
        <rect
          key={h.id}
          className={`node__handle node__handle--${h.id}`}
          x={h.rect.x - HANDLE_SIZE / 2}
          y={h.rect.y - HANDLE_SIZE / 2}
          width={HANDLE_SIZE}
          height={HANDLE_SIZE}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  );
}

/** ドラッグ移動/リサイズ中に他図形と揃った辺・中心線を示す Snap Guide。 */
function SnapGuideLines({
  guides,
  viewport,
}: {
  guides: { x?: number; y?: number };
  viewport: { x: number; y: number; w: number; h: number };
}) {
  return (
    <g className="canvas__snap-guides">
      {guides.x !== undefined && (
        <line
          className="canvas__snap-guide"
          x1={guides.x}
          y1={viewport.y}
          x2={guides.x}
          y2={viewport.y + viewport.h}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {guides.y !== undefined && (
        <line
          className="canvas__snap-guide"
          x1={viewport.x}
          y1={guides.y}
          x2={viewport.x + viewport.w}
          y2={guides.y}
          vectorEffect="non-scaling-stroke"
        />
      )}
    </g>
  );
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
