import { readFileSync } from 'node:fs';
import { test, expect, type Page, type Request } from '@playwright/test';
import type { AnalysisRequest } from '../../src/lib/worker-client/protocol';
import AxeBuilder from '@axe-core/playwright';
import { wavPair } from './audio-harness/wav-pair';
import { LIVE_ROUTES, pathFor } from '../../src/lib/i18n/routes';

const PAIRS: [string, string][] = [
  ['/en', '/es'], ['/en/museum', '/es/museo'], ['/en/challenges', '/es/retos'], ['/en/lab', '/es/laboratorio'],
  ['/en/audio-quality', '/es/calidad-de-audio'], ['/en/open-science', '/es/ciencia-abierta'], ['/en/glossary', '/es/glosario'],
  ['/en/privacy', '/es/privacidad'], ['/en/museum/fourier', '/es/museo/fourier'],
  ['/en/museum/frequency-universe', '/es/museo/universo-de-frecuencias'], ['/en/museum/lossy', '/es/museo/con-perdida'],
  ['/en/challenges/abx', '/es/retos/abx'], ['/en/for-teachers', '/es/para-docentes'], ['/en/guides', '/es/guias'], ['/en/guides/flac-vs-mp3', '/es/guias/flac-vs-mp3'], ['/en/guides/hi-res-vs-cd', '/es/guias/alta-resolucion-vs-cd'], ['/en/guides/what-is-lufs', '/es/guias/que-son-los-lufs'], ['/en/guides/fake-flac', '/es/guias/flac-falso'], ['/en/guides/blind-abx-test', '/es/guias/prueba-abx-a-ciegas'], ['/en/guides/what-is-a-spectrogram', '/es/guias/que-es-un-espectrograma'], ['/en/challenges/guess-the-codec', '/es/retos/adivina-el-codec'], ['/en/challenges/frequency-hunter', '/es/retos/cazador-de-frecuencias'], ['/en/challenges/audio-memory', '/es/retos/memoria-auditiva'], ['/en/challenges/volume-illusion', '/es/retos/ilusion-de-volumen'], ['/en/challenges/stereo-detective', '/es/retos/detective-estereo'], ['/en/challenges/beyond-cd', '/es/retos/mas-alla-del-cd'], ['/en/challenges/codec-detective', '/es/retos/detective-de-codecs'], ['/en/challenges/sound-of-the-day', '/es/retos/sonido-del-dia'], ['/en/challenges/spot-the-compressed', '/es/retos/encuentra-la-comprimida'], ['/en/museum/waves', '/es/museo/ondas'], ['/en/museum/digital-microscope', '/es/museo/microscopio-digital'], ['/en/museum/stereo', '/es/museo/estereo'], ['/en/museum/lossless', '/es/museo/sin-perdida'], ['/en/museum/perception', '/es/museo/percepcion'], ['/en/your-hearing', '/es/tu-audicion'], ['/en/headphone-speaker-test', '/es/prueba-audifonos-altavoces'], ['/en/museum/hardware', '/es/museo/equipos'], ['/en/museum/loudness-illusion', '/es/museo/ilusion-de-sonoridad'], ['/en/my-results', '/es/mis-resultados'],
];

/**
 * Records every request. There are no exceptions: LabSound runs no analytics or other third-party script (ADR-010).
 * Anything external, any method other than GET or HEAD, or any request body fails.
 */
/** Synthetic private file names used by the tests: never allowed anywhere in a request, URL or body, location included. */
const METADATA_MARKER = 'sol-a63-private-wav-title';
const NAME_MARKERS = [METADATA_MARKER, 'private-recording-name', 'zq-private', 'queued-',
  ...['another', 'mine-a', 'mine-b', 'my-dsd', 'my-master', 'phone', 'secret-take', 'source', 'x', 'y'].map((n) => `/${n}.`),
  ...['another.wav', 'mine-a.wav', 'mine-b.wav', 'my-dsd.dsf', 'my-master.flac', 'phone.wav', 'secret-take.wav', 'source.wav']];
/** A full SHA-256 digest (the form file fingerprints take) never belongs in a request path or body. */
const DIGEST = /(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/;
/** Library recordings carry their public manifest checksum, and nothing else, as a query. */
const LIBRARY_VERSIONS = new Set(readFileSync('public/audio/manifest.json', 'utf8').match(/"sha256": "[\da-f]{64}"/g)!.map((entry) => entry.slice(11, -1)));
const versionedRecording = (u: URL) => /^\/audio\/[\w-]+\/[\w.-]+$/.test(u.pathname) && u.search.startsWith('?v=') && LIBRARY_VERSIONS.has(u.search.slice(3));

function auditNetwork(page: Page, origin = `127.0.0.1:${process.env.PW_PORT ?? 47831}`) {
  const bad: string[] = [];
  page.on('request', (r: Request) => {
    const u = new URL(r.url());
    if (u.protocol === 'data:' || u.protocol === 'blob:') return;
    const fullUrl = decodeURIComponent(r.url()).toLowerCase();
    for (const m of NAME_MARKERS) if (fullUrl.includes(m)) bad.push(`private file name in request URL ${r.url()}`);
    if (u.host === origin && DIGEST.test(u.pathname)) bad.push(`digest in request path ${r.url()}`);
    if (r.postData() && DIGEST.test(r.postData()!)) bad.push(`digest in request body to ${r.url()}`);
    if (u.host === origin && u.search && !versionedRecording(u)) bad.push(`query string on same-origin request ${r.url()}`);
    if (u.host !== origin) bad.push(`external: ${r.url()}`);
    if (r.method() !== 'GET' && r.method() !== 'HEAD') bad.push(`${r.method()} ${r.url()}`);
    if (r.postData()) bad.push(`body sent to ${r.url()}`);
  });
  return bad;
}

test.describe('bilingual routes and SEO metadata', () => {
  for (const [en, es] of PAIRS) {
    test(`${en} ⇄ ${es}`, async ({ page }) => {
      for (const [path, lang, other] of [[en, 'en', es], [es, 'es', en]] as const) {
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(e.message));
        const res = await page.goto(path);
        expect(res?.status()).toBe(200);
        await expect(page.locator('html')).toHaveAttribute('lang', lang);
        await expect(page.locator(`link[rel=alternate][hreflang=${lang === 'en' ? 'es' : 'en'}]`)).toHaveAttribute('href', new RegExp(`${other.replace(/\//g, '\\/')}$`));
        await expect(page.locator('link[rel=alternate][hreflang=x-default]')).toHaveCount(1);
        await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', new RegExp(`${path.replace(/\//g, '\\/')}$`));
        expect((await page.title()).length).toBeGreaterThan(5);
        await expect(page.locator('h1')).toHaveCount(1);
        // language switch points to the same route in the other language
        await expect(page.locator('[data-lang-switch]')).toHaveAttribute('href', other);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(0);
        expect(errors).toEqual([]);
      }
    });
  }

  test('unknown routes are not published', async ({ page }) => {
    const res = await page.goto('/en/museum/not-a-room');
    expect(res?.status()).toBe(404);
  });
});

test('no audio context or sound is created by navigation alone (no autoplay)', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__ctx = 0;
    const C = window.AudioContext;
    (window as any).AudioContext = class extends C { constructor(...a: any[]) { super(...a); (window as any).__ctx++; } };
  });
  for (const p of ['/en', '/en/museum/fourier', '/en/museum/lossy', '/en/challenges/abx', '/en/museum/frequency-universe', '/en/headphone-speaker-test']) {
    await page.goto(p);
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => (window as any).__ctx)).toBe(0);
  }
});

test('Audio Lab: analyzing a local file sends nothing over the network (privacy audit)', async ({ page }) => {
  const bad = auditNetwork(page);
  const inspected: Promise<void>[] = [];
  page.context().on('request', (request) => {
    inspected.push((async () => {
      const headers = await request.allHeaders();
      const parts = [request.url(), JSON.stringify(headers), request.postDataBuffer()?.toString('latin1') ?? ''];
      for (const part of parts) {
        const decoded = part.replace(/%([\da-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))).toLowerCase();
        for (const marker of [METADATA_MARKER, 'private-recording-name']) {
          if (decoded.includes(marker)) bad.push(`private marker in request to ${new URL(request.url()).origin}`);
        }
      }
    })());
  });
  await page.goto('/en/lab');
  // 1 s, 48 kHz, 16-bit stereo WAV generated in the test
  const sr = 48000, n = sr, ch = 2;
  const buf = Buffer.alloc(44 + n * ch * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * ch * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(ch, 22); buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * ch * 2, 28); buf.writeUInt16LE(ch * 2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * ch * 2, 40);
  for (let i = 0; i < n; i++) { const v = Math.round(Math.sin((2 * Math.PI * 1000 * i) / sr) * 0.25 * 32767); buf.writeInt16LE(v, 44 + i * 4); buf.writeInt16LE(v, 46 + i * 4); }
  const title = Buffer.from(METADATA_MARKER + '\0', 'ascii');
  const list = Buffer.alloc(20 + title.length + (title.length % 2));
  list.write('LIST', 0);
  list.writeUInt32LE(list.length - 8, 4);
  list.write('INFOINAM', 8);
  list.writeUInt32LE(title.length, 16);
  title.copy(list, 20);
  buf.writeUInt32LE(buf.length + list.length - 8, 4);
  await page.locator('input[type=file]').setInputFiles({
    name: 'private-recording-name.wav', mimeType: 'audio/wav', buffer: Buffer.concat([buf, list]),
  });
  await expect(page.getByText('48 kHz').first()).toBeVisible();
  // True peak of a 0.25-amplitude 1 kHz sine at 48 kHz ≈ 20·log10(0.25) = −12.04 dBTP (closed form)
  await expect(page.locator('.lab .readouts')).toContainText('−12.0 dBTP');
  // The name is on screen (this tab only), can be hidden, and never reaches the URL, storage or an export.
  await expect(page.locator('.lab__pick')).toContainText('private-recording-name.wav');
  await page.getByRole('tab', { name: 'Loudness' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export analysis (JSON)' }).click()]);
  expect(download.suggestedFilename()).not.toContain('private');
  const exported = readFileSync((await download.path())!, 'utf8');
  expect(exported).not.toContain('private-recording-name');
  expect(JSON.parse(exported).source.name).toBe('(hidden)');
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain('private-recording-name');
  await page.getByRole('checkbox', { name: 'Show file names' }).uncheck();
  await expect(page.locator('body')).not.toContainText('private-recording-name');
  expect(page.url()).not.toContain('private');
  await Promise.all(inspected);
  expect(bad).toEqual([]);
});

test('ABX: trial UI never reveals the answer, results reveal after N trials', async ({ page }) => {
  const bad = auditNetwork(page);
  await page.addInitScript(() => {
    let draws = 0;
    const getRandomValues = Crypto.prototype.getRandomValues;
    Crypto.prototype.getRandomValues = function (array) {
      if (array instanceof Uint32Array && array.length === 1) {
        array[0] = draws++ % 2 ? 0xc0000000 : 0x40000000;
        return array;
      }
      return getRandomValues.call(this, array);
    };
    const Original = AudioWorkletNode;
    window.AudioWorkletNode = class extends Original {
      constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
        super(context, name, options);
        if (name !== 'labsound-transport') return;
        this.port.addEventListener('message', ({ data }) => {
          if (data.type !== 'state' || !data.rendered) return;
          document.documentElement.dataset.xFrames = String((data.rendered.XA ?? 0) + (data.rendered.XB ?? 0));
          document.documentElement.dataset.audioRate = String(context.sampleRate);
        });
      }
    };
  });
  await page.goto('/en/challenges/abx');
  await page.selectOption('#abx-n', '10');
  await page.getByRole('button', { name: 'Load and check' }).click();
  await expect(page.getByText('Ready. Both versions are aligned')).toBeVisible({ timeout: 45_000 });
  for (const box of await page.locator('.abx__checks input').all()) await box.check();
  await page.getByRole('button', { name: 'Begin test' }).click();
  for (let i = 0; i < 10; i++) {
    await expect(page.getByRole('heading', { name: `Trial ${i + 1} of 10` })).toBeVisible();
    const answer = page.getByRole('button', { name: i % 2 ? 'X is A' : 'X is B' });
    await expect(answer).toBeDisabled();
    const readX = () => page.locator('html').evaluate((html) => Number(html.dataset.xFrames ?? 0));
    const before = await readX();
    await page.getByRole('button', { name: 'Play A' }).click();
    await expect(answer).toBeDisabled();
    expect(await readX()).toBe(before);
    await page.getByRole('button', { name: 'Play X' }).click();
    await expect(answer).toBeEnabled();
    const rate = Number(await page.locator('html').getAttribute('data-audio-rate'));
    expect(await readX() - before).toBeGreaterThanOrEqual(rate * 0.5);
    const html = await page.locator('.abx').innerHTML();
    for (const leak of ['MP3', 'FLAC', 'kbps', 'XA', 'XB', 'xIs', 'correct']) expect(html).not.toContain(leak);
    await page.getByRole('button', { name: 'Play B' }).click();
    for (const leak of ['MP3', 'FLAC', 'kbps', 'XA', 'XB', 'xIs', 'correct']) {
      expect(await page.locator('.abx').innerHTML()).not.toContain(leak);
    }
    await answer.click();
  }
  await expect(page.getByRole('heading', { name: 'Test complete' })).toBeVisible();
  await expect(page.locator('.abx__score')).toContainText('0 of 10 correctly');
  await expect(page.locator('.abx')).toContainText('p-value');
  expect(bad).toEqual([]);
});

test('language switch mid-exhibit keeps the Fourier mix (session state)', async ({ page }) => {
  await page.goto('/en/museum/fourier');
  await page.getByRole('button', { name: 'Sawtooth' }).click();
  await page.locator('[data-lang-switch]').click();
  await expect(page).toHaveURL(/\/es\/museo\/fourier$/);
  await expect(page.getByRole('button', { name: 'Diente de sierra' })).toHaveAttribute('aria-pressed', 'true');
});

test('Lossy room: real decode, alignment and level match produce numbers', async ({ page }) => {
  await page.goto('/en/museum/lossy');
  await page.locator('.room-body').scrollIntoViewIfNeeded();
  await expect(page.locator('.lc .readouts')).toContainText('kbps', { timeout: 45_000 });
  await page.getByRole('button', { name: 'Understand' }).click();
  await expect(page.locator('.lc__details')).toContainText('Aligned by');
  await expect(page.locator('.lc__details')).toContainText('LUFS');
});

test('no horizontal page scroll at 390 px and 768 px in either language', async ({ page }) => {
  test.setTimeout(300_000);
  const bad: string[] = [];
  for (const w of [390, 768]) {
    await page.setViewportSize({ width: w, height: 844 });
    for (const pair of PAIRS) for (const path of pair) {
      await page.goto(path);
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 30)); } });
      await page.waitForTimeout(300);
      const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (o > 0) bad.push(`${path}@${w}: ${o}px`);
    }
  }
  expect(bad).toEqual([]);
});

test('Spot offers three pairs, reveals the measured difference and saves the set', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/en/challenges/spot-the-compressed');
  await expect(page.getByRole('heading', { name: 'Which one is compressed?' })).toBeVisible();
  await page.getByRole('button', { name: 'Play 3 pairs' }).click();
  for (let n = 1; n <= 3; n++) {
    await expect(page.getByText(`Round ${n} of 3`)).toBeVisible({ timeout: 45_000 });
    await page.getByRole('button', { name: 'Pick version 1' }).click();
    await expect(page.locator('.spot__fb')).toContainText('difference measured');
    await expect(page.locator('.spot__answer--right')).toHaveCount(1);
    if (n === 1) {
      await expect(page.locator('.spot__fb')).toContainText('Largest change near');
      const first = page.getByRole('button', { name: 'Play version 1' });
      const second = page.getByRole('button', { name: 'Play version 2' });
      await first.click();
      await expect(first).toHaveAttribute('aria-pressed', 'true');
      await second.click();
      await expect(second).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Escape');
      await expect(second).toHaveAttribute('aria-pressed', 'false');
    }
    const next = page.getByRole('button', { name: n === 3 ? 'See result' : 'Next round' });
    await expect(next).toBeInViewport({ ratio: 1 });
    await next.click();
  }
  await expect(page.getByText('Saved on this device')).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('labsound.practice')!).runs[0]))
    .toMatchObject({ game: 'spot', total: 3, level: 'quick' });
  await page.getByRole('button', { name: 'Play again' }).click();
  await page.getByRole('button', { name: 'Play all 6 levels' }).click();
  await expect(page.getByText('Round 1 of 18 · Level 1 of 6')).toBeVisible({ timeout: 45_000 });
});

test('every room and game has its own share image, in both languages', async ({ page, request }) => {
  const seen = new Set<string>();
  for (const hub of ['/en/museum', '/en/challenges', '/es/museo', '/es/retos']) {
    await page.goto(hub);
    const links = await page.locator('main a').evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute('href')!))].filter((h) => /^\/(en|es)\/(museum|challenges|museo|retos)\//.test(h)));
    expect(links.length).toBeGreaterThanOrEqual(10);
    for (const href of links) {
      const html = await (await request.get(href)).text();
      const og = new URL(html.match(/property="og:image" content="([^"]+)"/)![1]!).pathname;
      expect(og, href).toMatch(new RegExp(`^/og/${href.slice(1, 3)}/[\\w-]+\\.png$`));
      expect((await request.get(og)).headers()['content-type'], og).toContain('image/png');
      seen.add(og);
    }
  }
  expect(seen.size).toBe(46);
});

test('localized Open Graph images exist for both languages', async ({ page, request }) => {
  for (const l of ['en', 'es']) {
    await page.goto(`/${l}`);
    const og = await page.locator('meta[property="og:image"]').getAttribute('content');
    expect(og).toMatch(new RegExp(`/og/${l}\\.png$`));
    const res = await request.get(new URL(og!).pathname);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('image/png');
  }
});

test('format matrix: lossy formats actually decode in this browser at native rate', async ({ page }) => {
  await page.goto('/en/audio-quality');
  await page.locator('.fm').scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Test lossy formats in this browser' }).click();
  for (const f of ['MP3', 'Opus (Ogg)', 'Vorbis (Ogg)']) await expect(page.locator('tr', { hasText: f }).locator('td').last()).toHaveText('Works (48 kHz)', { timeout: 30_000 });
});

test('ABX with your own two files: decoded, aligned and level-matched locally', async ({ page }) => {
  const bad = auditNetwork(page);
  const [a, b] = wavPair();
  await page.goto('/en/challenges/abx');
  await page.getByRole('button', { name: 'Your own two files' }).click();
  await page.getByLabel('File for A').setInputFiles({ name: 'mine-a.wav', mimeType: 'audio/wav', buffer: a });
  await page.getByLabel('File for B').setInputFiles({ name: 'mine-b.wav', mimeType: 'audio/wav', buffer: b });
  await expect(page.getByText('mine-b.wav')).toBeVisible();
  await page.getByRole('button', { name: 'Load and check' }).click();
  await expect(page.getByText('Ready. Both versions are aligned')).toBeVisible({ timeout: 30_000 });
  expect(bad).toEqual([]);
});

test('Audio Lab hands two loaded files to an in-page blind ABX test', async ({ page }) => {
  const [a, b] = wavPair();
  await page.goto('/en/lab');
  await page.locator('.lab input[type=file]').first().setInputFiles([{ name: 'x.wav', mimeType: 'audio/wav', buffer: a }, { name: 'y.wav', mimeType: 'audio/wav', buffer: b }]);
  await expect(page.locator('.lab__compare')).toContainText('300 samples', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Blind-test these two files (ABX)' }).click();
  await page.getByRole('button', { name: 'Load and check' }).click();
  await expect(page.getByText('Ready. Both versions are aligned')).toBeVisible({ timeout: 30_000 });
});

for (const [lang, route, segment, run, evidence, exportButton] of [
  ['en', '/en/lab', /Alignment by segment/, /Check for signs of past lossy encoding/, 'Evidence across the recording', 'Export analysis (JSON)'],
  ['es', '/es/laboratorio', /Alineación por segmento/, /Buscar señales de una codificación con pérdida anterior/, 'Indicios a lo largo de la grabación', 'Exportar análisis (JSON)'],
] as const) {
  test(`Audio Lab recording evidence shows alignment, provenance and v2 model cards in ${lang}`, async ({ page, request }) => {
    const bad = auditNetwork(page);
    const [a, b] = wavPair(9);
    await page.goto(route);
    await page.locator('.lab input[type=file]').first().setInputFiles([
      { name: 'recording-a.wav', mimeType: 'audio/wav', buffer: a },
      { name: 'recording-b.wav', mimeType: 'audio/wav', buffer: b },
    ]);
    const summary = page.locator('.lab__compare summary').filter({ hasText: segment });
    await expect(summary).toBeVisible({ timeout: 30_000 });
    await summary.focus();
    await summary.press('Enter');
    await expect(page.locator('.lab__compare').getByRole('columnheader')).toHaveCount(5);
    await page.locator('#lab-tab-provenance').click();
    await page.getByRole('button', { name: run }).click();
    const table = page.getByRole('table', { name: evidence });
    await expect(table.getByRole('rowheader')).toHaveCount(2, { timeout: 30_000 });
    const cardPaths = lang === 'en'
      ? ['/en/open-science/matching-v2', '/en/open-science/provenance-v2']
      : ['/es/ciencia-abierta/alineacion-v2', '/es/ciencia-abierta/procedencia-v2'];
    const rightsHeading = lang === 'en' ? 'Recording rights' : 'Derechos de las grabaciones';
    const panels = [
      ['#lab-tab-compare', '.lab__compare', cardPaths[0]],
      ['#lab-tab-provenance', '.prov', cardPaths[1]],
    ] as const;
    for (const [tab, panel, path] of panels) {
      await page.locator(tab).click();
      const link = page.locator(panel).getByRole('link', { name: /v2/ });
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', path);
      const response = await request.get((await link.getAttribute('href'))!);
      expect(response.status()).toBe(200);
      expect(await response.text()).toContain(`>${rightsHeading}</h2>`);
    }
    await page.locator('#lab-tab-loudness').click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: exportButton }).click(),
    ]);
    const report = JSON.parse(readFileSync((await download.path())!, 'utf8'));
    expect(report.comparison.lagSamples).toBe(300);
    expect(report.comparison.matching.segments.filter((item: { agrees: boolean }) => item.agrees).length).toBeGreaterThan(1);
    expect(report.provenance.intervals.map(({ startSeconds, endSeconds }: { startSeconds: number; endSeconds: number }) =>
      [startSeconds, endSeconds])).toEqual([[0, 4], [5, 9]]);
    for (const [tab, panel] of panels) {
      await page.locator(tab).click();
      const accessibility = await new AxeBuilder({ page }).include(panel)
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(accessibility.violations).toEqual([]);
    }
    expect(bad).toEqual([]);
  });
}

