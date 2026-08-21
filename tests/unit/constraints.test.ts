/**
 * 配置制約の検証 (仕様書 §7)。
 *
 * 実際の図から作るとノイズが多いので、合成した LayoutNode で
 * 各制約の効果を単独で確かめる。
 */

import { describe, expect, it } from 'vitest';

import { IssueCollector } from '../../src/core/issues/issues';
import { applyConstraints, detectOverlaps } from '../../src/core/layout/constraints';
import { resolveLayoutSettings } from '../../src/core/layout/settings';
import type { LayoutNode } from '../../src/core/layout/types';
import type { ConstraintJson, Rect } from '../../src/core/model/types';
import { BUILTIN_DRAWING_DEFAULTS } from '../../src/core/document/builtinDefaults';

const settings = resolveLayoutSettings(BUILTIN_DRAWING_DEFAULTS);

function node(id: string, rect: Rect, type = 'ff'): LayoutNode {
  return {
    id,
    instanceName: id,
    kind: 'symbol',
    symbol: {
      id,
      type: type as never,
      instanceName: id,
      properties: {},
      ports: [],
      portsByName: new Map(),
      presentation: {},
      enabled: true,
      portsUnknown: false,
    },
    rect: { ...rect },
    depth: 1,
    ports: new Map(),
    children: [],
    edges: [],
    headerHeight: 0,
  };
}

function root(children: LayoutNode[], rect: Rect = { x: 0, y: 0, w: 1000, h: 1000 }): LayoutNode {
  const r = node('$root', rect, 'module');
  r.kind = 'module-expanded';
  r.moduleName = 'top';
  r.children = children;
  r.headerHeight = 24;
  return r;
}

function apply(r: LayoutNode, constraints: ConstraintJson[]) {
  const issues = new IssueCollector();
  const result = applyConstraints(r, constraints, settings, issues);
  return { issues, result };
}

const rectOf = (r: LayoutNode, id: string) => r.children.find((c) => c.id === id)!.rect;

describe('align (仕様書 §7.1)', () => {
  const build = () =>
    root([
      node('a', { x: 10, y: 0, w: 40, h: 20 }),
      node('b', { x: 60, y: 50, w: 60, h: 40 }),
      node('c', { x: 30, y: 100, w: 20, h: 30 }),
    ]);

  it('左揃え', () => {
    const r = build();
    apply(r, [{ id: 'k', type: 'align', entities: ['a', 'b', 'c'], alignment: 'left' }]);
    expect(rectOf(r, 'a').x).toBe(10);
    expect(rectOf(r, 'b').x).toBe(10);
    expect(rectOf(r, 'c').x).toBe(10);
  });

  it('右揃え', () => {
    const r = build();
    apply(r, [{ id: 'k', type: 'align', entities: ['a', 'b', 'c'], alignment: 'right' }]);
    for (const id of ['a', 'b', 'c']) {
      const x = rectOf(r, id);
      expect(x.x + x.w, id).toBe(120);
    }
  });

  it('上揃え / 下揃え', () => {
    const top = build();
    apply(top, [{ id: 'k', type: 'align', entities: ['a', 'b', 'c'], alignment: 'top' }]);
    expect([rectOf(top, 'a').y, rectOf(top, 'b').y, rectOf(top, 'c').y]).toEqual([0, 0, 0]);

    const bottom = build();
    apply(bottom, [{ id: 'k', type: 'align', entities: ['a', 'b', 'c'], alignment: 'bottom' }]);
    for (const id of ['a', 'b', 'c']) {
      const rc = rectOf(bottom, id);
      expect(rc.y + rc.h, id).toBe(130);
    }
  });

  it('中央揃え (vertical-center) で横一列に並ぶ', () => {
    const r = build();
    apply(r, [{ id: 'k', type: 'align', entities: ['a', 'b', 'c'], alignment: 'vertical-center' }]);
    const centers = ['a', 'b', 'c'].map((id) => {
      const rc = rectOf(r, id);
      return rc.y + rc.h / 2;
    });
    expect(centers[0]).toBeCloseTo(centers[1]!);
    expect(centers[1]).toBeCloseTo(centers[2]!);
  });

  it('対象が1つでは何もしない', () => {
    const r = build();
    const { result } = apply(r, [{ id: 'k', type: 'align', entities: ['a'], alignment: 'left' }]);
    expect(result.applied).toBe(0);
    expect(rectOf(r, 'a').x).toBe(10);
  });

  it('strong align は既存の preferred position より優先される', () => {
    const r = root([
      node('a', { x: 10, y: 40, w: 40, h: 20 }),
      node('b', { x: 80, y: 120, w: 40, h: 20 }),
    ]);
    apply(r, [
      { id: 'gui-position-a', type: 'position', entities: ['a'], at: { x: 10, y: 40 }, strength: 'preferred' },
      { id: 'gui-position-b', type: 'position', entities: ['b'], at: { x: 80, y: 120 }, strength: 'preferred' },
      { id: 'gui-align-ab', type: 'align', entities: ['a', 'b'], alignment: 'top', strength: 'strong' },
    ]);
    expect(rectOf(r, 'a').y).toBe(40);
    expect(rectOf(r, 'b').y).toBe(40);
  });
});

