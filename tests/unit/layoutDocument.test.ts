import { describe, expect, it } from 'vitest';
import {
  compileLayoutConstraints,
  layoutJunctionPositions,
  layoutModulePresentation,
  layoutNetWaypoints,
  layoutNetLabels,
  layoutPortPlacements,
  type LayoutJson,
} from '../../src/core/layout/layoutDocument';
import { applyLayoutNetWaypoints } from '../../src/core/layout/constraints';

describe('layoutDocument: layout.json → ConstraintJson[]', () => {
  it('layout.jsonのModule Port placementをDrawing anchorへ変換する', () => {
    expect(layoutPortPlacements({ portPlacements: { 'child.IN': { x: 32, y: 64 } } })).toEqual({
      'child.IN': { x: 32, y: 64 },
    });
  });

  it('layout.jsonのNetラベルをDrawing labelへ変換する', () => {
    expect(layoutNetLabels({ netLabels: [{ id: 'l1', netId: 'data', anchor: { x: 4, y: 8 } }] })).toEqual([
      { id: 'l1', netId: 'data', anchor: { x: 4, y: 8 } },
    ]);
  });

  const layout: LayoutJson = {
    format: 'semiconductor-layout',
    version: '2.0',
    id: 'demo',
    modules: {
      'soc-u-core': { position: { x: 320, y: 120 }, size: { width: 480, height: 360 }, presentation: 'expanded' },
    },
    symbols: {
      'ff-001': { position: { x: 620, y: 250 }, size: { width: 76, height: 86 } },
    },
    junctions: {
      'j-carry': { position: { x: 640, y: 324 } },
    },
    nets: {
      'core-q': { routeMode: 'manual-with-auto-endpoints', waypoints: [{ x: 700, y: 290 }, { x: 760, y: 290 }] },
    },
  };

  it('module/symbol の position/size を required・最高 priority の ConstraintJson へ変換する', () => {
    const constraints = compileLayoutConstraints(layout);
    expect(constraints).toHaveLength(4);
    for (const c of constraints) {
      expect(c.strength).toBe('required');
      expect((c.priority as number) > 0).toBe(true);
    }
    const modulePos = constraints.find((c) => c.id === 'layout-module-position-soc-u-core')!;
    expect(modulePos.type).toBe('position');
    expect(modulePos.entities).toEqual(['soc-u-core']);
    expect(modulePos['at']).toEqual({ x: 320, y: 120 });

    const symbolSize = constraints.find((c) => c.id === 'layout-symbol-size-ff-001')!;
    expect(symbolSize.type).toBe('size');
    expect(symbolSize['size']).toEqual({ mode: 'absolute', width: 76, height: 86 });
  });

  it('module presentation を取り出す', () => {
    expect(layoutModulePresentation(layout)).toEqual({ 'soc-u-core': 'expanded' });
  });

  it('net waypoints を取り出す', () => {
    const map = layoutNetWaypoints(layout);
    expect(map.get('core-q')).toEqual([{ x: 700, y: 290 }, { x: 760, y: 290 }]);
  });

  it('junction 手動位置を取り出す (適用は既知の制限として未実装)', () => {
    const map = layoutJunctionPositions(layout);
    expect(map.get('j-carry')).toEqual({ x: 640, y: 324 });
  });

  it('applyLayoutNetWaypoints が Semantic Model の該当 Net だけへ反映する', () => {
    const modules = new Map([
      [
        'cpu_core',
        {
          nets: [
            { name: 'core-q' },
            { name: 'other-net', waypoints: [{ x: 1, y: 1 }] },
          ],
        },
      ],
    ]);
    applyLayoutNetWaypoints(modules, layoutNetWaypoints(layout));
    expect(modules.get('cpu_core')!.nets[0]!.waypoints).toEqual([{ x: 700, y: 290 }, { x: 760, y: 290 }]);
    expect(modules.get('cpu_core')!.nets[1]!.waypoints).toEqual([{ x: 1, y: 1 }]);
  });

  it('空の layout.json では何も生成しない', () => {
    expect(compileLayoutConstraints({})).toEqual([]);
    expect(layoutModulePresentation({})).toEqual({});
    expect(layoutNetWaypoints({}).size).toBe(0);
  });
});
