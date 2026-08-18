/**
 * Autosave と last-valid AST の保存 (仕様書 §8, §12)。
 *
 * IndexedDB へ「直近の編集内容」と「最後に正常に解析できた AST」を置く。
 * 前者はブラウザを閉じても作業を失わないため、後者は壊れた JSON を読んだときに
 * 描画を維持するため (§8 preserveLastValidRender)。
 *
 * IndexedDB が使えない環境 (テスト、プライベートモード) では黙ってメモリへ倒す。
 * 保存できないことでアプリが止まる方が損失が大きい。
 */

import type { CircuitJson, DrawingJson, ProjectJson, UserOverridesJson } from '../model/types';

const DB_NAME = 'semiconductor-diagram-editor';
const DB_VERSION = 1;
const STORE = 'documents';

export interface PersistedDocument {
  key: string;
  savedAt: number;
  project?: ProjectJson;
  circuit?: Partial<CircuitJson>;
  drawingDefaults?: Partial<DrawingJson>;
  overrides?: UserOverridesJson;
}

export interface Store {
  get(key: string): Promise<PersistedDocument | undefined>;
  put(doc: PersistedDocument): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export const AUTOSAVE_KEY = 'autosave';
export const LAST_VALID_KEY = 'last-valid';

/** IndexedDB が無ければメモリへ倒す。 */
export function createStore(): Store {
  if (typeof indexedDB === 'undefined') return memoryStore();
  try {
    return indexedDbStore();
  } catch {
    return memoryStore();
  }
}

function memoryStore(): Store {
  const map = new Map<string, PersistedDocument>();
  return {
    get: async (k) => map.get(k),
    put: async (d) => void map.set(d.key, d),
    delete: async (k) => void map.delete(k),
    keys: async () => [...map.keys()],
  };
}

function indexedDbStore(): Store {
  let dbPromise: Promise<IDBDatabase> | undefined;

  const open = (): Promise<IDBDatabase> => {
    dbPromise ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('indexedDB open failed'));
    });
    return dbPromise;
  };

  const run = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> => {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = fn(tx.objectStore(STORE));
      request.onsuccess = () => resolve(request.result as T);
      request.onerror = () => reject(request.error ?? new Error('indexedDB request failed'));
    });
  };

  return {
    get: (key) => run<PersistedDocument | undefined>('readonly', (s) => s.get(key)),
    put: async (doc) => {
      await run('readwrite', (s) => s.put(doc));
    },
    delete: async (key) => {
      await run('readwrite', (s) => s.delete(key));
    },
    keys: async () => {
      const keys = await run<IDBValidKey[]>('readonly', (s) => s.getAllKeys());
      return keys.map(String);
    },
  };
}

/**
 * 一定間隔でまとめて保存する。
 * 1文字打つたびに IndexedDB を叩かないよう、末尾の変更だけを書く。
 */
export function createAutosaver(store: Store, intervalMs = 1500) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: PersistedDocument | undefined;

  const flush = async (): Promise<void> => {
    if (!pending) return;
    const doc = pending;
    pending = undefined;
    try {
      await store.put(doc);
    } catch {
      // 保存できなくても編集は続けられる。ここで例外を投げない
    }
  };

  return {
    schedule(doc: Omit<PersistedDocument, 'savedAt'>): void {
      pending = { ...doc, savedAt: Date.now() };
      if (timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        void flush();
      }, intervalMs);
    },
    flush,
    dispose(): void {
      if (timer) clearTimeout(timer);
      timer = undefined;
    },
  };
}
