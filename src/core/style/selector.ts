/** Selector マッチングと、カスケード優先順位 tier の判定。 */

import { CASCADE_PRIORITY, type CascadeOrigin, type CompiledSelector, type StyleEntity } from './types';

export function matches(selector: CompiledSelector, entity: StyleEntity): boolean {
  if (selector.keyword && selector.keyword !== entity.kind) return false;

  for (const a of selector.attrs) {
    const actual = attrValue(entity, a.attr);
    if (a.op === '=') {
      if (actual !== a.value) return false;
    } else {
      // ~= : tag のスペース区切り部分一致
      if (!entity.tags?.includes(a.value)) return false;
    }
  }

  if (selector.id !== undefined && selector.id !== entity.id) return false;

  if (selector.pseudo) {
    switch (selector.pseudo.name) {
      case 'selected':
        if (!entity.selected) return false;
        break;
      case 'hover':
        if (!entity.hover) return false;
        break;
      case 'problem':
        if (entity.problem !== selector.pseudo.arg) return false;
        break;
      case 'detail-level':
        if (String(entity.detailLevel ?? '') !== (selector.pseudo.arg ?? '')) return false;
        break;
    }
  }

  return true;
}

function attrValue(entity: StyleEntity, attr: string): string | undefined {
  switch (attr) {
    case 'type':
      return entity.type;
    case 'variant':
      return entity.variant;
    case 'role':
      return entity.role;
    case 'module-name':
      return entity.moduleName;
    case 'instance-path':
      return entity.instancePath;
    default:
      return undefined;
  }
}

/** Selector の中で最も強い部分に基づく Cascade の tier (指示書 §5.4)。 */
export function selectorOrigin(selector: CompiledSelector): CascadeOrigin {
  if (selector.id !== undefined) return 'stableId';

  let best: CascadeOrigin = 'global';
  let bestRank: number = CASCADE_PRIORITY.global;
  for (const a of selector.attrs) {
    const origin = attrOrigin(a.attr);
    if (CASCADE_PRIORITY[origin] > bestRank) {
      best = origin;
      bestRank = CASCADE_PRIORITY[origin];
    }
  }
  return best;
}

function attrOrigin(attr: string): CascadeOrigin {
  switch (attr) {
    case 'type':
      return 'type';
    case 'variant':
      return 'variant';
    case 'module-name':
      return 'moduleName';
    case 'tag':
      return 'tag';
    case 'instance-path':
      return 'instancePath';
    default:
      return 'global';
  }
}
