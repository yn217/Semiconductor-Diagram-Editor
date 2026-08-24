import { describe, expect, it } from 'vitest';
import { createCorePhaseOneProbe } from '../../packages/core/src/index';

describe('CAD Core Node boundary', () => {
  it('loads and executes in the Vitest Node environment without DOM emulation', () => {
    expect(globalThis.window).toBeUndefined();
    expect(globalThis.document).toBeUndefined();
    expect(createCorePhaseOneProbe()).toEqual({
      phase: 1,
      runtime: 'node-compatible',
      persistentMutationOwner: 'application-command',
    });
  });
});

