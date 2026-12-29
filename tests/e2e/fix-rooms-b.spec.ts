import { test, expect, type Page } from '@playwright/test';

const stamp = (page: Page, id: string) =>
  page.evaluate((id) => JSON.parse(localStorage.getItem('labsound.progress') ?? '{}').stamps?.[id], id);

test('Perception practice: answers unlock after both notes, the order is random, the reveal follows the answer', async ({ page }) => {
  // Deterministic coin: 1 = the second note is the higher one.
  await page.addInitScript(() => {
    const w = window as unknown as { __coins: number[] };
    w.__coins = [1, 0, 1, 1, 0];
    const real = crypto.getRandomValues.bind(crypto) as (a: any) => any;
    crypto.getRandomValues = ((a: any) => {
      if (a instanceof Uint8Array && a.length === 1 && w.__coins.length) { a[0] = w.__coins.shift()!; return a; }
      return real(a);
    }) as typeof crypto.getRandomValues;
  });
  await page.goto('/en/museum/perception');
  const box = page.locator('.perception-b-practice');
  const first = box.getByRole('button', { name: 'First', exact: true });
  const second = box.getByRole('button', { name: 'Second', exact: true });
  await expect(first).toHaveAttribute('aria-disabled', 'true');
  await first.click({ force: true }); // before any sound: ignored
  await expect(box.locator('.predict__reveal')).toHaveCount(0);
  await expect(box.locator('.predict')).not.toHaveAttribute('data-verdict', /.+/);

  await box.getByRole('button', { name: 'Try two notes' }).click();
  // Mid-pair the answers are still locked and the notes are not revealed.
  await expect(box.getByRole('button', { name: 'Stop' })).toBeVisible();
  await expect(first).toHaveAttribute('aria-disabled', 'true');
  await expect(box.locator('.predict__reveal')).toHaveCount(0);
  await expect(first).toHaveAttribute('aria-disabled', 'false', { timeout: 10_000 });
  await expect(box.locator('.predict__reveal')).toHaveCount(0); // still hidden until the visitor answers

  await first.click(); // coin 1: the second note was higher, so "First" is wrong
  await expect(box.locator('.predict__reveal')).toHaveText('First note 1,000 Hz, second note 1,250 Hz.');
  await expect(box.locator('.predict')).toHaveAttribute('data-verdict', 'wrong');

  await box.getByRole('button', { name: 'Try another pair' }).click();
  await expect(box.locator('.predict__reveal')).toHaveCount(0);
  await expect(second).toHaveAttribute('aria-disabled', 'false', { timeout: 10_000 });
  await first.click(); // coin 0: the first note was higher, so "First" is right
  await expect(box.locator('.predict__reveal')).toHaveText('First note 1,250 Hz, second note 1,000 Hz.');
  await expect(box.locator('.predict')).toHaveAttribute('data-verdict', 'right');
  await expect(box.getByText('Room stamp earned')).toHaveCount(0);
  expect(await stamp(page, 'exhibit.perception')).toBeUndefined();
});

test('DSD does not stamp on a single Play press and has no inline stamp message', async ({ page }) => {
  await page.goto('/en/museum/dsd');
  const listen = page.locator('section[aria-labelledby="dsd-listen"]');
  const play = listen.getByRole('button', { name: 'Play the converted DSD' });
  await expect(play).toBeEnabled({ timeout: 40_000 });
  await play.click();
  await expect(listen.getByRole('button', { name: 'Stop' })).toBeVisible();
  await page.waitForTimeout(1200);
  expect(await stamp(page, 'exhibit.dsd')).toBeUndefined();
  await listen.getByRole('button', { name: 'Play the original PCM' }).click();
  await expect.poll(() => stamp(page, 'exhibit.dsd')).toEqual(expect.any(String));
  await expect(listen.getByText('Room stamp earned')).toHaveCount(0);
});

