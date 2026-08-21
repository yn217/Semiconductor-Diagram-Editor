/**
 * SSS の Cascade 結果を、既存の `DrawingJson` 形へ変換する。
 *
 * ここが「SSS は新しい描画パイプラインではなく新しい記法である」という
 * フェーズ0の核心部分: 出力さえ既存の `resolveLayoutSettings`/`resolveSymbolStyle`
 * (src/core/layout/settings.ts, src/core/symbols/style.ts) が読める形にすれば、
 * レイアウト・制約適用・レンダラは一切変更しなくてよい。
 *
 * 制約 (`@constraint`) は既存の `ConstraintJson[]` へ変換し、
 * `applyConstraints`/`applyRouteViaConstraints` (src/core/layout/constraints.ts) を
 * そのまま再利用する。
 */

import type { ConstraintJson, ConstraintType, DrawingJson, SelectorJson } from '../model/types';
import { CASCADE_PRIORITY, type AtConstraint, type Rule, type StyleEntity, type Stylesheet } from './types';
import { resolveEntityStyle, type CascadeIssue, type StylesheetSource } from './cascade';

/** `compileToDrawingJson` の symbol cascade 解決に使う、実回路上の Symbol 1つ分の属性。 */
export interface CircuitSymbolRef {
  id: string;
  type: string;
  variant?: string;
  moduleName?: string;
  tags?: readonly string[];
}

export interface StyleSource {
  file: string;
  order: number;
  sheet: Stylesheet;
}

/**
 * symbol type → SymbolStyle.fills のカテゴリ。網羅ではなく代表的なものだけ。
 * Style Inspector (GUI, 11.4) が「今の Fill 値」を読み戻すときもこの対応表を使う —
 * 同じマッピングを GUI 側で作り直すと compile.ts とズレる (11.13 の重複実装禁止)。
 */
export const FILL_CATEGORY: Record<string, string> = {
  ff: 'sequential',
  mux: 'mux',
  logic: 'logic',
  comparator: 'logic',
  arithmetic: 'logic',
  memory: 'memory',
  cdc: 'cdc',
  clock: 'default',
};

const CONSTRAINT_TYPES = new Set<string>([
  'align', 'distribute', 'size', 'position', 'order', 'contain',
  'content-padding', 'edge-distance', 'same-size', 'grid',
  'avoid-overlap', 'prefix-grid', 'match-axis-position',
  'route-via', 'port-side', 'aspect-ratio',
]);

/**
 * 型レベルの Style Rule (diagram/module/module-label/module-port/symbol[type]/junction) を
 * `DrawingJson` へ畳み込む。
 *
 * `circuitSymbols` を渡すと、symbol の fill/stroke/stroke-width は単純な
 * 「宣言順で後勝ち」ではなく `cascade.ts` の `resolveEntityStyle` (指示書 §5.4 の
 * type<variant<moduleName<tag<instancePath<stableId 優先順位) を実回路の各 Symbol
 * インスタンスに対して個別に解決してから、type ごとの `fills[category]`/`strokes[category]`
 * へ畳み込む。旧実装はここが「ファイル内の記載順で最後に書かれた値が勝つ」だけで、
 * 例えば `symbol[type="ff"]` より後ろに書かれた `symbol[tag~="pipeline"]` が
 * 意図せず負けることがあった (Phase 11 §11.5 監査で発見。cascade.ts 自体は
 * 優先順位を正しく実装していたが、実際の描画経路 (ここ) から一度も呼ばれておらず
 * Orphan になっていた)。
 *
 * Instance 単位の Rule (`#id { fill: ...; stroke: ...; }`) も、勝った origin が
 * `stableId` (= type/variant/tag/module よりさらに具体的) の場合に限り
 * `drawing.symbolOverrides[id]` へ書く (layout.ts の `styleOverrideFor` がここを読み、
 * `instantiate()` へ渡す `SymbolStyle` を Instance 単位で上書きする — 既存の
 * `symbolOverrides[id].size` (SizeOverride) と同じ仕組みへ fill/stroke/strokeWidth も
 * 乗せた)。以前は `#id` の Style Rule が Parser/Cascade/Serializer までは通っても
 * 実際の描画に一切反映されない Orphan だった (Phase 11 §11.0 監査で発見)。
 *
 * `circuitSymbols` を省略した場合は後方互換の単純畳み込みのまま。
 * symbol の width/height や boolean/enum 系プロパティは引き続き単純畳み込みのまま
 * (Deferred — 同じ tier 優先度をそこにも広げるのは別途)。
 */
