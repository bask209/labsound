import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { wavPair } from './audio-harness/wav-pair';
import { holdIsland } from './audio-harness/hold-island';

const wav = (name: string, buffer: Buffer) => ({ name, mimeType: 'audio/wav', buffer });

/** The browser reports little memory, so a one-minute pair is already too long to test whole. */
const smallMemory = (page: Page, gib: number) =>
  page.addInitScript((value) => Object.defineProperty(navigator, 'deviceMemory', { value, configurable: true }), gib);

async function pickOwnFiles(page: Page, a: Buffer, b: Buffer) {
  await page.goto('/en/challenges/abx');
  await page.getByRole('button', { name: 'Your own two files' }).click();
  await page.getByLabel('File for A').setInputFiles(wav('mine-a.wav', a));
  await page.getByLabel('File for B').setInputFiles(wav('mine-b.wav', b));
  await expect(page.getByRole('button', { name: 'Load and check' })).toBeEnabled({ timeout: 30_000 });
}

/** X is always A, so the answers are known here and nowhere on the page. */
const alwaysA = (page: Page) => page.addInitScript(() => {
  const real = crypto.getRandomValues.bind(crypto);
  crypto.getRandomValues = ((arr: any) => (arr instanceof Uint32Array && arr.length === 1 ? (arr[0] = 0, arr) : real(arr))) as any;
});

async function begin(page: Page) {
  await page.selectOption('#abx-n', '10');
  await page.getByRole('button', { name: 'Load and check' }).click();
  await expect(page.locator('.abx__checks')).toBeVisible({ timeout: 60_000 });
}

test('ABX: every new trial takes the focus to its heading, by button and by key', async ({ page }) => {
  const [a, b] = wavPair();
  await pickOwnFiles(page, a, b);
  await begin(page);
  for (const box of await page.locator('.abx__checks input').all()) await box.check();
  await page.getByRole('button', { name: 'Begin test' }).click();
  await expect(page.locator('#abx-h')).toHaveText('Trial 1 of 10');
  await expect(page.locator('#abx-h')).toBeFocused();
  for (const [trial, answer] of [[2, 'button'], [3, 'key'], [4, 'key']] as const) {
    const before = await page.locator('#abx-h').elementHandle();
    await page.getByRole('button', { name: 'Play X' }).click();
    await expect(page.getByRole('button', { name: 'X is A' })).toBeEnabled();
    if (answer === 'button') await page.getByRole('button', { name: 'X is A' }).click();
    else { await page.locator('#abx-h').focus(); await page.keyboard.press('1'); }
    const heading = page.locator('#abx-h');
    await expect(heading).toHaveText(`Trial ${trial} of 10`);
    await expect(heading).toBeFocused();
    // A new element, so a screen reader reads it even when the old heading already had the focus.
    expect(await heading.evaluate((element, old) => element !== old, before)).toBe(true);
  }
});

