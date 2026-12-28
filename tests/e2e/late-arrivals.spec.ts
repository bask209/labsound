import { expect, test } from '@playwright/test';
import { wavPair } from './audio-harness/wav-pair';

/** Things that finish loading late must not undo what the visitor did in the meantime. */

test('Ear Tricks: Escape cancels a sound whose recording is still loading', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/audio/piano-bach-ishizaka/**', async (route) => { await held; await route.continue(); });
  await page.goto('/en/challenges/ear-tricks#reverse');
  const play = page.locator('#reverse [data-play]');
  await play.click();
  await expect(play).toHaveAttribute('aria-label', 'Stop');
  await page.keyboard.press('Escape');
  await expect(play).toHaveAttribute('aria-label', 'Play');
  const loaded = page.waitForResponse('**/audio/piano-bach-ishizaka/**');
  release();
  await loaded;
  await page.waitForTimeout(1500);
  await expect(play).toHaveAttribute('aria-label', 'Play');
  await expect(page.locator('html')).not.toHaveClass(/sounding/);
});

test('Ear Tricks: Next moves the keyboard to a card that is already open', async ({ page }) => {
  await page.goto('/en/challenges/ear-tricks');
  for (const id of ['clicks', 'hole']) {
    const card = page.locator(`#${id}`);
    await card.evaluate((e) => e.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await card.locator('[data-play]').click();
    await expect(card.locator('[data-answer="0"]')).toHaveAttribute('aria-disabled', 'false', { timeout: 20_000 });
    await card.locator('[data-answer="0"]').click();
  }
  await page.locator('#clicks [data-next]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#hole [data-again]')).toBeFocused();
});

test('the sound level is one setting for every open tab', async ({ page, context }) => {
  await page.goto('/en/challenges/ear-tricks');
  const other = await context.newPage();
  await other.goto('/en');
  await other.locator('.sound-level__toggle').click();
  await other.locator('[data-sound-mute]').click();
  await expect(page.locator('[data-sound-level]')).toHaveAttribute('data-muted', '');
  await other.locator('[data-sound-mute]').click();
  await expect(page.locator('[data-sound-level]')).not.toHaveAttribute('data-muted', '');
});

test('Audio Lab: an example pair that arrives late does not replace the files just opened', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.addInitScript(() => sessionStorage.setItem('labsound.state.lab.preset', JSON.stringify({ clip: 'jazz-trio', b: 'mp3-128' })));
  await page.route('**/manifest.json', async (route) => { await held; await route.continue(); });
  await page.goto('/en/lab');
  await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
  await page.locator('#lab-file-input').setInputFiles({ name: 'mine.wav', mimeType: 'audio/wav', buffer: wavPair()[0] });
  await expect(page.getByText('mine.wav').first()).toBeVisible();
  const loaded = page.waitForResponse('**/manifest.json');
  release();
  await loaded;
  await page.waitForTimeout(1000);
  await expect(page.getByText('mine.wav').first()).toBeVisible();
});

test('ABX: choosing another file while one is still being read keeps the newer one', async ({ page }) => {
  await page.goto('/en/challenges/abx');
  await page.getByRole('button', { name: 'Your own two files' }).click();
  const [first, second] = wavPair(20);
  await page.getByLabel('File for A').evaluate(async (input: HTMLInputElement, [a, b]) => {
    for (const [name, data] of [['older.wav', a], ['newer.wav', b]] as const) {
      const files = new DataTransfer();
      files.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type: 'audio/wav' }));
      input.files = files.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }, [first.toString('base64'), second.toString('base64')] as const);
  await expect(page.getByText('newer.wav', { exact: false })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('older.wav', { exact: false })).toHaveCount(0);
});