export function compileToDrawingJson(
  sources: readonly StyleSource[],
  issues: CascadeIssue[],
  circuitSymbols?: readonly CircuitSymbolRef[],
): DrawingJson {
  const drawing: Record<string, unknown> = {
    format: 'semiconductor-drawing-settings',
    version: '2.0',
  };

  const sorted = [...sources].sort((a, b) => a.order - b.order);

  for (const src of sorted) {
    for (const rule of src.sheet.rules) {
      applyRuleToDrawing(drawing, rule, src.file, issues, /* skipSymbolCascadeProps */ circuitSymbols !== undefined);
    }
  }

  if (circuitSymbols && circuitSymbols.length > 0) {
    // Instance 単位 (#id) の Rule はキーワードを省略できる (`#ff-A {...}`、
    // cascade.ts の `matches()` もキーワード無指定は entity kind を問わずマッチさせる) ため、
    // `keyword === 'symbol'` だけでなく `keyword 省略 かつ id 指定あり` も含める。
    // 型レベル解決 (symbolSources) は id === undefined で絞るので、ここに含めても混ざらない。
    const symbolRules = sorted.map((s) => ({
      file: s.file,
      order: s.order,
      rules: s.sheet.rules.filter(
        (r) => r.selector.keyword === 'symbol' || (r.selector.keyword === undefined && r.selector.id !== undefined),
      ),
    }));
    const symbolSources: StylesheetSource[] = symbolRules.map((s) => ({
      ...s,
      rules: s.rules.filter((r) => r.selector.id === undefined),
    }));
    applySymbolCascadeStyles(drawing, symbolSources, circuitSymbols, issues);
    // Instance 単位 (#id) の Rule。stableId origin が実際に勝った場合のみ
    // symbolOverrides[id] へ書く (型レベルの結果と同じなら書く必要がない)
    applyInstanceStyleOverrides(drawing, symbolRules, circuitSymbols, issues);
  }

  return drawing as unknown as DrawingJson;
}

/**
 * `#id { fill/stroke/stroke-width: ... }` を Instance 単位で解決し、勝った origin が
 * `stableId` の場合だけ `drawing.symbolOverrides[id]` へ書く。`layout.ts` の
 * `styleOverrideFor` がここを読み、`instantiate()` に渡す `SymbolStyle` を
 * Instance 単位で上書きする。
 */
function applyInstanceStyleOverrides(
  drawing: Record<string, unknown>,
  symbolSourcesWithId: readonly StylesheetSource[],
  circuitSymbols: readonly CircuitSymbolRef[],
  issues: CascadeIssue[],
): void {
  for (const sym of circuitSymbols) {
    const entity: StyleEntity = {
      kind: 'symbol',
      id: sym.id,
      type: sym.type,
      ...(sym.variant !== undefined ? { variant: sym.variant } : {}),
      ...(sym.moduleName !== undefined ? { moduleName: sym.moduleName } : {}),
      ...(sym.tags !== undefined ? { tags: sym.tags } : {}),
    };
    const resolved = resolveEntityStyle(entity, symbolSourcesWithId, issues);
    const override: Record<string, unknown> = {};

    const fill = resolved.get('fill');
    if (fill?.provenance.origin === 'stableId') override['fill'] = fill.value;
    const stroke = resolved.get('stroke');
    if (stroke?.provenance.origin === 'stableId') override['stroke'] = stroke.value;
    const strokeWidth = resolved.get('stroke-width');
    if (strokeWidth?.provenance.origin === 'stableId') {
      const num = parseFloat(strokeWidth.value);
      if (Number.isFinite(num)) override['strokeWidth'] = num;
    }

    if (Object.keys(override).length === 0) continue;
    const symbolOverrides = obj(drawing, 'symbolOverrides');
    const existing = (symbolOverrides[sym.id] as Record<string, unknown> | undefined) ?? {};
    symbolOverrides[sym.id] = { ...existing, ...override };
  }
}

