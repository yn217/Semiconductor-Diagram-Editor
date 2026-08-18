/**
 * Phase 11 §11.9 follow-up: v2 の Inspector 複数選択タブ (整列/等間隔/サイズ) が
 * v1 の宣言的 constraint ではなく、Canvas drag/resize と同じ「今の座標から
 * 目標座標を計算し具体的な座標として書く」方式であることの検証。
 * `alignMoves`/`distributeMoves`/`matchSizeOps` は純粋関数なので React を介さず直接検証できる。
 */
import { describe, expect, it } from 'vitest';
import { alignMoves, distributeMoves, matchSizeOps } from '../../src/ui/Inspector';
import type { LayoutNode } from '../../src/core/layout/types';

function node(id: string, x: number, y: number, w: number, h: number): LayoutNode {
  return { id, rect: { x, y, w, h } } as unknown as LayoutNode;
}

describe('alignMoves (v2 Inspector 複数選択 → layout.json 用の move 座標計算)', () => {
  const nodes = [node('a', 0, 0, 10, 20), node('b', 50, 100, 30, 10)];

  it('left: 全 Entity の x を最小値へ揃える (y は変えない)', () => {
    const moves = alignMoves(nodes, 'left');
    expect(moves).toEqual([
      { entityId: 'a', x: 0, y: 0 },
      { entityId: 'b', x: 0, y: 100 },
    ]);
  });

  it('right: 全 Entity の右端を最大値へ揃える', () => {
    const moves = alignMoves(nodes, 'right');
    // 全体の右端 = max(0+10, 50+30) = 80
    expect(moves).toEqual([
      { entityId: 'a', x: 70, y: 0 },
      { entityId: 'b', x: 50, y: 100 },
    ]);
  });

  it('top: 全 Entity の y を最小値へ揃える', () => {
    const moves = alignMoves(nodes, 'top');
    expect(moves).toEqual([
      { entityId: 'a', x: 0, y: 0 },
      { entityId: 'b', x: 50, y: 0 },
    ]);
  });
});

describe('distributeMoves (v2 の等間隔配置)', () => {
  it('3件未満は何もしない (現在位置のまま)', () => {
    const nodes = [node('a', 0, 0, 10, 10), node('b', 100, 0, 10, 10)];
    expect(distributeMoves(nodes, 'horizontal')).toEqual([
      { entityId: 'a', x: 0, y: 0 },
      { entityId: 'b', x: 100, y: 0 },
    ]);
  });

  it('horizontal: ギャップベース (bounding-box edge) の均等配置 — 同サイズ', () => {
    const nodes = [node('a', 0, 0, 10, 10), node('b', 40, 0, 10, 10), node('c', 100, 0, 10, 10)];
    const moves = distributeMoves(nodes, 'horizontal');
    // 選択順序に関わらず、x位置順でソート: a(0), b(40), c(100)
    // 総幅 = 10+10+10 = 30、総スペース = (100+10) - 0 - 30 = 80
    // ギャップ数 = 3-1 = 2、ギャップサイズ = 80/2 = 40
    // a: x=0, b: x=0+10+40=50, c: x=50+10+40=100
    expect(moves.find((m) => m.entityId === 'a')).toEqual({ entityId: 'a', x: 0, y: 0 });
    expect(moves.find((m) => m.entityId === 'b')).toEqual({ entityId: 'b', x: 50, y: 0 });
    expect(moves.find((m) => m.entityId === 'c')).toEqual({ entityId: 'c', x: 100, y: 0 });
  });

  it('horizontal: ギャップベース — 異なるサイズ', () => {
    // 選択順序: b, a, c だが、配置は x位置でソート (a, b, c)
    const nodeOrder = [node('b', 30, 0, 20, 10), node('a', 0, 0, 10, 10), node('c', 100, 0, 15, 10)];
    const moves = distributeMoves(nodeOrder, 'horizontal');
    // ソート後: a(0, w=10), b(30, w=20), c(100, w=15)
    // 総幅 = 10+20+15 = 45、総スペース = (100+15) - 0 - 45 = 70
    // ギャップ数 = 2、ギャップサイズ = 70/2 = 35
    // a: x=0, b: x=0+10+35=45, c: x=45+20+35=100
    expect(moves.find((m) => m.entityId === 'a')).toEqual({ entityId: 'a', x: 0, y: 0 });
    expect(moves.find((m) => m.entityId === 'b')).toEqual({ entityId: 'b', x: 45, y: 0 });
    expect(moves.find((m) => m.entityId === 'c')).toEqual({ entityId: 'c', x: 100, y: 0 });
  });

  it('vertical: ギャップベース — 異なるサイズ', () => {
    // 選択順序 (入力順): c, a, b だが、配置は y位置でソート
    const nodeOrder = [node('c', 0, 100, 10, 15), node('a', 0, 0, 10, 10), node('b', 0, 30, 10, 20)];
    const moves = distributeMoves(nodeOrder, 'vertical');
    // ソート後: a(0, h=10), b(30, h=20), c(100, h=15)
    // 総高 = 10+20+15 = 45、総スペース = (100+15) - 0 - 45 = 70
    // ギャップ数 = 2、ギャップサイズ = 70/2 = 35
    // a: y=0, b: y=0+10+35=45, c: y=45+20+35=100
    expect(moves.find((m) => m.entityId === 'a')).toEqual({ entityId: 'a', x: 0, y: 0 });
    expect(moves.find((m) => m.entityId === 'b')).toEqual({ entityId: 'b', x: 0, y: 45 });
    expect(moves.find((m) => m.entityId === 'c')).toEqual({ entityId: 'c', x: 0, y: 100 });
  });
});

