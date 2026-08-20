import type { Direction, PortRole } from '../model/types';
export interface PrimitiveImageFill { type: 'image'; source: string; mode: 'stretch' | 'fit' | 'fill' | 'tile'; opacity?: number; scale?: number; offsetX?: number; offsetY?: number; clipToShape?: boolean; }

export type SymbolPrimitive =
  | { id: string; type: 'rect' | 'rounded-rect' | 'ellipse' | 'line'; x: number; y: number; width?: number; height?: number; x2?: number; y2?: number; radius?: number; layerId?: string; imageFill?: PrimitiveImageFill }
  | { id: string; type: 'polyline' | 'polygon' | 'path'; points: { x: number; y: number }[]; layerId?: string; d?: string; imageFill?: PrimitiveImageFill }
  | { id: string; type: 'text'; x: number; y: number; text: string; fontSize?: number; fontWeight?: number; horizontalAlign?: 'left' | 'center' | 'right'; verticalAlign?: 'top' | 'middle' | 'bottom'; layerId?: string; imageFill?: PrimitiveImageFill }
  | { id: string; type: 'group'; children: string[]; layerId?: string; imageFill?: PrimitiveImageFill };

export interface SymbolPortDefinition {
  id: string;
  name: string;
  direction: Direction;
  role?: PortRole | string;
  width?: number | string;
  position: { x: number; y: number };
  orientation: 'left' | 'right' | 'top' | 'bottom';
  label?: { visible?: boolean; x?: number; y?: number };
}

export interface SymbolDefinition {
  format: 'semiconductor-symbol';
  version: string;
  id: string;
  revision: number;
  name: string;
  displayName?: string;
  category: string;
  tags?: string[];
  description?: string;
  defaultSize: { width: number; height: number };
  primitives: SymbolPrimitive[];
  ports: SymbolPortDefinition[];
  /** Optional electrical routing metadata. Omitted for legacy files. */
  routing?: { minimumLead?: number };
  layers?: { id: string; name: string; order: number; visible?: boolean; locked?: boolean }[];
  icon?: { mode: 'symbol-preview' | 'custom'; primitives?: SymbolPrimitive[] };
  variants?: SymbolVariant[];
}
export interface SymbolVariant { id: string; name: string; primitives?: SymbolPrimitive[]; icon?: { mode: 'symbol-preview' | 'custom'; primitives?: SymbolPrimitive[] }; }
export interface SymbolInstanceRef { id: string; revision: number; variantId?: string; }
export interface SymbolImagePlacement { id: string; source: string; x: number; y: number; width: number; height: number; mode: 'stretch' | 'fit' | 'fill' | 'tile'; opacity?: number; rotation?: number; layerId?: string; }

export type SymbolLibraryScope = 'builtin' | 'user' | 'project';
export interface SymbolLibraryEntry { definition: SymbolDefinition; scope: SymbolLibraryScope; readOnly: boolean; }
export interface SymbolButtonBinding { buttonId: string; symbolId: string; iconId?: string; label?: string; group?: string; order?: number; }
