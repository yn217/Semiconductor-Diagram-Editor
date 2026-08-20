import { describe, expect, it } from 'vitest';
import { addGuide, moveGuide, removeGuide, snapRectToGuides } from '../../src/interaction/guides';
import { resolveLayoutSettings } from '../../src/core/layout/settings';

describe('persistent guides and independent grids', () => {
  it('複数の水平・垂直ガイドを追加でき、削除は定義だけを消す', () => {
    let guides = addGuide([], 'vertical', 320);
    guides = addGuide(guides, 'vertical', 640);
    guides = addGuide(guides, 'horizontal', 240);
    expect(guides).toHaveLength(3);
    expect(removeGuide(guides, 'guide-v-1')).toHaveLength(2);
    expect(moveGuide(guides, 'guide-h-1', 250).find((guide) => guide.id === 'guide-h-1')?.position).toBe(250);
  });

  it('Guide Snapは選択矩形の左/中央/右、上/中央/下を候補にし、Gridより優先できる', () => {
    const result = snapRectToGuides(
      { x: 90, y: 190, w: 20, h: 20 },
      0,
      0,
      [{ id: 'v', orientation: 'vertical', position: 103 }, { id: 'h', orientation: 'horizontal', position: 200 }],
      6,
    );
    expect(result.x).toBe(103);
    expect(result.dx).toBe(3);
    expect(result.y).toBe(200);
    expect(result.dy).toBe(0);
  });

  it('表示グリッドを隠しても配置SnapとRouting Gridは独立して残る', () => {
    const settings = resolveLayoutSettings({
      canvas: { grid: 20, placementGrid: 10, routingGrid: 5, snap: true },
      view: { showGrid: false, snapToGrid: true },
    });
    expect(settings.view.showGrid).toBe(false);
    expect(settings.view.snapToGrid).toBe(true);
    expect(settings.grid).toBe(20);
    expect(settings.placementGrid).toBe(10);
    expect(settings.routingGrid).toBe(5);
  });
});
