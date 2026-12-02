import { defineConfig } from 'astro/config';
import preact from '@astrojs/preact';

const variants = ['b', 'c', 'd'];

export default defineConfig({
  srcDir: './src/pages/dev/uisdk/_prototype',
  outDir: './build-cache/uisdk-eval',
  integrations: [
    preact({ compat: true }),
    {
      name: 'labsound-uisdk-evaluation',
      hooks: {
        'astro:config:setup': ({ injectRoute }) => {
          for (const variant of variants) {
            injectRoute({
              pattern: `/dev/uisdk/${variant}/[hydration]`,
              entrypoint: `./src/pages/dev/uisdk/_prototype/${variant}.astro`,
            });
          }
        },
      },
    },
  ],
  vite: {
    build: { assetsInlineLimit: 0, manifest: true },
    worker: { format: 'es' },
  },
});
