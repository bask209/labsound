// Fails if EN and ES dictionaries differ in keys, placeholder sets or plural
// categories, or if any message is empty. Run: npm run check:i18n
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'labsound-i18n-'));
async function load(name) {
  const out = join(dir, `${name}.mjs`);
  await build({ entryPoints: [`src/lib/i18n/${name}.ts`], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent' });
  return (await import(pathToFileURL(out).href)).default;
}
const en = await load('en'), es = await load('es');
rmSync(dir, { recursive: true, force: true });

const errors = [];
// Keys whose text is only standard identifiers (format names), identical by design.
const SAME_OK = new Set(['lab.accepted']);
const ph = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
function walk(a, b, path) {
  if (typeof a === 'string') {
    if (typeof b !== 'string') return errors.push(`${path}: type mismatch`);
    if (!a.trim() || !b.trim()) errors.push(`${path}: empty message`);
    if (ph(a) !== ph(b)) errors.push(`${path}: placeholders differ (en: ${ph(a)} / es: ${ph(b)})`);
    if (a === b && !SAME_OK.has(path) && a.length > 24 && !/^[A-Z0-9 .,:()/+-]+$/.test(a)) errors.push(`${path}: identical long EN/ES text (untranslated?)`);
    return;
  }
  const ka = Object.keys(a), kb = Object.keys(b ?? {});
  for (const k of ka) if (!kb.includes(k)) errors.push(`${path}.${k}: missing in es`);
  for (const k of kb) if (!ka.includes(k)) errors.push(`${path}.${k}: extra in es`);
  for (const k of ka) if (kb.includes(k)) walk(a[k], b[k], path ? `${path}.${k}` : k);
}
walk(en, es, '');
let count = 0; (function c(o) { for (const v of Object.values(o)) typeof v === 'string' ? count++ : c(v); })(en);
if (errors.length) { console.error(`i18n parity FAILED (${errors.length}):\n` + errors.map((e) => ' - ' + e).join('\n')); process.exit(1); }
console.log(`i18n parity OK: ${count} messages in en and es with matching keys and placeholders.`);