test('Audio Lab: make FLAC and MP3 versions of your own file, compared with the source, all local', async ({ page }) => {
  const bad = auditNetwork(page);
  const [a] = wavPair();
  await page.goto('/en/lab');
  await page.getByRole('button', { name: /Make versions of your file/ }).click();
  await page.locator('.lab input[type=file]').first().setInputFiles({ name: 'secret-take.wav', mimeType: 'audio/wav', buffer: a });
  const make = page.locator('.lab__make');
  await expect(make).toBeVisible({ timeout: 30_000 });
  const showNames = page.getByRole('checkbox', { name: 'Show file names' });
  await expect(showNames).toBeChecked();
  // Lossless control: FLAC 16-bit of a 16-bit source must align at 0 samples with no residual
  await make.getByLabel('Format').selectOption('flac-16');
  await make.getByRole('button', { name: 'Make FLAC 16-bit' }).click();
  await expect(make.getByRole('status')).toContainText('secret-take.wav → FLAC 16-bit', { timeout: 60_000 });
  await showNames.uncheck();
  await expect(page.locator('body')).not.toContainText('secret-take');
  await expect(make.getByRole('status')).toContainText('#1 → FLAC 16-bit', { timeout: 60_000 });
  await expect(page.locator('.lab__compare')).toContainText('Comparing #1 with #1 → FLAC 16-bit');
  await expect(page.locator('.lab__compare')).toContainText('0 samples', { timeout: 30_000 });
  // Lossy: MP3 128 kbps from the source (select the source again first)
  await page.locator('.lab__pick').first().click();
  await make.getByLabel('Format').selectOption('mp3-128');
  await expect(make.getByText(/LAME under the GNU Lesser General Public License/)).toBeVisible();
  for (const name of ['License and notices', 'Corresponding source']) {
    const href = (await make.getByRole('link', { name }).getAttribute('href'))!;
    expect((await page.request.get(href)).ok()).toBe(true);
  }
  await make.getByRole('button', { name: 'Make MP3 128 kbps' }).click();
  await expect(make.getByRole('status')).toContainText('#1 → MP3 128 kbps', { timeout: 60_000 });
  const comparison = page.locator('.lab__compare');
  await expect(comparison).toContainText('Comparing #1 with #1 → MP3 128 kbps', { timeout: 30_000 });
  const readout = comparison.locator('dl');
  await expect(readout).toBeVisible({ timeout: 30_000 });
  const compared = await readout.innerText();
  await page.getByRole('button', { name: 'Remove #1 → FLAC 16-bit', exact: true }).click();
  await expect(comparison).toContainText('Comparing #1 with #1 → MP3 128 kbps');
  await expect(readout).toHaveText(compared, { useInnerText: true });
  const download = make.getByRole('link', { name: 'Download this version' });
  const oldUrl = (await download.getAttribute('href'))!;
  await expect(download).toHaveAttribute('download', 'labsound-version-mp3-128.mp3');
  await page.locator('.lab input[type=file]').first().setInputFiles({ name: 'another.wav', mimeType: 'audio/wav', buffer: a });
  await expect(make).toContainText('Encode #3 in this browser');
  await expect(download).toHaveCount(0);
  expect(await page.evaluate(async (url) => fetch(url).then(() => true, () => false), oldUrl)).toBe(false);
  await expect(page.locator('body')).not.toContainText('secret-take');
  expect(bad).toEqual([]);
});

test('Audio Lab revokes a removed version download and never exports file names', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 850 });
  const [audio] = wavPair();
  await page.goto('/en/lab');
  const input = page.locator('.lab input[type=file]').first();
  await page.getByRole('button', { name: /Make versions of your file/ }).click();
  await input.setInputFiles({ name: 'first.wav', mimeType: 'audio/wav', buffer: audio });
  const make = page.locator('.lab__make');
  await make.getByLabel('Format').selectOption('flac-16');
  await make.getByRole('button', { name: 'Make FLAC 16-bit' }).click();
  const link = make.getByRole('link', { name: 'Download this version' });
  const url = (await link.getAttribute('href'))!;
  await page.getByRole('button', { name: 'Remove first.wav → FLAC 16-bit', exact: true }).click();
  await expect(make).toBeVisible();
  await expect(link).toHaveCount(0);
  expect(await page.evaluate((url) => fetch(url).then(() => true, () => false), url)).toBe(false);

  const showNames = page.getByRole('checkbox', { name: 'Show file names' });
  await expect(showNames).toBeChecked();
  await page.getByRole('button', { name: 'Clear all files' }).click();
  await input.setInputFiles({ name: 'second.wav', mimeType: 'audio/wav', buffer: audio });
  await expect(page.locator('.lab__pick')).toContainText('second.wav');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export analysis (JSON)' }).click(),
  ]);
  const report = JSON.parse(readFileSync((await download.path())!, 'utf8'));
  expect(report.source.name).toBe('(hidden)');
  expect(report.comparison).toBeNull();
  expect(report.provenance).toBeNull();
});

test('Audio Lab Clear cancels a pending inline ABX comparison', async ({ page }) => {
  await page.addInitScript(() => {
    const gate = { armed: false, held: 0, cancelled: false };
    Object.assign(window, { inlineComparisonGate: gate });
    window.Worker = class extends Worker {
      postMessage(message: any, transfer?: Transferable[] | StructuredSerializeOptions) {
        if (gate.armed && message.op === 'compare') {
          gate.held = message.id;
          return;
        }
        if (message.op === 'cancel' && message.id === gate.held) {
          gate.cancelled = true;
          this.dispatchEvent(new MessageEvent('message', {
            data: { v: message.v, type: 'error', id: message.id, code: 'E_CANCELLED' },
          }));
          return;
        }
        super.postMessage(message, transfer as Transferable[]);
      }
    };
  });
  const [a, b] = wavPair();
  await page.goto('/en/lab');
  await page.locator('.lab input[type=file]').first().setInputFiles([
    { name: 'x.wav', mimeType: 'audio/wav', buffer: a },
    { name: 'y.wav', mimeType: 'audio/wav', buffer: b },
  ]);
  await page.getByRole('button', { name: 'Blind-test these two files (ABX)' }).click();
  await page.evaluate(() => { (window as any).inlineComparisonGate.armed = true; });
  await page.getByRole('button', { name: 'Load and check' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).inlineComparisonGate.held)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Clear all files' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).inlineComparisonGate.cancelled)).toBe(true);
  await expect(page.locator('.abx')).toHaveCount(0);
});

test('Audio Lab reports samples rounded and clipped by 16-bit FLAC export', async ({ page }) => {
  const rate = 48_000, frames = 4096;
  const wav = Buffer.alloc(44 + frames * 4);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(3, 20); // IEEE float
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 4, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(32, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(frames * 4, 40);
  wav.writeFloatLE(0.4 / 32768, 44);
  wav.writeFloatLE(1.25, 48);
  wav.writeFloatLE(-1.25, 52);
  await page.goto('/en/lab');
  await page.getByRole('button', { name: /Make versions of your file/ }).click();
  await page.locator('.lab input[type=file]').first().setInputFiles({ name: 'float.wav', mimeType: 'audio/wav', buffer: wav });
  const make = page.locator('.lab__make');
  await make.getByLabel('Format').selectOption('flac-16');
  await expect(make.getByText(/rounds samples to 16 bits without dither/)).toBeVisible();
  await make.getByRole('button', { name: 'Make FLAC 16-bit' }).click();
  await expect(make.getByRole('status')).toContainText('Samples rounded: 1. Samples clipped: 2.');
});

test('Audio Lab: removing the source during version decode cancels it without adding an orphan', async ({ page }) => {
  await page.addInitScript(() => {
    const gate = { held: false, cancelled: false, release: () => {} };
    Object.assign(window, { labDecodeGate: gate });
    window.Worker = class extends Worker {
      #versionDecode: number | undefined;

      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', (event) => {
          if (event.data.id !== this.#versionDecode || event.data.type !== 'result') return;
          event.stopImmediatePropagation();
          gate.held = true;
          gate.release = () => {
            this.#versionDecode = undefined;
            this.dispatchEvent(new MessageEvent('message', { data: event.data }));
          };
        });
      }

      postMessage(message: any, transfer?: Transferable[] | StructuredSerializeOptions) {
        if (message.op === 'decode' && message.payload.bytes[0] === 0x66) this.#versionDecode = message.id;
        if (message.op === 'cancel' && message.id === this.#versionDecode) gate.cancelled = true;
        super.postMessage(message, transfer as Transferable[]);
      }
    };
  });
  const gate = () => (window as unknown as { labDecodeGate: { held: boolean; cancelled: boolean; release: () => void } }).labDecodeGate;
  const [a] = wavPair();
  await page.goto('/en/lab');
  await page.getByRole('button', { name: /Make versions of your file/ }).click();
  await page.locator('.lab input[type=file]').first().setInputFiles({ name: 'source.wav', mimeType: 'audio/wav', buffer: a });
  const make = page.locator('.lab__make');
  await make.getByLabel('Format').selectOption('flac-16');
  await make.getByRole('button', { name: 'Make FLAC 16-bit' }).click();
  await expect.poll(() => page.evaluate(gate).then((state) => state.held)).toBe(true);
  await page.getByRole('button', { name: 'Remove source.wav', exact: true }).click();
  await expect.poll(() => page.evaluate(gate).then((state) => state.cancelled)).toBe(true);
  await page.evaluate(() => (window as unknown as { labDecodeGate: { release: () => void } }).labDecodeGate.release());
  await expect(page.locator('.lab__list li')).toHaveCount(0);
  await expect(make).toHaveCount(0);
});

test('Audio Lab: clearing the workspace leaves queued files unread', async ({ page }) => {
  await page.addInitScript(() => {
    const reads: string[] = [];
    let release = () => {};
    Object.assign(window, { labReads: reads, releaseLabRead: () => release() });
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () {
      if (this.name.startsWith('queued-')) {
        reads.push(this.name);
        if (this.name === 'queued-first.wav') await new Promise<void>((resolve) => { release = resolve; });
      }
      return read.call(this);
    };
  });
  const reads = () => page.evaluate(() => (window as unknown as { labReads: string[] }).labReads);
  const [a] = wavPair();
  await page.goto('/en/lab');
  const input = page.locator('.lab input[type=file]').first();
  await input.setInputFiles(['first', 'second'].map((name) => ({ name: `queued-${name}.wav`, mimeType: 'audio/wav', buffer: a })));
  await expect.poll(reads).toEqual(['queued-first.wav']);
  await page.getByRole('button', { name: 'Clear all files' }).click();
  await page.evaluate(() => (window as unknown as { releaseLabRead: () => void }).releaseLabRead());
  await input.setInputFiles({ name: 'queued-new.wav', mimeType: 'audio/wav', buffer: a });
  await expect(page.getByRole('heading', { name: 'File details' })).toBeVisible();
  expect(await reads()).toEqual(['queued-first.wav', 'queued-new.wav']);
  await expect(page.locator('.lab__list li')).toHaveCount(1);
});

test('Frequency Universe: playback drives the explorer and the precise spectrogram; clicking seeks', async ({ page }) => {
  await page.goto('/en/museum/frequency-universe');
  await page.locator('.fu').scrollIntoViewIfNeeded();
  // The explorer opens on its CPU heatmap, with a playhead driven by the transport bus.
  const stage = page.locator('.sx__stage');
  await expect(stage).toHaveAttribute('aria-roledescription', 'interactive spectrogram');
  await expect(stage).toHaveAttribute('data-cpu', '');
  await expect(page.locator('.sx__map')).toBeVisible();
  // The precise 2D view is mounted on demand (formats lane change: it moved under "Measure precisely").
  await page.getByText('Measure precisely: 2D heatmap with a spectrum slice').click();
  await page.locator('.spectro__canvas').waitFor();
  await page.waitForTimeout(1500);
  await page.locator('.clip-player__play').click();
  await page.waitForTimeout(1200);
  const x1 = await page.locator('.spectro__playhead').evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).m41);
  expect(x1).toBeGreaterThan(0);
  await expect.poll(() => stage.getAttribute('data-playhead').then(Number)).toBeGreaterThan(0);
  await page.locator('.spectro__canvas').scrollIntoViewIfNeeded(); // the canvas can sit below the fold (Firefox)
  const box = (await page.locator('.spectro__canvas').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.5);
  // Poll: on slow CI runners (Firefox + virtual audio device) the worklet's position report can lag the seek.
  const sec = () => page.locator('.clip-player__time').innerText().then((t) => parseFloat(t.split('/')[0]));
  await expect.poll(sec, { timeout: 5000 }).toBeGreaterThan(5);
  expect(await sec()).toBeLessThan(9.5);
});

test('format visuals respond to direct manipulation (PCM ladder, prediction lens, codec lens, DSD scope, size map)', async ({ page }) => {
  await page.goto('/en/museum/lossless');
  const pcm = page.locator('section[aria-labelledby="fmt-pcm"]');
  await pcm.scrollIntoViewIfNeeded();
  const snr = pcm.getByTestId('fmt-pcm-snr');
  const before = await snr.innerText();
  const canvas = pcm.locator('canvas');
  const b = (await canvas.boundingBox())!;
  // Drag the bit-depth ruler upwards: more bits, higher measured SNR.
  await page.mouse.move(b.x + b.width - 46, b.y + b.height * 0.5);
  await page.mouse.down(); await page.mouse.move(b.x + b.width - 46, b.y + b.height * 0.5 - 60, { steps: 5 }); await page.mouse.up();
  await expect(pcm.getByLabel(/Bit depth/)).not.toHaveValue('3');
  expect(parseFloat(await snr.innerText())).toBeGreaterThan(parseFloat(before));
  // Keyboard on the ladder: ] adds a bit.
  await canvas.focus(); const v = Number(await pcm.getByLabel(/Bit depth/).inputValue()); await page.keyboard.press(']');
  await expect(pcm.getByLabel(/Bit depth/)).toHaveValue(String(Math.min(16, v + 1)));
  await page.locator('.depth-switch').getByRole('button', { name: 'Understand' }).click();
  // Prediction lens: arrow keys move the magnifier, the sample readout follows.
  const lens = page.locator('.fz--lens');
  await lens.scrollIntoViewIfNeeded();
  const slider = lens.getByRole('slider');
  const at = Number(await slider.getAttribute('aria-valuenow'));
  await slider.focus(); await page.keyboard.press('Shift+ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuenow', String(at + 32));
  await expect(lens.locator('.fz__bits code')).toHaveText(/^[01×0-9 ]+$/);

  await page.goto('/en/museum/dsd');
  const scope = page.locator('section[aria-labelledby="fmt-dsd"]');
  await scope.scrollIntoViewIfNeeded();
  await expect(page.locator('astro-island[ssr]').filter({ has: scope })).toHaveCount(0);
  await scope.locator('canvas').focus(); await page.keyboard.press('ArrowDown');
  await expect(scope.locator('output[for="fmt-dsd-a"]')).toHaveText('0.35');

  await page.goto('/en/museum/lossy');
  const lossy = page.locator('section[aria-labelledby="fmt-lossy"]');
  await page.locator('.lossy-b-plots-anchor').scrollIntoViewIfNeeded();
  await expect(lossy).toBeVisible({ timeout: 45_000 });
  await expect(lossy.locator('.readout-line')).toContainText('lost more than 12 dB');
  await lossy.getByRole('slider', { name: 'Moment to inspect' }).focus(); await page.keyboard.press('Shift+ArrowRight');
  await expect(lossy.getByRole('button', { name: 'MP3 320 kbps CBR' })).toBeVisible();

  await page.goto('/en/audio-quality');
  await page.locator('.fm').scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: /^FLAC/ }).click();
  await expect(page.locator('#fm-explain')).toContainText('bit for bit');
  await expect(page.locator('tr[data-on]')).toContainText('FLAC');
});

test('ABX survives a language switch mid-test without losing answers or re-randomizing', async ({ page }) => {
  await page.goto('/en/challenges/abx');
  await page.selectOption('#abx-n', '10');
  await page.getByRole('button', { name: 'Load and check' }).click();
  await expect(page.getByText('Ready. Both versions are aligned')).toBeVisible({ timeout: 45_000 });
  for (const box of await page.locator('.abx__checks input').all()) await box.check();
  await page.getByRole('button', { name: 'Begin test' }).click();
  // answers stay locked until X has actually been rendered in this trial (Astra A1 P0)
  await expect(page.getByRole('button', { name: 'X is A' })).toBeDisabled();
  await page.keyboard.press('1');
  await expect(page.getByRole('heading', { name: 'Trial 1 of 10' })).toBeVisible();
  for (let i = 0; i < 3; i++) { await page.getByRole('button', { name: 'Play X' }).click(); await page.getByRole('button', { name: 'X is A' }).click(); }
  await expect(page.getByRole('heading', { name: 'Trial 4 of 10' })).toBeVisible();
  const resume = await page.evaluate(() => sessionStorage.getItem('labsound.abx.resume'));
  expect(resume).not.toBeNull();
  expect(resume).not.toContain('"xIs"');
  expect(JSON.parse(resume!)).toEqual({ runId: expect.any(String) });
  await page.locator('[data-lang-switch]').click();
  await expect(page).toHaveURL(/\/es\/retos\/abx$/);
  await expect(page.getByRole('heading', { name: 'Continúa tu prueba a ciegas' })).toBeVisible();
  await page.getByRole('button', { name: 'Continuar la prueba' }).click();
  await expect(page.getByRole('heading', { name: 'Ensayo 4 de 10' })).toBeVisible({ timeout: 45_000 });
  for (let i = 3; i < 10; i++) { await page.getByRole('button', { name: 'Reproducir X' }).click(); await page.getByRole('button', { name: 'X es B' }).click(); }
  await expect(page.getByRole('heading', { name: 'Prueba terminada' })).toBeVisible();
  await page.getByText('Ensayo por ensayo').click();
  const answers = await page.locator('.abx table tbody tr td:nth-child(3)').allInnerTexts();
  expect(answers).toEqual(['A', 'A', 'A', 'B', 'B', 'B', 'B', 'B', 'B', 'B']);
});

async function openInspector(page: Page, name: 'Loudness' | 'Sonoridad' | 'Spectrum' | 'Provenance') {
  if (await page.evaluate(() => matchMedia('(min-width: 1200px)').matches)) {
    await page.getByRole('tab', { name, exact: true }).click();
  }
}

test('Audio Lab workflow A: prepared versions, interval selection drives the analysis, exports work', async ({ page }) => {
  await page.goto('/en/lab');
  await page.locator('.wf--examples').click();
  await page.locator('.lab__ex .btn--solid').click();
  await expect(page.locator('.lab__compare')).toContainText('Aligned with a stable offset', { timeout: 45_000 });
  await page.locator('.wov__canvas').scrollIntoViewIfNeeded();
  const bx = (await page.locator('.wov__canvas').boundingBox())!;
  await page.mouse.move(bx.x + bx.width * 0.25, bx.y + 40); await page.mouse.down();
  await page.mouse.move(bx.x + bx.width * 0.5, bx.y + 40, { steps: 6 }); await page.mouse.up();
  await expect(page.locator('.wov figcaption')).toContainText('Selection:');
  await expect(page.locator('.lab__cols h3').first()).toHaveText('Selected interval');
  await openInspector(page, 'Loudness');
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export spectrum (CSV)' }).click();
  const csv = await (await dl).path();
  const text = (await import('node:fs')).readFileSync(csv!, 'utf8');
  expect(text.split('\n')[0]).toBe('frequency_hz,level_dbfs');
  expect(text.split('\n').length).toBe(2049 + 1);
  const offenders = await page.evaluate(() => { const W = document.documentElement.clientWidth; return [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > W).slice(0, 5).map((e) => `${e.tagName}.${String(e.className).slice(0, 50)}:${Math.round(e.getBoundingClientRect().right)}`); });
  expect(offenders).toEqual([]);
});

test('games: guess the codec gives feedback; frequency hunter scores in cents; memory plays a melody', async ({ page }) => {
  await page.goto('/en/challenges/guess-the-codec');
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByText('Which codec made the mystery version?')).toBeVisible({ timeout: 45_000 });
  await page.locator('.game__options button').first().click();
  await expect(page.locator('.game__fb')).toContainText(/Correct|It was/);
  await page.goto('/en/challenges/frequency-hunter');
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: 'Lock it in' }).click();
  await expect(page.locator('[data-game="pitch"]').getByRole('status')).toContainText('cents away');
  await page.goto('/en/challenges/audio-memory');
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByText('Your turn: repeat it.')).toBeVisible({ timeout: 10_000 });
});

test('ABX null option is offered and explained', async ({ page }) => {
  await page.goto('/en/challenges/abx');
  await page.selectOption('#abx-var', 'flac');
  await expect(page.locator('.abx')).toContainText('A and B play exactly the same samples');
});