/**
 * symbol の fill/stroke/stroke-width を、実回路の各 Symbol インスタンスに対して
 * `resolveEntityStyle` で解決し、type 単位 (fill は `FILL_CATEGORY` 経由の category、
 * stroke/stroke-width は現行スキーマ上グローバル1値) へ畳み込む。
 * 同じ category/global 値に対して同順位で異なる値が競合した場合は、現行の
 * `DrawingJson` が type 単位の値しか持てない (instance 単位を持てない) 制約により
 * どちらか一方を選ばざるを得ない — その場合は Issue を出して明示する (黙って握り潰さない)。
 */
function applySymbolCascadeStyles(
  drawing: Record<string, unknown>,
  symbolSources: readonly StylesheetSource[],
  circuitSymbols: readonly CircuitSymbolRef[],
  issues: CascadeIssue[],
): void {
  const fillByCategory = new Map<string, { value: string; rank: number }>();
  // stroke/stroke-width も fill と同じく category (=FILL_CATEGORY 経由の type 分類)
  // 単位で解決する。global origin (type/variant/tag/module 指定の無い `symbol {...}`)
  // は「上書きが無い category の既定値」として `symbols.stroke`/`strokeWidth`
  // (SymbolStyle.strokes/strokeWidth のフォールバック) へ、より具体的な origin は
  // `symbols.strokes[category]` へ書く (`resolveSymbolStyle` 側でフォールバック＋
  // 上書きとして合成する)。以前はここが「常に1つのグローバル値」に潰れていて、
  // PROPERTY_REGISTRY が宣言する per-selector 対応と実装が食い違っていた
  // (Phase 11 §11.5/§11.11 で発見した Schema/Runtime 不整合。fills と同じ構造へ揃えて解消)。
  const strokeByCategory = new Map<string, { value: string; rank: number }>();
  const strokeWidthByCategory = new Map<string, { value: number; rank: number }>();
  let globalStroke: { value: string; rank: number } | undefined;
  let globalStrokeWidth: { value: number; rank: number } | undefined;

  for (const sym of circuitSymbols) {
    const entity: StyleEntity = {
      kind: 'symbol',
      type: sym.type,
      ...(sym.variant !== undefined ? { variant: sym.variant } : {}),
      ...(sym.moduleName !== undefined ? { moduleName: sym.moduleName } : {}),
      ...(sym.tags !== undefined ? { tags: sym.tags } : {}),
    };
    const resolved = resolveEntityStyle(entity, symbolSources, issues);

    const fill = resolved.get('fill');
    if (fill) {
      const rank = CASCADE_PRIORITY[fill.provenance.origin];
      const category = FILL_CATEGORY[sym.type] ?? sym.type;
      const existing = fillByCategory.get(category);
      if (existing && rank === existing.rank && existing.value !== fill.value) {
        issues.push({
          file: fill.provenance.file ?? '',
          line: fill.provenance.line ?? 0,
          property: 'fill',
          message:
            `type="${sym.type}" (category "${category}") 内で同じ優先度の異なる fill 値が競合した ` +
            `(instance ごとの差異は現在の DrawingJson の型単位スキーマでは表現できないため、いずれか一方を採用する)`,
        });
      }
      if (!existing || rank >= existing.rank) fillByCategory.set(category, { value: fill.value, rank });
    }

    const category = FILL_CATEGORY[sym.type] ?? sym.type;

    const stroke = resolved.get('stroke');
    if (stroke) {
      const rank = CASCADE_PRIORITY[stroke.provenance.origin];
      if (stroke.provenance.origin === 'global') {
        if (!globalStroke || rank >= globalStroke.rank) globalStroke = { value: stroke.value, rank };
      } else {
        const existing = strokeByCategory.get(category);
        if (existing && rank === existing.rank && existing.value !== stroke.value) {
          issues.push({
            file: stroke.provenance.file ?? '',
            line: stroke.provenance.line ?? 0,
            property: 'stroke',
            message:
              `type="${sym.type}" (category "${category}") 内で同じ優先度の異なる stroke 値が競合した ` +
              `(instance ごとの差異は現在の DrawingJson の型単位スキーマでは表現できないため、いずれか一方を採用する)`,
          });
        }
        if (!existing || rank >= existing.rank) strokeByCategory.set(category, { value: stroke.value, rank });
      }
    }

    const strokeWidth = resolved.get('stroke-width');
    if (strokeWidth) {
      const num = parseFloat(strokeWidth.value);
      if (!Number.isFinite(num)) continue;
      const rank = CASCADE_PRIORITY[strokeWidth.provenance.origin];
      if (strokeWidth.provenance.origin === 'global') {
        if (!globalStrokeWidth || rank >= globalStrokeWidth.rank) globalStrokeWidth = { value: num, rank };
      } else {
        const existing = strokeWidthByCategory.get(category);
        if (!existing || rank >= existing.rank) strokeWidthByCategory.set(category, { value: num, rank });
      }
    }
  }

  if (fillByCategory.size > 0) {
    const symbols = obj(drawing, 'symbols');
    const fills = obj(symbols, 'fills');
    for (const [category, w] of fillByCategory) fills[category] = w.value;
  }
  if (globalStroke) obj(drawing, 'symbols')['stroke'] = globalStroke.value;
  if (globalStrokeWidth) obj(drawing, 'symbols')['strokeWidth'] = globalStrokeWidth.value;
  if (strokeByCategory.size > 0) {
    const symbols = obj(drawing, 'symbols');
    const strokes = obj(symbols, 'strokes');
    for (const [category, w] of strokeByCategory) strokes[category] = w.value;
  }
  if (strokeWidthByCategory.size > 0) {
    const symbols = obj(drawing, 'symbols');
    const strokeWidths = obj(symbols, 'strokeWidths');
    for (const [category, w] of strokeWidthByCategory) strokeWidths[category] = w.value;
  }
}

