import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { relative, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const require = createRequire(import.meta.url);
const requireAstro = createRequire(require.resolve('astro'));
const { init, parse } = requireAstro('es-module-lexer');
await init;

const output = resolve('build-cache/uisdk-eval');
const chunks = new Map();
for (const file of await readdir(resolve(output, '_astro'))) {
  if (!file.endsWith('.js')) continue;
  const url = `/_astro/${file}`;
  const bytes = await readFile(resolve(output, `.${url}`));
  const imports = parse(bytes.toString())[0].filter((entry) => entry.specifier?.endsWith('.js'));
  chunks.set(url, {
    raw: bytes.length,
    gzip: gzipSync(bytes, { level: 9 }).length,
    imports: imports.map((entry) => ({
      url: new URL(entry.specifier, `http://localhost${url}`).pathname,
      dynamic: entry.type === 'dynamic',
    })),
  });
}

function reachable(roots, includeLazy) {
  const seen = new Set();
  function visit(url) {
    if (seen.has(url)) return;
    const chunk = chunks.get(url);
    if (!chunk) throw new Error(`Missing built chunk ${url}`);
    seen.add(url);
    for (const entry of chunk.imports) {
      if (includeLazy || !entry.dynamic) visit(entry.url);
    }
  }
  for (const url of roots) visit(url);
  return [...seen];
}

function describe(urls) {
  const files = Object.fromEntries(urls.sort().map((url) => {
    const { raw, gzip } = chunks.get(url);
    return [url, { raw, gzip }];
  }));
  return {
    raw: Object.values(files).reduce((sum, file) => sum + file.raw, 0),
    gzip: Object.values(files).reduce((sum, file) => sum + file.gzip, 0),
    files,
  };
}

const bundles = {};
for (const variant of ['d', 'b', 'c']) {
  const html = await readFile(resolve(output, `dev/uisdk/${variant}/load/index.html`), 'utf8');
  const entries = Object.fromEntries([...html.matchAll(/(component|renderer)-url="([^"]+)"/g)]
    .map(([, role, url]) => [role, url]));
  const roots = [entries.component, entries.renderer];
  const eager = reachable(roots, false);
  bundles[variant] = {
    islandEntry: describe([entries.component]),
    eager: describe(eager),
    additionalLazy: describe(reachable(roots, true).filter((url) => !eager.includes(url))),
  };
}

const npmCommand = ['ls', '--all', '--omit=dev', '--long', '--json'];
const input = [];
for await (const part of process.stdin) input.push(part);
const tree = JSON.parse(Buffer.concat(input).toString());
const installed = new Map();
function visitTree(node) {
  for (const [name, dependency] of Object.entries(node.dependencies ?? {})) {
    if (dependency.path && !dependency.missing) installed.set(dependency.path, { name, version: dependency.version });
    visitTree(dependency);
  }
}
visitTree(tree);
const sdk = [...installed.entries()]
  .filter(([, pkg]) => pkg.name.startsWith('@ui-sdk/'))
  .map(([path, pkg]) => ({ ...pkg, path: relative(process.cwd(), path) }));
const adapterPackages = { d: [], b: ['@ui-sdk/core', '@ui-sdk/web'], c: ['@ui-sdk/core', '@ui-sdk/react'] };

const markers = /labsoundUisdkAgent|mock-private-take-384|mock-abx-assignment-B-791|ui-sdk-act|modelContext/;
async function auditBuild(directory, expectPrototypeRoutes) {
  const root = resolve(directory);
  const hits = [];
  const routes = [];
  let filesScanned = 0;
  for (const file of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!file.isFile() || !/\.(?:html|js|mjs)$/.test(file.name)) continue;
    const where = resolve(file.parentPath, file.name);
    const path = relative(root, where);
    if (path.startsWith('dev/uisdk/')) routes.push(path);
    filesScanned++;
    if (markers.test(await readFile(where, 'utf8'))) hits.push(path);
  }
  if (hits.length || Boolean(routes.length) !== expectPrototypeRoutes) {
    throw new Error(`Build isolation failed in ${directory}: ${JSON.stringify({ hits, routes })}`);
  }
  return { directory, filesScanned, routes: routes.sort(), hits };
}

console.log(JSON.stringify({
  bundles,
  dependencies: {
    command: `npm ${npmCommand.join(' ')}`,
    installedProductionPaths: installed.size,
    npmProblems: tree.problems ?? [],
    sdk,
    adapterPackages,
    adapterPackageCounts: Object.fromEntries(Object.entries(adapterPackages).map(([variant, names]) => [variant, names.length])),
    installedReactPeers: [...installed.values()].filter(({ name }) => ['react', 'react-dom'].includes(name)),
  },
  buildIsolation: {
    prototype: await auditBuild('build-cache/uisdk-eval', true),
    production: await auditBuild('build-cache/uisdk-production-audit', false),
  },
}, null, 2));
