import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const rules = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8')
  .trim()
  .split(/\n(?=\/)/)
  .map((block) => {
    const [pattern, ...headers] = block.split('\n');
    const policies = headers.flatMap((line) => {
      const match = line.match(/^\s+Content-Security-Policy:\s*(.+)$/i);
      return match ? [match[1].split(';').map((directive) => directive.trim())] : [];
    });
    return { pattern, policies };
  });

describe('worker response CSP', () => {
  // Astro emits Vite module workers alongside the other hashed static assets.
  it.each([
    '/_assets/analysis.worker-example.js',
    '/_assets/encode.worker-example.js',
    '/_assets/convert.worker-example.js',
    '/_assets/gpu.worker-example.js',
    '/worklets/transport-processor.js',
  ])('limits connections from %s to the same origin', (path) => {
    const directives = rules
      .filter(({ pattern }) => pattern.endsWith('*')
        ? path.startsWith(pattern.slice(0, -1))
        : path === pattern)
      .flatMap(({ policies }) => policies.flat());
    expect(directives).toContain("connect-src 'self'");
  });
});
