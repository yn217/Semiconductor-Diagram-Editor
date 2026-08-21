/**
 * SVG エクスポート。
 *
 * 仕様書は「SVG を第一級 Renderer/Export 形式とする」と定めている。
 * 画面と同じ SvgNode ツリーから書き出すので、見えているものと出力が一致する。
 * React には依存しない (core だけで完結する)。
 */

import type { DiagramLayout, LayoutEdge, LayoutNode, PortPlacement } from '../layout/types';
import { frameStyleFor, visibilityOf, type LayoutSettings } from '../layout/settings';
import { circle, g, line, node, rect, text, toSvgString, r2 } from '../symbols/svg';
import type { SvgNode } from '../symbols/types';

export interface ExportOptions {
  /** 余白 (論理単位)。 */
  margin?: number;
  /** 文書タイトル。`<title>` として埋め込む。 */
  title?: string;
  /** ピクセル寸法。省略時は論理単位をそのまま使う。 */
  pixelWidth?: number;
  /**
   * 部分領域だけを書き出す (論理座標系、余白を含まない図の座標)。
   * 省略時は従来どおり文書全体 (+margin) を書き出す。
   */
  viewport?: { x: number; y: number; w: number; h: number };
}

export function exportSvg(
  layout: DiagramLayout,
  settings: LayoutSettings,
  options: ExportOptions = {},
): string {
  const margin = options.margin ?? 24;
  const fullW = layout.size.w + margin * 2;
  const fullH = layout.size.h + margin * 2;
  const vb = options.viewport
    ? options.viewport
    : { x: -margin, y: -margin, w: fullW, h: fullH };
  const scale = options.pixelWidth ? options.pixelWidth / vb.w : 1;

  const children: SvgNode[] = [];
  if (options.title) children.push({ tag: 'title', text: options.title });

  children.push(styleNode());
  children.push(rect(-margin, -margin, fullW, fullH, { fill: settings.background }));
  children.push(renderNode(layout.root, settings));
  children.push(...settings.assets.filter((asset) => asset.visible !== false).map((asset) => imageNode(asset)));
  children.push(...settings.sharedBuses.filter((bus) => bus.visible !== false).map(renderSharedBus));
  children.push(...settings.shapes.filter((shape) => shape.visible !== false).map(renderShape));
  children.push(...settings.annotations.filter((annotation) => annotation.visible !== false).map(renderAnnotation));

  const root = node(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      viewBox: `${r2(vb.x)} ${r2(vb.y)} ${r2(vb.w)} ${r2(vb.h)}`,
      width: r2(vb.w * scale),
      height: r2(vb.h * scale),
      'font-family': 'Arial, Helvetica, sans-serif',
    },
    children,
  );

  return `<?xml version="1.0" encoding="UTF-8"?>\n${toSvgString(root)}\n`;
}

/**
 * 画面用 CSS と同じ見た目を出力へ埋め込む。
 * 外部 CSS に依存すると、単体の .svg として開いたときに崩れる。
 */
function styleNode(): SvgNode {
  return {
    tag: 'style',
    text: `
.frame__title{font-size:11px;font-weight:700;fill:#17202b}
.port__tab{fill:#eef2f7;stroke:none}
.port--output .port__tab{fill:#fdecdd}
.port--inout .port__tab{fill:#ede4fb}
.port__label{font-size:8px;fill:#334155}
.node__instance-name{font-size:8.5px;fill:#175cd3;font-family:Consolas,monospace}
.edge__line{stroke:#1f2937;stroke-width:1.3;fill:none;stroke-linejoin:round}
.edge__line--bus{stroke-width:2.4}
.edge__throughput{fill:#1d4ed8;font-size:11px;font-weight:700;paint-order:stroke;stroke:#fff;stroke-width:3px;stroke-linejoin:round}
.edge--clock .edge__line{stroke:#2166bb}
.edge--reset .edge__line{stroke:#c0392b}
.edge__junction{fill:#111827}
`.trim(),
    attrs: { type: 'text/css' },
  };
}

