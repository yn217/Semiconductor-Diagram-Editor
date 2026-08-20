import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@core': r('./src/core'),
      '@state': r('./src/state'),
      '@render': r('./src/render'),
      '@ui': r('./src/ui'),
    },
  },
  server: {
    // ポートが使用中なら次の空きポートへ自動で逃げず、明示的に失敗させる。
    // 自動テストや説明文が 5173 固定だと、無言でポートがずれたときに混乱するため
    port: 5173,
    strictPort: true,
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    // Sample Readerがdiagram.cssを`?raw`で読み込み、実際のSSS本文まで検証する。
    css: true,
    // MCP Write のテスト (mcpDraftStore/mcpProductionAcceptance/exampleCoverage) は
    // examples/ 配下の実ファイルへ実際に読み書きする。ファイル単位の並列実行だと
    // 別テストファイルの一時的な書き込みと衝突し、"Unexpected end of JSON input" のような
    // torn read が実際に発生した (専用 fixture ディレクトリへ分けても、常に全ファイルを
    // 読む exampleCoverage.test.ts とは競合が残る)。テストファイル数はまだ少なく
    // 全体の実行時間への影響も小さいため、直列実行にして根本的に解消する。
    fileParallelism: false,
  },
});
