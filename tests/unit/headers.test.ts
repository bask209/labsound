import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// Guards the security/privacy headers served by Cloudflare for every path.
const raw = readFileSync('public/_headers', 'utf8');
const block = raw.split(/\n(?=\S)/).find((b) => b.startsWith('/*')) ?? '';
const h = Object.fromEntries(block.split('\n').slice(1).map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.indexOf(':'); return [l.slice(0, i).toLowerCase(), l.slice(i + 1).trim()]; }));

describe('_headers', () => {
  it('isolates the page and blocks framing and sniffing', () => {
    expect(h['cross-origin-opener-policy']).toBe('same-origin');
    expect(h['cross-origin-embedder-policy']).toMatch(/require-corp|credentialless/);
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['content-security-policy']).toMatch(/frame-ancestors 'none'/);
  });
  it('denies camera, microphone, location and payment APIs', () => {
    const pp = h['permissions-policy'];
    for (const f of ['camera=()', 'geolocation=()', 'microphone=()', 'payment=()']) expect(pp).toContain(f);
    expect(pp).not.toContain('bluetooth');
  });
  it('sends no referrer to other sites', () => {
    expect(h['referrer-policy']).toMatch(/no-referrer|strict-origin/);
  });
});