function renderNode(n: LayoutNode, settings: LayoutSettings): SvgNode {
  if (n.kind === 'module-expanded') {
    return g({ class: 'node node--module' }, [
      moduleFrame(n, settings),
      g({ class: 'node__edges' }, n.edges.map((e) => edge(e, settings))),
      ...n.children.map((c) => renderNode(c, settings)),
    ]);
  }

  const children: SvgNode[] = [];
  if (n.instance) {
    children.push(g({ transform: `translate(${r2(n.rect.x)} ${r2(n.rect.y)})` }, [n.instance.node]));
  }
  if (settings.showInstanceName && n.kind !== 'placeholder') {
    children.push(
      text(n.rect.x + n.rect.w / 2, n.rect.y + n.rect.h + 11, n.instanceName, {
        class: 'node__instance-name',
        weight: 400,
      }),
    );
  }
  return g({ class: `node node--${n.kind}` }, children);
}

function moduleFrame(n: LayoutNode, settings: LayoutSettings): SvgNode {
  const style = frameStyleFor(settings, n.depth);
  const { x, y, w, h } = n.rect;

  const children: SvgNode[] = [
    rect(x, y, w, h, {
      rx: 3,
      fill: style.fill,
      stroke: style.stroke,
      'stroke-width': style.strokeWidth,
    }),
    line(x, y + n.headerHeight, x + w, y + n.headerHeight, {
      stroke: style.stroke,
      'stroke-width': style.strokeWidth * 0.6,
      opacity: 0.45,
    }),
  ];

  const title = frameTitle(n, settings);
  if (title) {
    children.push(
      text(x + 8, y + n.headerHeight / 2, title, {
        class: 'frame__title',
        anchor: 'start',
        baseline: 'middle',
      }),
    );
  }

  for (const p of n.ports.values()) {
    const marker = portMarker(p, settings);
    if (marker) children.push(marker);
  }

  return g({ class: 'frame' }, children);
}

function frameTitle(n: LayoutNode, settings: LayoutSettings): string {
  const p = n.symbol.presentation;
  const parts: string[] = [];
  if ((p.showModuleName ?? settings.showModuleName) && n.moduleName) parts.push(n.moduleName);
  if ((p.showInstanceName ?? settings.showInstanceName) && n.instanceName !== n.moduleName) {
    parts.push(`(${n.instanceName})`);
  }
  return parts.join(' ');
}

function portMarker(p: PortPlacement, settings: LayoutSettings): SvgNode | undefined {
  if (!p.visible) return undefined;

  const horizontal = p.side === 'left' || p.side === 'right';
  const half = settings.portMarker.width / 2;

  const tab = horizontal
    ? {
        x: Math.min(p.outer.x, p.inner.x),
        y: p.outer.y - half,
        w: Math.abs(p.inner.x - p.outer.x),
        h: settings.portMarker.width,
      }
    : {
        x: p.outer.x - half,
        y: Math.min(p.outer.y, p.inner.y),
        w: settings.portMarker.width,
        h: Math.abs(p.inner.y - p.outer.y),
      };

  const children: SvgNode[] = [
    rect(tab.x, tab.y, Math.max(tab.w, 1), Math.max(tab.h, 1), { class: 'port__tab' }),
  ];

  if (settings.portLabels.show && visibilityOf(settings, p.port.role) === 'full') {
    const d = settings.portLabels.distance;
    const lx = horizontal ? (p.side === 'left' ? p.inner.x + d : p.inner.x - d) : p.outer.x;
    const width =
      typeof p.port.width === 'number' && p.port.width > 1 ? `[${p.port.width - 1}:0]` : '';
    children.push(
      text(lx, p.inner.y, `${p.port.displayName ?? p.port.name}${width}`, {
        class: 'port__label',
        anchor: horizontal ? (p.side === 'left' ? 'start' : 'end') : 'middle',
        weight: 400,
      }),
    );
  }

  return g({ class: `port port--${p.port.direction}` }, children);
}

