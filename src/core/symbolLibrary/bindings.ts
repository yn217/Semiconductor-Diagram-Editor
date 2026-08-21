import type { SymbolButtonBinding } from './types';

export function upsertButtonBinding(bindings: readonly SymbolButtonBinding[], binding: SymbolButtonBinding): SymbolButtonBinding[] {
  const next = bindings.filter((item) => item.buttonId !== binding.buttonId);
  return [...next, { ...binding }].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}
export function removeButtonBinding(bindings: readonly SymbolButtonBinding[], buttonId: string): SymbolButtonBinding[] { return bindings.filter((binding) => binding.buttonId !== buttonId); }
export function bindingsForGroup(bindings: readonly SymbolButtonBinding[], group: string): SymbolButtonBinding[] { return bindings.filter((binding) => binding.group === group).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)); }