function applyRuleToDrawing(
  drawing: Record<string, unknown>,
  rule: Rule,
  file: string,
  issues: CascadeIssue[],
  skipSymbolCascadeProps: boolean,
): void {
  const kw = rule.selector.keyword;
  if (!kw) return;

  const typeAttr = rule.selector.attrs.find((a) => a.attr === 'type')?.value;
  const roleAttr = rule.selector.attrs.find((a) => a.attr === 'role')?.value;

  const val = (property: string): string | undefined =>
    rule.declarations.find((d) => d.property === property)?.value;
  const num = (property: string): number | undefined => {
    const v = val(property);
    if (v === undefined) return undefined;
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : undefined;
  };
  const bool = (property: string): boolean | undefined => {
    const v = val(property);
    if (v === undefined) return undefined;
    return v === 'true';
  };

  switch (kw) {
    case 'diagram': {
      const canvas = obj(drawing, 'canvas');
      if (val('background') !== undefined) canvas['background'] = val('background');
      if (num('grid-size') !== undefined) canvas['grid'] = num('grid-size');
      const symbols = obj(drawing, 'symbols');
      if (val('font-family') !== undefined) symbols['fontFamily'] = val('font-family');
      if (num('font-size') !== undefined) symbols['fontSize'] = num('font-size');
      break;
    }
    case 'module': {
      const module = obj(drawing, 'module');
      if (val('stroke') !== undefined || val('fill') !== undefined || num('stroke-width') !== undefined) {
        const depthStyles = (module['depthStyles'] as unknown[] | undefined) ?? [{}];
        const base = { ...(depthStyles[0] as Record<string, unknown>) };
        if (val('stroke') !== undefined) base['stroke'] = val('stroke');
        if (val('fill') !== undefined) base['fill'] = val('fill');
        if (num('stroke-width') !== undefined) base['strokeWidth'] = num('stroke-width');
        module['depthStyles'] = [base, ...depthStyles.slice(1)];
      }
      const padding = obj(module, 'contentPadding');
      for (const side of ['top', 'right', 'bottom', 'left'] as const) {
        const v = num(`content-padding-${side}`);
        if (v !== undefined) padding[side] = { mode: 'fixed', value: v };
      }
      break;
    }
    case 'module-label': {
      const module = obj(drawing, 'module');
      const labels = obj(module, 'labels');
      if (bool('show-module-name') !== undefined) labels['showModuleName'] = bool('show-module-name');
      if (bool('show-instance-name') !== undefined) labels['showInstanceName'] = bool('show-instance-name');
      break;
    }
    case 'module-port': {
      const ports = obj(drawing, 'modulePorts');
      if (val('shape') !== undefined) ports['presentation'] = val('shape');
      if (val('attachment') !== undefined || num('gap') !== undefined) {
        const attachment = obj(ports, 'attachment');
        if (val('attachment') === 'gap') attachment['mode'] = 'gap';
        if (num('gap') !== undefined) attachment['gap'] = num('gap');
      }
      if (val('label-position') !== undefined || bool('show-label') !== undefined) {
        const labels = obj(ports, 'labels');
        if (val('label-position') !== undefined) labels['position'] = val('label-position');
        if (bool('show-label') !== undefined) labels['show'] = bool('show-label');
      }
      break;
    }
    case 'symbol': {
      const symbols = obj(drawing, 'symbols');
      const target = typeAttr ? obj(symbols, typeAttr) : symbols;

      // fill/stroke/stroke-width は `circuitSymbols` 経由の cascade 解決
      // (`applySymbolCascadeStyles`) が担当する場合はここでスキップする — 二重に
      // 畳み込むと、ここでの「宣言順で後勝ち」が cascade 解決結果を上書きしてしまう。
      if (!skipSymbolCascadeProps) {
        if (val('fill') !== undefined) {
          const category = typeAttr ? (FILL_CATEGORY[typeAttr] ?? typeAttr) : undefined;
          if (category) {
            const fills = obj(symbols, 'fills');
            fills[category] = val('fill');
          } else {
            symbols['stroke'] = val('fill');
          }
        }
        if (val('stroke') !== undefined) symbols['stroke'] = val('stroke');
        if (num('stroke-width') !== undefined) symbols['strokeWidth'] = num('stroke-width');
      }
      if (num('width') !== undefined) target['width'] = num('width');
      if (num('height') !== undefined) target['height'] = num('height');
      if (val('logic-standard') !== undefined) symbols['logicStandard'] = val('logic-standard');
      if (bool('show-internal-label') !== undefined) {
        const gates = obj(drawing, 'logicGates');
        const internalLabel = obj(gates, 'internalLabel');
        internalLabel['show'] = bool('show-internal-label');
      }
      // scale/aspect-ratio/show-reset/show-select-triangle/input-labels は
      // Type 単位の DrawingJson には対応するスロットが無い (個体差ではなく
      // レンダラ側の per-symbol-type ロジックで固定のため)。ここでは記録のみ行い、
      // 実際の反映は Symbol Def 側の対応が必要になった時点で追加する
      for (const p of ['scale', 'aspect-ratio', 'show-reset', 'show-select-triangle', 'input-labels']) {
        if (val(p) !== undefined) {
          issues.push({
            file,
            line: rule.line,
            property: p,
            message: `symbol の "${p}" は現在の DrawingJson には未対応のため、値は保持のみで描画へは反映されない`,
          });
        }
      }
      break;
    }
    case 'net': {
      if (val('visibility') !== undefined && roleAttr) {
        const vis = obj(drawing, 'signalVisibility');
        vis[roleAttr] = val('visibility');
      }
      for (const p of ['stroke', 'stroke-width', 'show-label']) {
        if (val(p) !== undefined) {
          issues.push({
            file,
            line: rule.line,
            property: p,
            message: `net の "${p}" は現在のレンダラに Net 単位の色スロットが無いため未反映`,
          });
        }
      }
      break;
    }
    case 'junction': {
      const junctions = obj(drawing, 'junctions');
      if (val('shape') !== undefined) junctions['shape'] = val('shape');
      if (num('diameter') !== undefined) junctions['diameter'] = num('diameter');
      if (val('fill') !== undefined) {
        issues.push({
          file,
          line: rule.line,
          property: 'fill',
          message: 'junction の "fill" は現在のレンダラに色スロットが無いため未反映',
        });
      }
      break;
    }
    case 'region':
    case 'legend':
      // region/legend は表示専用シンボルの既定値であり、DrawingJson 側のスロットは無い。
      // symbolOverrides 経由で個別対応する (layoutDocument.ts の範囲)
      break;
  }
}

