// Static asset audit against verified Cloudflare Workers Free limits
// (developers.cloudflare.com/workers/platform/limits, checked 2026-11-30):
// 25 MiB per static asset, 20,000 files per Worker version. Also enforces
// project budgets from spec 09. Writes dist/asset-audit.json; exits 1 on breach.
import { readdirSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { gzipSync } from 'node:zlib';
import approved from './library/approved.json' with { type: 'json' };
import sources from './library/sources.json' with { type: 'json' };
import { recordings } from './lib/sample-music.mjs';

const DIST = 'dist';
const CF_MAX_FILE = 25 * 1024 * 1024, CF_MAX_FILES = 20000;
const BUDGET = { clip: 10 * 1024 * 1024, homeJsGzip: 200 * 1024 };
const files = [];
(function walk(d) { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); e.isDirectory() ? walk(p) : files.push({ path: relative(DIST, p), bytes: statSync(p).size }); } })(DIST);
files.sort((a, b) => b.bytes - a.bytes);
const failures = [];
const { clips } = JSON.parse(readFileSync(join(DIST, 'audio/manifest.json'), 'utf8'));
const expectedIds = [...recordings.map(({ id }) => id), ...approved].sort();
if (JSON.stringify(clips.map(({ id }) => id).sort()) !== JSON.stringify(expectedIds)) {
  failures.push('built audio manifest does not match the procedural and approved clip IDs');
}
const heldIds = sources.items.filter(({ publication }) => publication === 'held').map(({ id }) => id);
if (heldIds.length) {
  const heldId = new RegExp(heldIds.join('|'));
  for (const { path } of files) {
    const textAsset = ['.html', '.js', '.json', '.txt'].includes(extname(path));
    const match = heldId.exec(path) ?? (textAsset ? heldId.exec(readFileSync(join(DIST, path), 'utf8')) : null);
    if (match) failures.push(`held clip ${match[0]} appears in built asset ${path}`);
  }
}
if (files.length > CF_MAX_FILES) failures.push(`file count ${files.length} > ${CF_MAX_FILES}`);
for (const f of files) {
  if (f.bytes > CF_MAX_FILE) failures.push(`${f.path} is ${f.bytes} B > 25 MiB Cloudflare cap`);
  if (f.path.startsWith('audio/') && f.bytes > BUDGET.clip) failures.push(`${f.path} exceeds 10 MiB clip budget`);
}
// Homepage JS (compressed) — scripts referenced by /en.html
const home = readFileSync(join(DIST, 'en.html'), 'utf8');
const scripts = new Set([...home.matchAll(/(?:src|component-url|renderer-url|href)="(\/_assets\/[^"]+\.js)"/g)].map((m) => m[1].slice(1)));
// include static imports of those modules (one level is enough for Astro chunks; recurse for safety)
const seen = new Set();
(function addDeps(list) { for (const s of list) { if (seen.has(s)) continue; seen.add(s); try { const src = readFileSync(join(DIST, s), 'utf8'); addDeps([...src.matchAll(/from\s*"\.\/([^"]+\.js)"/g)].map((m) => '_assets/' + m[1])); } catch { /* ignore */ } } })([...scripts]);
let homeJsGzip = 0; for (const s of seen) homeJsGzip += gzipSync(readFileSync(join(DIST, s))).length;
const report = { checkedAt: new Date().toISOString(), limitsSource: 'https://developers.cloudflare.com/workers/platform/limits/ (2026-11-25)', fileCount: files.length, totalBytes: files.reduce((s, f) => s + f.bytes, 0), largest: files.slice(0, 15), homepageJsGzipBytes: homeJsGzip, homepageJsModules: [...seen], budgets: BUDGET, failures };
writeFileSync(join(DIST, 'asset-audit.json'), JSON.stringify(report, null, 2));
console.log(`assets: ${files.length} files, ${(report.totalBytes / 1048576).toFixed(2)} MiB total; largest ${files[0]?.path} ${(files[0]?.bytes / 1048576).toFixed(2)} MiB; homepage JS ${(homeJsGzip / 1024).toFixed(1)} KiB gzip (budget 200 KiB)`);
if (homeJsGzip > BUDGET.homeJsGzip) console.warn(`WARNING: homepage JS over target budget (${homeJsGzip} B). Report, do not hide (spec 09).`);
if (failures.length) { console.error('ASSET AUDIT FAILED:\n' + failures.join('\n')); process.exit(1); }
