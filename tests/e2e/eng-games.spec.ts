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

test('Audio memory compares the exact miss and waits for the next melody gesture', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/challenges/audio-memory');
  await page.getByText('Easy', { exact: true }).click();
  await expect(page.getByText('The melodies grow from 2 to 4 notes.')).toBeVisible();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  for (let n = 1; n <= 5; n++) {
    await expect(page.getByText(`Round ${n} of 5`)).toBeVisible();
    await expect(page.getByText('Your turn: repeat it.')).toBeVisible();
    for (let i = 0; i < 2 + Math.floor((n - 1) / 2); i++) await page.getByRole('button', { name: n === 1 ? 'Note 2' : 'Note 1', exact: true }).click();
    if (n === 1) {
      await expect(page.getByRole('status')).toContainText('The melody played 1; you played 2');
      await expect(page.locator('.memory__step--miss')).toHaveText(['1', '2']);
      const replay = page.getByRole('button', { name: 'Replay your notes' });
      await replay.click();
      await expect(replay).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Escape');
      await expect(replay).toHaveAttribute('aria-pressed', 'false');
    }
    await page.getByRole('button', { name: n === 5 ? 'See result' : 'Next round' }).click();
    if (n < 5) {
      await expect(page.getByRole('button', { name: 'Note 1', exact: true })).toBeDisabled();
      await page.getByRole('button', { name: 'Listen to the melody' }).click();
    }
  }
  await expect(page.locator('.game__finish')).toContainText('4 out of 5');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('labsound.practice')!).runs[0]))
    .toMatchObject({ game: 'memory', score: 4, total: 5, level: 'easy' });
});
