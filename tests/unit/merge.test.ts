import { describe, expect, it, vi } from 'vitest';
import { mergeDeep, mergeLayers, type MergeNotice } from '../../src/core/merge/merge';

describe('mergeDeep — 基本', () => {
  it('スカラは後勝ちで置換する', () => {
    expect(mergeDeep({ a: 1, b: 2 }, { b: 3 })).toEqual({ a: 1, b: 3 });
  });

  it('plain object は再帰的にマージする', () => {
    const base = { m: { contentPadding: { left: { mode: 'fixed', value: 64 }, top: { value: 48 } } } };
    const patch = { m: { contentPadding: { left: { value: 80 } } } };
    expect(mergeDeep(base, patch)).toEqual({
      m: { contentPadding: { left: { mode: 'fixed', value: 80 }, top: { value: 48 } } },
    });
  });

  it('入力を破壊しない', () => {
    const base = { a: { b: 1 } };
    const patch = { a: { c: 2 } };
    mergeDeep(base, patch);
    expect(base).toEqual({ a: { b: 1 } });
    expect(patch).toEqual({ a: { c: 2 } });
  });
});

describe('mergeDeep — キー付き配列 (仕様書 §3.1)', () => {
  it('Symbol を id で対応付け、丸ごと置換しない', () => {
    const base = {
      moduleDefinitions: [
        {
          moduleName: 'top',
          symbols: [
            { id: 'a', instanceName: 'u_a', properties: { width: 8 } },
            { id: 'b', instanceName: 'u_b' },
          ],
        },
      ],
    };
    const patch = {
      moduleDefinitions: [{ moduleName: 'top', symbols: [{ id: 'b', instanceName: 'u_b2' }] }],
    };

    const out = mergeDeep(base, patch);
    const symbols = out.moduleDefinitions[0]!.symbols;

    // a は patch に無いが残る。これが「丸ごと置換を避ける」の実質
    expect(symbols).toHaveLength(2);
    expect(symbols[0]).toEqual({ id: 'a', instanceName: 'u_a', properties: { width: 8 } });
    expect(symbols[1]).toEqual({ id: 'b', instanceName: 'u_b2' });
  });

  it('base の並び順を保ち、新規要素は末尾に追加する', () => {
    const base = { clockDomains: [{ id: 'x' }, { id: 'y' }] };
    const patch = { clockDomains: [{ id: 'z' }, { id: 'x', color: '#f00' }] };
    const out = mergeDeep(base, patch);
    expect(out.clockDomains.map((d) => d.id)).toEqual(['x', 'y', 'z']);
    expect(out.clockDomains[0]).toEqual({ id: 'x', color: '#f00' });
  });

  it('Net は name、Constraint は id で対応付ける', () => {
    const base = {
      moduleDefinitions: [
        { moduleName: 'top', nets: [{ name: 'clk', endpoints: ['$self.clk', 'u_a.CLK'] }] },
      ],
      layoutConstraints: [{ id: 'c1', type: 'align', strength: 'required' }],
    };
    const patch = {
      moduleDefinitions: [{ moduleName: 'top', nets: [{ name: 'clk', role: 'clock' }] }],
      layoutConstraints: [{ id: 'c1', strength: 'weak' }],
    };
    const out = mergeDeep(base, patch);
    expect(out.moduleDefinitions[0]!.nets[0]).toEqual({
      name: 'clk',
      endpoints: ['$self.clk', 'u_a.CLK'],
      role: 'clock',
    });
    expect(out.layoutConstraints[0]).toEqual({ id: 'c1', type: 'align', strength: 'weak' });
  });

  it('endpoints はキー表に無いので丸ごと置換する', () => {
    const base = {
      moduleDefinitions: [
        { moduleName: 'top', nets: [{ name: 'n', endpoints: ['a.X', 'b.Y', 'c.Z'] }] },
      ],
    };
    const patch = {
      moduleDefinitions: [{ moduleName: 'top', nets: [{ name: 'n', endpoints: ['a.X', 'd.W'] }] }],
    };
    const out = mergeDeep(base, patch);
    expect(out.moduleDefinitions[0]!.nets[0]!.endpoints).toEqual(['a.X', 'd.W']);
  });
});

