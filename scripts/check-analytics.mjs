// Inspect REAL Cloudflare Web Analytics payloads on a deployed LabSound while a private file is analyzed in the Lab.
// Usage: node scripts/check-analytics.mjs [https://labsound.org] [--bypass-csp]   (--bypass-csp only before the CSP change is deployed)
// Sends a handful of real page-view beacons (test traffic). Owner authorization is required before running it against production.
//
// PASS requires positive evidence, not the absence of evidence:
//  - the official beacon script loaded (its versioned URL and any integrity attribute are recorded);
//  - at least one page-load event AND at least one later event (unload / Web Vitals) were captured for the Lab page;
//  - every analytics body is JSON, its location/referrer are canonical LabSound routes (no query or hash);
//  - no request URL or body anywhere contains the synthetic file name, its SHA-256 or other private markers;
//  - nothing leaves for hosts other than the site and the beacon script.
// The effective CSP (header and meta) is printed for the evidence record.
import { createHash } from 'node:crypto';
import { chromium } from '@playwright/test';

const base = process.argv[2]?.startsWith('http') ? process.argv[2] : 'https://labsound.org';
const origin = new URL(base).origin;
const bypass = process.argv.includes('--bypass-csp');
const BEACON = 'https://static.cloudflareinsights.com/beacon.min.js/';
const MARK = 'zq-private-recording-7731';

// Synthetic private file: 1 s stereo 997 Hz WAV.
const sr = 48000, n = sr; const buf = Buffer.alloc(44 + n * 4);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8); buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
for (let i = 0; i < n; i++) { const v = Math.round(Math.sin(2 * Math.PI * 997 * i / sr) * 8000); buf.writeInt16LE(v, 44 + i * 4); buf.writeInt16LE(v, 46 + i * 4); }
const HASH = createHash('sha256').update(buf).digest('hex');
const MARKERS = [MARK, HASH, HASH.slice(0, 16), '.wav', 'sha256', 'fingerprint', 'profile', 'answer'];
const ROUTE = /^\/(en|es)(\/[a-z0-9-]+)*\/?$/;

const b = await chromium.launch(); const ctx = await b.newContext({ bypassCSP: bypass }); const p = await ctx.newPage();
const bodies = [], hosts = new Set(), problems = [], beaconUrls = new Set(), beaconOk = new Set(), csp = new Set();
const RUM = origin + '/cdn-cgi/rum';
p.on('request', (r) => {
  const u = new URL(r.url()); if (u.protocol === 'data:' || u.protocol === 'blob:') return;
  hosts.add(u.host);
  const lowUrl = decodeURIComponent(r.url()).toLowerCase();
  for (const m of [MARK, HASH, HASH.slice(0, 16)]) if (lowUrl.includes(m.toLowerCase())) problems.push(`private marker in request URL ${r.url()}`);
  if (r.url().startsWith(BEACON)) beaconUrls.add(r.url());
  if (r.postData()) bodies.push({ url: r.url(), body: r.postData(), page: p.url(), method: r.method() });
  if (u.origin !== origin && !r.url().startsWith(BEACON)) problems.push('unexpected host ' + r.url());
});
p.on('response', (res) => { if (res.url().startsWith(BEACON) && res.ok()) beaconOk.add(res.url()); });
p.on('response', (res) => { if (res.request().resourceType() === 'document') { const h = res.headers()['content-security-policy']; if (h) csp.add('header: ' + h); } });

