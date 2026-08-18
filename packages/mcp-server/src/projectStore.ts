/**
 * MCP Server が使う Project レジストリ (骨格)。
 *
 * 仕様書 §17「MCP Server に回路操作ロジックを直接実装しない」に従い、
 * ここは Core (`src/core/document/load.ts` の `loadProject`) をそのまま呼ぶだけの
 * 薄い層にする。GUI (Vite app) と同じ Core を使うことが重要 (§10)。
 */

import { readFile, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadProject, type FileReader, type LoadedProject } from '../../../src/core/document/load';
import { createPortProvider } from '../../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../../src/core/symbols/style';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../../..');
const EXAMPLES_DIR = path.join(REPO_ROOT, 'examples');

export interface ProjectInfo {
  projectId: string;
  /** repo root からの相対パス。read の起点。 */
  projectPath: string;
}

/**
 * `examples/` 以下から project を探す (1階層のみ。将来 Sample Selector と共有する想定)。
 *
 * 2つの命名規約に両対応する:
 *   1. `examples/<dir>/project.json`          → projectId = `<dir>`
 *   2. `examples/<dir>/<name>.project.json`   → projectId = `<dir>/<name>`
 *
 * (2) は `examples/feature-showcase/*.project.json` のように1ディレクトリへ複数
 * project を平置きする命名。以前はこの規約を全く見ていなかったため、
 * feature-showcase の7サンプルが `list_projects`/`open_project` から一度も到達
 * できず、結果として `render_svg`/`render_png`/`get_element_map` MCP Tool も
 * 到達不能だった (exampleCoverage.test.ts の直接 `loadProject` 経由でしか
 * 検証されていなかった実際の Orphan。Phase 10 の全サンプル監査で発見)。
 */
export async function listProjects(): Promise<ProjectInfo[]> {
  const out: ProjectInfo[] = [];

  const rootProject = path.join(EXAMPLES_DIR, 'project.json');
  if (await exists(rootProject)) {
    out.push({ projectId: 'default', projectPath: 'examples/project.json' });
  }

  let entries: string[] = [];
  try {
    entries = await readdir(EXAMPLES_DIR);
  } catch {
    return out;
  }

  for (const entry of entries) {
    const dir = path.join(EXAMPLES_DIR, entry);
    const s = await stat(dir).catch(() => undefined);
    if (!s?.isDirectory()) continue;

    const projectFile = path.join(dir, 'project.json');
    if (await exists(projectFile)) {
      out.push({ projectId: entry, projectPath: `examples/${entry}/project.json` });
      continue;
    }

    let files: string[] = [];
    try {
      files = await readdir(dir);
    } catch {
      continue;
    }
    for (const file of files) {
      if (!file.endsWith('.project.json')) continue;
      const name = file.slice(0, -'.project.json'.length);
      out.push({ projectId: `${entry}/${name}`, projectPath: `examples/${entry}/${file}` });
    }
  }

  return out;
}

async function exists(p: string): Promise<boolean> {
  return stat(p)
    .then(() => true)
    .catch(() => false);
}

const nodeReader: FileReader = async (relPath: string) => {
  const abs = path.join(REPO_ROOT, relPath);
  return readFile(abs, 'utf-8');
};

export interface OpenedProject {
  info: ProjectInfo;
  loaded: LoadedProject;
  /** 内容のハッシュ。§11 の Revision の代わりに、まずは決定的なハッシュを使う。 */
  revision: string;
  /** 読み込みに関与した各ファイルの内容ハッシュ。changedFiles (指示 §6) の元データ。 */
  fileHashes: Record<string, string>;
}

/**
 * revision -> そのときの fileHashes のスナップショット。`getChangedFiles` (指示 §6) が
 * 「以前 open_project/check_for_changes で見た revision」と「今の内容」を比較して
 * added/modified/removed を出すために使う。サーバプロセス内メモリのみ・再起動で消える
 * (永続化やファイル監視までは要求されていない。poll ベースで十分としている指示のとおり)。
 * 無制限に増えないよう件数で cap する。
 */
const revisionSnapshots = new Map<string, Record<string, string>>();
const MAX_SNAPSHOTS = 200;

function rememberSnapshot(revision: string, fileHashes: Record<string, string>): void {
  if (revisionSnapshots.has(revision)) return;
  if (revisionSnapshots.size >= MAX_SNAPSHOTS) {
    const oldest = revisionSnapshots.keys().next().value;
    if (oldest !== undefined) revisionSnapshots.delete(oldest);
  }
  revisionSnapshots.set(revision, fileHashes);
}

/**
 * `openProject` は意図的にキャッシュしない。
 *
 * 以前はここに「初回だけ読み、以降は `invalidateProject` を明示的に呼ぶまで
 * キャッシュを返す」実装があった。これは Draft/Commit の内部フロー (`invalidateProject`
 * を自分で呼ぶ) では問題が出なかったが、GUI・別プロセス・テストコードなど
 * "MCP Server の外側" でファイルが変わったケースでは、`open_project`/`query_entities`
 * 等の Read 系 Tool がいつまでも古い revision・古い意味モデルを返し続けるという
 * 実バグを生んでいた (実 MCP Production Acceptance テストで顕在化して発見)。
 * 「Revision が実ファイル変更を反映していない」の典型例であり、キャッシュを
 * 増やすより毎回読み直す方が、この Server の実際の規模 (examples/ 配下の
 * 小さな JSON 数個) では圧倒的に安全。`invalidateProject` は互換のため残すが
 * 呼んでも呼ばなくても挙動は変わらない (no-op)。
 */
