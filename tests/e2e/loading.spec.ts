import { test, expect, type Locator, type Page } from '@playwright/test';

/** The page's own fetch, with files matching `pattern` stopping after `hold` bytes until released, failed or aborted. */
async function gate(page: Page, pattern: string, hold: number) {
  await page.addInitScript(([pattern, hold]) => {
    const original = window.fetch.bind(window);
    const state = { open: false, requests: [] as { url: string; aborted: boolean; fail: () => void; go: () => void }[], transport: [] as any[] };
    (window as any).__load = state;
    window.fetch = async (input, init) => {
      const url = String(input);
      if (!new RegExp(pattern as string).test(new URL(url, location.href).pathname)) return original(input, init);
      const bytes = new Uint8Array(await (await original(url)).arrayBuffer());
      const request = { url, aborted: false, fail: () => {}, go: () => {} };
      const held = new Promise<void>((resolve, reject) => {
        request.go = resolve;
        request.fail = () => reject(new TypeError('connection lost'));
        init?.signal?.addEventListener('abort', () => { request.aborted = true; reject(init.signal!.reason); });
      });
      held.catch(() => {});
      state.requests.push(request);
      let at = 0;
      return new Response(new ReadableStream({
        async pull(controller) {
          if (at >= (hold as number) && !state.open) await held;
          if (at >= bytes.length) { controller.close(); return; }
          const end = Math.min(bytes.length, at + 65536);
          controller.enqueue(bytes.slice(at, end));
          at = end;
        },
      }), { headers: { 'content-length': String(bytes.length) } });
    };
    // What the shared player is told to do: a restart or a swap shows up here.
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (message: any, ...rest: any[]) {
      if (message && ['load', 'loop', 'play', 'pause', 'stop', 'seek', 'switch'].includes(message.type)) {
        state.transport.push({ type: message.type, slot: message.slot, gain: message.gain, frames: message.channels?.[0].length, range: message.range });
      }
      return (post as any).call(this, message, ...rest);
    };
  }, [pattern, hold] as const);
}
const release = (page: Page) => page.evaluate(() => { const l = (window as any).__load; l.open = true; for (const r of l.requests) r.go(); });
const fail = (page: Page) => page.evaluate(() => { for (const r of (window as any).__load.requests) r.fail(); });
const transport = (page: Page) => page.evaluate(() => (window as any).__load.transport as { type: string; slot?: string; gain?: number; frames?: number }[]);
/** Seconds of the longest sound loaded since command number `from`. */
const loadedSeconds = async (page: Page, from: number) => {
  const frames = (await transport(page)).slice(from).filter(({ type, frames }) => type === 'load' && frames).map(({ frames }) => frames!);
  return Math.max(0, ...frames) / await page.evaluate(() => { const context = new AudioContext(); const rate = context.sampleRate; void context.close(); return rate; });
};
const pressed = (button: Locator, value = 'true') => expect(button).toHaveAttribute('aria-pressed', value);

const MASTER = '/master\\.flac$';
const rooms = [
  { id: 'stereo', root: '.st', play: '.room-play__toggle', clip: '.st select', measured: (p: Page) => p.locator('.st .readouts dd').filter({ hasText: / dB$/ }) },
  { id: 'hardware', root: '.dv', play: '.rooms-b-transport button >> nth=1', clip: '#dv-clip', measured: (p: Page) => p.locator('.dv__nums dd').filter({ hasText: / dB$/ }) },
  { id: 'mastering', root: '.ms', play: '.rooms-b-transport button >> nth=1', clip: '#ms-clip', measured: (p: Page) => p.getByTestId('ms-table').filter({ hasText: 'LUFS' }) },
  { id: 'frequency-universe', root: '.fu', play: '.clip-player__play', clip: '#fu-clip', measured: (p: Page) => p.locator('.sx__bar .seg button:enabled') },
  { id: 'lossy', root: '.lc', play: '.lc__play', clip: '#lc-clip', measured: (p: Page) => p.getByTestId('lossy-full') },
] as const;

