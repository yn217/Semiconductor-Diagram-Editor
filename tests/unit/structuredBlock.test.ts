import { describe, expect, it } from 'vitest';
import { addStructuredColumnMutator, addStructuredRowMutator, removeStructuredRowMutator, renameStructuredCellMutator } from '../../src/interaction/structuredBlock';
import type { DrawingJson } from '../../src/core/model/types';

const drawing = (): DrawingJson => ({ structuredBlocks: [{ id: 'table', geometry: { x: 0, y: 0, width: 100, height: 80 }, rows: 2, columns: 2, cells: [{ row: 0, column: 0, text: 'A' }, { row: 1, column: 1, text: 'B' }], rowHeights: [2, 3], columnWidths: [4, 5] }] });

describe('structured block mutators', () => {
  it('adds rows/columns and shifts existing cells deterministically', () => {
    const result = addStructuredColumnMutator('table', 1)(addStructuredRowMutator('table', 1)(drawing()));
    const block = result.structuredBlocks![0]!;
    expect(block.rows).toBe(3); expect(block.columns).toBe(3);
    expect(block.cells).toEqual([{ row: 0, column: 0, text: 'A' }, { row: 2, column: 2, text: 'B' }]);
    expect(block.rowHeights).toEqual([2, 1, 3]); expect(block.columnWidths).toEqual([4, 1, 5]);
  });

  it('renames cells and protects the last row from removal', () => {
    const renamed = renameStructuredCellMutator('table', 0, 0, 'Header')(drawing());
    expect(renamed.structuredBlocks![0]!.cells[0]!.text).toBe('Header');
    const removed = removeStructuredRowMutator('table', 0)(renamed);
    expect(removed.structuredBlocks![0]!.rows).toBe(1);
    expect(removeStructuredRowMutator('table', 0)(removed)).toEqual(removed);
  });
});
