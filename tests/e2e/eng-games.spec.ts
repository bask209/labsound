import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = (array) => {
      if (array instanceof Uint32Array && array.length === 1) {
        array[0] = 0;
        return array;
      }
      return random(array);
    };
  });
});

test('Frequency hunter ends after five targets and lets players hear both pitches', async ({ page }) => {
  await page.goto('/en/challenges/frequency-hunter');
  await page.getByText('Easy', { exact: true }).click();
  await expect(page.getByText('A match is within ±100 cents.')).toBeVisible();
  await page.getByText('Hard', { exact: true }).click();
  await expect(page.getByText('A match is within ±20 cents.')).toBeVisible();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  for (let n = 1; n <= 5; n++) {
    await expect(page.getByText(`Round ${n} of 5`)).toBeVisible();
    await page.getByRole('button', { name: 'Lock it in' }).click();
    await expect(page.getByRole('status')).toContainText('200 Hz');
    if (n === 1) {
      const replay = page.getByRole('button', { name: 'Replay both tones' });
      await replay.click();
      await expect(replay).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Escape');
      await expect(replay).toHaveAttribute('aria-pressed', 'false');
    }
    await page.getByRole('button', { name: n === 5 ? 'See result' : 'Next round' }).click();
  }
  await expect(page.locator('.game__finish')).toContainText('Typical gap');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('labsound.practice')!).runs[0]))
    .toMatchObject({ game: 'pitch', score: 0, total: 5, level: 'hard' });
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
});

test('Audio memory ends a round at the first miss and plays the next melody by itself', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    if (localStorage.getItem('labsound.practice')) return;
    localStorage.setItem('labsound.practice', JSON.stringify({
      v: 1, runs: [{ game: 'memory', level: 'easy', score: 0, total: 5, at: '2026-12-15T00:00:00Z' }],
    }));
  });
  await page.goto('/en/challenges/audio-memory');
  await page.getByText('Easy', { exact: true }).click();
  await expect(page.getByText('The melodies grow from 2 to 4 notes.')).toBeVisible();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  for (let n = 1; n <= 5; n++) {
    await expect(page.getByText(`Round ${n} of 5`)).toBeVisible();
    await expect(page.getByText('Your turn: repeat it.')).toBeVisible();
    // Round 1 ends at its first wrong note; later rounds are tapped in full.
    for (let i = 0; i < (n === 1 ? 1 : 2 + Math.floor((n - 1) / 2)); i++) await page.getByRole('button', { name: n === 1 ? 'Note 2' : 'Note 1', exact: true }).click();
    if (n === 1) {
      await expect(page.getByRole('status').first()).toContainText('The melody played 1; you played 2');
      await expect(page.getByText('The first note was not right.')).toBeVisible();
      await expect(page.locator('.memory__step--miss')).toHaveText(['1', '2']);
      if (process.env.ENG_GAMES_SHOTS) await page.screenshot({ path: `${process.env.ENG_GAMES_SHOTS}/390-light-memory-miss.png`, fullPage: true });
      const replay = page.getByRole('button', { name: 'Replay your notes' });
      await replay.click();
      await expect(replay).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Escape');
      await expect(replay).toHaveAttribute('aria-pressed', 'false');
    }
    await page.getByRole('button', { name: n === 5 ? 'See result' : 'Next round' }).click();
    if (n < 5) {
      await expect(page.getByRole('button', { name: 'Note 1', exact: true })).toBeDisabled();
      await expect(page.getByText('Listen to the melody…')).toBeVisible(); // the next melody plays by itself
    }
  }
  await expect(page.locator('.game__finish')).toContainText('4 out of 5');
  await expect(page.getByText('New personal best')).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('labsound.practice')!).runs[0]))
    .toMatchObject({ game: 'memory', score: 4, total: 5, level: 'easy' });
});

