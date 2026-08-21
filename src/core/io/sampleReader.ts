/**
 * 同梱 examples/ をバンドルへ取り込み、メモリ上の FileReader として供給する。
 *
 * 開発サーバなら生ファイルを配信すれば済むが、本番ビルドでも同じサンプルを
 * 開けるようにしておきたい。`?raw` で取り込むことで両方で同じ経路を通る。
 *
 * JSONとdiagram.cssを含む複数サンプルを、examples/から再帰的に取り込む
 * (指示A フェーズ7 Sample Selector)。ファイル名だけへ正規化すると
 * `examples/project.json` と `examples/06-best-effort-errors/project.json` が
 * 衝突するため、`examples/` からの相対パスをそのままキーにする。
 */

import type { FileReader } from '../document/load';

const RAW_JSON = import.meta.glob('../../../examples/**/*.json', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/*
 * CSSはSSS Parserへ文字列として渡すため、JSONとはglobを分けて`?raw`を明示する。
 */
const RAW_CSS = import.meta.glob('../../../examples/**/*.css', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const RAW: Record<string, string> = { ...RAW_JSON, ...RAW_CSS };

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
  description: string;
  features: readonly string[];
  hasCss: boolean;
  featured: boolean;
}

interface SampleMeta {
  label: string;
  description: string;
  features: readonly string[];
  featured?: boolean;
}

/** 機能確認用サンプルは、画面だけで確認対象が分かるようメタデータを明示する。 */
const SAMPLE_META: Record<string, SampleMeta> = {
  default: {
    label: '標準サンプル (soc_top)',
    description: '基本的な階層回路と標準描画を確認する。',
    features: ['基本表示', '階層', 'CDC'],
  },
  'best-effort-errors': {
    label: 'Best Effort Error サンプル',
    description: '不正データを含む場合の継続描画とProblems表示を確認する。',
    features: ['Best Effort', 'Problems'],
  },
  'feature-samples/style-cascade': {
    label: 'CSSカスケードとテーマ',
    description: '型、tag、Stable IDごとのCSS優先順位と配色を確認する。',
    features: ['CSS Cascade', 'Tag Selector', 'Stable ID'],
    featured: true,
  },
  'feature-samples/routing-junctions': {
    label: '配線とJunction',
    description: 'fan-out、直交配線、手動Waypoint、Junctionを確認する。',
    features: ['Routing', 'Fan-out', 'Junction'],
    featured: true,
  },
  'feature-samples/hierarchy': {
    label: '階層とModule表示',
    description: '3段の展開Module、階層移動、Focus、Module用CSSを確認する。',
    features: ['Hierarchy', 'Expanded', 'Focus'],
    featured: true,
  },
  'feature-samples/icg-modes': {
    label: 'ICG 3表示モード',
    description: 'compact、standard、detailedの情報量とCSS上書きを比較する。',
    features: ['ICG', 'Display Mode', 'Instance CSS'],
    featured: true,
  },
  'feature-showcase/register-logic-demo': {
    label: 'Register / Logic Datapath',
    description: '3段のRegister、共有CLK、AND/NAND/ORによる8bitデータパスを確認する。',
    features: ['Datapath', 'Register', 'Bus Width', 'Shared Clock'],
    featured: true,
  },
  'feature-showcase/ripple-carry-addsub-demo': {
    label: 'Ripple Carry Adder / Subtractor',
    description: '4bit代表スライス、XOR、Full Adder、M共有線、Carry chainを確認する。',
    features: ['Arithmetic', 'Bit Slice', 'Rotation', 'Carry Chain'],
    featured: true,
  },
};

function makeEntry(id: string, projectPath: string): SampleEntry {
  const meta = SAMPLE_META[id];
  const projectText = FILES.get(projectPath);
  let hasCss = false;
  if (projectText) {
    try {
      const project = JSON.parse(projectText) as { stylesheets?: unknown };
      hasCss = Array.isArray(project.stylesheets) && project.stylesheets.some((v) => typeof v === 'string' && v.endsWith('.css'));
    } catch {
      // JSON自体のエラーはloadProjectとProblemsへ任せ、一覧は表示し続ける。
    }
  }
  return {
    id,
    label: meta?.label ?? id.replace(/[/-]/g, ' '),
    projectPath,
    description: meta?.description ?? '収録済みの回路JSONを読み込んで表示を確認する。',
    features: meta?.features ?? ['JSON'],
    hasCss,
    featured: meta?.featured === true,
  };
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
  const out: SampleEntry[] = [makeEntry('default', SAMPLE_PROJECT_PATH)];
  const seen = new Set([SAMPLE_PROJECT_PATH]);

  for (const key of [...FILES.keys()].sort()) {
    if (seen.has(key)) continue;
    // `_` 始まりのディレクトリは MCP Write のテスト専用 fixture (`_mcp-draft-test` 等)。
    // 人間が Sample Selector から選ぶものではないので除外する。
    const nested = /^examples\/([^/_][^/]*)\/project\.json$/.exec(key);
    if (nested) {
      seen.add(key);
      out.push(makeEntry(nested[1]!, key));
      continue;
    }
    const flat = /^examples\/([^/_][^/]*)\/(.+)\.project\.json$/.exec(key);
    if (flat) {
      const id = `${flat[1]}/${flat[2]}`;
      seen.add(key);
      out.push(makeEntry(id, key));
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