describe('distribute (仕様書 §7.1)', () => {
  it('fixed 間隔で並べる', () => {
    const r = root([
      node('a', { x: 0, y: 0, w: 40, h: 20 }),
      node('b', { x: 200, y: 0, w: 40, h: 20 }),
      node('c', { x: 500, y: 0, w: 40, h: 20 }),
    ]);
    apply(r, [
      {
        id: 'k',
        type: 'distribute',
        entities: ['a', 'b', 'c'],
        axis: 'horizontal',
        spacing: { mode: 'fixed', value: 10, unit: 'pt' },
      },
    ]);

    expect(rectOf(r, 'a').x).toBe(0);
    expect(rectOf(r, 'b').x).toBe(50);
    expect(rectOf(r, 'c').x).toBe(100);
  });

  it('auto は両端を保って均等割りする', () => {
    const r = root([
      node('a', { x: 0, y: 0, w: 20, h: 20 }),
      node('b', { x: 30, y: 0, w: 20, h: 20 }),
      node('c', { x: 180, y: 0, w: 20, h: 20 }),
    ]);
    apply(r, [
      { id: 'k', type: 'distribute', entities: ['a', 'b', 'c'], axis: 'horizontal', spacing: { mode: 'auto' } },
    ]);

    // 両端は動かない
    expect(rectOf(r, 'a').x).toBe(0);
    expect(rectOf(r, 'c').x).toBe(180);
    // 間隔が等しい
    const gap1 = rectOf(r, 'b').x - (rectOf(r, 'a').x + 20);
    const gap2 = rectOf(r, 'c').x - (rectOf(r, 'b').x + 20);
    expect(gap1).toBeCloseTo(gap2);
  });

  it('縦方向にも並べられる', () => {
    const r = root([
      node('a', { x: 0, y: 0, w: 20, h: 20 }),
      node('b', { x: 0, y: 100, w: 20, h: 20 }),
    ]);
    apply(r, [
      {
        id: 'k',
        type: 'distribute',
        entities: ['a', 'b'],
        axis: 'vertical',
        spacing: { mode: 'fixed', value: 5, unit: 'pt' },
      },
    ]);
    expect(rectOf(r, 'b').y).toBe(25);
  });
});

