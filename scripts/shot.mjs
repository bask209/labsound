// Usage: node scripts/shot.mjs <outDir> <url>[,<url>...] [widths=390,768,1366,1920] [theme=light|dark]
import { chromium } from '@playwright/test';
const [outDir, urls, widthsArg = '390,1366', theme = 'light'] = process.argv.slice(2);
const widths = widthsArg.split(',').map(Number);
const browser = await chromium.launch();
for (const url of urls.split(',')) {
  for (const w of widths) {
    const page = await browser.newPage({ viewport: { width: w, height: w < 500 ? 844 : w < 1000 ? 1024 : w < 1500 ? 860 : 1080 }, colorScheme: theme });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'networkidle' });
    // scroll through so client:visible islands hydrate, then return to top
    await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } window.scrollTo(0, 0); });
    await page.waitForTimeout(Number(process.env.SHOT_WAIT ?? 900));
    const name = url.replace(/^https?:\/\/[^/]+/, '').replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'root';
    const file = `${outDir}/${name}_${w}_${theme}.png`;
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await page.screenshot({ path: file, fullPage: true });
    console.log(file, overflow > 0 ? `HORIZONTAL_OVERFLOW=${overflow}px` : 'no-overflow', errors.length ? 'ERRORS: ' + errors.join(' | ') : '');
    await page.close();
  }
}
await browser.close();
