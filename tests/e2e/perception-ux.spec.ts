import { test, expect, type Page } from '@playwright/test';

/** Perception staircase: honest feedback, every reversal on the chart, scoped shortcuts (Astra UX review #7, #12). */
async function firstAlwaysHigher(page: Page) {
  await page.addInitScript(() => {
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = (array) => {
      const values = random(array);
      if (values instanceof Uint8Array && values.length === 1) values[0] = 0; // the first tone is always the higher one
      return values;
    };
  });
}

test('feedback states the real two-down-one-up step, and the final chart circles every reversal', async ({ page }) => {
  test.setTimeout(90_000);
  await firstAlwaysHigher(page);
  await page.goto('/en/museum/perception');
  const task = page.locator('section[aria-labelledby="pt"]');
  await task.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.perception-b-practice')).toBeHidden();
  const first = task.getByRole('button', { name: 'First', exact: true });
  const fb = task.locator('.pc__fb');
  for (let trial = 0; trial < 14; trial++) {
    const right = trial % 3 !== 2;
    await expect(first).toHaveAttribute('aria-disabled', 'false', { timeout: 10_000 });
    await page.keyboard.press(right ? '1' : '2');
    if (trial === 0) await expect(fb).toHaveText('Right. One more right answer in a row makes it harder.');
    if (trial === 1) await expect(fb).toHaveText('Right. The next one is harder.');
    if (trial === 2) await expect(fb).toHaveText('Not this time: it was the first. The next one is easier.');
  }
  const result = task.getByRole('status');
  await expect(result).toContainText('Reversals: 8 (6 usable, 6 needed).');
  // One stamp moment only: the global toast. No inline message in the room.
  await expect(result).not.toContainText('Room stamp earned');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('labsound.progress') ?? '{}').stamps?.['exhibit.perception'])).toEqual(expect.any(String));
  await expect(page.locator('.perception-b-practice')).toBeVisible();
  await expect(result.locator('.sct__rev')).toHaveCount(8); // including the reversal that ended the run
});

test('perception shortcuts leave other controls alone: Space on Stop all stops, it does not replay', async ({ page }) => {
  await firstAlwaysHigher(page);
  await page.goto('/en/museum/perception');
  const task = page.locator('section[aria-labelledby="pt"]');
  await task.getByRole('button', { name: 'Start', exact: true }).click();
  // While the first pair is still playing, keyboard focus moves to Stop all and Space activates it natively.
  const stop = page.locator('[data-stop-all]').first();
  await stop.focus();
  await page.keyboard.press('Space');
  await expect(task.locator('.pc__fb')).toHaveText(/Paused/);
  // Digits typed into the equipment field never answer.
  await task.getByRole('button', { name: 'Play again' }).click();
  const first = task.getByRole('button', { name: 'First', exact: true });
  await expect(first).toHaveAttribute('aria-disabled', 'false', { timeout: 10_000 });
  const field = page.locator('.pc__equip input');
  await field.focus();
  await page.keyboard.type('12');
  await expect(field).toHaveValue('12');
  await expect(first).not.toHaveClass(/is-right|is-wrong/);
  // With a dialog open, answer keys do nothing either.
  await page.locator('[data-settings-open]').click();
  await expect(page.locator('dialog[data-settings]')).toBeVisible();
  await page.keyboard.press('1');
  await page.keyboard.press('Escape');
  await expect(first).not.toHaveClass(/is-right|is-wrong/);
  // From the experiment itself, the shortcut answers.
  await task.locator('.pc__pads').focus();
  await page.keyboard.press('1');
  await expect(first).toHaveClass(/is-right/);
});

test('a muted staircase pair needs an unmuted replay before it can be answered', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('labsound.volumeDb', '-60'));
  await page.goto('/en/museum/perception');
  const task = page.locator('section[aria-labelledby="pt"]');
  const first = task.getByRole('button', { name: 'First', exact: true });
  await task.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(task.locator('.pc__fb')).toHaveText('Sound is muted. Unmute and play again.');
  await expect(first).toHaveAttribute('aria-disabled', 'true');
  await page.locator('.sound-level__toggle').click();
  await page.getByRole('button', { name: 'Unmute', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(first).toHaveAttribute('aria-disabled', 'true');
  await task.getByRole('button', { name: 'Play again' }).click();
  await expect(first).toHaveAttribute('aria-disabled', 'false');
});
