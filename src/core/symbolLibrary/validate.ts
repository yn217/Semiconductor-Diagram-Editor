import type { SymbolDefinition } from './types';
export interface SymbolDefinitionIssue { path: string; message: string; severity: 'error' | 'warning'; }
export function validateSymbolDefinition(value: unknown): SymbolDefinitionIssue[] {
  const issues: SymbolDefinitionIssue[] = []; const d = value as Partial<SymbolDefinition> | null;
  if (!d || typeof d !== 'object') return [{ path: '/', message: 'Symbol definition must be an object.', severity: 'error' }];
  for (const key of ['id', 'name', 'category', 'version']) if (typeof d[key as keyof SymbolDefinition] !== 'string' || !(d[key as keyof SymbolDefinition] as string)) issues.push({ path: `/${key}`, message: `${key} is required.`, severity: 'error' });
  if (d.format !== 'semiconductor-symbol') issues.push({ path: '/format', message: 'format must be semiconductor-symbol.', severity: 'error' });
  if (!Number.isInteger(d.revision) || (d.revision ?? 0) < 1) issues.push({ path: '/revision', message: 'revision must be a positive integer.', severity: 'error' });
  if (!d.defaultSize || !(d.defaultSize.width > 0) || !(d.defaultSize.height > 0)) issues.push({ path: '/defaultSize', message: 'defaultSize must contain positive width and height.', severity: 'error' });
  if (!Array.isArray(d.primitives)) issues.push({ path: '/primitives', message: 'primitives must be an array.', severity: 'error' });
  if (!Array.isArray(d.ports)) issues.push({ path: '/ports', message: 'ports must be an array.', severity: 'error' });
  const ids = new Set<string>(); for (const [index, port] of (d.ports ?? []).entries()) { if (!port || typeof port.id !== 'string' || typeof port.name !== 'string') issues.push({ path: `/ports/${index}`, message: 'Port id and name are required.', severity: 'error' }); if (port && ids.has(port.id)) issues.push({ path: `/ports/${index}/id`, message: `Duplicate port id: ${port.id}.`, severity: 'error' }); if (port) ids.add(port.id); if (port && !['left', 'right', 'top', 'bottom'].includes(port.orientation)) issues.push({ path: `/ports/${index}/orientation`, message: 'Port orientation must be left/right/top/bottom.', severity: 'error' }); }
  return issues;
}
export function assertSymbolDefinition(value: unknown): asserts value is SymbolDefinition { const errors = validateSymbolDefinition(value).filter((issue) => issue.severity === 'error'); if (errors.length) throw new Error(`Invalid symbol definition: ${errors.map((issue) => `${issue.path} ${issue.message}`).join('; ')}`); }
