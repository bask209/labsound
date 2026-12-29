import { expect, test, type Page, type Route } from '@playwright/test';

const SHOTS = process.env.FIX_GAMES_SHOTS;
const shot = async (page: Page, name: string, fullPage = false) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }); };
const phone = { width: 390, height: 844 };

/** The first value of every random draw, so the right answers are known. */
const pinRandom = (page: Page, value = 0) => page.addInitScript((pinned) => {
  const random = crypto.getRandomValues.bind(crypto);
  crypto.getRandomValues = (array) => { if (array instanceof Uint32Array && array.length === 1) { array[0] = pinned; return array; } return random(array); };
}, value);

test.describe('touch', () => {
  test.use({ hasTouch: true, viewport: phone });
  test('a double tap answers one step only; the keyboard is never held back', async ({ page }) => {
    await page.goto('/en/challenges/stereo-detective');
    await page.getByRole('button', { name: 'Start four cases' }).click();
    for (const dy of [0, 60, 130]) {
      const answer = page.getByRole('button', { name: 'Version 1 was altered' });
      await expect(answer).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(700); // past the step change and the scroll
      const box = (await answer.boundingBox())!;
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.touchscreen.tap(x, y);
      await page.touchscreen.tap(x, y + dy);
      await expect(page.locator('.game__prompt')).toHaveText('What was done to it?');
      await page.waitForTimeout(500);
      await expect(page.locator('.sd .spot__fb')).toHaveCount(0);
      await page.getByRole('button', { name: 'Folded to mono' }).tap();
      await page.getByRole('button', { name: 'Next round' }).tap();
    }
    // Keys pressed inside the same 400 ms are deliberate: focus has already moved to the new step.
    await page.getByRole('button', { name: 'Version 1 was altered' }).focus({ timeout: 30_000 });
    const settling = await page.evaluate(async () => {
      const press = (name: string) => {
        const button = [...document.querySelectorAll<HTMLButtonElement>('.sd button')].find((b) => b.textContent!.includes(name))!;
        button.focus();
        button.click(); // what Enter does: a click with detail 0, no pointer
      };
      press('Version 1 was altered');
      await new Promise(requestAnimationFrame);
      const during = document.querySelector('.sd')!.hasAttribute('data-settling');
      press('Folded to mono');
      return during;
    });
    expect(settling).toBe(true);
    await expect(page.locator('.sd .game__verdict')).toHaveCount(2);
  });
});

test('Stereo detective judges version and change apart; the pads show what is playing', async ({ page }) => {
  await pinRandom(page); // version 1, channels swapped
  await page.goto('/en/challenges/stereo-detective');
  await page.getByRole('button', { name: 'Start four cases' }).click();
  await expect(page.getByRole('heading', { name: 'Round 1 of 4' })).toBeFocused({ timeout: 30_000 });
  const one = page.getByRole('button', { name: 'Play version 1' }), two = page.getByRole('button', { name: 'Play version 2' });
  await one.click();
  await expect(one).toHaveAttribute('aria-pressed', 'true');
  await two.click();
  await expect(two).toHaveAttribute('aria-pressed', 'true');
  await expect(one).toHaveAttribute('aria-pressed', 'false');
  await shot(page, 'stereo-playing-1280-light');
  await page.getByRole('button', { name: 'Version 1 was altered' }).click();
  await expect(page.locator('.game__prompt')).toBeFocused();
  await page.getByRole('button', { name: 'Folded to mono' }).click();
  const verdicts = page.locator('.sd .game__verdict');
  await expect(verdicts.nth(0)).toContainText('Which versionRight: version 1 was altered.');
  await expect(verdicts.nth(1)).toContainText('Which changeWrong. It was: Left and right swapped.');
  await expect(page.locator('.sd__verdicts')).toBeFocused();
  await expect(two).toHaveAttribute('aria-pressed', 'false');
});

