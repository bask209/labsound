import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 3,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://127.0.0.1:47831', trace: 'retain-on-failure' },
  webServer: { command: 'node scripts/serve.mjs 47831', url: 'http://127.0.0.1:47831/en', reuseExistingServer: !process.env.CI, timeout: 60_000 },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } } },
    // Cross-browser evidence suite only (full suite stays on Chromium). WebKit runs in CI (needs system deps).
    { name: 'firefox', testMatch: /xbrowser\.spec\.ts/, use: { ...devices['Desktop Firefox'], launchOptions: { firefoxUserPrefs: { 'media.autoplay.default': 0 } } } },
    { name: 'webkit', testMatch: /xbrowser\.spec\.ts/, use: { ...devices['Desktop Safari'] } },
  ],
});
