import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkNotices, licenseDocuments } from './check.mjs';
import { graphFile } from './inventory.mjs';
import { noticeTrace } from './trace.mjs';

export default function notices() {
  const graph = [];
  let config;
  return {
    name: 'labsound:notices',
    hooks: {
      'astro:config:setup': ({ command, config: current, updateConfig }) => {
        const vite = { cacheDir: fileURLToPath(new URL('.astro/vite/', current.root)) };
        if (command === 'build') {
          vite.plugins = [noticeTrace(graph)];
          vite.worker = {
            plugins: () => [...(current.vite.worker?.plugins?.() ?? []), noticeTrace(graph)],
          };
        }
        updateConfig({ cacheDir: new URL('.astro/cache/', current.root), vite });
      },
      'astro:config:done': ({ config: resolved }) => {
        config = resolved;
      },
      'astro:server:setup': ({ server }) => {
        const paths = new Map(Object.entries(licenseDocuments).map(([file, source]) => [`/${file}`, source]));
        const rootDirectory = fileURLToPath(config.root);
        server.middlewares.use((request, response, next) => {
          const source = paths.get(request.url?.split('?')[0]);
          if (!source || (request.method !== 'GET' && request.method !== 'HEAD')) return next();
          const content = readFileSync(join(rootDirectory, source));
          response.setHeader('Content-Type', 'text/plain; charset=utf-8');
          response.setHeader('Content-Length', content.length);
          response.end(request.method === 'HEAD' ? undefined : content);
        });
      },
      'astro:build:done': ({ dir, logger }) => {
        const rootDirectory = fileURLToPath(config.root);
        const distDirectory = fileURLToPath(dir);
        // Keep the trace available for explicit regeneration, including after
        // an inventory mismatch has failed the build.
        mkdirSync(dirname(graphFile), { recursive: true });
        writeFileSync(graphFile, JSON.stringify(graph));
        for (const [destination, source] of Object.entries(licenseDocuments)) {
          const target = join(distDirectory, destination);
          mkdirSync(dirname(target), { recursive: true });
          copyFileSync(join(rootDirectory, source), target);
        }
        logger.info(checkNotices({ rootDirectory, distDirectory, graph, assetsDirectory: config.build.assets }));
      },
    },
  };
}
