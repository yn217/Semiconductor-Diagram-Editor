/**
 * 図を表示する SVG キャンバス。
 *
 * Pan / Zoom は viewBox を動かすだけで、モデル座標には触らない。
 * 単キーショートカットを受けるため tabIndex を持ち、
 * フォーカスがある間だけ入力プロファイルが効く (仕様書 §11)。
 */

import type { ReactElement } from 'react';

import type { DiagramLayout } from '../core/layout/types';
import type { LayoutSettings } from '../core/layout/settings';
import type { Rect } from '../core/model/types';
import { DiagramView } from '../render/DiagramView';
import type { CanvasInteraction } from '../interaction/useCanvasInteraction';

export interface CanvasProps {
  layout: DiagramLayout;
  settings: LayoutSettings;
  interaction: CanvasInteraction;
  selection?: ReadonlySet<string>;
  onSelect?: (id: string, additive: boolean, alt: boolean) => void;
  children?: ReactElement | ReactElement[];
}

export function Canvas({
  layout,
  settings,
  interaction,
  selection,
  onSelect,
  children,
}: CanvasProps) {
  const {
    viewport: v,
    handlers,
    tool,
    areaPreview,
    marqueePreview,
    snapGuides,
    dragPreview,
    resizeHandles,
    hierarchyDropPreview,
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
      onPointerMove={handlers.onPointerMove}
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

      <DiagramView layout={layout} settings={settings} selection={selection} dragPreview={dragPreview} onSelect={onSelect} />

      {snapGuides && <SnapGuideLines guides={snapGuides} viewport={v} />}
      {resizeHandles && <ResizeHandles handles={resizeHandles} viewport={v} />}
      {areaPreview && <AreaPreview rect={areaPreview} />}
      {marqueePreview && <MarqueePreview rect={marqueePreview} />}
      {hierarchyDropPreview?.rect && <HierarchyDropPreview feedback={hierarchyDropPreview} />}

      {children}
    </svg>
  );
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
function AreaPreview({ rect }: { rect: Rect }) {
  return (
    <rect
      className="canvas__area-preview"
      x={rect.x}
      y={rect.y}
      width={rect.w}
      height={rect.h}
      vectorEffect="non-scaling-stroke"
    />
  );
}

/** 範囲選択 (空白ドラッグ) の途中経過。 */
function MarqueePreview({ rect }: { rect: Rect }) {
  return (
    <rect
      className="canvas__marquee-preview"
      x={rect.x}
      y={rect.y}
      width={rect.w}
      height={rect.h}
      vectorEffect="non-scaling-stroke"
    />
  );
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
