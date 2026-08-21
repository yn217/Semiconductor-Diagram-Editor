/**
 * SVG Renderer (仕様書 §12 の Renderer 層)。
 *
 * Document Model からは完全に分離してあり、入力は DiagramLayout と描画設定だけ。
 * ここでレイアウト計算をしないこと——描いたものと配置結果が食い違う原因になる。
 */

import { Fragment, type ReactElement, useEffect, useRef, useState } from 'react';

import type { DiagramLayout, LayoutEdge, LayoutNode, PortPlacement, SymbolGeometry } from '../core/layout/types';
import { frameStyleFor, type LayoutSettings } from '../core/layout/settings';
import { visibilityOf } from '../core/layout/settings';
import { symbolGeometryOf } from '../core/layout/renderScene';
import { SvgTree } from './SvgTree';
import type { DragPreview } from '../interaction/useCanvasInteraction';
import type { ConnectionPort } from '../interaction/connection';
import type { Point } from '../core/model/types';
import type { Direction } from '../core/model/types';
import type { Tool } from '../interaction/useCanvasInteraction';

let activePortDrag: { moved: boolean } | undefined;

export interface DiagramViewProps {
  layout: DiagramLayout;
  settings: LayoutSettings;
  selection?: ReadonlySet<string>;
  /** ドラッグ移動中のプレビュー位置オフセット (ドキュメント変更なし、視覚フィードバックのみ)。 */
  dragPreview?: DragPreview;
  /** `alt` は Alt+クリックによる「JSON へ移動」ジェスチャーを示す。 */
  onSelect?: (id: string, additive: boolean, alt: boolean) => void;
  onPortClick?: (port: ConnectionPort) => void;
  onPortDragDrop?: (source: ConnectionPort, destination: ConnectionPort) => void;
  onPortDragCancel?: () => void;
  tool?: Tool;
}

