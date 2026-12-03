import { expect, test } from '@playwright/test';

type Bridge = {
  snapshot(): unknown;
  query(query: { within: string; text?: string }): Promise<unknown>;
  act(request: { steps: { ref: string; action: string; args: string[] }[] }): Promise<{ ok: boolean }>;
  webMcpAvailable: boolean;
};

declare global {
  interface Window { labsoundUisdkAgent?: Bridge }
}

test('requires dev mode plus explicit opt-in, then drives only public pickers', async ({ page }) => {
  await page.goto('/dev/uisdk/b/load');
  await expect(page.getByRole('combobox', { name: 'Library sample' })).toBeVisible();
  expect(await page.evaluate(() => window.labsoundUisdkAgent)).toBeUndefined();
  await page.goto('/dev/uisdk/b/load?uisdk-agent=1');
  await expect(page.getByRole('combobox', { name: 'Library sample' })).toBeVisible();
  if (process.env.UISDK_PREVIEW === '1') {
    expect(await page.evaluate(() => window.labsoundUisdkAgent)).toBeUndefined();
    await expect(page.getByRole('region', { name: 'Synthetic agent test data' })).toHaveCount(0);
    return;
  }
  await expect.poll(() => page.evaluate(() => JSON.stringify(window.labsoundUisdkAgent?.snapshot()) ?? ''))
    .toContain('Playback device (mock)');
  await expect(page.getByRole('textbox', { name: 'Mock private file name' })).toHaveValue('mock-private-take-384.flac');
  await expect(page.getByRole('textbox', { name: 'Mock hidden ABX assignment' })).toHaveValue('mock-abx-assignment-B-791');

  const results = await page.evaluate(async () => {
    const bridge = window.labsoundUisdkAgent!;
    const act = (ref: string, value: string) => bridge.act({ steps: [{ ref, action: 'setValue', args: [value] }] });
    return {
      snapshot: bridge.snapshot(),
      options: await bridge.query({ within: 'Playback device (mock)', text: 'USB' }),
      private: await bridge.query({ within: 'Mock private file name' }),
      hidden: await bridge.query({ within: 'Mock hidden ABX assignment' }),
      privateWrite: await act('Mock private file name', 'blocked'),
      hiddenWrite: await act('Mock hidden ABX assignment', 'blocked'),
      pick: await act('Playback device (mock)', 'USB headphones'),
      webMcpAvailable: bridge.webMcpAvailable,
    };
  });
  const snapshot = JSON.stringify(results.snapshot);
  expect(snapshot).toContain('Playback device (mock)');
  expect(snapshot).toContain('Mock private file name');
  expect(snapshot).toContain('[redacted]');
  expect(snapshot).not.toContain('Mock hidden ABX assignment');
  expect(results.hidden).toHaveProperty('error');
  expect(JSON.stringify(results)).not.toMatch(/mock-private-take-384|mock-abx-assignment-B-791/);
  expect(JSON.stringify(results.options)).toContain('USB headphones');
  expect(results.privateWrite.ok).toBe(false);
  expect(results.hiddenWrite.ok).toBe(false);
  expect(results.pick.ok).toBe(true);
  await expect(page.locator('[data-device]')).toHaveAttribute('data-device', 'usb');
  test.info().annotations.push({ type: 'WebMCP registerTool', description: String(results.webMcpAvailable) });
});
