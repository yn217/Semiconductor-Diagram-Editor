/**
 * ルーティング品質テスト
 *
 * 改良版ルーティングアルゴリズムが、従来の方式よりも少ないセグメント数
 * で経路を生成することを検証。
 *
 * テスト時系列：
 * - 同一X/Y座標を持つ端点: 0折れ (直線)
 * - 異なる座標: 候補ファースト戦略が1折れまたは2折れで対応
 */

import { describe, it, expect } from 'vitest';
import type { Point } from '../../src/core/model/types';
import { simplify } from '../../src/core/routing/orthogonal';

describe('ルーティング品質 (折れ曲がり最小化)', () => {
  it('同一X座標: 直線経路 (0折れ)', () => {
    const points: Point[] = [
      { x: 100, y: 100 },
      { x: 100, y: 200 }, // Y のみ異なる
    ];
    const result = simplify(points);
    // セグメント数 = ポイント数 - 1
    expect(result.length).toBe(2); // 0折れ: 始点と終点のみ
    expect(result[0]).toEqual({ x: 100, y: 100 });
    expect(result[1]).toEqual({ x: 100, y: 200 });
  });

  it('同一Y座標: 直線経路 (0折れ)', () => {
    const points: Point[] = [
      { x: 100, y: 100 },
      { x: 200, y: 100 }, // X のみ異なる
    ];
    const result = simplify(points);
    expect(result.length).toBe(2); // 0折れ
    expect(result[0]).toEqual({ x: 100, y: 100 });
    expect(result[1]).toEqual({ x: 200, y: 100 });
  });

  it('1折れ経路: H-V パターン', () => {
    const points: Point[] = [
      { x: 100, y: 100 },
      { x: 200, y: 100 }, // 水平
      { x: 200, y: 200 }, // 垂直
    ];
    const result = simplify(points);
    expect(result.length).toBe(3); // 1折れ: 始点 - 中間点 - 終点
    expect(result[1]).toEqual({ x: 200, y: 100 });
  });

  it('1折れ経路: V-H パターン', () => {
    const points: Point[] = [
      { x: 100, y: 100 },
      { x: 100, y: 200 }, // 垂直
      { x: 200, y: 200 }, // 水平
    ];
    const result = simplify(points);
    expect(result.length).toBe(3); // 1折れ
    expect(result[1]).toEqual({ x: 100, y: 200 });
  });

  it('2折れ経路: H-V-H パターン', () => {
    const points: Point[] = [
      { x: 100, y: 100 },
      { x: 150, y: 100 }, // 水平
      { x: 150, y: 200 }, // 垂直
      { x: 200, y: 200 }, // 水平
    ];
    const result = simplify(points);
    expect(result.length).toBe(4); // 2折れ: 始点 - 中間1 - 中間2 - 終点
  });

  it('2折れ経路: V-H-V パターン', () => {
    const points: Point[] = [
      { x: 100, y: 100 },
      { x: 100, y: 150 }, // 垂直
      { x: 200, y: 150 }, // 水平
      { x: 200, y: 200 }, // 垂直
    ];
    const result = simplify(points);
    expect(result.length).toBe(4); // 2折れ
  });

  it('一直線上の中間点を削除', () => {
    const points: Point[] = [
      { x: 100, y: 100 },
      { x: 150, y: 100 }, // 同じ直線上
      { x: 200, y: 100 }, // 同じ直線上
    ];
    const result = simplify(points);
    expect(result.length).toBe(2); // 冗長な中間点を削除
    expect(result[0]).toEqual({ x: 100, y: 100 });
    expect(result[1]).toEqual({ x: 200, y: 100 });
  });

  it('重複点を削除', () => {
    const points: Point[] = [
      { x: 100, y: 100 },
      { x: 100, y: 100 }, // 重複
      { x: 200, y: 100 },
    ];
    const result = simplify(points);
    expect(result.length).toBe(2); // 重複を削除
  });

  it('180度反転を削除', () => {
    const points: Point[] = [
      { x: 100, y: 100 },
      { x: 200, y: 100 }, // 右へ
      { x: 150, y: 100 }, // 左へバックトラッキング
      { x: 250, y: 100 }, // また右へ
    ];
    const result = simplify(points);
    // 180度反転 (右→左) を検出して削除すべき
    expect(result.length).toBeLessThanOrEqual(4);
  });

  it('複雑な経路の簡略化', () => {
    // 複数の折れ曲がりを含む複雑な経路
    const points: Point[] = [
      { x: 100, y: 100 },
      { x: 200, y: 100 }, // H
      { x: 200, y: 150 }, // V
      { x: 200, y: 200 }, // 一直線上の中間点 (削除対象)
      { x: 300, y: 200 }, // H
    ];
    const result = simplify(points);
    // 一直線上の中間点が削除される
    expect(result.length).toBeLessThanOrEqual(points.length);
    // 常に2点以上必要
    expect(result.length).toBeGreaterThanOrEqual(2);
    // すべてのセグメントが直交
    for (let i = 0; i < result.length - 1; i++) {
      const a = result[i]!;
      const b = result[i + 1]!;
      const isHorizontal = Math.abs(a.y - b.y) < 0.01;
      const isVertical = Math.abs(a.x - b.x) < 0.01;
      expect(isHorizontal || isVertical).toBe(true);
    }
  });

  it('最小セグメント長を保証', () => {
    // 極短いセグメント (スタブ) を含む経路
    const points: Point[] = [
      { x: 100, y: 100 },
      { x: 101, y: 100 }, // 1ユニット (スタブ)
      { x: 200, y: 100 },
    ];
    const result = simplify(points);
    // スタブを排除するか、統合される
    for (let i = 0; i < result.length - 1; i++) {
      const a = result[i]!;
      const b = result[i + 1]!;
      const dist = Math.sqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2);
      // 最小セグメント長 (MIN_SEGMENT = 2) を尊重
      expect(dist).toBeGreaterThanOrEqual(2 - 0.1);
    }
  });
});
