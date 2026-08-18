/**
 * ELK を Web Worker で走らせるクライアント (仕様書 §12)。
 *
 * ELK 自身が worker 版のスクリプト (`elk-worker.min.js`) を同梱しているので、
 * 自前の Worker で包まずそれをそのまま使う。二重に Worker を挟んでも
 * 計算がメインスレッドから外れる度合いは変わらず、配線が増えるだけ。
 *
 * `elk.bundled.js` を使わないのには理由がある。あれは CommonJS の
 * `require('./elk-worker.min.js')` で偽 Worker を読み込むため、Vite の
 * ESM バンドルでは interop に失敗して `_Worker is not a constructor` になる。
 * Node (Vitest) では require が通るのでテストだけ緑になり、ブラウザで落ちる。
 */

import type { ElkNode } from 'elkjs/lib/elk-api';

export interface ElkClient {
  layout(graph: ElkNode): Promise<ElkNode>;
  dispose(): void;
}

/** ブラウザ用。ELK 同梱の worker スクリプトを Vite 経由の URL で起動する。 */
export async function createWorkerElkClient(): Promise<ElkClient> {
  const [{ default: ELK }, { default: workerUrl }] = await Promise.all([
    import('elkjs/lib/elk-api.js'),
    // elk-worker.min.js は classic script なので type: 'module' を付けない
    import('elkjs/lib/elk-worker.min.js?url'),
  ]);

  const elk = new ELK({
    workerUrl,
    // url は ELK 側で optional 扱いだが、workerUrl を渡しているので必ず来る
    workerFactory: (url?: string) => new Worker(url ?? workerUrl),
  });

  return {
    layout: (graph) => elk.layout(graph),
    dispose: () => {
      // elk-api は terminate を持つ
      (elk as unknown as { terminateWorker?: () => void }).terminateWorker?.();
    },
  };
}

/** Worker が使えない環境 (Node のテストなど) 用。 */
export async function createInlineElkClient(): Promise<ElkClient> {
  const { default: ELK } = await import('elkjs/lib/elk.bundled.js');
  const elk = new ELK();
  return {
    layout: (graph) => elk.layout(graph),
    dispose: () => {},
  };
}

/** 環境を見て使える方を返す。 */
export async function createElkClient(): Promise<ElkClient> {
  if (typeof Worker !== 'undefined') {
    try {
      return await createWorkerElkClient();
    } catch {
      // Worker の生成に失敗したら同期版へ倒す
    }
  }
  return createInlineElkClient();
}