test('My Results: create an equipment setup, make it active, ABX shows it', async ({ page }) => {
  await page.goto('/en/my-results');
  await page.getByText('Your listening setups').click();
  await page.getByLabel('Name').fill('Desk DAC + open headphones');
  await page.getByLabel('Type').selectOption('usb-dac');
  await page.getByRole('button', { name: 'Save setup' }).click();
  await expect(page.locator('.setups__list')).toContainText('Desk DAC + open headphones');
  // Saving asks before it changes where results are filed.
  await expect(page.locator('.setups__list')).not.toContainText('In use');
  await expect(page.getByRole('button', { name: 'Yes, use this setup' })).toBeFocused();
  await page.getByRole('button', { name: 'Yes, use this setup' }).click();
  await expect(page.locator('.setups__list')).toContainText('In use');
  await page.goto('/en/challenges/abx');
  await page.selectOption('#abx-n', '10');
  await page.getByRole('button', { name: 'Load and check' }).click();
  await expect(page.getByText('Results will be saved for: Desk DAC + open headphones')).toBeVisible({ timeout: 45_000 });
});

test('inline glossary: a term in a room intro opens a localized definition popover', async ({ page }) => {
  await page.goto('/es/museo/universo-de-frecuencias');
  // Play-first rooms keep the intro behind the "Why?" disclosure; the glossary must still work there.
  await page.locator('.room-why summary').click();
  const term = page.locator('.room-why .term').first();
  await expect(term).toBeVisible();
  await term.click();
  const pop = page.locator('.term__pop:popover-open');
  await expect(pop).toBeVisible();
  await expect(pop.locator('a')).toHaveAttribute('href', /\/es\/glosario#/);
});

test('discovery moments: cancellation silence stamp; hand-built sawtooth is recognised', async ({ page }) => {
  await page.goto('/en/museum/waves');
  await page.getByRole('button', { name: 'Cancellation (opposite phase)' }).click();
  await expect(page.locator('.stamp--silence')).toBeVisible();
  await page.goto('/en/museum/fourier');
  await page.getByRole('button', { name: 'Sawtooth' }).click();
  // Nudge harmonic 1 slightly with the keyboard: shape becomes "custom" but still matches the sawtooth recipe
  const f1 = page.getByRole('slider', { name: 'Amplitude of harmonic 1' });
  await f1.focus(); await page.keyboard.press('ArrowUp');
  await expect(page.locator('.ff .stamp')).toContainText('sawtooth');
});

test('settings dialog: theme, detail level and language from one place', async ({ page }) => {
  await page.goto('/en/museum/fourier');
  await page.getByRole('button', { name: 'Settings' }).click();
  const dlg = page.getByRole('dialog', { name: 'Your settings' });
  await expect(dlg).toBeVisible();
  await dlg.getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await dlg.getByRole('button', { name: 'Investigate' }).click();
  await expect(page.locator('details[data-method]')).toHaveAttribute('open', '');
  await dlg.getByRole('link', { name: 'Español' }).click();
  await expect(page).toHaveURL(/\/es\/museo\/fourier$/);
});

test('no page allows the Cloudflare analytics beacon or any other third-party script (ADR-010)', async ({ request }) => {
  // Every token of the script policy must be one we put there ourselves: 'self', 'wasm-unsafe-eval' or a script hash.
  const OK = /^('self'|'wasm-unsafe-eval'|'sha(256|384|512)-[A-Za-z0-9+/=]+')$/;
  const paths = [...LIVE_ROUTES].flatMap((id) => [pathFor(id, 'en'), pathFor(id, 'es')]);
  for (const [path, status] of [...paths.map((p) => [p, 200] as const), ['/', 200] as const, ['/en/no-such-page', 404] as const]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(status);
    const html = await res.text();
    const metas = [...html.matchAll(/<meta\s+http-equiv="content-security-policy"\s+content="([^"]+)"/gi)].map((m) => m[1]);
    expect(metas.length, `${path}: one CSP meta`).toBe(1);
    const directives = metas[0].split(';').map((d) => d.trim().split(/\s+/));
    const scripts = directives.filter(([name]) => /^script-src(-elem|-attr)?$/i.test(name));
    expect(scripts.map(([name]) => name.toLowerCase()), path).toEqual(['script-src']);
    expect(scripts[0].slice(1).filter((t) => !OK.test(t)), path).toEqual([]);
    expect(scripts[0], path).toContain("'self'");
  }
});

test('the analytics beacon is refused on every kind of page even when the edge injects it (ADR-010)', async ({ page }) => {
  const bad = auditNetwork(page);
  const ran: string[] = [];
  await page.exposeFunction('__beaconRan', (w: string) => { ran.push(w); });
  // Stand-in for Cloudflare's edge: inject the beacon tag the way Cloudflare's automatic setup does.
  await page.route('https://static.cloudflareinsights.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin' },
    body: `window.__beaconRan('beacon'); fetch('/cdn-cgi/rum', { method: 'POST', body: JSON.stringify({ location: location.href, eventType: 1, pageloadId: 'p' }) });` }));
  let rum = 0;
  await page.route('**/cdn-cgi/rum*', (r) => { rum++; return r.fulfill({ status: 204 }); });
  const inject = async (r: any) => { const res = await r.fetch(); const html = (await res.text()).replace('</body>', '<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/vtest" crossorigin="anonymous"></script></body>'); await r.fulfill({ response: res, body: html }); };
  // Pages that used to run analytics (home, hub, rooms, challenges index, reading pages) and private workflows alike.
  const PAGES = ['/en', '/es', '/en/museum', '/en/museum/fourier', '/es/museo/con-perdida', '/en/challenges', '/es/retos', '/en/glossary', '/en/privacy',
    '/en/guides/flac-vs-mp3', '/en/challenges/sound-of-the-day', '/en/lab', '/es/laboratorio', '/en/challenges/abx', '/en/my-results', '/es/mis-resultados',
    '/en/your-hearing', '/en/museum/perception', '/en/museum/hardware'];
  for (const path of PAGES) await page.route(`**${path}`, inject);
  await page.addInitScript(() => { (window as any).__csp = []; document.addEventListener('securitypolicyviolation', (e) => (window as any).__csp.push(e.blockedURI)); });
  for (const path of PAGES) {
    await page.goto(path);
    await expect.poll(() => page.evaluate(() => (window as any).__csp as string[]), { message: path }).toEqual(expect.arrayContaining([expect.stringContaining('static.cloudflareinsights.com/beacon.min.js/vtest')]));
    expect(await page.evaluate(() => crossOriginIsolated), path).toBe(true);
  }
  await page.goto('about:blank'); // leaving the last page is when a running beacon would send its final report
  await page.waitForTimeout(300);
  expect(ran).toEqual([]);
  expect(rum).toBe(0);
  // Chromium starts the refused request before failing it; Firefox and WebKit never create it.
  expect(bad.filter((x) => x !== 'external: https://static.cloudflareinsights.com/beacon.min.js/vtest')).toEqual([]);
});

test('Wave Room interference field: keyboard-movable listener finds a cancellation', async ({ page }) => {
  await page.goto('/en/museum/waves');
  const ear = page.getByRole('button', { name: /^Listener:/ });
  await ear.focus();
  // Opposite polarity: the axis of symmetry (y = 2.5 m) is a line of exact cancellation.
  await page.getByLabel('Speaker 2 in opposite polarity').check();
  await expect(page.locator('.if .readouts')).toContainText('Cancellation');
  // The stamp needs the cancellation to be heard (fix lane roomsA): play the tone, then the stamp toast appears.
  await expect(page.locator('.stamp-toast__card')).toHaveCount(0);
  await page.locator('.room-play__action button').first().click();
  await expect(page.locator('.stamp-toast__card')).toContainText('Room stamp earned');
  await ear.focus();
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('Shift+ArrowUp');
  await expect(page.locator('.if .readouts')).not.toContainText('Cancellation');
});

test('Digital Microscope: aliasing readout and measured SNR match theory', async ({ page }) => {
  await page.goto('/en/museum/digital-microscope');
  await page.locator('.mic__controls input[type=range]').fill('30000');
  await expect(page.locator('.mic__alias')).toContainText('appears at 18,000 Hz'); // 48 kHz − 30 kHz, closed form
  // 16-bit undithered full-scale sine: 6.02·16 + 1.76 = 98.1 dB; measured must be within 0.5 dB
  const txt = await page.locator('.mic__qctl .readout-line').innerText();
  const [, theo, meas] = /([\d.]+) dB · measured: ([\d.]+) dB/.exec(txt)!;
  expect(theo).toBe('98.1');
  expect(Math.abs(Number(meas) - 98.08)).toBeLessThan(0.5);
});

test('Digital Microscope explains the phase-dependent samples at Nyquist', async ({ page }) => {
  await page.goto('/en/museum/digital-microscope');
  await page.getByRole('button', { name: '8 kHz', exact: true }).click();
  await page.locator('.mic__controls input[type=range]').fill('4000');
  const boundary = page.locator('.mic__alias');
  await expect(boundary).toContainText('At Nyquist (4,000 Hz)');
  await expect(boundary).toContainText('every sample falls on a zero crossing');
  await expect(page.locator('.mic__scope canvas')).toHaveAccessibleName(/zero crossing/);
  await page.getByLabel('Shift the tone phase by 90°').check();
  await expect(boundary).toContainText('samples alternate between +0.8 and −0.8');
  await page.locator('.mic__controls input[type=range]').fill('4010');
  await expect(boundary).toContainText('appears at 3,990 Hz');
});

test('Stereo Space: flipping one channel shows negative correlation and mono cancellation', async ({ page }) => {
  await page.goto('/en/museum/stereo');
  await expect(page.getByRole('button', { name: 'Play in stereo' })).toBeEnabled({ timeout: 30_000 });
  await page.locator('.depth-switch').getByRole('button', { name: 'Understand' }).click();
  const corr = async () => Number((await page.locator('.st .readouts div').first().locator('dd').innerText()).replace('−', '-'));
  await expect.poll(corr).not.toBeNaN(); // measured on the whole recording, after Play is already possible
  const before = await corr();
  await page.getByLabel('Flip the polarity of the right channel').check();
  await expect.poll(corr).toBeCloseTo(-before, 2); // r(L, −R) = −r(L, R), exactly
  await page.getByRole('slider', { name: /^Stereo width/i }).fill('0'); // width 0 = mono: L′ = R′
  await page.getByLabel('Flip the polarity of the right channel').uncheck();
  await expect.poll(corr).toBeCloseTo(1, 3);
  await page.getByRole('button', { name: 'Play in stereo' }).click();
  await expect(page.locator('.st').getByRole('button', { name: 'Stop' })).toBeVisible();
  await page.locator('.st').getByRole('button', { name: 'Stop' }).click();
  await expect(page.locator('.st').getByRole('button', { name: 'Play in stereo' })).toBeVisible();
});

test('Lossless room: real recording round-trips exactly; noise barely compresses', async ({ page }) => {
  await page.goto('/en/museum/lossless');
  await page.getByRole('button', { name: 'Verify the round trip' }).click();
  const res = page.locator('.ll__result');
  await expect(res).toContainText('0 differences');
  const hashes = await res.locator('code').allInnerTexts();
  expect(hashes[0]).toBe(hashes[1]);
  const pct = async () => Number(/(\d+(?:\.\d+)?)% of the original/.exec(await page.locator('.ll__verify .readout-line').innerText())![1]);
  const clip = await pct();
  await page.getByRole('button', { name: 'White noise' }).click();
  await expect.poll(pct).toBeGreaterThan(clip);
  expect(await pct()).toBeGreaterThan(85); // uniform noise is near-incompressible
  await expect(page.locator('.ll__real')).toHaveCount(0);
});

test('homepage sound pad: keyboard-only first minute completes and links onward', async ({ page }) => {
  await page.goto('/en');
  const pad = page.getByRole('application', { name: /Sound pad/ });
  // A key pressed before the island hydrates is lost (slow CI Firefox): wait until Astro removes `ssr`.
  await expect(page.locator('astro-island:has(.pad)')).not.toHaveAttribute('ssr', { timeout: 15_000 });
  await pad.focus();
  await page.keyboard.press('Space');
  await expect(page.locator('.pad__read')).toContainText('Hz');
  // Guide steps count only while sound plays; slow CI audio start must finish before the moves.
  await expect(pad).toHaveAttribute('aria-label', /Playing\./, { timeout: 15_000 });
  await page.keyboard.press('ArrowRight'); // an actual pitch step
  await page.keyboard.press('ArrowUp'); // an actual additional harmonic
  await page.locator('.pad').getByRole('button', { name: 'Spectrum' }).click();
  await expect(page.locator('.pad__win')).toContainText('Fourier synthesis');
  await expect(page.locator('.pad__next')).toHaveAttribute('href', '/en/museum/fourier');
});

test('Lossy room reveal wipe: one scale, divider moves by keyboard, side-by-side still available', async ({ page }) => {
  await page.goto('/en/museum/lossy');
  await page.locator('.lc').scrollIntoViewIfNeeded();
  const range = page.getByLabel('Move the divider between the master (left) and the encoded version (right)');
  await page.locator('.lossy-b-plots-anchor').scrollIntoViewIfNeeded();
  await expect(range).toBeVisible({ timeout: 45_000 });
  await range.focus(); await page.keyboard.press('Home');
  await expect(page.locator('.lc__wipe-top')).toHaveCSS('clip-path', 'inset(0px 0px 0px 0%)');
  await expect(range).toHaveAttribute('aria-valuetext', '0% master, 100% encoded');
  await page.getByRole('button', { name: 'Side by side' }).click();
  await expect(page.locator('.lc__wipe')).toHaveCount(0);
});

test('connected journey: Lossy room pair opens preloaded in the Audio Lab (no URL parameters)', async ({ page }) => {
  await page.goto('/en/museum/lossy');
  await page.locator('.lc').scrollIntoViewIfNeeded();
  await page.locator('.lc select').nth(1).selectOption('opus-64');
  // The link hands over the pair being heard, which stays the previous one until the new format has loaded.
  await expect(page.locator('.lc [data-abx-preset]')).toHaveAttribute('data-abx-preset', /\|opus-64$/, { timeout: 30_000 });
  await page.getByRole('link', { name: 'Analyze this pair in the Audio Lab' }).click();
  await expect(page).toHaveURL(/\/en\/lab$/);
  await expect(page.locator('#ex-b')).toHaveValue('opus-64');
  await expect(page.locator('.lab__list li')).toHaveCount(2, { timeout: 30_000 });
  await expect(page.locator('.lab__list')).toContainText('Opus 64');
});

test('Volume illusion: preference and loudness are scored separately across five rounds', async ({ page }) => {
  await page.goto('/en/challenges/volume-illusion');
  await page.getByRole('button', { name: 'Start five rounds' }).click();
  for (let i = 0; i < 5; i++) {
    await expect(page.getByText(`Round ${i + 1} of 5`)).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: i % 2 ? 'Version 1 sounds better' : 'They sound the same' }).click();
    await page.getByRole('button', { name: 'Version 1 is louder' }).click();
    await expect(page.locator('.vi')).toContainText('exact same file');
    await page.getByRole('button', { name: i === 4 ? 'See result' : 'Next round' }).click();
  }
  await expect(page.locator('.vi .game__finish')).toContainText(/preferred the louder copy .* out of 2/);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('labsound.practice')!).runs[0]))
    .toMatchObject({ game: 'volume', total: 5 });
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(page.getByText('Round 1 of 5')).toBeVisible();
});

test('Stereo detective: four cases with find + name steps and a final score', async ({ page }) => {
  await page.goto('/en/challenges/stereo-detective');
  await page.getByRole('button', { name: 'Start four cases' }).click();
  for (let i = 0; i < 4; i++) {
    await expect(page.getByText(`Round ${i + 1} of 4`)).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Version 1 was altered' }).click();
    await page.getByRole('button', { name: 'Folded to mono' }).click();
    await expect(page.locator('.sd .spot__fb')).toBeVisible();
    await page.getByRole('button', { name: i === 3 ? 'See result' : 'Next round' }).click();
  }
  await expect(page.locator('.sd .game__finish')).toContainText('of 4 cases');
});

test('Beyond CD: CD version is built in the browser and the measured difference is shown', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    // Index 14 of the full manifest is Xedone. The native-capture pool draws the flute spot mic.
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = (array) => {
      if (array instanceof Uint32Array && array.length === 1) {
        array[0] = 14;
        return array;
      }
      return random(array);
    };
  });
  await page.goto('/en/challenges/beyond-cd');
  await page.getByRole('button', { name: 'Start five rounds' }).click();
  await expect(page.getByText('Round 1 of 5')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Flute spot mic (mono, orchestra bleed)', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Version 2 is the CD' }).click();
  const diff = await page.locator('.bcd .spot__fb p').nth(1).innerText();
  const db = Number(/(−?[\d.]+) dB relative/.exec(diff)![1].replace('−', '-'));
  // Exact processing behavior is covered by tests/unit/beyond-cd.test.ts.
  expect(db).toBeLessThan(-5); expect(db).toBeGreaterThan(-100);
});

test('Codec detective: evidence chart with measured band edges, then a clue', async ({ page }) => {
  await page.goto('/en/challenges/codec-detective');
  await page.getByRole('button', { name: 'Open five cases' }).click();
  await expect(page.getByText('Case 1 of 5')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.cdet figcaption')).toContainText('measured upper band edge');
  // Which kind of case comes first is random; "Insufficient evidence" is always an answer and always judged.
  await page.getByRole('button', { name: 'Insufficient evidence' }).click();
  await expect(page.locator('.cdet .game__verdict')).toContainText(/Right: Insufficient evidence|Wrong. The answer was: /);
  await expect(page.locator('.cdet .spot__fb')).toContainText(/does not prove it|cannot separate them/);
});

test('Audio Quality Center: library-rate row is labelled inferred and OS rate as unavailable', async ({ page }) => {
  await page.goto('/en/audio-quality');
  await page.getByRole('button', { name: 'Check my audio path' }).click();
  const row = page.locator('.qc__table tr', { hasText: 'LabSound sample recordings' });
  await expect(row).toContainText('Inferred');
  await expect(page.locator('.qc__table tr', { hasText: 'Operating-system / device output rate' })).toContainText('Not available');
});

test('the microscope describes the error statistics of unclipped TPDF dither in both languages', async ({ page }) => {
  for (const [path, explanation] of [
    ['/en/museum/digital-microscope', /does not clip.*variance.*constant/i],
    ['/es/museo/microscopio-digital', /no se recorte.*varianza.*constante/i],
  ] as const) {
    await page.goto(path);
    await expect(page.locator('.mic__qctl')).toContainText(explanation);
  }
});

test('true-peak method labels follow the audio sample rate', async ({ page }) => {
  const [wav] = wavPair(2);
  let rate = 48_000;
  await page.route('https://**/*', (route) => route.abort());
  await page.route(/\/audio\/.+\.flac(?:\?|$)/, async (route) => {
    const body = Buffer.from(wav);
    body.writeUInt32LE(rate, 24);
    body.writeUInt32LE(rate * 4, 28);
    await route.fulfill({ contentType: 'audio/wav', body });
  });
  for (const [prefix, loudness, mastering, peak] of [
    ['/en/museum', 'loudness-illusion', 'mastering', 'true peak'],
    ['/es/museo', 'ilusion-de-sonoridad', 'masterizacion', 'pico verdadero'],
  ] as const) {
    rate = 48_000;
    await page.goto(`${prefix}/${loudness}`);
    await page.locator('.lw').scrollIntoViewIfNeeded();
    await expect(page.locator('.lw__verdict')).toContainText(`${peak} (8×)`);
    await page.goto(`${prefix}/${mastering}`);
    await page.locator('.ms').scrollIntoViewIfNeeded();
    await expect(page.locator('.ms')).toContainText(`${peak} (8×)`);
    rate = 96_000;
    await page.reload();
    await page.locator('.ms').scrollIntoViewIfNeeded();
    await expect(page.locator('.ms')).toContainText(`${peak} (4×)`);
  }
});

test('Loudness war: limiter raises measured loudness; normalisation matches both within 0.1 LU', async ({ page }) => {
  await page.goto('/en/museum/loudness-illusion');
  const lw = page.locator('.lw'); await lw.scrollIntoViewIfNeeded();
  await expect(lw.locator('.lw__verdict')).toContainText(/plays [\d.]+ LU louder/, { timeout: 60_000 });
  const gap = Number((await lw.locator('.lw__verdict').innerText()).match(/plays ([\d.]+) LU/)![1]);
  expect(gap).toBeGreaterThan(3);
  await lw.getByLabel('Loudness normalisation (match both by measured loudness)').check();
  await expect(lw.locator('.lw__verdict')).toContainText('same loudness', { timeout: 60_000 });
  const r = Number((await lw.locator('.lw__verdict').innerText()).match(/re-measured difference ([\d.]+) LU/)![1]);
  expect(r).toBeLessThanOrEqual(0.1);
  const lufs = await lw.locator('.lw__nums dd').allInnerTexts();
  expect(lufs[0]).toBe(lufs[4]); // integrated loudness of both versions at playback level
  await lw.getByRole('button', { name: 'Listen' }).first().click();
  await expect(lw.getByRole('button', { name: 'Stop' })).toBeVisible();
  await lw.locator('#lw-drive').fill('0');
  await expect(lw.locator('.lw__verdict')).toContainText('the limiter does nothing', { timeout: 60_000 });
});

test('Loudness level lab: dragging the wave moves loudness and peak together until the ceiling, then the gap closes', async ({ page }) => {
  await page.goto('/en/museum/loudness-illusion');
  const ll = page.locator('.ll'); await ll.scrollIntoViewIfNeeded();
  const verdict = ll.locator('.ll__verdict');
  await expect(verdict).toContainText('Nothing reaches the ceiling', { timeout: 30_000 });
  await page.locator('.depth-switch').getByRole('button', { name: 'Understand' }).click();
  const num = async (i: number) => Number((await ll.locator('.ll__nums dd').nth(i).innerText()).replace('−', '-').replace(/[^\d.-]/g, ''));
  const [l0, p0, g0] = [await num(0), await num(1), await num(2)];
  const wave = ll.getByRole('slider', { name: 'Turn it up or down' }).first();
  await wave.focus(); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  await expect(wave).toHaveAttribute('aria-valuenow', '-2');
  expect(await num(0)).toBeCloseTo(l0 - 2, 1); expect(await num(1)).toBeCloseTo(p0 - 2, 1); expect(await num(2)).toBeCloseTo(g0, 1);
  const box = (await wave.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.7); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + box.width / 2, box.y + box.height * (0.7 - i * 0.08));
  await page.mouse.up();
  expect(Number(await wave.getAttribute('aria-valuenow'))).toBeGreaterThan(8);
  await expect(verdict).toContainText('The limiter holds the peaks at −1 dBFS');
  expect(await num(1)).toBeLessThanOrEqual(-1);
  expect(await num(2)).toBeLessThan(g0 - 2);
  await ll.getByRole('button', { name: 'Clip them (0 dBFS)' }).click();
  await expect(verdict).toContainText('cut off at full scale');
  await ll.getByRole('button', { name: 'Listen at this setting' }).click();
  await expect(ll.getByRole('button', { name: 'Stop' })).toBeVisible();
});

