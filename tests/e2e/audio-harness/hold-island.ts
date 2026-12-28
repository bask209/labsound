import type { Page } from '@playwright/test';

/** Hold the component module so the visitor can interact with its server-rendered HTML. */
export async function holdIsland(page: Page, name: string) {
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(`**/${name}.*.js`, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}
