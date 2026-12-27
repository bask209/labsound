import { test, expect } from '@playwright/test';

/** Regressions for the UX review findings #9, #10 and #15 (audio ownership and selection state). */

test('Level Lab: Stop All while Listen is still starting keeps it silent (review #9)', async ({ page }) => {
  await page.goto('/en/museum/loudness-illusion');
  const ll = page.locator('.ll'); await ll.scrollIntoViewIfNeeded();
  await expect(ll.locator('.ll__verdict')).toContainText('Nothing reaches the ceiling', { timeout: 30_000 });
  const listen = ll.getByRole('button', { name: 'Listen at this setting' });
  // Same task: Listen starts its asynchronous engine and slot load, then Stop All lands before it can play.
  await page.evaluate(() => {
    (document.querySelector('.ll .ll__controls .btn') as HTMLButtonElement).click();
    (document.querySelector('[data-stop-all]') as HTMLButtonElement).click();
  });
  await page.waitForTimeout(2500);
  await expect(listen).toBeVisible();
  await expect(page.locator('[data-stop-all]')).not.toHaveAttribute('data-playing', '');
  // and it still works afterwards
  await listen.click();
  await expect(ll.getByRole('button', { name: 'Stop' })).toBeVisible();
});

test('Level Lab: changing the recording while Listen is starting cancels the old start (review #9)', async ({ page }) => {
  await page.goto('/en/museum/loudness-illusion');
  const ll = page.locator('.ll'); await ll.scrollIntoViewIfNeeded();
  await expect(ll.locator('.ll__verdict')).toContainText('Nothing reaches the ceiling', { timeout: 30_000 });
  const other = await ll.locator('#ll-clip option').evaluateAll((os) => (os as HTMLOptionElement[]).map((o) => o.value).find((v) => v !== 'jazz-trio'));
  expect(other).toBeTruthy();
  await page.evaluate((v) => {
    (document.querySelector('.ll .ll__controls .btn') as HTMLButtonElement).click();
    const sel = document.querySelector('#ll-clip') as HTMLSelectElement;
    sel.value = v!; sel.dispatchEvent(new Event('change', { bubbles: true }));
  }, other);
  await expect(ll.locator('.ll__verdict')).not.toContainText('Loading', { timeout: 30_000 });
  await page.waitForTimeout(2000);
  await expect(ll.getByRole('button', { name: 'Listen at this setting' })).toBeVisible();
  await expect(page.locator('[data-stop-all]')).not.toHaveAttribute('data-playing', '');
});

test('Lossy room: a new codec on the ladder replaces the one playing, it does not keep sounding (review #10)', async ({ page }) => {
  await page.goto('/en/museum/lossy');
  await page.locator('.lc').scrollIntoViewIfNeeded();
  const play = page.locator('.lc__play');
  await expect(page.getByTestId('lossy-full')).toBeAttached({ timeout: 45_000 });
  await expect(play).toBeEnabled();
  await page.locator('.lc__slots [role=radio]').nth(1).click(); // plays when stopped
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  const before = await page.locator('#lc-var').inputValue();
  const rung = page.locator('.fz__ticks button[aria-pressed="false"]').first();
  await rung.click();
  await expect(page.locator('#lc-var')).not.toHaveValue(before);
  // The replacement is loaded and resumes; the deck shows it playing (identity of what is heard = what is shown).
  await expect(page.locator('.lc__play')).toHaveAttribute('aria-pressed', 'true', { timeout: 45_000 });
  await expect(page.locator('[data-stop-all]')).toHaveAttribute('data-playing', '');
  await page.locator('.lc__play').click();
  await expect(page.locator('.lc__play')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-stop-all]')).not.toHaveAttribute('data-playing', '');
});

test('Lossy room: Pause pressed while the next version takes over stays paused', async ({ page }) => {
  await page.goto('/en/museum/lossy');
  const play = page.locator('.lc__play');
  await expect(page.getByTestId('lossy-full')).toBeAttached({ timeout: 45_000 });
  await page.locator('.lc__slots [role=radio]').nth(1).click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  // Press Pause in the same task in which the deck shows the new version, before it can sound.
  await page.evaluate(() => {
    const readout = document.querySelector('.rooms-b-console')!;
    const shown = readout.textContent!.match(/averages [\d,.]+ kbps/)![0];
    new MutationObserver((_, observer) => {
      if (readout.textContent!.includes(shown)) return;
      observer.disconnect();
      const button = document.querySelector<HTMLButtonElement>('.lc__play')!;
      (window as any).pausedWhile = button.getAttribute('aria-pressed');
      button.click();
    }).observe(readout, { childList: true, subtree: true, characterData: true });
  });
  await page.locator('.fz__ticks button[aria-pressed="false"]').first().click();
  // The readout also changes while the version is being prepared: wait for the press itself.
  await expect.poll(() => page.evaluate(() => (window as any).pausedWhile), { timeout: 45_000 }).toBe('true');
  await page.waitForTimeout(1500);
  await expect(play).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-stop-all]')).not.toHaveAttribute('data-playing', '');
});

test('PCM staircase: the selected sample stays on screen when the density drops (review #15)', async ({ page }) => {
  await page.goto('/en/museum/lossless');
  const spc = page.locator('#fmt-spc');
  await spc.scrollIntoViewIfNeeded();
  await spc.fill('32');
  const chart = page.getByRole('img', { name: /Sampled wave with/ });
  await chart.focus();
  for (let i = 0; i < 70; i++) await page.keyboard.press('ArrowRight');
  await expect(chart).toHaveAttribute('aria-label', /Selected sample 65 is stored as level -?\d+\./);
  await spc.fill('3');
  await expect(chart).toHaveAttribute('aria-label', /3 samples per cycle\. Selected sample 7 is stored as level -?\d+\./);
  await chart.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(chart).toHaveAttribute('aria-label', /Selected sample 6 is stored/);
});
