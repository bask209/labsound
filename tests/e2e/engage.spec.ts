import { test, expect, type Page, type Request } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * ux/engage: on-device adaptive hints. A skimmer gets one gentle "try it" pointer; the setting turns everything off;
 * nothing runs on the ABX test or the experiment rooms; nothing new goes over the network.
 */
const ROOM = '/en/museum/fourier';
const hint = (page: Page, id: string) => page.locator(`.engage-hint[data-hint="${id}"]`);

/** Fast wheel scrolling down and back up, with the pointer in the page margin (never over an interactive). */
async function skim(page: Page, seconds = 5) {
  await page.mouse.move(6, 400);
  const steps = seconds * 5;
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, i < steps / 2 ? 500 : -500);
    await page.waitForTimeout(200);
  }
}
async function ready(page: Page, path = ROOM) {
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('data-engage', /on|off/);
}
async function setHints(page: Page, value: 'on' | 'off') {
  await page.locator('[data-settings-open]').click();
  await page.locator(`[data-settings-engage] button[value="${value}"]`).click();
  await expect(page.locator(`[data-settings-engage] button[value="${value}"]`)).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.settings .btn--solid').click();
}

/** Hands-on with the room's main interactive (6 inputs), then a long pause: fake clock skips the waiting. */
async function engageThenPause(page: Page) {
  await ready(page, '/en/museum/digital-microscope');
  const island = page.locator('.room-body > .room-section astro-island').first();
  for (let i = 0; i < 6; i++) { await island.dispatchEvent('pointerdown'); await page.clock.runFor(1000); }
  // The hint now arrives ~20 s after the last input (the room opens already playable, so the 6 inputs count at once) and
  // leaves by itself after 40 s; step the fake clock until it shows instead of jumping past its lifetime.
  for (let i = 0; i < 66 && !(await page.locator('.engage-hint[data-hint="challenge"]').count()); i++) await page.clock.runFor(1000);
  await expect(hint(page, 'challenge')).toBeVisible({ timeout: 10_000 });
}
/** Read the closing notes of a room for ~17 s, then scroll to the door. */
async function readToEnd(page: Page) {
  await ready(page, '/en/museum/waves');
  const y = await page.evaluate(() => document.querySelector('.room-close')!.getBoundingClientRect().top + window.scrollY - 300);
  await page.evaluate((top) => window.scrollTo(0, top), y);
  for (let i = 0; i < 17; i++) await page.clock.runFor(1000);
  await page.locator('.nextroom__door').scrollIntoViewIfNeeded();
  await page.clock.runFor(1000);
  await expect(page.locator('.nextroom__door')).toHaveClass(/engage-beckon/);
  await expect(page.locator('.engage-hint')).toHaveCount(0);
}

