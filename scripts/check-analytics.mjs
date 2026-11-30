// Inspect REAL Cloudflare Web Analytics payloads on a deployed LabSound while a private file is analyzed in the Lab.
// Usage: node scripts/check-analytics.mjs [https://labsound.org] [--bypass-csp]   (--bypass-csp only before the CSP change is deployed)
// Sends a handful of real page-view beacons (test traffic). Fails if any private marker or query/hash leaves the page.
import { chromium } from '@playwright/test';
const base = process.argv[2]?.startsWith('http') ? process.argv[2] : 'https://labsound.org';
const bypass = process.argv.includes('--bypass-csp');
const MARK = 'zq-private-recording-7731';
const b = await chromium.launch(); const ctx = await b.newContext({ bypassCSP: bypass }); const p = await ctx.newPage();
const bodies = [], hosts = new Set(), problems = [];
p.on('request', (r) => {
  const u = new URL(r.url()); if (u.protocol === 'data:' || u.protocol === 'blob:') return;
  hosts.add(u.host);
  if (r.postData()) bodies.push({ url: r.url(), body: r.postData() });
  if (u.host !== new URL(base).host && !r.url().startsWith('https://static.cloudflareinsights.com/beacon.min.js/')) problems.push('unexpected host ' + r.url());
});
await p.goto(base + '/en/lab', { waitUntil: 'networkidle' });
const sr = 48000, n = sr; const buf = Buffer.alloc(44 + n * 4);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8); buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
for (let i = 0; i < n; i++) { const v = Math.round(Math.sin(2 * Math.PI * 997 * i / sr) * 8000); buf.writeInt16LE(v, 44 + i * 4); buf.writeInt16LE(v, 46 + i * 4); }
const wf = p.locator('.wf--files'); if (await wf.count()) await wf.click();
await p.locator('input[type=file]').first().setInputFiles({ name: MARK + '.wav', mimeType: 'audio/wav', buffer: buf });
await p.waitForTimeout(4000);
await p.mouse.click(10, 10);
await p.goto(base + '/es/retos/abx', { waitUntil: 'networkidle' }); // unload of the Lab page flushes its final metrics beacon
await p.waitForTimeout(3000); await p.close(); await ctx.close(); await b.close();
for (const { url, body } of bodies) {
  if (!url.startsWith(base + '/cdn-cgi/rum')) problems.push('body to unexpected endpoint ' + url);
  const low = body.toLowerCase();
  for (const m of [MARK, '.wav', 'sha256', 'fingerprint', 'profile']) if (low.includes(m.toLowerCase())) problems.push(`marker ${m} in beacon body`);
  try { const j = JSON.parse(body); if (j.location && /[?#]/.test(j.location)) problems.push('query/hash in location ' + j.location); console.log('event', j.eventType, 'keys:', Object.keys(j).join(','), j.location ? '| ' + j.location : ''); } catch { console.log('non-JSON body', body.slice(0, 120)); }
}
console.log('hosts:', [...hosts].join(' '));
console.log(problems.length ? 'FAIL\n' + problems.join('\n') : `PASS: ${bodies.length} beacon bodies, no private markers`);
process.exit(problems.length ? 1 : 0);
