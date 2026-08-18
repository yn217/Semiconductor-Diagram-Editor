/**
 * ID 単位の 3-way merge (指示A フェーズ9)。
 * `threeWayMergeById` はどこからも呼ばれていない未配線のユーティリティだったため
 * (フェーズ9 の外部LLM JSON更新対応が未着手であることの裏付け)、まずここで
 * 単体の正しさを固定する。配線 (実際の外部ファイル監視・Conflict UI) は別途。
 */
import { describe, expect, it } from 'vitest';
import { threeWayMergeById } from '../../src/core/merge/threeWayMerge';

interface Item extends Record<string, unknown> {
  id: string;
  value: number;
}

const keyOf = (x: Item) => x.id;

describe('threeWayMergeById', () => {
  it('どちらも変更していなければ base のまま残る', () => {
    const base = [{ id: 'a', value: 1 }];
    const r = threeWayMergeById(base, base, base, keyOf);
    expect(r.merged).toEqual([{ id: 'a', value: 1 }]);
    expect(r.conflicts).toHaveLength(0);
    expect(r.summary).toEqual({ added: 0, removed: 0, updated: 0, conflicted: 0 });
  });

  it('片方だけの変更は競合なく採用する', () => {
    const base = [{ id: 'a', value: 1 }];
    const local = [{ id: 'a', value: 2 }];
    const external = [{ id: 'a', value: 1 }];
    const r = threeWayMergeById(base, local, external, keyOf);
    expect(r.merged).toEqual([{ id: 'a', value: 2 }]);
    expect(r.conflicts).toHaveLength(0);
    expect(r.summary.updated).toBe(1);
  });

  it('外部だけの変更も採用する', () => {
    const base = [{ id: 'a', value: 1 }];
    const local = [{ id: 'a', value: 1 }];
    const external = [{ id: 'a', value: 9 }];
    const r = threeWayMergeById(base, local, external, keyOf);
    expect(r.merged).toEqual([{ id: 'a', value: 9 }]);
    expect(r.conflicts).toHaveLength(0);
  });

  it('両方が同じ Property を別の値へ変更したら Conflict になり、base 値を暫定採用する', () => {
    const base = [{ id: 'a', value: 1 }];
    const local = [{ id: 'a', value: 2 }];
    const external = [{ id: 'a', value: 3 }];
    const r = threeWayMergeById(base, local, external, keyOf);
    expect(r.conflicts).toEqual([{ id: 'a', property: 'value', base: 1, local: 2, external: 3 }]);
    expect(r.merged).toEqual([{ id: 'a', value: 1 }]);
    expect(r.summary.conflicted).toBe(1);
  });

  it('両方が同じ値へ変更していれば Conflict にならない', () => {
    const base = [{ id: 'a', value: 1 }];
    const local = [{ id: 'a', value: 5 }];
    const external = [{ id: 'a', value: 5 }];
    const r = threeWayMergeById(base, local, external, keyOf);
    expect(r.conflicts).toHaveLength(0);
    expect(r.merged).toEqual([{ id: 'a', value: 5 }]);
  });

  it('Local 側で追加された Entity は残す', () => {
    const base: Item[] = [];
    const local = [{ id: 'a', value: 1 }];
    const external: Item[] = [];
    const r = threeWayMergeById(base, local, external, keyOf);
    expect(r.merged).toEqual([{ id: 'a', value: 1 }]);
    expect(r.summary.added).toBe(1);
  });

  it('両方で削除された Entity は消える', () => {
    const base = [{ id: 'a', value: 1 }];
    const r = threeWayMergeById(base, [], [], keyOf);
    expect(r.merged).toHaveLength(0);
    expect(r.summary.removed).toBe(1);
  });

  it('Local で削除・External で存続: データを失わないよう External を残す', () => {
    const base = [{ id: 'a', value: 1 }];
    const local: Item[] = [];
    const external = [{ id: 'a', value: 2 }];
    const r = threeWayMergeById(base, local, external, keyOf);
    expect(r.merged).toEqual([{ id: 'a', value: 2 }]);
  });

  it('External で削除・Local で存続: 未保存編集を残す', () => {
    const base = [{ id: 'a', value: 1 }];
    const local = [{ id: 'a', value: 9 }];
    const external: Item[] = [];
    const r = threeWayMergeById(base, local, external, keyOf);
    expect(r.merged).toEqual([{ id: 'a', value: 9 }]);
  });
});
