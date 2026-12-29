import { test, expect, type Page } from '@playwright/test';

const SHOTS = process.env.ENG_SHOTS;
const seed = (page: Page) => page.addInitScript(() => {
  if (sessionStorage.getItem('seeded')) return;
  sessionStorage.setItem('seeded', '1');
  const d = (n: number) => new Date(Date.UTC(2026, 11, 10 - n, 12)).toISOString();
  localStorage.setItem('labsound.progress', JSON.stringify({ v: 1, stamps: { 'exhibit.waves': d(3), 'exhibit.fourier': d(2), 'exhibit.lossy': d(1) } }));
  localStorage.setItem('labsound.practice', JSON.stringify({ v: 1, runs: [
    { game: 'spot', score: 7, total: 10, at: d(1) }, { game: 'spot', score: 5, total: 10, at: d(2) }, { game: 'pitch', score: 3, total: 5, at: d(3) },
  ] }));
});
/** Put two finished, non-imported blind runs straight into the local results database, then reload. */
async function seedAbx(page: Page, path: string, includeNull = false) {
  await page.goto(path);
  // Opening the database before the page has created its stores would leave it empty.
  await page.waitForFunction(async () => (await indexedDB.databases()).some((db) => db.name === 'labsound' && db.version === 3));
  await page.evaluate((withNull) => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('labsound', 3);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result; const tx = db.transaction('results', 'readwrite'); const st = tx.objectStore('results');
      st.put({ id: 'a1', config: { id: 'a1' }, schema: 1, status: 'completed', n: 10, correct: 8, pValue: 56 / 1024, savedAt: '2026-12-09T10:00:00.000Z' });
      st.put({ id: 'a2', config: { id: 'a2' }, schema: 1, status: 'completed', n: 16, correct: 9, pValue: 0.4018, savedAt: '2026-12-08T10:00:00.000Z' });
      if (withNull) st.put({ id: 'null-perfect', config: { id: 'null-perfect' }, schema: 1, status: 'completed', n: 16, correct: 16, pValue: 1 / 65536, nullTest: true, savedAt: '2026-12-10T10:00:00.000Z' });
      tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => reject(tx.error);
    };
  }), includeNull);
  await page.reload();
}
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('My Results leads with Your ears: passport, practice, share card, no overflow', async ({ page }) => {
  await seed(page);
  await seedAbx(page, '/en/my-results');
  await expect(page.getByRole('heading', { name: 'Your ears' })).toBeVisible();
  await expect(page.locator('.ears__list li').filter({ hasText: '8 of 10 right' })).toContainText('Guessing would score about 5 of 10');
  await page.locator('.ears__list li').filter({ hasText: '8 of 10 right' }).getByRole('button', { name: 'Make a card' }).click();
  await expect(page.locator('.sharecard__canvas')).toBeVisible();
  if (SHOTS) await page.locator('.sharecard__canvas').screenshot({ path: `${SHOTS}/card-blind.png` });
  await page.locator('.sharecard__box').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText('3 of 12 rooms stamped')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Practice' })).toBeVisible();
  await expect(page.locator('.ears__list li').filter({ hasText: 'Spot the compressed version' })).toContainText('Best 7 of 10');
  await expect(page.locator('.ears__list').getByRole('link', { name: 'Spot the compressed version' })).toHaveAttribute('href', /^\/en\/challenges\//);
  await expect(page.getByRole('link', { name: /^Next: / })).toBeVisible();
  // The heading comes before the setups form.
  const ears = await page.locator('.ears').boundingBox(); const setups = await page.locator('.setups').boundingBox();
  expect(ears!.y).toBeLessThan(setups!.y);
  // Share card draws locally and offers a download of a real PNG.
  await page.locator('.ears__list li').filter({ hasText: 'Spot the compressed version' }).getByRole('button', { name: 'Make a card' }).click();
  const canvas = page.locator('.sharecard__canvas');
  await expect(canvas).toBeVisible();
  const requests: string[] = []; page.on('request', (r) => { if (!r.url().startsWith('blob:') && !r.url().startsWith('data:')) requests.push(r.url()); });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download PNG' }).click()]);
  expect(dl.suggestedFilename()).toMatch(/\.png$/);
  expect(requests).toEqual([]);
  expect(await canvas.evaluate((c: HTMLCanvasElement) => c.width)).toBe(1080);
  await shot(page, 'results-desktop');
  expect(await noOverflow(page)).toBe(true);
});

test('Delete all results also clears the passport and practice stores; the note says so', async ({ page }) => {
  await seed(page);
  await page.goto('/en/my-results');
  await expect(page.getByText('3 of 12 rooms stamped')).toBeVisible();
  await page.getByText('Manage data').click();
  await expect(page.locator('.results__deletenote')).toContainText('stamps and practice scores');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Delete all results' }).click();
  await expect(page.getByRole('status')).toContainText('All results were deleted');
  expect(await page.evaluate(() => [localStorage.getItem('labsound.progress'), localStorage.getItem('labsound.practice')])).toEqual([null, null]);
  await expect(page.getByText('No results yet.').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete all results' })).toHaveCount(0);
});

test('empty state is one invitation with one button (EN and ES)', async ({ page }) => {
  await page.goto('/en/my-results');
  await expect(page.locator('.ears__invite a.btn')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Your ears' })).toBeVisible();
  // Everything else waits behind two closed disclosures, and there is nothing to delete.
  await expect(page.locator('.results details[open]')).toHaveCount(0);
  await expect(page.locator('button', { hasText: 'Import results (JSON)' })).toBeHidden();
  await page.getByText('Manage data').click();
  await expect(page.locator('button', { hasText: 'Import results (JSON)' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete all results' })).toHaveCount(0);
  await shot(page, 'results-empty');
  await page.goto('/es/mis-resultados');
  await expect(page.getByText('Todavía no hay resultados')).toBeVisible();
});

test('phone: rows stack and nothing scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await seed(page);
  await seedAbx(page, '/es/mis-resultados');
  await expect(page.getByRole('heading', { name: 'Tus oídos' })).toBeVisible();
  await expect(page.getByText('3 de 12 salas selladas')).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
  await shot(page, 'results-phone-es');
});

function stereoWav(seconds = 3, rate = 44100): Buffer {
  const frames = seconds * rate, buf = Buffer.alloc(44 + frames * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(buf.length - 8, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 4, 28);
  buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(frames * 4, 40);
  for (let i = 0; i < frames; i++) {
    buf.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / rate) * 9000), 44 + i * 4);
    buf.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 660 * i / rate) * 9000), 46 + i * 4);
  }
  return buf;
}