function obj(parent: Record<string, unknown>, key: string): Record<string, unknown> {
  const existing = parent[key];
  if (existing && typeof existing === 'object' && !Array.isArray(existing)) {
    return existing as Record<string, unknown>;
  }
  const created: Record<string, unknown> = {};
  parent[key] = created;
  return created;
}

// ---------------------------------------------------------------- @constraint

/**
 * `@constraint` を既存の `ConstraintJson[]` へ変換する。
 * `targets` が type-only の Selector なら `SelectorJson.symbolTypes` にマップし、
 * それ以外 (Stable ID・複合 Selector・net role 等) は `circuitSymbolIds` に対して
 * 実際にマッチさせて `entities` へ解決する。
 */
export function compileConstraints(
  sources: readonly StyleSource[],
  circuitSymbols: readonly { id: string; type: string; variant?: string; moduleName?: string; tags?: readonly string[] }[],
  issues: CascadeIssue[],
): ConstraintJson[] {
  const out: ConstraintJson[] = [];
  const sorted = [...sources].sort((a, b) => a.order - b.order);

  for (const src of sorted) {
    for (const c of src.sheet.atConstraints) {
      const compiled = compileOne(c, circuitSymbols, src.file, issues);
      if (compiled) out.push(compiled);
    }
  }
  return out;
}

