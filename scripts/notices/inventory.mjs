import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const graphFile = new URL('../../.astro/notices-graph.json', import.meta.url);
export const sha256 = (source) => createHash('sha256').update(source).digest('hex');
export const dist = fileURLToPath(new URL('../../dist/', import.meta.url));

function modulePackage(id) {
  const virtual = id.match(/^\0(vite|rolldown)\//);
  if (virtual) return { name: virtual[1], dir: join('node_modules', virtual[1]) };

  const path = id.replaceAll('\\', '/').replace(/^\0/, '');
  const match = [...path.matchAll(/(?:^|\/)node_modules\/(@[^/]+\/[^/?]+|[^/?]+)/g)].at(-1);
  if (match) return { name: match[1], dir: path.slice(0, match.index + match[0].length) };
}

export function emittedInventory() {
  const graph = JSON.parse(readFileSync(graphFile, 'utf8'));
  const outputs = new Map();
  for (const output of graph) {
    const key = `${output.file}:${output.hash}`;
    const candidates = outputs.get(key) ?? [];
    candidates.push(output);
    outputs.set(key, candidates);
  }

  const packages = new Map();
  const codecs = new Set();
  let chunks = 0;
  const inlineScripts = new Set();
  function addPackage(component) {
    if (!component) return;
    const { dir, name, bundled } = component;
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    if (pkg.name !== name || !pkg.version || !pkg.license) {
      throw new Error(`Missing or invalid package metadata for ${name}: ${dir}`);
    }
    const version = bundled ? 'bundled in Astro (version unreported)' : pkg.version;
    packages.set(`${name}@${version}`, { name, version, license: pkg.license, dir });
  }
  for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const file = relative(dist, path);
    if (file.endsWith('.html')) {
      const html = readFileSync(path, 'utf8');
      for (const [, script] of html.matchAll(/<script\b[^>]*>(.*?)<\/script>/gs)) {
        inlineScripts.add(sha256(script));
        // Astro injects its prebuilt island runtime after bundling.
        if (/customElements\.define\((?:["'`])astro-island/.test(script)) {
          addPackage({ name: 'astro', dir: 'node_modules/astro' });
          if (script.includes('@babel/helpers')) {
            addPackage({ name: '@babel/helpers', dir: 'node_modules/@babel/helpers', bundled: true });
          }
        }
      }
    }
    if (!file.startsWith('_assets/') || !/\.(?:m?js|css|wasm|woff2?)$/.test(file)) continue;

    const hash = sha256(readFileSync(path));
    const candidates = outputs.get(`${file}:${hash}`) ?? [];
    if (!candidates.length || (/\.m?js$/.test(file) && !candidates.some(({ isChunk }) => isChunk))) {
      throw new Error(`No emitted module graph for ${file}`);
    }
    if (candidates.some(({ isChunk }) => isChunk)) chunks++;
    for (const { ids } of candidates) {
      for (const id of ids) {
        addPackage(modulePackage(id));
        if (!file.endsWith('.wasm')) continue;
        const codec = id.match(/\/wasm-media-encoders\/wasm\/([^/]+\.wasm)$/);
        if (codec) codecs.add(codec[1]);
      }
    }
  }
  for (const { isChunk, hash, ids } of graph) {
    if (!isChunk || !inlineScripts.has(hash)) continue;
    for (const id of ids) addPackage(modulePackage(id));
  }
  if (!chunks) throw new Error('No shipped JavaScript chunks found');
  return { packages: [...packages.values()], codecs, chunks };
}
