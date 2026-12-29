import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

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
  it('keeps visitors on HTTPS without binding other subdomains', () => {
    expect(Number(h['strict-transport-security'].match(/^max-age=(\d+)$/)?.[1])).toBeGreaterThanOrEqual(2592000);
  });
  it('sends no referrer to other sites', () => {
    expect(h['referrer-policy']).toMatch(/no-referrer|strict-origin/);
  });
});

describe('_headers caching', () => {
  it('library manifest revalidates (it describes files whose names are not content-hashed); hashed assets are immutable', () => {
    const rule = (path: string) => { const m = raw.split(/\n(?=\S)/).find((b) => b.startsWith(path + '\n')); return m?.split('\n').find((l) => /^\s*cache-control/i.test(l))?.split(':')[1].trim(); };
    expect(rule('/audio/manifest.json')).toBe('public, max-age=0, must-revalidate');
    expect(rule('/_assets/*')).toMatch(/immutable/);
    // the more specific rule must detach the inherited /audio/* value, or Cloudflare merges both
    expect(raw).toMatch(/\/audio\/manifest\.json\n  ! Cache-Control\n/);
  });
});

describe('_headers DSD files', () => {
  it('gives every DSD file a type Cloudflare compresses', () => {
    for (const name of readdirSync('public/audio/dsd').filter((file) => /\.d[sf]f$/.test(file)))
      expect(raw).toContain(`/audio/dsd/${name}\n  Content-Type: text/plain`);
  });
});
