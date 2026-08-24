import type { CadDocumentV1, EntityId, ModuleDto, ModuleInstanceDto } from '@cad-v2/schema';

export interface ResolvedHierarchyPath {
  readonly instancePath: readonly EntityId[];
  readonly instances: readonly ModuleInstanceDto[];
  readonly module: ModuleDto;
}

export class HierarchyPathError extends Error {
  public constructor(public readonly instancePath: readonly EntityId[], message: string) {
    super(message);
    this.name = 'HierarchyPathError';
  }
}

export function resolveInstancePath(document: CadDocumentV1, instancePath: readonly EntityId[]): ResolvedHierarchyPath {
  const topModule = document.modules[document.topModuleId];
  if (!topModule) throw new HierarchyPathError(instancePath, `Top module ${document.topModuleId} does not exist.`);
  let currentModule: ModuleDto = topModule;
  const instances: ModuleInstanceDto[] = [];
  for (const instanceId of instancePath) {
    const instance: ModuleInstanceDto | undefined = currentModule.instances[instanceId];
    if (!instance) throw new HierarchyPathError(instancePath, `Instance ${instanceId} does not exist in module ${currentModule.id}.`);
    const child: ModuleDto | undefined = document.modules[instance.moduleId];
    if (!child) throw new HierarchyPathError(instancePath, `Module ${instance.moduleId} does not exist.`);
    instances.push(instance);
    currentModule = child;
  }
  return { instancePath: [...instancePath], instances, module: currentModule };
}

export function parentInstancePath(instancePath: readonly EntityId[]): readonly EntityId[] | undefined {
  return instancePath.length === 0 ? undefined : instancePath.slice(0, -1);
}
