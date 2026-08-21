/**
 * 外部 (LLM 等) による JSON ファイル更新の検知 (指示A フェーズ9)。
 *
 * ブラウザには真のファイルシステム watch API が無い (File System Access API で
 * 開いたハンドルにも変更通知は無い)。そのため既存の `FileReader` を一定間隔で
 * 再読込し、内容のハッシュ比較で「変わったかどうか」を検出するポーリング実装にする。
 * この制約は既知の限界として完了報告に明記する。
 *
 * 安定確認: LLM が JSON を少しずつ書いているとき、書き込み途中の壊れた JSON を
 * つかまないよう、ハッシュが `stableChecks` 回連続で同じになるまで確定させない。
 */

import type { FileReader } from '../document/load';

export interface WatchTarget {
  /** project.json からの相対パス。 */
  path: string;
}

export interface WatchChange {
  path: string;
  text: string;
  previousText: string | undefined;
}

export interface FileWatcherOptions {
  /** ポーリング間隔 (ms)。既定 2000。 */
  intervalMs?: number;
  /** 変化を検知してから確定させるまでの安定確認回数。既定 2 (前後2回のポーリングでハッシュが変わらない)。 */
  stableChecks?: number;
  onChange: (change: WatchChange) => void;
  /** 読み込み失敗 (一時的な書き込み中の欠落など) は無視して次回へ回す。ログ用に通知だけしたい場合。 */
  onError?: (path: string, error: unknown) => void;
}

export interface FileWatcher {
  stop: () => void;
  /** テスト・手動トリガー用に1回分のポーリングを同期的に進める。 */
  pollOnce: () => Promise<void>;
}

interface TargetState {
  lastKnownText: string | undefined;
  lastHash: string | undefined;
  pendingHash: string | undefined;
  pendingStableCount: number;
}

/** FNV-1a。暗号強度は不要、変化検出だけできればよい。 */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

/**
 * `targets` を `read` で定期的に再読込し、内容が (安定して) 変わったファイルだけ
 * `onChange` へ通知する。`stop()` で止めるまで動き続ける。
 */
export function watchFiles(
  targets: readonly WatchTarget[],
  read: FileReader,
  options: FileWatcherOptions,
): FileWatcher {
  const intervalMs = options.intervalMs ?? 2000;
  const stableChecks = Math.max(1, options.stableChecks ?? 2);
  const state = new Map<string, TargetState>(
    targets.map((t) => [t.path, { lastKnownText: undefined, lastHash: undefined, pendingHash: undefined, pendingStableCount: 0 }]),
  );

  let stopped = false;

  const pollOnce = async (): Promise<void> => {
    for (const t of targets) {
      if (stopped) return;
      const s = state.get(t.path)!;
      let text: string;
      try {
        text = await read(t.path);
      } catch (e) {
        // 書き込み途中で一時的に読めないことがある。エラーにはせず次回のポーリングへ回す
        options.onError?.(t.path, e);
        s.pendingHash = undefined;
        s.pendingStableCount = 0;
        continue;
      }

      const h = hash(text);

      if (s.lastHash === undefined) {
        // 初回はベースラインとして記録するだけ (これ自体は「変化」ではない)
        s.lastHash = h;
        s.lastKnownText = text;
        continue;
      }

      if (h === s.lastHash) {
        // 変化なし。保留中だった検出もリセットする (元に戻った)
        s.pendingHash = undefined;
        s.pendingStableCount = 0;
        continue;
      }

      if (s.pendingHash === h) {
        s.pendingStableCount++;
      } else {
        s.pendingHash = h;
        s.pendingStableCount = 1;
      }

      if (s.pendingStableCount >= stableChecks) {
        const previousText = s.lastKnownText;
        s.lastHash = h;
        s.lastKnownText = text;
        s.pendingHash = undefined;
        s.pendingStableCount = 0;
        options.onChange({ path: t.path, text, previousText });
      }
    }
  };

  let timer: ReturnType<typeof setInterval> | undefined = setInterval(() => {
    void pollOnce();
  }, intervalMs);

  return {
    stop: () => {
      stopped = true;
      if (timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
      }
    },
    pollOnce,
  };
}