test('Hardware room: digital volume costs measured SNR; a 24-bit path recovers it', async ({ page }) => {
  await page.goto('/en/museum/hardware');
  const dv = page.locator('.dv'); await dv.scrollIntoViewIfNeeded();
  await expect(dv.locator('p[role="status"]')).toContainText('8.0 bits', { timeout: 30_000 });
  await page.locator('.depth-switch').getByRole('button', { name: 'Understand' }).click();
  const snr = async () => Number((await dv.locator('.dv__nums dd').nth(1).innerText()).replace(/[^\d.]/g, ''));
  const s16 = await snr();
  await dv.getByLabel('24-bit').check();
  await expect(dv.locator('p[role="status"]')).toContainText('more than a CD', { timeout: 30_000 });
  expect(await snr()).toBeGreaterThan(s16 + 40);
  await dv.getByRole('button', { name: 'Listen: volume in software' }).click();
  await expect(dv.getByRole('button', { name: 'Stop' })).toBeVisible();
});

test('Perception pitch run: keyboard answers, instant feedback, live track, save retry and one more round', async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = (array) => {
      const values = random(array);
      if (values instanceof Uint8Array && values.length === 1) values[0] = 0; // the first tone is always the higher one
      return values;
    };
    // Storage refused until the test allows it, to exercise the save-failure retry.
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args: Parameters<IDBFactory['open']>) {
      if (!(window as Window & { allowIdb?: boolean }).allowIdb) throw new DOMException('refused', 'SecurityError');
      return open.apply(this, args);
    };
  });
  await page.goto('/en/museum/perception');
  const task = page.locator('section[aria-labelledby="pt"]');
  await task.getByRole('button', { name: 'Start', exact: true }).click();
  const first = task.getByRole('button', { name: 'First', exact: true });
  const progress = task.getByRole('progressbar');
  for (let trial = 0; trial < 14; trial++) {
    const right = trial % 3 !== 2;
    await expect(first).toHaveAttribute('aria-disabled', 'false', { timeout: 10_000 });
    await page.keyboard.press(right ? (trial % 2 ? '1' : 'ArrowLeft') : (trial % 2 ? '2' : 'ArrowRight'));
    if (trial === 0) {
      await expect(first).toHaveClass(/is-right/);
      await expect(task.locator('.pc__fb')).toHaveText(/Right/);
      expect(Number(await progress.getAttribute('aria-valuenow'))).toBeGreaterThan(0);
    }
    if (trial === 2) {
      await expect(task.getByRole('button', { name: 'Second', exact: true })).toHaveClass(/is-wrong/);
      await expect(first).toHaveClass(/is-missed/);
    }
    if (trial === 4) await expect(task.locator('.pc__streak')).toHaveText('2 in a row');
  }
  const result = task.getByRole('status');
  await expect(result).toContainText('Trials used: 14. Reversals: 8 (6 usable, 6 needed).');
  await expect(result).toContainText(/cents: about 1\/\d+ of a semitone/);
  await expect(result.getByRole('img')).toHaveAttribute('aria-label', /14 answers, 8 reversals/);
  await expect(task.getByRole('alert')).toContainText('could not be saved');
  const again = task.getByRole('button', { name: 'One more round' });
  await expect(again).toBeFocused();
  await page.evaluate(() => { (window as Window & { allowIdb?: boolean }).allowIdb = true; });
  await task.getByRole('button', { name: 'Try saving again' }).click();
  await expect(task.getByRole('alert')).toHaveCount(0);
  await expect(task.getByText(/Your best so far: [\d.]+ Hz/)).toBeVisible();
  await again.click();
  await expect(task.getByText(/^Level \d+$/)).toBeVisible();
});

test('Perception run: Stop all sound pauses the pair, keeps the answer locked and stops the auto-play chain (audit N4)', async ({ page }) => {
  await page.goto('/en/museum/perception');
  const task = page.locator('section[aria-labelledby="pt"]');
  await task.getByRole('button', { name: 'Start', exact: true }).click();
  await page.locator('[data-stop-all]').first().evaluate((b: HTMLButtonElement) => b.click());
  await expect(task.locator('.pc__fb')).toHaveText(/Paused/);
  const first = task.getByRole('button', { name: 'First', exact: true });
  await expect(first).toHaveAttribute('aria-disabled', 'true');
  await page.waitForTimeout(2000);
  await expect(task.locator('.pc__fb')).toHaveText(/Paused/); // nothing played by itself
  await expect(first).toHaveAttribute('aria-disabled', 'true');
  await task.getByRole('button', { name: 'Play again' }).click();
  await expect(first).toHaveAttribute('aria-disabled', 'false', { timeout: 10_000 });
});

test('Perception masking map: probe moves by pointer and keyboard, marks are drawn, nothing is stored', async ({ page }) => {
  await page.goto('/en/museum/perception');
  const mm = page.locator('.mm'); await mm.scrollIntoViewIfNeeded();
  await mm.getByRole('button', { name: 'Play noise and tone' }).click();
  await expect(mm.getByRole('button', { name: 'Stop' })).toBeVisible();
  const box = (await mm.locator('canvas').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.3);
  const before = await mm.locator('.mm__readout').innerText();
  await mm.locator('.mm__probe').focus(); await page.keyboard.press('ArrowUp');
  await expect(mm.locator('.mm__readout')).not.toHaveText(before);
  await mm.getByRole('button', { name: 'I hear the tone here' }).click();
  await mm.getByRole('button', { name: 'I can’t hear it here' }).click();
  await expect(mm.locator('canvas')).toHaveAttribute('aria-label', /2 marks \(1 heard\)/);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }))).not.toContain('mm');
});

test('DSD World: real DSD64 file averages to its sine, noise is shaped upward, DSF = DFF, converted audio plays', async ({ page }) => {
  await page.goto('/en/museum/dsd');
  const room = page.locator('.dsd'); await room.scrollIntoViewIfNeeded();
  await expect(page.getByTestId('dsd-density')).toContainText('ones out of 4,096 bits', { timeout: 30_000 });
  await expect(page.getByTestId('dsd-rise')).toContainText(' dB', { timeout: 30_000 });
  const rise = Number((await page.getByTestId('dsd-rise').innerText({ timeout: 30_000 })).match(/([\d.]+) dB/)![1]);
  expect(rise).toBeGreaterThan(30);
  await expect(page.getByTestId('dsd-made')).toContainText('(expected 62.5 %)');
  const made = Number((await page.getByTestId('dsd-made').innerText()).match(/: ([\d.]+) %/)![1]);
  expect(Math.abs(made - 62.5)).toBeLessThan(0.1);
  await page.getByLabel('first order').check();
  await expect(page.getByTestId('dsd-made')).toContainText('(expected 62.5 %)');
  const listen = page.locator('section[aria-labelledby="dsd-listen"]');
  await listen.getByRole('button', { name: 'Play the converted DSD' }).click();
  await expect(page.getByTestId('dsd-identical')).toContainText('identical, all 11,289,600 bits');
  // One Play press does not earn the stamp: the converted DSD and the PCM original both have to be heard.
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('labsound.progress') ?? '{}').stamps?.['exhibit.dsd'])).toBeUndefined();
  await expect(listen.getByRole('button', { name: 'Stop' })).toBeVisible();
  await listen.getByRole('button', { name: 'Play the original PCM' }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('labsound.progress') ?? '{}').stamps?.['exhibit.dsd'])).toEqual(expect.any(String));
  await expect(listen.getByRole('button', { name: 'Play the converted DSD' })).toBeVisible();
  await expect(listen.getByRole('button', { name: 'Stop' })).toHaveAttribute('aria-pressed', 'true');
});

for (const [room, panel] of [['hardware', '.dv'], ['loudness-illusion', '.lw'], ['mastering', '.ms']]) {
  test(`${room}: playback works when Play is the first gesture`, async ({ page }) => {
    // Headless Chromium reports navigator.userActivation as active after navigation, so count AudioContext
    // creations instead: preparation must not need a context before the visitor presses Play (audit N11).
    await page.addInitScript(() => {
      const Native = window.AudioContext;
      (window as any).contextsMade = 0;
      window.AudioContext = class extends Native { constructor(...a: any[]) { super(...a); (window as any).contextsMade++; } } as any;
    });
    await page.goto(`/en/museum/${room}`);
    const exhibit = page.locator(panel);
    const play = exhibit.locator('button[aria-pressed].btn--solid').first();
    await exhibit.scrollIntoViewIfNeeded(); // client:visible islands hydrate on scroll, which is not a user activation
    await expect(play).toBeEnabled({ timeout: 30_000 });
    expect(await page.evaluate(() => (window as any).contextsMade)).toBe(0);
    await expect(exhibit.getByRole('alert')).toHaveCount(0);
    await play.click();
    await expect(play).toHaveAttribute('aria-pressed', 'true');
    await expect(exhibit.getByRole('alert')).toHaveCount(0);
  });
}

test('Mastering ignores a late failure from the previously selected recording', async ({ page }) => {
  await page.addInitScript(() => {
    const fetchOriginal = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (!new URL(String(input), location.href).pathname.endsWith('/jazz-trio/master.flac')) return fetchOriginal(input, init);
      return new Promise((_, reject) => {
        Object.assign(window, {
          oldMasterRequest: {
            fail: () => reject(new Error('late failure')),
            aborted: () => init?.signal?.aborted ?? false,
          },
        });
      });
    };
  });
  await page.goto('/en/museum/mastering');
  await expect.poll(() => page.evaluate(() => !!(window as any).oldMasterRequest)).toBe(true);
  await page.locator('#ms-clip').selectOption('piano-nocturne');
  const play = page.locator('.ms__listen button[aria-pressed]').first();
  await expect(play).toBeEnabled({ timeout: 30_000 });
  expect(await page.evaluate(() => (window as any).oldMasterRequest.aborted())).toBe(true);
  await page.evaluate(() => (window as any).oldMasterRequest.fail());
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.ms').getByRole('alert')).toHaveCount(0);
});

test('Mastering Studio: loud preset raises measured loudness, matched comparison verified, untouched is identical', async ({ page }) => {
  await page.goto('/en/museum/mastering');
  await page.locator('.depth-switch').getByRole('button', { name: 'Understand' }).click();
  const ms = page.locator('.ms'); await ms.scrollIntoViewIfNeeded();
  await ms.getByRole('button', { name: 'Loud', exact: true }).click();
  await expect(page.getByTestId('ms-status')).toContainText('same measured loudness', { timeout: 60_000 });
  const r = Number((await page.getByTestId('ms-status').innerText()).match(/re-measured difference ([\d.]+) LU/)![1]);
  expect(r).toBeLessThanOrEqual(0.1);
  const cells = await page.getByTestId('ms-table').locator('tbody tr').first().locator('td').allInnerTexts();
  const lufs = cells.map((c) => Number(c.replace('−', '-').replace(/[^\d.-]/g, '')));
  expect(lufs[1]).toBeGreaterThan(lufs[0] + 3);
  await expect(ms.locator('.ms__prov summary')).toContainText(/\((\d+) active stages\)/);
  await ms.getByRole('button', { name: 'Play your master' }).click();
  await expect(ms.getByRole('button', { name: 'Stop' })).toBeVisible();
  await ms.getByRole('button', { name: 'Untouched' }).click();
  await expect(ms.locator('.ms__prov summary')).toContainText('(0 active stages)', { timeout: 60_000 });
  await ms.getByLabel('Match loudness (BS.1770) before comparing').uncheck();
  await expect(page.getByTestId('ms-status')).toContainText('measures 0.0 LU', { timeout: 60_000 });
});

test('Audio Lab provenance: runs locally on a lossless file, answers with one of three honest statuses, sends nothing', async ({ page }) => {
  const bad = auditNetwork(page);
  await page.goto('/en/lab');
  const flac = readFileSync('public/audio/jazz-trio/master.flac');
  await page.locator('input[type=file]').setInputFiles({ name: 'my-master.flac', mimeType: 'audio/flac', buffer: flac });
  await openInspector(page, 'Provenance');
  const prov = page.locator('.prov');
  await prov.getByRole('button', { name: 'Check for signs of past lossy encoding' }).click({ timeout: 45_000 });
  await expect(page.getByTestId('prov-verdict')).toContainText(/Consistent with a past lossy encoding|No evidence of past lossy encoding|Inconclusive/, { timeout: 30_000 });
  await expect(prov).toContainText('The recording’s full encoding history remains unknown.');
  expect(bad).toEqual([]);
});

test('Audio Lab accepts a DSF file: converted locally to 88.2 kHz PCM with the one-bit facts kept', async ({ page }) => {
  const bad = auditNetwork(page);
  await page.goto('/en/lab');
  await page.locator('input[type=file]').setInputFiles({ name: 'my-dsd.dsf', mimeType: 'application/octet-stream', buffer: readFileSync('public/audio/dsd/piano-nocturne.dsf') });
  const table = page.locator('.lab__table');
  await expect(table).toContainText('88.2 kHz PCM, converted in your browser', { timeout: 45_000 });
  await expect(table).toContainText('DSF');
  await expect(table).toContainText('dsd');
  await expect(page.locator('.lab .readouts').first()).toContainText('LUFS');
  expect(bad).toEqual([]);
});

test('SEO: exhibit pages carry valid LearningResource + BreadcrumbList JSON-LD; home carries WebSite', async ({ page }) => {
  for (const [route, types] of [['/en/museum/stereo', ['LearningResource', 'BreadcrumbList']], ['/es/museo/sin-perdida', ['LearningResource', 'BreadcrumbList']], ['/en', ['WebSite']]] as const) {
    await page.goto(route);
    const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
    const found = blocks.flatMap((b) => [JSON.parse(b)].flat()).map((x) => x['@type']);
    for (const t of types) expect(found).toContain(t);
  }
  await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute('content', 'en_US');
});

test.describe('phone width (390 px): A5 layout and naming regressions', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  for (const [lang, lab, abx, menu, trial, play, prepare, begin] of [
    ['en', '/en/lab', '/en/challenges/abx', 'Menu', 'Trial 1 of', 'Play X', 'Load and check', 'Begin test'],
    ['es', '/es/laboratorio', '/es/retos/abx', 'Menú', 'Ensayo 1 de', 'Reproducir X', 'Cargar y verificar', 'Comenzar la prueba'],
  ] as const) {
    test(`${lang}: menu toggle keeps its name; live ABX trial and loaded Lab inspector fit`, async ({ page }) => {
      await page.goto(lab);
      const toggle = page.locator('[data-menu-toggle]');
      await expect(toggle).toBeVisible();
      await expect(page.getByRole('button', { name: menu, exact: true })).toBeVisible();
      // a loaded native-rate WAV fills the inspector's rate explanation
      const sr = 48000, n = sr / 4; const buf = Buffer.alloc(44 + n * 2);
      buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
      buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
      for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / sr) * 8000), 44 + i * 2);
      await page.locator('input[type=file]').first().setInputFiles({ name: 'phone.wav', mimeType: 'audio/wav', buffer: buf });
      await expect(page.locator('.lab__table').first()).toBeVisible({ timeout: 20_000 });
      expect(await overflow(page)).toBeLessThanOrEqual(0);

      await page.goto(abx);
      await page.getByRole('button', { name: prepare }).click();
      await expect(page.locator('.abx__checks')).toBeVisible({ timeout: 45_000 });
      for (const box of await page.locator('.abx__checks input').all()) await box.check();
      await page.getByRole('button', { name: begin }).click();
      await expect(page.getByRole('heading', { name: new RegExp(trial) })).toBeVisible();
      await page.getByRole('button', { name: play }).click();
      for (const el of await page.locator('.abx__pad, .abx__answer').all()) {
        const box = (await el.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(390);
      }
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    });
  }
});

test.describe('docked player on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('playing clip stays controllable after scrolling away; dock pauses, returns and passes axe', async ({ page }) => {
    await page.goto('/es/museo/universo-de-frecuencias');
    await page.locator('.fu').scrollIntoViewIfNeeded(); // the exhibit hydrates when visible
    const play = page.locator('.clip-player__play').first();
    await page.locator('.sx__stage').waitFor(); // the explorer (the precise 2D view now mounts on demand)
    await page.waitForFunction(() => !document.querySelector('.fu')?.closest('astro-island')?.hasAttribute('ssr')); // before this the button can still be replaced
    await play.scrollIntoViewIfNeeded();
    await play.click();
    await expect(page.locator('.clip-dock')).toHaveCount(0); // player in view: no dock
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const dock = page.locator('.clip-dock');
    await expect(dock).toBeVisible();
    const box = (await dock.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(390); expect(box.y + box.height).toBeLessThanOrEqual(844);
    const t0 = await dock.locator('.clip-dock__time').innerText();
    await page.waitForTimeout(700);
    expect(await dock.locator('.clip-dock__time').innerText()).not.toBe(t0); // position keeps moving
    const r = await new AxeBuilder({ page }).include('.clip-dock').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(r.violations.map((v) => v.id)).toEqual([]);
    await dock.getByRole('button', { name: 'Pausa' }).click();
    await expect(dock.getByRole('button', { name: 'Reproducir' })).toBeFocused(); // dock stays after use, focus kept
    await dock.locator('.clip-dock__back').click();
    await expect(page.locator('.clip-dock')).toHaveCount(0);
    await expect(play).toBeInViewport();
  });
});

