import type { CadDocumentV1, EntityId, ModuleDto } from '@cad-v2/schema';

export type CoreValidationCode =
  | 'TOP_MODULE_NOT_FOUND' | 'DUPLICATE_ENTITY_ID' | 'MODULE_REFERENCE_NOT_FOUND'
  | 'RECURSIVE_MODULE_INSTANTIATION' | 'PORT_OWNER_NOT_FOUND' | 'PORT_OWNER_MISMATCH'
  | 'PORT_REFERENCE_NOT_FOUND' | 'JUNCTION_REFERENCE_NOT_FOUND' | 'STYLE_OVERRIDE_NOT_FOUND'
  | 'TARGET_ENTITY_NOT_FOUND' | 'CONSTRAINT_ENTITY_NOT_FOUND';

export interface CoreValidationIssue {
  readonly code: CoreValidationCode;
  readonly path: string;
  readonly message: string;
  readonly entityIds: readonly EntityId[];
}

export class CoreValidationError extends Error {
  public constructor(public readonly issues: readonly CoreValidationIssue[]) {
    super(`CAD document has ${issues.length} semantic validation issue(s).`);
    this.name = 'CoreValidationError';
  }
}

function issue(code: CoreValidationCode, path: string, message: string, ...entityIds: EntityId[]): CoreValidationIssue {
  return { code, path, message, entityIds };
}

function localEntityIds(module: ModuleDto): Set<EntityId> {
  return new Set([
    module.id,
    ...Object.keys(module.ports), ...Object.keys(module.symbols), ...Object.keys(module.instances),
    ...Object.keys(module.junctions), ...Object.keys(module.nets), ...Object.keys(module.constraints),
    ...Object.keys(module.annotations),
  ]);
}

function findRecursiveModules(document: CadDocumentV1): CoreValidationIssue[] {
  const issues: CoreValidationIssue[] = [];
  const visiting = new Set<EntityId>();
  const visited = new Set<EntityId>();

  function visit(moduleId: EntityId, path: readonly EntityId[]): void {
    if (visiting.has(moduleId)) {
      issues.push(issue('RECURSIVE_MODULE_INSTANTIATION', `$.modules.${moduleId}.instances`, `Recursive module graph: ${[...path, moduleId].join(' -> ')}`, ...path, moduleId));
      return;
    }
    if (visited.has(moduleId)) return;
    const module = document.modules[moduleId];
    if (!module) return;
    visiting.add(moduleId);
    for (const instance of Object.values(module.instances)) visit(instance.moduleId, [...path, moduleId]);
    visiting.delete(moduleId);
    visited.add(moduleId);
  }

  for (const moduleId of Object.keys(document.modules)) visit(moduleId, []);
  return issues;
}

