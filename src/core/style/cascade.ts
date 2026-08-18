/**
 * SSS Cascade (指示B §5.4)。
 *
 * 固定優先順位: GUI一時Preview > layout.json個別Override > Stable ID > Instance path
 * > Tag > Module名 > Variant > Type > Global > Built-in default。
 * 同一優先度は「後読み込みのStylesheet、同一ファイルでは後に記載されたRule」が勝つ。
 * `!important` は初期版では禁止 (未対応、書いても通常の値として扱われるだけ)。
 */

import { lookupProperty } from './propertyRegistry';
import { matches, selectorOrigin } from './selector';
import {
  CASCADE_PRIORITY,
  type CascadeOrigin,
  type Rule,
  type ResolvedProperty,
  type StyleEntity,
} from './types';

export interface StylesheetSource {
  file: string;
  /** 読み込み順。後のものが同一優先度で勝つ。 */
  order: number;
  rules: readonly Rule[];
}

export interface CascadeIssue {
  file: string;
  line: number;
  property?: string;
  message: string;
}

/**
 * 1つの Entity について、適用可能な全 Rule の全 Declaration を最終値へ解決する。
 * 未知プロパティは該当 Declaration だけを Issue にしてスキップする (Best Effort)。
 */
export function resolveEntityStyle(
  entity: StyleEntity,
  sources: readonly StylesheetSource[],
  issues: CascadeIssue[],
): Map<string, ResolvedProperty> {
  const result = new Map<string, ResolvedProperty & { rank: number; fileOrder: number; ruleOrder: number }>();

  for (const source of sources) {
    for (const rule of source.rules) {
      if (rule.selector.keyword && !isApplicableKeyword(rule.selector.keyword, entity.kind)) continue;
      if (!matches(rule.selector, entity)) continue;

      const origin = selectorOrigin(rule.selector);
      const rank = CASCADE_PRIORITY[origin];

      for (const decl of rule.declarations) {
        const def = lookupProperty(decl.property);
        if (!def) {
          issues.push({
            file: source.file,
            line: decl.line,
            property: decl.property,
            message: `未知のプロパティ "${decl.property}" をスキップした`,
          });
          continue;
        }

        const existing = result.get(decl.property);
        const wins =
          !existing ||
          rank > existing.rank ||
          (rank === existing.rank &&
            (source.order > existing.fileOrder ||
              (source.order === existing.fileOrder && rule.order >= existing.ruleOrder)));

        if (!wins) continue;

        result.set(decl.property, {
          value: decl.value,
          provenance: { file: source.file, ruleSelector: rule.selector.raw, line: decl.line, origin },
          rank,
          fileOrder: source.order,
          ruleOrder: rule.order,
        });
      }
    }
  }

  const out = new Map<string, ResolvedProperty>();
  for (const [k, v] of result) out.set(k, { value: v.value, provenance: v.provenance });
  return out;
}

/** layout.json / GUI 一時 Preview からの直接上書き値を、最優先 origin として合成する。 */
export function applyDirectOverride(
  base: Map<string, ResolvedProperty>,
  property: string,
  value: string,
  origin: Extract<CascadeOrigin, 'layoutOverride' | 'guiPreview'>,
  file: string,
): void {
  base.set(property, { value, provenance: { file, origin } });
}

function isApplicableKeyword(keyword: string, kind: string): boolean {
  return keyword === kind;
}
