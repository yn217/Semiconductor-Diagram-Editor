import { defineConfig, devices } from '@playwright/test';

/**
 * E2E test configuration for the Semiconductor Diagram Editor.
 *
 * Tests run against Chromium (matching the app's existing Chromium-first stance).
 * The dev server starts automatically via the webServer option.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    baseURL: 'http://localhost:5173',
    // GAP_CLOSURE_IMPLEMENTATION_SPEC.md §15.4: 失敗時に動画/スクリーンショット/trace を
    // 必ず残す。CI限定にする — ローカル (fullyParallel, 10 workers) で
    // screenshot/trace/video のいずれか1つでも足すだけで、複数の既存テストが
    // 実測で deterministic に false failure するようになることを確認した
    // (b1-drag.spec.ts の drag→undo 20px許容、r2-mux-dff の reroute
    // 位置不変アサーション — いずれもタイトな pixel/timing 前提を持つ)。
    // ローカルの既定挙動を変えない安全側を優先し、キャプチャは CI 限定にする。
    trace: process.env.CI ? 'retain-on-failure' : 'on-first-retry',
    screenshot: process.env.CI ? 'only-on-failure' : undefined,
    video: process.env.CI ? 'retain-on-failure' : 'off',
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
  },
});
