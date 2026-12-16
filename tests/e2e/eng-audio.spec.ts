import { expect, test } from '@playwright/test';

test.describe('first sound on touch', () => {
  test.use({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    launchOptions: { args: ['--autoplay-policy=user-gesture-required'] },
  });

  test('a fresh touch retries resume on release and plays only a preview', async ({ page }) => {
    await page.addInitScript(() => {
      const resume = AudioContext.prototype.resume;
      const start = OscillatorNode.prototype.start;
      const trace = { attempts: [] as boolean[], starts: 0, ends: 0 };
      Object.assign(window, { audioTrace: trace });
      AudioContext.prototype.resume = function () {
        const activated = navigator.userActivation.isActive;
        trace.attempts.push(activated);
        // Reproduce a pre-activation resume that stays pending.
        return activated ? resume.call(this) : new Promise<void>(() => {});
      };
      OscillatorNode.prototype.start = function (when) {
        trace.starts++;
        this.addEventListener('ended', () => trace.ends++);
        start.call(this, when);
      };
    });
    await page.goto('/en');
    const pad = page.getByRole('application', { name: /Sound pad/ });
    await expect(pad).toBeInViewport();
    const box = (await pad.boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [
      { x: box.x + box.width * .4, y: box.y + box.height * .45 },
    ] });
    await expect(pad).toHaveClass(/is-dragging/);
    await expect(pad).not.toHaveAttribute('aria-label', /Playing\./);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    const trace = () => page.evaluate(() => (window as unknown as {
      audioTrace: { attempts: boolean[]; starts: number; ends: number };
    }).audioTrace);
    await expect.poll(async () => (await trace()).ends).toBe(24);
    const result = await trace();
    expect(result.attempts[0]).toBe(false);
    expect(result.attempts.slice(1)).toContain(true);
    expect(result.starts).toBe(24);
    await expect(pad).not.toHaveAttribute('aria-label', /Playing\./);
  });

  test('blocked playback offers a localized button that retries from its own gesture', async ({ page }) => {
    await page.addInitScript(() => {
      const resume = AudioContext.prototype.resume;
      const NativeContext = AudioContext;
      window.AudioContext = class extends NativeContext {
        override get state(): AudioContextState {
          return unlocked ? super.state : 'suspended';
        }
      };
      let unlocked = false;
      document.addEventListener('click', (event) => {
        if (event.isTrusted && event.target instanceof Element && event.target.closest('.pad__enable')) unlocked = true;
      }, true);
      AudioContext.prototype.resume = function () {
        return unlocked ? resume.call(this) : new Promise<void>(() => {});
      };
    });
    await page.goto('/es');
    await page.locator('.pad__surface').tap();
    const enable = page.getByRole('button', { name: 'Toca para activar el sonido' });
    await expect(enable).toBeVisible();
    await enable.tap();
    await expect(enable).toHaveCount(0);
    await expect(page.locator('.pad__steps .is-done')).toHaveCount(1);
  });
});
