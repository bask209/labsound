// Writes public/third-party-licenses.txt: full license texts of every third-party package shipped to browsers.
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const SHIPPED = ['astro', 'preact', 'three', '@fontsource-variable/unbounded', '@fontsource-variable/onest'];
let out = 'LabSound ships the following third-party software. LabSound itself is Apache-2.0 (see LICENSE in the source repository).\n';
for (const name of SHIPPED) {
  const dir = join('node_modules', name);
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const lic = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f));
  if (!lic) throw new Error(`no license file for ${name}`);
  out += `\n${'='.repeat(72)}\n${name} ${pkg.version} — ${pkg.license}\n${pkg.homepage || ''}\n${'='.repeat(72)}\n\n${readFileSync(join(dir, lic), 'utf8').trim()}\n`;
}
writeFileSync('public/third-party-licenses.txt', out);
console.log(`third-party notices: ${SHIPPED.length} packages`);