for (const width of [390, 1280]) {
  test(`nothing moves when the list of recordings and the recording arrive (${width} px)`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height: 844 });
    await gate(page, '/(master\\.flac|manifest\\.json)$', 0);
    for (const [room, control, done] of [
      ['stereo', '.room-play__toggle', '.st [role="meter"]:not([aria-valuetext="Loading…"])'],
      ['hardware', '#dv-att', '.dv .rooms-b-transport button:enabled'],
      ['mastering', '.ms .rooms-b-transport button', '.ms .rooms-b-transport button:enabled'],
      ['lossy', '.lc__play', '[data-testid="lossy-full"]'],
      ['lossless', '.ll__run', '.ll__real dd:has-text("%")'],
      ['loudness-illusion', '#ld-clip', '#ld-clip option'],
      ['frequency-universe', '#fu-clip', '.sx__bar .seg button:enabled'],
    ]) {
      await page.goto(`/en/museum/${room}`);
      await expect(page.locator('main astro-island[ssr][client="load"]')).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => (window as any).__load.requests.length)).toBeGreaterThan(0);
      await page.evaluate(async () => { await document.fonts.ready; });
      await page.waitForTimeout(300);
      const places = () => page.evaluate((selector) => [document.querySelector(selector)!, document.querySelector('main ~ footer, footer.site-footer, body > footer')!]
        .map((element) => Math.round(element.getBoundingClientRect().top + scrollY)), control);
      const before = await places();
      await release(page);
      await expect(page.locator(done).first()).toBeAttached({ timeout: 40_000 });
      await page.waitForTimeout(500);
      const after = await places();
      expect(Math.abs(after[0] - before[0]), `${room}: the control`).toBeLessThan(5);
      if (room !== 'lossy') expect(Math.abs(after[1] - before[1]), `${room}: the end of the page`).toBeLessThan(60);
    }
  });
}

for (const room of rooms) {
  test.describe(room.id, () => {
    test('plays the first seconds, keeps them until Stop, then plays and measures the whole recording', async ({ page }) => {
      test.setTimeout(90_000);
      await gate(page, MASTER, 600_000);
      await page.goto(`/en/museum/${room.id}`);
      if (room.id !== 'lossy') await page.locator('.depth-switch').getByRole('button', { name: 'Understand' }).click();
      const root = page.locator(room.root).first(), play = root.locator(room.play);
      await expect(play).toBeEnabled({ timeout: 30_000 });
      await expect(root).toContainText(/First [\d.]+ seconds ready/);
      await expect(room.measured(page)).toHaveCount(0);
      await play.click();
      await pressed(play);
      // The excerpt repeats.
      await page.waitForTimeout(2600);
      await pressed(play);
      await expect(room.measured(page)).toHaveCount(0);
      expect(await loadedSeconds(page, 0)).toBeLessThan(2.1);

      const before = (await transport(page)).length;
      await release(page);
      await expect(root).toContainText('Full recording ready: stop and play again.', { timeout: 40_000 });
      await page.waitForTimeout(500);
      await pressed(play);
      expect((await transport(page)).slice(before)).toEqual([]);
      await expect(page.getByRole('alert')).toHaveCount(0);

      await play.click();
      await pressed(play, 'false');
      await expect(room.measured(page).first()).toBeAttached();
      await play.click();
      await pressed(play);
      expect(await loadedSeconds(page, before)).toBeGreaterThan(11.5);
      await expect(root).not.toContainText('Full recording ready');
      await expect(page.getByRole('alert')).toHaveCount(0);
    });

    test('changing the recording while an excerpt or a whole recording plays drops the old download', async ({ page }) => {
      test.setTimeout(90_000);
      await gate(page, MASTER, 600_000);
      await page.goto(`/en/museum/${room.id}`);
      if (room.id !== 'lossy') await page.locator('.depth-switch').getByRole('button', { name: 'Understand' }).click();
      const root = page.locator(room.root).first(), play = root.locator(room.play);
      await expect(play).toBeEnabled({ timeout: 30_000 });
      await play.click();
      await pressed(play);
      await page.locator(room.clip).first().selectOption('plucked-guitar');
      await expect.poll(() => page.evaluate(() => (window as any).__load.requests[0].aborted)).toBe(true);
      await expect(play).toBeEnabled({ timeout: 30_000 });
      await expect(page.getByRole('alert')).toHaveCount(0);
      if (await play.getAttribute('aria-pressed') !== 'true') await play.click();
      await pressed(play);
      await release(page);
      await expect(root).toContainText('Full recording ready', { timeout: 40_000 });
      await play.click();
      await pressed(play, 'false');
      await play.click();
      await pressed(play);
      await page.locator(room.clip).first().selectOption('synth-pulse');
      await expect(room.measured(page).first()).toBeAttached({ timeout: 40_000 });
      await expect(play).toBeEnabled({ timeout: 30_000 });
      await expect(page.getByRole('alert')).toHaveCount(0);
      const urls = await page.evaluate(() => (window as any).__load.requests.map((r: any) => r.url.split('/')[2]));
      expect(urls).toHaveLength(3);
      expect(urls.slice(1)).toEqual(['plucked-guitar', 'synth-pulse']);
    });

    test('a connection lost after the excerpt keeps Play working, and Try again finishes the download', async ({ page }) => {
      test.setTimeout(90_000);
      await gate(page, MASTER, 600_000);
      await page.goto(`/en/museum/${room.id}`);
      if (room.id !== 'lossy') await page.locator('.depth-switch').getByRole('button', { name: 'Understand' }).click();
      const root = page.locator(room.root).first(), play = root.locator(room.play);
      await expect(play).toBeEnabled({ timeout: 30_000 });
      await fail(page);
      await expect(root).toContainText('Couldn’t load the rest.');
      await expect(page.getByRole('alert')).toHaveCount(0);
      await play.click();
      await pressed(play);
      await expect(room.measured(page)).toHaveCount(0);
      const before = (await transport(page)).length;
      await page.evaluate(() => { (window as any).__load.open = true; });
      await root.getByRole('button', { name: 'Try again' }).click();
      await expect(root).toContainText('Full recording ready', { timeout: 40_000 });
      await pressed(play);
      expect((await transport(page)).slice(before)).toEqual([]);
      await play.click();
      await expect(room.measured(page).first()).toBeAttached();
      await expect(root).not.toContainText('Couldn’t load');
    });
  });
}

