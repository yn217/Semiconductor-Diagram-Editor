import type { DrawingLayerJson } from '../model/types';

export type LayerChange = { objectId: string; layerId?: string };
export type LayerPolicyResult = { allowed: true } | { allowed: false; reason: 'LAYER_LOCKED' | 'LAYER_HIDDEN' | 'UNKNOWN_LAYER'; layerId?: string; affectedObjects: string[] };

/**
 * An edit is atomic: if any affected object belongs to a locked/unknown layer,
 * the entire operation is rejected. No partial mutation is permitted.
 */
export function checkAtomicLayerChange(layers: readonly DrawingLayerJson[], changes: readonly LayerChange[]): LayerPolicyResult {
  const byId = new Map(layers.map((layer) => [layer.id, layer]));
  const affectedObjects = changes.map((change) => change.objectId);
  for (const change of changes) {
    if (!change.layerId) continue;
    const layer = byId.get(change.layerId);
    if (!layer) return { allowed: false, reason: 'UNKNOWN_LAYER', layerId: change.layerId, affectedObjects };
    if (layer.locked || hasLockedParent(layer, byId)) return { allowed: false, reason: 'LAYER_LOCKED', layerId: change.layerId, affectedObjects };
    if (layer.visible === false || hasHiddenParent(layer, byId)) return { allowed: false, reason: 'LAYER_HIDDEN', layerId: change.layerId, affectedObjects };
  }
  return { allowed: true };
}

function hasLockedParent(layer: DrawingLayerJson, byId: ReadonlyMap<string, DrawingLayerJson>): boolean {
  let parent = layer.parentId ? byId.get(layer.parentId) : undefined;
  const seen = new Set<string>();
  while (parent && !seen.has(parent.id)) {
    if (parent.locked) return true;
    seen.add(parent.id);
    parent = parent.parentId ? byId.get(parent.parentId) : undefined;
  }
  return false;
}

function hasHiddenParent(layer: DrawingLayerJson, byId: ReadonlyMap<string, DrawingLayerJson>): boolean {
  let parent = layer.parentId ? byId.get(layer.parentId) : undefined;
  const seen = new Set<string>();
  while (parent && !seen.has(parent.id)) {
    if (parent.visible === false) return true;
    seen.add(parent.id);
    parent = parent.parentId ? byId.get(parent.parentId) : undefined;
  }
  return false;
}
