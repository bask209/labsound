import { defineConfig, devices } from '@playwright/test';
// PW_PORT lets parallel worktrees test their own dist without reusing another checkout's server.
const port = Number(process.env.PW_PORT ?? 47831);
const siteFixtures = /(?:site|phase3-audio|spatial|a11y|lab-workspace|encode|gpu-diagnostic|loading|tricks|teachers|soundcheck|late-arrivals|reveal)\.spec\.ts$/;
const headed3d = process.env.PW_HEADED_3D === '1';
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  fullyParallel: true, // so that --shard divides tests, not whole files (site.spec.ts alone is a third of the suite)
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 3,
  reporter: [['list'], ['./tests/e2e/skip-summary.ts'], ['html', { open: 'never' }]],
  use: { baseURL: `http://127.0.0.1:${port}`, trace: 'retain-on-failure', timezoneId: 'UTC' },
  webServer: { command: `node scripts/serve.mjs ${port}`, url: `http://127.0.0.1:${port}/en`, reuseExistingServer: !process.env.CI, timeout: 60_000 },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { args: [
      '--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader',
    ] } } },
    // Cross-browser evidence suite only (full suite stays on Chromium). WebKit runs in CI (needs system deps).
    { name: 'firefox', testMatch: /xbrowser\.spec\.ts/, use: { ...devices['Desktop Firefox'], launchOptions: { firefoxUserPrefs: { 'media.autoplay.default': 0 } } } },
    { name: 'webkit', testMatch: /xbrowser\.spec\.ts/, use: { ...devices['Desktop Safari'] } },
    // Site and workflow fixtures in the CI cross-browser job.
    { name: 'firefox-site', testMatch: siteFixtures, use: { ...devices['Desktop Firefox'], headless: !headed3d,
      launchOptions: { firefoxUserPrefs: { 'media.autoplay.default': 0, 'webgl.force-enabled': headed3d } } } },
    { name: 'webkit-site', testMatch: siteFixtures, use: { ...devices['Desktop Safari'], headless: !headed3d } },
  ],
});
