import { test, expect, type Page } from '@playwright/test';
import { wavPair } from './audio-harness/wav-pair';
import { holdIsland } from './audio-harness/hold-island';

/** Guided ABX flow (ux/abx): stepper, lit pads, timeline, scoped shortcuts, results chart, refusal help. */
async function toTrial(page: Page, path = '/en/challenges/abx') {
  await page.goto(path);
  await page.selectOption('#abx-n', '10');
  await expect(page.locator('.abx-steps [aria-current="step"]')).toContainText(/Choose what to compare|Elige qué comparar/);
  await page.locator('.abx-go .btn--solid').click();
  await expect(page.locator('.abx__checks')).toBeVisible({ timeout: 45_000 });
  await expect(page.locator('.abx-steps [aria-current="step"]')).toContainText(/Quick setup check|Revisión rápida/);
  await expect(page.locator('#abx-begin-why')).toContainText('0 of 3');
  for (const box of await page.locator('.abx__checks input').all()) await box.check();
  await expect(page.locator('#abx-begin-why')).toHaveCount(0);
  await page.getByRole('button', { name: 'Begin test' }).click();
  await expect(page.getByRole('heading', { name: 'Trial 1 of 10' })).toBeVisible();
}

test('ABX trial: the pressed pad lights up, a second press pauses, and Space toggles playback', async ({ page }) => {
  await toTrial(page);
  await expect(page.locator('.abx-steps [aria-current="step"]')).toContainText('Listen and answer');
  const x = page.getByRole('button', { name: 'Play X' });
  await x.click();
  await expect(x).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Play A' })).toHaveAttribute('aria-pressed', 'false');
  await x.click();
  await expect(x).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#abx-h').focus();
  await page.keyboard.press('Space');
  await expect(x).toHaveAttribute('aria-pressed', 'true'); // resumes the last pad
  await page.keyboard.press('Space');
  await expect(x).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('b');
  await expect(page.getByRole('button', { name: 'Play B' })).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-stop-all]').click();
});

test('ABX trial: timeline seeks, loops a region by keyboard, and nothing reveals X', async ({ page }) => {
  await toTrial(page);
  const head = page.getByRole('slider', { name: 'Position' });
  await expect(head).toBeVisible();
  await head.focus();
  await page.keyboard.press('End');
  await page.keyboard.press('Home');
  await expect(head).toHaveAttribute('aria-valuetext', /^0[.,]0 s$/);
  await page.getByRole('button', { name: 'Loop a section' }).click();
  await expect(page.locator('.abx-tl__loop')).toHaveAttribute('aria-pressed', 'true');
  const start = page.getByRole('slider', { name: 'Loop start' });
  await start.focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect(start).toHaveAttribute('aria-valuetext', /^1[.,]0 s$/);
  await expect(page.locator('.abx-tl__loop')).toContainText(/Looping 1[.,]0/);
  const html = await page.locator('.abx').innerHTML();
  for (const leak of ['MP3', 'FLAC', 'kbps', 'XA', 'XB', 'xIs', 'correct']) expect(html).not.toContain(leak);
  await page.getByRole('button', { name: 'Play X' }).click();
  await page.getByRole('button', { name: 'X is A' }).click();
  await expect(page.getByRole('heading', { name: 'Trial 2 of 10' })).toBeVisible();
  await expect(page.locator('.abx-trial__count')).toHaveText('1 answered, 9 to go');
  await expect(page.locator('.abx-prog i.is-done')).toHaveCount(1);
});

