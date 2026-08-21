/**
 * Schematic Style Sheet (SSS) の AST 型。
 *
 * 通常の CSS Parser を使わず自前で持つ理由: 独自 at-rule (`@constraint`) と
 * 独自 Selector 語彙 (指示書 §5.2 で明示的に許可されたものだけ) の意味解釈を
 * Browser 標準 CSS Parser に依存させないため (指示書 §11)。
 */

export type SelectorKeyword =
  | 'diagram'
  | 'module'
  | 'module-label'
  | 'module-port'
  | 'symbol'
  | 'net'
  | 'junction'
  | 'region'
  | 'legend';

export const SELECTOR_KEYWORDS: readonly SelectorKeyword[] = [
  'diagram', 'module', 'module-label', 'module-port', 'symbol', 'net', 'junction', 'region', 'legend',
];

export interface AttrSelector {
  attr: 'type' | 'variant' | 'role' | 'tag' | 'module-name' | 'instance-path';
  /** `~=` は tag のスペース区切り部分一致 (CSS の `[attr~=value]` と同じ意味)。 */
  op: '=' | '~=';
  value: string;
}

export interface PseudoSelector {
  name: 'selected' | 'hover' | 'problem' | 'detail-level';
  arg?: string;
}

export interface CompiledSelector {
  keyword?: SelectorKeyword;
  attrs: AttrSelector[];
  id?: string;
  pseudo?: PseudoSelector;
  /** 元のテキスト。エラーメッセージや Provenance 表示に使う。 */
  raw: string;
}

export interface Declaration {
  property: string;
  /** 未加工の値テキスト。型変換は propertyRegistry.ts が行う。 */
  value: string;
  line: number;
}

export interface Rule {
  selector: CompiledSelector;
  declarations: Declaration[];
  line: number;
  /** カスケードの「後方記載が勝つ」判定に使う通し番号。 */
  order: number;
}

export interface AtConstraint {
  id: string;
  declarations: Declaration[];
  line: number;
  order: number;
}

export interface StyleParseError {
  message: string;
  line: number;
}

export interface Stylesheet {
  rules: Rule[];
  atConstraints: AtConstraint[];
  errors: StyleParseError[];
}

/** Cascade がマッチ判定に使う、描画対象1つ分の属性。 */
export interface StyleEntity {
  kind: SelectorKeyword;
  id?: string;
  type?: string;
  variant?: string;
  role?: string;
  tags?: readonly string[];
  moduleName?: string;
  instancePath?: string;
  selected?: boolean;
  hover?: boolean;
  problem?: 'error' | 'warning';
  detailLevel?: number;
}

/** カスケードの固定優先順位 (指示書 §5.4)。数値が大きいほど強い。 */
export const CASCADE_PRIORITY = {
  builtinDefault: 0,
  global: 1,
  type: 2,
  variant: 3,
  moduleName: 4,
  tag: 5,
  instancePath: 6,
  stableId: 7,
  layoutOverride: 8,
  guiPreview: 9,
} as const;

export type CascadeOrigin = keyof typeof CASCADE_PRIORITY;

export interface PropertyProvenance {
  /** どのファイルの、どの Rule から来た値か。 */
  file?: string;
  ruleSelector?: string;
  line?: number;
  origin: CascadeOrigin;
}

export interface ResolvedProperty {
  value: string;
  provenance: PropertyProvenance;
}