function edge(e: LayoutEdge, settings: LayoutSettings): SvgNode {
  if (!e.visible) return g(undefined, []);

  const bus = typeof e.net.width === 'number' && e.net.width > 1;
  const visualWidth = e.net.visualStrokeWidth ?? (bus ? 2.4 : 1.3);
  const children: SvgNode[] = e.paths.map((path) =>
    node('polyline', {
      class: `edge__line${bus ? ' edge__line--bus' : ''}`,
      points: path.map((p) => `${r2(p.x)},${r2(p.y)}`).join(' '),
      ...(e.net.visualStroke ? { stroke: e.net.visualStroke } : {}),
      'stroke-width': visualWidth,
    }),
  );

  for (const j of e.junctions) {
    children.push(
      settings.junctions.shape === 'square'
        ? rect(j.at.x - j.diameter / 2, j.at.y - j.diameter / 2, j.diameter, j.diameter, {
            class: 'edge__junction',
          })
        : circle(j.at.x, j.at.y, j.diameter / 2, { class: 'edge__junction' }),
    );
  }

  if (e.net.throughput) {
    for (const path of e.paths) {
      const middle = path[Math.floor(path.length / 2)] ?? path[0];
      if (middle) children.push(text(middle.x + (e.net.throughputOffset?.x ?? 0), middle.y + (e.net.throughputOffset?.y ?? -8), e.net.throughput, { class: 'edge__throughput', anchor: 'middle', weight: 700 }));
    }
  }
  for (const path of e.paths) {
    if (e.net.arrow === 'end' || e.net.arrow === 'both') children.push(arrow(path[path.length - 2], path[path.length - 1], e.net.arrowSize ?? 8));
    if (e.net.arrow === 'start' || e.net.arrow === 'both') children.push(arrow(path[1], path[0], e.net.arrowSize ?? 8));
  }

  const labels = settings.netLabels[e.net.name] ?? [{ id: `auto-label-${e.net.name}`, netId: e.net.name }];
  labels.filter((label) => label.visible !== false).forEach((label, index) => {
    const path = e.paths[index % Math.max(1, e.paths.length)] ?? [];
    const middle = path[Math.floor(path.length / 2)] ?? path[0];
    if (!middle) return;
    const anchor = label.anchor ?? middle;
    const textValue = label.text ?? `${e.net.name}${typeof e.net.width === 'number' && e.net.width > 1 ? `[${e.net.width - 1}:0]` : ''}`;
    children.push(text(anchor.x, anchor.y - 5, textValue, { class: 'edge__label', anchor: 'middle' }));
  });

  return g({ class: `edge edge--${e.net.role ?? 'data'}` }, children);
}

function renderShape(shape: LayoutSettings['shapes'][number]): SvgNode {
  const { x, y, width, height } = shape.geometry;
  const attrs = { fill: shape.fill ?? '#dbeafe', 'fill-opacity': shape.fillOpacity ?? 1, stroke: shape.stroke ?? '#2563eb', 'stroke-width': shape.strokeWidth ?? 1.5, ...(shape.dash ? { 'stroke-dasharray': shape.dash } : {}) };
  const points = shape.shape === 'triangle' ? `${width / 2},0 ${width},${height} 0,${height}` : shape.shape === 'trapezoid' ? `${width * .2},0 ${width * .8},0 ${width},${height} 0,${height}` : shape.shape === 'chevron' ? `0,0 ${width * .75},0 ${width},${height / 2} ${width * .75},${height} 0,${height} ${width * .25},${height / 2}` : undefined;
  const shapeNode = points ? node('polygon', { points, ...attrs }) : shape.shape === 'ellipse' ? node('ellipse', { cx: width / 2, cy: height / 2, rx: width / 2, ry: height / 2, ...attrs }) : rect(0, 0, width, height, { rx: shape.shape === 'rounded-rectangle' ? shape.radius ?? 8 : 0, ...attrs });
  const children: SvgNode[] = [shapeNode];
  if (shape.text) children.push(text(width / 2, height / 2, shape.text, { fill: shape.textColor ?? attrs.stroke, size: shape.fontSize ?? 14, anchor: 'middle' }));
  const transform = shape.rotation ? `translate(${r2(x + width / 2)} ${r2(y + height / 2)}) rotate(${shape.rotation}) translate(${r2(-width / 2)} ${r2(-height / 2)})` : `translate(${r2(x)} ${r2(y)})`;
  return g({ class: 'drawing-shape', transform }, children);
}

