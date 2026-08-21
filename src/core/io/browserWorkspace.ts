/**
 * Browser 側 `ProjectWorkspace` 実装 (Phase 11 §11.A/§11.B)。File System Access API
 * (`fsAccess.ts`) を `ProjectWorkspace` インタフェースに揃えるだけの薄い層。
 * documentStore.ts / App.tsx はこのファイルではなく `workspace.ts` の型だけを見る。
 */

import { computeRevision, type ProjectWorkspace, type WorkspaceFile } from './workspace';

async function resolveDir(
  root: FileSystemDirectoryHandle,
  segments: readonly string[],
  create: boolean,
): Promise<FileSystemDirectoryHandle> {
  let dir = root;
  for (const seg of segments) {
    dir = await dir.getDirectoryHandle(seg, { create });
  }
  return dir;
}

function splitPath(relPath: string): { dirs: string[]; fileName: string } {
  const segments = relPath.split('/').filter((s) => s.length > 0 && s !== '.');
  const fileName = segments.pop();
  if (!fileName) throw new Error(`不正なパス: ${relPath}`);
  return { dirs: segments, fileName };
}

export function createBrowserWorkspace(root: FileSystemDirectoryHandle): ProjectWorkspace {
  const readText = async (relPath: string): Promise<string> => {
    const { dirs, fileName } = splitPath(relPath);
    const dir = await resolveDir(root, dirs, false);
    const fileHandle = await dir.getFileHandle(fileName);
    const file = await fileHandle.getFile();
    return file.text();
  };

  const writeText = async (relPath: string, content: string): Promise<void> => {
    const { dirs, fileName } = splitPath(relPath);
    const dir = await resolveDir(root, dirs, true);
    const fileHandle = await dir.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    try {
      await writable.write(content);
    } finally {
      await writable.close();
    }
  };

  return {
    name: root.name,
    readText,
    writeText,
    async exists(relPath) {
      try {
        await readText(relPath);
        return true;
      } catch {
        return false;
      }
    },
    async listFiles() {
      const out: string[] = [];
      async function walk(dir: FileSystemDirectoryHandle, prefix: string): Promise<void> {
        for await (const [name, handle] of dir as unknown as AsyncIterable<
          [string, FileSystemDirectoryHandle | FileSystemFileHandle]
        >) {
          const relPath = prefix === '' ? name : `${prefix}/${name}`;
          if (handle.kind === 'directory') {
            await walk(handle as FileSystemDirectoryHandle, relPath);
          } else {
            out.push(relPath);
          }
        }
      }
      await walk(root, '');
      return out;
    },
    getRevision(paths) {
      return computeRevision(readText, paths);
    },
    async writeMany(files: readonly WorkspaceFile[]) {
      // 11.E: File System Access API に複数ファイルの OS レベル atomic commit は無い。
      // ここは best-effort な順次書き込みであって、MCP (Node) 側の
      // `writeAtomic` (snapshot+rollback) と同等の保証だと主張しない。
      for (const f of files) {
        await writeText(f.path, f.content);
      }
    },
  };
}

/** ユーザーにディレクトリ選択ダイアログを出し、`ProjectWorkspace` を返す。未対応環境/キャンセル時は undefined。 */
export async function pickProjectWorkspace(): Promise<ProjectWorkspace | undefined> {
  if (typeof window === 'undefined' || !('showDirectoryPicker' in window)) return undefined;
  const picker = (window as unknown as { showDirectoryPicker: (opts?: unknown) => Promise<FileSystemDirectoryHandle> })
    .showDirectoryPicker;
  const handle = await picker({ mode: 'readwrite' }).catch(() => undefined);
  if (!handle) return undefined;
  return createBrowserWorkspace(handle);
}

export function isFileSystemAccessSupported(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}