for (const [slug, start, answer] of [
  ['volume-illusion', 'Start five rounds', ['They sound the same', 'Version 1 is louder']],
  ['stereo-detective', 'Start four cases', ['Version 1 was altered', 'Left and right swapped']],
  ['guess-the-codec', 'Start', []],
  ['spot-the-compressed', 'Play 3 pairs', ['Pick version 1']],
] as const) {
  test(`${slug}: losing the connection offers the same round again and keeps the score`, async ({ page }) => {
    await pinRandom(page); // the first answers above are right
    const lose = (route: Route) => route.abort('internetdisconnected');
    // Spot prepares the next pair as soon as a round opens, so its files are cut off from that moment.
    if (slug === 'spot-the-compressed') {
      await page.route(/\/audio\/.+\.(flac|opus|mp3|m4a)/, async (route) => await page.locator('.spot__pair').count() ? lose(route) : route.continue());
    }
    await page.goto(`/en/challenges/${slug}`);
    await page.getByRole('button', { name: start, exact: true }).click();
    await expect(page.getByText(/^Round 1 of/)).toBeVisible({ timeout: 45_000 });
    for (const name of answer) await page.getByRole('button', { name, exact: true }).click();
    if (slug === 'guess-the-codec') await page.locator('.game__options button').first().click();
    const next = page.getByRole('button', { name: 'Next round' });
    await expect(next).toBeVisible();
    if (slug !== 'spot-the-compressed') await page.route('**/audio/**', lose);
    await next.click();
    const alert = page.locator('.game__lost [role=alert]');
    await expect(alert).toContainText('The connection was lost', { timeout: 30_000 });
    await expect(alert).toBeFocused();
    await expect(page.locator('main')).not.toContainText('could not decode');
    if (slug === 'volume-illusion') await shot(page, 'volume-connection-lost-1280-light');
    await page.unrouteAll();
    await page.getByRole('button', { name: 'Try this round again' }).click();
    await expect(page.getByText(/^Round 2 of/)).toBeVisible({ timeout: 45_000 });
    if (slug !== 'volume-illusion') return;
    for (let n = 2; n <= 5; n++) {
      await expect(page.getByText(`Round ${n} of 5`)).toBeVisible({ timeout: 30_000 });
      for (const name of answer) await page.getByRole('button', { name, exact: true }).click();
      await page.getByRole('button', { name: n === 5 ? 'See result' : 'Next round' }).click();
    }
    await expect(page.getByRole('heading', { name: '5 out of 5' })).toBeVisible(); // round 1 still counts
  });
}

test('a game whose recordings never arrive can be retried without a reload', async ({ page }) => {
  await page.route('**/audio/manifest.json', (route) => route.abort('internetdisconnected'));
  await page.goto('/en/challenges/beyond-cd');
  await expect(page.getByRole('alert')).toContainText('the recordings could not load');
  await page.unroute('**/audio/manifest.json');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Start five rounds' })).toBeEnabled();
});

test('Sound of the day resumes at the same try after a reload, and only today', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-16T12:00:00Z')); // the band is Bass
  await page.goto('/en/challenges/sound-of-the-day');
  await page.getByRole('button', { name: 'Play 0.5 s' }).click();
  await page.getByRole('button', { name: 'Mids', exact: true }).click();
  const attempt = page.locator('.daily__attempt');
  await expect(attempt).toContainText('Wrong: Mids is not the part that is left. Try 2 of 4');
  await expect(attempt).toBeFocused();
  await page.reload();
  await expect(attempt).toContainText('Try 2 of 4');
  await expect(page.locator('[data-band=mid]')).toHaveAttribute('data-missed', '');
  await expect(page.getByRole('button', { name: 'Play 1 s' })).toBeEnabled();
  // Archive days start fresh and leave today's tries alone.
  await page.getByText('Puzzle archive', { exact: true }).click();
  await page.getByRole('button', { name: '2026-12-14' }).click();
  await expect(attempt).toHaveText('Try 1 of 4');
  await page.getByRole('button', { name: 'Back to today' }).click();
  await expect(attempt).toContainText('Try 2 of 4');
  await page.clock.setFixedTime(new Date('2026-12-17T00:01:00Z'));
  await page.reload();
  await expect(attempt).toHaveText('Try 1 of 4');
  await page.evaluate(() => localStorage.setItem('labsound.daily', '{broken'));
  await page.reload();
  await expect(attempt).toHaveText('Try 1 of 4');
});

