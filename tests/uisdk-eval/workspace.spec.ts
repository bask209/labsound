import { expect, test } from '@playwright/test';

for (const variant of ['d', 'b', 'c']) {
  test(`${variant} splitters expose values, move both edges and restore the layout`, async ({ page }) => {
    await page.goto(`/dev/uisdk/${variant}/load`);
    await expect(page.locator('astro-island')).not.toHaveAttribute('ssr');
    const left = page.getByRole('separator', { name: 'Library files' });
    const right = page.getByRole('separator', { name: 'Inspector' });
    await expect(left).toHaveAttribute('aria-controls', 'pane-left');
    await expect(left).toHaveAttribute('aria-orientation', 'vertical');
    await left.press('Home');
    await expect(left).toHaveAttribute('aria-valuenow', '144');
    await left.press('ArrowRight');
    await left.press('Shift+ArrowRight');
    await expect(left).toHaveAttribute('aria-valuenow', '161');
    await right.press('End');
    await right.press('ArrowRight');
    await expect(right).toHaveAttribute('aria-valuenow', '279');

    const start = (await left.boundingBox())!;
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(start.x + start.width / 2 + 41, start.y + start.height / 2, { steps: 5 });
    await expect(left).toHaveAttribute('aria-valuenow', '202');
    await page.mouse.up();
    await page.reload();
    await expect(left).toHaveAttribute('aria-valuenow', '202');
    await expect(right).toHaveAttribute('aria-valuenow', '279');
    expect(await page.locator('#pane-left').evaluate((el) => getComputedStyle(el).width)).toBe('202px');
  });
}
