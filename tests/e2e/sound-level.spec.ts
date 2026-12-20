import { expect, test } from '@playwright/test';

test('header sound level is keyboard operable and shares the Settings preference', async ({ page }) => {
  await page.goto('/en');
  const trigger = page.getByRole('button', { name: 'Sound level', exact: true });
  const slider = page.getByRole('slider', { name: 'Sound level' });
  const stored = () => page.evaluate(() => localStorage.getItem('labsound.volumeDb'));
  await trigger.press('Enter');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(slider).toBeFocused();
  await expect(slider).toHaveValue('-18');
  await slider.press('ArrowLeft');
  await expect.poll(stored).toBe('-19');
  await slider.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(slider).toBeHidden();

  await page.locator('[data-settings-open]').click();
  const settings = page.locator('[data-settings-vol]');
  await expect(settings).toHaveValue('-19');
  await settings.press('ArrowLeft');
  await settings.press('Escape');

  await trigger.click();
  await expect(slider).toHaveValue('-20');
  const mute = page.getByRole('button', { name: 'Mute', exact: true });
  await mute.click();
  // The button names the action it will do next, so it reads "Unmute" while muted (fixPlay).
  const unmute = page.getByRole('button', { name: 'Unmute', exact: true });
  await expect(unmute).toBeVisible();
  await expect(page.locator('[data-sound-readout]')).toHaveText('Muted');
  await expect.poll(stored).toBe('-60');
  await unmute.click();
  await expect(page.getByRole('button', { name: 'Mute', exact: true })).toBeVisible();
  await expect.poll(stored).toBe('-20');

  await page.reload();
  await trigger.click();
  await expect(slider).toHaveValue('-20');
});

test('muting the running synth bus reaches silence and restoring the level resumes sound', async ({ page }) => {
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (this: AudioNode, target: AudioNode | AudioParam, output?: number, input?: number) {
      if (this instanceof GainNode && target instanceof AudioDestinationNode) {
        const gain = this.gain;
        Object.defineProperty(window, 'synthBusGain', { get: () => gain.value });
      }
      return Reflect.apply(connect, this, target instanceof AudioNode ? [target, output, input] : [target, output]);
    } as typeof AudioNode.prototype.connect;
  });
  await page.goto('/en');
  const wavePlay = page.locator('.hero-inst').getByRole('button', { name: 'Listen to this wave', exact: true });
  await wavePlay.click();
  const gain = () => page.evaluate(() => (window as unknown as { synthBusGain: number }).synthBusGain);
  await expect.poll(gain).toBeGreaterThan(.99);

  await page.getByRole('button', { name: 'Sound level', exact: true }).click();
  const mute = page.getByRole('button', { name: 'Mute', exact: true });
  await mute.click();
  await expect.poll(gain).toBeLessThan(.0001);
  await expect(page.locator('[data-stop-all]')).toBeVisible();
  await page.getByRole('button', { name: 'Unmute', exact: true }).click();
  await expect.poll(gain).toBeGreaterThan(.99);
  await page.locator('[data-stop-all]').click();
  await expect(page.locator('[data-stop-all]')).toBeHidden();
});
