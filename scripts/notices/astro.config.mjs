import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import config from '../../astro.config.mjs';
import { licenseDocuments } from './check.mjs';
import { graphFile, root } from './inventory.mjs';
import { noticeTrace } from './trace.mjs';

const outputs = [];
const trace = () => noticeTrace(outputs);

export default {
  ...config,
  cacheDir: './.astro/cache',
  integrations: [
    ...config.integrations,
    {
      name: 'labsound:notice-provenance',
      hooks: {
        'astro:build:done': ({ dir }) => {
          mkdirSync(dirname(graphFile), { recursive: true });
          writeFileSync(graphFile, JSON.stringify(outputs));
          for (const [destination, source] of Object.entries(licenseDocuments)) {
            const target = join(fileURLToPath(dir), destination);
            mkdirSync(dirname(target), { recursive: true });
            copyFileSync(join(root, source), target);
          }
        },
      },
    },
  ],
  vite: {
    ...config.vite,
    cacheDir: './.astro/vite',
    plugins: [...(config.vite.plugins ?? []), trace()],
    worker: {
      ...config.vite.worker,
      plugins: () => [...(config.vite.worker.plugins?.() ?? []), trace()],
    },
  },
};