test.describe('five hours behind UTC', () => {
test.use({ timezoneId: 'America/Lima' }); // the puzzle follows the visitor's own midnight
test('Sound of the day lengthens four clues, copies a spoiler-free grid and restores the archive', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.clock.setFixedTime(new Date('2026-12-17T04:45:00Z')); // 23:45 on the 16th for this visitor
  await page.goto('/en/challenges/sound-of-the-day');
  await expect(page.getByText('December 16, 2026', { exact: true })).toBeVisible();
  const clues = [0.5, 1, 2, 4];
  // On this date the band is Bass. Try all four other bands.
  const misses = ['Low mids', 'Mids', 'High mids', 'Treble'];
  for (const [index, seconds] of clues.entries()) {
    await expect(page.getByText(`Try ${index + 1} of 4`, { exact: false })).toBeVisible();
    const answer = page.getByRole('button', { name: misses[index], exact: true });
    await expect(answer).toBeDisabled();
    await page.getByRole('button', { name: `Play ${seconds} s`, exact: true }).click();
    await answer.click({ timeout: 15_000 });
  }
  await expect(page.locator('.daily__finish')).toContainText('Bass');
  await page.getByRole('button', { name: 'Copy result' }).click();
  await expect(page.getByText('Result copied')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Sound of the day · 2026-12-16\nNot solved this time\n🟥🟥🟥🟥\nhttps://labsound.org/en/challenges/sound-of-the-day');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('labsound.practice')!).runs[0]))
    .toMatchObject({ game: 'daily', score: 0, total: 4, level: '2026-12-16' });

  // Visit the next day in Spanish. The completed puzzle survives in the same local store.
  await page.clock.setFixedTime(new Date('2026-12-17T05:01:00Z'));
  await page.goto('/es/retos/sonido-del-dia');
  await expect(page.getByText('17 de diciembre de 2026', { exact: true })).toBeVisible();
  await page.getByText('Archivo de retos', { exact: true }).click();
  await page.getByRole('button', { name: /2026-12-16 Completado/ }).click();
  await expect(page.locator('.daily__finish')).toContainText('Graves');
  await expect(page.locator('.daily__grid [data-result="miss"]')).toHaveCount(4);
  if (process.env.ENG_GAMES_SHOTS) await page.screenshot({ path: `${process.env.ENG_GAMES_SHOTS}/daily-archive-result.png` });
  await page.getByRole('button', { name: 'Volver al reto de hoy' }).click();
  await page.getByRole('button', { name: 'Escuchar 0,5 s' }).click();
  await page.getByRole('button', { name: 'Medios graves', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Acertaste en 1 de 4 intentos' })).toBeVisible();
  await expect(page.locator('.daily__grid [data-result="hit"]')).toHaveCount(1);
  await expect(page.locator('.daily__grid [data-result="empty"]')).toHaveCount(3);
});
});

test('Spot opens round 1 from the pair prepared on the start screen and replays the largest change', async ({ page }) => {
  const clips: string[] = [];
  page.on('request', (r) => { if (/\/audio\/.+\.(flac|opus|ogg|mp3|m4a)/.test(r.url())) clips.push(r.url()); });
  await page.goto('/en/challenges/spot-the-compressed');
  // Preparation starts before any press.
  await expect.poll(() => clips.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
  await page.getByRole('button', { name: 'Play 3 pairs' }).click();
  await expect(page.getByText('Round 1 of 3')).toBeVisible({ timeout: 30_000 });
  const moment = page.getByRole('button', { name: 'Hear that moment' });
  await expect(moment).toHaveCount(0); // never before the answer: it would give the round away
  await page.getByRole('button', { name: 'Pick version 1' }).click();
  await moment.click();
  await expect(page.getByRole('button', { name: 'Play version 1' })).toHaveAttribute('aria-pressed', 'true'); // random is pinned: 1 is the compressed one
  await page.getByRole('button', { name: 'Next round' }).click();
  await expect(page.getByText('Round 2 of 3')).toBeVisible({ timeout: 30_000 });
});

test('Spot ramps down the playing version when an answer is picked', async ({ page }) => {
  await page.addInitScript(() => {
    const Node = AudioWorkletNode;
    window.AudioWorkletNode = class extends Node {
      constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
        super(context, name, options);
        this.port.addEventListener('message', (event) => {
          if (event.data.type === 'stopped') document.documentElement.setAttribute('data-game-stop-complete', '');
        });
      }
    };
  });
  await page.goto('/en/challenges/spot-the-compressed');
  await page.getByRole('button', { name: 'Play 3 pairs' }).click();
  const play = page.getByRole('button', { name: 'Play version 1' });
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Pick version 1' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-game-stop-complete', '');
});

test('Frequency hunter shows a miss just outside the tolerance as over 50 cents', async ({ page }) => {
  await page.addInitScript(() => {
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = (array) => {
      if (array instanceof Uint32Array && array.length === 1) { array[0] = 1780; return array; }
      return random(array);
    };
  });
  await page.goto('/en/challenges/frequency-hunter');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const raise = page.getByRole('button', { name: 'Raise my tone by 25 cents' });
  for (let i = 0; i < 3; i++) await raise.click();
  await page.getByRole('button', { name: 'Lock it in' }).click();
  await expect(page.locator('.pitch__gap')).toHaveText(/[-−]50\.16 cents/);
  await expect(page.locator('.pitch__explanation')).toContainText('Not a match this time');
});

for (const stopWith of ['button', 'Escape']) {
  test(`Audio memory cancels the pending melody with ${stopWith} and can replay it`, async ({ page }) => {
    await page.goto('/en/challenges/audio-memory');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await page.getByRole('button', { name: 'Note 2', exact: true }).click();
    const next = page.getByRole('button', { name: 'Next round' });
    // Start and stop within the 700 ms scheduling window, even on a slow test runner.
    await next.evaluate((button, action) => {
      (button as HTMLButtonElement).click();
      const stop = document.querySelector<HTMLButtonElement>('[data-stop-all]')!;
      if (!stop.hasAttribute('data-playing')) throw new Error('Pending melody is missing from Stop all');
      if (action === 'button') stop.click();
      else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    }, stopWith);
    const listen = page.getByRole('button', { name: 'Listen to the melody', exact: true });
    await expect(listen).toBeVisible();
    await expect(page.locator('[data-stop-all]')).toBeHidden();
    await listen.click();
    await expect(page.getByRole('button', { name: 'Note 1', exact: true })).toBeEnabled();
  });
}

test('Sound of the day keeps guesses locked until an unmuted replay', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('labsound.volumeDb', '-60'));
  await page.goto('/en/challenges/sound-of-the-day');
  const clue = page.locator('.daily__play');
  const guess = page.locator('.daily__band').first();
  await clue.click();
  await expect(page.getByText('Sound is muted. Unmute and play again.')).toBeVisible();
  await expect(guess).toBeDisabled();

  await page.locator('.sound-level__toggle').click();
  await page.getByRole('button', { name: 'Unmute', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(guess).toBeDisabled();
  await clue.click();
  await expect(guess).toBeEnabled();
});