describe('mergeDeep — $delete と enabled', () => {
  it('$delete で配列要素を削除する', () => {
    const base = { clockDomains: [{ id: 'x' }, { id: 'y' }, { id: 'z' }] };
    const patch = { clockDomains: [{ id: 'y', $delete: true }] };
    expect(mergeDeep(base, patch).clockDomains.map((d) => d.id)).toEqual(['x', 'z']);
  });

  it('$delete でオブジェクトのキーを削除する', () => {
    const base = { symbolOverrides: { 'ff-001': { size: 1 }, 'mux-001': { size: 2 } } };
    const patch = { symbolOverrides: { 'ff-001': { $delete: true } } };
    expect(mergeDeep(base, patch).symbolOverrides).toEqual({ 'mux-001': { size: 2 } });
  });

  it('enabled: false は削除ではなく値の更新として残す', () => {
    const base = { layoutConstraints: [{ id: 'c1', type: 'align', enabled: true }] };
    const patch = { layoutConstraints: [{ id: 'c1', enabled: false }] };
    const out = mergeDeep(base, patch);
    expect(out.layoutConstraints).toHaveLength(1);
    expect(out.layoutConstraints[0]!.enabled).toBe(false);
  });

  it('$delete マーカー自体は結果に残らない', () => {
    const out = mergeDeep({ a: [{ id: 'x' }] }, { a: [{ id: 'y' }] }, { arrayKeys: [['a', 'id']] });
    expect(JSON.stringify(out)).not.toContain('$delete');
  });

  it('base 側にキー付き配列自体が存在しない (undefined) 状態で $delete を当てても、幽霊要素を残さず削除として扱う (実バグ回帰)', () => {
    // base に `a` フィールドが無い状態は、Net に junctions フィールドが一度も
    // 書かれていない circuit.json に対して override で「Junction を削除する」
    // Patch を当てるケースと同じ形。以前は base===undefined のとき配列マージ
    // 分岐に入れず clone(patch) へ落ち、clone() が $delete キーだけを黙って
    // 剥がして `{ id: 'y' }` という幽霊要素を残していた (id は残るが削除されない)。
    const base = { moduleName: 'top' } as Record<string, unknown>;
    const patch = { a: [{ id: 'y', $delete: true }] };
    const out = mergeDeep(base, patch, { arrayKeys: [['a', 'id']] }) as { a?: unknown[] };
    expect(out.a).toEqual([]);
  });

  it('base 側に配列自体が無い状態でも、削除以外の新規要素は通常どおり追加される', () => {
    const base = { moduleName: 'top' } as Record<string, unknown>;
    const patch = { a: [{ id: 'y', value: 1 }] };
    const out = mergeDeep(base, patch, { arrayKeys: [['a', 'id']] }) as { a?: unknown[] };
    expect(out.a).toEqual([{ id: 'y', value: 1 }]);
  });
});

describe('mergeDeep — 通知', () => {
  it('キー未定義の配列を置換したら通知する', () => {
    const notices: MergeNotice[] = [];
    mergeDeep({ tags: ['a', 'b'] }, { tags: ['c'] }, { onNotice: (n) => notices.push(n) });
    expect(notices.map((n) => n.code)).toContain('array-replaced');
  });

  it('存在しない対象の削除を通知する', () => {
    const onNotice = vi.fn();
    mergeDeep({ clockDomains: [{ id: 'x' }] }, { clockDomains: [{ id: 'q', $delete: true }] }, { onNotice });
    expect(onNotice).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'delete-missing-target' }),
    );
  });
});

describe('mergeLayers', () => {
  it('後段のレイヤが前段に勝つ', () => {
    const out = mergeLayers<{ v: number; keep: number }>([
      { v: 1, keep: 9 },
      { v: 2 },
      { v: 3 },
    ]);
    expect(out).toEqual({ v: 3, keep: 9 });
  });

  it('null / undefined のレイヤは飛ばす', () => {
    expect(mergeLayers([{ a: 1 }, undefined, null, { b: 2 }])).toEqual({ a: 1, b: 2 });
  });
});
