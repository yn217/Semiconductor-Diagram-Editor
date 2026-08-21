import type { CircuitJson, DrawingJson, DrawingStructuredBlockJson, DrawingStructuredCellJson } from '../core/model/types';

type DrawingMutator = (current: DrawingJson) => DrawingJson;

function updateBlock(drawing: DrawingJson, blockId: string, update: (block: DrawingStructuredBlockJson) => DrawingStructuredBlockJson): DrawingJson {
  const block = drawing.structuredBlocks?.find((candidate) => candidate.id === blockId);
  if (!block) return drawing;
  return { ...drawing, structuredBlocks: (drawing.structuredBlocks ?? []).map((candidate) => candidate.id === blockId ? update(candidate) : candidate) };
}

export function updateStructuredCellMutator(blockId: string, row: number, column: number, patch: Partial<DrawingStructuredCellJson>): DrawingMutator {
  return (drawing) => updateBlock(drawing, blockId, (block) => {
    const cells = [...block.cells];
    const index = cells.findIndex((cell) => cell.row === row && cell.column === column);
    if (index < 0) cells.push({ row, column, ...patch });
    else cells[index] = { ...cells[index]!, ...patch };
    return { ...block, cells };
  });
}

export function addStructuredRowMutator(blockId: string, at?: number): DrawingMutator {
  return (drawing) => updateBlock(drawing, blockId, (block) => {
    const row = Math.max(0, Math.min(block.rows, Math.floor(at ?? block.rows)));
    const cells = block.cells.map((cell) => cell.row >= row ? { ...cell, row: cell.row + 1 } : cell);
    return { ...block, rows: block.rows + 1, cells, rowHeights: block.rowHeights ? [...block.rowHeights.slice(0, row), 1, ...block.rowHeights.slice(row)] : undefined };
  });
}

export function addStructuredColumnMutator(blockId: string, at?: number): DrawingMutator {
  return (drawing) => updateBlock(drawing, blockId, (block) => {
    const column = Math.max(0, Math.min(block.columns, Math.floor(at ?? block.columns)));
    const cells = block.cells.map((cell) => cell.column >= column ? { ...cell, column: cell.column + 1 } : cell);
    return { ...block, columns: block.columns + 1, cells, columnWidths: block.columnWidths ? [...block.columnWidths.slice(0, column), 1, ...block.columnWidths.slice(column)] : undefined };
  });
}

export function removeStructuredRowMutator(blockId: string, row: number): DrawingMutator {
  return (drawing) => updateBlock(drawing, blockId, (block) => {
    if (block.rows <= 1 || row < 0 || row >= block.rows) return block;
    const cells = block.cells.filter((cell) => cell.row !== row).map((cell) => cell.row > row ? { ...cell, row: cell.row - 1 } : cell);
    return { ...block, rows: block.rows - 1, cells, rowHeights: block.rowHeights?.filter((_, index) => index !== row) };
  });
}

export function removeStructuredColumnMutator(blockId: string, column: number): DrawingMutator {
  return (drawing) => updateBlock(drawing, blockId, (block) => {
    if (block.columns <= 1 || column < 0 || column >= block.columns) return block;
    const cells = block.cells.filter((cell) => cell.column !== column).map((cell) => cell.column > column ? { ...cell, column: cell.column - 1 } : cell);
    return { ...block, columns: block.columns - 1, cells, columnWidths: block.columnWidths?.filter((_, index) => index !== column) };
  });
}

export function renameStructuredCellMutator(blockId: string, row: number, column: number, text: string): DrawingMutator {
  return updateStructuredCellMutator(blockId, row, column, { text });
}

// Kept as a type-level guard for callers that accidentally pass a Circuit mutator.
export type StructuredBlockCircuitBoundary = CircuitJson;
