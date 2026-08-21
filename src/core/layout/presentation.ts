/**
 * Module 表示モードと Detail Level (仕様書 §5.1, §5.2)。
 *
 * 表示モード:
 *   collapsed      … 箱として描く
 *   expanded       … 枠を描いて中身を展開する
 *   expanded-depth … depth で指定した段数まで展開する
 *   inline         … 枠を描かず中身だけを親へ溶かし込む
 *   blackbox       … 中身を持たない箱として描く。実装非公開を示す
 *
 * Detail Level は「その図にどこまで出すか」で、同一 Module が
 * 複数 Diagram を持てる根拠になる (§5.2)。
 */

import type { DetailLevel, ModulePresentationMode, SymbolType } from '../model/types';
import type { SymbolModel } from '../model/semantic';

export const DETAIL_LEVELS: DetailLevel[] = ['concept', 'architecture', 'rtl', 'gate'];

/** concept が最も粗く、gate が最も細かい。 */
export function detailRank(level: DetailLevel): number {
  const i = DETAIL_LEVELS.indexOf(level);
  return i === -1 ? DETAIL_LEVELS.indexOf('rtl') : i;
}

/**
 * Symbol type ごとの「これ以上細かい図でしか出さない」下限。
 *
 * 例えばゲート単体は concept 図には出さない。逆に Module や Region は
 * どの粒度でも出す。ここが Detail Level の実体。
 */
const MINIMUM_LEVEL: Partial<Record<SymbolType, DetailLevel>> = {
  module: 'concept',
  region: 'concept',
  legend: 'concept',
  bus: 'concept',
  'symbol-array': 'concept',
  'generated-circuit': 'architecture',
  memory: 'architecture',
  cdc: 'architecture',
  io: 'architecture',
  ff: 'rtl',
  mux: 'rtl',
  clock: 'rtl',
  junction: 'rtl',
  logic: 'gate',
};

/**
 * その Detail Level でこの Symbol を描くか。
 *
 * Symbol 側が `presentation.detailLevel` を明示していればそれを下限として使う。
 * Logic Cloud は「省略した組合せ論理」を表すものなので、ゲートより粗い
 * architecture でも出す (§6.9)。
 */
export function visibleAtDetail(symbol: SymbolModel, level: DetailLevel): boolean {
  const explicit = symbol.presentation.detailLevel as DetailLevel | undefined;
  if (explicit) return detailRank(level) >= detailRank(explicit);

  // Logic Cloud は詳細を隠すための表現なので、粗い図でこそ意味がある
  if (symbol.type === 'logic' && isCloud(symbol)) {
    return detailRank(level) >= detailRank('architecture');
  }

  const min = MINIMUM_LEVEL[symbol.type] ?? 'rtl';
  return detailRank(level) >= detailRank(min);
}

function isCloud(symbol: SymbolModel): boolean {
  return symbol.variant === 'cloud' || symbol.variant === 'logic-cloud' || symbol.variant === undefined;
}

export interface PresentationDecision {
  mode: ModulePresentationMode;
  /** 中身を展開するか。 */
  expand: boolean;
  /** 枠を描くか。inline は描かない。 */
  drawFrame: boolean;
}

/**
 * Module Instance をどう描くか決める。
 *
 * `expanded-depth` は「あと何段まで開くか」なので、現在の深さと
 * 指定値を突き合わせる。深さを使い切ったら collapsed に倒す。
 */
export function decidePresentation(
  mode: ModulePresentationMode,
  currentDepth: number,
  options: { depth?: number; maxDepth: number },
): PresentationDecision {
  switch (mode) {
    case 'expanded':
      return {
        mode,
        expand: currentDepth <= options.maxDepth,
        drawFrame: true,
      };

    case 'expanded-depth': {
      // depth は「この Instance を起点に何段開くか」
      const budget = options.depth ?? 1;
      return {
        mode,
        expand: budget > 0 && currentDepth <= options.maxDepth,
        drawFrame: true,
      };
    }

    case 'inline':
      // 枠を描かずに中身だけを出す。階層は保つが視覚的には溶かす
      return { mode, expand: currentDepth <= options.maxDepth, drawFrame: false };

    case 'blackbox':
      // 実装非公開。中身があっても開かない
      return { mode, expand: false, drawFrame: true };

    case 'collapsed':
    default:
      return { mode: 'collapsed', expand: false, drawFrame: true };
  }
}

/** expanded-depth の残り段数。子へ渡すときに1減らす。 */
export function remainingDepth(
  mode: ModulePresentationMode,
  current: number | undefined,
  symbolDepth: number | undefined,
): number | undefined {
  if (mode === 'expanded-depth') {
    const budget = symbolDepth ?? current ?? 1;
    return Math.max(0, budget - 1);
  }
  // expanded / inline は段数制限を持たない
  return current === undefined ? undefined : Math.max(0, current - 1);
}
