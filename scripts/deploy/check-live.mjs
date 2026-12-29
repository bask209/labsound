// Runs after a deployment: is the site people get the one that was just built, and is it whole?
// Waits for the new version to spread, then checks pages, headers, every hashed file, share images and the 404 page.
// A failure turns the Deploy run red; it does not roll back by itself (docs/DEPLOY.md, Rollback).
// Usage: node scripts/deploy/check-live.mjs [https://labsound.org]
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const origin = process.argv[2] ?? 'https://labsound.org', dist = 'dist', WAIT_MS = 5 * 60_000;
const read = (file) => readFileSync(join(dist, file), 'utf8');
const get = (path, options) => fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(20_000), ...options });
const scripts = (html) => [...new Set([...html.matchAll(/\/_assets\/[\w.-]+/g)].map(([path]) => path))].sort().join('\n');

// After a rollback the older release brings its own header rules.
const strict = /^\s*strict-transport-security:/im.test(read('_headers'));
const HEADERS = [['cross-origin-opener-policy', /^same-origin$/], ['cross-origin-embedder-policy', /^require-corp$/], ['x-content-type-options', /^nosniff$/],
  ...(strict ? [['strict-transport-security', /max-age=\d{6,}/]] : [])];

async function problems() {
  const found = [];
  const check = async (what, test) => { try { const wrong = await test(); if (wrong) found.push(`${what}: ${wrong}`); } catch (error) { found.push(`${what}: ${error.name}`); } };
  const all = async (items, test) => { const queue = [...items]; await Promise.all(Array.from({ length: 12 }, async () => { for (let item; (item = queue.shift());) await check(item, () => test(item)); })); };

  const pages = [...read('sitemap.xml').matchAll(/<loc>https?:\/\/[^/]+([^<]*)<\/loc>/g)].map(([, path]) => path);
  if (pages.length < 50) found.push(`the sitemap lists only ${pages.length} pages`);
  await all(pages, async (path) => {
    const answer = await get(path);
    if (answer.status !== 200) return `status ${answer.status}`;
    if (scripts(await answer.text()) !== scripts(read(`${path}.html`))) return 'still another release';
    for (const [name, value] of HEADERS)
      if (!value.test(answer.headers.get(name) ?? '')) return `header ${name} is ${answer.headers.get(name)}`;
  });
  const status = async (path) => { const answer = await get(path, { method: 'HEAD' }); return answer.status === 200 ? '' : `status ${answer.status}`; };
  await all(readdirSync(join(dist, '_assets')).map((name) => `/_assets/${name}`), status);
  await all(['en', 'es'].flatMap((locale) => readdirSync(join(dist, 'og', locale)).map((name) => `/og/${locale}/${name}`)), status);
  await all(['/audio/manifest.json', '/worklets/transport-processor.js', '/robots.txt'], status);
  await check('a missing page', async () => { const answer = await get('/en/this-page-does-not-exist'); return answer.status === 404 ? '' : `status ${answer.status}`; });
  return found;
}

const start = Date.now();
for (;;) {
  const found = await problems();
  if (!found.length) { console.log(`live site is whole and current after ${Math.round((Date.now() - start) / 1000)} s`); break; }
  if (Date.now() - start > WAIT_MS) {
    console.error(`::error::${found.length} problems on the live site:\n${found.slice(0, 40).join('\n')}`);
    process.exit(1);
  }
  console.log(`${found.length} not ready (${found[0]}); looking again in 20 s`);
  await new Promise((resolve) => setTimeout(resolve, 20_000));
}