test.describe('adaptive hints', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('a skimmer gets one "try it" pointer; Show me rings the main interactive; it never comes back', async ({ page }) => {
    await ready(page);
    await skim(page);
    await expect(hint(page, 'try')).toBeVisible({ timeout: 10_000 });
    await expect(hint(page, 'try')).toContainText('drag any dot');
    // the dock is a polite live region; the hint never takes focus by itself
    await expect(page.locator('[data-engage-dock]')).toHaveAttribute('role', 'status');
    expect(await page.evaluate(() => document.activeElement?.closest('.engage-hint') ?? null)).toBeNull();
    expect((await new AxeBuilder({ page }).include('.engage-dock').analyze()).violations).toEqual([]);
    await hint(page, 'try').getByRole('button', { name: 'Show me' }).click();
    await expect(hint(page, 'try')).toHaveCount(0);
    await expect(page.locator('.room-body > .room-section').first().locator('.engage-spot')).toHaveCount(1);
    await page.waitForTimeout(1500);
    await skim(page, 4);
    await page.waitForTimeout(1500);
    await expect(page.locator('.engage-hint')).toHaveCount(0);
  });

  test('closing a hint ends hints for the page; Turn hints off persists and stops them on the next page', async ({ page }) => {
    await ready(page);
    await skim(page);
    await expect(hint(page, 'try')).toBeVisible({ timeout: 10_000 });
    await hint(page, 'try').getByRole('button', { name: 'Turn hints off' }).click();
    await expect(page.locator('.engage-note')).toContainText('Hints are off');
    expect(await page.evaluate(() => localStorage.getItem('labsound.adaptiveHints'))).toBe('off');
    await ready(page, '/en/museum/waves');
    await expect(page.locator('html')).toHaveAttribute('data-engage', 'off');
    await skim(page);
    await page.waitForTimeout(2000);
    await expect(page.locator('.engage-hint')).toHaveCount(0);
    await page.locator('[data-settings-open]').click();
    await expect(page.locator('[data-settings-engage] button[value="off"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('the Settings switch turns hints off (and back on)', async ({ page }) => {
    await ready(page);
    await setHints(page, 'off');
    await expect(page.locator('html')).toHaveAttribute('data-engage', 'off');
    await skim(page);
    await page.waitForTimeout(2500);
    await expect(page.locator('.engage-hint')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('labsound.adaptiveHints'))).toBe('off');
    await setHints(page, 'on');
    expect(await page.evaluate(() => localStorage.getItem('labsound.adaptiveHints'))).toBeNull();
  });

  test('Show what the page senses: a live local panel, in both languages', async ({ page }) => {
    await ready(page, '/es/museo/fourier');
    await page.locator('[data-settings-open]').click();
    await page.getByLabel('Mostrar lo que percibe la página').check();
    await page.locator('.settings .btn--solid').click();
    const panel = page.locator('.engage-debug');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('Lo que percibe esta página');
    await skim(page, 3);
    await expect(panel.locator('[data-k="state"]')).toHaveText(/hojeando|navegando|leyendo/);
    expect(await page.evaluate(() => sessionStorage.getItem('labsound.engageDebug'))).toBe('1');
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('labsound.')))).not.toContain('labsound.engageDebug');
  });

  test('a reader who reaches the end gets the next-room door highlighted, and no text hint', async ({ page }) => {
    await page.clock.install();
    await readToEnd(page);
    await expect(page.locator('.nextroom__door')).toHaveClass(/is-nudging/);
  });

  test('idle after playing: one challenge suggestion that links to a test', async ({ page }) => {
    await page.clock.install();
    await engageThenPause(page);
    await expect(hint(page, 'challenge').getByRole('link', { name: 'Take the ABX test' })).toHaveAttribute('href', '/en/challenges/abx');
    await hint(page, 'challenge').getByRole('button', { name: 'Close hint' }).click();
    await expect(page.locator('.engage-hint')).toHaveCount(0);
  });

  test('Escape closes the hint from anywhere; a hint never covers the focused control', async ({ page }) => {
    await ready(page, '/en/museum/lossless');
    await skim(page);
    await expect(hint(page, 'try')).toContainText('verify the round trip', { timeout: 10_000 });
    await page.keyboard.press('Escape');
    await expect(page.locator('.engage-hint')).toHaveCount(0);

    // Explore is too short here to be skimmed for five seconds.
    await page.evaluate(() => localStorage.setItem('labsound.depth', 'understand'));
    await ready(page, '/en/museum/stereo');
    await skim(page);
    await expect(hint(page, 'try')).toBeVisible({ timeout: 10_000 });
    await page.evaluate(() => {
      const button = document.createElement('button');
      button.className = 'btn'; button.id = 'under'; button.textContent = 'under';
      Object.assign(button.style, { position: 'fixed', right: '40px', bottom: '40px' });
      document.querySelector('#main')!.append(button); button.focus();
    });
    await expect(page.locator('.engage-hint')).toHaveCount(0);
  });

  test('no floating hint on a viewport under 480 px high', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 400 });
    await ready(page);
    await skim(page);
    await page.waitForTimeout(2500);
    await expect(page.locator('.engage-hint')).toHaveCount(0);
  });

  test('reduced motion: the hint simply appears', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await ready(page);
    await skim(page);
    await expect(hint(page, 'try')).toBeVisible({ timeout: 10_000 });
    await expect(hint(page, 'try')).not.toHaveClass(/is-entering/);
  });

  for (const path of ['/en/challenges/abx', '/en/museum/perception', '/en/museum/loudness-illusion', '/en/lab', '/en/challenges/frequency-hunter']) {
    test(`never senses on ${path}`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('[data-engage]')).toHaveCount(0);
      await skim(page, 3);
      await page.waitForTimeout(1500);
      await expect(page.locator('.engage-hint, .engage-debug')).toHaveCount(0);
      expect(await page.locator('html').getAttribute('data-engage-state')).toBeNull();
    });
  }

  test('no sensing, hint or panel during a running ABX trial, even with the debug panel and hints on', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/en/challenges/abx');
    await page.evaluate(() => sessionStorage.setItem('labsound.engageDebug', '1'));
    await page.selectOption('#abx-n', '10');
    await page.locator('.abx-go .btn--solid').click();
    await expect(page.locator('.abx__checks')).toBeVisible({ timeout: 45_000 });
    for (const box of await page.locator('.abx__checks input').all()) await box.check();
    await page.getByRole('button', { name: 'Begin test' }).click();
    await expect(page.getByRole('heading', { name: 'Trial 1 of 10' })).toBeVisible();
    await skim(page, 4);
    await page.waitForTimeout(4000);
    await expect(page.locator('.engage-hint, .engage-debug, [data-engage]')).toHaveCount(0);
    expect(await page.locator('html').getAttribute('data-engage-state')).toBeNull();
    expect(await page.evaluate(() => performance.getEntriesByType('resource').some((r) => /\/engage\./.test(r.name)))).toBe(false);
  });

  test('network audit: sensing and hints request nothing new', async ({ page }) => {
    await page.goto(ROOM);
    await page.waitForLoadState('networkidle');
    const after: Request[] = [];
    page.on('request', (r) => after.push(r));
    await page.evaluate(() => sessionStorage.setItem('labsound.engageDebug', '1'));
    await page.reload();
    await page.waitForLoadState('networkidle');
    const baseline = new Set(after.map((r) => r.url()));
    after.length = 0;
    await skim(page);
    await expect(hint(page, 'try')).toBeVisible({ timeout: 10_000 });
    await hint(page, 'try').getByRole('button', { name: 'Show me' }).click();
    await page.waitForTimeout(3000);
    const host = new URL(page.url()).host;
    for (const r of after) {
      const u = new URL(r.url());
      expect(r.method(), r.url()).toBe('GET');
      expect(u.search, r.url()).toBe('');
      // Scrolling may lazily load islands and static assets further down the room; nothing else is allowed.
      if (u.protocol !== 'data:' && u.protocol !== 'blob:') {
        expect(u.host, r.url()).toBe(host);
        expect(u.pathname, r.url()).toMatch(/^\/(_assets|audio|worklets|models)\//);
      }
    }
    // the engagement code itself was part of the initial page load, not fetched on demand later
    expect([...baseline].some((u) => /\/_assets\/engage\./.test(u))).toBe(true);
    expect(after.some((r) => /engage/.test(r.url()))).toBe(false);
  });
});

