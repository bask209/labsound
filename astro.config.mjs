// @ts-check
import { defineConfig } from 'astro/config';
import preact from '@astrojs/preact';
import notices from './scripts/notices/integration.mjs';

// Canonical host is configurable until the owner registers a domain (see docs/DEPLOY.md).
const site = process.env.LABSOUND_SITE_URL || 'https://labsound.org';

export default defineConfig({
  site,
  output: 'static',
  trailingSlash: 'never',
  build: { format: 'file', assets: '_assets' },
  integrations: [preact(), notices()],
  security: {
    csp: {
      algorithm: 'SHA-256',
      directives: [
        "default-src 'self'",
        "img-src 'self' data: blob:",
        "media-src 'self' blob:",
        "font-src 'self'",
        "connect-src 'self'",
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ],
      // 'wasm-unsafe-eval' permits WebAssembly compilation only (no JS eval).
      // The Cloudflare analytics beacon is NOT allowed here: src/lib/analytics-policy.ts adds it per page, only on
      // public content routes. On private workflows (Lab, listening tests, results, hearing, equipment) the browser
      // therefore refuses to run the beacon even though Cloudflare's edge injects it (ADR-007).
      scriptDirective: { resources: ["'self'", "'wasm-unsafe-eval'"] },
      styleDirective: { resources: ["'self'"] },
    },
  },
  vite: {
    worker: { format: 'es' },
    build: { assetsInlineLimit: 0 },
  },
});