test('Sound of the day: "copied" appears beside the button, on screen', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize(phone);
  await page.clock.setFixedTime(new Date('2026-12-16T12:00:00Z'));
  await page.goto('/en/challenges/sound-of-the-day');
  await page.getByRole('button', { name: 'Play 0.5 s' }).click();
  await page.getByRole('button', { name: 'Bass', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Solved in 1 of 4 tries' })).toBeInViewport();
  const button = page.getByRole('button', { name: 'Copy result' });
  await button.click();
  const copied = page.getByText('Result copied');
  await expect(copied).toBeInViewport({ ratio: 1 });
  const a = (await button.boundingBox())!, b = (await copied.boundingBox())!;
  expect(Math.abs(a.y + a.height / 2 - (b.y + b.height / 2))).toBeLessThan(40);
  await shot(page, 'daily-copied-390-light');
});

test('Codec detective on a phone: full-width chart, stage top in view, every case judged with a reason', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize(phone);
  await page.goto('/en/challenges/codec-detective');
  await page.getByRole('button', { name: 'Open five cases' }).click();
  let previous = '';
  for (let n = 1; n <= 5; n++) {
    const heading = page.getByRole('heading', { name: new RegExp(`Case ${n} of 5`) });
    await expect(heading).toBeFocused({ timeout: 60_000 });
    const title = await heading.innerText();
    expect(title.split('·')[1]).not.toBe(previous.split('·')[1]);
    previous = title;
    await page.waitForTimeout(700);
    await expect(heading).toBeInViewport({ ratio: 1 });
    const chart = page.locator('.cdet canvas');
    await expect(chart).toBeInViewport({ ratio: 1 });
    const card = (await page.locator('.cdet').boundingBox())!, box = (await chart.boundingBox())!;
    expect(box.width).toBeGreaterThan(card.width - 40);
    expect(box.y).toBeGreaterThan(68);
    const options = page.locator('.cdet__options button');
    await expect(options).toHaveCount(4);
    if (n <= 2) await shot(page, `detective-case${n}-390-light`);
    // Decide only from what the page shows: the measured edges and the range beside each suspect.
    const [e, m] = (await page.locator('.cdet__key--edge').innerText()).match(/[\d.]+(?= kHz)/g)!.map(Number);
    const hints = await options.locator('small').allInnerTexts();
    const fitting = hints.slice(0, 3).map((hint, i) => {
      const range = hint.match(/([\d.]+)–([\d.]+)/);
      if (!range) return Math.abs(e - m) <= 0.5 ? i : -1;
      return e >= +range[1] && e <= +range[2] ? i : -1;
    }).filter((i) => i >= 0);
    await options.nth(fitting.length === 1 ? fitting[0] : 3).click();
    await expect(page.locator('.cdet .game__verdict')).toContainText('Right:');
    await page.waitForTimeout(500);
    if (n <= 2) await shot(page, `detective-answer${n}-390-light`);
    await page.getByRole('button', { name: n === 5 ? 'See result' : 'Next round' }).click();
  }
  await expect(page.getByRole('heading', { name: '5 out of 5' })).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(600);
  await shot(page, 'detective-result-390-light');
});

