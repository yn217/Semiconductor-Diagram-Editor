/**
 * R7: Debug overlay (dev-only)。
 *
 * v2 symbol の routingKeepout / port normal を可視化する。純粋に
 * `RenderScene` (window.__CAD_DEBUG__.getScene() と全く同じ値) を読むだけで、
 * 独自の座標計算は一切しない (ARCHITECTURE_GATE.md §7 の
 * "__CAD_DEBUG__ は RenderScene の消費者に徹する" と同じ原則を、
 * 画面上の可視化レイヤーにも適用する)。
 *
 * @see R7_DEBUG_OVERLAY_DESIGN.md
 */

import type { ReactElement } from 'react';
import type { GeometryShape, Rect } from '../core/model/types';
import type { RenderScene } from '../core/layout/types';

export interface DebugOverlayProps {
  scene: RenderScene | null;
}

const ARROW_LEN = 16;

/**
 * GeometryShape[] を1色で描く (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.6:
 * 「debug overlayがvisualOutline、hitGeometry、selectionBoundsを別色で表示する」)。
 *
 * PR-1時点では未実装の記号 (geometry() 未実装) は bounds と同じ単一 'rect' が
 * 入るので、その場合はほぼ視覚的な外接矩形と重なって見える — これは移行期間の
 * 措置がそのまま見えているだけで、overlay 側の不具合ではない (§5.2)。
 */
function renderShapes(shapes: readonly GeometryShape[], keyPrefix: string, color: string): ReactElement[] {
  return shapes.map((shape, i) => {
    const key = `${keyPrefix}-${i}`;
    switch (shape.kind) {
      case 'rect':
        return (
          <rect
            key={key}
            x={shape.rect.x}
            y={shape.rect.y}
            width={shape.rect.w}
            height={shape.rect.h}
            rx={shape.radius}
            fill="none"
            stroke={color}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
            opacity={0.85}
          />
        );
      case 'circle':
        return (
          <circle
            key={key}
            cx={shape.center.x}
            cy={shape.center.y}
            r={shape.radius}
            fill="none"
            stroke={color}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
            opacity={0.85}
          />
        );
      case 'polygon':
        return (
          <polygon
            key={key}
            points={shape.points.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="none"
            stroke={color}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
            opacity={0.85}
          />
        );
      case 'path':
        return (
          <path
            key={key}
            d={shape.d}
            fill="none"
            stroke={color}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
            opacity={0.85}
          />
        );
    }
  });
}

function renderSelectionBounds(bounds: Rect, key: string): ReactElement {
  return (
    <rect
      key={key}
      x={bounds.x}
      y={bounds.y}
      width={bounds.w}
      height={bounds.h}
      fill="none"
      stroke="#9c36b5"
      strokeWidth={1}
      strokeDasharray="2 2"
      vectorEffect="non-scaling-stroke"
      opacity={0.85}
    />
  );
}

export function DebugOverlay({ scene }: DebugOverlayProps): ReactElement | null {
  if (!scene) return null;
  if (scene.symbols.length === 0) return null;

  const v2Symbols = scene.symbols.filter((s) => s.routingGeometryVersion === 2);

  return (
    <g className="debug-overlay" pointerEvents="none">
      {scene.symbols.map((sym) => (
        <g key={`geom-${sym.id}`} className="debug-overlay__geometry">
          {/* GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.6: visualOutline (緑) / hitGeometry (橙) /
              selectionBounds (紫破線) を別色で重ねて表示する。 */}
          {sym.visualOutline && renderShapes(sym.visualOutline, `outline-${sym.id}`, '#2f9e44')}
          {sym.hitGeometry && renderShapes(sym.hitGeometry, `hit-${sym.id}`, '#f08c00')}
          {sym.selectionBounds && renderSelectionBounds(sym.selectionBounds, `sel-${sym.id}`)}
        </g>
      ))}
      {v2Symbols.map((sym) => (
        <g key={sym.id} className="debug-overlay__symbol">
          {sym.routingKeepout && (
            <rect
              className="debug-overlay__keepout"
              x={sym.routingKeepout.x}
              y={sym.routingKeepout.y}
              width={sym.routingKeepout.w}
              height={sym.routingKeepout.h}
              fill="none"
              stroke="#e8590c"
              strokeWidth={1}
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
              opacity={0.7}
            />
          )}
          {sym.ports.map((port) =>
            port.normal ? (
              <g key={port.name} className="debug-overlay__port">
                <line
                  x1={port.at.x}
                  y1={port.at.y}
                  x2={port.at.x + port.normal.x * ARROW_LEN}
                  y2={port.at.y + port.normal.y * ARROW_LEN}
                  stroke="#1971c2"
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                  markerEnd="url(#debug-overlay-arrowhead)"
                />
                {port.minimumLead !== undefined && (
                  <circle
                    cx={port.at.x + port.normal.x * port.minimumLead}
                    cy={port.at.y + port.normal.y * port.minimumLead}
                    r={2}
                    fill="#1971c2"
                  />
                )}
              </g>
            ) : null,
          )}
        </g>
      ))}
      <defs>
        <marker
          id="debug-overlay-arrowhead"
          markerWidth={6}
          markerHeight={6}
          refX={5}
          refY={3}
          orient="auto"
        >
          <path d="M0 0 L6 3 L0 6 Z" fill="#1971c2" />
        </marker>
      </defs>
    </g>
  );
}
