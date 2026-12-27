import { defineConfig } from '@playwright/test';
const port = process.env.PLAYWRIGHT_PORT ?? '5174';
const baseURL = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL,
    browserName: 'chromium',
    channel: process.platform === 'win32' ? 'msedge' : 'chromium',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `npm run dev -- --host 127.0.0.1 --port ${port}`,
    url: baseURL,
    reuseExistingServer: false,
    env: {
      VITE_AUTH_PROVIDER: 'local',
      VITE_CACHE_DIR: `node_modules/.vite-playwright-${port}`,
      VITE_API_BASE_URL: 'http://127.0.0.1:3009',
    },
  },
});
