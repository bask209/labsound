// @ts-check
import { defineConfig } from 'astro/config';
import preact from '@astrojs/preact';

// Canonical host is configurable until the owner registers a domain (see docs/DEPLOY.md).
const site = process.env.LABSOUND_SITE_URL || 'https://labsound.example';

export default defineConfig({
  site,
  output: 'static',
  trailingSlash: 'never',
  build: { format: 'file', assets: '_assets' },
  integrations: [preact()],
  vite: {
    worker: { format: 'es' },
    build: { assetsInlineLimit: 0 },
  },
});