test('Lossy: a bitrate switch keeps playing and is instant once the variants are prepared in the background', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/en/museum/lossy');
  const room = page.locator('.lc');
  const play = page.locator('.lc__play');
  await expect(page.getByTestId('lossy-full')).toBeAttached({ timeout: 60_000 });
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  // The other bitrates are decoded and compared in the background; wait for the neighbour.
  await expect.poll(async () => +(await room.getAttribute('data-prepared') ?? '0'), { timeout: 90_000 }).toBeGreaterThanOrEqual(3);
  // The first play may have ended by now (the preview is short): play again from the full comparison.
  if ((await play.getAttribute('aria-pressed')) !== 'true') await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  const before = await room.getAttribute('data-audible');
  const t0 = Date.now();
  await page.getByRole('button', { name: /^Switch to MP3 (?:VBR V2|320 kbps CBR)$/ }).click();
  await expect(play).toBeEnabled();
  await expect(room).not.toHaveAttribute('data-audible', before!, { timeout: 2000 });
  expect(Date.now() - t0).toBeLessThan(2500);
  await expect(play).toHaveAttribute('aria-pressed', 'true', { timeout: 5000 });
  await expect(room.locator('.rooms-b-status')).not.toContainText('Decoding');
  await expect(page.locator('.lossy-b-opener').getByText('Room stamp earned')).toHaveCount(0);
});

test('Lossy: an unprepared switch keeps the old pair playable and shows progress', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/en/museum/lossy');
  const play = page.locator('.lc__play');
  await expect(page.getByTestId('lossy-full')).toBeAttached({ timeout: 60_000 });
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  const first = await page.locator('.lc').getAttribute('data-audible');
  // Ask for a variant straight away, before the background work could have finished it.
  await page.locator('#lc-var').selectOption('vorbis-q3');
  await expect(play).toBeEnabled();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.lc')).toHaveAttribute('data-audible', 'vorbis-q3', { timeout: 60_000 });
  expect(first).not.toBe('vorbis-q3');
});

test('Mastering: the short preview loops while comparing', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('labsound.gpu-display', 'cpu'));
  await page.goto('/en/museum/mastering');
  const studio = page.locator('.ms');
  const original = studio.locator('.rooms-b-transport button').nth(0);
  await studio.getByRole('button', { name: 'Over-cooked', exact: true }).click();
  await expect(original).toBeEnabled({ timeout: 40_000 });
  await original.click();
  await expect(original).toHaveAttribute('aria-pressed', 'true');
  // The preview is 1.25 s long, the full render takes longer: playing must go on well past 1.25 s.
  await page.waitForTimeout(3500);
  await expect(original).toHaveAttribute('aria-pressed', 'true');
  expect(await stamp(page, 'exhibit.mastering')).toBeUndefined();
  await expect(studio.getByText('Room stamp earned')).toHaveCount(0);
});

