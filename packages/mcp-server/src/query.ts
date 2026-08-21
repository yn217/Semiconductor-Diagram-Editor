/**
 * Read-only Query の実処理。§6.2 のクエリ系 Tool から呼ぶ。
 * Selector 文法は SSS (`src/core/style`) の Selector Matcher をそのまま再利用する
 * (回路操作ロジックを MCP Server 側に複製しない、§17)。
 */

import { parseStylesheet } from '../../../src/core/style/parser';
import { matches } from '../../../src/core/style/selector';
import type { StyleEntity } from '../../../src/core/style/types';
import type { SemanticModel, SymbolModel } from '../../../src/core/model/semantic';
import type { OpenedProject } from './projectStore';

export interface EntitySummary {
  id: string;
  type: string;
  variant?: string;
  instanceName: string;
  moduleName: string;
  properties: Record<string, unknown>;
}

function toStyleEntity(moduleName: string, s: SymbolModel): StyleEntity {
  const tags = Array.isArray((s.properties as Record<string, unknown>)['tags'])
    ? ((s.properties as Record<string, unknown>)['tags'] as string[])
    : undefined;
  return {
    kind: 'symbol',
    id: s.id,
    type: s.type,
    ...(s.variant !== undefined ? { variant: s.variant } : {}),
    moduleName,
    ...(tags ? { tags } : {}),
  };
}

function allSymbols(model: SemanticModel): { moduleName: string; symbol: SymbolModel }[] {
  const out: { moduleName: string; symbol: SymbolModel }[] = [];
  for (const [moduleName, mod] of model.modules) {
    for (const s of mod.symbols) out.push({ moduleName, symbol: s });
  }
  return out;
}

/**
 * `scope` は `moduleName` または `moduleName/instanceName` (簡易表現。完全な
 * instance path 解決は Application Service 実装時に厳密化する)。
 */
export function queryEntities(
  opened: OpenedProject,
  options: { scope?: string; selector?: string; fields?: string[] },
): EntitySummary[] {
  const compiledSelector = options.selector ? parseStylesheet(`${options.selector} {}`).rules[0]?.selector : undefined;

  const results: EntitySummary[] = [];
  for (const { moduleName, symbol } of allSymbols(opened.loaded.model)) {
    if (options.scope && !scopeMatches(options.scope, moduleName)) continue;
    if (compiledSelector && !matches(compiledSelector, toStyleEntity(moduleName, symbol))) continue;

    results.push({
      id: symbol.id,
      type: symbol.type,
      ...(symbol.variant !== undefined ? { variant: symbol.variant } : {}),
      instanceName: symbol.instanceName,
      moduleName,
      properties: symbol.properties,
    });
  }
  return results;
}

function scopeMatches(scope: string, moduleName: string): boolean {
  const last = scope.split('/').pop() ?? scope;
  return last === moduleName || scope === moduleName;
}

export function getEntity(opened: OpenedProject, entityId: string): EntitySummary | undefined {
  for (const { moduleName, symbol } of allSymbols(opened.loaded.model)) {
    if (symbol.id === entityId) {
      return {
        id: symbol.id,
        type: symbol.type,
        ...(symbol.variant !== undefined ? { variant: symbol.variant } : {}),
        instanceName: symbol.instanceName,
        moduleName,
        properties: symbol.properties,
      };
    }
  }
  return undefined;
}

export interface ModuleSummary {
  moduleName: string;
  ports: number;
  symbols: number;
  nets: number;
}

export function getModuleSummary(opened: OpenedProject, moduleName: string): ModuleSummary | undefined {
  const mod = opened.loaded.model.modules.get(moduleName);
  if (!mod) return undefined;
  return { moduleName, ports: mod.ports.length, symbols: mod.symbols.length, nets: mod.nets.length };
}

export interface ProblemSummary {
  severity: string;
  scope: string;
  code: string;
  message: string;
  entityId?: string;
  moduleName?: string;
  pointer?: string;
}

export function getProblems(
  opened: OpenedProject,
  filter: { severity?: 'error' | 'warning' | 'info' } = {},
): ProblemSummary[] {
  const all = opened.loaded.issues.all();
  return all
    .filter((i) => !filter.severity || i.severity === filter.severity)
    .map((i) => ({
      severity: i.severity,
      scope: i.scope,
      code: i.code,
      message: i.message,
      ...(i.entityId !== undefined ? { entityId: i.entityId } : {}),
      ...(i.moduleName !== undefined ? { moduleName: i.moduleName } : {}),
      ...(i.pointer !== undefined ? { pointer: i.pointer } : {}),
    }));
}
