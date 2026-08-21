import type { SymbolDefinition, SymbolPrimitive } from '../symbolLibrary/types';
import { validateSymbolDefinition } from '../symbolLibrary/validate';
import type { PortAnchor, SymbolDef, SymbolProps, SymbolStyle, SvgNode } from './types';
import { register } from './registry';
import { node } from './svg';

const customDefinitions = new Map<string, SymbolDefinition>();
const customRoutingDiagnostics = new Map<string, string[]>();

const NORMAL_BY_ORIENTATION = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
} as const;

export function registerCustomDefinition(definition: SymbolDefinition): void {
  const copy = structuredClone(definition);
  customDefinitions.set(copy.id, copy);
  const diagnostics = routingDiagnostics(copy);
  customRoutingDiagnostics.set(copy.id, diagnostics);
  register(toSymbolDef(copy, diagnostics.length === 0));
}

export function getCustomDefinition(id: string): SymbolDefinition | undefined {
  const value = customDefinitions.get(id);
  return value ? structuredClone(value) : undefined;
}

/** Returns non-fatal routing validation messages for a custom definition. */
export function getCustomRoutingDiagnostics(id: string): readonly string[] {
  return [...(customRoutingDiagnostics.get(id) ?? [])];
}

function toSymbolDef(definition: SymbolDefinition, routingV2: boolean): SymbolDef {
  return {
    type: 'custom' as SymbolDef['type'],
    variant: definition.id,
    title: definition.name,
    specRef: 'User Library',
    specVersion: String(definition.revision),
    routingGeometryVersion: routingV2 ? 2 : 1,
    routingMinimumLead: routingV2 ? customMinimumLead(definition) : undefined,
    measure: () => ({ w: definition.defaultSize.width, h: definition.defaultSize.height }),
    ports: () => definition.ports.map((port) => ({
      name: port.name,
      direction: port.direction,
      side: port.orientation,
      at: { ...port.position },
      normal: routingV2 ? { ...NORMAL_BY_ORIENTATION[port.orientation] } : undefined,
      minimumLead: routingV2 ? customMinimumLead(definition) : undefined,
      width: typeof port.width === 'string' ? Number(port.width) || 1 : port.width,
      role: port.role as PortAnchor['role'],
      label: port.name,
    })),
    render: (props: SymbolProps, style: SymbolStyle) => { const primitives = visualPrimitives(definition, props); const byId = new Map(primitives.map((primitive) => [primitive.id, primitive])); return node('g', undefined, primitives.flatMap((primitive) => primitive.type === 'group' ? groupNodes(primitive, byId, style, new Set()) : primitiveNode(primitive, style))); },
  };
}

function customMinimumLead(definition: SymbolDefinition): number {
  const value = definition.routing?.minimumLead;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 14;
}

function routingDiagnostics(definition: SymbolDefinition): string[] {
  const issues = validateSymbolDefinition(definition);
  const diagnostics = issues
    .filter((issue) => issue.severity === 'error')
    .map((issue) => `${issue.path}: ${issue.message}`);
  for (const [index, port] of (definition.ports ?? []).entries()) {
    if (!port || !NORMAL_BY_ORIENTATION[port.orientation]) {
      diagnostics.push(`/ports/${index}/orientation: routing requires left/right/top/bottom`);
      continue;
    }
    if (!Number.isFinite(port.position?.x) || !Number.isFinite(port.position?.y)) {
      diagnostics.push(`/ports/${index}/position: routing requires finite x/y`);
    }
  }
  const lead = definition.routing?.minimumLead;
  if (lead !== undefined && (!Number.isFinite(lead) || lead <= 0)) {
    diagnostics.push('/routing/minimumLead: must be a positive finite number');
  }
  return [...new Set(diagnostics)];
}

function visualPrimitives(definition: SymbolDefinition, props: SymbolProps): SymbolPrimitive[] {
  const variantId = typeof props.variantId === 'string' ? props.variantId : undefined;
  return definition.variants?.find((variant) => variant.id === variantId)?.primitives ?? definition.primitives;
}

function groupNodes(group: Extract<SymbolPrimitive, { type: 'group' }>, byId: ReadonlyMap<string, SymbolPrimitive>, style: SymbolStyle, seen: Set<string>): SvgNode[] {
  if (seen.has(group.id)) return [];
  const nextSeen = new Set(seen).add(group.id);
  return group.children.flatMap((id) => { const child = byId.get(id); if (!child) return []; return child.type === 'group' ? groupNodes(child, byId, style, nextSeen) : primitiveNode(child, style); });
}

function primitiveNode(primitive: SymbolPrimitive, style: SymbolStyle): SvgNode[] {
  const stroke = { stroke: style.stroke, 'stroke-width': style.strokeWidth, fill: 'none' };
  if (primitive.type === 'rect' || primitive.type === 'rounded-rect') { const width = primitive.width ?? 0; const height = primitive.height ?? 0; return [node('rect', { x: primitive.x, y: primitive.y, width, height, rx: primitive.radius ?? 0, ...stroke, fill: style.fills.default }), ...(primitive.imageFill ? [imageNode(primitive.imageFill.source, primitive.x, primitive.y, width, height, primitive.imageFill.opacity)] : [])]; }
  if (primitive.type === 'ellipse') { const width = primitive.width ?? 0; const height = primitive.height ?? 0; return [node('ellipse', { cx: primitive.x + width / 2, cy: primitive.y + height / 2, rx: width / 2, ry: height / 2, ...stroke, fill: style.fills.default }), ...(primitive.imageFill ? [imageNode(primitive.imageFill.source, primitive.x, primitive.y, width, height, primitive.imageFill.opacity)] : [])]; }
  if (primitive.type === 'line') return [node('line', { x1: primitive.x, y1: primitive.y, x2: primitive.x2 ?? primitive.x, y2: primitive.y2 ?? primitive.y, ...stroke })];
  if (primitive.type === 'text') return [{ tag: 'text', attrs: { x: primitive.x, y: primitive.y, 'font-size': primitive.fontSize ?? 12, fill: style.stroke, 'text-anchor': primitive.horizontalAlign === 'left' ? 'start' : primitive.horizontalAlign === 'right' ? 'end' : 'middle' }, text: primitive.text }];
  if (primitive.type === 'path' && primitive.d) return [node('path', { d: primitive.d, ...stroke, fill: 'none' })];
  if ('points' in primitive) return [node(primitive.type === 'polygon' ? 'polygon' : 'polyline', { points: primitive.points.map((point) => `${point.x},${point.y}`).join(' '), ...stroke, fill: primitive.type === 'polygon' ? style.fills.default : 'none' })];
  return [];
}

function imageNode(source: string, x: number, y: number, width: number, height: number, opacity = 1): SvgNode {
  return node('image', { href: source, x, y, width, height, opacity, preserveAspectRatio: 'xMidYMid meet' });
}