await p.goto(base + '/en/lab', { waitUntil: 'networkidle' });
for (const m of await p.locator('meta[http-equiv="content-security-policy" i]').evaluateAll((els) => els.map((e) => e.getAttribute('content')))) csp.add('meta: ' + m);
const integrity = await p.locator(`script[src^="${BEACON}"]`).evaluateAll((els) => els.map((e) => `${e.getAttribute('src')} integrity=${e.getAttribute('integrity') ?? 'none'}`));
const wf = p.locator('.wf--files'); if (await wf.count()) await wf.click();
await p.locator('input[type=file]').first().setInputFiles({ name: MARK + '.wav', mimeType: 'audio/wav', buffer: buf });
// The private analysis must actually complete (the inspector shows the file's rate), or nothing was exercised.
const analyzed = await p.locator('.lab__table').first().waitFor({ timeout: 30000 }).then(() => true, () => false);
if (!analyzed) problems.push('the synthetic file was never analyzed: nothing private was exercised');
await p.waitForTimeout(2000);
await p.mouse.click(10, 10);
const labBodies = bodies.length;
await p.goto(base + '/es/retos/abx', { waitUntil: 'networkidle' }); // unload of the Lab page flushes its final metrics beacon
await p.waitForTimeout(3000); await p.close(); await ctx.close(); await b.close();

const events = [];
for (const { url, body, method } of bodies) {
  if (url !== RUM || method !== 'POST') { problems.push(`body to unexpected endpoint ${method} ${url}`); continue; }
  const low = body.toLowerCase();
  let j;
  try { j = JSON.parse(body); } catch { problems.push('non-JSON analytics body: ' + body.slice(0, 80)); continue; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) { problems.push('analytics body is not a JSON object'); continue; }
  if (typeof j.eventType !== 'number' || typeof j.pageloadId !== 'string') { problems.push('analytics body without a numeric eventType and a pageloadId: keys ' + Object.keys(j).join(',')); continue; }
  const { location, referrer, ...rest } = j;
  const restLow = JSON.stringify(rest).toLowerCase();
  for (const m of MARKERS) if ((m === MARK || m.startsWith(HASH.slice(0, 16)) ? low : restLow).includes(m.toLowerCase())) problems.push(`marker ${m} in beacon body`);
  for (const [k, v] of [['location', location], ['referrer', referrer]]) {
    if (!v) continue;
    try {
      const lu = new URL(v);
      if (lu.search || lu.hash) problems.push(`query/hash in ${k} ${v}`);
      if (lu.origin === origin && !ROUTE.test(lu.pathname)) problems.push(`non-canonical ${k} path ${lu.pathname}`);
    } catch { problems.push(`unparseable ${k} ${v}`); }
  }
  events.push({ type: j.eventType, location, id: j.pageloadId });
  console.log('event', j.eventType, 'keys:', Object.keys(j).join(','), location ? '| ' + location : '');
}
const isLab = (l) => { try { const u = new URL(l); return u.origin === origin && /^\/en\/lab\/?$/.test(u.pathname); } catch { return false; } };
const labEvents = events.filter((e) => typeof e.location === 'string' && isLab(e.location));
if (!beaconUrls.size || !beaconOk.size) problems.push('beacon script never loaded successfully (blocked, failed or not injected): nothing was verified');
if (!events.length) problems.push('no analytics bodies captured: nothing was verified');
if (!labEvents.some((e) => e.type === 1)) problems.push('no page-load event (eventType 1) captured for /en/lab');
// A later event must belong to the SAME Lab page view (same pageloadId) as its page-load event.
const loads = new Set(labEvents.filter((e) => e.type === 1).map((e) => e.id));
if (!labEvents.some((e) => e.type !== 1 && loads.has(e.id)) || bodies.length <= labBodies) problems.push('no later (unload / Web Vitals) event captured for the same /en/lab page view');

console.log('beacon:', [...beaconUrls].join(' ') || 'none', integrity.length ? '| ' + integrity.join(' ') : '');
console.log('effective CSP:\n  ' + ([...csp].join('\n  ') || 'none observed'));
console.log('hosts:', [...hosts].join(' '));
console.log('event types:', events.map((e) => e.type).join(',') || 'none');
console.log(problems.length ? 'FAIL\n' + problems.join('\n') : `PASS: ${events.length} beacon bodies (${labEvents.length} for the Lab), no private markers`);
process.exit(problems.length ? 1 : 0);