export async function openProject(projectId: string): Promise<OpenedProject | undefined> {
  const projects = await listProjects();
  const info = projects.find((p) => p.projectId === projectId);
  if (!info) return undefined;

  // Revision は「実際に読み込みへ関与した全ファイル」の内容ハッシュにする。project.json
  // 自体は circuit/drawing への参照を持つだけでほぼ変化しないため、project.json だけを
  // ハッシュしても circuit.json/user-overrides.json の変更を検出できない (実際にバグって
  // いた: 過去の実装はここを見落としており、Commit しても revision が変わらなかった)。
  // `loadProject` が呼ぶ `read()` を記録用ラッパーに差し替え、実際に読まれたパス×内容の
  // 組を集めてハッシュする。
  const reads = new Map<string, string>();
  const recordingReader: FileReader = async (p) => {
    const text = await nodeReader(p);
    reads.set(p, text);
    return text;
  };

  // portProvider が無いと `loadProject` は全 Symbol の Port を「未確定」として扱い、
  // endpoint-unknown-port/endpoint-unknown-instance の検査を丸ごとスキップしてしまう
  // (GUI (`src/ui/App.tsx`) は `createPortProvider()` を渡しているが、MCP Server は
  // 渡していなかった。get_problems が本来検出すべき Port 名の誤りを一切報告しない
  // 実バグだった。Phase 10 の feature-showcase 全サンプル監査で発覚)。
  const loaded = await loadProject(info.projectPath, recordingReader, {
    portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
  });
  const fileHashes: Record<string, string> = {};
  for (const [p, text] of reads) fileHashes[p] = sha256Of(text);
  const revision = revisionOfHashes(fileHashes);
  rememberSnapshot(revision, fileHashes);
  return { info, loaded, revision, fileHashes };
}

/**
 * `openProject` と同じだが、指定した overlay (repo-relative path → テキスト) にある
 * ファイルはディスクではなく overlay の内容を読む (Phase 12: Draft の Preview 状態を
 * commit せずにレンダリングするために使う — `render_draft_svg`/`render_draft_png`)。
 * revision は実際に読んだ内容 (overlay ならその内容、無ければディスク) から計算するので、
 * overlay で変えたファイルは自動的に別 revision になる。
 */
export async function openProjectWithOverlay(
  projectId: string,
  overlay: Readonly<Record<string, string>>,
): Promise<OpenedProject | undefined> {
  const projects = await listProjects();
  const info = projects.find((p) => p.projectId === projectId);
  if (!info) return undefined;

  const reads = new Map<string, string>();
  const overlayReader: FileReader = async (p) => {
    const text = Object.prototype.hasOwnProperty.call(overlay, p) ? overlay[p]! : await nodeReader(p);
    reads.set(p, text);
    return text;
  };

  const loaded = await loadProject(info.projectPath, overlayReader, {
    portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
  });
  const fileHashes: Record<string, string> = {};
  for (const [p, text] of reads) fileHashes[p] = sha256Of(text);
  const revision = revisionOfHashes(fileHashes);
  return { info, loaded, revision, fileHashes };
}

function sha256Of(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

const SPACE = String.fromCharCode(32);

/** 読み込みに関与した全ファイルのハッシュをパス順に連結して revision を作る (決定的)。 */
function revisionOfHashes(fileHashes: Record<string, string>): string {
  const hash = createHash('sha256');
  for (const p of Object.keys(fileHashes).sort()) {
    hash.update(p);
    hash.update(SPACE);
    hash.update(fileHashes[p]!);
    hash.update(SPACE);
  }
  return `sha256:${hash.digest('hex').slice(0, 16)}`;
}

/**
 * 互換のため残す no-op。`openProject` はもうキャッシュしないため、呼ぶ必要はない。
 * 既存の呼び出し箇所 (draftStore.ts 等) は残したままで安全に動く。
 */
export function invalidateProject(_projectId: string): void {
  // no-op (openProject は常に fresh に読む)
}

export interface ChangedFile {
  path: string;
  change: 'added' | 'modified' | 'removed';
}

/**
 * `oldRevision` 時点のファイル一覧・内容ハッシュ (このプロセスが以前 openProject で
 * 見て記憶していたもの) と、現在 fresh に読み直した内容を比較し、
 * added/modified/removed を返す。`oldRevision` を一度も見ていなければ
 * (サーバ再起動やプロセスを跨いだ場合など) 比較対象が無いので `changedFiles: []` を返す。
 */
export async function getChangedFiles(
  projectId: string,
  oldRevision: string,
): Promise<{ newRevision: string; changedFiles: ChangedFile[] } | undefined> {
  const oldHashes = revisionSnapshots.get(oldRevision);
  const fresh = await openProject(projectId);
  if (!fresh) return undefined;
  if (!oldHashes) return { newRevision: fresh.revision, changedFiles: [] };

  const paths = new Set([...Object.keys(oldHashes), ...Object.keys(fresh.fileHashes)]);
  const changedFiles: ChangedFile[] = [];
  for (const p of paths) {
    const before = oldHashes[p];
    const after = fresh.fileHashes[p];
    if (before === undefined && after !== undefined) changedFiles.push({ path: p, change: 'added' });
    else if (before !== undefined && after === undefined) changedFiles.push({ path: p, change: 'removed' });
    else if (before !== after) changedFiles.push({ path: p, change: 'modified' });
  }
  return { newRevision: fresh.revision, changedFiles };
}
