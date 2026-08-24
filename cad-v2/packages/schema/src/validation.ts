import { assertStableEntityId } from './stable-id';
import type { CadDocumentV1 } from './types';

export class SchemaValidationError extends Error {
  public constructor(public readonly path: string, message: string) {
    super(`${path}: ${message}`);
    this.name = 'SchemaValidationError';
  }
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new SchemaValidationError(path, 'must be an object');
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, path: string, allowEmpty = true): asserts value is string {
  if (typeof value !== 'string' || (!allowEmpty && value.length === 0)) {
    throw new SchemaValidationError(path, allowEmpty ? 'must be a string' : 'must be a non-empty string');
  }
}

function finite(value: unknown, path: string, positive = false): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || (positive && value <= 0)) {
    throw new SchemaValidationError(path, positive ? 'must be a positive finite number' : 'must be a finite number');
  }
}

function stableId(value: unknown, path: string): asserts value is string {
  try { assertStableEntityId(value, path); }
  catch { throw new SchemaValidationError(path, 'must be a stable entity ID'); }
}

function point(value: unknown, path: string): void {
  const item = record(value, path);
  finite(item.x, `${path}.x`);
  finite(item.y, `${path}.y`);
}

function size(value: unknown, path: string): void {
  const item = record(value, path);
  finite(item.width, `${path}.width`, true);
  finite(item.height, `${path}.height`, true);
}

function stableIdArray(value: unknown, path: string): void {
  if (!Array.isArray(value)) throw new SchemaValidationError(path, 'must be an array');
  const seen = new Set<string>();
  value.forEach((id, index) => {
    stableId(id, `${path}[${index}]`);
    if (seen.has(id)) throw new SchemaValidationError(path, `contains duplicate ID ${id}`);
    seen.add(id);
  });
}

function collection(value: unknown, path: string, validate: (entity: Record<string, unknown>, path: string) => void): void {
  for (const [key, raw] of Object.entries(record(value, path))) {
    stableId(key, `${path} key`);
    const entity = record(raw, `${path}.${key}`);
    stableId(entity.id, `${path}.${key}.id`);
    if (entity.id !== key) throw new SchemaValidationError(`${path}.${key}.id`, 'must match its collection key');
    validate(entity, `${path}.${key}`);
  }
}

function optionalStyleId(entity: Record<string, unknown>, path: string): void {
  if (entity.styleOverrideId !== undefined) stableId(entity.styleOverrideId, `${path}.styleOverrideId`);
}

function validateModule(raw: Record<string, unknown>, path: string): void {
  text(raw.name, `${path}.name`, false);
  const frame = record(raw.frame, `${path}.frame`);
  point(frame.position, `${path}.frame.position`);
  size(frame.size, `${path}.frame.size`);

  collection(raw.ports, `${path}.ports`, (port, portPath) => {
    text(port.name, `${portPath}.name`);
    if (!['input', 'output', 'inout'].includes(String(port.direction))) throw new SchemaValidationError(`${portPath}.direction`, 'is invalid');
    if (!Number.isInteger(port.width) || Number(port.width) < 1) throw new SchemaValidationError(`${portPath}.width`, 'must be a positive integer');
    const owner = record(port.owner, `${portPath}.owner`);
    if (owner.kind !== 'module' && owner.kind !== 'symbol') throw new SchemaValidationError(`${portPath}.owner.kind`, 'is invalid');
    stableId(owner.id, `${portPath}.owner.id`);
    point(port.position, `${portPath}.position`);
    if (!['left', 'right', 'top', 'bottom'].includes(String(port.side))) throw new SchemaValidationError(`${portPath}.side`, 'is invalid');
  });
  collection(raw.symbols, `${path}.symbols`, (symbol, symbolPath) => {
    text(symbol.name, `${symbolPath}.name`);
    text(symbol.symbolType, `${symbolPath}.symbolType`, false);
    point(symbol.position, `${symbolPath}.position`);
    size(symbol.size, `${symbolPath}.size`);
    if (![0, 90, 180, 270].includes(Number(symbol.rotation))) throw new SchemaValidationError(`${symbolPath}.rotation`, 'is invalid');
    stableIdArray(symbol.portIds, `${symbolPath}.portIds`);
    optionalStyleId(symbol, symbolPath);
  });
  collection(raw.instances, `${path}.instances`, (instance, instancePath) => {
    text(instance.name, `${instancePath}.name`);
    stableId(instance.moduleId, `${instancePath}.moduleId`);
    point(instance.position, `${instancePath}.position`);
    size(instance.size, `${instancePath}.size`);
    if (![0, 90, 180, 270].includes(Number(instance.rotation))) throw new SchemaValidationError(`${instancePath}.rotation`, 'is invalid');
    optionalStyleId(instance, instancePath);
  });
  collection(raw.junctions, `${path}.junctions`, (junction, junctionPath) => point(junction.position, `${junctionPath}.position`));
  collection(raw.nets, `${path}.nets`, (net, netPath) => {
    text(net.name, `${netPath}.name`);
    stableIdArray(net.portIds, `${netPath}.portIds`);
    stableIdArray(net.junctionIds, `${netPath}.junctionIds`);
    optionalStyleId(net, netPath);
  });
  collection(raw.constraints, `${path}.constraints`, (constraint, constraintPath) => {
    text(constraint.kind, `${constraintPath}.kind`, false);
    stableIdArray(constraint.entityIds, `${constraintPath}.entityIds`);
    record(constraint.parameters, `${constraintPath}.parameters`);
  });
  collection(raw.annotations, `${path}.annotations`, (annotation, annotationPath) => {
    if (!['text', 'note', 'callout'].includes(String(annotation.kind))) throw new SchemaValidationError(`${annotationPath}.kind`, 'is invalid');
    text(annotation.text, `${annotationPath}.text`);
    point(annotation.position, `${annotationPath}.position`);
    if (annotation.targetEntityId !== undefined) stableId(annotation.targetEntityId, `${annotationPath}.targetEntityId`);
    optionalStyleId(annotation, annotationPath);
  });
}

export function assertCadDocumentV1(value: unknown): asserts value is CadDocumentV1 {
  const document = record(value, '$');
  if (document.formatVersion !== 1) throw new SchemaValidationError('$.formatVersion', 'must equal 1');
  stableId(document.id, '$.id');
  text(document.name, '$.name', false);
  stableId(document.topModuleId, '$.topModuleId');
  collection(document.modules, '$.modules', validateModule);
  const styles = record(document.styles, '$.styles');
  collection(styles.overrides, '$.styles.overrides', (style, stylePath) => {
    for (const field of ['strokeWidth', 'fontSize', 'opacity'] as const) {
      if (style[field] !== undefined) finite(style[field], `${stylePath}.${field}`);
    }
  });
  record(document.metadata, '$.metadata');
}