test.describe('A6 regressions (Opus)', () => {
  test('sound pad: a start still waiting on the audio context never sounds after release or blur', async ({ page }) => {
    // Hold AudioContext.resume() until the test releases it (a slow audio device).
    await page.addInitScript(() => {
      const w = window as any; const orig = AudioContext.prototype.resume;
      const stateGet = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'state')!.get!;
      // Until released, the context reports itself suspended so the app must wait on resume().
      w.__held = []; w.__suspended = true;
      Object.defineProperty(BaseAudioContext.prototype, 'state', { configurable: true, get() { return w.__suspended ? 'suspended' : stateGet.call(this); } });
      AudioContext.prototype.resume = function (this: AudioContext) { return new Promise((res) => w.__held.push(() => { w.__suspended = false; orig.call(this).then(res); })); };
    });
    await page.goto('/en');
    const pad = page.getByRole('application', { name: /Sound pad/ });
    await pad.scrollIntoViewIfNeeded();
    const box = (await pad.boundingBox())!;
    // pointer: press, release before audio is ready, then let audio start
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down(); await page.mouse.up();
    await expect.poll(() => page.evaluate(() => (window as any).__held.length)).toBeGreaterThan(0);
    await page.evaluate(() => (window as any).__held.splice(0).forEach((f: () => void) => f()));
    await page.waitForTimeout(400);
    await expect(pad).not.toHaveAttribute('aria-label', /Playing\./);
    await expect(page.locator('[data-stop-all]')).toBeHidden();
    // keyboard: Space, then focus leaves before audio is ready
    await page.evaluate(() => { (window as any).__suspended = true; });
    await pad.focus(); await page.keyboard.press('Space'); await page.keyboard.press('Tab');
    await page.evaluate(() => (window as any).__held.splice(0).forEach((f: () => void) => f()));
    await page.waitForTimeout(400);
    await expect(pad).not.toHaveAttribute('aria-label', /Playing\./);
    await expect(page.locator('[data-stop-all]')).toBeHidden();
    // a deliberate new press still plays
    await page.evaluate(() => { (window as any).__suspended = true; });
    await pad.focus(); await page.keyboard.press('Space');
    await page.evaluate(() => (window as any).__held.splice(0).forEach((f: () => void) => f()));
    await expect(pad).toHaveAttribute('aria-label', /Playing\./);
    await page.keyboard.press('Space');
    await expect(pad).not.toHaveAttribute('aria-label', /Playing\./);
  });

  test('a Lab player gives up its dock and transport when the in-page ABX test takes the engine', async ({ page }) => {
    await page.addInitScript(() => {
      const loops: unknown[] = [];
      Object.assign(window, { labLoopCommands: loops });
      const post = MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage = function (message, ...args: any[]) {
        if (message?.type === 'loop') loops.push(message.range);
        Reflect.apply(post, this, [message, ...args]);
      };
    });
    await page.setViewportSize({ width: 390, height: 844 });
    const [a, b] = wavPair();
    await page.goto('/en/lab');
    await page.locator('.lab input[type=file]').first().setInputFiles([{ name: 'x.wav', mimeType: 'audio/wav', buffer: a }, { name: 'y.wav', mimeType: 'audio/wav', buffer: b }]);
    await expect(page.locator('.lab__compare')).toContainText('300 samples', { timeout: 30_000 });
    const play = page.locator('.lab .clip-player__play').first();
    await play.click(); await expect(play).toHaveAttribute('aria-pressed', 'true');
    await page.locator('.wov__canvas').first().press('Shift+ArrowLeft');
    await page.getByRole('button', { name: 'Loop the selection' }).click();
    const loop = () => page.evaluate(() => (window as any).labLoopCommands.at(-1));
    await expect.poll(loop).toMatchObject({ start: 0, end: expect.any(Number) });
    await play.click(); await expect(play).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('button', { name: 'Blind-test these two files (ABX)' }).click();
    await page.getByRole('button', { name: 'Load and check' }).click();
    await expect(page.getByText('Ready. Both versions are aligned')).toBeVisible({ timeout: 30_000 });
    const vol = page.getByRole('button', { name: 'Play a volume check' }).or(page.locator('.abx--setup .cluster .btn').first());
    await vol.click();
    await expect(vol).toHaveAttribute('aria-pressed', 'true');
    expect(await loop()).toBeNull();
    // scroll the Lab player well out of view (where a dock would appear for its own playback)
    await page.evaluate(() => { const r = document.querySelector('.lab .clip-player')!.getBoundingClientRect(); scrollBy(0, r.bottom + 200); });
    await page.waitForTimeout(400);
    expect(await page.locator('.lab .clip-player').first().evaluate((el) => el.getBoundingClientRect().bottom < 0)).toBe(true);
    // immediate reads while the ABX sample still plays (an auto-retrying assertion would pass once it ended)
    expect(await vol.getAttribute('aria-pressed')).toBe('true');
    expect(await page.locator('.clip-dock').count()).toBe(0); // the ABX test's playback is not the Lab clip's
    expect(await play.getAttribute('aria-pressed')).toBe('false');
    await page.locator('[data-stop-all]').click();
  });

  test('shortening a Lab selection below the loop minimum clears the previous loop', async ({ page }) => {
    await page.goto('/en/lab');
    await page.locator('.lab input[type=file]').first().setInputFiles({ name: 'loop.wav', mimeType: 'audio/wav', buffer: noiseWav(2, 1) });
    const play = page.locator('.lab .clip-player__play').first();
    const wave = page.locator('.wov__canvas').first();
    await wave.scrollIntoViewIfNeeded();
    const box = (await wave.boundingBox())!;
    const select = async (end: number) => {
      await page.mouse.move(box.x + box.width * 0.25, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * end, box.y + box.height / 2);
      await page.mouse.up();
    };
    // Use the keyboard to shorten the existing range after the play button scrolls into view.
    await select(0.45);
    await page.getByRole('button', { name: 'Loop the selection' }).click();
    await play.click();
    await expect(play).toHaveAttribute('aria-pressed', 'true');
    await wave.scrollIntoViewIfNeeded();
    const start = Number(await page.locator('.lab__wave-selection').first().getAttribute('data-start'));
    const end = Number(await page.locator('.lab__wave-selection').first().getAttribute('data-end'));
    for (let n = 0; n < Math.ceil((end - start) / 0.02); n++) await wave.press('Shift+ArrowLeft');
    await expect(play).toHaveAttribute('aria-pressed', 'false');
  });

  test('docked player: focus is never hidden behind it and survives the end of playback', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/es/museo/universo-de-frecuencias');
    await page.locator('.fu').scrollIntoViewIfNeeded();
    const play = page.locator('.clip-player__play').first();
    await expect(page.locator('.sx__bar .seg button').first()).toBeEnabled({ timeout: 30_000 }); // its first seconds alone would repeat until Stop
    await play.click(); await expect(play).toHaveAttribute('aria-pressed', 'true');
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    const dock = page.locator('.clip-dock');
    await expect(dock).toBeVisible();
    // Tab through footer links: each focused control stays clear of the dock
    const dockTop = (await dock.boundingBox())!.y;
    const links = page.locator('footer a');
    const count = Math.min(await links.count(), 6);
    for (let i = 0; i < count; i++) {
      await links.nth(i).focus();
      await page.waitForTimeout(50);
      const r = (await links.nth(i).boundingBox())!;
      expect(r.y + r.height, `footer link ${i} hidden behind the dock`).toBeLessThanOrEqual((await dock.boundingBox())!.y + 1);
    }
    expect(dockTop).toBeGreaterThan(0);
    // focus the dock's pause control and let the clip end on its own: focus must not fall to <body>
    const pause = dock.getByRole('button', { name: 'Pausa' });
    await pause.focus();
    await page.evaluate(() => document.dispatchEvent(new Event('labsound:test-noop')));
    await expect(play).toHaveAttribute('aria-pressed', 'false', { timeout: 30_000 });
    await expect(dock).toBeVisible();
    expect(await page.evaluate(() => document.activeElement?.closest('.clip-dock') !== null)).toBe(true);
  });

  test('phone header: the active Stop control keeps a 44 × 44 target', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/es/museo/universo-de-frecuencias');
    await page.locator('.fu').scrollIntoViewIfNeeded();
    await page.locator('.clip-player__play').first().click();
    const stop = page.locator('[data-stop-all]');
    await expect(stop).toBeVisible();
    const r = (await stop.boundingBox())!;
    expect(r.width).toBeGreaterThanOrEqual(44); expect(r.height).toBeGreaterThanOrEqual(44);
    await stop.click();
  });
});

test.describe('Audio Lab A6', () => {
  function wav(name: string, frames: number, channels = 1, broadband = false) {
    const rate = 48000, frameBytes = channels * 2, dataBytes = frames * frameBytes;
    const buffer = Buffer.alloc(44 + dataBytes);
    buffer.write('RIFF', 0); buffer.writeUInt32LE(36 + dataBytes, 4); buffer.write('WAVEfmt ', 8);
    buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(channels, 22);
    buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate * frameBytes, 28);
    buffer.writeUInt16LE(frameBytes, 32); buffer.writeUInt16LE(16, 34);
    buffer.write('data', 36); buffer.writeUInt32LE(dataBytes, 40);
    let seed = 53;
    for (let i = 0; i < frames; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const sample = broadband ? (seed >>> 18) - 8192 : Math.round(8000 * Math.sin(2 * Math.PI * 997 * i / rate));
      for (let ch = 0; ch < channels; ch++) buffer.writeInt16LE(sample, 44 + i * frameBytes + ch * 2);
    }
    return { name, mimeType: 'audio/wav', buffer };
  }

  for (const action of ['clear', 'remove', 'replace'] as const) {
    test(`releases the playing worklet slot on ${action}`, async ({ page }) => {
      await page.addInitScript(() => {
        const observed: { outputs: number; release: number; playing: boolean; released: boolean }[] = [];
        Object.assign(window, { labWorklets: observed });
        window.AudioWorkletNode = class extends AudioWorkletNode {
          constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
            super(context, name, options);
            if (name !== 'labsound-transport') return;
            const node = { outputs: options?.outputChannelCount?.[0] ?? 0, release: 0, playing: false, released: false };
            observed.push(node);
            const send = this.port.postMessage.bind(this.port);
            this.port.postMessage = (message, options?: Transferable[] | StructuredSerializeOptions) => {
              if (message.type === 'load' && message.channels.every((ch: Float32Array) => ch.length === 0)) node.release = message.revision;
              if (Array.isArray(options)) send(message, options);
              else send(message, options);
            };
            this.port.addEventListener('message', ({ data }) => {
              if (data.type !== 'state') return;
              if (data.status === 'playing' && data.positionFrames > 0) node.playing = true;
              if (node.release && data.revision >= node.release && data.status !== 'playing' && data.positionFrames === 0) node.released = true;
            });
          }
        };
      });
      const worklets = () => page.evaluate(() => (window as unknown as { labWorklets: unknown[] }).labWorklets);
      await page.goto('/en/lab');
      const input = page.locator('.lab input[type=file]').first();
      const mono = wav('playing-mono.wav', 10 * 48000);
      const stereo = wav('replacement-stereo.wav', 10 * 48000, 2);
      await input.setInputFiles(action === 'remove' ? [stereo, mono] : mono);
      expect(await input.evaluate((el: HTMLInputElement) => [el.value, el.files?.length])).toEqual(['', 0]);
      await page.locator('.clip-player__play').click();
      await expect.poll(worklets).toMatchObject([{ outputs: 1, playing: true, released: false }]);
      await expect(page.locator('[data-stop-all]')).toBeVisible();

      if (action === 'clear') await page.getByRole('button', { name: 'Clear all files' }).click();
      if (action === 'remove') await page.getByRole('button', { name: 'Remove playing-mono.wav', exact: true }).click();
      if (action === 'replace') await input.setInputFiles(stereo);
      await expect.poll(worklets).toMatchObject([{ outputs: 1, playing: true, released: true }]);
      await expect(page.locator('[data-stop-all]')).toBeHidden();
      await expect(page.locator('.lab__pick')).toHaveCount(action === 'clear' ? 0 : action === 'remove' ? 1 : 2);
      if (action === 'clear') await input.setInputFiles(mono);
      await page.locator('.clip-player__play').click();
      await expect.poll(worklets).toMatchObject([
        { outputs: 1, released: true }, { outputs: action === 'clear' ? 1 : 2, playing: true },
      ]);
    });
  }

  test('retries a memory-refused comparison and keeps the successful pair', async ({ page }) => {
    // Give encoding room on the page and set a 64 MiB budget in the analysis worker.
    // Including the workbench display reserve, alignment fits, but the stereo
    // measurements need the PCM of the unrelated file to be released first.
    const sourceFrames = 600000, largeFrames = 480000;
    await page.route('**/*analysis.worker*.js', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `Object.defineProperty(navigator, 'deviceMemory', { value: 0.5 });\n${await response.text()}` });
    });
    await page.addInitScript((frames) => {
      Object.defineProperty(navigator, 'deviceMemory', { value: 1 });
      const attempts: number[] = [];
      Object.assign(window, { labComparisonAttempts: attempts });
      window.Worker = class extends Worker {
        postMessage(message: any, transfer?: Transferable[] | StructuredSerializeOptions) {
          if (message.op === 'compare' && message.payload.ref.frames === frames && message.payload.cand.frames === frames) {
            attempts.push(message.payload.workspaceBytes);
          }
          super.postMessage(message, transfer as Transferable[]);
        }
      };
    }, sourceFrames);
    const attempts = () => page.evaluate(() => (window as unknown as { labComparisonAttempts: number[] }).labComparisonAttempts);
    await page.goto('/en/lab');
    await page.getByRole('button', { name: /Make versions of your file/ }).click();
    await page.locator('.lab input[type=file]').first().setInputFiles([
      wav('large-unrelated.wav', largeFrames), wav('small-unrelated.wav', 16000), wav('source.wav', sourceFrames, 2, true),
    ]);
    const make = page.locator('.lab__make');
    await make.getByLabel('Format').selectOption('flac-16');
    await make.getByRole('button', { name: 'Make FLAC 16-bit' }).click();
    const compare = page.locator('.lab__compare');
    const retry = compare.getByRole('button', { name: 'Retry comparison' });
    await expect(retry).toBeVisible({ timeout: 30_000 });
    await expect(compare.locator('summary')).toContainText('Alignment by segment');
    const [initial] = await attempts();
    expect(initial).toBeGreaterThan(0);
    await retry.click();
    await expect.poll(attempts).toEqual([initial, initial]);
    await expect(retry).toBeVisible();

    await page.getByRole('button', { name: 'Remove large-unrelated.wav', exact: true }).click();
    const readout = compare.locator('dl');
    await expect(readout.getByText('Level match', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(readout.getByText('0 samples', { exact: true })).toBeVisible();
    await expect(readout).toContainText('r = 1.0000');
    expect(await attempts()).toEqual([initial, initial, initial - largeFrames * 8]);
    await expect(retry).toHaveCount(0);

    const result = await readout.innerText();
    await page.getByRole('button', { name: 'Remove small-unrelated.wav', exact: true }).click();
    await expect(page.locator('.lab__pick')).toHaveCount(2);
    await expect(readout).toHaveText(result, { useInnerText: true });
    expect(await attempts()).toHaveLength(3);
  });

  test('gates JSON export until current analysis finishes and records a failed field', async ({ page }) => {
    await page.addInitScript(() => {
      const gate = { requests: 0, finish: (_fail: boolean) => {} };
      Object.assign(window, { labSpectrumGate: gate });
      window.Worker = class extends Worker {
        postMessage(message: any, transfer?: Transferable[] | StructuredSerializeOptions) {
          if (message.op !== 'averageSpectrum') {
            super.postMessage(message, transfer as Transferable[]);
            return;
          }
          gate.requests++;
          gate.finish = (fail: boolean) => {
            if (fail) {
              this.dispatchEvent(new MessageEvent('message', { data: { v: message.v, id: message.id, type: 'error', code: 'E_INTERNAL', params: {} } }));
            } else super.postMessage(message, transfer as Transferable[]);
          };
        }
      };
    });
    type InstrumentedWindow = Window & { labSpectrumGate: { requests: number; finish: (fail: boolean) => void } };
    await page.goto('/en/lab');
    await page.locator('.lab input[type=file]').first().setInputFiles(wav('exportable.wav', 48000));
    await openInspector(page, 'Loudness');
    const json = page.getByRole('button', { name: 'Export analysis (JSON)' });
    const pending = page.getByRole('status').filter({ hasText: 'Analysis is in progress' });
    async function finishAndExport(requests: number, fail: boolean) {
      await expect.poll(() => page.evaluate(() => (window as unknown as InstrumentedWindow).labSpectrumGate.requests)).toBe(requests);
      await expect(json).toBeDisabled();
      await expect(pending).toBeVisible();
      await page.evaluate((simulatedFailure) => (window as unknown as InstrumentedWindow).labSpectrumGate.finish(simulatedFailure), fail);
      await expect(json).toBeEnabled();
      await expect(pending).toBeHidden();
      const downloaded = page.waitForEvent('download');
      await json.click();
      return JSON.parse(readFileSync((await (await downloaded).path())!, 'utf8'));
    }

    const whole = await finishAndExport(1, false);
    expect(whole.interval).toEqual({ startSample: 0, endSample: 48000, sampleRateHz: 48000 });
    expect(whole.analysisStatus).toEqual({ loudness: 'complete', averageSpectrum: 'complete', comparison: 'unavailable' });
    // 1 + floor((48,000 - 4,096) / 1,024) Hann windows and 4,096 / 2 + 1 real FFT bins.
    expect(whole.averageSpectrum).toMatchObject({ frames: 43, bins: 2049 });

    const waveform = page.locator('.wov__canvas');
    await waveform.scrollIntoViewIfNeeded();
    const { x, y, width } = (await waveform.boundingBox())!;
    await page.mouse.move(x + width * 0.2, y + 40);
    await page.mouse.down();
    await page.mouse.move(x + width * 0.8, y + 40);
    await page.mouse.up();
    await expect(page.getByRole('heading', { name: 'Selected interval' })).toBeVisible();
    const selected = await finishAndExport(2, true);
    await openInspector(page, 'Spectrum');
    await expect(page.getByRole('alert').filter({ hasText: 'Average spectrum could not be measured.' })).toBeVisible();
    expect(selected.interval.startSample).toBeGreaterThan(0);
    expect(selected.interval.endSample).toBeLessThan(48000);
    expect(selected.analysisStatus).toEqual({ loudness: 'complete', averageSpectrum: 'failed', comparison: 'unavailable' });
    expect(selected.averageSpectrum).toBeNull();
    expect(selected.loudness).toMatchObject({ range: { start: 0, end: selected.interval.endSample - selected.interval.startSample, sampleRate: 48000 } });
  });
});

test.describe('museum atlas and guided journeys (spec/15 §5)', () => {
  for (const [lang, museum, journey, first, second, start, next] of [
    ['en', '/en/museum', 'Understand DSD', 'Digital Microscope', 'Frequency Universe', 'Start this journey', 'Next: Frequency Universe'],
    ['es', '/es/museo', 'Entiende el DSD', 'Microscopio digital', 'Universo de frecuencias', 'Empezar este recorrido', 'Siguiente: Universo de frecuencias'],
  ] as const) {
    test(`${lang}: every room is a station link; a journey can be chosen by keyboard and followed room to room`, async ({ page }) => {
      await page.goto(museum);
      const stations = page.locator('.atlas__station');
      await expect(stations).toHaveCount(15);
      for (const href of await stations.evaluateAll((els) => els.map((e) => e.getAttribute('href')))) expect(href).toMatch(/^\/(en|es)\//);
      const chip = page.getByRole('button', { name: journey });
      await chip.focus(); await page.keyboard.press('Enter');
      await expect(chip).toHaveAttribute('aria-pressed', 'true');
      const stops = page.locator('.atlas__stops li');
      await expect(stops).toHaveCount(4);
      await expect(stops.first()).toHaveText(first);
      expect((await new AxeBuilder({ page }).include('.atlas').analyze()).violations).toEqual([]);
      await page.getByRole('button', { name: start }).click();
      await expect(page.locator('h1')).toBeVisible();
      const bar = page.locator('.journey-bar');
      await expect(bar).toContainText(lang === 'en' ? 'Stop 1 of 4' : 'Parada 1 de 4');
      await bar.getByRole('link', { name: next }).click();
      await expect(page.locator('.journey-bar')).toContainText(lang === 'en' ? 'Stop 2 of 4' : 'Parada 2 de 4');
      // Play-first rooms put the room name in the h1; classic rooms keep it in .room-intro__name.
      await expect(page.locator('.room-intro__name, .room-intro--play h1')).toHaveText(second);
      await page.locator('.journey-bar__leave').click();
      await expect(page.locator('.journey-bar')).toHaveCount(0);
      await page.reload();
      await expect(page.locator('.journey-bar')).toHaveCount(0);
    });
  }
  test('phone: the map pans inside its own frame, never the page', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/es/museo');
    await page.getByRole('button', { name: 'Entiende tu equipo de audio' }).click();
    await expect.poll(() => page.locator('.atlas__scroll').evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  });
});

/** A noise WAV (16-bit PCM) with the given length and channel count. */
function noiseWav(seconds: number, channels: number, seed = 7) {
  const sr = 48000, n = Math.round(sr * seconds), bpf = 2 * channels;
  let s = seed; const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 2 ** 32) * 2 - 1;
  const b = Buffer.alloc(44 + n * bpf);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * bpf, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(channels, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * bpf, 28); b.writeUInt16LE(bpf, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * bpf, 40);
  for (let i = 0; i < n; i++) for (let c = 0; c < channels; c++) b.writeInt16LE(Math.round(rnd() * 0.25 * 32767), 44 + i * bpf + c * 2);
  return b;
}

async function selectAbxFiles(page: Page) {
  const [a, b] = wavPair();
  await page.getByLabel('File for A').setInputFiles({ name: 'x.wav', mimeType: 'audio/wav', buffer: a });
  await page.getByLabel('File for B').setInputFiles({ name: 'y.wav', mimeType: 'audio/wav', buffer: b });
}

async function setupFileAbx(page: Page, now?: number) {
  if (now !== undefined) await page.addInitScript((ms) => {
    if (!sessionStorage.getItem('__a12Now')) sessionStorage.setItem('__a12Now', String(ms));
  }, now);
  await page.goto('/en/challenges/abx');
  await page.getByRole('button', { name: 'Your own two files' }).click();
  await selectAbxFiles(page);
  await page.selectOption('#abx-n', '10');
  await page.getByRole('button', { name: 'Load and check' }).click();
  await expect(page.getByText('Ready. Both versions are aligned')).toBeVisible();
  for (const box of await page.locator('.abx__checks input').all()) await box.check();
}

async function answerAbxX(page: Page, choice: 'A' | 'B' = 'A') {
  await page.getByRole('button', { name: 'Play X' }).click();
  await page.getByRole('button', { name: `X is ${choice}` }).click();
}

async function startFileAbx(page: Page, now?: number) {
  await setupFileAbx(page, now);
  await page.getByRole('button', { name: 'Begin test' }).click();
  await expect(page.getByRole('heading', { name: 'Trial 1 of 10' })).toBeVisible();
}

async function copyAbxSnapshot(page: Page, url = '/en/challenges/abx') {
  const [copy] = await Promise.all([
    page.waitForEvent('popup'),
    page.evaluate((path) => { window.open(path); }, url),
  ]);
  await copy.waitForLoadState();
  expect(await resumeId(copy)).toBe(await resumeId(page));
  return copy;
}

async function continueFileAbx(page: Page) {
  await expect(page.getByRole('heading', { name: 'Continue your blind test' })).toBeVisible();
  await selectAbxFiles(page);
  await page.getByRole('button', { name: 'Continue the test' }).click();
}

async function resumeId(page: Page): Promise<string> {
  return page.evaluate(() => {
    const resume = JSON.parse(sessionStorage.getItem('labsound.abx.resume')!);
    return resume.runId ?? resume.snap.config.id; // shared by the A13 baseline probes
  });
}

async function exportAbx(page: Page) {
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export result (JSON)' }).click();
  return JSON.parse(readFileSync(await (await dl).path(), 'utf8'));
}

async function storedAbxResults(page: Page) {
  type SavedResult = { id: string; status: string; n: number; correct: number; pValue: number; trials: { answer: string }[] };
  return page.evaluate(() => new Promise<SavedResult[]>((resolve, reject) => {
    const open = indexedDB.open('labsound');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('results');
      const read = tx.objectStore('results').getAll();
      tx.oncomplete = () => {
        db.close();
        resolve(read.result);
      };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }));
}

async function abxHistory(page: Page) {
  return (await storedAbxResults(page)).map(({ id, status, n }) => ({ id, status, n }));
}