function renderSharedBus(bus: LayoutSettings['sharedBuses'][number]): SvgNode {
  const { x, y, width, height } = bus.geometry;
  const vertical = bus.orientation === 'vertical';
  const cx = vertical ? x + width / 2 : x;
  const cy = vertical ? y : y + height / 2;
  const endX = vertical ? cx : x + width;
  const endY = vertical ? y + height : cy;
  const stroke = bus.stroke ?? '#2563eb';
  const strokeWidth = bus.strokeWidth ?? 5;
  const children: SvgNode[] = [line(cx, cy, endX, endY, { stroke, 'stroke-width': strokeWidth, 'stroke-linecap': 'round' })];
  for (const tap of bus.taps ?? []) {
    const tx = vertical ? cx : x + tap.position;
    const ty = vertical ? y + tap.position : cy;
    const length = tap.length ?? 24;
    children.push(line(tx, ty, vertical ? tx + length : tx, vertical ? ty : ty + length, { stroke, 'stroke-width': Math.max(1, strokeWidth / 2) }));
    children.push(circle(tx, ty, Math.max(2, strokeWidth / 2), { fill: stroke }));
  }
  if (bus.label || bus.widthLabel) children.push(text(vertical ? cx + 8 : x + 8, vertical ? y + 16 : cy - strokeWidth - 5, [bus.label, bus.widthLabel].filter(Boolean).join(' '), { fill: stroke, size: 12, family: 'Arial, sans-serif' }));
  return g({ class: 'drawing-shared-bus' }, children);
}

function imageNode(asset: LayoutSettings['assets'][number]): SvgNode {
  const { x, y, width, height } = asset.geometry;
  return { tag: 'image', attrs: { x: r2(x), y: r2(y), width: r2(width), height: r2(height), href: asset.source, opacity: asset.opacity ?? 1, preserveAspectRatio: asset.preserveAspectRatio === false ? 'none' : 'xMidYMid meet', ...(asset.alt ? { 'aria-label': asset.alt } : {}) } };
}

function renderAnnotation(annotation: LayoutSettings['annotations'][number]): SvgNode {
  const { x, y, width, height } = annotation.geometry;
  const lines = (annotation.text ?? annotation.id).split(/\r?\n/);
  const fontSize = annotation.fontSize ?? 14;
  const color = annotation.textColor ?? '#1f2937';
  const anchor = annotation.textAlign === 'center' ? 'middle' : annotation.textAlign === 'right' ? 'end' : 'start';
  const tx = annotation.textAlign === 'center' ? width / 2 : annotation.textAlign === 'right' ? width : 0;
  const lineHeight = fontSize * 1.2;
  const textHeight = lines.length * lineHeight;
  const ty = annotation.verticalAlign === 'middle' ? (height - textHeight) / 2 + fontSize : annotation.verticalAlign === 'bottom' ? height - textHeight + fontSize : fontSize;
  const children: SvgNode[] = [];
  const end = annotation.end ?? { x: x + width, y };
  if (annotation.kind && annotation.kind !== 'text') {
    children.push(line(0, 0, end.x - x, end.y - y, { stroke: annotation.lineColor ?? annotation.textColor ?? '#1f2937', 'stroke-width': annotation.lineWidth ?? 1.5, ...(annotation.lineDash ? { 'stroke-dasharray': annotation.lineDash } : {}) }));
  }
  if (annotation.callout) children.push(line(width / 2, height / 2, annotation.callout.x - x, annotation.callout.y - y, { stroke: color, 'stroke-width': annotation.borderWidth ?? 1 }));
  if (annotation.background) children.push(rect(0, 0, width, height, { fill: annotation.background, 'fill-opacity': annotation.backgroundOpacity ?? 1, stroke: annotation.border ?? 'none', 'stroke-width': annotation.borderWidth ?? 1, rx: 3 }));
  children.push({ tag: 'text', attrs: { x: tx, y: ty, 'text-anchor': anchor, fill: color, 'font-family': annotation.fontFamily ?? 'Arial, sans-serif', 'font-size': fontSize, 'font-weight': annotation.fontWeight, 'font-style': annotation.fontStyle }, children: lines.map((value, index) => ({ tag: 'tspan', attrs: { x: tx, dy: index === 0 ? 0 : lineHeight }, text: value })) });
  return g({ class: 'drawing-annotation', transform: `translate(${r2(x)} ${r2(y)})` }, children);
}

function arrow(a: { x: number; y: number } | undefined, b: { x: number; y: number } | undefined, size: number): SvgNode {
  if (!a || !b) return g(undefined, []);
  const dx = b.x - a.x; const dy = b.y - a.y; const length = Math.hypot(dx, dy);
  if (length < 0.01) return g(undefined, []);
  const ux = dx / length; const uy = dy / length; const nx = -uy; const ny = ux;
  const base = { x: b.x - ux * size, y: b.y - uy * size };
  return node('polygon', { class: 'edge__arrow', points: `${b.x},${b.y} ${base.x + nx * size * 0.45},${base.y + ny * size * 0.45} ${base.x - nx * size * 0.45},${base.y - ny * size * 0.45}` });
}
