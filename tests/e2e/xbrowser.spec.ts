import { test, expect } from '@playwright/test';

// Cross-browser smoke and decode timing. Runs in chromium, firefox, webkit (CI).
const ROUTES = ['/en', '/es', '/en/museum/fourier', '/es/museo/con-perdida', '/en/challenges/abx', '/es/laboratorio', '/en/audio-quality'];
for (const r of ROUTES) {
  test(`loads without page errors: ${r}`, async ({ page }) => {
    const errs: string[] = [];
    page.on('pageerror', (e) => errs.push(e.message));
    const res = await page.goto(r);
    expect(res?.status()).toBe(200);
    await page.waitForFunction(() => !document.querySelector('astro-island[ssr][client="load"]'));
    expect(errs).toEqual([]);
  });
}

for (const codec of ['mp3-128', 'aac-128', 'opus-128', 'vorbis-q3']) {
  test(`decode timing: ${codec} aligns to zero samples when supported`, async ({ page, browserName }, info) => {
    await page.goto('/en/lab');
    await page.locator('.wf--examples').click();
    await page.selectOption('#ex-clip', 'piano-nocturne');
    await page.selectOption('#ex-a', 'flac');
    await page.selectOption('#ex-b', codec);
    const nativeAac = codec !== 'aac-128' || await page.evaluate(async () => {
      // Use a different catalog asset so a broken comparison fixture cannot suppress its own assertion.
      const response = await fetch('/audio/jazz-trio/aac-128.m4a');
      if (!response.ok) throw new Error(`AAC test asset: ${response.status}`);
      const bytes = await response.arrayBuffer();
      const context = new AudioContext({ sampleRate: 48000 });
      try {
        await context.decodeAudioData(bytes);
        return true;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'EncodingError') return false;
        throw error;
      } finally {
        await context.close();
      }
    });
    await page.locator('.lab__ex .btn--solid').click();
    if (!nativeAac) {
      await expect(page.locator('.lab__list')).toContainText(/Not supported|No compatible/);
      await expect(page.locator('.lab__compare .readouts')).toHaveCount(0);
      info.annotations.push({ type: 'capability', description: `${browserName}: browser AAC decoder unavailable` });
    } else {
      const alignment = page.locator('.lab__compare').getByText('Alignment', { exact: true });
      await expect(alignment.locator('..').locator('dd').first()).toHaveText('0 samples', { timeout: 40_000 });
    }
  });
}