describe('matchSizeOps (v2 のサイズ揃え — ONE-SHOT operation)', () => {
  it('width: 最初のノード (nodes[0]) の幅に揃える', () => {
    const nodes = [node('a', 0, 0, 30, 20), node('b', 50, 0, 10, 40), node('c', 100, 0, 15, 25)];
    const ops = matchSizeOps(nodes, 'width');
    expect(ops).toEqual([
      { entityId: 'a', width: 30, height: 20 },
      { entityId: 'b', width: 30, height: 40 },
      { entityId: 'c', width: 30, height: 25 },
    ]);
  });

  it('height: 最初のノードの高さに揃える', () => {
    const nodes = [node('a', 0, 0, 30, 20), node('b', 50, 0, 10, 40), node('c', 100, 0, 15, 25)];
    const ops = matchSizeOps(nodes, 'height');
    expect(ops).toEqual([
      { entityId: 'a', width: 30, height: 20 },
      { entityId: 'b', width: 10, height: 20 },
      { entityId: 'c', width: 15, height: 20 },
    ]);
  });

  it('both: 最初のノードのサイズに揃える', () => {
    const nodes = [node('a', 0, 0, 30, 20), node('b', 50, 0, 10, 40), node('c', 100, 0, 15, 25)];
    const ops = matchSizeOps(nodes, 'both');
    expect(ops).toEqual([
      { entityId: 'a', width: 30, height: 20 },
      { entityId: 'b', width: 30, height: 20 },
      { entityId: 'c', width: 30, height: 20 },
    ]);
  });

  it('reference entity is always nodes[0] (flat order), not click order', () => {
    // nodes は flat の順序で来ている (a, b, c) だが、選択順序は異なるかもしれない
    // でも matchSizeOps は常に nodes[0] を基準にする
    const nodes = [node('a', 0, 0, 100, 50), node('b', 50, 0, 10, 10), node('c', 100, 0, 20, 20)];
    const ops = matchSizeOps(nodes, 'width');
    // 基準: nodes[0] の幅 = 100
    expect(ops[0]?.width).toBe(100);
    expect(ops[1]?.width).toBe(100);
    expect(ops[2]?.width).toBe(100);
  });
});
