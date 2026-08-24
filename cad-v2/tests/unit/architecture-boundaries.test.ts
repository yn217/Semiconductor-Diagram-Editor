import { describe, expect, it } from 'vitest';
import { allowedTargets, validateSpecifier } from '../../scripts/boundary-rules.mjs';

describe('architecture boundary rules', () => {
  it('rejects React, Pixi and Node dependencies from Core', () => {
    expect(validateSpecifier('core', 'react')).toHaveLength(1);
    expect(validateSpecifier('core', 'pixi.js')).toHaveLength(1);
    expect(validateSpecifier('core', 'node:fs')).toHaveLength(1);
  });

  it('rejects reverse package edges', () => {
    expect(validateSpecifier('core', '@cad-v2/ui')).toMatchObject([
      { code: 'FORBIDDEN_PACKAGE_EDGE', owner: 'core', target: 'ui' },
    ]);
    expect(validateSpecifier('renderer-pixi', '@cad-v2/application')).toHaveLength(1);
  });

  it('applies the same rules to dependency manifest names', () => {
    expect(validateSpecifier('core', '@cad-v2/ui')).toHaveLength(1);
    expect(validateSpecifier('ui', '@cad-v2/application')).toEqual([]);
  });

  it('permits only declared forward edges and local imports', () => {
    expect(validateSpecifier('application', '@cad-v2/core')).toEqual([]);
    expect(validateSpecifier('web', '@cad-v2/ui')).toEqual([]);
    expect(validateSpecifier('core', './document')).toEqual([]);
    expect(allowedTargets('core')).toEqual(['geometry', 'schema']);
  });
});