test('Frequency hunter: 25-cent arrows, fine with Shift, − and + buttons, and focus follows the round', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/en/challenges/frequency-hunter');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Round 1 of 5' })).toBeFocused();
  const slider = page.getByRole('slider');
  const hz = async () => Number((await slider.getAttribute('aria-valuetext'))!.replace(/[^\d.]/g, ''));
  const cents = (a: number, b: number) => 1200 * Math.log2(b / a);
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  expect(cents(1000, await hz())).toBeCloseTo(25, 0);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Shift+ArrowUp');
  expect(cents(1000, await hz())).toBeCloseTo(5, 0);
  const before = await hz();
  await page.getByRole('button', { name: 'Lower my tone by 25 cents' }).click();
  expect(cents(before, await hz())).toBeCloseTo(-25, 0);
  await page.getByRole('button', { name: 'Play the hidden tone' }).click();
  await expect(page.getByRole('button', { name: 'Play the hidden tone' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Play the hidden tone' })).toHaveCSS('background-color', 'rgb(255, 225, 77)');
  await shot(page, 'pitch-pressed-1280-dark');
  await page.getByRole('button', { name: 'Lock it in' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toBeFocused();
});

test('Audio memory: the pads stay put when the turn starts', async ({ page }) => {
  await pinRandom(page); // the melody is all note 1, so the first tap is right and the round goes on
  await page.setViewportSize(phone);
  await page.goto('/en/challenges/audio-memory');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const pad = page.getByRole('button', { name: 'Note 1', exact: true });
  await expect(page.getByText('Listen to the melody…')).toBeVisible();
  await page.waitForTimeout(500);
  const top = () => pad.evaluate((element) => Math.round((element.closest('.memory__pads') as HTMLElement).offsetTop));
  const listening = await top();
  await expect(page.getByText('Your turn: repeat it.')).toBeVisible();
  expect(await top()).toBe(listening);
  await pad.click();
  expect(await top()).toBe(listening);
});

test('Endings: "Play again" is the solid button and an unplayed game is named; no claim about chance is made up', async ({ page }) => {
  await pinRandom(page);
  await page.setViewportSize(phone);
  await page.addInitScript(() => localStorage.setItem('labsound.practice', JSON.stringify({ v: 1, runs: [{ game: 'pitch', score: 1, total: 5, at: '2026-12-15T00:00:00Z' }] })));
  await page.goto('/en/challenges/spot-the-compressed');
  await page.getByRole('button', { name: 'Play 3 pairs' }).click();
  for (let n = 1; n <= 3; n++) {
    await expect(page.getByText(`Round ${n} of 3`)).toBeVisible({ timeout: 45_000 });
    await page.getByRole('button', { name: `Pick version ${n === 1 ? 2 : 1}` }).click();
    await expect(page.locator('.game__verdict')).toContainText(n === 1 ? 'Wrong. Version 1' : 'Right! Version 1');
    const right = page.locator('.spot__answer--right');
    await expect(right).toHaveCSS('opacity', '1');
    if (n === 1) { await expect(page.locator('.spot__answer--wrong')).toHaveCSS('opacity', '1'); await shot(page, 'spot-wrong-390-light'); }
    await page.getByRole('button', { name: n === 3 ? 'See result' : 'Next round' }).click();
  }
  const card = page.locator('.game__finish');
  await expect(card.getByRole('heading', { name: '2 out of 3' })).toBeFocused();
  await expect(card.getByRole('heading', { name: '2 out of 3' })).toBeInViewport({ ratio: 1 });
  await expect(card.locator('.game__meaning')).toContainText('Guessing alone gets about 1.5 of 3');
  await expect(card.getByRole('button', { name: 'Play again' })).toHaveClass(/btn--solid/);
  await expect(card.locator('[data-next-game]')).toHaveText('Next game: Guess the codec'); // pitch was already played
  await expect(card.locator('.btn--solid')).toHaveCount(1);
  await page.waitForTimeout(600);
  await shot(page, 'spot-result-390-light');
});

test('Guess the codec: marks at full strength, playing pads, focus on verdict and next round', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/es/retos/adivina-el-codec');
  await page.getByRole('button', { name: 'Empezar' }).click();
  await expect(page.getByRole('heading', { name: 'Ronda 1 de 5' })).toBeFocused({ timeout: 45_000 });
  const clip = await page.locator('.game__clip').innerText();
  const mystery = page.getByRole('button', { name: 'Reproducir la misteriosa' });
  await mystery.click();
  await expect(mystery).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.game__options button').first().click();
  await expect(page.locator('.game__options .is-right')).toHaveCSS('opacity', '1');
  await expect(page.locator('.game__verdict')).toContainText(/Correcto|Incorrecto/);
  await expect(page.locator('.game__verdict')).toBeFocused();
  await page.waitForTimeout(500);
  await shot(page, 'guess-answer-390-es');
  await page.getByRole('button', { name: 'Siguiente ronda' }).click();
  await expect(page.getByRole('heading', { name: 'Ronda 2 de 5' })).toBeFocused({ timeout: 45_000 });
  expect(await page.locator('.game__clip').innerText()).not.toBe(clip);
});

test('a muted recorded game pad requires an explicit unmuted replay before scoring', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('labsound.volumeDb', '-60'));
  await page.goto('/en/challenges/volume-illusion');
  await page.getByRole('button', { name: 'Start five rounds' }).click();
  const play = page.getByRole('button', { name: 'Play version 1' });
  const answer = page.getByRole('button', { name: 'They sound the same' });
  await play.click();
  await expect(page.getByText('Sound is muted. Unmute and play again.')).toBeVisible();
  await expect(answer).toBeDisabled();
  await page.locator('.sound-level__toggle').click();
  await page.getByRole('button', { name: 'Unmute', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(answer).toBeDisabled();
  await play.click();
  await expect(answer).toBeEnabled();
});
