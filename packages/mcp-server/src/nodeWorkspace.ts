/**
 * Node 側 `ProjectWorkspace` 実装 (Phase 11 §11.A)。`projectStore.ts` の `nodeReader` と
 * 同じ read/write を `ProjectWorkspace` インタフェースに揃える。
 *
 * 今すぐ `projectStore.ts`/`draftStore.ts` をこちらへ全面移行する必要はない
 * (ユーザー指示: 「MCP側を今すぐ全面リファクタする必要はありません」) — ここでは
 * まず GUI (`browserWorkspace.ts`) と同じ `ProjectWorkspace` インタフェースを Node 側でも
 * 実際に満たせることを証明し、将来 draftStore.ts の書き込み経路をここへ委譲できる
 * 状態を作る (Deferred: MCP 側の実配線は Phase 11 の範囲外として明示的に据え置く)。
 */

import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { computeRevision, type ProjectWorkspace, type WorkspaceFile } from '../../../src/core/io/workspace';

export function createNodeWorkspace(root: string): ProjectWorkspace {
  const abs = (relPath: string): string => path.join(root, relPath);

  const readText = async (relPath: string): Promise<string> => readFile(abs(relPath), 'utf-8');

  const writeText = async (relPath: string, content: string): Promise<void> => {
    const full = abs(relPath);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, content, 'utf-8');
  };

  return {
    name: path.basename(root),
    readText,
    writeText,
    async exists(relPath) {
      return stat(abs(relPath))
        .then(() => true)
        .catch(() => false);
    },
    async listFiles() {
      const out: string[] = [];
      async function walk(dir: string, prefix: string): Promise<void> {
        const entries = await readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          const relPath = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
          if (entry.isDirectory()) await walk(path.join(dir, entry.name), relPath);
          else out.push(relPath);
        }
      }
      await walk(root, '');
      return out;
    },
    getRevision(paths) {
      return computeRevision(readText, paths);
    },
    async writeMany(files: readonly WorkspaceFile[]) {
      for (const f of files) await writeText(f.path, f.content);
    },
  };
}
