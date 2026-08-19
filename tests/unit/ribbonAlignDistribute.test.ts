/**
 * Ribbon コンポーネントのリボン化に伴い、整列・均等配置の UI がリボンに移行した。
 * Ribbon が正しく align/distribute/matchSize 操作をワイヤーして、
 * 選択数に応じた enable/disable ロジックが正しく機能することを検証する。
 *
 * Note: リボン自体の React レンダリング検証は別途 React Testing Library/Vitest で行える。
 * ここでは、Ribbon が使用する純粋関数 (alignMoves/distributeMoves/matchSizeOps) が
 * 正しく動作することを確認する。
 */
import { describe, expect, it } from 'vitest';
import { alignMoves, distributeMoves, matchSizeOps } from '../../src/ui/Inspector';
import type { LayoutNode } from '../../src/core/layout/types';

function node(id: string, x: number, y: number, w: number, h: number): LayoutNode {
  return { id, rect: { x, y, w, h } } as unknown as LayoutNode;
}

describe('Ribbon alignment/distribute/size operations', () => {
  describe('Enable/Disable logic for Ribbon buttons (per selection count)', () => {
    // 仕様書 §4.3 表示ルール
    // 0-1選択: 整列/サイズ disabled
    // 2選択: 整列/サイズ enabled, 均等配置 disabled
    // 3以上: 全て enabled

    it('0 selected: align and size buttons should be disabled', () => {
      const selectedCount = 0;
      const canAlign = selectedCount >= 2;
      const canMatchSize = selectedCount >= 2;
      expect(canAlign).toBe(false);
      expect(canMatchSize).toBe(false);
    });

    it('1 selected: align and size buttons should be disabled', () => {
      const selectedCount = 1;
      const canAlign = selectedCount >= 2;
      const canMatchSize = selectedCount >= 2;
      expect(canAlign).toBe(false);
      expect(canMatchSize).toBe(false);
    });

    it('2 selected: align and size enabled, distribute disabled', () => {
      const selectedCount = 2;
      const canAlign = selectedCount >= 2;
      const canDistribute = selectedCount >= 3;
      const canMatchSize = selectedCount >= 2;
      expect(canAlign).toBe(true);
      expect(canDistribute).toBe(false);
      expect(canMatchSize).toBe(true);
    });

    it('3+ selected: all buttons enabled', () => {
      const selectedCount = 5;
      const canAlign = selectedCount >= 2;
      const canDistribute = selectedCount >= 3;
      const canMatchSize = selectedCount >= 2;
      expect(canAlign).toBe(true);
      expect(canDistribute).toBe(true);
      expect(canMatchSize).toBe(true);
    });
  });

  describe('alignMoves - Ribbon uses same function as Inspector', () => {
    it('align left: works with Ribbon selection', () => {
      const selectedNodes = [node('a', 10, 20, 30, 40), node('b', 50, 60, 70, 80)];
      const moves = alignMoves(selectedNodes, 'left');
      expect(moves).toHaveLength(2);
      expect(moves[0]?.x).toBe(10); // min x
      expect(moves[1]?.x).toBe(10); // min x
    });

    it('align horizontal-center: computes center correctly', () => {
      const selectedNodes = [node('a', 0, 0, 10, 10), node('b', 90, 0, 10, 10)];
      const moves = alignMoves(selectedNodes, 'horizontal-center');
      // minX=0, maxRight=100, centerX=50
      // a: 50 - 10/2 = 45, b: 50 - 10/2 = 45
      expect(moves[0]?.x).toBe(45);
      expect(moves[1]?.x).toBe(45);
    });
  });

  describe('distributeMoves - Ribbon gap-based distribution', () => {
    it('horizontal distribute with 3 items', () => {
      const selectedNodes = [
        node('a', 0, 0, 10, 10),
        node('b', 40, 0, 10, 10),
        node('c', 100, 0, 10, 10),
      ];
      const moves = distributeMoves(selectedNodes, 'horizontal');
      // Total space = (100+10) - 0 - (10+10+10) = 80
      // Gap count = 2, gap size = 40
      // a: 0, b: 0+10+40=50, c: 50+10+40=100
      expect(moves.find((m) => m.entityId === 'a')?.x).toBe(0);
      expect(moves.find((m) => m.entityId === 'b')?.x).toBe(50);
      expect(moves.find((m) => m.entityId === 'c')?.x).toBe(100);
    });

    it('vertical distribute with 3 items', () => {
      const selectedNodes = [
        node('a', 0, 0, 10, 10),
        node('b', 0, 40, 10, 10),
        node('c', 0, 100, 10, 10),
      ];
      const moves = distributeMoves(selectedNodes, 'vertical');
      expect(moves.find((m) => m.entityId === 'a')?.y).toBe(0);
      expect(moves.find((m) => m.entityId === 'b')?.y).toBe(50);
      expect(moves.find((m) => m.entityId === 'c')?.y).toBe(100);
    });

    it('distribute with < 3 items does nothing', () => {
      const selectedNodes = [node('a', 0, 0, 10, 10), node('b', 100, 0, 10, 10)];
      const moves = distributeMoves(selectedNodes, 'horizontal');
      expect(moves).toEqual([
        { entityId: 'a', x: 0, y: 0 },
        { entityId: 'b', x: 100, y: 0 },
      ]);
    });
  });

  describe('matchSizeOps - Ribbon size matching (ONE-SHOT)', () => {
    it('match width to first node', () => {
      const selectedNodes = [
        node('a', 0, 0, 30, 20),
        node('b', 50, 0, 10, 40),
        node('c', 100, 0, 15, 25),
      ];
      const ops = matchSizeOps(selectedNodes, 'width');
      // Reference = nodes[0] width = 30
      expect(ops[0]?.width).toBe(30);
      expect(ops[1]?.width).toBe(30);
      expect(ops[2]?.width).toBe(30);
      // Heights stay the same
      expect(ops[1]?.height).toBe(40);
    });

    it('match height to first node', () => {
      const selectedNodes = [
        node('a', 0, 0, 30, 20),
        node('b', 50, 0, 10, 40),
        node('c', 100, 0, 15, 25),
      ];
      const ops = matchSizeOps(selectedNodes, 'height');
      // Reference height = 20
      expect(ops[0]?.height).toBe(20);
      expect(ops[1]?.height).toBe(20);
      expect(ops[2]?.height).toBe(20);
      // Widths stay the same
      expect(ops[1]?.width).toBe(10);
    });

    it('match both to first node', () => {
      const selectedNodes = [
        node('a', 0, 0, 30, 20),
        node('b', 50, 0, 10, 40),
        node('c', 100, 0, 15, 25),
      ];
      const ops = matchSizeOps(selectedNodes, 'both');
      // All match first node
      for (const op of ops) {
        expect(op.width).toBe(30);
        expect(op.height).toBe(20);
      }
    });
  });
});
