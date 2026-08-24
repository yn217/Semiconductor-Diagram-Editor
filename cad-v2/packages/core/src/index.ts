export interface CorePhaseOneProbe {
  readonly phase: 1;
  readonly runtime: 'node-compatible';
  readonly persistentMutationOwner: 'application-command';
}

export function createCorePhaseOneProbe(): CorePhaseOneProbe {
  return Object.freeze({ phase: 1, runtime: 'node-compatible', persistentMutationOwner: 'application-command' });
}

