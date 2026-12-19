import { defineConfig, devices } from '@playwright/test';

const port = process.env.PORT || process.env.PLAYWRIGHT_PORT || '4318';
const baseURL = process.env.BASE_URL || `http://127.0.0.1:${port}`;
const managedServer = !process.env.BASE_URL;
// CI serves the production build (`npm run build` first) with `next start`; local runs use `next dev`.
const serverScript = process.env.CI ? 'start' : 'dev';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  ...(managedServer
    ? {
        webServer: {
          command: `npm run ${serverScript} -- --hostname 127.0.0.1 --port ${port}`,
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          timeout: 180_000,
        },
      }
    : {}),
});
