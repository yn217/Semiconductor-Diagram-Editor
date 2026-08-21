/**
 * SSS Property Registry (指示書 §2.2, §5.1, §14)。
 *
 * ここに無いプロパティは Rule を殺さず、そのプロパティ1件だけを
 * Warning にしてスキップする (Best Effort、§12)。
 */

import type { SelectorKeyword } from './types';

export type PropertyValueType = 'color' | 'length' | 'percentage' | 'boolean' | 'enum' | 'keyword' | 'number';

export interface PropertyDef {
  name: string;
  appliesTo: readonly SelectorKeyword[];
  valueType: PropertyValueType;
  /** enum のときの許可値。 */
  enumValues?: readonly string[];
  /** Layout (配置) に影響するか。true なら再配置が必要、false なら見た目だけの再描画で済む。 */
  layoutAffecting: boolean;
}

const P = (
  name: string,
  appliesTo: readonly SelectorKeyword[],
  valueType: PropertyValueType,
  layoutAffecting: boolean,
  enumValues?: readonly string[],
): PropertyDef => ({ name, appliesTo, valueType, layoutAffecting, ...(enumValues ? { enumValues } : {}) });

export const PROPERTY_REGISTRY: readonly PropertyDef[] = [
  // diagram
  P('background', ['diagram'], 'color', false),
  P('font-family', ['diagram'], 'keyword', false),
  P('font-size', ['diagram'], 'length', false),
  P('grid-size', ['diagram'], 'length', false),

  // module
  P('fill', ['module', 'symbol'], 'color', false),
  P('stroke', ['module', 'symbol', 'net', 'junction'], 'color', false),
  P('stroke-width', ['module', 'symbol', 'net'], 'length', false),
  P('content-padding-top', ['module'], 'length', true),
  P('content-padding-right', ['module'], 'length', true),
  P('content-padding-bottom', ['module'], 'length', true),
  P('content-padding-left', ['module'], 'length', true),

  // module-label
  P('show-module-name', ['module-label'], 'boolean', false),
  P('show-instance-name', ['module-label'], 'boolean', false),

  // module-port
  P('shape', ['module-port'], 'enum', false, ['inset-tab', 'edge', 'external']),
  P('attachment', ['module-port'], 'enum', true, ['inside-flush', 'gap']),
  P('gap', ['module-port'], 'length', true),
  P('label-position', ['module-port'], 'enum', false, ['inside', 'outside']),
  P('show-label', ['module-port', 'net'], 'boolean', false),

  // symbol (共通)
  P('scale', ['symbol'], 'percentage', true),
  P('aspect-ratio', ['symbol'], 'enum', true, ['preserve', 'ignore']),
  P('width', ['symbol'], 'length', true),
  P('height', ['symbol'], 'length', true),

  // symbol[type="ff"]
  P('show-reset', ['symbol'], 'boolean', false),

  // symbol[type="logic"]
  P('logic-standard', ['symbol'], 'enum', false, ['ieee-distinctive', 'ieee-rectangular']),
  P('show-internal-label', ['symbol'], 'boolean', false),

  // symbol[type="mux"]
  P('show-select-triangle', ['symbol'], 'boolean', false),
  P('input-labels', ['symbol'], 'enum', false, ['zero-based', 'one-based']),

  // net
  P('visibility', ['net'], 'enum', false, ['full', 'port-only', 'hidden']),

  // junction
  P('diameter', ['junction'], 'length', false),
] as const;

const byName = new Map<string, PropertyDef>(PROPERTY_REGISTRY.map((p) => [p.name, p]));

export function lookupProperty(name: string): PropertyDef | undefined {
  return byName.get(name);
}
