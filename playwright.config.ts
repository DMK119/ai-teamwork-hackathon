import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const e2eRoot = path.resolve(__dirname, '.tmp/e2e');

export default defineConfig({
  testDir: './e2e',
  outputDir: path.join(e2eRoot, 'test-results'),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:8081',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop-chromium',
      use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    },
  ],
  webServer: [
    {
      command: 'npm --prefix server run demo:reset && npm --prefix server run start',
      url: 'http://127.0.0.1:4100/health',
      env: {
        ...process.env,
        PORT: '4100',
        DATABASE_PATH: path.join(e2eRoot, 'care-circle.sqlite'),
        STORAGE_PATH: path.join(e2eRoot, 'uploads'),
        FIXTURE_MODE: 'true',
        MISTRAL_API_KEY: '',
      },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'npm --prefix web run start -- --port 8081',
      url: 'http://127.0.0.1:8081',
      env: {
        ...process.env,
        CI: '1',
        EXPO_PUBLIC_API_BASE_URL: 'http://127.0.0.1:4100',
      },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