describe('size / same-size (仕様書 §7.2)', () => {
  it('percent でサイズを変える', () => {
    const r = root([node('a', { x: 0, y: 0, w: 40, h: 20 })]);
    apply(r, [{ id: 'k', type: 'size', entities: ['a'], size: { mode: 'percent', scale: 150 } }]);
    expect(rectOf(r, 'a')).toMatchObject({ w: 60, h: 30 });
  });

  it('absolute + preserve は比率を保つ', () => {
    const r = root([node('a', { x: 0, y: 0, w: 40, h: 20 })]);
    apply(r, [
      {
        id: 'k',
        type: 'size',
        entities: ['a'],
        size: { mode: 'absolute', width: 80 },
        aspectRatio: { mode: 'preserve' },
      },
    ]);
    expect(rectOf(r, 'a')).toMatchObject({ w: 80, h: 40 });
  });

  it('absolute + ignore は縦横を独立に変える', () => {
    const r = root([node('a', { x: 0, y: 0, w: 40, h: 20 })]);
    apply(r, [
      {
        id: 'k',
        type: 'size',
        entities: ['a'],
        size: { mode: 'absolute', width: 80, height: 25 },
        aspectRatio: { mode: 'ignore' },
      },
    ]);
    expect(rectOf(r, 'a')).toMatchObject({ w: 80, h: 25 });
  });

  it('same-size は最大寸法へ揃える', () => {
    const r = root([
      node('a', { x: 0, y: 0, w: 40, h: 20 }),
      node('b', { x: 100, y: 0, w: 60, h: 50 }),
    ]);
    apply(r, [{ id: 'k', type: 'same-size', entities: ['a', 'b'] }]);
    expect(rectOf(r, 'a')).toMatchObject({ w: 60, h: 50 });
    expect(rectOf(r, 'b')).toMatchObject({ w: 60, h: 50 });
  });
});

describe('position / edge-distance / contain (仕様書 §7.1)', () => {
  it('position で絶対位置に固定する', () => {
    const r = root([node('a', { x: 0, y: 0, w: 40, h: 20 })]);
    apply(r, [{ id: 'k', type: 'position', entities: ['a'], at: { x: 300, y: 120 } }]);
    expect(rectOf(r, 'a')).toMatchObject({ x: 300, y: 120 });
  });

  it('edge-distance で親の端からの距離を固定する', () => {
    const r = root([node('a', { x: 0, y: 0, w: 40, h: 20 })], { x: 0, y: 0, w: 500, h: 400 });
    apply(r, [
      { id: 'k', type: 'edge-distance', entities: ['a'], edge: 'right', distance: { mode: 'fixed', value: 30 } },
    ]);
    const a = rectOf(r, 'a');
    expect(a.x + a.w).toBe(470);
  });

  it('contain で親の内側へ押し戻す', () => {
    const r = root([node('a', { x: 900, y: 0, w: 200, h: 20 })], { x: 0, y: 0, w: 500, h: 400 });
    apply(r, [{ id: 'k', type: 'contain', entities: ['a'], padding: { mode: 'fixed', value: 10 } }]);
    const a = rectOf(r, 'a');
    expect(a.x + a.w).toBeLessThanOrEqual(490);
  });
});

describe('grid / prefix-grid (仕様書 §7.1, §5.3)', () => {
  it('grid が格子状に並べる', () => {
    const nodes = ['a', 'b', 'c', 'd'].map((id) => node(id, { x: 0, y: 0, w: 20, h: 20 }));
    const r = root(nodes);
    apply(r, [
      { id: 'k', type: 'grid', entities: ['a', 'b', 'c', 'd'], columns: 2, columnSpacing: { mode: 'fixed', value: 10 }, rowSpacing: { mode: 'fixed', value: 10 } },
    ]);

    expect(rectOf(r, 'a')).toMatchObject({ x: 0, y: 0 });
    expect(rectOf(r, 'b')).toMatchObject({ x: 30, y: 0 });
    expect(rectOf(r, 'c')).toMatchObject({ x: 0, y: 30 });
    expect(rectOf(r, 'd')).toMatchObject({ x: 30, y: 30 });
  });

  it('prefix-grid が stage を縦、bit を横に置く', () => {
    const nodes = [
      { id: 'n0', stage: 0, bit: 0 },
      { id: 'n1', stage: 0, bit: 1 },
      { id: 'n2', stage: 1, bit: 1 },
    ].map((s) => {
      const n = node(s.id, { x: 0, y: 0, w: 20, h: 20 });
      n.symbol.properties = { stage: s.stage, bit: s.bit };
      return n;
    });
    const r = root(nodes);

    apply(r, [
      {
        id: 'k',
        type: 'prefix-grid',
        entities: ['n0', 'n1', 'n2'],
        width: 2,
        columnSpacing: { mode: 'fixed', value: 10 },
        rowSpacing: { mode: 'fixed', value: 10 },
      },
    ]);

    // bit 0 が右端に来る
    expect(rectOf(r, 'n0').x).toBeGreaterThan(rectOf(r, 'n1').x);
    // stage 1 が stage 0 より下
    expect(rectOf(r, 'n2').y).toBeGreaterThan(rectOf(r, 'n1').y);
    // 同じ bit は同じ列
    expect(rectOf(r, 'n2').x).toBe(rectOf(r, 'n1').x);
  });
});