function compileOne(
  c: AtConstraint,
  circuitSymbols: readonly { id: string; type: string; variant?: string; moduleName?: string; tags?: readonly string[] }[],
  file: string,
  issues: CascadeIssue[],
): ConstraintJson | undefined {
  const byName = new Map(c.declarations.map((d) => [d.property, d.value]));
  const type = byName.get('type');
  if (!type || !CONSTRAINT_TYPES.has(type)) {
    issues.push({ file, line: c.line, message: `@constraint "${c.id}" の type "${type ?? ''}" が不正なためスキップ` });
    return undefined;
  }

  const targetsRaw = byName.get('targets');
  const entities = targetsRaw ? resolveTargets(targetsRaw, circuitSymbols) : undefined;

  const result: ConstraintJson = {
    id: c.id,
    type: type as ConstraintType,
  };
  if (entities && entities.length > 0) result.entities = entities;
  const enabled = byName.get('enabled');
  if (enabled !== undefined) result.enabled = enabled === 'true';
  const strength = byName.get('strength');
  if (strength) result.strength = strength as ConstraintJson['strength'];
  for (const [k, v] of byName) {
    if (['type', 'targets', 'enabled', 'strength'].includes(k)) continue;
    result[k] = coerceValue(v);
  }
  return result;
}

/** `targets: #a, #b` または `targets: symbol[type="ff"][tag~="synchronizer"]` を解決する。 */
function resolveTargets(
  raw: string,
  circuitSymbols: readonly { id: string; type: string; variant?: string; moduleName?: string; tags?: readonly string[] }[],
): string[] {
  const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
  const ids = new Set<string>();

  for (const part of parts) {
    if (part.startsWith('#')) {
      ids.add(part.slice(1));
      continue;
    }
    // 簡易セレクタ: `symbol[type="x"][tag~="y"]` のような形をその場でパースする
    const typeMatch = /\[type="([^"]+)"\]/.exec(part);
    const tagMatch = /\[tag~="([^"]+)"\]/.exec(part);
    const moduleMatch = /\[module-name="([^"]+)"\]/.exec(part);
    for (const s of circuitSymbols) {
      if (typeMatch && s.type !== typeMatch[1]) continue;
      if (tagMatch && !s.tags?.includes(tagMatch[1]!)) continue;
      if (moduleMatch && s.moduleName !== moduleMatch[1]) continue;
      if (!typeMatch && !tagMatch && !moduleMatch) continue;
      ids.add(s.id);
    }
  }
  return [...ids];
}

function coerceValue(v: string): unknown {
  if (v === 'true') return true;
  if (v === 'false') return false;
  const n = parseFloat(v);
  if (Number.isFinite(n) && String(n) === v.replace(/pt|px|%/, '')) return n;
  return v;
}

export type { CascadeIssue, StylesheetSource, SelectorJson };