test('lossless: the experiment runs on the first seconds and the file’s own figures wait for all of it', async ({ page }) => {
  await gate(page, MASTER, 300_000);
  await page.goto('/en/museum/lossless');
  const hear = page.getByRole('button', { name: 'Hear the original' });
  await expect(hear).toBeEnabled({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Verify the round trip' }).click();
  await expect(page.locator('.ll__result')).toContainText('0 differences');
  const hash = await page.locator('.ll__result code').first().innerText();
  await expect(page.locator('.ll__real dd').first()).toHaveText('…');
  await page.locator('.room-play__toggle').first().click();
  await pressed(page.locator('.room-play__toggle').first());
  await fail(page);
  await expect(page.locator('.ll')).toContainText('Couldn’t load the rest.');
  await page.evaluate(() => { (window as any).__load.open = true; });
  await page.locator('.ll').getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.ll__real dd').first()).toContainText('%', { timeout: 30_000 });
  await pressed(page.locator('.room-play__toggle').first());
  await expect(page.locator('.ll__result code').first()).toHaveText(hash);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('loudness: a test begun on the first seconds keeps them for all its pairs', async ({ page }) => {
  test.setTimeout(90_000);
  await gate(page, '/piano-nocturne' + MASTER, 300_000);
  await page.goto('/en/museum/loudness-illusion');
  await page.locator('.depth-switch').getByRole('button', { name: 'Understand' }).click();
  const start = page.locator('.ld__exp .rooms-b-transport button');
  await expect(start).toBeEnabled({ timeout: 30_000 });
  await expect(page.locator('.ld__meters')).toHaveCount(0);
  await start.click();
  await expect(page.locator('.ld__trial')).toContainText('loops the first 2 seconds');
  const pads = page.locator('.ld__trial .abx__pad');
  await pads.nth(0).click();
  await page.waitForTimeout(2600);
  await pressed(pads.nth(0));
  const before = (await transport(page)).length;
  await release(page);
  await expect(page.locator('.ld__meters')).toContainText('LUFS', { timeout: 40_000 });
  await pressed(pads.nth(0));
  expect((await transport(page)).slice(before)).toEqual([]);
  for (let i = 0; i < 12; i++) {
    await expect(page.locator('.ld__exp')).not.toHaveAttribute('data-settling', '');
    if (i === 6) { await pads.nth(1).click(); await pressed(pads.nth(1)); }
    await page.getByRole('button', { name: 'Skip this pair' }).click();
  }
  expect((await transport(page)).slice(before).filter(({ type }) => type === 'load')).toEqual([]);
  await page.locator('.ld__reveal').getByRole('button', { name: 'Try again' }).click();
  await start.click();
  await expect(pads.nth(0)).toBeVisible();
  await expect(page.locator('.ld__trial')).not.toContainText('loops the first');
  expect(await loadedSeconds(page, before)).toBeGreaterThan(11.5);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('dsd: plays before the DFF file arrives, and answers the opening question at once and states DSF against DFF only once it has compared them', async ({ page }) => {
  test.setTimeout(90_000);
  await gate(page, 'piano-nocturne\\.dff$', 100_000);
  await page.goto('/en/museum/dsd');
  const listen = page.locator('section[aria-labelledby="dsd-listen"]');
  const play = listen.locator('.rooms-b-transport button').first();
  await expect(play).toBeEnabled({ timeout: 40_000 });
  await play.click();
  await pressed(play);
  await expect(page.getByTestId('dsd-identical')).toHaveText('…');
  await expect(listen.locator('.predict__reveal')).toContainText('on/off pulses');
  await expect.poll(() => page.evaluate(() => (window as any).__load.requests.length)).toBe(1);
  await fail(page);
  await expect(listen).toContainText('Couldn’t load the DFF file to compare.');
  await play.click();
  await pressed(play, 'false');
  await play.click();
  await pressed(play);
  await page.evaluate(() => { (window as any).__load.open = true; });
  await listen.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('dsd-identical')).toContainText('identical, all 11,289,600 bits', { timeout: 30_000 });
  await expect(listen.locator('.predict__reveal')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('lossy: held and failed codec requests keep export and hand-off on the committed pair', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => localStorage.setItem('labsound.depth', 'investigate'));
  await gate(page, '/vorbis-q3\\.ogg$', 0);
  await page.goto('/en/museum/lossy');
  const room = page.locator('.lc'), select = page.locator('#lc-var');
  await expect(page.getByTestId('lossy-full')).toBeAttached({ timeout: 60_000 });
  const previous = await select.inputValue();
  const { clips } = await (await page.request.get('/audio/manifest.json')).json();
  const clip = clips.find((entry: { id: string }) => entry.id === 'jazz-trio');
  const readout = room.locator('.readouts');
  const initial = await readout.innerText();
  async function checkPair(id: string) {
    const variant = clip.variants.find((entry: { id: string }) => entry.id === id);
    await expect(room.locator('[data-abx-preset]')).toHaveAttribute('data-abx-preset', `jazz-trio|${id}`);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      room.getByRole('button', { name: /Export.*JSON/i }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(`labsound-comparison-jazz-trio-${id}.json`);
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk);
    expect(JSON.parse(Buffer.concat(chunks).toString()).variant).toMatchObject({
      id, sha256: variant.sha256, encoder: variant.encoderVersion,
    });
  }
  await select.selectOption('vorbis-q3');
  await expect(room.locator('.rooms-b-status')).toContainText('Preparing');
  expect(await readout.innerText()).toBe(initial);
  await checkPair(previous);
  await expect.poll(() => page.evaluate(() => (window as any).__load.requests.length)).toBe(1);
  await fail(page);
  await expect(select).toHaveValue(previous);
  await checkPair(previous);
  await release(page);
  await room.getByRole('button', { name: 'Try again' }).click();
  await expect(room).toHaveAttribute('data-audible', 'vorbis-q3', { timeout: 60_000 });
  await checkPair('vorbis-q3');
});

test('lossy: changing the residual gain stops playback and the next Play loads the displayed gain', async ({ page }) => {
  test.setTimeout(90_000);
  await gate(page, 'a^', 0);
  await page.goto('/en/museum/lossy');
  await expect(page.getByTestId('lossy-full')).toBeAttached({ timeout: 60_000 });
  const play = page.locator('.lc__play');
  await page.locator('.lc__slots [aria-describedby="lc-residual-note"]').click();
  await play.click();
  await pressed(play);
  const gain = page.locator('#lc-rg');
  const previous = Number(await gain.inputValue());
  const next = previous > 0 ? 0 : 1;
  const before = (await transport(page)).length;
  await gain.fill(String(next));
  await pressed(play, 'false');
  await expect(page.locator('output[for="lc-rg"]')).toContainText(`${next} dB`);
  expect((await transport(page)).slice(before).map(({ type }) => type)).toContain('stop');
  await play.click();
  await pressed(play);
  const loads = (await transport(page)).slice(before).filter(({ type, slot }) => type === 'load' && slot === 'R');
  expect(loads.at(-1)?.gain).toBeCloseTo(10 ** (next / 20));
});

test('lossy: Save-Data allows explicit switches and the prepared cache stays at three', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'connection', { value: { saveData: true } });
  });
  const requested = new Set<string>();
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (/^\/audio\/jazz-trio\/[^/]+\.(mp3|m4a|opus|ogg)$/.test(path)) requested.add(path);
  });
  await page.goto('/en/museum/lossy');
  const room = page.locator('.lc');
  await expect(page.getByTestId('lossy-full')).toBeAttached({ timeout: 60_000 });
  await page.locator('.lc__play').click();
  await pressed(page.locator('.lc__play'));
  await page.waitForTimeout(1200);
  expect([...requested]).toHaveLength(1);
  for (const id of ['aac-128', 'opus-64', 'vorbis-q3', 'mp3-v2']) {
    await page.locator('#lc-var').selectOption(id);
    await expect(room).toHaveAttribute('data-audible', id, { timeout: 30_000 });
    expect(Number(await room.getAttribute('data-prepared'))).toBeLessThanOrEqual(3);
  }
  await expect(room).toHaveAttribute('data-prepared', '3');
  expect([...requested]).toHaveLength(5);
});

