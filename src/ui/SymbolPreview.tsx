/**
 * 単一シンボルのプレビュー。カタログとインスペクタで共用する。
 *
 * ポートアンカーの可視化トグルを持つのが要点で、`ports()` が返す座標と
 * 描いた図形がずれていないかを目で確かめられる。M3 以降の配線不具合を
 * 「シンボル側かルータ側か」で切り分けるときの基準になる。
 */

import type { SymbolProps } from '../core/symbols/types';
import type { SymbolType } from '../core/model/types';
import { instantiate } from '../core/symbols/registry';
import { SvgTree } from '../render/SvgTree';

const PAD = 18;

export function SymbolPreview({
  type,
  variant,
  props = {},
  showAnchors = false,
  scale = 1,
}: {
  type: SymbolType | string;
  variant?: string;
  props?: SymbolProps;
  showAnchors?: boolean;
  scale?: number;
}) {
  const inst = instantiate({ type: type as SymbolType, variant, properties: props });
  if (!inst) {
    return <div className="preview preview--missing">未登録: {type}/{variant ?? 'default'}</div>;
  }

  const { size, node, ports } = inst;
  const vw = size.w + PAD * 2;
  const vh = size.h + PAD * 2;

  return (
    <svg
      className="preview"
      viewBox={`0 0 ${vw} ${vh}`}
      width={vw * scale}
      height={vh * scale}
      role="img"
      aria-label={`${type}/${variant ?? 'default'}`}
    >
      <g transform={`translate(${PAD} ${PAD})`}>
        <SvgTree node={node} />

        {showAnchors && (
          <g className="preview__anchors">
            {/* 外形。ポートが辺上に載っているかを見るための基準線 */}
            <rect
              x={0}
              y={0}
              width={size.w}
              height={size.h}
              fill="none"
              stroke="#2166bb"
              strokeWidth={0.7}
              strokeDasharray="3 3"
            />
            {ports.map((p) => (
              <g key={p.name}>
                <circle
                  cx={p.at.x}
                  cy={p.at.y}
                  r={2.6}
                  fill={anchorColor(p.direction)}
                  stroke="#ffffff"
                  strokeWidth={0.8}
                />
                <text
                  x={p.at.x + labelDx(p.side)}
                  y={p.at.y + labelDy(p.side)}
                  fontSize={6}
                  fill={anchorColor(p.direction)}
                  textAnchor={labelAnchor(p.side)}
                  dominantBaseline="middle"
                >
                  {p.name}
                </text>
              </g>
            ))}
          </g>
        )}
      </g>
    </svg>
  );
}

function anchorColor(d: string): string {
  return d === 'output' ? '#c2410c' : d === 'inout' ? '#7c3aed' : '#175cd3';
}

function labelDx(side: string): number {
  if (side === 'left') return -4;
  if (side === 'right') return 4;
  return 0;
}

function labelDy(side: string): number {
  if (side === 'top') return -6;
  if (side.startsWith('bottom')) return 7;
  return 0;
}

function labelAnchor(side: string): 'start' | 'middle' | 'end' {
  if (side === 'left') return 'end';
  if (side === 'right') return 'start';
  return 'middle';
}