async function abxRunRecord(page: Page, id: string, remove = false) {
  return page.evaluate(({ id, remove }) => new Promise((resolve, reject) => {
    const open = indexedDB.open('labsound');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('abxRuns', remove ? 'readwrite' : 'readonly');
      const store = tx.objectStore('abxRuns');
      const read = store.get(id);
      if (remove) read.onsuccess = () => { store.delete(id); };
      tx.oncomplete = () => { db.close(); resolve(read.result ?? null); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), { id, remove });
}

async function abxKey(page: Page, id: string, bare = false) {
  return page.evaluate(({ id, bare }) => new Promise<boolean>((resolve, reject) => {
    const open = indexedDB.open('labsound-abx-resume', 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('keys', bare ? 'readwrite' : 'readonly');
      const store = tx.objectStore('keys');
      const read = store.get(id);
      if (bare) read.onsuccess = () => { store.put(read.result.key, id); };
      tx.oncomplete = () => { db.close(); resolve(!!read.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), { id, bare });
}

test.describe('A15 (Opus)', () => {
  test('Delete all results erases terminal ABX data from IndexedDB', async ({ page, context }) => {
    await startFileAbx(page);
    await answerAbxX(page);
    await expect(page.getByRole('heading', { name: 'Trial 2 of 10' })).toBeVisible();
    const id = await resumeId(page);
    const copy = await copyAbxSnapshot(page);
    await expect(copy.getByRole('heading', { name: 'Continue your blind test' })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('labsound:volume', { detail: -30 })));
    await expect(page.getByRole('alert')).toContainText('volume setting changed');
    expect(await abxRunRecord(page, id)).toMatchObject({ state: 'invalid' });

    const history = await context.newPage();
    await history.goto('/en/my-results');
    await expect(history.getByRole('cell', { name: 'Invalid', exact: true })).toBeVisible();
    history.once('dialog', (dialog) => dialog.accept());
    await history.getByText('Manage data').click();
    await history.getByRole('button', { name: 'Delete all results' }).click();
    await expect(history.getByRole('status')).toContainText('All results were deleted');
    expect(await abxHistory(history)).toEqual([]);
    expect(await abxRunRecord(history, id)).toBeNull();
    expect(await abxKey(history, id)).toBe(false);
    await copy.reload();
    await expect(copy.getByRole('button', { name: 'Load and check' })).toBeVisible();
    expect(await abxHistory(copy)).toEqual([]);
  });

  test('Export all includes a result committed in another tab', async ({ page, context }) => {
    const row = (id: string) => ({ id, config: { id }, status: 'invalid', n: 2, correct: 0, pValue: null });
    const upload = async (tab: Page, id: string) => {
      await tab.locator('input[type=file]').setInputFiles({
        name: 'backup.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ format: 'labsound.results', schema: 1, results: [row(id)] })),
      });
      await expect(tab.getByRole('status')).toContainText('Imported 1 result.');
    };
    await page.goto('/en/my-results');
    await upload(page, 'first');
    const table = page.getByRole('cell', { name: 'Invalid · Imported · unverified', exact: true });
    await expect(table).toHaveCount(1);
    const other = await context.newPage();
    await other.goto('/en/my-results');
    await upload(other, 'second');
    await expect(table).toHaveCount(1);
    const dl = page.waitForEvent('download');
    await page.getByText('Manage data').click();
    await page.getByRole('button', { name: 'Export all (JSON)' }).click();
    const { results } = JSON.parse(readFileSync(await (await dl).path(), 'utf8'));
    expect(results.map(({ id }: { id: string }) => id).sort()).toEqual(['first', 'second']);
  });

  test('a blocked database upgrade gives history a notice and preserves its rows', async ({ page, context }) => {
    await page.goto('/en');
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('labsound', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('results', { keyPath: 'id' }).add({
        id: 'previous', config: { id: 'previous' }, status: 'completed', n: 10, correct: 8,
      });
      open.onsuccess = () => {
        window.addEventListener('release-v1', () => open.result.close(), { once: true });
        resolve();
      };
      open.onerror = () => reject(open.error);
    }));
    const history = await context.newPage();
    await history.goto('/en/my-results');
    await expect(history.getByRole('status')).toContainText('LabSound was updated. Close other LabSound tabs to continue.');
    await expect(history.getByText('Loading…', { exact: true })).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event('release-v1')));
    await history.reload();
    await expect(history.getByRole('cell', { name: '8/10', exact: true })).toBeVisible();
  });

  test('an open results connection closes on version change and a failed import reports an error', async ({ page, context }) => {
    await page.addInitScript(() => {
      // Keep a real app connection open past its first read, then allow the app's
      // versionchange handler to close it and acknowledge the change in the UI.
      const close = IDBDatabase.prototype.close;
      let held: IDBDatabase | undefined;
      IDBDatabase.prototype.close = function () {
        if (this.name === 'labsound' && !held) { held = this; return; }
        close.call(this);
      };
    });
    await page.goto('/es/mis-resultados');
    await expect(page.getByText('Todavía no hay resultados', { exact: false })).toBeVisible();
    const updater = await context.newPage();
    await updater.goto('/en');
    await updater.evaluate(() => new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('labsound', 4);
      open.onupgradeneeded = () => open.result.createObjectStore('additive');
      open.onsuccess = () => { open.result.close(); resolve(); };
      open.onerror = () => reject(open.error);
      open.onblocked = () => reject(new Error('The history connection failed to close'));
    }));
    const reload = 'LabSound se actualizó. Recarga esta pestaña para continuar.';
    await expect(page.getByRole('alert')).toHaveText(reload);
    await page.locator('input[type=file]').setInputFiles({
      name: 'backup.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ format: 'labsound.results', schema: 1, results: [
        { id: 'future-schema', config: { id: 'future-schema' }, status: 'invalid', n: 2, correct: 0, pValue: null },
      ] })),
    });
    await expect(page.getByRole('status')).toHaveText(reload);
    await expect(page.getByText(/Se importó|Se importaron/)).toHaveCount(0);
    expect(await abxHistory(updater)).toEqual([]);
    await page.reload();
    await expect(page.getByRole('status')).toHaveText(reload);
    await expect(page.getByText('Cargando…', { exact: true })).toHaveCount(0);
  });

  test('continuing a blind test after a database upgrade tells the listener to reload', async ({ page, context }) => {
    await startFileAbx(page);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Continue your blind test' })).toBeVisible();
    const updater = await context.newPage();
    await updater.goto('/en');
    await updater.evaluate(() => new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('labsound', 4);
      open.onsuccess = () => { open.result.close(); resolve(); };
      open.onerror = () => reject(open.error);
    }));
    await continueFileAbx(page);
    await expect(page.getByRole('alert')).toHaveText('LabSound was updated. Reload this tab to continue.');
    await expect(page.getByRole('button', { name: 'Load and check' })).toBeVisible();
    expect(await abxHistory(updater)).toEqual([]);
  });

  test('an answered run idle past 48 hours is removed on the second later visit, even from the tab that answered it (M1)', async ({ page, context }) => {
    const start = Date.UTC(2026, 0, 1), later = start + 49 * 3600 * 1000;
    await context.addInitScript(() => {
      const now = Date.now;
      Date.now = () => Number(sessionStorage.getItem('__a12Now') ?? now());
    });
    await startFileAbx(page, start);
    await answerAbxX(page);
    await expect(page.getByRole('heading', { name: 'Trial 2 of 10' })).toBeVisible();
    const id = await resumeId(page);

    const visitor = await context.newPage();
    await visitor.addInitScript((ms) => sessionStorage.setItem('__a12Now', String(ms)), later);
    await visitor.goto('/en/challenges/abx');
    await expect(visitor.getByRole('button', { name: 'Load and check' })).toBeVisible();
    expect(await abxRunRecord(visitor, id)).toMatchObject({ updatedAt: start, answers: [{ answer: 'A' }] });
    expect(await abxKey(visitor, id)).toBe(true);

    await page.evaluate((ms) => sessionStorage.setItem('__a12Now', String(ms)), later);
    await page.reload();
    // The visitor's sweep was the first visit beyond the cutoff; this one is the second, so the run and key go.
    await expect.poll(() => abxRunRecord(page, id)).toBeNull();
    await expect.poll(() => abxKey(page, id)).toBe(false);
    expect(await abxHistory(page)).toEqual([]);
  });

  test('a later visit retries deleting an orphan key after an aborted sweep', async ({ page, context }) => {
    const start = Date.UTC(2026, 0, 1), later = start + 49 * 3600 * 1000;
    await context.addInitScript(() => {
      const now = Date.now;
      Date.now = () => Number(sessionStorage.getItem('__a12Now') ?? now());
    });
    await startFileAbx(page, start);
    const id = await resumeId(page);
    await page.goto('/en');

    const visit = async (abortKeyDelete: boolean) => {
      const tab = await context.newPage();
      await tab.addInitScript(({ later, id, abortKeyDelete }) => {
        sessionStorage.setItem('__a12Now', String(later));
        if (!abortKeyDelete) return;
        const remove = IDBObjectStore.prototype.delete;
        IDBObjectStore.prototype.delete = function (key) {
          const request = remove.call(this, key);
          if (this.name === 'keys' && key === id && !document.documentElement.dataset.abortedKeyDelete) {
            request.addEventListener('success', () => {
              this.transaction.abort();
              document.documentElement.dataset.abortedKeyDelete = 'true';
            });
          }
          return request;
        };
      }, { later, id, abortKeyDelete });
      await tab.goto('/en/challenges/abx');
      await expect(tab.getByRole('button', { name: 'Load and check' })).toBeVisible();
      return tab;
    };

    const first = await visit(false);
    expect(await abxRunRecord(first, id)).toMatchObject({ updatedAt: start });
    await first.close();
    const second = await visit(true);
    await expect(second.locator('html')).toHaveAttribute('data-aborted-key-delete', 'true');
    expect(await abxRunRecord(second, id)).toBeNull();
    expect(await abxKey(second, id)).toBe(true);
    await second.close();
    const third = await visit(false);
    expect(await abxRunRecord(third, id)).toBeNull();
    expect(await abxKey(third, id)).toBe(false);
  });

  for (const active of [false, true]) {
    test(active ? 'a stale v2 snapshot cannot join or export an active v3 run' : 'a v2 snapshot and key cannot replay an acknowledged answer', async ({ page, context }) => {
      // Both copied tabs were able to start or continue a session when locks were unavailable.
      if (active) await context.addInitScript(() => { Reflect.deleteProperty(Navigator.prototype, 'locks'); });
      await startFileAbx(page);
      if (active) expect(await page.evaluate(() => navigator.locks === undefined)).toBe(true);
      const id = await resumeId(page);
      const acknowledged = active ? 9 : 8;
      for (let i = 0; i < acknowledged; i++) await answerAbxX(page);
      await expect(page.getByRole('heading', { name: `Trial ${acknowledged + 1} of 10` })).toBeVisible();
      const run = await abxRunRecord(page, id, !active) as {
        config: { trials: number }; meta: unknown; sealed: unknown; answers: unknown[];
      };
      // The standalone v2 snapshot has its original bare key. The same-ID active run owns the v3 key.
      expect(await abxKey(page, id, !active)).toBe(true);
      const copy = await context.newPage();
      const downloads: string[] = [];
      copy.on('download', (download) => downloads.push(download.suggestedFilename()));
      await copy.addInitScript(({ run, index }) => {
        const trials = Array.from({ length: run.config.trials }, (_, i) => i < index ? run.answers[i] :
          { index: i, answer: null, playsA: 0, playsB: 0, playsX: 0, durationMs: 0 });
        sessionStorage.setItem('labsound.abx.resume', JSON.stringify({
          v: 2, meta: run.meta, sealed: run.sealed, snap: { config: run.config, index, trials },
        }));
      }, { run, index: active ? 9 : 7 });
      if (!active) await page.goto('/en');
      await copy.goto('/en/challenges/abx');
      await expect(copy.getByRole('button', { name: 'Load and check' })).toBeVisible();
      await expect(copy.getByRole('heading', { name: 'Continue your blind test' })).toHaveCount(0);
      await expect(copy.getByRole('button', { name: 'Export result (JSON)' })).toHaveCount(0);
      expect(await copy.evaluate(() => sessionStorage.getItem('labsound.abx.resume'))).toBeNull();
      expect(await abxRunRecord(copy, id)).toEqual(active ? run : null);
      await expect.poll(() => abxKey(copy, id)).toBe(active);
      expect(await abxHistory(copy)).toEqual([]);
      expect(downloads).toEqual([]);

      if (active) {
        await page.reload();
        await continueFileAbx(page);
        await expect(page.getByRole('heading', { name: 'Trial 10 of 10' })).toBeVisible();
        await answerAbxX(page, 'B');
        const result = await exportAbx(page);
        expect(result.trials.map((trial: { answer: string }) => trial.answer)).toEqual([...Array(9).fill('A'), 'B']);
        expect(await abxHistory(page)).toEqual([{ id, status: 'completed', n: 10 }]);
      }
    });
  }
});

