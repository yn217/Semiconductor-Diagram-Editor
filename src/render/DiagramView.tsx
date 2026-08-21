/**
 * SVG Renderer (仕様書 §12 の Renderer 層)。
 *
 * Document Model からは完全に分離してあり、入力は DiagramLayout と描画設定だけ。
 * ここでレイアウト計算をしないこと——描いたものと配置結果が食い違う原因になる。
 */

import { Fragment, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';

import type { DiagramLayout, LayoutEdge, LayoutNode, PortPlacement, SymbolGeometry } from '../core/layout/types';
import type { Point } from '../core/model/types';
import { frameStyleFor, type LayoutSettings } from '../core/layout/settings';
import { visibilityOf } from '../core/layout/settings';
import { symbolGeometryOf } from '../core/layout/renderScene';
import { SvgTree } from './SvgTree';
import type { DragPreview } from '../interaction/useCanvasInteraction';
import type { ConnectionPort } from '../interaction/connection';

export interface DiagramViewProps {
  layout: DiagramLayout;
  settings: LayoutSettings;
  selection?: ReadonlySet<string>;
  /** ドラッグ移動中のプレビュー位置オフセット (ドキュメント変更なし、視覚フィードバックのみ)。 */
  dragPreview?: DragPreview;
  /** `alt` は Alt+クリックによる「JSON へ移動」ジェスチャーを示す。 */
  onSelect?: (id: string, additive: boolean, alt: boolean) => void;
  onPortClick?: (port: ConnectionPort) => void;
  onPortPointerDown?: (port: ConnectionPort, pointerId: number, point?: Point) => void;
  onPortPointerMove?: (pointerId: number, point?: Point, port?: ConnectionPort) => void;
  onPortPointerUp?: (port: ConnectionPort, pointerId: number) => void;
  onModulePortPointerDown?: (port: ConnectionPort, pointerId: number, point?: Point) => void;
  onModulePortPointerMove?: (pointerId: number, point?: Point) => void;
  onModulePortPointerUp?: (port: ConnectionPort, pointerId: number, point?: Point) => void;
  onEdgeContextMenu?: (moduleName: string, netName: string, path: readonly Point[], event: ReactMouseEvent<SVGPolylineElement>) => void;
  onEdgeDoubleClick?: (moduleName: string, netName: string, path: readonly Point[], event: ReactMouseEvent<SVGPolylineElement>) => void;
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
  onShapeDoubleClick?: (shapeId: string) => void;
  shapeDragPreview?: { id: string; dx: number; dy: number };
  onAssetPointerDown?: (assetId: string, pointerId: number, point: Point) => void;
  onAssetPointerMove?: (pointerId: number, point: Point) => void;
  onAssetPointerUp?: (pointerId: number, point: Point) => void;
  onAssetDoubleClick?: (assetId: string) => void;
  assetDragPreview?: { id: string; dx: number; dy: number };
  connectionPreview?: { source: Point; target: Point };
}

export function DiagramView({ layout, settings, selection, dragPreview, onSelect, onPortClick, onPortPointerDown, onPortPointerMove, onPortPointerUp, onModulePortPointerDown, onModulePortPointerMove, onModulePortPointerUp, onEdgeContextMenu, onEdgeDoubleClick, onNetLabelPointerDown, onNetLabelPointerMove, onNetLabelPointerUp, onAnnotationDoubleClick, onAnnotationPointerDown, onAnnotationPointerMove, onAnnotationPointerUp, onShapePointerDown, onShapePointerMove, onShapePointerUp, onShapeDoubleClick, shapeDragPreview, onAssetPointerDown, onAssetPointerMove, onAssetPointerUp, onAssetDoubleClick, assetDragPreview, connectionPreview }: DiagramViewProps) {
  return (
    <g className="diagram">
      <NodeView
        node={layout.root}
        settings={settings}
        selection={selection}
        dragPreview={dragPreview}
        onSelect={onSelect}
        onPortClick={onPortClick} onPortPointerDown={onPortPointerDown} onPortPointerMove={onPortPointerMove} onPortPointerUp={onPortPointerUp} onModulePortPointerDown={onModulePortPointerDown} onModulePortPointerMove={onModulePortPointerMove} onModulePortPointerUp={onModulePortPointerUp} onEdgeContextMenu={onEdgeContextMenu} onEdgeDoubleClick={onEdgeDoubleClick} onNetLabelPointerDown={onNetLabelPointerDown} onNetLabelPointerMove={onNetLabelPointerMove} onNetLabelPointerUp={onNetLabelPointerUp}
        ownerModuleName={layout.root.moduleName ?? ''}
      />
      <AssetViews assets={settings.assets} selection={selection} preview={assetDragPreview} onPointerDown={onAssetPointerDown} onPointerMove={onAssetPointerMove} onPointerUp={onAssetPointerUp} onDoubleClick={onAssetDoubleClick} />
      <SharedBusViews buses={settings.sharedBuses} />
      <StackViews stacks={settings.stacks} shapes={settings.shapes} />
      <ShapeViews shapes={settings.shapes} selection={selection} preview={shapeDragPreview} onPointerDown={onShapePointerDown} onPointerMove={onShapePointerMove} onPointerUp={onShapePointerUp} onDoubleClick={onShapeDoubleClick} />
      <StructuredBlockViews blocks={settings.structuredBlocks} />
      <AnnotationViews annotations={settings.annotations} onDoubleClick={onAnnotationDoubleClick} onPointerDown={onAnnotationPointerDown} onPointerMove={onAnnotationPointerMove} onPointerUp={onAnnotationPointerUp} />
      {connectionPreview && <line className="connection-preview" x1={connectionPreview.source.x} y1={connectionPreview.source.y} x2={connectionPreview.target.x} y2={connectionPreview.target.y} pointerEvents="none" />}
    </g>
  );
}

// ---------------------------------------------------------------- ノード

function NodeView({
  node,
  settings,
  selection,
  dragPreview,
  onSelect,
  onPortClick,
  onPortPointerDown,
  onPortPointerMove,
  onPortPointerUp,
  onModulePortPointerDown,
  onModulePortPointerMove,
  onModulePortPointerUp,
  onEdgeContextMenu,
  onEdgeDoubleClick,
  onNetLabelPointerDown,
  onNetLabelPointerMove,
  onNetLabelPointerUp,
  ownerModuleName,
}: {
  node: LayoutNode;
  settings: LayoutSettings;
  selection?: ReadonlySet<string>;
  dragPreview?: DragPreview;
  onSelect?: (id: string, additive: boolean, alt: boolean) => void;
  onPortClick?: (port: ConnectionPort) => void;
  onPortPointerDown?: (port: ConnectionPort, pointerId: number, point?: Point) => void;
  onPortPointerMove?: (pointerId: number, point?: Point, port?: ConnectionPort) => void;
  onPortPointerUp?: (port: ConnectionPort, pointerId: number) => void;
  onModulePortPointerDown?: (port: ConnectionPort, pointerId: number, point?: Point) => void;
  onModulePortPointerMove?: (pointerId: number, point?: Point) => void;
  onModulePortPointerUp?: (port: ConnectionPort, pointerId: number, point?: Point) => void;
  onEdgeContextMenu?: (moduleName: string, netName: string, path: readonly Point[], event: ReactMouseEvent<SVGPolylineElement>) => void;
  onEdgeDoubleClick?: DiagramViewProps['onEdgeDoubleClick'];
  onNetLabelPointerDown?: DiagramViewProps['onNetLabelPointerDown'];
  onNetLabelPointerMove?: DiagramViewProps['onNetLabelPointerMove'];
  onNetLabelPointerUp?: DiagramViewProps['onNetLabelPointerUp'];
  ownerModuleName: string;
}): ReactElement {
  const selected = selection?.has(node.id) ?? false;
  const dragOffset = dragPreview?.offsets.get(node.id);

  const handle = onSelect
    ? (e: React.MouseEvent) => {
        e.stopPropagation();
        onSelect(node.id, e.shiftKey || e.ctrlKey, e.altKey);
      }
    : undefined;

  if (node.kind === 'module-expanded') {
    const backgroundChildren = node.children
      .filter((child) => child.symbol.type === 'region')
      .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
    const foregroundChildren = node.children.filter((child) => child.symbol.type !== 'region');
    const renderChild = (c: LayoutNode) => (
      <NodeView
        key={c.id}
        node={c}
        settings={settings}
        selection={selection}
        dragPreview={dragPreview}
        onSelect={onSelect}
        onPortClick={onPortClick} onPortPointerDown={onPortPointerDown} onPortPointerMove={onPortPointerMove} onPortPointerUp={onPortPointerUp} onModulePortPointerDown={onModulePortPointerDown} onModulePortPointerMove={onModulePortPointerMove} onModulePortPointerUp={onModulePortPointerUp} onEdgeContextMenu={onEdgeContextMenu} onNetLabelPointerDown={onNetLabelPointerDown} onNetLabelPointerMove={onNetLabelPointerMove} onNetLabelPointerUp={onNetLabelPointerUp} ownerModuleName={node.moduleName ?? ownerModuleName}
      />
    );
    const transform = dragOffset
      ? `translate(${node.rect.x + dragOffset.dx} ${node.rect.y + dragOffset.dy})`
      : `translate(${node.rect.x} ${node.rect.y})`;
    return (
      <g
        className={`node node--module${selected ? ' is-selected' : ''}`}
        transform={transform}
        onClick={handle}
      >
        <ModuleFrame node={node} settings={settings} selected={selected} ownerModuleName={node.moduleName ?? ownerModuleName} onSelect={onSelect} onPortClick={onPortClick} onPortPointerDown={onPortPointerDown} onPortPointerMove={onPortPointerMove} onPortPointerUp={onPortPointerUp} />

        {/* 内部配線は子ノードの下に敷く */}
        <g className="node__edges" transform={`translate(${-node.rect.x} ${-node.rect.y})`}>
          {node.edges.map((edge) => (
            <EdgeView key={edge.net.name} edge={edge} settings={settings} moduleName={node.moduleName ?? ownerModuleName} onContextMenu={onEdgeContextMenu} onDoubleClick={onEdgeDoubleClick} onNetLabelPointerDown={onNetLabelPointerDown} onNetLabelPointerMove={onNetLabelPointerMove} onNetLabelPointerUp={onNetLabelPointerUp} />
          ))}
        </g>

        <g transform={`translate(${-node.rect.x} ${-node.rect.y})`}>
          {backgroundChildren.map(renderChild)}
          {foregroundChildren.map(renderChild)}
        </g>
      </g>
    );
  }

  // Symbol ライブラリで描くノード。GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.5
  // 移行完了条件「DiagramView から LayoutNode.instance.node を直接描画する
  // 処理を禁止する」に対応するため、symbolGeometryOf() (PR-1 の
  // GeometryEngine、Debug Overlay と同じ関数) の renderNode を読む —
  // node.instance.node への直接参照はしない (同一オブジェクトを別経路で
  // 転記しているだけなので、描画結果は完全に不変)。
  const geom = symbolGeometryOf(node);
  const transform = dragOffset
    ? `translate(${node.rect.x + dragOffset.dx} ${node.rect.y + dragOffset.dy})`
    : `translate(${node.rect.x} ${node.rect.y})`;
  return (
    <g
      className={`node node--${node.kind}${selected ? ' is-selected' : ''}`}
      transform={transform}
      onClick={handle}
    >
      {geom.renderNode && <SvgTree node={geom.renderNode} />}
      <PortHitAreas node={node} ownerModuleName={ownerModuleName} onPortClick={onPortClick} onPortPointerDown={onPortPointerDown} onPortPointerMove={onPortPointerMove} onPortPointerUp={onPortPointerUp} onModulePortPointerDown={onModulePortPointerDown} onModulePortPointerMove={onModulePortPointerMove} onModulePortPointerUp={onModulePortPointerUp} />

      {selected && <SelectionOutline node={node} geom={geom} />}

      <InstanceLabel node={node} settings={settings} />
    </g>
  );
}

/**
 * 選択枠 (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.4/§5.6)。
 *
 * 固定の `node.rect ± 6px` ではなく、`symbolGeometryOf()` (PR-1 で実装した
 * GeometryEngine、必須Golden6記号は実形状の外接矩形、その他は bounds
 * フォールバック) の `selectionBounds` をそのまま使う。これにより MUX/Logic
 * Cloud のような外形が bounds いっぱいまで達しない記号で、選択枠が過剰な
 * 空白を含まなくなる (§5.6「MUXとLogic Cloudの選択枠が視覚外形を含み、
 * 過剰な空白を12px以上含まない」)。
 */
/** 実形状ぴったりだと線が窮屈に見えるため、視覚上の余白として少しだけ外側へ広げる。 */
const SELECTION_MARGIN = 3;

function SelectionOutline({ node, geom }: { node: LayoutNode; geom: SymbolGeometry }): ReactElement {
  const bounds = geom.selectionBounds ?? node.rect;
  // symbolGeometryOf() は絶対座標を返すが、この <g> は既に node.rect (+drag offset)
  // へ translate 済みなので、node.rect の原点を引いてローカル座標へ戻す。
  return (
    <rect
      className="node__selection"
      x={bounds.x - node.rect.x - SELECTION_MARGIN}
      y={bounds.y - node.rect.y - SELECTION_MARGIN}
      width={bounds.w + SELECTION_MARGIN * 2}
      height={bounds.h + SELECTION_MARGIN * 2}
      fill="none"
    />
  );
}

/** collapsed Symbol の下に出す Instance 名。 */
function InstanceLabel({ node, settings }: { node: LayoutNode; settings: LayoutSettings }) {
  if (!settings.showInstanceName || node.kind === 'placeholder') return null;
  return (
    <text
      className="node__instance-name"
      x={node.rect.w / 2}
      y={node.rect.h + 11}
      textAnchor="middle"
    >
      {node.instanceName}
    </text>
  );
}

function PortHitAreas({ node, ownerModuleName, onPortClick, onPortPointerDown, onPortPointerMove, onPortPointerUp, onModulePortPointerDown, onModulePortPointerMove, onModulePortPointerUp }: { node: LayoutNode; ownerModuleName: string; onPortClick?: (port: ConnectionPort) => void; onPortPointerDown?: (port: ConnectionPort, pointerId: number, point?: Point) => void; onPortPointerMove?: (pointerId: number, point?: Point, port?: ConnectionPort) => void; onPortPointerUp?: (port: ConnectionPort, pointerId: number) => void; onModulePortPointerDown?: (port: ConnectionPort, pointerId: number, point?: Point) => void; onModulePortPointerMove?: (pointerId: number, point?: Point) => void; onModulePortPointerUp?: (port: ConnectionPort, pointerId: number, point?: Point) => void }) {
  if (!onPortClick && !onPortPointerDown) return null;
  return <g className="port-hit-areas">{[...node.ports.values()].map((placement) => {
    const point = placement.outer;
    const endpoint = node.instance ? `${node.instanceName}.${placement.port.name}` : `$self.${placement.port.name}`;
    return <rect key={placement.port.name} className="port__hit-area" x={point.x - node.rect.x - 8} y={point.y - node.rect.y - 8} width={16} height={16}
      onPointerDown={(event: ReactPointerEvent<SVGRectElement>) => { event.stopPropagation(); const port = { endpoint, moduleName: ownerModuleName, direction: placement.port.direction, width: placement.port.width }; onPortPointerDown?.(port, event.pointerId, point); if (endpoint.startsWith('$self.')) onModulePortPointerDown?.(port, event.pointerId, point); }}
      onPointerMove={(event: ReactPointerEvent<SVGRectElement>) => { const modelPoint = svgPointerPoint(event); onPortPointerMove?.(event.pointerId, modelPoint, { endpoint, moduleName: ownerModuleName, direction: placement.port.direction, width: placement.port.width }); if (endpoint.startsWith('$self.')) onModulePortPointerMove?.(event.pointerId, modelPoint); }}
      onPointerUp={(event: ReactPointerEvent<SVGRectElement>) => { event.stopPropagation(); const port = { endpoint, moduleName: ownerModuleName, direction: placement.port.direction, width: placement.port.width }; onPortPointerUp?.(port, event.pointerId); if (endpoint.startsWith('$self.')) onModulePortPointerUp?.(port, event.pointerId, svgPointerPoint(event)); }}
      onClick={(event) => event.stopPropagation()} />;
  })}</g>;
}

function ShapeViews({ shapes, selection, preview, onPointerDown, onPointerMove, onPointerUp, onDoubleClick }: { shapes: LayoutSettings['shapes']; selection?: ReadonlySet<string>; preview?: DiagramViewProps['shapeDragPreview']; onPointerDown?: DiagramViewProps['onShapePointerDown']; onPointerMove?: DiagramViewProps['onShapePointerMove']; onPointerUp?: DiagramViewProps['onShapePointerUp']; onDoubleClick?: DiagramViewProps['onShapeDoubleClick'] }) {
  return <g className="drawing-shapes" pointerEvents="none">{shapes.filter((shape) => shape.visible !== false).map((shape) => {
    const { x, y, width, height } = shape.geometry;
    const fill = shape.fill ?? '#dbeafe'; const stroke = shape.stroke ?? '#2563eb';
    const common = { fill, fillOpacity: shape.fillOpacity ?? 1, stroke, strokeWidth: shape.strokeWidth ?? 1.5, strokeDasharray: shape.dash };
    const points = shape.shape === 'triangle' ? `${width / 2},0 ${width},${height} 0,${height}` : shape.shape === 'trapezoid' ? `${width * .2},0 ${width * .8},0 ${width},${height} 0,${height}` : shape.shape === 'chevron' ? `0,0 ${width * .75},0 ${width},${height / 2} ${width * .75},${height} 0,${height} ${width * .25},${height / 2}` : shape.shape === 'block-arrow' ? `0,${height * .25} ${width * .65},${height * .25} ${width * .65},0 ${width},${height / 2} ${width * .65},${height} ${width * .65},${height * .75} 0,${height * .75}` : shape.shape === 'double-arrow' ? `0,${height / 2} ${width * .2},0 ${width * .2},${height * .25} ${width * .8},${height * .25} ${width * .8},0 ${width},${height / 2} ${width * .8},${height} ${width * .8},${height * .75} ${width * .2},${height * .75} ${width * .2},${height / 2}` : undefined;
    const dx = preview?.id === shape.id ? preview.dx : 0;
    const dy = preview?.id === shape.id ? preview.dy : 0;
    const transform = shape.rotation ? `translate(${x + width / 2 + dx} ${y + height / 2 + dy}) rotate(${shape.rotation}) translate(${-width / 2} ${-height / 2})` : `translate(${x + dx} ${y + dy})`;
    return <g key={shape.id} className={`drawing-shape${selection?.has(shape.id) ? ' is-selected' : ''}`} transform={transform} pointerEvents="all" onPointerDown={(event) => { event.stopPropagation(); const point = svgPointerPoint(event); if (point) { event.currentTarget.setPointerCapture?.(event.pointerId); onPointerDown?.(shape.id, event.pointerId, point); } }} onPointerMove={(event) => { const point = svgPointerPoint(event); if (point) onPointerMove?.(event.pointerId, point); }} onPointerUp={(event) => { event.stopPropagation(); const point = svgPointerPoint(event); if (point) onPointerUp?.(event.pointerId, point); }} onDoubleClick={(event) => { event.stopPropagation(); onDoubleClick?.(shape.id); }}>{points ? <polygon points={points} {...common} /> : shape.shape === 'ellipse' ? <ellipse cx={width / 2} cy={height / 2} rx={width / 2} ry={height / 2} {...common} /> : <rect width={width} height={height} rx={shape.shape === 'rounded-rectangle' ? shape.radius ?? 8 : 0} {...common} />}{shape.text && <text x={width / 2} y={height / 2} textAnchor="middle" dominantBaseline="middle" fill={shape.textColor ?? stroke} fontSize={shape.fontSize ?? 14}>{shape.text}</text>}{selection?.has(shape.id) && <rect className="drawing-shape__selection" x={-3} y={-3} width={width + 6} height={height + 6} fill="none" stroke="#2563eb" strokeDasharray="4 3" pointerEvents="none" />}</g>;
  })}</g>;
}

function StackViews({ stacks, shapes }: { stacks: LayoutSettings['stacks']; shapes: LayoutSettings['shapes'] }) {
  return <g className="drawing-stacks" pointerEvents="none">
    {stacks.filter((stack) => stack.visible !== false).flatMap((stack) => {
      const owner = shapes.find((shape) => shape.id === stack.ownerId);
      if (!owner) return [];
      const count = Math.max(0, Math.min(128, Math.floor(stack.count)));
      const copies = Math.min(count - 1, Math.max(0, Math.floor(stack.visibleBackCopies ?? count - 1)));
      const dx = stack.offsetX ?? 12; const dy = stack.offsetY ?? 12;
      return Array.from({ length: copies }, (_, index) => {
        const offset = copies - index;
        const geometry = { ...owner.geometry, x: owner.geometry.x + dx * offset, y: owner.geometry.y + dy * offset };
        return <g key={`${stack.id}-${index}`} transform={`translate(${geometry.x} ${geometry.y})`} opacity={Math.max(0.15, 1 - offset * 0.08)}>{stackShape(owner, geometry.width, geometry.height)}</g>;
      });
    })}
  </g>;
}

function stackShape(shape: LayoutSettings['shapes'][number], width: number, height: number): ReactElement {
  const fill = shape.fill ?? '#dbeafe'; const stroke = shape.stroke ?? '#2563eb';
  const common = { fill, fillOpacity: shape.fillOpacity ?? 1, stroke, strokeWidth: shape.strokeWidth ?? 1.5, strokeDasharray: shape.dash };
  const points = shape.shape === 'triangle' ? `${width / 2},0 ${width},${height} 0,${height}` : shape.shape === 'trapezoid' ? `${width * .2},0 ${width * .8},0 ${width},${height} 0,${height}` : shape.shape === 'chevron' ? `0,0 ${width * .75},0 ${width},${height / 2} ${width * .75},${height} 0,${height} ${width * .25},${height / 2}` : shape.shape === 'block-arrow' ? `0,${height * .25} ${width * .65},${height * .25} ${width * .65},0 ${width},${height / 2} ${width * .65},${height} ${width * .65},${height * .75} 0,${height * .75}` : undefined;
  return points ? <polygon points={points} {...common} /> : shape.shape === 'ellipse' ? <ellipse cx={width / 2} cy={height / 2} rx={width / 2} ry={height / 2} {...common} /> : <rect width={width} height={height} rx={shape.shape === 'rounded-rectangle' ? shape.radius ?? 8 : 0} {...common} />;
}

function StructuredBlockViews({ blocks }: { blocks: LayoutSettings['structuredBlocks'] }) {
  return <g className="drawing-structured-blocks" pointerEvents="none">
    {blocks.filter((block) => block.visible !== false).map((block) => {
      const { x, y, width, height } = block.geometry;
      const padding = block.padding ?? 6;
      const columns = Math.max(1, Math.floor(block.columns));
      const rows = Math.max(1, Math.floor(block.rows));
      const innerX = x + padding;
      const innerY = y + padding + (block.title ? 18 : 0);
      const innerWidth = Math.max(1, width - padding * 2);
      const innerHeight = Math.max(1, height - padding * 2 - (block.title ? 18 : 0));
      const columnWidths = normalizedSpans(block.columnWidths, columns, innerWidth);
      const rowHeights = normalizedSpans(block.rowHeights, rows, innerHeight);
      const columnOffsets = offsets(columnWidths);
      const rowOffsets = offsets(rowHeights);
      return <g key={block.id} className="drawing-structured-block">
        <rect x={x} y={y} width={width} height={height} rx={block.radius ?? 0} fill={block.fill ?? '#f8fafc'} fillOpacity={block.fillOpacity ?? 1} stroke={block.stroke ?? '#334155'} strokeWidth={block.strokeWidth ?? 1.5} />
        {block.title && <text x={x + padding} y={y + padding + 12} fill="#1f2937" fontSize={14} fontWeight={600}>{block.title}</text>}
        {block.cells.map((cell, index) => {
          const row = Math.max(0, Math.min(rows - 1, Math.floor(cell.row)));
          const column = Math.max(0, Math.min(columns - 1, Math.floor(cell.column)));
          const rowSpan = Math.max(1, Math.min(rows - row, Math.floor(cell.rowSpan ?? 1)));
          const columnSpan = Math.max(1, Math.min(columns - column, Math.floor(cell.columnSpan ?? 1)));
          const cellX = innerX + columnOffsets[column]!;
          const cellY = innerY + rowOffsets[row]!;
          const cellWidth = columnWidths.slice(column, column + columnSpan).reduce((sum, value) => sum + value, 0);
          const cellHeight = rowHeights.slice(row, row + rowSpan).reduce((sum, value) => sum + value, 0);
          const textX = cell.textAlign === 'center' ? cellX + cellWidth / 2 : cell.textAlign === 'right' ? cellX + cellWidth - 5 : cellX + 5;
          const textY = cell.verticalAlign === 'top' ? cellY + 14 : cell.verticalAlign === 'bottom' ? cellY + cellHeight - 5 : cellY + cellHeight / 2;
          return <g key={`${block.id}-${index}`}><rect x={cellX} y={cellY} width={cellWidth} height={cellHeight} fill={cell.fill ?? 'transparent'} stroke={block.stroke ?? '#94a3b8'} strokeWidth={Math.max(0.5, (block.strokeWidth ?? 1) * 0.75)} />{cell.text && <text x={textX} y={textY} textAnchor={cell.textAlign === 'center' ? 'middle' : cell.textAlign === 'right' ? 'end' : 'start'} dominantBaseline={cell.verticalAlign === 'top' ? 'auto' : cell.verticalAlign === 'bottom' ? 'auto' : 'middle'} fill={cell.textColor ?? '#1f2937'} fontSize={cell.fontSize ?? 12} fontWeight={cell.fontWeight}>{cell.text}</text>}</g>;
        })}
      </g>;
    })}
  </g>;
}

function normalizedSpans(values: readonly number[] | undefined, count: number, total: number): number[] {
  if (!values || values.length !== count || values.some((value) => !Number.isFinite(value) || value <= 0)) return Array.from({ length: count }, () => total / count);
  const sum = values.reduce((a, b) => a + b, 0);
  return values.map((value) => total * value / sum);
}

function offsets(values: readonly number[]): number[] {
  const result = [0];
  for (const value of values) result.push(result[result.length - 1]! + value);
  return result;
}

function SharedBusViews({ buses }: { buses: LayoutSettings['sharedBuses'] }) {
  return <g className="drawing-shared-buses" pointerEvents="none">
    {buses.filter((bus) => bus.visible !== false).map((bus) => {
      const { x, y, width, height } = bus.geometry;
      const vertical = bus.orientation === 'vertical';
      const cx = vertical ? x + width / 2 : x;
      const cy = vertical ? y : y + height / 2;
      const endX = vertical ? cx : x + width;
      const endY = vertical ? y + height : cy;
      const stroke = bus.stroke ?? '#2563eb';
      const strokeWidth = bus.strokeWidth ?? 5;
      const taps = bus.taps ?? [];
      return <g key={bus.id} className="drawing-shared-bus">
        <line x1={cx} y1={cy} x2={endX} y2={endY} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" />
        {bus.arrow !== 'none' && bus.arrow && <BusArrow x={bus.arrow === 'start' || bus.arrow === 'both' ? (vertical ? cx : x) : endX} y={bus.arrow === 'start' || bus.arrow === 'both' ? (vertical ? y : cy) : endY} vertical={vertical} reverse={bus.arrow === 'start'} color={stroke} />}
        {taps.map((tap) => {
          const position = tap.position;
          const tx = vertical ? cx : x + position;
          const ty = vertical ? y + position : cy;
          const length = tap.length ?? 24;
          return <g key={tap.id}><line x1={tx} y1={ty} x2={vertical ? tx + length : tx} y2={vertical ? ty : ty + length} stroke={stroke} strokeWidth={Math.max(1, strokeWidth / 2)} /><circle cx={tx} cy={ty} r={Math.max(2, strokeWidth / 2)} fill={stroke} /></g>;
        })}
        {(bus.label || bus.widthLabel) && <text x={vertical ? cx + 8 : x + 8} y={vertical ? y + 16 : cy - strokeWidth - 5} fill={stroke} fontSize={12} fontFamily="Arial, sans-serif">{[bus.label, bus.widthLabel].filter(Boolean).join(' ')}</text>}
      </g>;
    })}
  </g>;
}

function BusArrow({ x, y, vertical, reverse, color }: { x: number; y: number; vertical: boolean; reverse: boolean; color: string }) {
  const s = 7;
  const points = vertical
    ? `${x},${y} ${x - s},${y + (reverse ? s : -s)} ${x + s},${y + (reverse ? s : -s)}`
    : `${x},${y} ${x + (reverse ? s : -s)},${y - s} ${x + (reverse ? s : -s)},${y + s}`;
  return <polygon points={points} fill={color} />;
}

function AssetViews({ assets, selection, preview, onPointerDown, onPointerMove, onPointerUp, onDoubleClick }: { assets: LayoutSettings['assets']; selection?: ReadonlySet<string>; preview?: DiagramViewProps['assetDragPreview']; onPointerDown?: DiagramViewProps['onAssetPointerDown']; onPointerMove?: DiagramViewProps['onAssetPointerMove']; onPointerUp?: DiagramViewProps['onAssetPointerUp']; onDoubleClick?: DiagramViewProps['onAssetDoubleClick'] }) {
  return <g className="drawing-assets" pointerEvents="none">
    {assets.filter((asset) => asset.visible !== false).map((asset) => {
      const { x, y, width, height } = asset.geometry;
      const dx = preview?.id === asset.id ? preview.dx : 0; const dy = preview?.id === asset.id ? preview.dy : 0;
      return <image key={asset.id} className={`drawing-asset${selection?.has(asset.id) ? ' is-selected' : ''}`} x={x + dx} y={y + dy} width={width} height={height} href={asset.source} opacity={asset.opacity ?? 1} preserveAspectRatio={asset.preserveAspectRatio === false ? 'none' : 'xMidYMid meet'} aria-label={asset.alt ?? asset.id} pointerEvents="all" onPointerDown={(event) => { event.stopPropagation(); const point = svgPointerPoint(event); if (point) { event.currentTarget.setPointerCapture?.(event.pointerId); onPointerDown?.(asset.id, event.pointerId, point); } }} onPointerMove={(event) => { const point = svgPointerPoint(event); if (point) onPointerMove?.(event.pointerId, point); }} onPointerUp={(event) => { event.stopPropagation(); const point = svgPointerPoint(event); if (point) onPointerUp?.(event.pointerId, point); }} onDoubleClick={(event) => { event.stopPropagation(); onDoubleClick?.(asset.id); }} />;
    })}
  </g>;
}

function AnnotationViews({ annotations, onDoubleClick, onPointerDown, onPointerMove, onPointerUp }: { annotations: LayoutSettings['annotations']; onDoubleClick?: (annotationId: string) => void; onPointerDown?: DiagramViewProps['onAnnotationPointerDown']; onPointerMove?: DiagramViewProps['onAnnotationPointerMove']; onPointerUp?: DiagramViewProps['onAnnotationPointerUp'] }) {
  return <g className="drawing-annotations" pointerEvents="visiblePainted">
    {annotations.filter((annotation) => annotation.visible !== false).map((annotation) => {
      const { x, y, width, height } = annotation.geometry;
      const textValue = annotation.text ?? annotation.id;
      const lines = textValue.split(/\r?\n/);
      const fontSize = annotation.fontSize ?? 14;
      const color = annotation.textColor ?? '#1f2937';
      const anchor = annotation.textAlign === 'center' ? 'middle' : annotation.textAlign === 'right' ? 'end' : 'start';
      const tx = annotation.textAlign === 'center' ? x + width / 2 : annotation.textAlign === 'right' ? x + width : x;
      const lineHeight = fontSize * 1.2;
      const textHeight = lines.length * lineHeight;
      const ty = annotation.verticalAlign === 'middle' ? y + (height - textHeight) / 2 + fontSize : annotation.verticalAlign === 'bottom' ? y + height - textHeight + fontSize : y + fontSize;
      const end = annotation.end ?? { x: x + width, y };
      const localEnd = { x: end.x - x, y: end.y - y };
      const lineColor = annotation.lineColor ?? color;
      const lineWidth = annotation.lineWidth ?? 1.5;
      const annotationKind = annotation.kind ?? 'text';
      const lineShape = annotationKind === 'bracket' || annotationKind === 'brace'
        ? <path d={annotationKind === 'bracket' ? `M0,0 L0,${height} M0,0 L${localEnd.x},0 M0,${height} L${localEnd.x},${height}` : `M0,0 Q${localEnd.x / 2},${height / 2} ${localEnd.x},0 M0,${height} Q${localEnd.x / 2},${height / 2} ${localEnd.x},${height}`} fill="none" stroke={lineColor} strokeWidth={lineWidth} strokeDasharray={annotation.lineDash} />
        : <line x1={0} y1={0} x2={localEnd.x} y2={localEnd.y} stroke={lineColor} strokeWidth={lineWidth} strokeDasharray={annotation.lineDash} />;
      return <g key={annotation.id} className="drawing-annotation" transform={`translate(${x} ${y})`} onPointerDown={(event) => { event.stopPropagation(); const point = annotationPointerPoint(event); if (point) onPointerDown?.(annotation.id, event.pointerId, point); }} onPointerMove={(event) => { const point = annotationPointerPoint(event); if (point) onPointerMove?.(event.pointerId, point); }} onPointerUp={(event) => { event.stopPropagation(); const point = annotationPointerPoint(event); if (point) onPointerUp?.(event.pointerId, point); }} onDoubleClick={(event) => { event.stopPropagation(); onDoubleClick?.(annotation.id); }}>
        {annotationKind !== 'text' && lineShape}
        {annotationKind !== 'text' && annotation.arrow && <AnnotationArrows start={{ x: 0, y: 0 }} end={localEnd} mode={annotation.arrow} size={8} color={lineColor} />}
        {annotation.callout && <line className="drawing-annotation__leader" x1={width / 2} y1={height / 2} x2={annotation.callout.x - x} y2={annotation.callout.y - y} stroke={color} strokeWidth={annotation.borderWidth ?? 1} />}
        {annotation.background && <rect className="drawing-annotation__background" x={0} y={0} width={width} height={height} rx={3} fill={annotation.background} fillOpacity={annotation.backgroundOpacity ?? 1} stroke={annotation.border ?? 'none'} strokeWidth={annotation.borderWidth ?? 1} />}
        <text x={tx - x} y={ty - y} textAnchor={anchor} fill={color} fontFamily={annotation.fontFamily ?? 'Arial, sans-serif'} fontSize={fontSize} fontWeight={annotation.fontWeight} fontStyle={annotation.fontStyle}>
          {lines.map((line, index) => <tspan key={`${annotation.id}-${index}`} x={tx - x} dy={index === 0 ? 0 : lineHeight}>{line}</tspan>)}
        </text>
      </g>;
    })}
  </g>;
}

function AnnotationArrows({ start, end, mode, size, color }: { start: Point; end: Point; mode: NonNullable<LayoutSettings['annotations'][number]['arrow']>; size: number; color: string }) {
  const head = (tip: Point, other: Point, key: string) => {
    const dx = tip.x - other.x; const dy = tip.y - other.y; const len = Math.hypot(dx, dy) || 1; const ux = dx / len; const uy = dy / len; const nx = -uy; const ny = ux; const base = { x: tip.x - ux * size, y: tip.y - uy * size };
    return <polygon key={key} points={`${tip.x},${tip.y} ${base.x + nx * size * .45},${base.y + ny * size * .45} ${base.x - nx * size * .45},${base.y - ny * size * .45}`} fill={color} />;
  };
  return <>{(mode === 'start' || mode === 'both') && head(start, end, 'start')}{(mode === 'end' || mode === 'both') && head(end, start, 'end')}</>;
}

function annotationPointerPoint(event: ReactPointerEvent<SVGGElement>): Point | undefined {
  const svg = event.currentTarget.ownerSVGElement;
  const ctm = svg?.getScreenCTM();
  if (!svg || !ctm) return undefined;
  const point = svg.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  const model = point.matrixTransform(ctm.inverse());
  return { x: model.x, y: model.y };
}

/** Convert a pointer event to the model coordinates used by the SVG diagram. */
function svgPointerPoint(event: ReactPointerEvent<SVGElement>): Point | undefined {
  const svg = event.currentTarget.ownerSVGElement;
  const ctm = svg?.getScreenCTM();
  if (!svg || !ctm) return undefined;
  const point = svg.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  const model = point.matrixTransform(ctm.inverse());
  return { x: model.x, y: model.y };
}

// ---------------------------------------------------------------- Module 枠

/**
 * Module の枠。深度ごとに線幅と色を変える (仕様書 §5.1)。
 * Header に Module 名と Instance 名を出し、その下から内側余白が始まる。
 */
function ModuleFrame({
  node,
  settings,
  selected,
  onSelect,
  onPortClick,
  onPortPointerDown,
  onPortPointerMove,
  onPortPointerUp,
  onModulePortPointerDown,
  onModulePortPointerMove,
  onModulePortPointerUp,
  ownerModuleName,
}: {
  node: LayoutNode;
  settings: LayoutSettings;
  selected: boolean;
  onSelect?: (id: string, additive: boolean, alt: boolean) => void;
  onPortClick?: (port: ConnectionPort) => void;
  onPortPointerDown?: (port: ConnectionPort, pointerId: number, point?: Point) => void;
  onPortPointerMove?: (pointerId: number, point?: Point, port?: ConnectionPort) => void;
  onPortPointerUp?: (port: ConnectionPort, pointerId: number) => void;
  onModulePortPointerDown?: (port: ConnectionPort, pointerId: number, point?: Point) => void;
  onModulePortPointerMove?: (pointerId: number, point?: Point) => void;
  onModulePortPointerUp?: (port: ConnectionPort, pointerId: number, point?: Point) => void;
  ownerModuleName: string;
}) {
  const style = frameStyleFor(settings, node.depth);
  const { w, h } = node.rect;

  return (
    <g className="frame">
      <rect
        className="frame__body"
        x={0}
        y={0}
        width={w}
        height={h}
        rx={3}
        fill={style.fill}
        stroke={selected ? '#175cd3' : style.stroke}
        strokeWidth={style.strokeWidth}
        vectorEffect="non-scaling-stroke"
        onPointerDown={(event) => {
          if (event.button === 0) {
            // Module の空白/Headerクリックは Canvas の汎用 hit-test より先に
            // Module 自身を選択する。Canvas側が古い selection のまま pointerup
            // で空選択へ戻すのを防ぐため、この選択ジェスチャーはここで完結させる。
            event.stopPropagation();
            onSelect?.(node.id, event.shiftKey || event.ctrlKey, event.altKey);
          }
        }}
      />

      {/* Header。区切り線から下が内容領域 */}
      <line
        className="frame__header-rule"
        x1={0}
        y1={node.headerHeight}
        x2={w}
        y2={node.headerHeight}
        stroke={style.stroke}
        strokeWidth={style.strokeWidth * 0.6}
        vectorEffect="non-scaling-stroke"
      />

      <FrameTitle node={node} settings={settings} />

      {[...node.ports.values()].map((p) => (
        <PortMarker key={p.port.name} placement={p} node={node} settings={settings} />
      ))}
      <PortHitAreas node={node} ownerModuleName={ownerModuleName} onPortClick={onPortClick} onPortPointerDown={onPortPointerDown} onPortPointerMove={onPortPointerMove} onPortPointerUp={onPortPointerUp} onModulePortPointerDown={onModulePortPointerDown} onModulePortPointerMove={onModulePortPointerMove} onModulePortPointerUp={onModulePortPointerUp} />
    </g>
  );
}

function FrameTitle({ node, settings }: { node: LayoutNode; settings: LayoutSettings }) {
  // 優先度は Instance > Diagram > Document (仕様書 §4.3)
  const presentation = node.symbol.presentation;
  const showModule = presentation.showModuleName ?? settings.showModuleName;
  const showInstance = presentation.showInstanceName ?? settings.showInstanceName;

  const parts: string[] = [];
  if (showModule && node.moduleName) parts.push(node.moduleName);
  if (showInstance && node.instanceName !== node.moduleName) parts.push(`(${node.instanceName})`);
  if (parts.length === 0) return null;

  return (
    <text className="frame__title" x={8} y={node.headerHeight / 2} dominantBaseline="middle">
      {parts.join(' ')}
    </text>
  );
}

/**
 * inset-tab の Port マーカー (仕様書 §4.4)。
 *
 * 枠内側へ隙間0で密着する。外部接続点は枠線上 (outer)、
 * 内部接続点は Tab の内端 (inner)。
 */
function PortMarker({
  placement,
  node,
  settings,
}: {
  placement: PortPlacement;
  node: LayoutNode;
  settings: LayoutSettings;
}) {
  if (!placement.visible) return null;

  const { port, side, outer, inner } = placement;
  // frame は node.rect 原点へ平行移動済みなので、ローカル座標へ戻す
  const o = { x: outer.x - node.rect.x, y: outer.y - node.rect.y };
  const i = { x: inner.x - node.rect.x, y: inner.y - node.rect.y };

  const half = settings.portMarker.width / 2;
  const horizontal = side === 'left' || side === 'right';
  const external = settings.portPresentation === 'external';
  const edge = settings.portPresentation === 'edge';
  const outward = external ? { x: o.x + (side === 'right' ? settings.portLabels.distance : side === 'left' ? -settings.portLabels.distance : 0), y: o.y + (side === 'bottom' ? settings.portLabels.distance : side === 'top' ? -settings.portLabels.distance : 0) } : o;

  const tab = horizontal
    ? { x: Math.min(o.x, i.x), y: o.y - half, w: Math.abs(i.x - o.x), h: settings.portMarker.width }
    : { x: o.x - half, y: Math.min(o.y, i.y), w: settings.portMarker.width, h: Math.abs(i.y - o.y) };

  const showLabel =
    settings.portLabels.show && visibilityOf(settings, port.role) === 'full';

  const labelX = horizontal ? (external ? outward.x + (side === 'left' ? -4 : 4) : settings.portLabels.position === 'outside' ? (side === 'left' ? o.x - settings.portLabels.distance : o.x + settings.portLabels.distance) : i.x) : outward.x;
  const labelY = horizontal ? (external ? outward.y : i.y) : (external ? outward.y + (side === 'top' ? -4 : 4) : settings.portLabels.position === 'outside' ? (side === 'top' ? o.y - settings.portLabels.distance : o.y + settings.portLabels.distance) : i.y);
  const anchor = horizontal ? (side === 'left' ? 'end' : 'start') : 'middle';
  const verticalLabel = !horizontal && settings.portLabels.orientation === 'vertical' || (!horizontal && settings.portLabels.orientation === 'auto' && external);
  const labelTransform = verticalLabel ? `rotate(${side === 'top' ? -90 : 90} ${labelX} ${labelY})` : undefined;

  return (
    <g className={`port port--${port.direction}`}>
      {external && <line className="port__external-lead" x1={o.x} y1={o.y} x2={outward.x} y2={outward.y} />}
      <rect
        className={`port__tab${edge ? ' port__tab--edge' : ''}`}
        x={tab.x}
        y={tab.y}
        width={Math.max(tab.w, 1)}
        height={Math.max(tab.h, 1)}
        vectorEffect="non-scaling-stroke"
      />
      {showLabel && (
        <text className="port__label" x={labelX} y={labelY} textAnchor={anchor} dominantBaseline="middle" transform={labelTransform}>
          {port.displayName ?? port.name}
          {typeof port.width === 'number' && port.width > 1 ? `[${port.width - 1}:0]` : ''}
        </text>
      )}
    </g>
  );
}

// ---------------------------------------------------------------- 配線

function EdgeView({ edge, settings, moduleName, onContextMenu, onDoubleClick, onNetLabelPointerDown, onNetLabelPointerMove, onNetLabelPointerUp }: { edge: LayoutEdge; settings: LayoutSettings; moduleName: string; onContextMenu?: DiagramViewProps['onEdgeContextMenu']; onDoubleClick?: DiagramViewProps['onEdgeDoubleClick']; onNetLabelPointerDown?: DiagramViewProps['onNetLabelPointerDown']; onNetLabelPointerMove?: DiagramViewProps['onNetLabelPointerMove']; onNetLabelPointerUp?: DiagramViewProps['onNetLabelPointerUp'] }) {
  // hidden の Net は描かない。ただし論理接続は保持され Validation は継続する (§10)
  if (!edge.visible) return null;

  const cls = `edge edge--${edge.net.role ?? 'data'}`;
  const bus = typeof edge.net.width === 'number' && edge.net.width > 1;
  const visualWidth = edge.net.visualStrokeWidth ?? (bus ? 2.4 : 1.3);

  return (
    <g className={cls}>
      {edge.paths.map((path, i) => (
        <polyline
          key={i}
          className={`edge__line${bus ? ' edge__line--bus' : ''}`}
          points={path.map((p) => `${p.x},${p.y}`).join(' ')}
          fill="none"
          vectorEffect="non-scaling-stroke"
          stroke={edge.net.visualStroke}
          strokeWidth={visualWidth}
          pointerEvents="stroke"
          onContextMenu={(event) => onContextMenu?.(moduleName, edge.net.name, path, event)}
          onDoubleClick={(event) => onDoubleClick?.(moduleName, edge.net.name, path, event)}
        />
      ))}
      {edge.paths.map((path, i) => <ArrowHeads key={`arrow-${i}`} path={path} mode={edge.net.arrow ?? 'none'} size={edge.net.arrowSize ?? 8} />)}

      {edge.net.throughput && edge.paths.map((path, i) => {
        const middle = path[Math.floor(path.length / 2)] ?? path[0];
        if (!middle) return null;
        return <text key={`throughput-${i}`} className="edge__throughput" x={middle.x + (edge.net.throughputOffset?.x ?? 0)} y={middle.y + (edge.net.throughputOffset?.y ?? -8)} textAnchor="middle" pointerEvents="none">{edge.net.throughput}</text>;
      })}

      {(settings.netLabels[edge.net.name] ?? [{ id: `auto-label-${edge.net.name}`, netId: edge.net.name }]).filter((label) => label.visible !== false).map((label, index) => {
        const path = edge.paths[index % Math.max(1, edge.paths.length)] ?? [];
        const middle = path[Math.floor(path.length / 2)] ?? path[0];
        if (!middle) return null;
        const anchor = label.anchor ?? { x: middle.x, y: middle.y };
        const text = label.text ?? `${edge.net.name}${typeof edge.net.width === 'number' && edge.net.width > 1 ? `[${edge.net.width - 1}:0]` : ''}`;
        return <text key={label.id} className="edge__label" x={anchor.x} y={anchor.y - 5} textAnchor="middle" pointerEvents="all" onPointerDown={(event) => { event.stopPropagation(); onNetLabelPointerDown?.(edge.net.name, label.id, event.pointerId); event.currentTarget.setPointerCapture?.(event.pointerId); }} onPointerMove={(event) => { const point = svgPointerPointFromEvent(event); if (point) onNetLabelPointerMove?.(event.pointerId, point); }} onPointerUp={(event) => { const point = svgPointerPointFromEvent(event); if (point) onNetLabelPointerUp?.(event.pointerId, point); }}>{text}</text>;
      })}

      {/* 丸を描くのは明示 Junction だけ。交差点には置かない (§7.4) */}
      {edge.junctions.map((j) => (
        <Fragment key={j.id}>
          {settings.junctions.shape === 'square' ? (
            <rect
              className="edge__junction"
              x={j.at.x - j.diameter / 2}
              y={j.at.y - j.diameter / 2}
              width={j.diameter}
              height={j.diameter}
            />
          ) : (
            <circle className="edge__junction" cx={j.at.x} cy={j.at.y} r={j.diameter / 2} />
          )}
        </Fragment>
      ))}
    </g>
  );
}

function ArrowHeads({ path, mode, size }: { path: readonly Point[]; mode: NonNullable<LayoutEdge['net']['arrow']>; size: number }) {
  if (mode === 'none' || path.length < 2) return null;
  const head = (a: Point, b: Point, key: string) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length < 0.01) return null;
    const ux = dx / length;
    const uy = dy / length;
    const nx = -uy;
    const ny = ux;
    const tip = b;
    const base = { x: b.x - ux * size, y: b.y - uy * size };
    return <polygon key={key} className="edge__arrow" points={`${tip.x},${tip.y} ${base.x + nx * size * 0.45},${base.y + ny * size * 0.45} ${base.x - nx * size * 0.45},${base.y - ny * size * 0.45}`} />;
  };
  return <>{(mode === 'start' || mode === 'both') && head(path[1]!, path[0]!, 'start')}{(mode === 'end' || mode === 'both') && head(path[path.length - 2]!, path[path.length - 1]!, 'end')}</>;
}

function svgPointerPointFromEvent(event: ReactPointerEvent<SVGTextElement>): Point | undefined {
  const svg = event.currentTarget.ownerSVGElement;
  const ctm = svg?.getScreenCTM();
  if (!svg || !ctm) return undefined;
  const point = svg.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  const model = point.matrixTransform(ctm.inverse());
  return { x: model.x, y: model.y };
}