export function validateCadDocument(document: CadDocumentV1): readonly CoreValidationIssue[] {
  const issues: CoreValidationIssue[] = [];
  if (!document.modules[document.topModuleId]) {
    issues.push(issue('TOP_MODULE_NOT_FOUND', '$.topModuleId', 'Top module does not exist.', document.topModuleId));
  }

  const firstPathById = new Map<EntityId, string>([[document.id, '$.id']]);
  const register = (id: EntityId, path: string): void => {
    const first = firstPathById.get(id);
    if (first) issues.push(issue('DUPLICATE_ENTITY_ID', path, `ID already used at ${first}.`, id));
    else firstPathById.set(id, path);
  };
  for (const [styleId] of Object.entries(document.styles.overrides)) register(styleId, `$.styles.overrides.${styleId}`);

  for (const [moduleId, module] of Object.entries(document.modules)) {
    const modulePath = `$.modules.${moduleId}`;
    register(module.id, `${modulePath}.id`);
    const collections = [module.ports, module.symbols, module.instances, module.junctions, module.nets, module.constraints, module.annotations];
    for (const collection of collections) {
      for (const entity of Object.values(collection)) register(entity.id, `${modulePath}.*.${entity.id}`);
    }
    const locals = localEntityIds(module);
    const requireStyle = (styleId: EntityId | undefined, path: string, ownerId: EntityId): void => {
      if (styleId && !document.styles.overrides[styleId]) issues.push(issue('STYLE_OVERRIDE_NOT_FOUND', path, 'Style override does not exist.', ownerId, styleId));
    };

    for (const port of Object.values(module.ports)) {
      if (port.owner.kind === 'module' && port.owner.id !== module.id) {
        issues.push(issue('PORT_OWNER_MISMATCH', `${modulePath}.ports.${port.id}.owner`, 'Module port owner must be its containing module.', port.id, port.owner.id));
      }
      if (port.owner.kind === 'symbol') {
        const owner = module.symbols[port.owner.id];
        if (!owner) issues.push(issue('PORT_OWNER_NOT_FOUND', `${modulePath}.ports.${port.id}.owner`, 'Symbol port owner does not exist.', port.id, port.owner.id));
        else if (!owner.portIds.includes(port.id)) issues.push(issue('PORT_OWNER_MISMATCH', `${modulePath}.ports.${port.id}.owner`, 'Owning symbol does not list the port.', port.id, owner.id));
      }
    }
    for (const symbol of Object.values(module.symbols)) {
      requireStyle(symbol.styleOverrideId, `${modulePath}.symbols.${symbol.id}.styleOverrideId`, symbol.id);
      for (const portId of symbol.portIds) {
        const port = module.ports[portId];
        if (!port) issues.push(issue('PORT_REFERENCE_NOT_FOUND', `${modulePath}.symbols.${symbol.id}.portIds`, 'Symbol port does not exist.', symbol.id, portId));
        else if (port.owner.kind !== 'symbol' || port.owner.id !== symbol.id) issues.push(issue('PORT_OWNER_MISMATCH', `${modulePath}.symbols.${symbol.id}.portIds`, 'Port owner does not match symbol.', symbol.id, portId));
      }
    }
    for (const instance of Object.values(module.instances)) {
      if (!document.modules[instance.moduleId]) issues.push(issue('MODULE_REFERENCE_NOT_FOUND', `${modulePath}.instances.${instance.id}.moduleId`, 'Module definition does not exist.', instance.id, instance.moduleId));
      requireStyle(instance.styleOverrideId, `${modulePath}.instances.${instance.id}.styleOverrideId`, instance.id);
    }
    for (const net of Object.values(module.nets)) {
      for (const portId of net.portIds) if (!module.ports[portId]) issues.push(issue('PORT_REFERENCE_NOT_FOUND', `${modulePath}.nets.${net.id}.portIds`, 'Net port does not exist in this module.', net.id, portId));
      for (const junctionId of net.junctionIds) if (!module.junctions[junctionId]) issues.push(issue('JUNCTION_REFERENCE_NOT_FOUND', `${modulePath}.nets.${net.id}.junctionIds`, 'Net junction does not exist in this module.', net.id, junctionId));
      requireStyle(net.styleOverrideId, `${modulePath}.nets.${net.id}.styleOverrideId`, net.id);
    }
    for (const annotation of Object.values(module.annotations)) {
      if (annotation.targetEntityId && !locals.has(annotation.targetEntityId)) issues.push(issue('TARGET_ENTITY_NOT_FOUND', `${modulePath}.annotations.${annotation.id}.targetEntityId`, 'Annotation target does not exist in this module.', annotation.id, annotation.targetEntityId));
      requireStyle(annotation.styleOverrideId, `${modulePath}.annotations.${annotation.id}.styleOverrideId`, annotation.id);
    }
    for (const constraint of Object.values(module.constraints)) {
      for (const entityId of constraint.entityIds) if (!locals.has(entityId)) issues.push(issue('CONSTRAINT_ENTITY_NOT_FOUND', `${modulePath}.constraints.${constraint.id}.entityIds`, 'Constraint entity does not exist in this module.', constraint.id, entityId));
    }
  }
  issues.push(...findRecursiveModules(document));
  return issues;
}

export function assertValidCadDocument(document: CadDocumentV1): void {
  const issues = validateCadDocument(document);
  if (issues.length > 0) throw new CoreValidationError(issues);
}

