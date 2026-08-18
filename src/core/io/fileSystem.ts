/**
 * File System Access API によるファイル入出力 (仕様書 §12)。
 *
 * 対応していないブラウザでは `<a download>` へ倒す。どちらでも同じ
 * インターフェースで呼べるようにしておく。
 */

export interface SaveRequest {
  suggestedName: string;
  contents: string;
  mimeType: string;
  /** 拡張子と説明。ピッカーの種類指定に使う。 */
  extension: string;
  description: string;
}

interface FileSystemPickerWindow {
  showSaveFilePicker?: (options: {
    suggestedName?: string;
    types?: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<FileSystemFileHandleLike>;
  showOpenFilePicker?: (options: {
    multiple?: boolean;
    types?: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<FileSystemFileHandleLike[]>;
}

interface FileSystemFileHandleLike {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
}

export function supportsFileSystemAccess(): boolean {
  return typeof window !== 'undefined' && 'showSaveFilePicker' in window;
}

/**
 * 保存する。File System Access API があればそれを、無ければダウンロードへ倒す。
 * ユーザーがキャンセルした場合は `false` を返す (例外にしない)。
 */
export async function saveFile(request: SaveRequest): Promise<boolean> {
  const w = window as unknown as FileSystemPickerWindow;

  if (w.showSaveFilePicker) {
    try {
      const handle = await w.showSaveFilePicker({
        suggestedName: request.suggestedName,
        types: [
          {
            description: request.description,
            accept: { [request.mimeType]: [request.extension] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(request.contents);
      await writable.close();
      return true;
    } catch (e) {
      // AbortError = ユーザーがキャンセルした。失敗ではない
      if (e instanceof DOMException && e.name === 'AbortError') return false;
      // それ以外はダウンロードへ倒す
    }
  }

  downloadFallback(request);
  return true;
}

function downloadFallback(request: SaveRequest): void {
  const blob = new Blob([request.contents], { type: request.mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = request.suggestedName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // revoke が早すぎるとダウンロードが始まらないブラウザがある
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export interface OpenedFile {
  name: string;
  text: string;
}

/** ファイルを開く。キャンセルなら空配列。 */
export async function openFiles(accept = '.json'): Promise<OpenedFile[]> {
  const w = window as unknown as FileSystemPickerWindow;

  if (w.showOpenFilePicker) {
    try {
      const handles = await w.showOpenFilePicker({
        multiple: true,
        types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }],
      });
      return Promise.all(
        handles.map(async (h) => ({ name: h.name, text: await (await h.getFile()).text() })),
      );
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return [];
    }
  }

  return openViaInput(accept);
}

/** `<input type="file">` を使う従来の経路。 */
function openViaInput(accept: string): Promise<OpenedFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = true;
    input.style.display = 'none';

    input.onchange = async () => {
      const files = [...(input.files ?? [])];
      const out = await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() })));
      input.remove();
      resolve(out);
    };
    // キャンセルを検知できないブラウザでは、focus 復帰で空を返す
    input.oncancel = () => {
      input.remove();
      resolve([]);
    };

    document.body.appendChild(input);
    input.click();
  });
}
