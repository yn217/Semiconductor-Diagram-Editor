import { describe, expect, it } from 'vitest';
import { validateBusComposition } from '../../src/core/model/busComposition';

describe('explicit bus composition mappings', () => {
  it('accepts a complete four-slice 32-bit concat', () => {
    const diagnostics = validateBusComposition({
      id: 'init-val', kind: 'concat', destination: 'Init_val', destinationWidth: 32, requireComplete: true,
      mappings: [0, 1, 2, 3].map((index) => ({ source: `q${index}`, sourceWidth: 8, msb: index * 8 + 7, lsb: index * 8 })),
    });
    expect(diagnostics).toEqual([]);
  });

  it('diagnoses overlap, bounds and width errors', () => {
    const diagnostics = validateBusComposition({
      id: 'bad', kind: 'concat', destination: 'Y', destinationWidth: 8,
      mappings: [
        { source: 'a', sourceWidth: 4, msb: 3, lsb: 0 },
        { source: 'b', sourceWidth: 2, msb: 4, lsb: 2 },
        { source: 'c', sourceWidth: 4, msb: 10, lsb: 7 },
      ],
    });
    expect(diagnostics.map((item) => item.code)).toEqual(expect.arrayContaining(['range-overlap', 'range-out-of-bounds', 'width-mismatch']));
  });
});