describe('avoid-overlap と重なり検出 (仕様書 §7.3)', () => {
  it('重なった対を離す', () => {
    const r = root([
      node('a', { x: 0, y: 0, w: 50, h: 50 }),
      node('b', { x: 20, y: 0, w: 50, h: 50 }),
    ]);
    apply(r, [{ id: 'k', type: 'avoid-overlap', entities: ['a', 'b'] }]);

    const a = rectOf(r, 'a');
    const b = rectOf(r, 'b');
    const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    expect(overlapX).toBeLessThanOrEqual(0.01);
  });

  it('重なりを検出して警告するが、描画は止めない', () => {
    const r = root([
      node('a', { x: 0, y: 0, w: 50, h: 50 }),
      node('b', { x: 20, y: 20, w: 50, h: 50 }),
    ]);
    const issues = new IssueCollector();
    const overlaps = detectOverlaps(r, [], issues);

    expect(overlaps).toHaveLength(1);
    const issue = issues.all().find((i) => i.code === 'symbol-overlap')!;
    expect(issue.severity).toBe('warning');
    // 警告しつつ強制描画するのが仕様
    expect(issue.action).toBe('force-render');
  });

  it('Pair 単位の Waiver で個別に黙らせられる', () => {
    const r = root([
      node('a', { x: 0, y: 0, w: 50, h: 50 }),
      node('b', { x: 20, y: 20, w: 50, h: 50 }),
    ]);
    const issues = new IssueCollector();
    const overlaps = detectOverlaps(r, [{ a: 'a', b: 'b', reason: '意図的な重ね' }], issues);

    expect(overlaps).toHaveLength(0);
    expect(issues.has('symbol-overlap')).toBe(false);
  });

  it('Waiver は指定した対にだけ効く', () => {
    const r = root([
      node('a', { x: 0, y: 0, w: 50, h: 50 }),
      node('b', { x: 20, y: 20, w: 50, h: 50 }),
      node('c', { x: 25, y: 25, w: 50, h: 50 }),
    ]);
    const issues = new IssueCollector();
    const overlaps = detectOverlaps(r, [{ a: 'a', b: 'b', reason: 'ok' }], issues);
    // a-c と b-c は残る
    expect(overlaps).toHaveLength(2);
  });
});

