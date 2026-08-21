import type { BusCompositionJson } from './types';

export interface BusCompositionDiagnostic {
  code: 'range-overlap' | 'range-out-of-bounds' | 'width-mismatch' | 'incomplete-range';
  compositionId: string;
  message: string;
  source?: string;
}

/** Validate explicit concat/split mappings without inferring anything from geometry. */
export function validateBusComposition(composition: BusCompositionJson): BusCompositionDiagnostic[] {
  const diagnostics: BusCompositionDiagnostic[] = [];
  const occupied = new Set<number>();
  for (const mapping of composition.mappings) {
    const low = Math.min(mapping.msb, mapping.lsb);
    const high = Math.max(mapping.msb, mapping.lsb);
    const mappedWidth = high - low + 1;
    if (low < 0 || high >= composition.destinationWidth) {
      diagnostics.push({ code: 'range-out-of-bounds', compositionId: composition.id, source: mapping.source, message: `${mapping.source} の範囲 [${mapping.msb}:${mapping.lsb}] は ${composition.destinationWidth} bit の範囲外です。` });
    }
    if (mappedWidth !== mapping.sourceWidth) {
      diagnostics.push({ code: 'width-mismatch', compositionId: composition.id, source: mapping.source, message: `${mapping.source} は ${mapping.sourceWidth} bit ですが、マッピング範囲は ${mappedWidth} bit です。` });
    }
    for (let bit = low; bit <= high; bit += 1) {
      if (occupied.has(bit)) diagnostics.push({ code: 'range-overlap', compositionId: composition.id, source: mapping.source, message: `destination bit ${bit} が複数のMappingで重複しています。` });
      occupied.add(bit);
    }
  }
  if (composition.requireComplete) {
    for (let bit = 0; bit < composition.destinationWidth; bit += 1) {
      if (!occupied.has(bit)) diagnostics.push({ code: 'incomplete-range', compositionId: composition.id, message: `destination bit ${bit} が未割り当てです。` });
    }
  }
  return diagnostics;
}
