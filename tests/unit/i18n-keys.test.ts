import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { dict } from '../../src/lib/i18n';

test('every message key written in the source exists in the dictionary', () => {
  const d = dict('en') as unknown as Record<string, unknown>;
  const get = (key: string) => key.split('.').reduce<any>((o, part) => o?.[part], d);
  const files = execSync("git ls-files -- 'src/*.tsx' 'src/*.ts' 'src/*.astro'").toString().trim().split('\n').filter((f) => !f.includes('/i18n/'));
  expect(files.length).toBeGreaterThan(100);
  const missing = new Set<string>();
  let checked = 0;
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    // Some components look keys up under a fixed prefix: translate(locale, `engGames.${key}`, …)
    const base = source.match(/const t = [^\n]*translate\(locale, `([\w.]+\.)\$\{/)?.[1] ?? '';
    const check = (key: string, shown = key) => { checked++; if (get(base + key) === undefined) missing.add(`${file}: ${base}${shown}`); };
    const key = base ? /['"`]([a-zA-Z]\w*(?:\.\w+)*)['"`]/g : /['"`]([a-zA-Z]\w*(?:\.\w+)+)['"`]/g;
    for (const [, literal] of source.matchAll(/\bt\(\s*(['"`][\w.]+['"`])/g)) for (const [, k] of literal.matchAll(key)) check(k);
    // The two results of t(x ? 'a.b' : 'a.c')
    for (const [, results] of source.matchAll(/\bt\([^()'"`]*\?\s*(['"`][\w.]+['"`]\s*:\s*['"`][\w.]+['"`])/g)) for (const [, k] of results.matchAll(key)) check(k);
    for (const [, prefix] of source.matchAll(/\bt\(\s*`([a-zA-Z]\w*(?:\.\w+)*)\.\$\{/g)) check(prefix, `${prefix}.*`);
  }
  expect(checked).toBeGreaterThan(1000);
  expect([...missing]).toEqual([]);
});
