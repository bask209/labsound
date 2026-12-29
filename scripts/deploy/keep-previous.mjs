// A tab opened before a deployment still asks for the script files of its own release. Workers static assets serve
// only what the newest version contains, so those requests would fail. This copies the hashed files of recent
// releases from the live site into dist before a deployment, and drops them after KEEP_DAYS.
//
// dist/releases.json lists every hashed file: its SHA-256 and the last day a current release used it.
// Never blocks a deployment: a file that is missing or altered is left out with a warning.
// Usage: node scripts/deploy/keep-previous.mjs [https://labsound.org]
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const KEEP_DAYS = 14;
const MAX_KEPT = 4000, MAX_FILE = 25 * 1024 * 1024;
const NAME = /^[\w.-]+\.(?:js|css|wasm|woff2|json|svg|png)$/;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/**
 * Which files of the live release list to carry over: known names, valid hashes, still in date, not in this build.
 * The newest day in the list marks the release that is live until now, however long ago it was published: used today.
 */
export function toKeep(live, current, now) {
  const oldest = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  const today = now.toISOString().slice(0, 10), entries = Object.entries(live?.files ?? {});
  const newest = entries.reduce((day, [, file]) => (/^\d{4}-\d\d-\d\d$/.test(file?.lastUsed) && file.lastUsed > day ? file.lastUsed : day), '');
  return entries.map(([name, file]) => [name, file?.lastUsed === newest ? { ...file, lastUsed: today } : file])
    .filter(([name, file]) => NAME.test(name) && !name.includes('..') && !current.has(name)
      && /^[0-9a-f]{64}$/.test(file?.sha256) && /^\d{4}-\d\d-\d\d$/.test(file?.lastUsed) && file.lastUsed >= oldest)
    .sort(([, a], [, b]) => b.lastUsed.localeCompare(a.lastUsed)).slice(0, MAX_KEPT);
}

export async function keepPrevious({ dist = 'dist', origin = 'https://labsound.org', now = new Date(), get = fetch, log = console.log } = {}) {
  const folder = join(dist, '_assets'), today = now.toISOString().slice(0, 10);
  const files = Object.fromEntries(readdirSync(folder).filter((name) => NAME.test(name)).sort()
    .map((name) => [name, { sha256: sha256(readFileSync(join(folder, name))), lastUsed: today }]));
  let live = null, kept = 0, lost = 0;
  try {
    const answer = await get(`${origin}/releases.json`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
    if (answer.ok) live = await answer.json(); else log(`::warning::no release list on the live site (${answer.status}); nothing to keep`);
  } catch (error) { log(`::warning::the live release list could not be read (${error.name}); nothing to keep`); }
  const queue = toKeep(live, new Set(Object.keys(files)), now);
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let next; (next = queue.shift());) {
      const [name, file] = next;
      try {
        const answer = await get(`${origin}/_assets/${name}`, { signal: AbortSignal.timeout(30_000) });
        const bytes = answer.ok ? Buffer.from(await answer.arrayBuffer()) : null;
        if (!bytes || bytes.length > MAX_FILE || sha256(bytes) !== file.sha256) { lost++; continue; }
        if (!existsSync(folder)) mkdirSync(folder, { recursive: true });
        writeFileSync(join(folder, name), bytes);
        files[name] = { sha256: file.sha256, lastUsed: file.lastUsed };
        kept++;
      } catch { lost++; }
    }
  }));
  writeFileSync(join(dist, 'releases.json'), JSON.stringify({ keepDays: KEEP_DAYS, files }));
  log(`release files: ${Object.keys(files).length - kept} current, ${kept} kept from earlier releases${lost ? `, ${lost} could not be kept` : ''}`);
  return { kept, lost };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await keepPrevious({ origin: process.argv[2] });
