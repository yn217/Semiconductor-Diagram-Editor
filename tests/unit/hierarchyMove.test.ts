import { describe, expect, it } from 'vitest';

import type { CircuitJson, ModuleDefinitionJson } from '../../src/core/model/types';
import { moveSymbolsToModule, validateHierarchyMove } from '../../src/interaction/hierarchyMove';

function moduleDef(moduleName: string, symbols: ModuleDefinitionJson['symbols'] = [], nets: ModuleDefinitionJson['nets'] = []): ModuleDefinitionJson {
  return { moduleName, ports: [], symbols, nets };
}

function circuit(...moduleDefinitions: ModuleDefinitionJson[]): CircuitJson {
  return { topModule: 'top', moduleDefinitions };
}

describe('hierarchyMove', () => {
  it('配線のないSymbolを別Definitionへ移動する', () => {
    const source = circuit(
      moduleDef('top', [{ id: 'a', type: 'ff', instanceName: 'u_a' }]),
      moduleDef('child'),
    );
    const result = moveSymbolsToModule(source, ['a'], 'child');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.circuit.moduleDefinitions[0]!.symbols).toHaveLength(0);
    expect(result.circuit.moduleDefinitions[1]!.symbols.map((s) => s.id)).toEqual(['a']);
    expect(source.moduleDefinitions[0]!.symbols).toHaveLength(1);
  });

  it('選択内で閉じたNetはSymbol群と同じTransactionで移動する', () => {
    const source = circuit(
      moduleDef(
        'top',
        [
          { id: 'a', type: 'ff', instanceName: 'u_a' },
          { id: 'b', type: 'ff', instanceName: 'u_b' },
        ],
        [{ name: 'internal', endpoints: ['u_a.Q', 'u_b.D'] }],
      ),
      moduleDef('child'),
    );
    const result = moveSymbolsToModule(source, ['a', 'b'], 'child');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.circuit.moduleDefinitions[0]!.nets).toHaveLength(0);
    expect(result.circuit.moduleDefinitions[1]!.nets.map((n) => n.name)).toEqual(['internal']);
  });

  it('選択外または$selfへ接続するNetがあれば理由付きで拒否する', () => {
    const source = circuit(
      moduleDef(
        'top',
        [
          { id: 'a', type: 'ff', instanceName: 'u_a' },
          { id: 'b', type: 'ff', instanceName: 'u_b' },
        ],
        [{ name: 'crossing', endpoints: ['u_a.Q', 'u_b.D', '$self.OUT'] }],
      ),
      moduleDef('child'),
    );
    const result = validateHierarchyMove(source, ['a'], 'child');
    expect(result).toMatchObject({ ok: false, error: { code: 'cross-hierarchy-connection' } });
  });

  it('Module instanceの移動でcycleができる場合は拒否する', () => {
    const source = circuit(
      moduleDef('top', [{ id: 'a-inst', type: 'module', instanceName: 'u_a', moduleName: 'a' }]),
      moduleDef('a', [{ id: 'b-inst', type: 'module', instanceName: 'u_b', moduleName: 'b' }]),
      moduleDef('b'),
    );
    const result = validateHierarchyMove(source, ['a-inst'], 'b');
    expect(result).toMatchObject({ ok: false, error: { code: 'hierarchy-cycle' } });
  });

  it('移動先のinstanceName重複とlocked symbolを拒否する', () => {
    const duplicate = circuit(
      moduleDef('top', [{ id: 'a', type: 'ff', instanceName: 'u_reg' }]),
      moduleDef('child', [{ id: 'b', type: 'ff', instanceName: 'u_reg' }]),
    );
    expect(validateHierarchyMove(duplicate, ['a'], 'child')).toMatchObject({
      ok: false,
      error: { code: 'duplicate-instance-name' },
    });

    const locked = circuit(
      moduleDef('top', [{ id: 'a', type: 'ff', instanceName: 'u_a', properties: { locked: true } }]),
      moduleDef('child'),
    );
    expect(validateHierarchyMove(locked, ['a'], 'child')).toMatchObject({
      ok: false,
      error: { code: 'locked-symbol' },
    });
  });
});
