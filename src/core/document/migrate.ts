/**
 * v1 (drawing-defaults.json + user-overrides.json) → v2 (diagram.css(SSS) + layout.json) 移行ツール
 * (指示B §13)。`compile.ts`/`layoutDocument.ts` が実装した「SSS ⇄ DrawingJson/ConstraintJson[]」
 * 変換の逆方向にあたる。circuit.json は既に描画値を持たないため無変換で引き継ぐ。
 */

import type { ConstraintJson, DrawingJson } from '../model/types';
import type { LayoutJson } from '../layout/layoutDocument';

export interface MigrationReport {
  circuitPropertiesRetained: number;
  stylePropertiesMoved: number;
  layoutOverridesMoved: number;
  constraintsConverted: number;
  warnings: string[];
}

export interface MigrationResult {
  diagramCss: string;
  layout: LayoutJson;
  report: MigrationReport;
}

/**
 * DrawingJson (型レベルの見た目) + ConstraintJson[] (@constraint と layout.json 個別値の両方が
 * 混在している v1 の `layoutConstraints`) を、diagram.css テキストと layout.json オブジェクトへ分離する。
 *
 * 判定規則: `position`/`size` 型で、対象が単一 entity (`entities.length === 1`) かつ
 * `strength` が指定されていない (≒ GUI が書いた個別値) ものは layout.json 側へ、
 * それ以外 (複数対象・`align`/`distribute` 等の複数 Entity 制約) は `@constraint` として残す。
 */
export function migrateDrawingToV2(drawing: DrawingJson, layoutId = 'migrated'): MigrationResult {
  const warnings: string[] = [];
  const cssLines: string[] = [];
  let styleProps = 0;

  emitDiagram(drawing, cssLines, () => styleProps++);
  emitModule(drawing, cssLines, () => styleProps++);
  emitModulePort(drawing, cssLines, () => styleProps++);
  emitSymbols(drawing, cssLines, () => styleProps++);
  emitJunctions(drawing, cssLines, () => styleProps++);
  emitSignalVisibility(drawing, cssLines, () => styleProps++);

  const layout: LayoutJson = {
    format: 'semiconductor-layout',
    version: '2.0',
    id: layoutId,
    symbols: {},
    modules: {},
  };
  let layoutMoved = 0;
  let constraintsConverted = 0;

  for (const c of drawing.layoutConstraints ?? []) {
    if (c.$delete || c.enabled === false) continue;

    const isDirectOverride =
      (c.type === 'position' || c.type === 'size') &&
      c.entities?.length === 1 &&
      c.strength === undefined &&
      c.priority === undefined;

    if (isDirectOverride) {
      const id = c.entities![0]!;
      const bucket = (layout.symbols ??= {});
      const entry = (bucket[id] ??= {});
      if (c.type === 'position') {
        const at = c['at'] as { x?: number; y?: number } | undefined;
        if (at && at.x !== undefined && at.y !== undefined) entry.position = { x: at.x, y: at.y };
      } else {
        const size = c['size'] as { width?: number; height?: number } | undefined;
        if (size?.width !== undefined && size.height !== undefined) {
          entry.size = { width: size.width, height: size.height };
        }
      }
      layoutMoved++;
      continue;
    }

    cssLines.push(constraintToCss(c));
    constraintsConverted++;
  }

  if (cssLines.length === 0) warnings.push('diagram.css へ移動する Style/Constraint が無かった');

  return {
    diagramCss: cssLines.join('\n\n') + '\n',
    layout,
    report: {
      circuitPropertiesRetained: -1, // 呼び出し側 (circuit.json は無変換) が実数を埋める
      stylePropertiesMoved: styleProps,
      layoutOverridesMoved: layoutMoved,
      constraintsConverted,
      warnings,
    },
  };
}

// ---------------------------------------------------------------- 各セクション

function emitDiagram(d: DrawingJson, out: string[], count: () => void): void {
  const canvas = d.canvas as Record<string, unknown> | undefined;
  const symbols = d.symbols as Record<string, unknown> | undefined;
  const lines: string[] = [];
  if (canvas?.['background'] !== undefined) {
    lines.push(`  background: ${canvas['background']};`);
    count();
  }
  if (canvas?.['grid'] !== undefined) {
    lines.push(`  grid-size: ${canvas['grid']}pt;`);
    count();
  }
  if (symbols?.['fontFamily'] !== undefined) {
    lines.push(`  font-family: "${symbols['fontFamily']}";`);
    count();
  }
  if (lines.length > 0) out.push(`diagram {\n${lines.join('\n')}\n}`);
}

function emitModule(d: DrawingJson, out: string[], count: () => void): void {
  const module = d.module as Record<string, unknown> | undefined;
  if (!module) return;
  const lines: string[] = [];
  const depthStyles = module['depthStyles'] as Record<string, unknown>[] | undefined;
  const base = depthStyles?.[0];
  if (base?.['stroke'] !== undefined) {
    lines.push(`  stroke: ${base['stroke']};`);
    count();
  }
  if (base?.['strokeWidth'] !== undefined) {
    lines.push(`  stroke-width: ${base['strokeWidth']}pt;`);
    count();
  }
  const padding = module['contentPadding'] as Record<string, { value?: number }> | undefined;
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    const v = padding?.[side]?.value;
    if (v !== undefined) {
      lines.push(`  content-padding-${side}: ${v}pt;`);
      count();
    }
  }
  if (lines.length > 0) out.push(`module {\n${lines.join('\n')}\n}`);

  const labels = module['labels'] as Record<string, unknown> | undefined;
  if (labels) {
    const labelLines: string[] = [];
    if (labels['showModuleName'] !== undefined) {
      labelLines.push(`  show-module-name: ${labels['showModuleName']};`);
      count();
    }
    if (labels['showInstanceName'] !== undefined) {
      labelLines.push(`  show-instance-name: ${labels['showInstanceName']};`);
      count();
    }
    if (labelLines.length > 0) out.push(`module-label {\n${labelLines.join('\n')}\n}`);
  }
}

