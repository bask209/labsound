import { expect, test, type Page } from '@playwright/test';

const SHOTS = process.env.FIX_GAMES_SHOTS;
const shot = async (page: Page, name: string, fullPage = false) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }); };
const DAY = new Date('2026-12-16T12:00:00Z'); // the Bass puzzle, whatever the zone

test('Sound of the day: one scale everywhere, a clue button that says what it does, the full sound, the hub chip', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.clock.setFixedTime(DAY);
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto('/en/challenges');
  const chip = page.locator('[data-daily-card] [data-daily-state]').first();
  await expect(chip).toHaveText('New today');
  await expect(page.locator('[data-daily-card] [data-daily-days]').first()).toHaveText('');

  await page.goto('/en/challenges/sound-of-the-day');
  await page.getByRole('button', { name: 'Play 0.5 s', exact: true }).click();
  await page.getByRole('button', { name: 'Low mids', exact: true }).click({ timeout: 15_000 });
  await page.goto('/en/challenges');
  await expect(chip).toHaveText('Unfinished: try 2 of 4');

  await page.goto('/en/challenges/sound-of-the-day');
  await page.getByRole('button', { name: 'Play 1 s', exact: true }).click();
  await page.getByRole('button', { name: 'Bass', exact: true }).click({ timeout: 15_000 });
  const done = page.locator('.daily__finish');
  await expect(done.getByRole('heading', { name: 'Solved in 2 of 4 tries' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Hear the 4 s clue again' })).toBeVisible();
  const full = page.getByRole('button', { name: 'Hear the full sound' });
  await full.click();
  await expect(full).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
  await page.getByRole('button', { name: /Stop all/ }).first().click();
  await expect(full).toHaveAttribute('aria-pressed', 'false');
  await shot(page, 'daily-won-390', true);
  await page.getByRole('button', { name: 'Copy result' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Sound of the day · 2026-12-16\nSolved in 2 of 4 tries\n🟥🟩⬜⬜\nhttps://labsound.org/en/challenges/sound-of-the-day');

  await page.goto('/en/my-results');
  await expect(page.getByText('Best: solved in 2 of 4 tries')).toBeVisible();
  await page.goto('/en/challenges');
  await expect(chip).toHaveText('Played today: solved in 2 tries');
  await shot(page, 'hub-played-390');
  await page.goto('/en');
  await expect(page.locator('.playrow [data-daily-state]')).toHaveText('Played today: solved in 2 tries');

  // Coming back with the back button: the page is restored from memory and must catch up.
  await page.evaluate(() => localStorage.setItem('labsound.practice', JSON.stringify({ v: 1, runs: [
    { game: 'daily', level: '2026-12-16', score: 3, total: 4, at: '2026-12-16T12:00:00Z' },
    { game: 'daily', level: '2026-12-15', score: 0, total: 4, at: '2026-12-15T12:00:00Z' }] })));
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await expect(page.locator('.playrow [data-daily-days]')).toHaveText('2 days played');
});

test('Sound of the day: a loss reads "Not solved this time" and the card says so', async ({ page }) => {
  await page.clock.setFixedTime(DAY);
  await page.addInitScript(() => localStorage.setItem('labsound.practice', JSON.stringify({ v: 1, runs: [{ game: 'daily', level: '2026-12-16', score: 0, total: 4, at: '2026-12-16T12:00:00Z' }] })));
  await page.goto('/en/challenges/sound-of-the-day');
  await page.getByRole('button', { name: 'Hear the 4 s clue again' }).waitFor();
  await expect(page.locator('.daily__finish h2')).toHaveText('Not solved this time');
  await page.goto('/en/challenges');
  await expect(page.locator('[data-daily-card] [data-daily-state]').first()).toHaveText('Played today: not solved');
});

test('Hub card text does not move the page when it is filled in', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.addInitScript(() => localStorage.setItem('labsound.practice', JSON.stringify({ v: 1, runs: [
    { game: 'daily', level: '2026-12-16', score: 3, total: 4, at: '2026-12-16T12:00:00Z' },
    { game: 'daily', level: '2026-12-15', score: 4, total: 4, at: '2026-12-15T12:00:00Z' }] })));
  await page.clock.setFixedTime(DAY);
  await page.goto('/en/challenges');
  const list = page.locator('.games--quick');
  await expect(page.locator('[data-daily-card] [data-daily-days]').first()).toHaveText('2 days played');
  const height = (await list.boundingBox())!.height;
  await page.evaluate(() => document.querySelectorAll('[data-daily-card] span').forEach((el) => { el.textContent = ''; }));
  expect((await list.boundingBox())!.height).toBe(height);
  await shot(page, 'hub-390x664');
  const first = page.locator('.games--quick li').first();
  const box = (await first.boundingBox())!;
  expect(box.y + 150).toBeLessThan(664); // the first card is clearly on the first screen
});

test('Start screens: the Start button is on the first phone screen, before the grey caution text', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  for (const [path, start] of [
    ['/en/challenges/guess-the-codec', 'Start'], ['/en/challenges/frequency-hunter', 'Start'], ['/en/challenges/audio-memory', 'Start'],
    ['/en/challenges/volume-illusion', null], ['/en/challenges/stereo-detective', 'Start four cases'], ['/en/challenges/beyond-cd', 'Start five rounds'],
    ['/en/challenges/codec-detective', 'Open five cases'],
  ] as const) {
    await page.goto(path);
    const button = start ? page.getByRole('button', { name: start, exact: true }) : page.locator('.vi button.btn--solid').first();
    await expect(button).toBeInViewport({ ratio: 1 });
    const note = page.locator('.note').last();
    if (await note.count() && !path.endsWith('audio-memory')) { // memory has only the level rule, no caution text
      const before = await page.evaluate(([b, n]) => { const x = document.querySelector(b)!, y = [...document.querySelectorAll(n)].pop()!; return !!(x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING); },
        [start ? '.game button.btn--solid, .abx button.btn--solid' : '.vi button.btn--solid', '.game .note, .abx .note'] as const);
      expect(before, path).toBe(true);
    }
    await shot(page, `start-${path.split('/').pop()}-390x664`);
  }
});

test('Beyond CD says up front that chance is normal', async ({ page }) => {
  await page.goto('/en/challenges/beyond-cd');
  await expect(page.getByText('Most people score near chance here')).toBeVisible();
  await page.goto('/es/retos/mas-alla-del-cd');
  await expect(page.getByText('La mayoría de las personas obtiene un resultado cercano al azar')).toBeVisible();
});
