import { expect, test } from '@playwright/test';

for (const variant of ['d', 'b', 'c']) {
  test(`${variant} picks from the manifest and the mock playback devices`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`/dev/uisdk/${variant}/load`);
    const sample = page.getByRole('combobox', { name: 'Library sample' });
    const codec = page.getByRole('combobox', { name: 'Codec' });
    const device = page.getByRole('combobox', { name: 'Playback device (mock)' });
    await expect(sample).toBeVisible();

    if (variant === 'd') {
      await expect(sample).toHaveValue('piano-nocturne');
      await codec.selectOption('mp3-128');
      await device.press('u');
      await expect(device).toHaveValue('usb');
      await expect(device).toBeFocused();
      await device.press('Escape');
      await expect(device).toBeFocused();
      await sample.selectOption('brushed-cymbals');
      await expect(codec).toHaveValue('flac');
    } else {
      await expect(sample).toContainText('Piano attacks');
      await codec.press('m');
      await expect(codec).toContainText('MP3 128');
      await device.press('Space');
      const popup = page.getByRole('listbox');
      await expect(popup).toBeVisible();
      await page.keyboard.press('End');
      const last = page.getByRole('option', { name: 'Studio monitors' }).or(page.getByRole('option', { name: 'USB headphones' }));
      await expect(last.first()).toBeVisible();
      const focus = await page.evaluate(() => {
        const el = document.activeElement;
        return el?.getAttribute('role') === 'option' || Boolean(el?.getAttribute('aria-activedescendant'));
      });
      expect(focus).toBe(true);
      await page.keyboard.press('Escape');
      await expect(popup).toBeHidden();
      await expect(device).toBeFocused();
      await device.press('Space');
      await page.keyboard.press('u');
      await page.keyboard.press('Enter');
      await expect(device).toBeFocused();
      await expect(device).toContainText('USB headphones');
      await sample.press('Space');
      await page.getByRole('option', { name: 'Bright percussion, transients and pre-echo' }).click();
      await expect(codec).toContainText('FLAC');
      await device.press('Space');
      await expect(popup).toBeVisible();
      await page.getByRole('heading', { name: 'Inspector' }).click();
      await expect(popup).toBeHidden();
    }
    await expect(page.locator('[data-device]')).toHaveAttribute('data-device', 'usb');
    expect(errors).toEqual([]);
  });
}