describe('strength と有効・無効 (仕様書 §3.1, §7)', () => {
  it('強い制約を最後に適用し、弱い制約に上書きされない', () => {
    const r = root([
      node('a', { x: 0, y: 0, w: 20, h: 20 }),
      node('b', { x: 100, y: 0, w: 20, h: 20 }),
    ]);

    // 宣言順に関係なく、required が最終値を所有する。
    apply(r, [
      { id: 'weak', type: 'position', entities: ['b'], at: { x: 500 }, strength: 'weak' },
      { id: 'req', type: 'position', entities: ['b'], at: { x: 300 }, strength: 'required' },
    ]);

    expect(rectOf(r, 'b').x).toBe(300);
  });

  it('enabled: false の制約は適用しない', () => {
    const r = root([node('a', { x: 0, y: 0, w: 20, h: 20 })]);
    const { result } = apply(r, [
      { id: 'k', type: 'position', entities: ['a'], at: { x: 400 }, enabled: false },
    ]);
    expect(result.applied).toBe(0);
    expect(rectOf(r, 'a').x).toBe(0);
  });

  it('strength: disabled の制約は適用しない', () => {
    const r = root([node('a', { x: 0, y: 0, w: 20, h: 20 })]);
    apply(r, [{ id: 'k', type: 'position', entities: ['a'], at: { x: 400 }, strength: 'disabled' }]);
    expect(rectOf(r, 'a').x).toBe(0);
  });

  it('$delete された制約は適用しない', () => {
    const r = root([node('a', { x: 0, y: 0, w: 20, h: 20 })]);
    apply(r, [{ id: 'k', type: 'position', entities: ['a'], at: { x: 400 }, $delete: true }]);
    expect(rectOf(r, 'a').x).toBe(0);
  });

  it('対象が見つからない制約はそれだけ無視する (仕様書 §8)', () => {
    const r = root([node('a', { x: 0, y: 0, w: 20, h: 20 })]);
    const { issues, result } = apply(r, [
      { id: 'bad', type: 'position', entities: ['nope'], at: { x: 400 } },
      { id: 'good', type: 'position', entities: ['a'], at: { x: 50 } },
    ]);

    expect(result.skipped).toBe(1);
    expect(result.applied).toBe(1);
    expect(issues.has('constraint-no-targets')).toBe(true);
    // 他の制約は生きている
    expect(rectOf(r, 'a').x).toBe(50);
  });

  it('未知の制約 type はそれだけ無視する', () => {
    const r = root([node('a', { x: 0, y: 0, w: 20, h: 20 })]);
    const { result } = apply(r, [
      { id: 'x', type: 'nonexistent' as never, entities: ['a'] },
      { id: 'ok', type: 'position', entities: ['a'], at: { x: 70 } },
    ]);
    expect(result.applied).toBe(1);
    expect(rectOf(r, 'a').x).toBe(70);
  });
});

describe('selector によるスコープ指定 (仕様書 §7.2)', () => {
  it('symbolTypes で type 別に適用する', () => {
    const a = node('a', { x: 0, y: 0, w: 20, h: 20 }, 'ff');
    const b = node('b', { x: 0, y: 100, w: 20, h: 20 }, 'mux');
    const r = root([a, b]);

    apply(r, [
      { id: 'k', type: 'size', selector: { symbolTypes: ['ff'] }, size: { mode: 'percent', scale: 200 } },
    ]);

    expect(rectOf(r, 'a')).toMatchObject({ w: 40, h: 40 });
    expect(rectOf(r, 'b')).toMatchObject({ w: 20, h: 20 });
  });

  it('scope: instance で個別に適用する', () => {
    const r = root([
      node('a', { x: 0, y: 0, w: 20, h: 20 }),
      node('b', { x: 0, y: 100, w: 20, h: 20 }),
    ]);
    apply(r, [
      { id: 'k', type: 'position', selector: { scope: 'instance', target: 'b' }, at: { x: 250 } },
    ]);
    expect(rectOf(r, 'a').x).toBe(0);
    expect(rectOf(r, 'b').x).toBe(250);
  });

  it('scope: document は全ノードへ適用する', () => {
    const r = root([
      node('a', { x: 0, y: 0, w: 20, h: 20 }),
      node('b', { x: 0, y: 100, w: 20, h: 20 }),
    ]);
    apply(r, [
      { id: 'k', type: 'align', selector: { scope: 'document' }, alignment: 'left' },
    ]);
    expect(rectOf(r, 'a').x).toBe(rectOf(r, 'b').x);
  });
});