test('seeking forward while X plays never counts as listening (Astra UX review #2)', async ({ page }) => {
  await toTrial(page);
  const answerA = page.getByRole('button', { name: 'X is A' });
  // Everything runs inside the page so the real listening time stays well under the 0.5 s gate:
  // start X, then jump the playhead forward six times by 0.1 s (0.6 s of timeline) and pause.
  const listenedMs = await page.evaluate(async () => {
    const pad = [...document.querySelectorAll<HTMLButtonElement>('.abx-pad')].find((b) => b.textContent?.includes('Play X'))!;
    const head = document.querySelector<HTMLElement>('.abx-tl__head')!;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    pad.click();
    const t0 = performance.now();
    while (pad.getAttribute('aria-pressed') !== 'true' && performance.now() - t0 < 2000) await wait(5);
    const started = performance.now();
    await wait(60);
    for (let i = 0; i < 6; i++) {
      head.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      await wait(40);
    }
    pad.click(); // pause
    return performance.now() - started;
  });
  test.skip(listenedMs > 400, `the page was too slow to stay under the gate (${Math.round(listenedMs)} ms)`);
  await expect(page.getByRole('button', { name: 'Play X' })).toHaveAttribute('aria-pressed', 'false');
  expect(Number(await page.getByRole('slider', { name: 'Position' }).getAttribute('aria-valuenow'))).toBeGreaterThan(0.5 * 44100);
  await page.waitForTimeout(800);
  await expect(answerA).toBeDisabled();
  await expect(page.locator('#abx-gate')).toContainText('0.5');
  // Real listening still opens the answers.
  await page.getByRole('button', { name: 'Play X' }).click();
  await expect(answerA).toBeEnabled();
});

test('a new run never inherits the previous run\'s loop (Astra UX review #5)', async ({ page }) => {
  await toTrial(page);
  await page.getByRole('button', { name: 'Loop a section' }).click();
  const start = page.getByRole('slider', { name: 'Loop start' });
  await start.focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect(page.locator('.abx-tl__loop')).toContainText(/Looping 1[.,]0/);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Discard this test' }).click();
  await expect(page.getByRole('button', { name: 'Load and check' })).toBeVisible();
  // same clip, same rate and duration: the old loop must not come back
  await page.getByRole('button', { name: 'Load and check' }).click();
  await expect(page.locator('.abx__checks')).toBeVisible({ timeout: 45_000 });
  for (const box of await page.locator('.abx__checks input').all()) await box.check();
  await page.getByRole('button', { name: 'Begin test' }).click();
  await expect(page.getByRole('heading', { name: 'Trial 1 of 10' })).toBeVisible();
  await expect(page.locator('.abx-tl__loop')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('slider', { name: 'Loop start' })).toHaveAttribute('aria-valuetext', /^0[.,]0 s$/);
  await expect(page.getByRole('slider', { name: 'Position' })).toHaveAttribute('aria-valuetext', /^0[.,]0 s$/);
});

test('ABX shortcuts ignore other controls and open dialogs (audit M10)', async ({ page }) => {
  await toTrial(page);
  await page.getByRole('button', { name: 'Play X' }).click();
  await expect(page.getByRole('button', { name: 'X is A' })).toBeEnabled();
  await page.getByRole('button', { name: 'Play X' }).click(); // pause
  await expect(page.getByRole('button', { name: 'Play X' })).toHaveAttribute('aria-pressed', 'false');
  // with the settings dialog open, 1 does not answer and X does not play
  await page.locator('[data-settings-open]').click();
  await expect(page.locator('dialog[data-settings]')).toBeVisible();
  await page.keyboard.press('1');
  await page.keyboard.press('x');
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[data-settings]')).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Trial 1 of 10' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play X' })).toHaveAttribute('aria-pressed', 'false');
  // Space on a focused control outside the test keeps its native action
  await page.locator('[data-settings-open]').focus();
  await page.keyboard.press('Space');
  await expect(page.locator('dialog[data-settings]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Play X' })).toHaveAttribute('aria-pressed', 'false');
  // the answer shortcut still works from the test itself
  await page.locator('#abx-h').focus();
  await page.keyboard.press('1');
  await expect(page.getByRole('heading', { name: 'Trial 2 of 10' })).toBeVisible();
});

