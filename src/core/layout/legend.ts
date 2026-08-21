/**
 * Legend の自動生成 (仕様書 §5.3「legend は Connection Class から自動生成する」)。
 *
 * Connection Class = Net の role。図に実際に現れた role だけを拾い、
 * 線の色と対応付けて凡例にする。手で書く凡例と違い、図と食い違わない。
 */

import type { ModuleModel, SemanticModel } from '../model/semantic';
import { visibilityOf, type LayoutSettings } from './settings';

export interface LegendEntry {
  /** Connection Class (= Net の role)。 */
  role: string;
  label: string;
  color: string;
  /** その role の Net の数。 */
  count: number;
}

/** 描画側の CSS と対応させる。ここを変えたら app.css も揃える。 */
const ROLE_COLORS: Record<string, string> = {
  clock: '#2166bb',
  reset: '#c0392b',
  data: '#1f2937',
  enable: '#0f766e',
  select: '#7c3aed',
  'test-enable': '#a16207',
};

const ROLE_LABELS: Record<string, string> = {
  clock: 'Clock',
  reset: 'Reset',
  data: 'Data',
  enable: 'Enable',
  select: 'Select',
  'test-enable': 'Test Enable',
};

/**
 * 図に現れた Connection Class を集める。
 *
 * `signalVisibility` が hidden の role は線が描かれないので凡例からも外す
 * ——描かれていないものを凡例に載せると読み手を惑わせる。
 */
export function buildLegend(
  model: SemanticModel,
  settings: LayoutSettings,
  options: { modules?: readonly string[] } = {},
): LegendEntry[] {
  const counts = new Map<string, number>();

  const targets: ModuleModel[] = options.modules
    ? options.modules.map((m) => model.modules.get(m)).filter((m): m is ModuleModel => !!m)
    : [...model.modules.values()];

  for (const module of targets) {
    for (const net of module.nets) {
      if (!net.enabled) continue;
      const role = net.role ?? 'data';
      if (visibilityOf(settings, role) !== 'full') continue;
      counts.set(role, (counts.get(role) ?? 0) + 1);
    }
  }

  return [...counts.entries()]
    .map(([role, count]) => ({
      role,
      label: ROLE_LABELS[role] ?? role,
      color: ROLE_COLORS[role] ?? '#1f2937',
      count,
    }))
    // 件数の多い順。よく使われる線を上に置く
    .sort((a, b) => b.count - a.count || a.role.localeCompare(b.role));
}

/** Legend Symbol の properties へ流し込む形へ変換する。 */
export function legendProps(entries: readonly LegendEntry[]): Record<string, unknown> {
  return {
    label: 'Connection Class',
    entries: entries.map((e) => ({ label: `${e.label} (${e.count})`, color: e.color })),
  };
}
