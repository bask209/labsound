import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkHtmlScripts } from './inline-scripts.mjs';

export const root = fileURLToPath(new URL('../../', import.meta.url));
export const graphFile = join(root, '.astro/notices-graph.json');
export const sha256 = (source) => createHash('sha256').update(source).digest('hex');
export const dist = join(root, 'dist');
const javascript = /\.[cm]?js$/i;
const coveredAssets = /\.(?:css|wasm|woff2?|ttf|otf|eot)$/i;

// These first-party AudioWorklets are loaded directly by the transport engine.
const publicScripts = new Set(['worklets/transport-core.js', 'worklets/transport-processor.js']);

export function isStyleModule(id) {
  return /\.(?:css|scss|sass|less|styl|stylus)(?:$|\?)/.test(id)
    || /[?&]type=style(?:&|$)/.test(id);
}

const posix = (path) => path.replaceAll('\\', '/');

function assetSource(id, file, rootDirectory) {
  const css = file.endsWith('.css');
  const page = id.match(/^\0?virtual:astro:page:(src\/pages\/.+)@_@astro$/);
  const source = css && page ? `${page[1]}.astro` : id.split('?')[0];
  const path = resolve(rootDirectory, source);
  // Compare with forward slashes so Windows paths match the same rules.
  const inProject = posix(relative(rootDirectory, path)).startsWith('src/');
  const isPackage = /(?:^|\/)node_modules\//.test(posix(path));
  if (!(inProject || isPackage) || !statSync(path, { throwIfNoEntry: false })?.isFile()) return;
  if (css ? page || isStyleModule(id) : extname(source) === extname(file)) return path;
}

function resolvePackage(name, rootDirectory) {
  const require = createRequire(join(rootDirectory, 'package.json'));
  return { name, dir: dirname(require.resolve(`${name}/package.json`)) };
}

function modulePackage(id, rootDirectory) {
  const virtual = id.match(/^\0(vite|rolldown)\//);
  if (virtual) return resolvePackage(virtual[1], rootDirectory);

  const path = id.replaceAll('\\', '/').replace(/^\0/, '');
  const match = [...path.matchAll(/(?:^|\/)node_modules\/(@[^/]+\/[^/?]+|[^/?]+)/g)].at(-1);
  if (match) {
    return { name: match[1], dir: resolve(rootDirectory, path.slice(0, match.index + match[0].length)) };
  }
}

function hasModuleIds({ ids }) {
  return Array.isArray(ids) && ids.length > 0 && ids.every((id) => typeof id === 'string' && id.trim());
}

export function emittedInventory({
  rootDirectory = root,
  distDirectory = dist,
  graph = JSON.parse(readFileSync(graphFile, 'utf8')),
  assetsDirectory = '_assets',
} = {}) {
  const outputs = new Map();
  const inlineChunks = new Map();
  for (const output of graph) {
    const key = `${output.file}:${output.hash}`;
    const candidates = outputs.get(key) ?? [];
    candidates.push(output);
    outputs.set(key, candidates);
    if (output.isChunk && output.file.startsWith(`${assetsDirectory}/`)) {
      const inline = inlineChunks.get(output.hash) ?? [];
      inline.push(output);
      inlineChunks.set(output.hash, inline);
    }
  }

  const packages = new Map();
  const codecs = new Set();
  let publishedCodecHashes;
  const scripts = new Set();
  const pages = [];
  let chunks = 0;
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
  function accountForChunks(records, file) {
    if (!records.length) throw new Error(`No emitted module graph for ${file}`);
    for (const record of records) {
      if (!hasModuleIds(record)) throw new Error(`Missing module IDs for executable chunk ${file}`);
      for (const id of record.ids) addPackage(modulePackage(id, rootDirectory));
    }
  }
  for (const entry of readdirSync(distDirectory, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const file = posix(relative(distDirectory, path));
    if (file.endsWith('.html')) {
      pages.push({ file, path });
      continue;
    }
    const bundled = file.startsWith(`${assetsDirectory}/`);
    if (javascript.test(file)) {
      const content = readFileSync(path);
      if (bundled) {
        const candidates = outputs.get(`${file}:${sha256(content)}`) ?? [];
        accountForChunks(candidates.filter(({ isChunk }) => isChunk), file);
        chunks++;
      } else if (!publicScripts.has(file) || !content.equals(readFileSync(join(rootDirectory, 'public', file)))) {
        throw new Error(`Unaccounted public script ${file}`);
      }
      scripts.add(file);
      continue;
    }
    if (!bundled && !coveredAssets.test(file)) continue;
    const hash = sha256(readFileSync(path));
    const candidates = outputs.get(`${file}:${hash}`) ?? [];
    const ids = candidates.filter((record) => !record.isChunk && hasModuleIds(record))
      .flatMap((record) => record.ids);
    // Worker copies can be anonymous. The same deployed path and bytes must
    // also be present in a trace that identifies the source asset.
    if (!ids.length) throw new Error(`Missing source IDs for emitted asset ${file}`);
    for (const id of new Set(ids)) {
      const source = assetSource(id, file, rootDirectory);
      if (!source) throw new Error(`Unknown source ${id} for emitted asset ${file}`);
      addPackage(modulePackage(source, rootDirectory));
      if (file.endsWith('.wasm')) {
        const codec = posix(source).match(/\/wasm-media-encoders\/wasm\/([^/]+\.wasm)$/);
        if (codec) {
          const binary = codec[1];
          // Verify against the published manifest independently of the build trace.
          publishedCodecHashes ??= new Map(Array.from(
            readFileSync(join(rootDirectory, 'public/sources/README.txt'), 'utf8')
              .matchAll(/^ +([\w-]+\.wasm) +[^\r\n]+\r?\n +sha256 ([a-f0-9]{64})\r?$/gm),
            ([, name, digest]) => [name, digest],
          ));
          const expected = publishedCodecHashes.get(binary);
          if (!expected) throw new Error(`Missing published SHA-256 for ${binary}`);
          if (hash !== expected) throw new Error(`${file} differs from its published SHA-256 for ${binary}`);
          codecs.add(binary);
        }
      }
    }
  }
  for (const { file, path } of pages) {
    checkHtmlScripts(readFileSync(path, 'utf8'), file, {
      scripts,
      inlineChunks,
      accountForChunks,
      addRuntimePackage(name, bundled) {
        addPackage({ ...resolvePackage(name, rootDirectory), bundled });
      },
      sha256,
    });
  }
  if (!chunks) throw new Error('No shipped JavaScript chunks found');
  return { packages: [...packages.values()], codecs, chunks };
}
