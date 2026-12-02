// Writes public/third-party-licenses.txt: full license texts of every third-party package shipped to browsers.
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const SHIPPED = ['astro', 'preact', 'three', '@fontsource-variable/unbounded', '@fontsource-variable/onest', 'wasm-media-encoders'];
let out = 'LabSound ships the following third-party software. LabSound itself is Apache-2.0 (see LICENSE in the source repository).\n';
for (const name of SHIPPED) {
  const dir = join('node_modules', name);
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const lic = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f));
  if (!lic) throw new Error(`no license file for ${name}`);
  out += `\n${'='.repeat(72)}\n${name} ${pkg.version} — ${pkg.license}\n${pkg.homepage || ''}\n${'='.repeat(72)}\n\n${readFileSync(join(dir, lic), 'utf8').trim()}\n`;
}
// Codec libraries compiled into wasm-media-encoders' mp3.wasm / ogg.wasm (loaded unmodified, only when a visitor encodes).
const CODECS = [
  ['LAME 3.100 (in wasm-media-encoders mp3.wasm)', 'GNU Library General Public License v2', 'Corresponding source, build scripts and rebuild instructions: /sources/README.txt (LAME as pinned by wasm-media-encoders v0.7.0: upstream 3.100 + one commit)', 'Copyright the LAME project and its contributors; see AUTHORS and COPYING in the source distribution.', 'scripts/notices/LGPL-2.0.txt'],
  ['libvorbis 1.3.7 and libogg (in wasm-media-encoders ogg.wasm)', 'BSD-3-Clause', 'https://downloads.xiph.org/releases/vorbis/libvorbis-1.3.7.tar.xz', '', 'scripts/notices/libvorbis-COPYING.txt'],
];
for (const [name, lic, src, copy, file] of CODECS) {
  out += `\n${'='.repeat(72)}\n${name} — ${lic}\n${src}\n${'='.repeat(72)}\n\n${copy ? copy + '\n\n' : ''}${readFileSync(file, 'utf8').trim()}\n`;
}
writeFileSync('public/third-party-licenses.txt', out);
console.log(`third-party notices: ${SHIPPED.length} packages + ${CODECS.length} codec libraries`);