test.describe('A7 release blockers (Opus)', () => {
  async function startInlineAbx(page: any) {
    const [a, b] = wavPair();
    await page.goto('/en/lab');
    await page.locator('.lab input[type=file]').first().setInputFiles([{ name: 'x.wav', mimeType: 'audio/wav', buffer: a }, { name: 'y.wav', mimeType: 'audio/wav', buffer: b }]);
    await expect(page.locator('.lab__compare')).toContainText('300 samples', { timeout: 30_000 });
    await page.getByRole('button', { name: 'Blind-test these two files (ABX)' }).click();
    await page.getByRole('button', { name: 'Load and check' }).click();
    await expect(page.getByText('Ready. Both versions are aligned')).toBeVisible({ timeout: 30_000 });
    for (const box of await page.locator('.abx__checks input').all()) await box.check();
    await page.getByRole('button', { name: 'Begin test' }).click();
    await expect(page.getByRole('heading', { name: 'Trial 1 of 16' })).toBeVisible();
  }

  test('Lab Clear during an inline ABX run stops its audio, drops its resume record and frees the output layout', async ({ page }) => {
    await startInlineAbx(page);
    await page.getByRole('button', { name: /Play A/ }).click();
    await expect(page.locator('[data-stop-all]')).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem('labsound.abx.resume'))).not.toBeNull();
    await page.getByRole('button', { name: 'Clear all files' }).click();
    await expect(page.locator('.abx')).toHaveCount(0);
    await expect(page.locator('[data-stop-all]')).toBeHidden();
    expect(await page.evaluate(() => sessionStorage.getItem('labsound.abx.resume'))).toBeNull();
    // a different layout (mono) plays straight away: the four stereo slots are gone
    await page.locator('.lab input[type=file]').first().setInputFiles({ name: 'mono.wav', mimeType: 'audio/wav', buffer: noiseWav(2, 1) });
    const play = page.locator('.lab .clip-player__play').first();
    await expect(play).toBeEnabled({ timeout: 30_000 });
    await play.click();
    await expect(play).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.lab .error')).toHaveCount(0);
    await page.locator('[data-stop-all]').click();
  });

  test('ABX: adjusting the header sound level during the run ends it as invalid', async ({ page }) => {
    await startInlineAbx(page);
    const soundLevel = page.getByRole('button', { name: 'Sound level', exact: true });
    const slider = page.getByRole('slider', { name: 'Sound level' });
    await soundLevel.click();
    await slider.press('Escape');
    await expect(page.getByRole('heading', { name: 'Trial 1 of 16' })).toBeVisible();
    await soundLevel.click();
    await slider.press('ArrowLeft');
    await slider.press('Escape');
    await expect(page.getByText(/LabSound’s volume setting changed during the test/)).toBeVisible();
    await expect(page.getByText(/You answered/)).toHaveCount(0);
    // the download is the same record that was saved: conditions, output layout and the invalid status
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export result (JSON)' }).click();
    const json = JSON.parse(readFileSync(await (await dl).path(), 'utf8'));
    expect(json.status).toBe('invalid');
    expect(json.invalidReason).toBe('reasonVolume');
    expect(json.output).toHaveProperty('foldedToMono', false);
    expect(json.declaredConditions).toEqual({ sameDevice: true, fixedVolume: true, effectsOff: true });
    expect(json.pValue ?? null).toBeNull();
  });

  test('ABX: a known mono output is disclosed on the setup screen, before consent and without the preview', async ({ page }) => {
    await page.addInitScript(() => { Object.defineProperty(AudioDestinationNode.prototype, 'maxChannelCount', { configurable: true, get: () => 1 }); });
    const [a, b] = wavPair();
    await page.goto('/en/lab');
    await page.locator('.lab input[type=file]').first().setInputFiles([{ name: 'x.wav', mimeType: 'audio/wav', buffer: a }, { name: 'y.wav', mimeType: 'audio/wav', buffer: b }]);
    await expect(page.locator('.lab__compare')).toContainText('300 samples', { timeout: 30_000 });
    await page.getByRole('button', { name: 'Blind-test these two files (ABX)' }).click();
    await page.getByRole('button', { name: 'Load and check' }).click();
    await expect(page.getByText('Ready. Both versions are aligned')).toBeVisible({ timeout: 30_000 });
    // shown on the setup screen itself, without the optional volume preview
    await expect(page.getByText(/single-channel \(mono\) output/)).toBeVisible();
  });

  test('A9: Clear while Begin is still sealing leaves no resume record and nothing to continue', async ({ page }) => {
    // Hold the AES-GCM seal of the hidden assignments until the test releases it.
    await page.addInitScript(() => {
      const w = window as any; const enc = SubtleCrypto.prototype.encrypt; w.__held = [];
      SubtleCrypto.prototype.encrypt = function (this: SubtleCrypto, ...args: any[]) {
        return new Promise((res, rej) => w.__held.push(() => (enc as any).apply(this, args).then(res, rej)));
      } as any;
    });
    const [a, b] = wavPair();
    await page.goto('/en/lab');
    await page.locator('.lab input[type=file]').first().setInputFiles([{ name: 'x.wav', mimeType: 'audio/wav', buffer: a }, { name: 'y.wav', mimeType: 'audio/wav', buffer: b }]);
    await expect(page.locator('.lab__compare')).toContainText('300 samples', { timeout: 30_000 });
    await page.getByRole('button', { name: 'Blind-test these two files (ABX)' }).click();
    await page.getByRole('button', { name: 'Load and check' }).click();
    await expect(page.getByText('Ready. Both versions are aligned')).toBeVisible({ timeout: 30_000 });
    for (const box of await page.locator('.abx__checks input').all()) await box.check();
    await page.getByRole('button', { name: 'Begin test' }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__held.length)).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Clear all files' }).click();
    await expect(page.locator('.abx')).toHaveCount(0);
    await page.evaluate(() => { for (const f of (window as any).__held.splice(0)) f(); });
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => sessionStorage.getItem('labsound.abx.resume'))).toBeNull();
    await page.goto('/en/challenges/abx');
    await expect(page.getByRole('button', { name: 'Load and check' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Continue your blind test' })).toHaveCount(0);
  });

  async function abxToTrial3(page: any) {
    await page.goto('/en/challenges/abx');
    await page.selectOption('#abx-n', '10');
    await page.getByRole('button', { name: 'Load and check' }).click();
    await expect(page.getByText('Ready. Both versions are aligned')).toBeVisible({ timeout: 45_000 });
    for (const box of await page.locator('.abx__checks input').all()) await box.check();
    await page.getByRole('button', { name: 'Begin test' }).click();
    for (let i = 0; i < 2; i++) { await page.getByRole('button', { name: 'Play X' }).click(); await page.getByRole('button', { name: 'X is A' }).click(); }
    await expect(page.getByRole('heading', { name: 'Trial 3 of 10' })).toBeVisible();
  }
  async function continueInSpanish(page: any) {
    await page.locator('[data-lang-switch]').click();
    await expect(page).toHaveURL(/\/es\/retos\/abx$/);
    await page.getByRole('button', { name: 'Continuar la prueba' }).click();
  }

  test('A9: a volume change between pages ends the resumed run as invalid, not as one mixed result', async ({ page }) => {
    await abxToTrial3(page);
    await page.evaluate(() => localStorage.setItem('labsound.volumeDb', '-40'));
    await continueInSpanish(page);
    await expect(page.getByText(/el ajuste de volumen de LabSound cambió durante la prueba/)).toBeVisible({ timeout: 45_000 });
    await expect(page.getByRole('heading', { name: /Ensayo 3 de 10/ })).toHaveCount(0);
  });

  test('A9: an output-layout change between pages ends the resumed run as invalid', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(AudioDestinationNode.prototype, 'maxChannelCount', { configurable: true, get: () => Number(sessionStorage.getItem('__ch') ?? 2) });
    });
    await abxToTrial3(page);
    await page.evaluate(() => sessionStorage.setItem('__ch', '1'));
    await continueInSpanish(page);
    await expect(page.getByText(/cambió la salida de audio/)).toBeVisible({ timeout: 45_000 });
    await expect(page.getByRole('heading', { name: /Ensayo 3 de 10/ })).toHaveCount(0);
  });

  test('A11: a volume change while Begin is sealing withdraws the run; nothing is scored under mixed gain', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as any; const enc = SubtleCrypto.prototype.encrypt; w.__held = []; w.__pass = false;
      SubtleCrypto.prototype.encrypt = function (this: SubtleCrypto, ...args: any[]) {
        if (w.__pass) return (enc as any).apply(this, args);
        return new Promise((res, rej) => w.__held.push(() => (enc as any).apply(this, args).then(res, rej)));
      } as any;
    });
    await page.goto('/en/challenges/abx');
    await page.selectOption('#abx-n', '10');
    await page.getByRole('button', { name: 'Load and check' }).click();
    await expect(page.getByText('Ready. Both versions are aligned')).toBeVisible({ timeout: 45_000 });
    for (const box of await page.locator('.abx__checks input').all()) await box.check();
    await page.getByRole('button', { name: 'Begin test' }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__held.length)).toBeGreaterThan(0);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('labsound:volume', { detail: -40 })));
    await page.evaluate(() => { const w = window as any; w.__pass = true; for (const f of w.__held.splice(0)) f(); });
    await expect(page.getByText(/changed while the test was starting/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Trial 1 of 10' })).toHaveCount(0);
    expect(await page.evaluate(() => sessionStorage.getItem('labsound.abx.resume'))).toBeNull();
    // Begin again: one run under one gain
    await page.getByRole('button', { name: 'Begin test' }).click();
    await expect(page.getByRole('heading', { name: 'Trial 1 of 10' })).toBeVisible();
  });

  test('A11: a tab opened from this one can begin its own run without losing the opener\'s resumable run', async ({ page }) => {
    await abxToTrial3(page);
    const [popup] = await Promise.all([page.waitForEvent('popup'), page.evaluate(() => { window.open('/en/lab'); })]);
    await popup.waitForLoadState();
    expect(await popup.evaluate(() => sessionStorage.getItem('labsound.abx.resume'))).not.toBeNull();
    await startInlineAbx(popup);
    await popup.close();
    await page.reload();
    await page.getByRole('button', { name: 'Continue the test' }).click();
    await expect(page.getByRole('heading', { name: 'Trial 3 of 10' })).toBeVisible({ timeout: 45_000 });
  });

  for (const change of ['silent output change', 'notified route change'] as const) {
    test(`A12: ${change} during Begin withdraws the sealed run`, async ({ page }) => {
      await page.addInitScript(() => {
        Object.defineProperty(AudioDestinationNode.prototype, 'maxChannelCount', {
          configurable: true, get: () => Number(sessionStorage.getItem('__a12Ch') ?? 2),
        });
        const encrypt = SubtleCrypto.prototype.encrypt;
        SubtleCrypto.prototype.encrypt = async function (...args: Parameters<typeof encrypt>) {
          const sealed = await encrypt.apply(this, args);
          return new Promise<ArrayBuffer>((resolve) => {
            window.addEventListener('a12:release-seal', () => resolve(sealed), { once: true });
            document.documentElement.dataset.a12Sealed = 'true';
          });
        };
      });
      await setupFileAbx(page);
      await page.getByRole('button', { name: 'Begin test' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-a12-sealed', 'true');
      await page.evaluate((notify) => {
        sessionStorage.setItem('__a12Ch', '1');
        if (notify) {
          navigator.mediaDevices.dispatchEvent(new Event('devicechange'));
          sessionStorage.setItem('__a12Ch', '2'); // restored before the live read
        }
        window.dispatchEvent(new Event('a12:release-seal'));
      }, change === 'notified route change');
      await expect(page.getByRole('alert')).toContainText('changed while the test was starting');
      await expect(page.getByRole('heading', { name: 'Trial 1 of 10' })).toHaveCount(0);
      expect(await page.evaluate(() => sessionStorage.getItem('labsound.abx.resume'))).toBeNull();
    });
  }

  test('A12: a silent channel change after listening invalidates before the next answer', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(AudioDestinationNode.prototype, 'maxChannelCount', {
        configurable: true, get: () => Number(sessionStorage.getItem('__a12Ch') ?? 2),
      });
    });
    await startFileAbx(page);
    await answerAbxX(page);
    await answerAbxX(page);
    await expect(page.getByRole('heading', { name: 'Trial 3 of 10' })).toBeVisible();
    await page.getByRole('button', { name: 'Play X' }).click();
    const answer = page.getByRole('button', { name: 'X is A' });
    await expect(answer).toBeEnabled();
    await page.evaluate(() => sessionStorage.setItem('__a12Ch', '1'));
    await answer.click();
    await expect(page.getByRole('alert')).toContainText('the audio output changed');
    expect(await exportAbx(page)).toMatchObject({
      status: 'invalid', invalidReason: 'reasonDevice', n: 2, pValue: null,
      output: { maxChannels: 1, foldedToMono: true },
    });
  });

  test('A12: only one tab can continue a copied run', async ({ page }) => {
    await startFileAbx(page);
    await answerAbxX(page);
    await answerAbxX(page);
    const copy = await copyAbxSnapshot(page);
    await continueFileAbx(copy);
    await expect(copy.getByRole('heading', { name: 'This test is open in another tab' })).toBeVisible();
    await expect(copy.getByRole('button', { name: 'X is A' })).toHaveCount(0);
    await expect(copy.getByRole('link', { name: 'Back to challenges' })).toBeVisible();
    await copy.getByRole('button', { name: 'Start a new test instead' }).click();
    await expect(copy.getByRole('button', { name: 'Load and check' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Trial 3 of 10' })).toBeVisible();
  });

  test('A12: a third tab with an old snapshot leaves the completed result intact', async ({ page }) => {
    await startFileAbx(page);
    await answerAbxX(page);
    await answerAbxX(page);
    const id = await resumeId(page);
    const openResume = await copyAbxSnapshot(page);
    await expect(openResume.getByRole('heading', { name: 'Continue your blind test' })).toBeVisible();
    const stale = await copyAbxSnapshot(page, '/en');
    for (let i = 2; i < 10; i++) await answerAbxX(page);
    await expect(page.getByRole('heading', { name: 'Test complete' })).toBeVisible();
    await expect.poll(() => abxHistory(page)).toEqual([{ id, status: 'completed', n: 10 }]);

    await stale.goto('/en/challenges/abx');
    await expect.poll(() => stale.evaluate(() => sessionStorage.getItem('labsound.abx.resume'))).toBeNull();
    await expect(stale.getByRole('button', { name: 'Load and check' })).toBeVisible();
    await expect(stale.getByRole('button', { name: 'Export result (JSON)' })).toHaveCount(0);
    await continueFileAbx(openResume);
    await expect(openResume.getByRole('button', { name: 'Load and check' })).toBeVisible();
    expect(await abxHistory(page)).toEqual([{ id, status: 'completed', n: 10 }]);
  });

  test('A12: a copied pointer follows the committed answer after handoff', async ({ page }) => {
    await startFileAbx(page);
    await answerAbxX(page);
    const copy = await copyAbxSnapshot(page);
    await expect(copy.getByRole('heading', { name: 'Continue your blind test' })).toBeVisible();
    await answerAbxX(page);
    await expect(page.getByRole('heading', { name: 'Trial 3 of 10' })).toBeVisible();
    await page.goto('/en');
    await continueFileAbx(copy);
    await expect(copy.getByRole('status').filter({ hasText: 'This test continued in another tab.' })).toBeVisible();
    await expect(copy.getByRole('heading', { name: 'Trial 3 of 10' })).toBeVisible();
    expect(await abxHistory(copy)).toEqual([]);
  });

  test('A12: Lab Clear leaves a shared run available to the copy', async ({ page }) => {
    await startInlineAbx(page);
    await answerAbxX(page);
    await answerAbxX(page);
    const copy = await copyAbxSnapshot(page);
    await expect(copy.getByRole('heading', { name: 'Continue your blind test' })).toBeVisible();
    await page.getByRole('button', { name: 'Clear all files' }).click();
    await expect(page.locator('.abx')).toHaveCount(0);
    await continueFileAbx(copy);
    await expect(copy.getByRole('heading', { name: 'Trial 3 of 16' })).toBeVisible();
    await answerAbxX(copy);
    await expect(copy.getByRole('heading', { name: 'Trial 4 of 16' })).toBeVisible();
    await copy.reload();
    await continueFileAbx(copy);
    await expect(copy.getByRole('heading', { name: 'Trial 4 of 16' })).toBeVisible();
  });

  test('A12: the 48-hour sweep preserves records at the boundary and after an answer refreshes them', async ({ page, context }) => {
    const start = Date.UTC(2026, 0, 1), age = 48 * 60 * 60 * 1000;
    await context.addInitScript(() => {
      const now = Date.now;
      Date.now = () => Number(sessionStorage.getItem('__a12Now') ?? now());
    });
    await startFileAbx(page, start);
    await answerAbxX(page);
    const id = await resumeId(page);
    const control = await context.newPage();
    await startFileAbx(control, start);
    const controlId = await resumeId(control);
    await control.close();

    const boundary = await context.newPage();
    await startFileAbx(boundary, start + age);
    expect(await abxRunRecord(page, controlId)).toMatchObject({ updatedAt: start });
    expect(await abxKey(page, controlId)).toBe(true);
    await boundary.close();

    await page.evaluate((ms) => sessionStorage.setItem('__a12Now', String(ms)), start + age + 1);
    await answerAbxX(page);
    await expect(page.getByRole('heading', { name: 'Trial 3 of 10' })).toBeVisible();
    const firstStaleVisit = await context.newPage();
    await startFileAbx(firstStaleVisit, start + age + 1);
    expect(await abxRunRecord(page, controlId)).toMatchObject({ updatedAt: start });
    expect(await abxKey(page, controlId)).toBe(true);
    await firstStaleVisit.close();

    await setupFileAbx(await context.newPage(), start + age + 1);
    await expect.poll(() => abxRunRecord(page, controlId)).toBeNull();
    await expect.poll(() => abxKey(page, controlId)).toBe(false);
    expect(await abxRunRecord(page, id)).toMatchObject({ updatedAt: start + age + 1, answers: [{ answer: 'A' }, { answer: 'A' }] });
    expect(await abxKey(page, id)).toBe(true);
    await page.reload();
    await continueFileAbx(page);
    await expect(page.getByRole('heading', { name: 'Trial 3 of 10' })).toBeVisible();
  });

  async function completeAbx(page: Page, answers: ('A' | 'B')[], from: number) {
    for (const a of answers.slice(from)) await answerAbxX(page, a);
    await expect(page.getByRole('heading', { name: 'Test complete' })).toBeVisible();
    const result = await exportAbx(page);
    expect(result.trials.map((trial: { answer: string }) => trial.answer)).toEqual(answers);
    const correct = result.trials.filter((trial: { xIs: string }, i: number) => trial.xIs === answers[i]).length;
    expect(result.correct).toBe(correct);
    // For ten fair trials, independently count all 2^10 possible correctness patterns.
    let atLeast = 0;
    for (let mask = 0; mask < 1024; mask++) {
      if (mask.toString(2).replaceAll('0', '').length >= correct) atLeast++;
    }
    expect(result.pValue).toBeCloseTo(atLeast / 1024, 12);
    const rows = await storedAbxResults(page);
    expect(rows).toMatchObject([{ id: result.config.id, status: 'completed', n: 10, correct }]);
    expect(rows[0].trials.map((trial) => trial.answer)).toEqual(answers);
    expect(rows[0].pValue).toBeCloseTo(atLeast / 1024, 12);
  }

  test('A13: an acknowledged answer survives immediate navigation and handoff', async ({ page }) => {
    await startFileAbx(page);
    await answerAbxX(page);
    const survivor = await copyAbxSnapshot(page);
    await expect(survivor.getByRole('heading', { name: 'Continue your blind test' })).toBeVisible();
    await page.getByRole('button', { name: 'Play X' }).click();
    const answer = page.getByRole('button', { name: 'X is A' });
    await expect(answer).toBeEnabled();
    await page.evaluate(() => {
      const observer = new MutationObserver(() => {
        if (document.querySelector('#abx-h')?.textContent === 'Trial 3 of 10') {
          observer.disconnect();
          location.assign('/en');
        }
      });
      observer.observe(document.querySelector('.abx')!, { subtree: true, childList: true, characterData: true });
      (document.querySelector('.abx__answer') as HTMLButtonElement).click();
    });
    await page.waitForURL('**/en');
    await continueFileAbx(survivor);
    await expect(survivor.getByRole('heading', { name: 'Trial 3 of 10' })).toBeVisible();
    await completeAbx(survivor, ['A', 'A', 'B', 'B', 'B', 'B', 'B', 'B', 'B', 'B'], 2);
  });

  // Delete the actual API accessor so the app runs its ordinary no-Web-Locks path.
  function removeLocks() {
    Reflect.deleteProperty(Navigator.prototype, 'locks');
  }

  test('A13: with Web Locks deleted, only the first answer at a shared index counts', async ({ page, context }) => {
    await context.addInitScript(removeLocks);
    await startFileAbx(page);
    expect(await page.evaluate(() => typeof navigator.locks)).toBe('undefined');
    await answerAbxX(page);
    await answerAbxX(page);
    const copy = await copyAbxSnapshot(page);
    await continueFileAbx(copy);
    await expect(copy.getByRole('heading', { name: 'Trial 3 of 10' })).toBeVisible();
    await copy.getByRole('button', { name: 'Play X' }).click();
    const second = copy.getByRole('button', { name: 'X is B' });
    await expect(second).toBeEnabled();
    await answerAbxX(page);
    await expect(page.getByRole('heading', { name: 'Trial 4 of 10' })).toBeVisible();
    await second.click();
    await expect(copy.getByRole('status').filter({ hasText: 'This test continued in another tab.' })).toBeVisible();
    await expect(copy.getByRole('heading', { name: 'Trial 4 of 10' })).toBeVisible();
    await expect(second).toBeDisabled();
    await completeAbx(copy, ['A', 'A', 'A', 'B', 'B', 'B', 'B', 'B', 'B', 'B'], 3);
  });

  test('A13: page loss at the final results database open leaves a recoverable run', async ({ page, context, browserName }, info) => {
    await startFileAbx(page);
    for (let i = 0; i < 9; i++) await answerAbxX(page);
    await expect(page.getByRole('heading', { name: 'Trial 10 of 10' })).toBeVisible();
    const pointer = await page.evaluate(() => sessionStorage.getItem('labsound.abx.resume')!);
    const url = page.url();
    await page.evaluate(() => {
      // Hold opening the results DB, as in Astra's probe. The old key DB write
      // can finish here. The new transaction has both result and run in this DB.
      const open = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (name, version) {
        if (name !== 'labsound') return open.call(this, name, version);
        document.documentElement.setAttribute('data-held-terminal-open', 'true');
        return {} as IDBOpenDBRequest;
      };
    });
    await answerAbxX(page);
    await expect(page.locator('html')).toHaveAttribute('data-held-terminal-open', 'true');
    if (browserName === 'webkit') {
      info.annotations.push({ type: 'engine limit', description: 'Playwright WebKit exposes no renderer-crash control. Closing the page exercises the held database open.' });
      await page.close();
    } else {
      const crash = page.waitForEvent('crash', { timeout: 10_000 });
      if (browserName === 'chromium') {
        const cdp = await context.newCDPSession(page);
        void cdp.send('Page.crash').catch(() => {});
      } else {
        void page.goto('about:crashcontent').catch(() => {});
      }
      await crash;
    }

    // Firefox can share the crashed process across tabs. Restore the saved pointer in a fresh page.
    const survivor = await context.newPage();
    await survivor.addInitScript((raw) => sessionStorage.setItem('labsound.abx.resume', raw), pointer);
    await survivor.goto(url);
    await continueFileAbx(survivor);
    await expect(survivor.getByRole('heading', { name: 'Trial 10 of 10' })).toBeVisible();
    await completeAbx(survivor, Array<'A'>(10).fill('A'), 9);
  });

  test('A13: a stale copy cannot retire a later run on handoff', async ({ page }) => {
    await startFileAbx(page);
    await answerAbxX(page);
    await answerAbxX(page);
    const copy = await copyAbxSnapshot(page);
    await expect(copy.getByRole('heading', { name: 'Continue your blind test' })).toBeVisible();
    await answerAbxX(page);
    await expect(page.getByRole('heading', { name: 'Trial 4 of 10' })).toBeVisible();
    await page.goto('/en');
    await continueFileAbx(copy);
    await expect(copy.getByRole('heading', { name: 'Trial 4 of 10' })).toBeVisible();
    expect(await abxHistory(copy)).toEqual([]);
    await answerAbxX(copy, 'B');
    await expect(copy.getByRole('heading', { name: 'Trial 5 of 10' })).toBeVisible();
    await copy.goto('/en');
    await page.goto('/en/challenges/abx');
    await continueFileAbx(page);
    // Continuing re-decodes and re-aligns both files; WebKit on CI takes longer than 5 s.
    await expect(page.getByRole('heading', { name: 'Trial 5 of 10' })).toBeVisible({ timeout: 30_000 });
  });

  test('A13: an answer waiting on a live output check cannot advance after another tab ends the run', async ({ page, context }) => {
    await context.addInitScript(removeLocks);
    await startFileAbx(page);
    await answerAbxX(page);
    await answerAbxX(page);
    const id = await resumeId(page);
    const copy = await copyAbxSnapshot(page);
    await continueFileAbx(copy);
    await expect(copy.getByRole('heading', { name: 'Trial 3 of 10' })).toBeVisible();
    await page.getByRole('button', { name: 'Play X' }).click();
    const answer = page.getByRole('button', { name: 'X is A' });
    await expect(answer).toBeEnabled();
    await page.evaluate(() => {
      const state = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'state')!;
      const resume = AudioContext.prototype.resume;
      let held = true;
      Object.defineProperty(BaseAudioContext.prototype, 'state', {
        ...state, get() { return held ? 'suspended' : state.get!.call(this); },
      });
      AudioContext.prototype.resume = function () {
        if (!held) return resume.call(this);
        return new Promise<void>((resolve) => {
          document.documentElement.setAttribute('data-held-output-check', 'true');
          window.addEventListener('release-output-check', () => { held = false; resolve(); }, { once: true });
        });
      };
    });
    await answer.click();
    await expect(page.locator('html')).toHaveAttribute('data-held-output-check', 'true');
    // A route change is terminal. Leaving a tab now only discards its pointer.
    await copy.evaluate(() => navigator.mediaDevices.dispatchEvent(new Event('devicechange')));
    await expect(copy.getByRole('alert')).toContainText('the audio output changed');
    expect(await abxHistory(copy)).toEqual([{ id, status: 'invalid', n: 2 }]);
    await page.evaluate(() => window.dispatchEvent(new Event('release-output-check')));
    await expect(page.getByRole('status').filter({ hasText: 'This test has ended.' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Trial 4 of 10' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Load and check' })).toBeVisible();
    expect(await abxHistory(page)).toEqual([{ id, status: 'invalid', n: 2 }]);
  });

  test('A13: import reports actual writes and skips, and upgrades older invalid history', async ({ page }) => {
    async function upload(results: object[]) {
      await page.locator('input[type=file]').setInputFiles({
        name: 'backup.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ format: 'labsound.results', schema: 1, results })),
      });
    }
    const invalid = { id: 'older', config: { id: 'older' }, status: 'invalid', n: 2, correct: 0, pValue: null };
    const good = { ...invalid, status: 'completed', n: 10, correct: 7, pValue: 176 / 1024 };
    const extra = (id: string) => ({ ...good, id, config: { id } });
    await page.goto('/en/my-results');
    await upload([invalid]);
    await expect.poll(() => abxHistory(page)).toEqual([{ id: 'older', status: 'invalid', n: 2 }]);
    await upload([good, extra('left'), extra('right')]);
    await expect.poll(() => abxHistory(page)).toEqual([
      { id: 'left', status: 'completed', n: 10 },
      { id: 'older', status: 'completed', n: 10 },
      { id: 'right', status: 'completed', n: 10 },
    ]);
    await expect(page.getByRole('status')).toHaveText('Imported 3 results. Skipped 0 conflicts.');
    await page.goto('/es/mis-resultados');
    await upload([good]);
    await expect(page.getByRole('status')).toHaveText('Se importaron 0 resultados. Se omitió 1 conflicto.');
    expect(await abxHistory(page)).toHaveLength(3);
  });

  test('provenance: a late verdict for one file never appears under another', async ({ page }) => {
    await page.addInitScript(() => {
      const Original = Worker;
      let holdFirstResult = true;
      window.Worker = class extends Original {
        private provenanceId?: number;

        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          this.addEventListener('message', (event) => {
            if (!holdFirstResult || event.data?.type !== 'result' || event.data.id !== this.provenanceId) return;
            holdFirstResult = false;
            event.stopImmediatePropagation();
            document.documentElement.dataset.provenanceResult = 'held';
            window.addEventListener('release-provenance', () => {
              this.dispatchEvent(new MessageEvent('message', { data: event.data }));
              document.documentElement.dataset.provenanceResult = 'released';
            }, { once: true });
          });
        }

        postMessage(message: AnalysisRequest, transfer?: Transferable[] | StructuredSerializeOptions) {
          if (message.op === 'provenance') this.provenanceId = message.id;
          Reflect.apply(Original.prototype.postMessage, this, transfer === undefined ? [message] : [message, transfer]);
        }
      };
    });
    await page.goto('/en/lab');
    await page.locator('.lab input[type=file]').first().setInputFiles([
      { name: 'long.wav', mimeType: 'audio/wav', buffer: noiseWav(5, 2, 3) },
      { name: 'short.wav', mimeType: 'audio/wav', buffer: noiseWav(2, 2, 9) },
    ]);
    const picks = page.locator('.lab__pick');
    await expect(picks).toHaveCount(2);
    await expect(page.locator('.lab__list .small').filter({ hasText: 'Step 1 of 3' })).toHaveCount(0, { timeout: 30_000 });
    await picks.nth(0).click();
    await openInspector(page, 'Provenance');
    const run = page.getByRole('button', { name: 'Check for signs of past lossy encoding' });
    await run.click();
    await expect(page.locator('html')).toHaveAttribute('data-provenance-result', 'held', { timeout: 30_000 });
    await picks.nth(1).click();
    await openInspector(page, 'Provenance');
    await expect(page.locator('.prov')).toContainText('at least 4 s long');
    await page.evaluate(async () => {
      window.dispatchEvent(new Event('release-provenance'));
      await new Promise(requestAnimationFrame);
    });
    await expect(page.locator('html')).toHaveAttribute('data-provenance-result', 'released');
    await expect(page.getByTestId('prov-verdict')).toHaveCount(0);
    // back on the eligible file: no stale verdict either; a fresh run works
    await picks.nth(0).click();
    await openInspector(page, 'Provenance');
    await expect(page.getByTestId('prov-verdict')).toHaveCount(0);
    await run.click();
    await expect(page.getByTestId('prov-verdict')).toBeVisible({ timeout: 10_000 });
  });
});

