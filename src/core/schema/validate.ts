/**
 * JSON Schema 検証 (仕様書 §12「JSON Schema + tolerant parser」)。
 *
 * 検証エラーは描画を止めない。best-effort 方針 (§8) のもと、エラーは Issue として
 * 記録し、可能な限り読み進める。呼び出し側は `valid` を見て厳格モードにも倒せる。
 */

import Ajv2020 from 'ajv/dist/2020.js';
import type { ErrorObject, ValidateFunction } from 'ajv';

import circuitSchema from '../../../assets/schemas/circuit.schema.json' with { type: 'json' };
import drawingSchema from '../../../assets/schemas/drawing.schema.json' with { type: 'json' };
import projectSchema from '../../../assets/schemas/project.schema.json' with { type: 'json' };
import overridesSchema from '../../../assets/schemas/user-overrides.schema.json' with { type: 'json' };
import layoutSchema from '../../../assets/schemas/layout.schema.json' with { type: 'json' };
import workspaceStateSchema from '../../../assets/schemas/workspace-state.schema.json' with { type: 'json' };
import constraintsSchema from '../../../assets/schemas/constraints.schema.json' with { type: 'json' };
import featureMapSchema from '../../../assets/schemas/feature-map.schema.json' with { type: 'json' };
import symbolCatalogSchema from '../../../assets/schemas/symbol-catalog.schema.json' with { type: 'json' };
import conceptDiagramSchema from '../../../assets/schemas/concept-diagram.schema.json' with { type: 'json' };

export type SchemaName =
  | 'circuit'
  | 'drawing'
  | 'project'
  | 'user-overrides'
  | 'layout'
  | 'workspace-state'
  | 'constraints'
  | 'feature-map'
  | 'symbol-catalog'
  | 'concept-diagram';

export const SCHEMAS: Record<SchemaName, object> = {
  circuit: circuitSchema as object,
  drawing: drawingSchema as object,
  project: projectSchema as object,
  'user-overrides': overridesSchema as object,
  layout: layoutSchema as object,
  'workspace-state': workspaceStateSchema as object,
  constraints: constraintsSchema as object,
  'feature-map': featureMapSchema as object,
  'symbol-catalog': symbolCatalogSchema as object,
  'concept-diagram': conceptDiagramSchema as object,
};

export interface ValidationError {
  /** RFC 6901 JSON Pointer。Monaco でのハイライトに使う。 */
  pointer: string;
  message: string;
  keyword: string;
  params: Record<string, unknown>;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
}

let ajv: Ajv2020 | undefined;
const compiled = new Map<SchemaName, ValidateFunction>();

function getAjv(): Ajv2020 {
  if (ajv) return ajv;
  ajv = new Ajv2020({
    // 1件目で止めず、Problems パネルへまとめて出す
    allErrors: true,
    strict: false,
    // 同梱スキーマは $schema/$id を持つが相互参照はしないため、解決は不要
    validateSchema: false,
  });
  return ajv;
}

function validator(name: SchemaName): ValidateFunction {
  const cached = compiled.get(name);
  if (cached) return cached;
  const fn = getAjv().compile(SCHEMAS[name]);
  compiled.set(name, fn);
  return fn;
}

export function validate(name: SchemaName, data: unknown): ValidationResult {
  const fn = validator(name);
  const valid = fn(forValidation(data)) as boolean;
  return {
    valid,
    errors: valid ? [] : (fn.errors ?? []).map(toValidationError),
  };
}

/**
 * 検証用に `$schema` を外した浅いコピーを作る。
 *
 * project / user-overrides のスキーマは `additionalProperties: false` なのに、
 * 同梱 examples はエディタ補完のため `$schema` を書いている (パッケージ側の不整合)。
 * `$schema` は JSON Schema 側の標準キーであってドキュメントの内容ではないので、
 * 検証からは外し、データとしては保持したまま往復させる。
 */
function forValidation(data: unknown): unknown {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return data;
  if (!('$schema' in data)) return data;
  const { $schema: _ignored, ...rest } = data as Record<string, unknown>;
  return rest;
}

function toValidationError(e: ErrorObject): ValidationError {
  return {
    pointer: e.instancePath || '/',
    message: describe(e),
    keyword: e.keyword,
    params: e.params as Record<string, unknown>,
  };
}

/** Ajv の英語メッセージを、そのまま出すには不親切な箇所だけ日本語で補う。 */
function describe(e: ErrorObject): string {
  const p = e.params as Record<string, unknown>;
  switch (e.keyword) {
    case 'required':
      return `必須プロパティ "${String(p['missingProperty'])}" がない`;
    case 'enum':
      return `値が許可されていない。許可値: ${(p['allowedValues'] as unknown[] | undefined)?.join(', ') ?? ''}`;
    case 'const':
      return `値は ${JSON.stringify(p['allowedValue'])} でなければならない`;
    case 'pattern':
      return `識別子の形式が不正 (期待するパターン: ${String(p['pattern'])})`;
    case 'type':
      return `型が不正。${String(p['type'])} を期待した`;
    case 'minItems':
      return `要素数が不足している。最低 ${String(p['limit'])} 個必要`;
    default:
      return e.message ?? e.keyword;
  }
}