export function DiagramView({ layout, settings, selection, dragPreview, onSelect, onPortClick, onPortDragDrop, onPortDragCancel, tool }: DiagramViewProps) {
  const [connectionPreview, setConnectionPreview] = useState<{ source: Point; current: Point }>();
  const [connectionSource, setConnectionSource] = useState<{ port: ConnectionPort; at: Point }>();
  const beginConnectionDrag = (port: ConnectionPort, at: Point) => {
    setConnectionSource({ port, at });
    setConnectionPreview({ source: at, current: at });
  };
  const updateConnectionDrag = (current: Point) => {
    setConnectionPreview((preview) => (preview ? { ...preview, current } : preview));
  };
  const finishConnectionDrag = (destination?: ConnectionPort) => {
    if (connectionSource && destination) onPortDragDrop?.(connectionSource.port, destination);
    else onPortDragCancel?.();
    setConnectionSource(undefined);
    setConnectionPreview(undefined);
  };
  useEffect(() => {
    if (!connectionSource) return;
    const onMove = (event: PointerEvent) => {
      if (activePortDrag) activePortDrag.moved = true;
      updateConnectionDrag(documentPointFromPointer(event));
    };
    const onUp = (event: PointerEvent) => {
      if (!event.defaultPrevented) {
        activePortDrag = undefined;
        const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<SVGRectElement>('rect.port__hit-area');
        finishConnectionDrag(target ? portFromHitArea(target) : undefined);
      }
    };
    const onCancel = () => {
      activePortDrag = undefined;
      finishConnectionDrag();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') finishConnectionDrag();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [connectionSource]);
  useEffect(() => {
    if (tool !== 'connect' && connectionSource) finishConnectionDrag();
  }, [tool, connectionSource]);
  return (
    <g className="diagram">
      {connectionPreview && (
        <line
          className="connection-drag-preview"
          x1={connectionPreview.source.x}
          y1={connectionPreview.source.y}
          x2={connectionPreview.current.x}
          y2={connectionPreview.current.y}
          stroke="#175cd3"
          strokeWidth={2}
          strokeDasharray="6 4"
          vectorEffect="non-scaling-stroke"
          pointerEvents="none"
        />
      )}
      <NodeView
        node={layout.root}
        settings={settings}
        selection={selection}
        dragPreview={dragPreview}
        onSelect={onSelect}
        onPortClick={onPortClick}
        onPortDragStart={beginConnectionDrag}
        onPortDragMove={updateConnectionDrag}
        onPortDragEnd={finishConnectionDrag}
      />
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
  onPortDragStart,
  onPortDragMove,
  onPortDragEnd,
}: {
  node: LayoutNode;
  settings: LayoutSettings;
  selection?: ReadonlySet<string>;
  dragPreview?: DragPreview;
  onSelect?: (id: string, additive: boolean, alt: boolean) => void;
  onPortClick?: (port: ConnectionPort) => void;
  onPortDragStart?: (port: ConnectionPort, at: Point) => void;
  onPortDragMove?: (at: Point) => void;
  onPortDragEnd?: (port?: ConnectionPort) => void;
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
    const transform = dragOffset
      ? `translate(${node.rect.x + dragOffset.dx} ${node.rect.y + dragOffset.dy})`
      : `translate(${node.rect.x} ${node.rect.y})`;
    return (
      <g
        className={`node node--module${selected ? ' is-selected' : ''}`}
        transform={transform}
        onClick={handle}
      >
        <ModuleFrame node={node} settings={settings} selected={selected} onPortClick={onPortClick} onPortDragStart={onPortDragStart} onPortDragMove={onPortDragMove} onPortDragEnd={onPortDragEnd} />

        {/* 内部配線は子ノードの下に敷く */}
        <g className="node__edges" transform={`translate(${-node.rect.x} ${-node.rect.y})`}>
          {node.edges.map((edge) => (
            <EdgeView key={edge.net.name} edge={edge} settings={settings} />
          ))}
        </g>

        <g transform={`translate(${-node.rect.x} ${-node.rect.y})`}>
          {node.children.map((c) => (
            <NodeView
              key={c.id}
              node={c}
              settings={settings}
              selection={selection}
              dragPreview={dragPreview}
              onSelect={onSelect}
              onPortClick={onPortClick}
              onPortDragStart={onPortDragStart}
              onPortDragMove={onPortDragMove}
              onPortDragEnd={onPortDragEnd}
            />
          ))}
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
      <PortHitAreas node={node} onPortClick={onPortClick} onPortDragStart={onPortDragStart} onPortDragMove={onPortDragMove} onPortDragEnd={onPortDragEnd} />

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

function PortHitAreas({ node, onPortClick, onPortDragStart, onPortDragMove, onPortDragEnd }: {
  node: LayoutNode;
  onPortClick?: (port: ConnectionPort) => void;
  onPortDragStart?: (port: ConnectionPort, at: Point) => void;
  onPortDragMove?: (at: Point) => void;
  onPortDragEnd?: (port?: ConnectionPort) => void;
}) {
  if (!onPortClick) return null;
  return <g className="port-hit-areas">{[...node.ports.values()].map((placement) => {
    const point = placement.outer;
    const endpoint = node.instance ? `${node.instanceName}.${placement.port.name}` : `$self.${placement.port.name}`;
    const port: ConnectionPort = { endpoint, moduleName: node.moduleName ?? '', direction: placement.port.direction, width: placement.port.width };
    return <PortHitArea key={placement.port.name} node={node} point={point} port={port} onPortClick={onPortClick} onPortDragStart={onPortDragStart} onPortDragMove={onPortDragMove} onPortDragEnd={onPortDragEnd} />;
  })}</g>;
}

function PortHitArea({ node, point, port, onPortClick, onPortDragStart, onPortDragMove, onPortDragEnd }: {
  node: LayoutNode;
  point: Point;
  port: ConnectionPort;
  onPortClick?: (port: ConnectionPort) => void;
  onPortDragStart?: (port: ConnectionPort, at: Point) => void;
  onPortDragMove?: (at: Point) => void;
  onPortDragEnd?: (port?: ConnectionPort) => void;
}) {
  const moved = useRef(false);
  const start = useRef<{ x: number; y: number } | undefined>(undefined);
  return <rect
    className="port__hit-area"
    x={point.x - node.rect.x - 8}
    y={point.y - node.rect.y - 8}
    width={16}
    height={16}
    data-endpoint={port.endpoint}
    data-module={port.moduleName}
    data-direction={port.direction}
    data-width={port.width === undefined ? '' : String(port.width)}
    onPointerDown={(event) => {
      event.stopPropagation();
      moved.current = false;
      activePortDrag = { moved: false };
      start.current = { x: event.clientX, y: event.clientY };
      onPortDragStart?.(port, point);
    }}
    onPointerMove={(event) => {
      const origin = start.current;
      if (!origin) return;
      if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) >= 4) {
        moved.current = true;
        if (activePortDrag) activePortDrag.moved = true;
      }
      if (moved.current) onPortDragMove?.(svgPointFromPointer(event));
    }}
    onPointerUp={(event) => {
      event.stopPropagation();
      event.preventDefault();
      start.current = undefined;
      if (activePortDrag?.moved || moved.current) {
        const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<SVGRectElement>('rect.port__hit-area');
        onPortDragEnd?.(target ? portFromHitArea(target) : undefined);
      }
      else onPortClick?.(port);
      activePortDrag = undefined;
      moved.current = false;
    }}
    onPointerCancel={(event) => {
      event.stopPropagation();
      start.current = undefined;
      if (activePortDrag?.moved || moved.current) onPortDragEnd?.();
      activePortDrag = undefined;
      moved.current = false;
    }}
    onClick={(event) => event.stopPropagation()}
  />;
}

function svgPointFromPointer(event: React.PointerEvent<SVGRectElement>): Point {
  const svg = event.currentTarget.ownerSVGElement;
  const matrix = svg?.getScreenCTM();
  if (!matrix) return { x: event.clientX, y: event.clientY };
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  return { x: point.x, y: point.y };
}

function documentPointFromPointer(event: PointerEvent): Point {
  const svg = document.querySelector<SVGSVGElement>('svg.canvas');
  const matrix = svg?.getScreenCTM();
  if (!matrix) return { x: event.clientX, y: event.clientY };
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  return { x: point.x, y: point.y };
}

function portFromHitArea(element: SVGRectElement): ConnectionPort {
  return {
    endpoint: element.dataset.endpoint ?? '',
    moduleName: element.dataset.module ?? '',
    direction: (element.dataset.direction ?? 'inout') as Direction,
    width: element.dataset.width || undefined,
  };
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
  onPortClick,
  onPortDragStart,
  onPortDragMove,
  onPortDragEnd,
}: {
  node: LayoutNode;
  settings: LayoutSettings;
  selected: boolean;
  onPortClick?: (port: ConnectionPort) => void;
  onPortDragStart?: (port: ConnectionPort, at: Point) => void;
  onPortDragMove?: (at: Point) => void;
  onPortDragEnd?: (port?: ConnectionPort) => void;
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
      <PortHitAreas node={node} onPortClick={onPortClick} onPortDragStart={onPortDragStart} onPortDragMove={onPortDragMove} onPortDragEnd={onPortDragEnd} />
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

  const tab = horizontal
    ? { x: Math.min(o.x, i.x), y: o.y - half, w: Math.abs(i.x - o.x), h: settings.portMarker.width }
    : { x: o.x - half, y: Math.min(o.y, i.y), w: settings.portMarker.width, h: Math.abs(i.y - o.y) };

  const showLabel =
    settings.portLabels.show && visibilityOf(settings, port.role) === 'full';

  const labelX = horizontal
    ? side === 'left'
      ? i.x + settings.portLabels.distance
      : i.x - settings.portLabels.distance
    : o.x;
  const anchor = horizontal ? (side === 'left' ? 'start' : 'end') : 'middle';

  return (
    <g className={`port port--${port.direction}`}>
      <rect
        className="port__tab"
        x={tab.x}
        y={tab.y}
        width={Math.max(tab.w, 1)}
        height={Math.max(tab.h, 1)}
        vectorEffect="non-scaling-stroke"
      />
      {showLabel && (
        <text className="port__label" x={labelX} y={i.y} textAnchor={anchor} dominantBaseline="middle">
          {port.displayName ?? port.name}
          {typeof port.width === 'number' && port.width > 1 ? `[${port.width - 1}:0]` : ''}
        </text>
      )}
    </g>
  );
}

// ---------------------------------------------------------------- 配線

function EdgeView({ edge, settings }: { edge: LayoutEdge; settings: LayoutSettings }) {
  // hidden の Net は描かない。ただし論理接続は保持され Validation は継続する (§10)
  if (!edge.visible) return null;

  const cls = `edge edge--${edge.net.role ?? 'data'}`;
  const bus = typeof edge.net.width === 'number' && edge.net.width > 1;

  return (
    <g className={cls}>
      {edge.paths.map((path, i) => (
        <polyline
          key={i}
          className={`edge__line${bus ? ' edge__line--bus' : ''}`}
          points={path.map((p) => `${p.x},${p.y}`).join(' ')}
          fill="none"
          vectorEffect="non-scaling-stroke"
        />
      ))}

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
