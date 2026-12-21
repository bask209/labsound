// Post-deploy check that LabSound runs NO analytics anywhere (ADR-010, superseding ADR-006/007).
// Usage: node scripts/check-analytics.mjs [https://labsound.org]
// Loads public and private pages, each in a fresh browser context, and requires on every page:
//  - the expected HTTP status and final address (a page that silently became the 404 page fails);
//  - exactly one CSP meta whose script policy holds only 'self', 'wasm-unsafe-eval' and script hashes;
//  - no analytics script delivered or executed, and no report to /cdn-cgi/rum or cloudflareinsights.com,
//    including after navigating away (when a running beacon sends its final report);
//  - no request to any other host, except a beacon request the browser starts and CSP then refuses
//    (Chromium creates the request before refusing it);
//  - crossOriginIsolated stays true.
// On the Lab it also analyzes a synthetic private WAV, which must complete, and requires that nothing leaves meanwhile.
// It reports separately whether Cloudflare's edge still INJECTS the beacon tag (Web Analytics still enabled in the
// dashboard). That is not a privacy failure, because CSP refuses the tag, but the owner should know the switch is pending.
// Run it from outside the EEA/GB/CH: Cloudflare's Free RUM default injects nothing there, which would hide injection.
import { chromium } from '@playwright/test';

const base = process.argv[2]?.startsWith('http') ? process.argv[2] : 'https://labsound.org';
const origin = new URL(base).origin;
const BEACON = 'https://static.cloudflareinsights.com/beacon.min.js/';
const OK_TOKEN = /^('self'|'wasm-unsafe-eval'|'sha(256|384|512)-[A-Za-z0-9+/=]+')$/;
const MARK = 'zq-private-recording-7731';
// [path, expected status, expected final path]. '/' redirects in the browser to /en (or /es for a saved Spanish choice).
const PAGES = [['/', 200, '/en'], ['/en', 200], ['/es', 200], ['/en/museum', 200], ['/en/museum/fourier', 200], ['/es/museo/con-perdida', 200],
  ['/en/challenges', 200], ['/en/challenges/sound-of-the-day', 200], ['/en/guides/flac-vs-mp3', 200], ['/en/glossary', 200], ['/en/privacy', 200],
  ['/en/lab', 200], ['/en/challenges/abx', 200], ['/en/my-results', 200], ['/en/no-such-page', 404]];

// Synthetic private file: 1 s stereo 997 Hz WAV.
const sr = 48000, n = sr; const wav = Buffer.alloc(44 + n * 4);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 4, 4); wav.write('WAVE', 8); wav.write('fmt ', 12); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22);
wav.writeUInt32LE(sr, 24); wav.writeUInt32LE(sr * 4, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 4, 40);
for (let i = 0; i < n; i++) { const v = Math.round(Math.sin(2 * Math.PI * 997 * i / sr) * 8000); wav.writeInt16LE(v, 44 + i * 4); wav.writeInt16LE(v, 46 + i * 4); }

const b = await chromium.launch();
const problems = [], injected = [];
for (const [path, status, finalPath = path] of PAGES) {
  const ctx = await b.newContext(); const p = await ctx.newPage();
  const delivered = [], refused = [];
  p.on('request', (r) => {
    const u = new URL(r.url()); if (u.protocol === 'data:' || u.protocol === 'blob:') return;
    if (u.pathname.startsWith('/cdn-cgi/rum') || (u.host.endsWith('cloudflareinsights.com') && r.method() !== 'GET')) problems.push(`${path}: analytics report ${r.method()} ${r.url()}`);
    else if (u.origin !== origin && !r.url().startsWith(BEACON)) problems.push(`${path}: external request ${r.url()}`);
    else if (r.url().includes(MARK)) problems.push(`${path}: private file name in a request ${r.url()}`);
  });
  p.on('response', (r) => { if (r.url().includes('cloudflareinsights.com') && r.status() < 400) delivered.push(r.url()); });
  await p.exposeFunction('__refused', (u) => { refused.push(u); });
  await p.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => window.__refused(e.blockedURI)));
  // Capture the served HTML before any client redirect can discard it (the edge injects into this response).
  let html = '';
  await p.route(origin + path, async (route) => { const r = await route.fetch(); html = await r.text(); await route.fulfill({ response: r, body: html }); });
  const res = await p.goto(origin + path, { waitUntil: 'networkidle' });
  if (res.status() !== status) problems.push(`${path}: HTTP ${res.status()}, expected ${status}`);
  // Look for a real script element in that response, not text mentions.
  if (/<script\b[^>]*\bsrc="https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js\//i.test(html)) injected.push(path);
  if (finalPath !== path) await p.waitForURL((u) => u.pathname === finalPath, { timeout: 10000 }).catch(() => {});
  const at = new URL(p.url()).pathname;
  if (at !== finalPath) problems.push(`${path}: ended at ${at}, expected ${finalPath}`);
  const metas = await p.locator('meta[http-equiv="content-security-policy" i]').evaluateAll((els) => els.map((e) => e.getAttribute('content') ?? ''));
  if (metas.length !== 1) problems.push(`${at}: ${metas.length} CSP meta tags, expected 1`);
  for (const m of metas) {
    const scripts = m.split(';').map((d) => d.trim().split(/\s+/)).filter(([name]) => /^script-src(-elem|-attr)?$/i.test(name));
    if (scripts.length !== 1 || scripts[0][0].toLowerCase() !== 'script-src') problems.push(`${at}: unexpected script directives ${scripts.map((d) => d[0]).join(',')}`);
    for (const d of scripts) for (const t of d.slice(1)) if (!OK_TOKEN.test(t)) problems.push(`${at}: script policy allows ${t}`);
  }
  if (path === '/en/lab') {
    const wf = p.locator('.wf--files'); if (await wf.count()) await wf.click();
    await p.locator('input[type=file]').first().setInputFiles({ name: MARK + '.wav', mimeType: 'audio/wav', buffer: wav });
    const analyzed = await p.locator('.lab__table').first().waitFor({ timeout: 30000 }).then(() => true, () => false);
    if (!analyzed) problems.push('the synthetic file was never analyzed: nothing private was exercised');
  }
  if (!(await p.evaluate(() => crossOriginIsolated))) problems.push(`${at}: crossOriginIsolated is false`);
  await p.goto('about:blank'); // leaving the page is when a running beacon would send its final report
  await p.waitForTimeout(1500);
  if (delivered.length) problems.push(`${path}: analytics script delivered (and may have run): ${delivered.join(' ')}`);
  if (injected.includes(path) && !refused.some((u) => u.startsWith(BEACON))) problems.push(`${path}: the edge injected the beacon but no CSP refusal was observed`);
  await ctx.close();
}
await b.close();
console.log(`pages checked: ${PAGES.length}`);
console.log(injected.length
  ? `the edge still injects the beacon on ${injected.length} page(s); the browser must refuse it (see any FAIL lines below). Owner: Cloudflare dashboard → Analytics & Logs → Web Analytics → labsound.org → Manage site → Disable.`
  : 'the edge injects no beacon (Web Analytics is off, or this region is excluded).');
if (problems.length) { console.log('FAIL\n' + problems.join('\n')); process.exit(1); }
console.log('PASS: no analytics script ran and nothing was reported on any page.');
