/**
 * Project Folder (File System Access API) の GUI コントローラ (Phase 11 §11.B〜§11.G)。
 *
 * File picker の呼び出し・project.json のファイル名解決・Save 結果の分類・通知文言の
 * 組み立てをここに集約し、App.tsx を UI イベントの入口だけに留める (ユーザー指示:
 * 「File picker / Workspace creation / Permission / Save / Error handling を全部
 * App.tsx に直書きしないでください」)。
 *
 * ここも `ProjectWorkspace` を直接 read/write せず、`documentStore` の
 * `openWorkspace`/`saveToDirectory` 経由でしか触らない —— Workspace 抽象を GUI 側で
 * 迂回しない、という 11.A の原則をこのファイルの中でも守る。
 */

import { useCallback, useState } from 'react';

import { isFileSystemAccessSupported, pickProjectWorkspace } from '../core/io/browserWorkspace';
import { generateNewV2Project } from '../core/io/createProject';
import { openFiles, saveFile } from '../core/io/fileSystem';
import type { ProjectWorkspace, WorkspaceFile } from '../core/io/workspace';
import { useDocumentStore } from '../state/documentStore';

export type FolderNotice = { kind: 'info' | 'error'; message: string };

/** project.json (固定名) または直下の唯一の `*.project.json` を探す。命名規約は examples/ と同じ。 */
async function resolveEntryFile(ws: ProjectWorkspace): Promise<{ ok: true; path: string } | { ok: false; message: string }> {
  if (await ws.exists('project.json')) return { ok: true, path: 'project.json' };

  const candidates = (await ws.listFiles()).filter((f) => f.endsWith('.project.json') && !f.includes('/'));
  if (candidates.length === 1) return { ok: true, path: candidates[0]! };
  if (candidates.length === 0) {
    return { ok: false, message: `${ws.name} 直下に project.json (または *.project.json) が見つからない` };
  }
  return {
    ok: false,
    message: `${ws.name} 直下に *.project.json が複数ある (${candidates.join(', ')}) — どれを開くか一意に決められない`,
  };
}

export function useProjectWorkspace() {
  const openWorkspace = useDocumentStore((s) => s.openWorkspace);
  const open = useDocumentStore((s) => s.open);
  const saveToDirectory = useDocumentStore((s) => s.saveToDirectory);
  const workspace = useDocumentStore((s) => s.workspace);
  const isV2 = useDocumentStore((s) => s.isV2);
  const [notice, setNotice] = useState<FolderNotice | undefined>(undefined);

  const openFolder = useCallback(
    async (onOpened?: () => void) => {
      setNotice(undefined);
      const ws = await pickProjectWorkspace();
      if (!ws) {
        if (!isFileSystemAccessSupported()) {
          const files = await openFiles('.json');
          if (files.length === 0) {
            setNotice({ kind: 'info', message: 'ファイル選択がキャンセルされた' });
            return;
          }
          const fileMap = new Map(files.map((file) => [file.name, file.text]));
          const projectName = files.find((file) => file.name === 'project.json')?.name ?? files[0]!.name;
          await open(projectName, async (path) => {
            const normalized = path.replace(/^\.\//, '').split('/').pop() ?? path;
            const content = fileMap.get(normalized);
            if (content === undefined) throw new Error(`選択されたファイル群に ${path} がありません`);
            return content;
          });
          onOpened?.();
          setNotice({ kind: 'info', message: 'File System Access API非対応のため、選択したファイル群をメモリ上で開いた' });
          return;
        }
        setNotice({
          kind: 'error',
          message: 'フォルダの選択がキャンセルされたか、この環境は File System Access API に対応していない (Chromium 系ブラウザが必要)',
        });
        return;
      }
      const entry = await resolveEntryFile(ws);
      if (!entry.ok) {
        setNotice({ kind: 'error', message: entry.message });
        return;
      }
      onOpened?.();
      await openWorkspace(ws, entry.path);
      setNotice({ kind: 'info', message: `${ws.name} を開いた` });
    },
    [open, openWorkspace],
  );

  const save = useCallback(async () => {
    const result = await saveToDirectory();
    if (result.ok) {
      setNotice({ kind: 'info', message: '保存した' });
      return result;
    }
    // 11.G/11.F: 失敗理由をユーザーが区別できる文言にする。どの理由でも
    // IndexedDB へのフォールバックや「保存できたことにする」扱いは絶対にしない
    const message =
      result.error === 'external-modification'
        ? 'このプロジェクトフォルダは開いた後に外部 (MCP や別プロセス) で書き換えられているため、保存を中止した。フォルダを開き直して変更内容を確認してください。'
        : result.error === 'permission-denied'
          ? 'このフォルダへの書き込み権限が無い (または失われた)。ブラウザの権限ダイアログを確認するか、フォルダを開き直してください。'
          : result.error === 'no-workspace'
            ? 'Project Folder が開かれていない。先に「フォルダを開く」で保存先を選んでください。'
            : '保存に失敗した (ファイル書き込みエラー)。';
    setNotice({ kind: 'error', message });
    return result;
  }, [saveToDirectory]);

  const createProject = useCallback(
    async (projectName: string, topModuleName: string, onCreated?: () => void) => {
      setNotice(undefined);
      try {
        const ws = await pickProjectWorkspace();
        if (!ws) {
          if (!isFileSystemAccessSupported()) {
            const generated = generateNewV2Project(projectName, topModuleName);
            const files = Object.entries(generated);
            for (const [path, content] of files) {
              await saveFile({
                suggestedName: path,
                contents: content,
                mimeType: path.endsWith('.css') ? 'text/css' : 'application/json',
                extension: path.endsWith('.css') ? '.css' : '.json',
                description: path.endsWith('.css') ? 'CSS' : 'JSON',
              });
            }
            const fileMap = new Map(files.map(([path, content]) => [path.replace(/^\.\//, ''), content]));
            await open('project.json', async (path) => {
              const normalized = path.replace(/^\.\//, '');
              const content = fileMap.get(normalized);
              if (content === undefined) throw new Error(`Generated project file not found: ${path}`);
              return content;
            });
            onCreated?.();
            setNotice({ kind: 'info', message: 'File System Access API非対応のため、ファイルをダウンロードしメモリ上で開いた' });
            return;
          }
          setNotice({
            kind: 'error',
            message: 'フォルダの選択がキャンセルされたか、この環境は File System Access API に対応していない (Chromium 系ブラウザが必要)',
          });
          return;
        }

        // Generate project files
        const generated = generateNewV2Project(projectName, topModuleName);

        // Write all files to the workspace
        const files: WorkspaceFile[] = Object.entries(generated).map(([path, content]) => ({
          path,
          content,
        }));
        await ws.writeMany(files);

        // Open the newly created project
        onCreated?.();
        await openWorkspace(ws, 'project.json');
        setNotice({ kind: 'info', message: `${ws.name} を作成して開いた` });
      } catch (error) {
        setNotice({
          kind: 'error',
          message: error instanceof Error ? error.message : 'プロジェクトの作成に失敗した',
        });
      }
    },
    [open, openWorkspace],
  );

  return {
    /** 現在 Folder-backed かどうか (memory/IndexedDB のみの状態と区別する)。 */
    isFolderBacked: workspace !== undefined,
    workspaceName: workspace?.name,
    isV2,
    /** File System Access API に対応しているか (createProject のゲート条件)。 */
    supportsFileSystemAccess: isFileSystemAccessSupported(),
    notice,
    dismissNotice: () => setNotice(undefined),
    openFolder,
    createProject,
    save,
  };
}