test('loudness: back-to-back skips advance just one pair and focus its announcement', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/en/museum/loudness-illusion');
  const stage = page.locator('.ld__exp');
  await stage.locator('.rooms-b-transport button').click({ timeout: 40_000 });
  const skip = stage.getByRole('button', { name: 'Skip this pair' });
  await expect(skip).toBeVisible(); // the pause before input counts starts with the first pair
  await expect(stage).not.toHaveAttribute('data-settling', '');
  await skip.evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(stage.locator('[data-step]')).toBeFocused();
  await expect(stage.locator('[data-step]')).toHaveAccessibleDescription(/2 of 6/i);
  await skip.evaluate((button: HTMLButtonElement) => button.click());
  await expect(stage.locator('[data-step]')).toHaveAccessibleDescription(/2 of 6/i);
  await skip.click();
  await expect(stage.locator('[data-step]')).toHaveAccessibleDescription(/3 of 6/i);
});

test('library recordings are fetched with the manifest checksum in their URL', async ({ page }) => {
  const { clips } = await (await page.request.get('/audio/manifest.json')).json();
  const encoded = clips.find((clip: { id: string }) => clip.id === 'jazz-trio').variants
    .find((variant: { id: string }) => variant.id === 'mp3-128');
  const pending = page.waitForRequest((request) => new URL(request.url()).pathname === '/audio/jazz-trio/mp3-128.mp3');
  await page.goto('/en/museum/lossy');
  expect(new URL((await pending).url()).searchParams.get('v')).toBe(encoded.sha256);
});

