/**
 * 同梱 examples/ をバンドルへ取り込み、メモリ上の FileReader として供給する。
 *
 * 開発サーバなら生ファイルを配信すれば済むが、本番ビルドでも同じサンプルを
 * 開けるようにしておきたい。`?raw` で取り込むことで両方で同じ経路を通る。
 *
 * 複数サンプルを examples/ のサブディレクトリで分けられるよう再帰的に取り込む
 * (指示A フェーズ7 Sample Selector)。ファイル名だけへ正規化すると
 * `examples/project.json` と `examples/06-best-effort-errors/project.json` が
 * 衝突するため、`examples/` からの相対パスをそのままキーにする。
 */

import type { FileReader } from '../document/load';

const RAW = import.meta.glob('../../../examples/**/*.json', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** import.meta.glob のキー (`../../../examples/x/y.json`) を `examples/x/y.json` へ正規化する。 */
const FILES: ReadonlyMap<string, string> = new Map(
  Object.entries(RAW).map(([k, v]) => {
    const idx = k.indexOf('examples/');
    return [idx >= 0 ? k.slice(idx) : k, v];
  }),
);

export const SAMPLE_PROJECT_PATH = 'examples/project.json';

export interface SampleEntry {
  id: string;
  label: string;
  projectPath: string;
}

/** 手で付けた読みやすいラベル (無ければ id から自動生成する)。 */
const CURATED_LABELS: Record<string, string> = {
  default: '標準サンプル (soc_top)',
  'best-effort-errors': 'Best Effort Error サンプル',
};

function labelFor(id: string): string {
  return CURATED_LABELS[id] ?? id.replace(/[/-]/g, ' ');
}

/**
 * `examples/` 以下から project を自動検出する。1階層のみ、2つの命名規約に両対応する:
 *   1. `examples/<dir>/project.json`        → id = `<dir>`
 *   2. `examples/<dir>/<name>.project.json` → id = `<dir>/<name>`
 *
 * 以前は `SAMPLES` を手書きの固定配列にしていたため、`examples/feature-showcase/`
 * の7サンプルは `FILES` (バンドルには含まれている) に存在するのに Sample Selector の
 * 選択肢には一度も出てこなかった (`packages/mcp-server/src/projectStore.ts` の
 * `listProjects()` と全く同じ Orphan が GUI 側にも独立に存在していた。Phase 10 の
 * 全サンプル監査で発見)。手書きの列挙をやめ、`FILES` (glob) から機械的に一覧する。
 */
function discoverSamples(): SampleEntry[] {
  const out: SampleEntry[] = [{ id: 'default', label: labelFor('default'), projectPath: SAMPLE_PROJECT_PATH }];
  const seen = new Set([SAMPLE_PROJECT_PATH]);

  for (const key of [...FILES.keys()].sort()) {
    if (seen.has(key)) continue;
    // `_` 始まりのディレクトリは MCP Write のテスト専用 fixture (`_mcp-draft-test` 等)。
    // 人間が Sample Selector から選ぶものではないので除外する。
    const nested = /^examples\/([^/_][^/]*)\/project\.json$/.exec(key);
    if (nested) {
      seen.add(key);
      out.push({ id: nested[1]!, label: labelFor(nested[1]!), projectPath: key });
      continue;
    }
    const flat = /^examples\/([^/_][^/]*)\/(.+)\.project\.json$/.exec(key);
    if (flat) {
      const id = `${flat[1]}/${flat[2]}`;
      seen.add(key);
      out.push({ id, label: labelFor(id), projectPath: key });
    }
  }
  return out;
}

export const SAMPLES: readonly SampleEntry[] = discoverSamples();

export const sampleReader: FileReader = async (path) => {
  const text = FILES.get(path);
  if (text === undefined) {
    throw new Error(`サンプルに ${path} が含まれていない (収録: ${[...FILES.keys()].join(', ')})`);
  }
  return text;
};
