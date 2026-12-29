import { test, expect, type Page } from '@playwright/test';
import { translate, pathFor } from '../../src/lib/i18n';
import { TEACHERS } from '../../src/content/teachers';

const LOCALES = ['en', 'es'] as const;
const ready = (page: Page) => page.waitForFunction(() => !document.querySelector('main astro-island[ssr][client="load"]'));

/** Holds window.print and the state of the page at that moment. */
async function open(page: Page, l: 'en' | 'es') {
  await page.addInitScript(() => { (window as any).__printed = 0; window.print = () => { (window as any).__printed++; }; });
  await page.goto(pathFor('teachers', l));
}

for (const l of LOCALES) {
  test(`${l}: teachers page is linked, and each print button gives one sheet`, async ({ page }) => {
    await page.goto(pathFor('museum', l));
    await page.getByRole('link', { name: translate(l, 'wayfind.teachersGo') }).click();
    await expect(page).toHaveURL(new RegExp(`${pathFor('teachers', l)}$`));
    await open(page, l);
    const T = TEACHERS[l];
    const answer = page.locator('#waves').getByText(T.lessons[0].questions[1].a);
    await expect(answer).toBeHidden();
    await expect(page.locator('.sheet').first()).toBeHidden();

    for (const lesson of T.lessons) {
      const article = page.locator(`#${lesson.id}`);
      await article.getByRole('button', { name: T.printStudent }).click();
      await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
      await expect(page.locator('.sheet:visible')).toHaveCount(1);
      const sheet = article.locator('.sheet');
      for (const q of lesson.questions) {
        await expect(sheet.getByText(q.q)).toBeVisible();
        await expect(article.getByText(q.a, { exact: true })).toBeHidden();
      }
      await expect(article.locator('.answers')).toBeHidden();
      await expect(sheet.locator('.lfig__mark, .lfig__fill')).toHaveCount(0);
      await expect(page.locator('.site-header, .site-footer').first()).toBeHidden();
      expect(await page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.body).color])).toEqual(['rgb(255, 255, 255)', 'rgb(0, 0, 0)']);

      await page.emulateMedia({ media: 'screen' });
      await article.getByRole('button', { name: T.printTeacher }).click();
      await page.evaluate(() => dispatchEvent(new Event('beforeprint')));
      await page.emulateMedia({ media: 'print' });
      await expect(page.locator('.lesson:visible')).toHaveCount(1);
      await expect(page.locator('.sheet:visible')).toHaveCount(0);
      for (const q of lesson.questions) await expect(article.getByText(q.a, { exact: true })).toBeVisible();
      await expect(article.getByRole('button').first()).toBeHidden();
      await page.evaluate(() => dispatchEvent(new Event('afterprint')));
      await page.emulateMedia({ media: 'screen' });
      await expect(article.locator('details[open]')).toHaveCount(0);
    }
    expect(await page.evaluate(() => (window as any).__printed)).toBe(6);
    // The browser's own Print, after any other key: teacher sheets of all lessons.
    await page.keyboard.press('Shift');
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.lesson:visible')).toHaveCount(3);
  });

  test(`${l}: the wave lesson's steps give what it says`, async ({ page }) => {
    const t = (k: string) => translate(l, k);
    await page.goto(pathFor('teachers', l));
    await page.locator('#waves .lesson__go a').click();
    await ready(page);
    const press = (k: string) => page.getByRole('button', { name: t(k), exact: true }).first().click();
    await press('engRoomsA.wYes');
    await press('engRoomsA.wPlay');
    await press('engRoomsA.wQuietBtn');
    await expect(page.locator('.if__found')).toHaveText(t('engRoomsA.wQuietFound'), { timeout: 10_000 });
    await expect(page.locator('.if .readouts')).toContainText(l === 'es' ? '0,50 m' : '0.50 m');
    await expect(page.locator('.if .readouts')).toContainText(t('field.destructive'));
    await press('field.level');
    await page.locator('.if input[type=range]').fill('686');
    await expect(page.locator('.if .readouts')).toContainText(t('field.constructive'));
    await press('waves.presetBeats');
    await press('waves.listenSum');
    await page.locator('.wr__tone--b input').first().fill('442');
    await expect(page.locator('.wr .readouts')).toContainText(l === 'es' ? '2,0 Hz' : '2.0 Hz');
    await press('waves.presetCancel');
    await expect(page.locator('.wr .readouts')).toContainText(l === 'es' ? '0,000' : '0.000');
  });

  test(`${l}: the square wave recipe on the sheet is accepted by the room`, async ({ page }) => {
    const t = (k: string, p?: Record<string, string | number>) => translate(l, k, p);
    await page.goto(pathFor('exhibit.fourier', l));
    await ready(page);
    const press = (k: string) => page.getByRole('button', { name: t(k), exact: true }).first().click();
    await press('engRoomsA.fEdit');
    await press('engRoomsA.fUndo');
    for (const s of ['triangle', 'sawtooth', 'square']) await press(`fourier.shapes.${s}`);
    await press('depth.understand');
    await press('common.reset');
    await press('fourier.shapes.sine');
    const rows = TEACHERS[l].lessons.find((x) => x.id === 'fourier')!.table.rows;
    for (const [n, , a] of rows) {
      const value = a.replace('?', '');
      await page.getByRole('slider', { name: t('fourier.harmonicAmp', { n }), exact: true }).fill(value.replace(',', '.'));
      await page.getByRole('slider', { name: t('fourier.harmonicAmp', { n }), exact: true }).focus();
      await expect(page.locator('.ff__readout')).toContainText(value);
    }
    await expect(page.locator('.ff .stamp')).toContainText(t('fourier.built', { shape: '|' }).split('|')[0].trim());
  });

  test(`${l}: the sampling table matches the room`, async ({ page }) => {
    const t = (k: string) => translate(l, k);
    await page.goto(pathFor('exhibit.microscope', l));
    await ready(page);
    const press = (k: string) => page.getByRole('button', { name: t(k), exact: true }).first().click();
    await press('engRoomsA.mYes');
    await press('engRoomsA.mPlay');
    await press('engRoomsA.mDemo');
    const alias = page.locator('.mic__alias'), tone = page.getByRole('slider', { name: t('microscope.signalF') });
    const rows = TEACHERS[l].lessons.find((x) => x.id === 'microscope')!.table.rows;
    for (const [played, heard] of rows) {
      await tone.fill(played.replace(/\D/g, ''));
      await expect(alias).toContainText(heard.replace('?', ''));
    }
    await tone.fill('5000');
    await page.getByRole('button', { name: '16 kHz' }).click();
    await expect(alias).toContainText(l === 'es' ? '5000 Hz' : '5,000 Hz');
    await page.getByRole('button', { name: '48 kHz' }).click();
    await tone.fill('440');
    await page.getByRole('slider', { name: t('microscope.bits') }).fill('3');
    await expect(alias).toContainText('440 Hz');
  });
}

test('teachers page: nothing overflows on small screens, and it works from the keyboard', async ({ page }) => {
  for (const [width, height] of [[320, 640], [844, 390]]) {
    await page.setViewportSize({ width, height });
    for (const l of LOCALES) {
      await page.goto(pathFor('teachers', l));
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    }
  }
  const first = page.locator('.answers summary').first();
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.answers details').first()).toHaveAttribute('open', '');
});