test('ABX: preparation shows progress, can be cancelled, and leaves the page responsive', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).longest = 0;
    new PerformanceObserver((list) => { for (const e of list.getEntries()) (window as any).longest = Math.max((window as any).longest, e.duration); }).observe({ type: 'longtask' });
  });
  // The header says 44.1 kHz, so the pair must be converted for a 48 kHz output.
  const files = wavPair(20).map((buffer) => { buffer.writeUInt32LE(44_100, 24); buffer.writeUInt32LE(176_400, 28); return buffer; });
  await pickOwnFiles(page, files[0], files[1]);
  await page.getByRole('button', { name: 'Load and check' }).click();
  await expect(page.getByRole('progressbar', { name: 'Preparation progress' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('progressbar', { name: 'Preparation progress' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Load and check' })).toBeEnabled();
  await page.evaluate(() => { (window as any).longest = 0; });
  await begin(page);
  // The conversion used to hold the page for seconds.
  expect(await page.evaluate(() => (window as any).longest)).toBeLessThan(1000);
});

test('ABX: files too long for the device can be tested on the same 30 seconds, and the result says so', async ({ page }) => {
  test.setTimeout(150_000);
  await smallMemory(page, 1);
  await alwaysA(page);
  const [a, b] = wavPair(60);
  await page.goto('/en/challenges/abx');
  await page.getByRole('button', { name: 'Your own two files' }).click();
  await page.getByLabel('File for A').setInputFiles(wav('mine-a.wav', a));
  await page.getByLabel('File for B').setInputFiles(wav('mine-b.wav', b));
  await expect(page.getByRole('button', { name: 'Load and check' })).toBeEnabled({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Load and check' }).click();
  // Over the budget is a neutral offer, not an error, and one button applies the part and loads.
  await expect(page.getByText('Long files: LabSound tests the same 30 seconds')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.abx .error')).toHaveCount(0);
  await page.selectOption('#abx-n', '10');
  await page.getByLabel('Start of the excerpt').fill('nonsense');
  await page.getByRole('button', { name: 'Use 30 seconds from here and load' }).click();
  await expect(page.getByText('Enter a time such as 1:30.')).toBeVisible();
  await page.getByLabel('Start of the excerpt').fill('0:10');
  await page.getByRole('button', { name: 'Use 30 seconds from here and load' }).click();
  await expect(page.locator('.abx__checks')).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('.abx')).toContainText('Test material: 30 s excerpt from 0:10');
  await expect(page.locator('[data-null-test]')).toHaveCount(0);
  for (const box of await page.locator('.abx__checks input').all()) await box.check();
  await page.getByRole('button', { name: 'Begin test' }).click();
  for (let trial = 1; trial <= 10; trial++) {
    await expect(page.locator('#abx-h')).toHaveText(`Trial ${trial} of 10`);
    await page.getByRole('button', { name: 'Play X' }).click();
    await page.getByRole('button', { name: 'X is A' }).click();
  }
  await expect(page.locator('.abx--result')).toContainText('30 s excerpt from 0:10');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export result (JSON)' }).click()]);
  const text = readFileSync((await download.path())!, 'utf8');
  expect(JSON.parse(text).material).toEqual({ clip: 'user-files', a: 'A', b: 'B', excerpt: { startSeconds: 10, seconds: 30 } });
  expect(text).not.toContain('mine-');
  await page.goto('/en/my-results');
  await expect(page.getByRole('cell', { name: /30 s excerpt from 0:10/ })).toBeVisible();
});

test('ABX: two identical files of your own are announced as a null test before it starts', async ({ page }) => {
  const [a] = wavPair();
  await pickOwnFiles(page, a, a);
  await begin(page);
  await expect(page.locator('[data-null-test]')).toContainText('Null test');
});

async function openLab(page: Page, files: ReturnType<typeof wav>[]) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/en/lab');
  await page.locator('.wf--files').click();
  await page.locator('.lab input[type=file]').setInputFiles(files);
}

test('Lab: switching between A and B keeps the place, the sound and the selected passage', async ({ page }) => {
  const [a, b] = wavPair(8);
  await openLab(page, [wav('master.wav', a), wav('copy.wav', b)]);
  const ear = page.getByRole('group', { name: 'Compare by ear' });
  await expect(ear).toContainText('Level-matched: A 0.0 dB, B +2.0 dB.', { timeout: 30_000 });
  const seconds = async () => parseFloat(await page.locator('.clip-player__time').innerText());
  await page.locator('.clip-player__play').click();
  await expect.poll(seconds).toBeGreaterThan(1);
  for (const name of [/^A master/, /^B copy/, /^A master/]) {
    const before = await seconds();
    await ear.getByRole('button', { name }).click();
    await expect(ear.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.clip-player__play')).toHaveText('Pause');
    await expect.poll(seconds).toBeGreaterThan(before);
    expect(await seconds()).toBeLessThan(before + 3);
  }
  await page.locator('.clip-player__play').click();
  const wave = page.locator('.wov__canvas');
  await wave.focus();
  await page.keyboard.press('Shift+ArrowRight');
  await page.getByRole('button', { name: 'Loop the selection' }).click();
  const from = Number(await page.locator('.lab__wave-selection').getAttribute('data-end'));
  await ear.getByRole('button', { name: /^B copy/ }).click();
  await expect(page.getByRole('button', { name: 'Loop the selection' })).toHaveAttribute('aria-pressed', 'true');
  // B starts 300 samples later, so the same passage ends 300 samples later in it.
  await expect.poll(async () => Number(await page.locator('.lab__wave-selection').getAttribute('data-end'))).toBeCloseTo(from + 300 / 48_000, 6);
});

test('Lab: with three files, A and B are chosen by name, and special pairs are named', async ({ page }) => {
  const [a, b] = wavPair();
  const inverted = Buffer.from(a);
  for (let at = 44; at < inverted.length; at += 2) inverted.writeInt16LE(Math.max(-32767, -inverted.readInt16LE(at)), at);
  await openLab(page, [wav('master.wav', a), wav('copy.wav', b), wav('flipped.wav', inverted)]);
  const compare = page.locator('.lab__compare');
  const pickA = page.getByLabel('A (reference)'), pickB = compare.getByLabel('B', { exact: true });
  await expect(pickA.locator('option:checked')).toHaveText('master.wav');
  await expect(pickB.locator('option:checked')).toHaveText('flipped.wav');
  await expect(compare).toContainText('polarity inverted', { timeout: 30_000 });
  await pickB.selectOption({ label: 'copy.wav' });
  await expect(compare).toContainText('Comparing master.wav with copy.wav');
  await expect(compare).toContainText('300 samples', { timeout: 30_000 });
  await expect(compare).not.toContainText('polarity inverted');
  // The file already on the other side: the two swap.
  await pickA.selectOption({ label: 'copy.wav' });
  await expect(compare).toContainText('Comparing copy.wav with master.wav');
});

test('Lab: a recording too long to encode offers 30 seconds of it, labelled as an excerpt', async ({ page }) => {
  test.setTimeout(150_000);
  await smallMemory(page, 2);
  await page.setViewportSize({ width: 1440, height: 900 });
  const [a] = wavPair(180);
  await page.goto('/en/lab');
  await page.locator('.wf--make').click();
  await page.locator('.lab input[type=file]').setInputFiles(wav('long.wav', a));
  const make = page.locator('.lab__make');
  await make.getByRole('button', { name: 'Make MP3 128 kbps' }).click();
  await make.getByLabel('Start of the excerpt').fill('0:20');
  await make.getByRole('button', { name: 'Use 30 seconds from here' }).click();
  await expect(page.locator('.lab__pick').nth(1)).toContainText('long.wav · 30 s excerpt from 0:20');
  await make.getByRole('button', { name: 'Make MP3 128 kbps' }).click();
  await expect(page.locator('.lab__pick').nth(2)).toContainText('long.wav → MP3 128 kbps · 30 s excerpt from 0:20', { timeout: 60_000 });
  await expect(page.locator('.lab__compare')).toContainText('Comparing long.wav · 30 s excerpt from 0:20 with long.wav → MP3 128 kbps');
});

for (const [width, height] of [[390, 844], [1440, 900]] as const) {
  test(`Audio Quality: the format table fits and its results come into view at ${width}x${height}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height });
    await page.goto('/en/audio-quality');
    const table = page.locator('.fm__table');
    await table.scrollIntoViewIfNeeded();
    const box = (await table.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    for (const cell of await table.locator('tbody tr').first().locator('th, td').all()) {
      const r = (await cell.boundingBox())!;
      expect(r.x + r.width).toBeLessThanOrEqual(width);
    }
    await page.getByRole('button', { name: 'Test lossy formats' }).click();
    const results = page.locator('.fm__results li');
    await expect(results.first()).toBeVisible({ timeout: 60_000 });
    await expect(results.first()).toBeInViewport();
  });
}

/** Everything a page, an extension or a log could read during a run: markup, both web storages and every IndexedDB record. */
const exposed = (page: Page) => page.evaluate(async () => {
  const databases: Record<string, unknown> = {};
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open(name!);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    for (const store of db.objectStoreNames) {
      databases[`${name}/${store}`] = await new Promise((resolve, reject) => {
        const all = db.transaction(store).objectStore(store).getAll();
        all.onsuccess = () => resolve(all.result);
        all.onerror = () => reject(all.error);
      });
    }
    db.close();
  }
  return {
    // `<main>` includes ARIA attributes, live regions and data attributes.
    markup: document.querySelector('main')!.outerHTML + document.title + location.href,
    stored: JSON.stringify([Object.entries(localStorage).sort(), Object.entries(sessionStorage).sort(), databases]),
  };
});

test('ABX with your own files: nothing readable differs between X = A and X = B, and no file name is stored', async ({ browser }) => {
  test.setTimeout(120_000);
  const [a, b] = wavPair();
  const seen: Awaited<ReturnType<typeof exposed>>[] = [];
  const names: string[] = [], scores: number[] = [];
  for (const draw of [0x40000000, 0xc0000000]) { // the first makes every X an A, the second a B
    const context = await browser.newContext();
    const page = await context.newPage();
    page.on('request', (request) => names.push(decodeURIComponent(request.url()) + (request.postData() ?? '')));
    page.on('console', (message) => names.push(message.text()));
    await page.addInitScript((value) => {
      const real = Crypto.prototype.getRandomValues;
      Crypto.prototype.getRandomValues = function (this: Crypto, array: any) {
        return array instanceof Uint32Array && array.length === 1 ? (array[0] = value, array) : real.call(this, array);
      } as typeof real;
    }, draw);
    await pickOwnFiles(page, a, b);
    await begin(page);
    for (const box of await page.locator('.abx__checks input').all()) await box.check();
    await page.getByRole('button', { name: 'Begin test' }).click();
    for (const trial of [1, 2]) {
      await expect(page.locator('#abx-h')).toHaveText(`Trial ${trial} of 10`);
      await page.getByRole('button', { name: 'Play X' }).click();
      await page.getByRole('button', { name: 'X is A' }).click();
    }
    await expect(page.locator('#abx-h')).toHaveText('Trial 3 of 10');
    await expect(page.getByRole('button', { name: 'Play X' })).toHaveAttribute('aria-pressed', 'false');
    // The playhead rewinds after every answer, whatever X was; wait for it instead of ignoring where it stands.
    await expect.poll(() => page.locator('.abx-tl').evaluate((el: HTMLElement) => el.style.getPropertyValue('--abx-p').trim())).toBe('0');
    const { markup, stored } = await exposed(page);
    expect(stored).toContain('"sealed"'); // the unfinished run is there, encrypted
    expect(stored).not.toMatch(/xIs/);
    expect(stored).not.toContain('mine-');
    // Ids, clock readings, the playhead and the random ciphertext differ between any two runs. Everything else must be equal.
    const ids = (text: string) => text.replace(/[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}/g, 'id');
    seen.push({
      markup: ids(markup).replace(/\d+\.\d+/g, '#').replace(/aria-valuenow="\d+"/g, 'aria-valuenow'),
      stored: ids(stored).replace(/"(iv|ciphertext)":\[[\d,]*\]/g, '"$1"').replace(/"(durationMs|updatedAt|at)":[\d.]+/g, '"$1"').replace(/"createdAt":"[^"]+"/g, '"createdAt"').replace(/"1\d{12}"/g, '"clock"'),
    });
    // The two runs really were opposite: the same answers score 10 of 10 and 0 of 10 once revealed.
    for (let trial = 3; trial <= 10; trial++) {
      await expect(page.locator('#abx-h')).toHaveText(`Trial ${trial} of 10`);
      await page.getByRole('button', { name: 'Play X' }).click();
      await page.getByRole('button', { name: 'X is A' }).click();
    }
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export result (JSON)' }).click()]);
    scores.push(JSON.parse(readFileSync((await download.path())!, 'utf8')).correct);
    expect((await exposed(page)).stored).not.toContain('mine-'); // the saved result
    await context.close();
  }
  expect(scores).toEqual([10, 0]);
  expect(seen[1].stored).toBe(seen[0].stored);
  expect(seen[1].markup).toBe(seen[0].markup);
  expect(names.join('\n')).not.toContain('mine-');
});

async function holdWorkerOperation(page: Page, operation: string) {
  await page.addInitScript((op) => {
    const post = Worker.prototype.postMessage;
    const w = window as unknown as { workerReleases?: Record<string, (() => void)[]> };
    const releases: (() => void)[] = [];
    (w.workerReleases ??= {})[op] = releases;
    let held = false;
    Worker.prototype.postMessage = function (message, ...args) {
      if (!held && message?.op === op) {
        held = true;
        releases.push(() => Reflect.apply(post, this, [message, ...args]));
      } else Reflect.apply(post, this, [message, ...args]);
    };
  }, operation);
  return {
    pending: () => page.evaluate((op) => (window as unknown as { workerReleases: Record<string, (() => void)[]> }).workerReleases[op].length, operation),
    release: () => page.evaluate((op) => (window as unknown as { workerReleases: Record<string, (() => void)[]> }).workerReleases[op].shift()!(), operation),
  };
}

/** Commands reaching the audio thread since the last call: what the visitor hears cannot change without one. */
async function watchTransport(page: Page) {
  await page.addInitScript(() => {
    const log: string[] = [];
    Object.assign(window, { transportLog: log });
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (message, ...args) {
      if (message?.revision !== undefined && message.type) log.push(message.type);
      return Reflect.apply(post, this, [message, ...args]);
    };
  });
  return () => page.evaluate(() => (window as unknown as { transportLog: string[] }).transportLog.splice(0));
}

const force44100Context = (page: Page) =>
  page.addInitScript(() => {
    const Context = AudioContext;
    window.AudioContext = class extends Context {
      constructor(options?: AudioContextOptions) { super({ ...options, sampleRate: 44100 }); }
    };
  });

test('a Lab load still in flight cannot touch the embedded blind test', async ({ page }) => {
  const worker = await holdWorkerOperation(page, 'playbackRender');
  const commands = await watchTransport(page);
  await force44100Context(page);
  const [a, b] = wavPair(8);
  await openLab(page, [wav('master.wav', a), wav('copy.wav', b)]);
  await page.getByRole('tab', { name: 'Compare' }).click();
  await page.getByRole('button', { name: 'Blind-test these two files (ABX)' }).click();
  const labPlay = page.locator('.clip-player__play');
  await labPlay.click();
  await expect.poll(worker.pending).toBe(1);
  await begin(page);
  const preview = page.locator('.abx').getByRole('button', { name: 'Play a short sample to set volume' });
  await preview.click();
  const pause = page.locator('.abx').getByRole('button', { name: 'Pause', exact: true });
  await expect(pause).toHaveAttribute('aria-pressed', 'true');
  await pause.click();
  for (const box of await page.locator('.abx__checks input').all()) await box.check();
  await page.getByRole('button', { name: 'Begin test' }).click();
  const x = page.getByRole('button', { name: 'Play X' });
  await x.click();
  await expect(x).toHaveAttribute('aria-pressed', 'true');
  await commands();
  await worker.release();
  await page.waitForTimeout(1500);
  expect(await commands()).toEqual([]);
  await expect(labPlay).toHaveAttribute('aria-disabled', 'false');
  await expect(labPlay).toHaveText('Play');
  await expect(x).toHaveAttribute('aria-pressed', 'true');
});

test('Lab keeps unmatched playback at its starting level until Stop sound', async ({ page }) => {
  const worker = await holdWorkerOperation(page, 'compare');
  const commands = await watchTransport(page);
  const [a, b] = wavPair(8);
  await openLab(page, [wav('master.wav', a), wav('copy.wav', b)]);
  const ear = page.getByRole('group', { name: 'Compare by ear' });
  await expect.poll(worker.pending).toBe(1);
  const play = page.locator('.clip-player__play');
  await play.click();
  await expect(play).toHaveText('Pause');
  await commands();
  await worker.release();
  await expect(ear).not.toContainText('still measuring', { timeout: 30_000 });
  await page.waitForTimeout(500);
  expect(await commands()).toEqual([]);
  await expect(ear).toContainText('Stop sound, then play again');
  await expect(play).toHaveText('Pause');
  await expect(ear.getByRole('button', { name: /^A master/ })).toBeDisabled();
  await page.locator('.clip-player').getByRole('button', { name: 'Stop sound' }).click();
  await expect(ear).toContainText('Level-matched: A 0.0 dB, B +2.0 dB.');
  await play.click();
  await expect(play).toHaveText('Pause');
  await ear.getByRole('button', { name: /^A master/ }).click();
  await expect(ear.getByRole('button', { name: /^A master/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(play).toHaveText('Pause');
});

test('Lab stops an unmatched version when the other file is opened, instead of playing it louder', async ({ page }) => {
  const worker = await holdWorkerOperation(page, 'compare');
  const [a, b] = wavPair(8);
  await openLab(page, [wav('master.wav', a), wav('copy.wav', b)]);
  await expect.poll(worker.pending).toBe(1);
  const play = page.locator('.clip-player__play');
  await play.click();
  await expect(play).toHaveText('Pause');
  await page.getByRole('button', { name: /^master\.wav/ }).first().click();
  await expect(page.getByRole('group', { name: 'Compare by ear' }).getByRole('button', { name: /^A master/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(play).toHaveText('Play');
});

test('Lab cancels a pending Play when the other unmatched file is opened', async ({ page }) => {
  const compare = await holdWorkerOperation(page, 'compare');
  const render = await holdWorkerOperation(page, 'playbackRender');
  const commands = await watchTransport(page);
  await force44100Context(page);
  const [a, b] = wavPair(8);
  await openLab(page, [wav('master.wav', a), wav('copy.wav', b)]);
  await expect.poll(compare.pending).toBe(1);
  const ear = page.getByRole('group', { name: 'Compare by ear' });
  await expect(ear.getByRole('button', { name: /^B copy/ })).toHaveAttribute('aria-pressed', 'true');
  const play = page.locator('.clip-player__play');
  await play.click();
  await expect.poll(render.pending).toBe(1);
  await expect(play).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('button', { name: /^master\.wav/ }).first().click();
  await expect(ear.getByRole('button', { name: /^A master/ })).toHaveAttribute('aria-pressed', 'true');
  await render.release();
  await compare.release();
  await expect(ear).toContainText('Level-matched: A 0.0 dB, B +2.0 dB.', { timeout: 30_000 });
  await expect(play).toHaveAttribute('aria-disabled', 'false');
  await expect(play).toHaveText('Play');
  expect(await commands()).not.toContain('play');
});

test('ABX offers an excerpt when only the decoded PCM exceeds the budget', async ({ page }) => {
  await smallMemory(page, 0.5);
  // The decoder checks the limit in its worker, which has its own navigator.
  await page.route(/worker[^/]*\.js$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `Object.defineProperty(navigator, 'deviceMemory', { value: 0.5 });${await response.text()}` });
  });
  const [a] = wavPair(45);
  const [, b] = wavPair(31);
  await page.goto('/en/challenges/abx');
  await page.getByRole('button', { name: 'Your own two files' }).click();
  await page.getByLabel('File for A').setInputFiles(wav('large.wav', a));
  const offer = page.getByLabel('Start of the excerpt');
  await expect(offer).toBeVisible({ timeout: 30_000 });
  await page.getByLabel('File for B').setInputFiles(wav('short.wav', b));
  await expect(page.locator('.abx__fname').last()).toContainText('48 kHz', { timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Load and check' })).toBeDisabled();
  await expect(offer).toBeVisible();
});

test('ClipPlayer keeps keyboard focus during its first Play and ignores repeated activation', async ({ page }) => {
  const worker = await holdWorkerOperation(page, 'playbackRender');
  await force44100Context(page);
  const [a] = wavPair();
  await openLab(page, [wav('master.wav', a)]);
  const play = page.locator('.clip-player__play');
  await play.focus();
  await page.keyboard.press('Enter');
  await expect.poll(worker.pending).toBe(1);
  await expect(play).toHaveAttribute('aria-disabled', 'true');
  await expect(play).toBeFocused();
  await expect(page.locator('.clip-player [role=status]')).toHaveText('Loading the recording');
  await page.keyboard.press('Enter');
  await worker.release();
  await expect(play).toHaveText('Pause');
  await expect(play).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(play).toHaveText('Play');
});

test('formal ABX cannot begin muted and muting during X cannot unlock an answer', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('labsound.volumeDb', '-60'));
  const [a, b] = wavPair();
  await pickOwnFiles(page, a, b);
  await begin(page);
  for (const box of await page.locator('.abx__checks input').all()) await box.check();
  const start = page.getByRole('button', { name: 'Begin test' });
  await expect(start).toBeDisabled();
  await expect(page.getByText('Open Sound level in the header and choose Unmute to take the test.')).toBeVisible();
  await page.locator('.sound-level__toggle').click();
  await page.getByRole('button', { name: 'Unmute', exact: true }).click();
  await page.keyboard.press('Escape');
  await start.click();
  await page.getByRole('button', { name: 'Play X' }).click();
  await page.locator('.sound-level__toggle').click();
  await page.getByRole('button', { name: 'Mute', exact: true }).click();
  await expect(page.locator('.abx--result')).toBeVisible();
  await expect(page.getByRole('button', { name: 'X is A' })).toHaveCount(0);
});

test('blind test on a phone: the suggested test starts from the first screen and shows its progress there', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/challenges/abx');
  const start = page.getByRole('button', { name: 'Start with these settings' });
  await expect(start).toBeEnabled();
  expect((await start.boundingBox())!.y).toBeLessThan(1000);
  await expect(page.locator('.abx-quick')).toContainText('Castanets and clicks: FLAC master against MP3 128 kbps CBR, 16 trials');
  await page.locator('#abx-n').selectOption('10');
  await expect(page.locator('.abx-quick')).toContainText('10 trials');
  await start.click();
  await expect(page.getByText('Ready. Both versions are aligned and level-matched.')).toBeVisible({ timeout: 45_000 });
});

test('blind test on a phone: a failed quick start explains itself next to the button', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/challenges/abx');
  const start = page.getByRole('button', { name: 'Start with these settings' });
  await expect(start).toBeEnabled();
  await page.route('**/audio/**', (route) => route.abort());
  await start.click();
  const error = page.locator('.abx [role=alert], .abx .refusal').first();
  await expect(error).toBeVisible({ timeout: 30_000 });
  const [above, below] = [(await page.locator('.abx-quick').boundingBox())!, (await page.locator('#abx-src').boundingBox())!];
  const box = (await error.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(above.y + above.height);
  expect(box.y).toBeLessThan(below.y);
});

test('Lab: a pair too long to compare whole is compared on 30 seconds from the middle, and the answer says so', async ({ page }) => {
  test.setTimeout(150_000);
  await smallMemory(page, 1.15);
  const [a, b] = wavPair(60);
  await page.goto('/en/lab');
  await page.getByRole('button', { name: /Analyze your own files/ }).click();
  await page.locator('.lab input[type=file]').first().setInputFiles([wav('mine-a.wav', a), wav('mine-b.wav', b)]);
  const verdict = page.getByTestId('pair-verdict');
  await expect(verdict).toContainText('30 s excerpt from 0:15', { timeout: 90_000 });
  await expect(verdict).toContainText(/audio/i);
  await expect(verdict).not.toContainText(/memory|Bit-identical/i);
  await page.getByRole('button', { name: 'Blind-test these two files (ABX)' }).click();
  const abx = page.locator('.lab__inline-abx');
  await expect(abx).toContainText('Test material: 30 s excerpt from 0:15');
  await abx.getByRole('button', { name: 'Use the whole files' }).click();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'deviceMemory', { value: 4 });
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...args) {
      if (message.op === 'compare') Object.assign(window, { comparedFrames: message.payload.ref.frames });
      Reflect.apply(post, this, [message, ...args]);
    };
  });
  await abx.getByRole('button', { name: 'Load and check' }).click();
  await expect(abx.locator('.abx__checks')).toBeVisible({ timeout: 60_000 });
  expect(await page.evaluate(() => (window as unknown as { comparedFrames: number }).comparedFrames)).toBe(60 * 48000);
});

test('Lab: a second file that finishes loading does not take the visitor away from the tab they opened', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const [a, b] = wavPair(4);
  await page.goto('/en/lab');
  await page.getByRole('button', { name: /Analyze your own files/ }).click();
  await page.locator('.lab input[type=file]').first().setInputFiles([wav('mine-a.wav', a), wav('mine-b.wav', b)]);
  // As soon as the first file is ready, while the second is still being read.
  await page.evaluate(() => new Promise<void>((resolve) => {
    const open = () => {
      const tab = [...document.querySelectorAll<HTMLElement>('[role=tab]')].find((e) => e.textContent === 'Provenance' && e.getClientRects().length);
      if (!tab) return requestAnimationFrame(open);
      tab.click(); resolve();
    };
    open();
  }));
  await expect(page.getByTestId('pair-verdict')).toContainText('Same audio', { timeout: 60_000 });
  await expect(page.getByRole('tab', { name: 'Provenance' })).toHaveAttribute('aria-selected', 'true');
});

test('Audio Lab opens a file chosen before its island hydrates', async ({ page }) => {
  const [a] = wavPair();
  const release = await holdIsland(page, 'AudioLab');
  try {
    await page.goto('/en/lab', { waitUntil: 'domcontentloaded' });
    const picker = page.locator('astro-island[ssr] .lab input[type=file]');
    await expect(picker).toHaveCount(1);
    const choosing = page.waitForEvent('filechooser');
    await page.locator('.lab__open').click();
    await (await choosing).setFiles(wav('early-lab.wav', a));
    await expect(page.getByText('early-lab.wav', { exact: true })).toHaveCount(0);
  } finally {
    release();
  }
  const decoded = page.locator('.lab__list li').filter({ hasText: 'early-lab.wav' });
  await expect(decoded).toContainText('PCM');
  await expect(page.locator('.lab__wf-grid .wf--files')).toHaveAttribute('aria-pressed', 'true');
});

test('ABX does not offer an excerpt if the encoded input alone exceeds the device budget', async ({ page }) => {
  await smallMemory(page, 0.05);
  const [a] = wavPair(20);
  await page.goto('/en/challenges/abx');
  await page.getByRole('button', { name: 'Your own two files' }).click();
  await page.getByLabel('File for A').setInputFiles(wav('too-large.wav', a));
  await expect(page.locator('.abx [role=alert]')).toContainText('audio memory budget');
  await expect(page.getByLabel('Start of the excerpt')).toHaveCount(0);
});

test('Lab exports an exact zero and omits comparison data for an unrelated file', async ({ page }) => {
  const [a, b] = wavPair();
  await openLab(page, [wav('reference.wav', a), wav('copy.wav', a), wav('other.wav', b)]);
  const pickA = page.locator('#lab-pick-a'), pickB = page.locator('#lab-pick-b');
  await page.getByRole('tab', { name: 'Compare', exact: true }).click();
  await pickA.selectOption({ label: 'reference.wav' });
  await pickB.selectOption({ label: 'copy.wav' });
  await expect(page.getByTestId('pair-verdict')).toContainText('Bit-identical', { timeout: 30_000 });
  await expect(page.getByText('Exactly zero', { exact: true })).toBeVisible();

  async function exported() {
    await page.getByRole('tab', { name: 'Loudness', exact: true }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('button', { name: 'Export analysis (JSON)' }).click(),
    ]);
    return JSON.parse(readFileSync((await download.path())!, 'utf8'));
  }
  await page.locator('.lab__pick').filter({ hasText: 'copy.wav' }).click();
  expect((await exported()).comparison).toMatchObject({
    sourceRole: 'candidate', sampleIdentity: 'original-pcm', residualRelDb: null, residualExactlyZero: true,
  });
  await page.locator('.lab__pick').filter({ hasText: 'other.wav' }).click();
  expect((await exported()).comparison).toBeNull();
});

test('inline ABX applies filename privacy without resetting settings', async ({ page }) => {
  const [a, b] = wavPair();
  await openLab(page, [wav('private-a.wav', a), wav('private-b.wav', b)]);
  await page.getByRole('button', { name: 'Blind-test these two files (ABX)' }).click({ timeout: 30_000 });
  const abx = page.locator('.lab__inline-abx');
  await abx.locator('#abx-n').selectOption('10');
  await expect(abx).toContainText('private-a.wav');
  await page.getByRole('checkbox', { name: 'Show file names' }).uncheck();
  await expect(abx).not.toContainText(/private-[ab]\.wav/);
  await expect(abx.locator('#abx-n')).toHaveValue('10');
});