test('hardware: Play pressed just as the whole recording replaces its first seconds still plays', async ({ page }) => {
  await page.addInitScript(() => {
    const Native = window.Worker;
    let measured = 0;
    window.Worker = class extends Native {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (!String(url).includes('volume.worker')) return;
        this.addEventListener('message', () => {
          if (++measured !== 2) return; // the first result is the short excerpt, the second the whole recording
          // After the new pair has rendered, before the passive effect that puts it in place.
          setTimeout(() => {
            const play = document.querySelector<HTMLButtonElement>('.dv button[aria-pressed].btn--solid')!;
            (window as any).pressedReady = !play.disabled;
            play.click();
          }, 0);
        });
      }
    };
  });
  await page.goto('/en/museum/hardware');
  const exhibit = page.locator('.dv');
  await exhibit.scrollIntoViewIfNeeded();
  await expect.poll(() => page.evaluate(() => (window as any).pressedReady), { timeout: 30_000 }).toBe(true);
  await expect(exhibit.locator('button[aria-pressed].btn--solid').first()).toHaveAttribute('aria-pressed', 'true');
  await expect(exhibit.getByRole('alert')).toHaveCount(0);
});

test('frequency: the whole recording arriving between the press on Play and its sound leaves Play in charge', async ({ page }) => {
  await gate(page, MASTER, 600_000);
  await page.addInitScript(() => {
    const resume = AudioContext.prototype.resume;
    AudioContext.prototype.resume = async function () {
      await new Promise<void>((resolve) => { (window as any).__start = resolve; });
      return resume.call(this);
    };
    // Every context starts suspended, as on a phone before the first tap.
    Object.defineProperty(AudioContext.prototype, 'state', { get() { return (window as any).__started ? 'running' : 'suspended'; } });
  });
  await page.goto('/en/museum/frequency-universe');
  const play = page.locator('.clip-player__play');
  await expect(play).toBeEnabled({ timeout: 30_000 });
  await play.click();
  await expect.poll(() => page.evaluate(() => typeof (window as any).__start)).toBe('function');
  await release(page);
  await expect(page.locator('.sx__bar .seg button').first()).toBeEnabled({ timeout: 30_000 });
  await page.evaluate(() => { (window as any).__started = true; (window as any).__start(); });
  await pressed(play);
  await expect(page.locator('.fu')).toContainText('Full recording ready');
  await page.waitForTimeout(2600);
  await pressed(play);
  await play.click();
  await pressed(play, 'false');
  const types = (await transport(page)).map(({ type }) => type);
  expect(types.lastIndexOf('pause')).toBeGreaterThan(types.lastIndexOf('play'));
  await play.click();
  await pressed(play);
  expect(await loadedSeconds(page, 0)).toBeGreaterThan(11.5);
});