test.describe('A14 science blockers (Opus)', () => {
  for (const locale of ['en', 'es'] as const) {
    const es = locale === 'es';
    const museum = es ? '/es/museo' : '/en/museum';
    const loudness = es ? 'ilusion-de-sonoridad' : 'loudness-illusion';
    const start = es ? 'Empezar' : 'Start';
    const better = (version: number) => es ? `La versión ${version} suena mejor` : `Version ${version} sounds better`;
    const play = (version: number) => es ? `Reproducir versión ${version}` : `Play version ${version}`;
    const skip = es ? 'Saltar este par' : 'Skip this pair';
    const scored = es ? /Probabilidad de elegir la más fuerte/ : /Chance of choosing the louder one/;

    test(`${locale} loudness requires two rendered versions and excludes a skipped pair from the probability`, async ({ page }) => {
      await page.addInitScript(() => {
        const random = crypto.getRandomValues.bind(crypto);
        crypto.getRandomValues = (array) => {
          const values = random(array);
          if (values instanceof Uint8Array && values.length === 1) values[0] = 1;
          return values;
        };
        const rendered = { slot: '', frames: 0 };
        Object.assign(window, { a14Rendered: rendered });
        const RealWorklet = AudioWorkletNode;
        window.AudioWorkletNode = class extends RealWorklet {
          constructor(...args: ConstructorParameters<typeof AudioWorkletNode>) {
            super(...args);
            this.port.addEventListener('message', ({ data }) => {
              if (data.type === 'state' && data.status === 'playing' && data.positionFrames > 0) {
                rendered.slot = data.activeSlot;
                rendered.frames = data.positionFrames;
              }
            });
          }
        };
      });
      await page.goto(`${museum}/${loudness}`);
      const experiment = page.locator('.ld__exp');
      await experiment.getByRole('button', { name: start, exact: true }).click();
      const prefer = experiment.getByRole('button', { name: better(1), exact: true });
      const other = experiment.getByRole('button', { name: better(2), exact: true });
      await expect(prefer).toBeDisabled();
      await expect(other).toBeDisabled();
      await expect(prefer).toHaveAccessibleDescription(es ? /Reproduce ambas versiones/ : /Play both versions/);
      for (let i = 0; i < 5; i++) {
        await expect(experiment).not.toHaveAttribute('data-settling', '');
        await experiment.getByRole('button', { name: play(1) }).click();
        await expect.poll(() => page.evaluate(() => {
          const rendered = (window as Window & { a14Rendered?: { slot: string; frames: number } }).a14Rendered;
          return rendered?.slot === 'loudness-loud' && rendered.frames > 0;
        })).toBe(true);
        await expect(prefer).toBeDisabled();
        await expect(other).toBeDisabled();
        await experiment.getByRole('button', { name: play(2) }).click();
        await expect(prefer).toBeEnabled();
        await expect(other).toBeEnabled();
        await prefer.press('Enter');
        await expect(prefer).toBeDisabled();
      }
      for (let i = 0; i < 7; i++) {
        await expect(experiment).not.toHaveAttribute('data-settling', '');
        await experiment.getByRole('button', { name: skip }).click();
      }
      await expect(experiment.getByText(es ? /Respondiste 5 y saltaste 1/ : /You answered 5 and skipped 1/)).toBeVisible();
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('labsound.progress') ?? '{}').stamps?.['exhibit.loudness'])).toEqual(expect.any(String));
      // All five heard responses chose the louder version: (1/2)^5, rounded to three significant figures.
      await expect(experiment.getByText(scored)).toHaveText(es ? /5 de 5.*0,0313/ : /5 of 5.*0\.0313/);
    });

    test(`${locale} silent preference alternation yields no chance probability`, async ({ page }) => {
      await page.goto(`${museum}/${loudness}`);
      const experiment = page.locator('.ld__exp');
      await experiment.getByRole('button', { name: start, exact: true }).click();
      await expect(experiment.getByRole('button', { name: better(1) })).toBeVisible();
      for (let i = 0; i < 12; i++) {
        const preference = experiment.getByRole('button', { name: better(1 + i % 2), exact: true });
        await preference.evaluate((button: HTMLButtonElement) => button.click());
      }
      await expect(experiment.getByText(scored)).toHaveCount(0);
      for (let i = 0; i < 12; i++) {
        await expect(experiment).not.toHaveAttribute('data-settling', '');
        await experiment.getByRole('button', { name: skip }).click();
      }
      await expect(experiment.getByText(es ? /Respondiste 0 y saltaste 6/ : /You answered 0 and skipped 6/)).toHaveCount(2);
      await expect(experiment.getByText(es ? /requiere responder al menos 5 pares/ : /needs at least 5 answered pairs/)).toBeVisible();
      await expect(experiment.getByText(scored)).toHaveCount(0);
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('labsound.progress') ?? '{}').stamps?.['exhibit.loudness'])).toBeUndefined();
    });

    test(`${locale} hardware element nine starts unknown and names a self-reported setup`, async ({ page }) => {
      const hardware = `${museum}/${es ? 'equipos' : 'hardware'}`;
      await page.goto(hardware);
      const chain = page.locator('.hw');
      const transducer = chain.getByRole('button', { name: es ? /Audífonos o parlantes/ : /Headphones or speakers/ });
      await transducer.click();
      await expect(transducer).toContainText(es ? 'Desconocido' : 'Unknown');
      await expect(chain).not.toContainText(/You confirmed|Lo confirmaste|Confirmado por ti/i);

      await page.goto(es ? '/es/mis-resultados' : '/en/my-results');
      await page.getByText(es ? 'Tus equipos de escucha' : 'Your listening setups').click();
      await page.getByLabel(es ? 'Nombre' : 'Name', { exact: true }).fill('A14 headphones');
      await page.getByLabel(es ? 'Tipo' : 'Type').selectOption('wired');
      await page.getByRole('button', { name: es ? 'Guardar equipo' : 'Save setup' }).click();
      await page.getByRole('button', { name: es ? 'Sí, usar este equipo' : 'Yes, use this setup' }).click();
      await expect(page.locator('.setups__list')).toContainText(es ? 'En uso' : 'In use');
      await page.goto(hardware);
      await transducer.click();
      await expect(transducer).toContainText(es ? 'Declarado por ti' : 'Self-reported');
      await expect(chain.getByText(es ? /A14 headphones \(Audífonos con cable\)/ : /A14 headphones \(Wired headphones\)/)).toBeVisible();
    });

    test(`${locale} hearing shows staircase estimates and counts for pitch and gaps`, async ({ page }) => {
      test.setTimeout(100_000);
      await page.addInitScript(() => {
        const random = crypto.getRandomValues.bind(crypto);
        crypto.getRandomValues = (array) => {
          const values = random(array);
          if (values instanceof Uint8Array && values.length === 1) values[0] = 0;
          return values;
        };
      });
      await page.goto(es ? '/es/tu-audicion' : '/en/your-hearing');
      await page.getByRole('link', { name: es ? /Experimentos de escucha/ : /Listening experiments/ }).click();
      for (const [id, estimate] of [
        ['pt', es ? /Estimación por escalera de la diferencia de altura/ : /Staircase estimate for pitch difference/],
        ['gt', es ? /Estimación por escalera de la duración de la pausa/ : /Staircase estimate for gap duration/],
      ] as const) {
        const task = page.locator(`section[aria-labelledby="${id}"]`);
        await task.getByRole('button', { name: start, exact: true }).click();
        // The next pair plays by itself after each answer; the answer pads open when the second sound starts.
        // Two correct then one wrong: ×2 steps until reversal 2, then ×√2; the 8th reversal comes on trial 14.
        for (let trial = 0; trial < 14; trial++) {
          const first = trial % 3 !== 2;
          const pad = task.getByRole('button', { name: es ? (first ? 'El primero' : 'El segundo') : (first ? 'First' : 'Second'), exact: true });
          await expect(pad).toHaveAttribute('aria-disabled', 'false', { timeout: 10_000 });
          await pad.click();
          if (trial < 13) await expect(task.locator('.pc__fb')).toHaveText(first ? (es ? /Correcto/ : /Right/) : (es ? /Esta vez no/ : /Not this time/));
        }
        const result = task.getByRole('status');
        await expect(result).not.toContainText(/% of the time|% de las veces/);
        await expect(result).toContainText(estimate);
        await expect(result).toContainText(es ? 'Ensayos usados: 14. Inversiones: 8 (6 válidas, 6 necesarias).' : 'Trials used: 14. Reversals: 8 (6 usable, 6 needed).');
        await expect(result).toContainText(es ? /70,7 % de aciertos \(1\/√2\)/ : /70\.7% correct \(1\/√2\)/);
      }
    });

    const wording = [
      ['Fourier pitch', `${museum}/fourier`, es ? /armónico 2, oyes un tono una octava más agudo/ : /only harmonic 2, you hear a tone one octave higher/, /pitch stays put|la nota se mantiene/],
      ['Gibbs', `${museum}/fourier`, es ? /discontinuidad de salto.*8,95 % de la altura del salto/ : /jump discontinuity.*8\.95% of the jump height/, /spectrum is cut off sharply|espectro se corta de golpe/],
      ['spectrogram resolution', `${museum}/${es ? 'universo-de-frecuencias' : 'frequency-universe'}`, es ? /separación entre bins es fs\/N.*tiempo entre ventanas.*nivel de un tono respecto al otro/i : /bin spacing is fs\/N.*time between frames is hop\/fs.*how strong one tone is relative to the other/i, /frequency resolution \(fs\/N\)|resolución en frecuencia \(fs\/N\)/],
      ['stereo correlation', `${museum}/${es ? 'estereo' : 'stereo'}`, es ? /correlación a desfase cero.*retrasada un cuarto de período/i : /zero-lag correlation.*delayed by a quarter period/i, /near 0, unrelated|cercana a 0, señales no relacionadas/],
      ['lossy residual', `${museum}/${es ? 'con-perdida' : 'lossy'}`, es ? /diferencia entre las formas de onda.*cambios de fase, errores de reconstrucción/ : /waveform difference.*phase changes, reconstruction error/, /exactly what was removed|exactamente qué se eliminó/],
      ['DSD', `${museum}/dsd`, es ? /cada muestra.*uno de dos niveles.*filtro pasa bajos/i : /each Direct Stream Digital sample has one of two levels.*low-pass filtering/i, /stores no sample values|no guarda valores de muestra|fifth order or higher|quinto orden o más/],
      ['native decode precision', es ? '/es/ciencia-abierta' : '/en/open-science', es ? /muestras enteras exactas.*para PCM entero.*Float32.*WAV Float64/ : /exact integer samples.*for integer PCM.*Float32.*Float64 WAV/, /WAV, AIFF\/AIFC and FLAC are decoded.*exact integer samples|WAV, AIFF\/AIFC y FLAC se decodifican.*muestras enteras exactas/],
    ] as const;
    for (const [item, path, correct, overclaim] of wording) {
      test(`${locale} ${item} wording`, async ({ page }) => {
        await page.addInitScript(() => localStorage.setItem('labsound.depth', 'investigate'));
        await page.goto(path);
        // Stage-first rooms hide the header lede and show the same intro below the stage; match the visible copy only.
        await expect(page.getByText(correct).locator('visible=true')).toBeVisible();
        await expect(page.getByText(overclaim)).toHaveCount(0);
        if (item === 'Fourier pitch') {
          await page.getByRole('button', { name: es ? 'Senoidal' : 'Sine', exact: true }).click();
          // fill() rather than the Home key: WebKit's range input ignores Home under Playwright.
          await page.getByRole('slider', { name: es ? 'Amplitud del armónico 1' : 'Amplitude of harmonic 1', exact: true }).fill('0');
          await expect(page.getByRole('cell', { name: es ? 'Silencio. Todas las amplitudes de los parciales son cero.' : 'Silence. All partial amplitudes are zero.' })).toBeVisible();
        }
        if (item === 'DSD') {
          await expect(page.locator('details[data-method]')).toContainText(es ? /DSF y DFF dejan sin especificar el orden del modulador/ : /DSF and DFF leave the modulator order and noise floor unspecified/);
        }
        if (item === 'stereo correlation') {
          await expect(page.getByRole('meter', { name: es ? 'Correlación a desfase cero' : 'Zero-lag correlation' })).toBeVisible();
        }
        if (item === 'lossy residual') {
          const difference = page.getByRole('radio', { name: es ? 'Escuchar la diferencia' : 'Hear the difference' });
          await expect(difference).toHaveAccessibleDescription(es ? /un residuo fuerte puede ser inaudible/ : /a loud residual can be inaudible/, { timeout: 30_000 });
        }
      });
    }

    test(`${locale} Lab report identifies Float64 WAV decoded into Float32`, async ({ page }) => {
      // IEEE float WAV. This value lies between adjacent Float32 values.
      const sampleRate = 48_000;
      const dataBytes = sampleRate * 8;
      const wav = Buffer.alloc(44 + dataBytes);
      wav.write('RIFF', 0);
      wav.writeUInt32LE(wav.length - 8, 4);
      wav.write('WAVEfmt ', 8);
      wav.writeUInt32LE(16, 16);
      wav.writeUInt16LE(3, 20);
      wav.writeUInt16LE(1, 22);
      wav.writeUInt32LE(sampleRate, 24);
      wav.writeUInt32LE(sampleRate * 8, 28);
      wav.writeUInt16LE(8, 32);
      wav.writeUInt16LE(64, 34);
      wav.write('data', 36);
      wav.writeUInt32LE(dataBytes, 40);
      for (let i = 0; i < sampleRate; i++) wav.writeDoubleLE((0.5 + 2 ** -25) * Math.sin(2 * Math.PI * i / 48), 44 + 8 * i);

      await page.goto(es ? '/es/laboratorio' : '/en/lab');
      await page.locator('input[type=file]').setInputFiles({ name: 'float64.wav', mimeType: 'audio/wav', buffer: wav });
      const precision = es ? /Float32.*64 bits puede perder precisión/ : /Float32.*64-bit source can lose precision/;
      await expect(page.locator('.lab__table').getByText(precision)).toBeVisible();
      await openInspector(page, es ? 'Sonoridad' : 'Loudness');
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: es ? 'Exportar análisis (JSON)' : 'Export analysis (JSON)' }).click(),
      ]);
      const { source } = JSON.parse(readFileSync((await download.path())!, 'utf8'));
      expect(source).toMatchObject({ codec: 'pcm_float', bitsPerSample: 64, decodedSamples: expect.stringMatching(precision) });
    });
  }
});

test.describe('A16 science wording (Opus)', () => {
  for (const locale of ['en', 'es'] as const) {
    const es = locale === 'es';
    const museum = es ? '/es/museo' : '/en/museum';
    const cases = [
      ['STFT peak narrowing scoped to steady tones', `${museum}/${es ? 'universo-de-frecuencias' : 'frequency-universe'}`,
        es ? /Para un tono estable, una ventana más larga da un pico más estrecho.*barrido rápido/ : /For a steady tone, a longer window gives a narrower peak.*fast sweep/,
        /Longer windows narrow peaks in frequency|Las ventanas más largas estrechan los picos/],
      ['stereo cloud needs a distribution', `${museum}/${es ? 'estereo' : 'stereo'}`,
        es ? /ruido gaussiano independiente.*la forma por sí sola no demuestra independencia/ : /Independent Gaussian.*a shape alone does not prove independence/,
        /Independent noise at the same level in each channel makes a round cloud\.|El ruido independiente al mismo nivel en cada canal forma una nube redonda\./],
      ['encoder trimming needs consistent evidence', es ? '/es/ciencia-abierta' : '/en/open-science',
        es ? /se recortan solo cuando la información de tiempo del archivo es coherente/ : /trimmed only when the file’s timing information is consistent/,
        /padding are trimmed when the file states them|se recortan cuando el archivo los declara/],
      ['lossy pipeline trimming needs consistent evidence', `${museum}/${es ? 'con-perdida' : 'lossy'}`,
        es ? /se elimina solo si los metadatos de tiempo son coherentes/ : /removed only when the file’s timing metadata is consistent/,
        /Declared encoder delay is removed from metadata when present|Si los metadatos declaran un retardo del codificador, se elimina/],
    ] as const;
    for (const [item, path, correct, overclaim] of cases) {
      test(`${locale} ${item}`, async ({ page }) => {
        await page.addInitScript(() => localStorage.setItem('labsound.depth', 'investigate'));
        await page.goto(path);
        await expect(page.locator('body')).toContainText(correct, { timeout: 30_000 });
        await expect(page.locator('body')).not.toContainText(overclaim);
      });
    }

    test(`${locale} hard pan exposes undefined correlation to assistive technology`, async ({ page }) => {
      await page.goto(`${museum}/${es ? 'estereo' : 'stereo'}`);
      await page.locator('.depth-switch').getByRole('button', { name: es ? 'Comprende' : 'Understand' }).click();
      const meter = page.getByRole('meter', { name: es ? 'Correlación a desfase cero' : 'Zero-lag correlation' });
      await expect(meter).toHaveAttribute('aria-valuetext', /^[−-]?\d/, { timeout: 30_000 });
      await page.locator('.st input[type=range][min="-1"]').first().press('End');
      const undefinedText = es ? /Sin definir: un canal está en silencio/ : /Undefined: one channel is silent/;
      await expect(meter).toHaveAttribute('aria-valuetext', undefinedText);
      await expect(page.locator('.readouts')).toContainText(undefinedText);
    });
  }
});

test.describe('A17 follow-ups (Opus)', () => {
  test('Delete all results also erases an unfinished ABX run and its key', async ({ page, context }) => {
    await startFileAbx(page);
    await answerAbxX(page, 'B');
    await expect(page.getByRole('heading', { name: 'Trial 2 of 10' })).toBeVisible();
    const id = await resumeId(page);
    expect(await abxRunRecord(page, id)).toMatchObject({ state: 'active' });
    expect(await abxKey(page, id)).toBe(true);

    const history = await context.newPage();
    await history.goto('/en/my-results');
    history.once('dialog', (dialog) => {
      expect(dialog.message()).toContain('unfinished ABX test');
      void dialog.accept();
    });
    await history.getByText('Manage data').click();
    await history.getByRole('button', { name: 'Delete all results' }).click();
    await expect(history.getByRole('status')).toContainText('All results were deleted');
    expect(await abxRunRecord(history, id)).toBeNull();
    expect(await abxKey(history, id)).toBe(false);

    // The tab that owned the run cannot write it back.
    await answerAbxX(page);
    await expect(page.getByRole('button', { name: 'Load and check' })).toBeVisible();
    expect(await abxRunRecord(history, id)).toBeNull();
    expect(await abxHistory(history)).toEqual([]);
  });

  test('an answer waiting behind a database upgrade says so, then asks for reload', async ({ page, context }) => {
    await startFileAbx(page);
    const id = await resumeId(page);
    const holder = await context.newPage();
    await holder.goto('/en');
    await holder.evaluate(() => new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('labsound'); // a connection that ignores versionchange
      open.onsuccess = () => {
        window.addEventListener('release', () => open.result.close(), { once: true });
        resolve();
      };
      open.onerror = () => reject(open.error);
    }));
    const updater = await context.newPage();
    await updater.goto('/en');
    await updater.evaluate(() => new Promise<void>((resolve) => {
      const open = indexedDB.open('labsound', 4);
      open.onblocked = () => resolve();
      open.onsuccess = () => open.result.close();
    }));
    await answerAbxX(page);
    await expect(page.getByRole('status').filter({ hasText: 'Saving your answer' }))
      .toHaveText('Saving your answer… If this takes more than a few seconds, close other LabSound tabs.');
    await holder.evaluate(() => window.dispatchEvent(new Event('release')));
    await expect(page.getByRole('alert')).toHaveText('LabSound was updated. Reload this tab to continue.');
    await expect(page.locator('[data-abx-saving]')).toHaveCount(0);
    expect(await abxRunRecord(updater, id)).toMatchObject({ answers: [] });
  });
});

test.describe('Laptop test follow-ups (Opus)', () => {
  test('the Lab says which file starts later', async ({ page }) => {
    const [a, b] = wavPair();
    await page.goto('/en/lab');
    await page.locator('.lab input[type=file]').first().setInputFiles([{ name: 'x.wav', mimeType: 'audio/wav', buffer: a }, { name: 'y.wav', mimeType: 'audio/wav', buffer: b }]);
    await expect(page.locator('.lab__compare')).toContainText('300 samples', { timeout: 30_000 });
    await expect(page.locator('[data-lag-direction]')).toHaveText("y.wav starts 300 samples later than x.wav.");
  });
});

test('hovering never moves a button out from under the pointer', async ({ page }) => {
  // A button that lifts on hover trembles without end when the pointer rests on its lower edge.
  for (const path of ['/en', '/en/challenges/sound-of-the-day', '/en/challenges/abx', '/en/museum/lossy', '/en/lab']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    for (const button of (await page.locator('main .btn:visible, main [class*="pad"]:is(button):visible, .nav-abx:visible').all()).slice(0, 12)) {
      await button.scrollIntoViewIfNeeded();
      const y = await button.evaluate((e) => e.getBoundingClientRect().bottom + scrollY);
      const box = (await button.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(220);
      expect(await button.evaluate((e) => e.getBoundingClientRect().bottom + scrollY), `${path} ${await button.textContent()}`).toBeCloseTo(y, 0);
    }
  }
});