test('ABX results show the score against the guessing distribution with a plain verdict', async ({ page }) => {
  await toTrial(page);
  for (let i = 0; i < 10; i++) {
    await page.getByRole('button', { name: 'Play X' }).click();
    await page.getByRole('button', { name: i % 2 ? 'X is A' : 'X is B' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Test complete' })).toBeVisible();
  await expect(page.locator('.abx-steps li.is-done')).toHaveCount(3);
  await expect(page.locator('.abx-chart svg[role="img"]')).toBeVisible();
  await expect(page.locator('.abx-chart__bar')).toHaveCount(11);
  await expect(page.locator('.abx-chart__bar.is-you')).toHaveCount(1);
  await expect(page.locator('.abx-verdict__head')).toHaveText(/evidence/i);
  await expect(page.locator('.abx-crit')).toContainText('9 or more right');
  await expect(page.locator('.abx-pline')).toContainText('p-value');
});

test('ABX refusal explains what to do next and offers the library instead', async ({ page }) => {
  const [a] = wavPair();
  const inv = Buffer.from(a);
  for (let i = 44; i + 1 < inv.length; i += 2) inv.writeInt16LE(Math.max(-32767, -inv.readInt16LE(i)), i);
  await page.goto('/en/challenges/abx');
  await page.getByRole('button', { name: 'Your own two files' }).click();
  await page.getByLabel('File for A').setInputFiles({ name: 'a.wav', mimeType: 'audio/wav', buffer: a });
  await page.getByLabel('File for B').setInputFiles({ name: 'inverted.wav', mimeType: 'audio/wav', buffer: inv });
  await expect(page.getByText('inverted.wav')).toBeVisible();
  await page.getByRole('button', { name: 'Load and check' }).click();
  await expect(page.getByRole('alert')).toContainText('polarity inverted', { timeout: 30_000 });
  await expect(page.locator('.abx-refusal')).toContainText('Invert the polarity of one file');
  await page.getByRole('button', { name: 'Use our recordings instead' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('#abx-clip')).toBeVisible();
});

test.describe('phone width', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('the trial transport and answers fit without horizontal scroll', async ({ page }) => {
    await toTrial(page);
    for (const el of await page.locator('.abx-pad, .abx__answer, .abx-tl__track, .abx-transport__play').all()) {
      const box = (await el.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
});

test('a null test with a high score shows a setup warning, never audible discrimination (audit N5)', async ({ page }) => {
  // Test hook: every hidden draw is 0, so X is always A; answering "X is A" scores 10 of 10.
  await page.addInitScript(() => {
    const real = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = ((arr: any) => (arr instanceof Uint32Array && arr.length === 1 ? (arr[0] = 0, arr) : real(arr))) as any;
  });
  await page.goto('/en/challenges/abx');
  await page.selectOption('#abx-var', 'flac');
  await page.selectOption('#abx-n', '10');
  await page.getByRole('button', { name: 'Load and check' }).click();
  await expect(page.locator('.abx__checks')).toBeVisible({ timeout: 45_000 });
  for (const box of await page.locator('.abx__checks input').all()) await box.check();
  await page.getByRole('button', { name: 'Begin test' }).click();
  for (let i = 0; i < 10; i++) {
    await page.getByRole('button', { name: 'Play X' }).click();
    await page.getByRole('button', { name: 'X is A' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Test complete' })).toBeVisible();
  await expect(page.locator('.abx__score')).toContainText('10 of 10');
  await expect(page.locator('.abx-verdict__head')).toHaveText(/Setup warning/);
  await expect(page.locator('.abx-result, .abx--result')).toContainText('does not show audible discrimination');
  await expect(page.locator('.abx--result')).not.toContainText('You probably could tell');
  await expect(page.locator('.abx--result')).not.toContainText('evidence you can hear');
});

test('two files with different bytes but identical PCM are a null test (Astra UX review #4)', async ({ page }) => {
  await page.addInitScript(() => {
    const real = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = ((arr: any) => (arr instanceof Uint32Array && arr.length === 1 ? (arr[0] = 0, arr) : real(arr))) as any;
  });
  const [a] = wavPair();
  // The same samples with an extra metadata chunk: a different file hash, identical playback material.
  const info = Buffer.from('LIST\x04\x00\x00\x00INFO', 'latin1');
  const tagged = Buffer.concat([a, info]);
  tagged.writeUInt32LE(a.readUInt32LE(4) + info.length, 4);
  const original = { id: 'desk', name: 'Desk DAC', kind: 'usb-dac' };
  await page.goto('/en/challenges/abx');
  await page.evaluate(profile => localStorage.setItem('labsound.profile.active', JSON.stringify(profile)), original);
  await page.getByRole('button', { name: 'Your own two files' }).click();
  await page.getByLabel('File for A').setInputFiles({ name: 'plain.wav', mimeType: 'audio/wav', buffer: a });
  await page.getByLabel('File for B').setInputFiles({ name: 'tagged.wav', mimeType: 'audio/wav', buffer: tagged });
  await expect(page.getByText('tagged.wav')).toBeVisible();
  await page.selectOption('#abx-n', '10');
  await page.getByRole('button', { name: 'Load and check' }).click();
  await expect(page.locator('.abx__checks')).toBeVisible({ timeout: 30_000 });
  for (const box of await page.locator('.abx__checks input').all()) await box.check();
  await page.getByRole('button', { name: 'Begin test' }).click();
  await expect(page.getByRole('heading', { name: 'Trial 1 of 10' })).toBeVisible();
  await page.evaluate(() => localStorage.setItem('labsound.profile.active', JSON.stringify({ id: 'other', name: 'Other headphones', kind: 'wired' })));
  for (let i = 0; i < 10; i++) {
    await page.getByRole('button', { name: 'Play X' }).click();
    await page.getByRole('button', { name: 'X is A' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Test complete' })).toBeVisible();
  await expect(page.locator('.abx-verdict__head')).toHaveText(/Setup warning/);
  await expect(page.locator('.abx--result')).not.toContainText('evidence you can hear');
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export result (JSON)' }).click();
  const text = (await import('node:fs')).readFileSync((await (await dl).path())!, 'utf8');
  const json = JSON.parse(text);
  expect(json.profile).toEqual(original);
  expect(json.nullTest).toBe(true);
  expect(json.config.sourceA).not.toBe(json.config.sourceB);
  expect(text).not.toMatch(/[0-9a-f]{64}/); // file fingerprints stay out of the exported result
  await page.goto('/en/my-results');
  await expect(page.getByRole('cell', { name: original.name })).toBeVisible();
});

test('configuration is locked while preparing, and the run records the prepared material (audit H6)', async ({ page }) => {
  // Hold the library fetches so the preparing state can be inspected.
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  await page.route(/\/audio\/castanets-transients\//, async (route) => { await gate; await route.continue(); });
  await page.goto('/en/challenges/abx');
  await page.selectOption('#abx-var', 'flac');
  await page.selectOption('#abx-n', '10');
  await page.getByRole('button', { name: 'Load and check' }).click();
  await expect(page.locator('#abx-var')).toBeDisabled();
  await expect(page.locator('#abx-clip')).toBeDisabled();
  await expect(page.locator('#abx-n')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Your own two files' })).toBeDisabled();
  release();
  await expect(page.locator('.abx__checks')).toBeVisible({ timeout: 45_000 });
  for (const box of await page.locator('.abx__checks input').all()) await box.check();
  await page.getByRole('button', { name: 'Begin test' }).click();
  for (let i = 0; i < 10; i++) {
    await page.getByRole('button', { name: 'Play X' }).click();
    await page.getByRole('button', { name: 'X is B' }).click();
  }
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export result (JSON)' }).click();
  const json = JSON.parse((await import('node:fs')).readFileSync((await (await dl).path())!, 'utf8'));
  expect(json.config.sourceA).toBe(json.config.sourceB); // the null test that was prepared is the one recorded
  expect(json.material.b).toBe('flac');
});

async function runRecord(page: Page, id: string) {
  return page.evaluate((id) => new Promise((resolve, reject) => {
    const open = indexedDB.open('labsound');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('abxRuns'), read = tx.objectStore('abxRuns').get(id);
      tx.oncomplete = () => { db.close(); resolve(read.result ?? null); };
    };
  }), id);
}
async function startFileRun(page: Page) {
  const [a, b] = wavPair();
  await page.goto('/en/challenges/abx');
  await page.getByRole('button', { name: 'Your own two files' }).click();
  await page.getByLabel('File for A').setInputFiles({ name: 'x.wav', mimeType: 'audio/wav', buffer: a });
  await page.getByLabel('File for B').setInputFiles({ name: 'y.wav', mimeType: 'audio/wav', buffer: b });
  await page.selectOption('#abx-n', '10');
  await page.getByRole('button', { name: 'Load and check' }).click();
  await expect(page.locator('.abx__checks')).toBeVisible({ timeout: 30_000 });
  for (const box of await page.locator('.abx__checks input').all()) await box.check();
  await page.getByRole('button', { name: 'Begin test' }).click();
  await page.getByRole('button', { name: 'Play X' }).click();
  await page.getByRole('button', { name: 'X is A' }).click();
  await expect(page.getByRole('heading', { name: 'Trial 2 of 10' })).toBeVisible();
  return page.evaluate(() => JSON.parse(sessionStorage.getItem('labsound.abx.resume')!).runId as string);
}

test('Pause and leave keeps the run resumable from this tab', async ({ page }) => {
  const id = await startFileRun(page);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Pause and leave' }).click();
  await expect(page.getByRole('heading', { name: 'Continue your blind test' })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('labsound.abx.resume'))).not.toBeNull();
  expect(await runRecord(page, id)).toMatchObject({ state: 'active' });
});

test('Discard this test deletes the unfinished run, its key and the pointer now (audit M1)', async ({ page }) => {
  const id = await startFileRun(page);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Discard this test' }).click();
  await expect(page.getByRole('status')).toHaveText('The unfinished test was deleted from this device.');
  await expect(page.getByRole('button', { name: 'Load and check' })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('labsound.abx.resume'))).toBeNull();
  await expect.poll(() => runRecord(page, id)).toBeNull();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Continue your blind test' })).toHaveCount(0);
});

test('ABX accepts both files chosen before its island hydrates', async ({ page }) => {
  const [a, b] = wavPair();
  const release = await holdIsland(page, 'AbxTest');
  try {
    await page.goto('/en/challenges/abx', { waitUntil: 'domcontentloaded' });
    await page.locator('astro-island[ssr] .abx-src__early summary').click();
    for (const [slot, buffer] of [['A', a], ['B', b]] as const) {
      const choosing = page.waitForEvent('filechooser');
      await page.locator('.abx-file-source .abx-drop label').filter({ has: page.getByLabel(`File for ${slot}`) }).click();
      await (await choosing).setFiles({ name: `early-${slot}.wav`, mimeType: 'audio/wav', buffer });
    }
  } finally {
    release();
  }
  await expect(page.getByRole('button', { name: 'Your own two files' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('early-A.wav', { exact: false })).toBeVisible();
  await expect(page.getByText('early-B.wav', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load and check' })).toBeEnabled();
});

test('audio in a second tab pauses the current ABX trial without changing it', async ({ page, context }) => {
  // Keep native background-tab pausing from masking a broken cross-tab message.
  await context.addInitScript(() => Object.defineProperty(document, 'hidden', { get: () => false }));
  await toTrial(page);
  const a = page.getByRole('button', { name: 'Play A' });
  await a.click();
  await expect(a).toHaveAttribute('aria-pressed', 'true');

  const other = await context.newPage();
  await other.goto('/en/challenges/frequency-hunter');
  await other.locator('.game').getByRole('button', { name: 'Start', exact: true }).click();
  await expect(a).toHaveAttribute('aria-pressed', 'true');
  await other.locator('[data-game=pitch] .cluster button').first().click();
  await expect(a).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('heading', { name: 'Trial 1 of 10' })).toBeVisible();
  await expect(page.locator('.abx-trial__count')).toContainText('0 answered');
  await a.click();
  await expect(a).toHaveAttribute('aria-pressed', 'true');
});

test('a failed ABX replacement disables preparation until a new file decodes', async ({ page }) => {
  const [a, b] = wavPair();
  await page.goto('/en/challenges/abx');
  await page.getByRole('button', { name: 'Your own two files' }).click();
  const prepare = page.getByRole('button', { name: 'Load and check' });
  const file = (name: string, buffer: Buffer) => ({ name, mimeType: 'audio/wav', buffer });
  await page.getByLabel('File for A').setInputFiles(file('a.wav', a));
  const pickB = page.getByLabel('File for B');
  await pickB.setInputFiles(file('old-b.wav', b));
  await expect(prepare).toBeEnabled();
  await pickB.setInputFiles(file('broken.wav', Buffer.from('broken')));
  await expect(page.getByText('This file type is unsupported.', { exact: false })).toBeVisible();
  await expect(prepare).toBeDisabled();
  await expect(page.locator('.abx__fname')).not.toContainText('old-b.wav');
  await pickB.setInputFiles(file('new-b.wav', b));
  await expect(prepare).toBeEnabled();
});

test('a null-test cutoff flags investigation in setup', async ({ page }) => {
  await page.goto('/en/challenges/abx');
  await page.selectOption('#abx-var', 'flac');
  await expect(page.locator('.abx-trials__hint')).toHaveText('A and B are the same here. With 16 trials, 12 or more right would be a sign to check the setup.');
  await page.selectOption('#abx-var', 'mp3-128');
  await expect(page.locator('.abx-trials__hint')).toContainText('good evidence that you hear a difference');
});

test('cancelling a resume while acquiring ownership keeps the saved trial', async ({ page }) => {
  const id = await startFileRun(page);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Pause and leave' }).click();
  const resume = page.getByRole('button', { name: 'Continue the test' });
  await expect(resume).toBeEnabled();
  await page.evaluate((id) => {
    const request = navigator.locks.request.bind(navigator.locks);
    const original = navigator.locks.request;
    navigator.locks.request = ((name, options, callback) => {
      if (name !== `labsound-abx-run:${id}`) return request(name, options, callback);
      navigator.locks.request = original;
      return request(name, options, async lock => {
        await new Promise<void>(resolve => Object.assign(window, { releaseResume: resolve }));
        return callback(lock);
      });
    }) as typeof navigator.locks.request;
  }, id);
  await resume.click();
  await expect.poll(() => page.evaluate(() => 'releaseResume' in window)).toBe(true);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.evaluate(() => (window as unknown as { releaseResume: () => void }).releaseResume());
  await expect.poll(() => page.evaluate(async (id) =>
    (await navigator.locks.query()).held?.some(lock => lock.name === `labsound-abx-run:${id}`) ?? false, id)).toBe(false);
  await expect(resume).toBeEnabled();
  expect(await runRecord(page, id)).toMatchObject({ state: 'active' });
  await resume.click();
  await expect(page.getByRole('heading', { name: 'Trial 2 of 10' })).toBeVisible();
});

test('ABX retries worker startup and offers a manual reload after two failures', async ({ page }) => {
  const [a, b] = wavPair();
  await page.addInitScript(() => {
    const Original = window.Worker;
    let failures = 0;
    window.Worker = class extends Original {
      constructor(url: string | URL, options?: WorkerOptions) {
        if (String(url).includes('analysis.worker') && failures++ < 2) throw new Error('Worker startup failed');
        super(url, options);
      }
    };
  });
  await page.goto('/en/challenges/abx');
  await page.getByRole('button', { name: 'Your own two files' }).click();
  const reload = page.getByRole('button', { name: 'Reload', exact: true });
  await page.getByLabel('File for A').setInputFiles({ name: 'a.wav', mimeType: 'audio/wav', buffer: a });
  await expect(page.locator('.abx__fname')).toContainText('a.wav');
  await expect(reload).toHaveCount(0);
  await page.getByLabel('File for B').setInputFiles({ name: 'b.wav', mimeType: 'audio/wav', buffer: b });
  await expect(reload).toBeVisible();
  await expect(page.getByText('This page may be from an older version. If you reload, you’ll need to open your files again.')).toBeVisible();
  await page.getByRole('button', { name: 'Load and check' }).click();
  await expect(page.locator('.abx__checks')).toBeVisible({ timeout: 30_000 });
});
