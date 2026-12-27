import { defineConfig } from '@playwright/test';
import base from './playwright.config';
export default defineConfig({
  ...base,
  testMatch: '**/auth.local.ts',
  use: { ...base.use, baseURL: 'http://127.0.0.1:5176' },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5176',
    url: 'http://127.0.0.1:5176', reuseExistingServer: false,
    env: { VITE_CACHE_DIR: 'node_modules/.vite-playwright-local-auth', VITE_AUTH_PROVIDER: 'local', VITE_API_BASE_URL: 'http://127.0.0.1:3009' },
  },
});