function emitModulePort(d: DrawingJson, out: string[], count: () => void): void {
  const ports = d.modulePorts as Record<string, unknown> | undefined;
  if (!ports) return;
  const lines: string[] = [];
  if (ports['presentation'] !== undefined) {
    lines.push(`  shape: ${ports['presentation']};`);
    count();
  }
  const attachment = ports['attachment'] as Record<string, unknown> | undefined;
  if (attachment?.['gap'] !== undefined) {
    lines.push(`  gap: ${attachment['gap']}pt;`);
    count();
  }
  const labels = ports['labels'] as Record<string, unknown> | undefined;
  if (labels?.['position'] !== undefined) {
    lines.push(`  label-position: ${labels['position']};`);
    count();
  }
  if (labels?.['show'] !== undefined) {
    lines.push(`  show-label: ${labels['show']};`);
    count();
  }
  if (lines.length > 0) out.push(`module-port {\n${lines.join('\n')}\n}`);
}

function emitSymbols(d: DrawingJson, out: string[], count: () => void): void {
  const symbols = d.symbols as Record<string, unknown> | undefined;
  if (!symbols) return;

  const globalLines: string[] = [];
  if (symbols['stroke'] !== undefined) {
    globalLines.push(`  stroke: ${symbols['stroke']};`);
    count();
  }
  if (symbols['strokeWidth'] !== undefined) {
    globalLines.push(`  stroke-width: ${symbols['strokeWidth']}pt;`);
    count();
  }
  if (symbols['logicStandard'] !== undefined) {
    globalLines.push(`  logic-standard: ${symbols['logicStandard']};`);
    count();
  }
  if (globalLines.length > 0) out.push(`symbol {\n${globalLines.join('\n')}\n}`);

  for (const type of ['ff', 'mux', 'gate', 'memory'] as const) {
    const entry = symbols[type] as Record<string, unknown> | undefined;
    if (!entry) continue;
    const lines: string[] = [];
    if (entry['width'] !== undefined) {
      lines.push(`  width: ${entry['width']}pt;`);
      count();
    }
    if (entry['height'] !== undefined) {
      lines.push(`  height: ${entry['height']}pt;`);
      count();
    }
    if (lines.length > 0) out.push(`symbol[type="${type === 'gate' ? 'logic' : type}"] {\n${lines.join('\n')}\n}`);
  }
}

function emitJunctions(d: DrawingJson, out: string[], count: () => void): void {
  const junctions = d.junctions as Record<string, unknown> | undefined;
  if (!junctions) return;
  const lines: string[] = [];
  if (junctions['shape'] !== undefined) {
    lines.push(`  shape: ${junctions['shape']};`);
    count();
  }
  if (junctions['diameter'] !== undefined) {
    lines.push(`  diameter: ${junctions['diameter']}pt;`);
    count();
  }
  if (lines.length > 0) out.push(`junction {\n${lines.join('\n')}\n}`);
}

function emitSignalVisibility(d: DrawingJson, out: string[], count: () => void): void {
  const vis = d.signalVisibility as Record<string, string> | undefined;
  if (!vis) return;
  for (const [role, value] of Object.entries(vis)) {
    out.push(`net[role="${role}"] {\n  visibility: ${value};\n}`);
    count();
  }
}

function constraintToCss(c: ConstraintJson): string {
  const lines: string[] = [`  type: ${c.type};`];
  const targets = c.entities?.map((e) => `#${e}`).join(', ') ?? c.selector?.symbolTypes?.map((t) => `symbol[type="${t}"]`).join(', ');
  if (targets) lines.push(`  targets: ${targets};`);
  if (c.strength) lines.push(`  strength: ${c.strength};`);
  if (c.enabled !== undefined) lines.push(`  enabled: ${c.enabled};`);
  for (const [k, v] of Object.entries(c)) {
    if (['id', 'type', 'entities', 'selector', 'strength', 'enabled', '$delete', 'priority'].includes(k)) continue;
    const formatted = formatConstraintValue(v);
    if (formatted !== undefined) lines.push(`  ${k}: ${formatted};`);
  }
  return `@constraint ${c.id} {\n${lines.join('\n')}\n}`;
}

/**
 * SSS の値は `{`/`}` を Rule 境界として使うため、Object をそのまま JSON で書けない。
 * `Measure` ({mode,value,unit}) のような既知の形は `40pt`/`auto` へ平らにし、
 * それ以外の Object は (壊れた CSS を生まないよう) 出力を諦めて undefined を返す。
 */
function formatConstraintValue(v: unknown): string | undefined {
  if (v === null || v === undefined) return undefined;
  if (typeof v !== 'object') return String(v);
  const o = v as Record<string, unknown>;
  if (o['mode'] === 'auto') return 'auto';
  if (o['mode'] === 'fixed' && typeof o['value'] === 'number') {
    return `${o['value']}${typeof o['unit'] === 'string' ? o['unit'] : 'pt'}`;
  }
  if (typeof o['x'] === 'number' && typeof o['y'] === 'number') return `${o['x']} ${o['y']}`;
  return undefined;
}
