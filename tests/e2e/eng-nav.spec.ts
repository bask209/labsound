import { test, expect } from '@playwright/test';

/** engNav lane: QuickCompare, resume card, passport, journey-consistent next door, games hub. */
const seed = { v: 1, stamps: { 'exhibit.waves': '2026-12-10T10:00:00Z', 'exhibit.fourier': '2026-12-11T10:00:00Z' }, last: { id: 'exhibit.fourier', at: '2026-12-12T10:00:00Z' } };

test('QuickCompare: quiet until pressed, guess unlocks after hearing both, reveal invites the blind test, nothing stored', async ({ page }) => {
  await page.goto('/en');
  const qc = page.locator('[data-qc]');
  await qc.scrollIntoViewIfNeeded();
  await expect(qc.locator('[data-qc-guess]').first()).toBeDisabled();
  await expect(page.locator('[data-qc-play=A]')).toBeEnabled();
  await page.locator('[data-qc-play=A]').click();
  await expect(page.locator('[data-qc-play=A]')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
  await expect(qc.locator('[data-qc-guess]').first()).toBeDisabled();
  await page.locator('[data-qc-play=B]').click();
  await expect(page.locator('[data-qc-play=B]')).toHaveAttribute('aria-pressed', 'true');
  await expect(qc.locator('[data-qc-guess]').first()).toBeEnabled();
  await qc.locator('[data-qc-guess=A]').click();
  const reveal = qc.locator('[data-qc-reveal]');
  await expect(reveal).toBeVisible();
  await expect(reveal.getByRole('link', { name: 'Or take the real blind test' })).toHaveAttribute('href', '/en/challenges/abx');
  await expect(reveal.locator('[data-qc-spot]')).toHaveAttribute('href', '/en/challenges/spot-the-compressed');
  expect(await page.evaluate(() => [localStorage.getItem('labsound.practice'), localStorage.getItem('labsound.results')])).toEqual([null, null]);
  await reveal.locator('[data-qc-again]').click();
  await expect(reveal).toHaveCount(0);
});

test('home: resume card names the last room, passport shows stamps, no horizontal overflow', async ({ page }) => {
  await page.addInitScript((s) => localStorage.setItem('labsound.progress', JSON.stringify(s)), seed);
  for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(vp);
    await page.goto('/en');
    const resume = page.locator('[data-resume]');
    await expect(resume).toContainText('Fourier');
    await expect(resume).toHaveAttribute('href', /fourier/);
    await expect(page.locator('[data-passport-count]')).toHaveText('2 of 12 rooms');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});

test('visiting a room remembers it; a fresh visitor sees no resume card', async ({ page }) => {
  await page.goto('/en');
  await expect(page.locator('[data-resume]')).toHaveCount(0);
  await page.goto('/en/museum/waves');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('labsound.progress')!).last.id)).toBe('exhibit.waves');
  await page.goto('/en/challenges/abx');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('labsound.progress')!).last.id)).toBe('exhibit.waves');
});

test('journey: the banner and the big door name the same next stop', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('labsound.journey', 'five'));
  await page.goto('/en/museum/frequency-universe');
  const bar = await page.locator('.journey-bar__next').getAttribute('href');
  await expect(page.locator('[data-next-door]')).toHaveAttribute('href', bar!);
  await expect(page.locator('[data-next-nav]')).toHaveAttribute('href', bar!);
});

test('museum map and room grid show stamps; games hub shows personal best', async ({ page }) => {
  await page.addInitScript((s) => { localStorage.setItem('labsound.progress', JSON.stringify(s)); localStorage.setItem('labsound.practice', JSON.stringify({ v: 1, runs: [{ game: 'pitch', score: 4, total: 5, at: '2026-12-12T10:00:00Z' }] })); }, seed);
  await page.goto('/en/museum');
  await page.locator('.atlas__stage').scrollIntoViewIfNeeded(); // the map hydrates when visible
  await expect(page.locator('.atlas__station.is-stamped')).toHaveCount(2);
  await expect(page.locator('.tile.is-stamped')).toHaveCount(2);
  await page.goto('/en/challenges');
  await expect(page.locator('[data-best-game=pitch]')).toHaveText('Your best: 4 of 5');
  await expect(page.locator('[data-best-game=spot]')).toBeHidden();
  await expect(page.locator('.games__time').first()).toHaveText('1 min');
});
