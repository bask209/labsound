import { test, expect, type Locator, type Page } from '@playwright/test';

/** The page's own fetch, with files matching `pattern` stopping after `hold` bytes until released, failed or aborted. */
async function gate(page: Page, pattern: string, hold: number) {
  await page.addInitScript(([pattern, hold]) => {
    const original = window.fetch.bind(window);
    const state = { open: false, requests: [] as { url: string; aborted: boolean; fail: () => void; go: () => void }[], transport: [] as any[] };
    (window as any).__load = state;
    window.fetch = async (input, init) => {
      const url = String(input);
      if (!new RegExp(pattern as string).test(url)) return original(input, init);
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
        state.transport.push({ type: message.type, frames: message.channels?.[0].length, range: message.range });
      }
      return (post as any).call(this, message, ...rest);
    };
  }, [pattern, hold] as const);
}
const release = (page: Page) => page.evaluate(() => { const l = (window as any).__load; l.open = true; for (const r of l.requests) r.go(); });
const fail = (page: Page) => page.evaluate(() => { for (const r of (window as any).__load.requests) r.fail(); });
const transport = (page: Page) => page.evaluate(() => (window as any).__load.transport as { type: string; frames?: number }[]);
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
  { id: 'lossy', root: '.lc', play: '.lc__play', clip: '#lc-clip', measured: (p: Page) => p.getByTestId('lossy-full') },
] as const;

for (const room of rooms) {
  test.describe(room.id, () => {
    test('plays the first seconds, keeps them until Stop, then plays and measures the whole recording', async ({ page }) => {
      test.setTimeout(90_000);
      await gate(page, MASTER, 600_000);
      await page.goto(`/en/museum/${room.id}`);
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
  await expect(page.locator('.ll__real')).toHaveCount(0);
  await page.locator('.room-play__toggle').first().click();
  await pressed(page.locator('.room-play__toggle').first());
  await fail(page);
  await expect(page.locator('.ll')).toContainText('Couldn’t load the rest.');
  await page.evaluate(() => { (window as any).__load.open = true; });
  await page.locator('.ll').getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.ll__real')).toBeVisible({ timeout: 30_000 });
  await pressed(page.locator('.room-play__toggle').first());
  await expect(page.locator('.ll__result code').first()).toHaveText(hash);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('loudness: a test begun on the first seconds keeps them for all its pairs', async ({ page }) => {
  test.setTimeout(90_000);
  await gate(page, '/piano-nocturne' + MASTER, 300_000);
  await page.goto('/en/museum/loudness-illusion');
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

test('dsd: plays before the DFF file arrives, and says nothing about the bits until it has compared them', async ({ page }) => {
  test.setTimeout(90_000);
  await gate(page, 'piano-nocturne\\.dff$', 100_000);
  await page.goto('/en/museum/dsd');
  const listen = page.locator('section[aria-labelledby="dsd-listen"]');
  const play = listen.locator('.rooms-b-transport button').first();
  await expect(play).toBeEnabled({ timeout: 40_000 });
  await play.click();
  await pressed(play);
  await expect(page.getByTestId('dsd-identical')).toHaveText('…');
  await expect(listen.locator('.predict__reveal')).toHaveCount(0);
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