for (const [w, h] of [[1440, 900], [390, 844]] as const) {
  test(`Lab shows "Your file in five numbers" right after a file decodes (${w}x${h})`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto('/en/lab');
    await page.locator('.lab input[type=file]').first().setInputFiles({ name: 'secret-name.wav', mimeType: 'audio/wav', buffer: stereoWav() });
    const card = page.getByTestId('file-five');
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(card).toContainText('Your file in five numbers');
    await expect(card.locator('.five__num').nth(0)).toContainText('LUFS', { timeout: 30_000 });
    await expect(card.locator('.five__num').nth(1)).toContainText('dBTP');
    await expect(card.locator('.five__num').nth(2)).toContainText('kHz', { timeout: 30_000 });
    await expect(card.locator('.five__num').nth(3)).toContainText('%');
    await expect(card).not.toContainText('secret-name');
    expect(await noOverflow(page)).toBe(true);
    await shot(page, `lab-five-${w}`);
  });
}

test('My Results localizes a perfect-score probability and labels null share cards', async ({ page }) => {
  await seedAbx(page, '/en/my-results', true);
  const row = page.locator('.ears__list li').filter({ hasText: '16 of 16 right' });
  await expect(row).toContainText('<0.1%');
  await expect(row).toContainText('Null test (A and B identical)');
  await row.getByRole('button', { name: 'Make a card' }).click();
  await expect(row.getByRole('img', { name: /Null test/ })).toBeVisible();
  await page.goto('/es/mis-resultados');
  await expect(page.locator('.ears__list li').filter({ hasText: '16 aciertos de 16' })).toContainText(/<0,1\s*%/);
});
