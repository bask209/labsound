import { expect, test } from '@playwright/test';

const jazz = 'jazz-revolution-void';
const xedone = 'electronic-xedone-inter1';
const original = 'https://archive.org/details/RevolutionVoid-ThreadSoul2006';

for (const locale of [
  {
    abx: '/en/challenges/abx', room: '/en/museum/frequency-universe',
    credits: '/en/sample-credits', title: 'Sample credits', sourceLabel: 'Original recording',
    edit: 'LabSound excerpted, resampled, level-adjusted, faded and re-encoded the recording.',
    license: 'https://creativecommons.org/licenses/by/3.0/', caveat: 'repeating high-frequency patterns',
  },
  {
    abx: '/es/retos/abx', room: '/es/museo/universo-de-frecuencias',
    credits: '/es/creditos-de-audio', title: 'Créditos de audio', sourceLabel: 'Grabación original',
    edit: 'LabSound seleccionó el fragmento, lo remuestreó, ajustó su nivel, aplicó fundidos y lo recodificó.',
    license: 'https://creativecommons.org/licenses/by/3.0/deed.es', caveat: 'patrones repetidos en las frecuencias altas',
  },
]) {
  test(`${locale.title} links ABX and Frequency Universe to complete, localized attribution`, async ({ page }) => {
    for (const [path, selector] of [[locale.abx, '#abx-clip'], [locale.room, '#fu-clip']]) {
      await page.goto(path);
      await page.locator(selector).selectOption(jazz);
      const credit = page.locator('.sample-credit');
      await expect(credit).toContainText('Copyright Jonah Dempcy / Revolution Void Records / Cheshire.');
      await expect(credit).toContainText(locale.edit);
      await expect(credit.getByRole('link', { name: locale.sourceLabel })).toHaveAttribute('href', original);
      await expect(credit.getByRole('link', { name: 'CC BY 3.0 Unported' })).toHaveAttribute('href', locale.license);
      if (path === locale.abx) await expect(page.locator(`${selector} option[value="${xedone}"]`)).toHaveCount(0);
      else {
        await page.locator(selector).selectOption(xedone);
        await expect(page.getByRole('note').filter({ hasText: locale.caveat })).toBeVisible();
      }
      await page.getByRole('link', { name: locale.title, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${locale.credits}$`));
      await expect(page.getByRole('heading', { name: locale.title, exact: true })).toBeVisible();
    }

    const credit = page.locator(`#${jazz}`);
    await expect(credit).toContainText(locale.edit);
    for (const [name, url] of [[locale.sourceLabel, original], ['CC BY 3.0 Unported', locale.license]]) {
      // Verify browser navigation without depending on an external network connection.
      await page.route(url, (route) => route.fulfill({ contentType: 'text/plain', body: name }));
      await credit.getByRole('link', { name, exact: true }).click();
      await expect(page).toHaveURL(url);
      await page.goBack();
    }
  });
}

test('the built site returns 404 for a held audio asset and serves the BY notice', async ({ request }) => {
  const held = await request.get('/audio/ambient-rain-street/master.flac');
  expect(held.status()).toBe(404);
  const notice = await request.get(`/audio/${jazz}/LICENSE.txt`);
  expect(notice.status()).toBe(200);
  expect(await notice.text()).toContain('CC BY 3.0 Unported: https://creativecommons.org/licenses/by/3.0/');
});

test('Stereo Detective excludes both mono spot mics from seeded draws', async ({ page }) => {
  await page.addInitScript(() => {
    // The first two draws would select trumpet and flute in the unfiltered listening pool.
    const draws = [10, 0, 0, 11, 1, 1, 8, 2, 0, 9, 3, 1];
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = (array) => {
      if (array instanceof Uint32Array && array.length === 1 && draws.length) {
        array[0] = draws.shift()!;
        return array;
      }
      return random(array);
    };
  });
  const requested = new Set<string>();
  page.on('request', (req) => {
    const match = /^\/audio\/([^/]+)\/master\.flac$/.exec(new URL(req.url()).pathname);
    if (match) requested.add(match[1]);
  });
  await page.goto('/en/challenges/stereo-detective');
  await page.getByRole('button', { name: 'Start four cases' }).click();
  for (let i = 0; i < 4; i++) {
    await expect(page.getByText(`Round ${i + 1} of 4`)).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Version 1 was altered' }).click();
    await page.getByRole('button', { name: 'Folded to mono' }).click();
    // The last of the four rounds now ends the set with "See result" instead of "Next round".
    await page.getByRole('button', { name: i === 3 ? 'See result' : 'Next' }).click();
  }
  expect([...requested]).toEqual([jazz, 'piano-nocturne', 'guitar-spanish-chords-08', 'orchestra-figaro-musopen']);
});

test('an incoming Xedone Lab preset stays available for inspection without a reference', async ({ page }) => {
  await page.addInitScript((clip) => {
    sessionStorage.setItem('labsound.state.lab.preset', JSON.stringify({ clip, b: 'mp3-128' }));
  }, xedone);
  await page.goto('/en/lab');
  await expect(page.locator('#ex-clip')).toHaveValue(xedone);
  const list = page.locator('.lab__list');
  await expect(list.locator('.lab__pick')).toHaveCount(2);
  await expect(list.locator('.lab__pick').first()).toContainText('FLAC · 48 kHz', { timeout: 45_000 });
  await expect(list.locator('.lab__pick').last()).toContainText('MP3 · 48 kHz', { timeout: 45_000 });
  await expect(page.getByRole('note').filter({ hasText: 'repeating high-frequency patterns' })).toBeVisible();
  await expect(page.locator('.lab__compare')).toContainText('This comparison requires a verified lossless reference.');
  await expect(page.locator('.lab__compare')).not.toContainText('Comparing');
  await expect(page.locator('.lab__compare .lab__abx')).toHaveCount(0);
});
