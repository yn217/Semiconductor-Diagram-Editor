import type { GuideJson, Rect } from '../core/model/types';

export const GUIDE_SNAP_SCREEN_PX = 6;

export function addGuide(guides: readonly GuideJson[], orientation: GuideJson['orientation'], position: number): GuideJson[] {
  const prefix = orientation === 'vertical' ? 'guide-v-' : 'guide-h-';
  let index = 1;
  while (guides.some((guide) => guide.id === `${prefix}${index}`)) index += 1;
  return [...guides, { id: `${prefix}${index}`, orientation, position }];
}

export function moveGuide(guides: readonly GuideJson[], id: string, position: number): GuideJson[] {
  return guides.map((guide) => guide.id === id ? { ...guide, position } : guide);
}

export function removeGuide(guides: readonly GuideJson[], id: string): GuideJson[] {
  return guides.filter((guide) => guide.id !== id);
}

export function snapRectToGuides(
  rect: Rect,
  dx: number,
  dy: number,
  guides: readonly GuideJson[],
  tolerance: number,
): { dx: number; dy: number; x?: number; y?: number } {
  const xs = [rect.x + dx, rect.x + dx + rect.w / 2, rect.x + dx + rect.w];
  const ys = [rect.y + dy, rect.y + dy + rect.h / 2, rect.y + dy + rect.h];
  let bestX: { delta: number; position: number } | undefined;
  let bestY: { delta: number; position: number } | undefined;
  for (const guide of guides) {
    if (guide.orientation === 'vertical') {
      for (const x of xs) {
        const delta = guide.position - x;
        if (Math.abs(delta) <= tolerance && (!bestX || Math.abs(delta) < Math.abs(bestX.delta))) bestX = { delta, position: guide.position };
      }
    } else {
      for (const y of ys) {
        const delta = guide.position - y;
        if (Math.abs(delta) <= tolerance && (!bestY || Math.abs(delta) < Math.abs(bestY.delta))) bestY = { delta, position: guide.position };
      }
    }
  }
  return { dx: dx + (bestX?.delta ?? 0), dy: dy + (bestY?.delta ?? 0), x: bestX?.position, y: bestY?.position };
}
