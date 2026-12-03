import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.PW_PORT ?? 47896);
const baseURL = `http://127.0.0.1:${port}`;
const preview = process.env.UISDK_PREVIEW === '1';

export default defineConfig({
  testDir: '../../tests/uisdk-eval',
  outputDir: '../../test-results/uisdk-eval',
  timeout: 35_000,
  workers: 1,
  reporter: 'list',
  use: { baseURL },
  webServer: {
    command: `npx astro ${preview ? 'preview' : 'dev'} --config astro.proto.config.mjs --ignore-lock --host 127.0.0.1 --port ${port}`,
    cwd: '../..',
    url: `${baseURL}/dev/uisdk/d/load`,
    reuseExistingServer: process.env.UISDK_REUSE === '1',
    timeout: 60_000,
  },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'], testIgnore: /touch\.spec\.ts/ },
    { name: 'firefox', use: devices['Desktop Firefox'], testIgnore: /touch\.spec\.ts/ },
    { name: 'webkit', use: devices['Desktop Safari'], testIgnore: /touch\.spec\.ts/ },
    { name: 'touch', use: devices['Pixel 7'], testMatch: /touch\.spec\.ts/ },
  ],
});
