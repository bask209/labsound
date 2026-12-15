import { test, expect } from '@playwright/test';

// Count audio nodes created by the page, so a drag can be shown to glide one live voice instead of swapping buffers.
const countNodes = () => {
  const w = window as any; w.__nodes = { buf: 0, osc: 0 };
  const cb = AudioContext.prototype.createBufferSource;
  AudioContext.prototype.createBufferSource = function (this: AudioContext) { w.__nodes.buf++; return cb.call(this); };
  const co = AudioContext.prototype.createOscillator;
  AudioContext.prototype.createOscillator = function (this: AudioContext) { w.__nodes.osc++; return co.call(this); };
};

test.describe('homepage hero instruments', () => {
  test('sound pad: dragging glides one phase-continuous voice and names the note', async ({ page }) => {
    await page.addInitScript(countNodes);
    await page.goto('/en');
    const pad = page.getByRole('application', { name: /Sound pad/ });
    await pad.scrollIntoViewIfNeeded();
    const box = (await pad.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.7);
    await page.mouse.down();
    await expect(pad).toHaveAttribute('aria-label', /Playing\./, { timeout: 15_000 });
    await expect(pad).toHaveClass(/is-dragging/);
    const before = await page.evaluate(() => ({ ...(window as any).__nodes }));
    for (let i = 1; i <= 20; i++) await page.mouse.move(box.x + box.width * (0.2 + i * 0.03), box.y + box.height * (0.7 - i * 0.02), { steps: 2 });
    const after = await page.evaluate(() => ({ ...(window as any).__nodes }));
    expect(after.buf - before.buf).toBe(0); // no buffer swaps (each one used to restart the waveform at phase 0)
    expect(after.osc - before.osc).toBe(0); // the same oscillators glide
    await expect(page.locator('.pad__read')).toHaveText(/^\d+ Hz (·|≈) [A-G]♯?\d( [+−]\d+ cents?)? · \d+ harmonics$/);
    await page.mouse.up();
    await expect(pad).not.toHaveAttribute('aria-label', /Playing\./);
    await expect(pad).not.toHaveClass(/is-dragging/);
  });

  test('sound pad: arrow keys step by semitones and the readout names exact notes', async ({ page }) => {
    await page.goto('/en');
    const pad = page.getByRole('application', { name: /Sound pad/ });
    await pad.focus();
    await expect(page.locator('.pad__read')).toContainText('185 Hz · F♯3');
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    await expect(page.locator('.pad__read')).toContainText('220 Hz · A3');
    await page.keyboard.press('Shift+ArrowRight'); // 10 cents up
    await expect(page.locator('.pad__read')).toContainText('221 Hz ≈ A3 +10 cents');
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('.pad__read')).toContainText('4 harmonics');
  });

  test('sound pad: snap to notes settles a slow drag onto a whole note', async ({ page }) => {
    await page.goto('/en');
    const snap = page.getByRole('button', { name: 'Snap to notes' });
    await snap.click();
    await expect(snap).toHaveAttribute('aria-pressed', 'true');
    const pad = page.getByRole('application', { name: /Sound pad/ });
    await pad.scrollIntoViewIfNeeded();
    const box = (await pad.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.503, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.507, box.y + box.height * 0.5, { steps: 4 }); // ≈ +25 cents above D♯4 without snapping
    await expect(page.locator('.pad__read')).toContainText('Hz');
    await page.waitForTimeout(250);
    await expect(page.locator('.pad__read')).toHaveText(/^311 Hz · D♯4 · /);
    await page.mouse.up();
  });

  test('hero wave: dragging across the skyline sets the harmonic count; the fundamental is named', async ({ page }) => {
    await page.goto('/en');
    const fig = page.locator('.hero-inst');
    await expect(fig.locator('.hero-inst__fund')).toHaveText('Fundamental 110 Hz · A2');
    const cv = fig.locator('canvas');
    await cv.scrollIntoViewIfNeeded();
    const b = (await cv.boundingBox())!;
    await page.mouse.move(b.x + 2, b.y + b.height * 0.85);
    await page.mouse.down();
    await expect(fig.locator('.hero-inst__count')).toHaveText('1');
    await page.mouse.move(b.x + b.width - 2, b.y + b.height * 0.85, { steps: 8 });
    await expect(fig.locator('.hero-inst__count')).toHaveText('25');
    await page.mouse.up();
    await expect(page.locator('#hero-h')).toHaveValue('49');
  });

  test('Spanish uses solfège names', async ({ page }) => {
    await page.goto('/es');
    await expect(page.locator('.hero-inst__fund')).toHaveText('Fundamental 110 Hz · La2');
    await expect(page.locator('.pad__read')).toContainText('185 Hz · Fa♯3');
  });
});
