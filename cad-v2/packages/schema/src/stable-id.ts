import type { EntityId } from './types';

const STABLE_ID_PATTERN = /^[a-z][a-z0-9]*(?:_[a-z0-9][a-z0-9-]*)+$/;

export function isStableEntityId(value: unknown): value is EntityId {
  return typeof value === 'string' && STABLE_ID_PATTERN.test(value);
}

export function assertStableEntityId(value: unknown, path = 'id'): asserts value is EntityId {
  if (!isStableEntityId(value)) throw new TypeError(`${path} must be a stable ID such as "sym_123".`);
}

export function createStableEntityId(prefix: string, uniquePart: string): EntityId {
  const value = `${prefix.trim().toLowerCase()}_${uniquePart.trim().toLowerCase()}`;
  assertStableEntityId(value);
  return value;
}
