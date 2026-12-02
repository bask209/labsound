import { mkdirSync, writeFileSync } from 'node:fs';
import config from '../../astro.config.mjs';
import { graphFile, sha256 } from './inventory.mjs';

const outputs = [];
const trace = () => ({
  name: 'labsound:notice-provenance',
  generateBundle: {
    order: 'post',
    handler(_, bundle) {
      for (const output of Object.values(bundle)) {
        const isChunk = output.type === 'chunk';
        outputs.push({
          file: output.fileName,
          hash: sha256(isChunk ? output.code : output.source),
          isChunk,
          ids: isChunk
            ? Object.entries(output.modules)
              .filter(([, info]) => info.renderedLength > 0).map(([id]) => id)
            : output.originalFileNames,
        });
      }
    },
  },
});

export default {
  ...config,
  cacheDir: './.astro/cache',
  integrations: [
    ...config.integrations,
    {
      name: 'labsound:notice-provenance',
      hooks: {
        'astro:build:done': () => {
          mkdirSync(new URL('.', graphFile), { recursive: true });
          writeFileSync(graphFile, JSON.stringify(outputs));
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
