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
import type { RenderScene } from '../core/layout/types';

export interface DebugOverlayProps {
  scene: RenderScene | null;
}

const ARROW_LEN = 16;

export function DebugOverlay({ scene }: DebugOverlayProps): ReactElement | null {
  if (!scene) return null;

  const v2Symbols = scene.symbols.filter((s) => s.routingGeometryVersion === 2);
  if (v2Symbols.length === 0) return null;

  return (
    <g className="debug-overlay" pointerEvents="none">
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