/* Review screenshots (not part of the gate): SHOTS=1 PW_PORT=… npx playwright test tests/e2e/engage.spec.ts -g screenshots */
test.describe('screenshots', () => {
  test.skip(!process.env.SHOTS, 'set SHOTS=1 to refresh docs/review/ux-engage');
  test.setTimeout(240_000);
  const dir = 'docs/review/ux-engage';
  for (const width of [1440, 390]) for (const scheme of ['light', 'dark'] as const) {
    test(`screenshots ${width} ${scheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width > 600 ? 900 : 844 });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      const tag = `${width}-${scheme}`;
      // 1) try-it pointer for a skimmer
      await ready(page);
      await skim(page);
      await expect(hint(page, 'try')).toBeVisible({ timeout: 10_000 });
      await page.screenshot({ path: `${dir}/try-${tag}.png` });
      await hint(page, 'try').getByRole('button', { name: 'Show me' }).click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${dir}/try-showme-${tag}.png` });
      // 2) challenge suggestion after engaging, then pausing (fake clock to skip the 20 s pause)
      await page.clock.install();
      await engageThenPause(page);
      await page.screenshot({ path: `${dir}/challenge-${tag}.png` });
      // 3) reader reaches the end: next-room door highlighted
      await readToEnd(page);
      await page.locator('.nextroom').screenshot({ path: `${dir}/next-${tag}.png` });
      // 4) debug panel
      await page.evaluate(() => sessionStorage.setItem('labsound.engageDebug', '1'));
      await page.goto(ROOM);
      await skim(page, 2);
      await page.clock.runFor(1000);
      await expect(page.locator('.engage-debug')).toBeVisible();
      await page.screenshot({ path: `${dir}/debug-${tag}.png` });
      // 5) settings
      await page.locator('[data-settings-open]').click();
      await page.locator('.settings__engage').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${dir}/settings-${tag}.png` });
    });
  }
});
