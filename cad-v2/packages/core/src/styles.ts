import type { CadDocumentV1, StyleValuesDto, SymbolInstanceDto } from '@cad-v2/schema';

export const BUILT_IN_SYMBOL_STYLE: Required<StyleValuesDto> = Object.freeze({
  strokeColor: '#1f2937', fillColor: '#ffffff', textColor: '#111827', strokeWidth: 1.5, fontSize: 12, opacity: 1,
});

export function resolveSymbolStyle(document: CadDocumentV1, symbol: SymbolInstanceDto): Required<StyleValuesDto> {
  const typeStyle = document.styles.symbolTypes?.[symbol.symbolType];
  const override = symbol.styleOverrideId ? document.styles.overrides[symbol.styleOverrideId] : undefined;
  return { ...BUILT_IN_SYMBOL_STYLE, ...document.styles.global, ...typeStyle, ...override };
}
