import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { LIVE_ROUTES, pathFor, EXHIBIT_ORDER } from '../../src/lib/i18n/routes';

/** ADR-009: four destinations + an always-visible ABX door; room-to-room wayfinding in the museum. */
const LOCALES = ['en', 'es'] as const;

test('every live page carries the same small nav and a one-click ABX door', async ({ request }) => {
  for (const locale of LOCALES) for (const id of LIVE_ROUTES) {
    const html = await (await request.get(pathFor(id, locale))).text();
    const abx = pathFor('challenge.abx', locale);
    expect(html, `${id} ${locale}: ABX door`).toContain(`class="nav-abx" href="${abx}"`);
    const main = /<ul class="nav-main">([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? '';
    const hrefs = [...main.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    expect(hrefs, `${id} ${locale}: primary destinations`).toEqual(['museum', 'challenges', 'lab', 'results'].map((r) => pathFor(r as 'museum', locale)));
    // at most one link in the primary list claims to be the current page
    expect((main.match(/aria-current="page"/g) ?? []).length).toBeLessThanOrEqual(1);
  }
});

for (const locale of LOCALES) {
  test(`${locale} desktop: section highlighting tells you where you are`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(pathFor('exhibit.fourier', locale));
    const nav = page.locator('.nav-main a');
    await expect(nav).toHaveCount(4);
    for (const a of await nav.all()) await expect(a).toBeVisible();
    await expect(page.locator(`.nav-main a[href="${pathFor('museum', locale)}"]`)).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('.menu-toggle')).toBeHidden();
    await page.locator('.nav-abx').click();
    await expect(page).toHaveURL(new RegExp(`${pathFor('challenge.abx', locale)}$`));
    await expect(page.locator('.nav-abx')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator(`.nav-main a[href="${pathFor('challenges', locale)}"]`)).toHaveAttribute('aria-current', 'true');
    const header = (await page.locator('.site-header').boundingBox())!;
    expect(header.height).toBeLessThanOrEqual(72);
  });
}

test.describe('phone menu', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  for (const [locale, abxName] of [['en', /Take the blind ABX test/], ['es', /Haz la prueba ABX a ciegas/]] as const) {
    test(`${locale}: ABX is the first and biggest door; secondary pages sit under More; axe clean; Escape closes`, async ({ page }) => {
      await page.goto(pathFor('home', locale));
      await expect(page.locator('.nav-abx')).toBeHidden();
      const toggle = page.locator('[data-menu-toggle]');
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const links = page.locator('#primary-nav a:visible');
      await expect(links.first()).toHaveAccessibleName(abxName);
      for (const r of ['hearing', 'quality', 'science'] as const) await expect(page.locator(`.nav-more a[href="${pathFor(r, locale)}"]`)).toBeVisible();
      for (const a of await links.all()) { const b = (await a.boundingBox())!; expect(b.height).toBeGreaterThanOrEqual(44); }
      expect((await new AxeBuilder({ page }).include('.site-header').analyze()).violations).toEqual([]);
      // N22: keyboard order follows the visual order (toggle, then the menu below it) and stays in the overlay
      await toggle.focus();
      await page.keyboard.press('Tab');
      await expect(links.first()).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(toggle).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(links.last()).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(toggle).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('#primary-nav')).toBeHidden();
      await expect(toggle).toBeFocused();
    });
  }
  test('opening Settings from the open menu closes the menu and Tab stays inside the dialog (review #8)', async ({ page }) => {
    await page.goto(pathFor('home', 'en'));
    const toggle = page.locator('[data-menu-toggle]');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await page.locator('[data-settings-open]').click();
    const dlg = page.locator('dialog[data-settings]');
    await expect(dlg).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#primary-nav')).toBeHidden();
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('dialog[data-settings]')), `Tab ${i + 1} stays in the dialog`).toBe(true);
    }
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('dialog[data-settings]'))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
  });
});

test.describe('room-to-room wayfinding', () => {
  test('en: room n of 12 with previous and next doors, end-of-room door, ABX after the last room', async ({ page }) => {
    await page.goto(pathFor('exhibit.waves', 'en'));
    const where = page.getByRole('navigation', { name: 'Rooms of the museum' });
    await expect(where).toContainText('Room 1 of 12');
    await expect(where.locator('a[rel="prev"]')).toHaveCount(0);
    await where.getByRole('link', { name: 'Next room: Fourier Factory' }).click();
    await expect(page).toHaveURL(/\/en\/museum\/fourier$/);
    await expect(where).toContainText('Room 2 of 12');
    await expect(where.locator('.roomnav__dots i')).toHaveCount(EXHIBIT_ORDER.length);
    await expect(where.locator('.roomnav__dots i.is-here')).toHaveCount(1);
    const end = page.getByRole('navigation', { name: 'Continue the visit' });
    await expect(end.locator('.nextroom__door')).toHaveAttribute('href', '/en/museum/frequency-universe');
    await expect(end.getByRole('link', { name: 'Previous room: Wave Room' })).toHaveAttribute('href', '/en/museum/waves');
    await page.goto(pathFor('exhibit.hardware', 'en'));
    await expect(where).toContainText('Room 12 of 12');
    await expect(where.getByRole('link', { name: 'Take the blind ABX test' })).toHaveAttribute('href', '/en/challenges/abx');
    await expect(end.locator('.nextroom__door')).toHaveAttribute('href', '/en/challenges/abx');
  });
  test('es phone: the wayfinder fits and keeps 44 px doors', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(pathFor('exhibit.loudness', 'es'));
    const where = page.getByRole('navigation', { name: 'Salas del museo' });
    await expect(where).toContainText('Sala 8 de 12');
    for (const d of await where.locator('.roomnav__door:not(.is-off)').all()) { const b = (await d.boundingBox())!; expect(b.width).toBeGreaterThanOrEqual(44); expect(b.x + b.width).toBeLessThanOrEqual(390); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  });
  test('pages outside the rooms have no wayfinder', async ({ page }) => {
    for (const id of ['home', 'museum', 'challenge.abx', 'lab'] as const) {
      await page.goto(pathFor(id, 'en'));
      await expect(page.locator('.roomnav, .nextroom')).toHaveCount(0);
    }
  });
});

test('home funnels to three doors with ABX first, and still reaches every room in one click', async ({ page }) => {
  for (const locale of LOCALES) {
    await page.goto(pathFor('home', locale));
    const doors = page.locator('.start__doors > li');
    await expect(doors).toHaveCount(3);
    await expect(doors.first().locator('a')).toHaveAttribute('href', pathFor('challenge.abx', locale));
    const rooms = await page.locator('.roomstrip__list a').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
    expect(rooms).toEqual(EXHIBIT_ORDER.map((id) => pathFor(id, locale)));
    expect((await new AxeBuilder({ page }).include('.start').include('.roomstrip').analyze()).violations).toEqual([]);
  }
});
