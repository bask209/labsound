// Persona walkthroughs with real interactions on a target origin. Usage: node scripts/review-interact.mjs <base> <outDir>
import { chromium } from '@playwright/test';
const [base, out] = process.argv.slice(2);
const log = [];
const note = (s) => { log.push(s); console.log(s); };
const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
async function ctx(opts = {}) { return b.newContext({ viewport: { width: 1366, height: 860 }, ...opts }); }
const shot = (p, n) => p.screenshot({ path: `${out}/${n}.png` });

// 1. Beginner, desktop: first 10 seconds on the homepage, then interact with hero
{ const c = await ctx(); const p = await c.newPage(); const t0 = Date.now();
  await p.goto(base + '/en', { waitUntil: 'load' }); note(`home load ${Date.now() - t0} ms`);
  await shot(p, '01-home-first-view');
  const s = p.locator('#hero-h'); await s.focus(); for (let i = 0; i < 8; i++) await p.keyboard.press('ArrowRight'); await p.waitForTimeout(500);
  await shot(p, '02-home-hero-more-harmonics');
  await p.getByRole('button', { name: /Listen to this wave/ }).click(); await p.waitForTimeout(600);
  note(`hero playing: stop-all visible = ${await p.locator('[data-stop-all]').isVisible()}`);
  await shot(p, '03-home-hero-playing'); await p.keyboard.press('Escape'); await c.close(); }

// 2. Teen / mobile: museum index → lossy room → play A/B
{ const c = await ctx({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); const p = await c.newPage();
  await p.goto(base + '/en'); await p.click('[data-menu-toggle]'); await p.waitForTimeout(300); await shot(p, '10-mobile-menu');
  await p.getByRole('link', { name: /Museum/ }).first().click(); await p.waitForLoadState('load'); await shot(p, '11-mobile-museum');
  await p.goto(base + '/en/museum/lossy'); await p.locator('.room-body').scrollIntoViewIfNeeded();
  await p.waitForSelector('.lc__deck', { timeout: 45000 }).catch(() => note('lossy deck did not appear'));
  await shot(p, '12-mobile-lossy-loaded');
  await p.locator('.lc__play').click().catch(() => {}); await p.waitForTimeout(800);
  await p.getByRole('radio', { name: /Hear the encoded/ }).click().catch(() => note('no B radio')); await p.waitForTimeout(400);
  await shot(p, '13-mobile-lossy-playing-B'); await c.close(); }

// 3. Keyboard-only: tab through the homepage, record focus path and visibility of focus ring
{ const c = await ctx(); const p = await c.newPage(); await p.goto(base + '/en');
  const path = [];
  for (let i = 0; i < 25; i++) { await p.keyboard.press('Tab'); path.push(await p.evaluate(() => { const e = document.activeElement; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return `${e.tagName}:${(e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 30)}|outline=${cs.outlineStyle}/${cs.outlineWidth}|inView=${r.top >= 0 && r.bottom <= innerHeight}`; })); }
  note('keyboard path (home):\n  ' + path.join('\n  '));
  await c.close(); }

// 4. Reduced motion + dark: Fourier room, phasors should be static
{ const c = await ctx({ reducedMotion: 'reduce', colorScheme: 'dark' }); const p = await c.newPage(); await p.goto(base + '/es/museo/fourier');
  await p.waitForTimeout(1200); await shot(p, '20-fourier-reduced-motion-dark-es');
  await p.locator('.ff__mixer').scrollIntoViewIfNeeded(); await p.getByRole('button', { name: 'Diente de sierra' }).click(); await p.waitForTimeout(500);
  await shot(p, '21-fourier-sawtooth-es'); await c.close(); }

// 5. Engineer: Frequency Universe, switch to 3D (WebGPU or fallback), investigate mode
{ const c = await ctx(); const p = await c.newPage(); await p.goto(base + '/en/museum/frequency-universe');
  await p.getByRole('button', { name: 'Investigate' }).click();
  await p.locator('.fu').scrollIntoViewIfNeeded(); await p.waitForTimeout(2500); await shot(p, '30-frequency-investigate');
  await p.getByRole('button', { name: '3D landscape' }).click().catch(() => note('no 3D button'));
  await p.waitForTimeout(3500); const cap = await p.locator('.spectro__caption').innerText().catch(() => '');
  note('3D caption: ' + cap.replace(/\n/g, ' / ').slice(0, 300)); await shot(p, '31-frequency-3d'); await c.close(); }

// 6. Audiophile: Audio Quality Center → check path → formats
{ const c = await ctx(); const p = await c.newPage(); await p.goto(base + '/en/audio-quality');
  await p.getByRole('button', { name: 'Check my audio path' }).click(); await p.waitForTimeout(1200);
  await p.getByRole('button', { name: 'Test lossy formats in this browser' }).click(); await p.waitForTimeout(4000);
  await shot(p, '40-quality-center'); note('quality table: ' + (await p.locator('.qc__table').innerText()).replace(/\n/g, ' | ').slice(0, 600)); await c.close(); }

// 7. Spanish-only visitor: entry page, then Lab with a file
{ const c = await ctx({ locale: 'es-MX' }); const p = await c.newPage(); await p.goto(base + '/'); await shot(p, '50-root-es-locale');
  await p.goto(base + '/es/laboratorio'); await p.getByRole('button', { name: /Usar una grabación de muestra/ }).click();
  await p.waitForTimeout(5000); await p.evaluate(() => window.scrollTo(0, 600)); await shot(p, '51-lab-es-sample'); await c.close(); }
await b.close();
import('node:fs').then((fs) => fs.writeFileSync(`${out}/interactions.log`, log.join('\n')));