for (const width of [1440, 1280]) {
  test(`Lab "Your file in five numbers" shows all five numbers in the main stage at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => localStorage.setItem('labsound.gpu-display', 'cpu'));
    await page.goto('/en/lab');
    const frames = 48000 * 2, buf = Buffer.alloc(44 + frames * 4);
    buf.write('RIFF', 0); buf.writeUInt32LE(buf.length - 8, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16);
    buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(48000, 24); buf.writeUInt32LE(48000 * 4, 28);
    buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(frames * 4, 40);
    for (let i = 0; i < frames; i++) {
      buf.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / 48000) * 9000), 44 + i * 4);
      buf.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 660 * i / 48000) * 9000), 46 + i * 4);
    }
    await page.locator('.lab input[type=file]').first().setInputFiles({ name: 'x.wav', mimeType: 'audio/wav', buffer: buf });
    const card = page.getByTestId('file-five');
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(card.locator('.five__num').nth(2)).toContainText('kHz', { timeout: 30_000 });
    expect(await card.evaluate((el) => !!el.closest('.lab__stage'))).toBe(true);
    await card.scrollIntoViewIfNeeded();
    if (process.env.FIX_SHOTS) await page.screenshot({ path: `${process.env.FIX_SHOTS}/lab-five-${width}.png` });
    const rect = (await card.boundingBox())!;
    for (let i = 0; i < 5; i++) {
      await card.locator('.five__list li').nth(i).scrollIntoViewIfNeeded();
      await expect(card.locator('.five__list li').nth(i)).toBeInViewport();
      const li = (await card.locator('.five__list li').nth(i).boundingBox())!;
      expect(li.x + li.width).toBeLessThanOrEqual(rect.x + rect.width + 1);
      expect(li.width).toBeGreaterThan(95);
      expect(li.y).toBeCloseTo((await card.locator('.five__list li').nth(0).boundingBox())!.y, 0); // one row of five
    }
    // The stage scrolls on its own: the card must not be clipped by it.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test('Mastering opens on Loud, shows peaks above average for what plays, and reveals after the first listen to the master', async ({ page }) => {
  await page.goto('/en/museum/mastering');
  const studio = page.locator('.ms');
  await expect(studio.getByRole('button', { name: 'Loud', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const original = studio.locator('.rooms-b-transport button').nth(0);
  const processed = studio.locator('.rooms-b-transport button').nth(1);
  await expect(original).toBeEnabled({ timeout: 40_000 });
  const crest = (i: number) => studio.locator('.ms__waves .ms__crest').nth(i).innerText().then((s) => Number(s.match(/peaks ([\d.]+) dB above average/)![1]));
  await original.click();
  await processed.click();
  await expect(studio.locator('.predict__reveal')).toContainText('dB over the whole recording', { timeout: 40_000 });
  expect(await crest(1)).toBeLessThan(await crest(0));
});

test('Perception: the masking marker is named once', async ({ page }) => {
  await page.goto('/es/museo/percepcion');
  const probe = page.locator('.mm__probe');
  await expect(probe).toHaveAttribute('aria-label', /^Tono: \d/);
});

test('Lossy: a bitrate switch keeps the playback position on a 96 kHz context', async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    sessionStorage.setItem('labsound.state.lossy', JSON.stringify({ clip: 'piano-nocturne', variant: 'mp3-128' }));
    const Audio = window.AudioContext;
    window.AudioContext = class extends Audio {
      constructor(options?: AudioContextOptions) { super({ ...options, sampleRate: 96000 }); }
    };
    const Worklet = window.AudioWorkletNode;
    window.AudioWorkletNode = class extends Worklet {
      constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
        super(context, name, options);
        if (name !== 'labsound-transport') return;
        this.port.addEventListener('message', ({ data }) => {
          if (data.type === 'state' && data.status === 'playing') {
            document.documentElement.dataset.testPosition = String(data.positionFrames / context.sampleRate);
          }
        });
        const send = this.port.postMessage.bind(this.port);
        this.port.postMessage = ((message, options) => {
          if (message.type === 'seek') {
            document.documentElement.dataset.testSeek = String(message.frame / context.sampleRate);
          }
          Reflect.apply(send, this.port, [message, options]);
        }) as MessagePort['postMessage'];
      }
    };
  });
  await page.goto('/en/museum/lossy');
  await expect(page.locator('#lc-clip')).toHaveValue('piano-nocturne');
  await expect(page.getByTestId('lossy-full')).toBeAttached({ timeout: 60_000 });
  await page.locator('.lc__play').click();
  const html = page.locator('html');
  await expect.poll(async () => Number(await html.getAttribute('data-test-position')), { timeout: 20_000 }).toBeGreaterThan(7);
  await page.locator('#lc-var').selectOption('mp3-320');
  await expect(page.locator('.lc')).toHaveAttribute('data-audible', 'mp3-320', { timeout: 45_000 });
  await expect.poll(async () => Number(await html.getAttribute('data-test-seek'))).toBeGreaterThan(7);
});
