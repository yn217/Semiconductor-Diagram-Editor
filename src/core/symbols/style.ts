/**
 * DrawingJson から SymbolStyle を解決する。
 *
 * 内蔵既定値 (builtinDefaults) が全キーを埋めている前提だが、
 * 手書きの drawing-defaults.json が一部しか書いていない場合にも耐えるよう、
 * ここでも最終的な既定値を持つ。
 */

import type { DrawingJson, Size } from '../model/types';
import type { SymbolStyle } from './types';

const DEFAULT_STROKE = '#1f2937';

export const DEFAULT_SYMBOL_STYLE: SymbolStyle = {
  stroke: DEFAULT_STROKE,
  strokeWidth: 1.6,
  fontFamily: 'Arial, Helvetica, sans-serif',
  fills: {
    default: '#ffffff',
    sequential: '#dcf5dc',
    logic: '#ffe2b8',
    memory: '#dceeff',
    cdc: '#e8f4ff',
    mux: '#e8ddff',
    cloud: '#fff4a8',
    placeholder: '#ffe3e3',
  },
  // 既定では全 category が共通の DEFAULT_STROKE (fills と違い、stroke は元々
  // 単一値だったため、上書きが無ければ今までどおり全 type 共通のまま)
  strokes: {
    default: DEFAULT_STROKE,
    sequential: DEFAULT_STROKE,
    logic: DEFAULT_STROKE,
    memory: DEFAULT_STROKE,
    cdc: DEFAULT_STROKE,
    mux: DEFAULT_STROKE,
    cloud: DEFAULT_STROKE,
    placeholder: DEFAULT_STROKE,
  },
  strokeWidths: {
    default: 1.6,
    sequential: 1.6,
    logic: 1.6,
    memory: 1.6,
    cdc: 1.6,
    mux: 1.6,
    cloud: 1.6,
    placeholder: 1.6,
  },
  logicStandard: 'ieee-distinctive',
  internalLabel: { show: true, min: 7, max: 12 },
  gate: { w: 56, h: 48 },
  ff: { w: 64, h: 72 },
  // 仕様書 §6.2: 縦長の細型台形 32×128
  mux: { w: 32, h: 128 },
  memory: { w: 96, h: 96 },
  portPitch: 20,
};

export function resolveSymbolStyle(drawing: DrawingJson | undefined): SymbolStyle {
  const s = drawing?.symbols as Record<string, unknown> | undefined;
  const d = DEFAULT_SYMBOL_STYLE;
  if (!s) return d;

  const label = drawing?.logicGates?.internalLabel;
  const fills = (s['fills'] as Partial<SymbolStyle['fills']> | undefined) ?? {};
  const strokeFallback = pickString(s['stroke'], d.stroke);
  const strokeWidthFallback = pickNumber(s['strokeWidth'], d.strokeWidth);
  // strokes[category]/strokeWidths[category] の既定値は「上書きが無ければ document
  // 全体の stroke/strokeWidth と同じ」—— fills のような category ごとの初期値の違いは
  // 無い (元々 stroke/strokeWidth は単一値だったため)
  const strokesDefaults: SymbolStyle['strokes'] = {
    default: strokeFallback,
    sequential: strokeFallback,
    logic: strokeFallback,
    memory: strokeFallback,
    cdc: strokeFallback,
    mux: strokeFallback,
    cloud: strokeFallback,
    placeholder: strokeFallback,
  };
  const strokeWidthsDefaults: SymbolStyle['strokeWidths'] = {
    default: strokeWidthFallback,
    sequential: strokeWidthFallback,
    logic: strokeWidthFallback,
    memory: strokeWidthFallback,
    cdc: strokeWidthFallback,
    mux: strokeWidthFallback,
    cloud: strokeWidthFallback,
    placeholder: strokeWidthFallback,
  };
  const strokes = (s['strokes'] as Partial<SymbolStyle['strokes']> | undefined) ?? {};
  const strokeWidths = (s['strokeWidths'] as Partial<SymbolStyle['strokeWidths']> | undefined) ?? {};

  return {
    stroke: strokeFallback,
    strokeWidth: strokeWidthFallback,
    fontFamily: pickString(s['fontFamily'], d.fontFamily),
    fills: { ...d.fills, ...fills },
    strokes: { ...strokesDefaults, ...strokes },
    strokeWidths: { ...strokeWidthsDefaults, ...strokeWidths },
    logicStandard:
      s['logicStandard'] === 'ieee-rectangular' ? 'ieee-rectangular' : d.logicStandard,
    internalLabel: {
      show: label?.show !== false,
      min: pickNumber(label?.fontSize?.minimum, pickNumber(s['fontSize'], d.internalLabel.min)),
      max: pickNumber(label?.fontSize?.maximum, pickNumber(s['fontSize'], d.internalLabel.max)),
    },
    gate: pickSize(s['gate'], d.gate),
    ff: pickSize(s['ff'], d.ff),
    mux: pickSize(s['mux'], d.mux),
    memory: pickSize(s['memory'], d.memory),
    portPitch: pickNumber(s['portPitch'], d.portPitch),
  };
}

function pickNumber(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback;
}

function pickString(v: unknown, fallback: string): string {
  return typeof v === 'string' && v !== '' ? v : fallback;
}

/** `{ width, height }` と `{ w, h }` の両表記を受ける。JSON 側は width/height で書く。 */
function pickSize(v: unknown, fallback: Size): Size {
  if (typeof v !== 'object' || v === null) return fallback;
  const o = v as Record<string, unknown>;
  return {
    w: pickNumber(o['width'] ?? o['w'], fallback.w),
    h: pickNumber(o['height'] ?? o['h'], fallback.h),
  };
}
