import { readFile } from 'node:fs/promises';
import { expect, test as base } from '@playwright/test';

const test = base.extend({
  launchOptions: [async ({ browserName, launchOptions }, use) => {
    if (browserName === 'chromium') {
      await use({
        ...launchOptions,
        args: ['--disable-gpu', '--disable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
      });
    } else {
      await use(launchOptions);
    }
  }, { scope: 'worker' }],
});

const locales = [
  {
    locale: 'en', quality: '/en/audio-quality', diagnostic: '/en/audio-quality/gpu-diagnostic',
    title: 'GPU diagnostic', run: 'Run GPU diagnostic', complete: 'Diagnostic complete.',
    verdict: 'CPU-only verdict', download: 'Download report (JSON)',
  },
  {
    locale: 'es', quality: '/es/calidad-de-audio', diagnostic: '/es/calidad-de-audio/diagnostico-gpu',
    title: 'Diagnóstico de GPU', run: 'Ejecutar diagnóstico de GPU', complete: 'Diagnóstico completado.',
    verdict: 'Veredicto: solo CPU', download: 'Descargar informe (JSON)',
  },
];

for (const copy of locales) {
  test(`visitor GPU diagnostic completes and exports JSON without a hardware adapter (${copy.locale})`, async ({ page }) => {
    const failures: string[] = [];
    const clipRequests: string[] = [];
    page.on('crash', () => failures.push('The page crashed'));
    page.on('pageerror', (error) => failures.push(error.message));
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/audio/sweep-tones/master.flac') clipRequests.push(request.url());
    });

    await page.goto(copy.quality);
    await page.waitForLoadState('networkidle'); // WebKit reports a download cancelled by leaving the page as a page error
    await page.getByRole('link', { name: copy.title }).click();
    await expect(page).toHaveURL(new RegExp(`${copy.diagnostic}/?$`));
    await expect(page.getByRole('heading', { level: 1, name: copy.title })).toBeVisible();
    await expect(page.getByRole('button', { name: copy.download })).toHaveCount(0);
    expect(clipRequests).toHaveLength(0);

    const run = page.getByRole('button', { name: copy.run });
    await expect(page.locator('astro-island[ssr]').filter({ has: run })).toHaveCount(0);
    await run.focus();
    await run.press('Enter');
    await expect(page.getByRole('status').filter({ hasText: copy.complete })).toBeVisible({ timeout: 40_000 });
    await expect(page.getByRole('heading', { level: 2, name: copy.verdict })).toBeVisible();
    await expect(page.getByRole('table').nth(1).getByRole('row')).toHaveCount(8);
    expect(clipRequests).toHaveLength(1);

    const downloadEvent = page.waitForEvent('download');
    await page.getByRole('button', { name: copy.download }).click();
    const download = await downloadEvent;
    expect(download.suggestedFilename()).toBe('labsound-gpu-diagnostic.json');
    const json = await readFile(await download.path(), 'utf8');
    const report = JSON.parse(json);
    expect(report).toMatchObject({
      schema: 'labsound.gpu-diagnostic@1',
      selection: {
        backend: 'cpu', shaderExecuted: false, parity: null,
      },
      timingRuns: 5,
      stft: { cpuMedianMs: expect.any(Number), gpuMedianMs: null },
      lag: { cpuMedianMs: expect.any(Number), gpuMedianMs: null },
      load: { cpuTransforms: expect.any(Number), gpuTransforms: 0 },
      memory: null,
      deviceLoss: null,
      playback: { status: 'measured', underruns: 0 },
    });
    expect(['unavailable', 'software']).toContain(report.selection.reason);
    expect(['unknown', 'software']).toContain(report.selection.adapter.kind);
    expect(report.load.cpuTransforms).toBeGreaterThan(0);
    expect(report.fft).toEqual([1024, 2048, 4096, 8192, 16384, 32768, 65536].map((size) => ({
      size, cpuMedianMs: expect.any(Number), gpuMedianMs: null, parityError: null,
      gpuMethod: size <= 16384 ? 'direct' : 'batched-cpu-merge', status: 'unavailable',
    })));
    expect(json).not.toMatch(/master\.flac|sweep-tones|userAgent/);
    expect(failures).toEqual([]);
  });
}
