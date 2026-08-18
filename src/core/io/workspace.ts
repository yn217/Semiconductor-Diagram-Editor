/**
 * ProjectWorkspace 抽象 (Phase 11 §11.A)。
 *
 * `showDirectoryPicker()` (Browser) と `node:fs` (MCP) を GUI コードから直接叩かせない
 * ための境界。App.tsx や documentStore.ts はこのインタフェースだけを見て、
 * 「今 Chromium の File System Access API を使っているか、Node の fs を使っているか」
 * を意識しない。実装は `browserWorkspace.ts` (Browser) /
 * `packages/mcp-server/src/nodeWorkspace.ts` (Node) に分離する。
 *
 * GUI 専用の保存ロジックと MCP 専用の保存ロジックを別々に持たせないことが Phase 11 の
 * 前提 (ユーザー指示 11.A)。Mutation (`styleMutation.ts`) はどちらの環境でも同じ関数を
 * 呼び、この Workspace は「その結果のテキストをどこに読み書きするか」だけを担う。
 */

/** Workspace 内のファイル1つの revision 計算に使う sha256 (hex, 64桁)。Web Crypto はブラウザ/Node 両方にある。 */
export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

const SPACE = ' ';

/**
 * 「読み込みに関与した全ファイルの内容ハッシュをパス順に連結してハッシュする」という
 * MCP `projectStore.ts` の `revisionOfHashes` と同じ決定的アルゴリズム。GUI と MCP で
 * revision の作り方が違うと、同じファイル一式を見ても異なる revision が出てしまい
 * 11.F の「外部変更検出」比較が意味を持たなくなる。
 */
export async function revisionOfTexts(entries: readonly { path: string; text: string }[]): Promise<string> {
  const sorted = [...entries].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const parts: string[] = [];
  for (const e of sorted) {
    parts.push(e.path, await sha256Hex(e.text));
  }
  const whole = await sha256Hex(parts.join(SPACE));
  return `sha256:${whole.slice(0, 16)}`;
}

export interface WorkspaceFile {
  path: string;
  content: string;
}

/**
 * Project directory への読み書き。GUI (Browser) / MCP (Node) はこれの実装を differ するだけで、
 * 上位のロジック (documentStore.ts の overlay 管理、11.F の revision 比較) は共通。
 */
export interface ProjectWorkspace {
  /** ユーザーに見せる名前 (ディレクトリ名)。 */
  readonly name: string;
  readText(path: string): Promise<string>;
  writeText(path: string, content: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  /** ディレクトリ配下の全ファイルパス (相対、`/` 区切り)。 */
  listFiles(): Promise<string[]>;
  /**
   * 指定パス群を今ディスクから読み直し、決定的な revision を返す。MCP の
   * `openProject` が「実際に loadProject が読んだファイル集合」から revision を作るのと
   * 同じ発想で、呼び出し側 (documentStore.ts) が `loadProject` に実際読ませたパスを渡す。
   */
  getRevision(paths: readonly string[]): Promise<string>;
  /** 複数ファイルをまとめて書く。atomic ではない (11.E) — 順に書き込むだけ。 */
  writeMany(files: readonly WorkspaceFile[]): Promise<void>;
}

/**
 * 書き込み失敗が「権限が無い/失われた」由来かどうかを判定する (11.G)。
 * Browser (File System Access API) は `DOMException('NotAllowedError')`、
 * Node (`fs`) は `EACCES`/`EPERM` で権限エラーを表す。ここで isomorphic に判定し、
 * `saveToDirectory()` が permission-denied を write-failed と区別して報告できるようにする
 * ("IndexedDB へ黙ってフォールバックして成功扱いにしない" ための前提)。
 */
export function isPermissionError(e: unknown): boolean {
  if (typeof DOMException !== 'undefined' && e instanceof DOMException && e.name === 'NotAllowedError') return true;
  const code = (e as { code?: string; name?: string } | undefined)?.code;
  if (code === 'EACCES' || code === 'EPERM') return true;
  return (e as { name?: string } | undefined)?.name === 'NotAllowedError';
}

/** `getRevision` の既定実装。`readText` だけあれば作れるので、個別 Workspace 実装から共有する。 */
export async function computeRevision(
  readText: (path: string) => Promise<string>,
  paths: readonly string[],
): Promise<string> {
  const entries = await Promise.all(
    paths.map(async (path) => ({ path, text: await readText(path).catch(() => '') })),
  );
  return revisionOfTexts(entries);
}
