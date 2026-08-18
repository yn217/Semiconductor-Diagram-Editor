/**
 * ブラウザ向けの FileReader 実装。開発サーバ / 静的配信から相対パスで取得する。
 * File System Access API 経由の読み書きは M7 で追加する。
 */

import type { FileReader } from '../document/load';

export const fetchReader: FileReader = async (path) => {
  const url = path.startsWith('/') ? path : `/${path}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
  return res.text();
};
