import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { dist, emittedInventory, root, sha256 } from './inventory.mjs';

function packageNotice({ name, version, license, dir }) {
  const files = readdirSync(dir).sort();
  const licenseFile = files.find((file) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(file));
  if (!licenseFile) throw new Error(`Missing license text for ${name}@${version}`);
  let text = readFileSync(join(dir, licenseFile), 'utf8').trim();
  if (name === 'vite') {
    const end = text.indexOf('\n# Licenses of bundled dependencies');
    if (end === -1) throw new Error('Cannot locate the Vite core license');
    text = text.slice(0, end).trimEnd();
  }
  for (const file of files.filter((file) => /^notice(\.(md|txt))?$/i.test(file))) {
    text += `\n\n${readFileSync(join(dir, file), 'utf8').trim()}`;
  }
  return { name, version, license, text };
}

// Corresponding source for the codec libraries in the upstream, prebuilt WASM.
const codecLibraries = {
  'mp3.wasm': [
    {
      name: 'LAME',
      version: '3.100 (98db548)',
      license: 'GNU Library General Public License v2',
      file: 'LGPL-2.0.txt',
      credit: 'Copyright the LAME project and its contributors. See AUTHORS and COPYING in its source archive.',
    },
  ],
  'ogg.wasm': [
    {
      name: 'libogg',
      version: 'bada457',
      license: 'BSD-3-Clause',
      file: 'libogg-COPYING.txt',
      credit: 'https://github.com/xiph/ogg/tree/bada45718453ac27b56773ae663f7e65112f6a6e',
    },
    {
      name: 'libvorbis',
      version: '1.3.7 (0657aee)',
      license: 'BSD-3-Clause',
      file: 'libvorbis-COPYING.txt',
      credit: 'https://github.com/xiph/vorbis/tree/0657aee69dec8508a0011f47f3b69d7538e9d262',
    },
  ],
};

const codecArchives = ['lame-3.100-wme-98db548.tar.gz', 'wasm-media-encoders-0.7.0-src.tar.gz'];
const heading = ({ name, version, license }) => `${name} ${version} — ${license}`;

function archiveNotices(rootDirectory, distDirectory, codecs) {
  const source = join(rootDirectory, 'public/sources');
  const deployed = join(distDirectory, 'sources');
  if (!codecs.size && !existsSync(source) && !existsSync(deployed)) return [];

  // The published source README is the independent digest manifest.
  const readme = readFileSync(join(source, 'README.txt'), 'utf8');
  const lines = readme.split(/\r?\n/);
  const archives = codecArchives.map((archive) => {
    const line = lines.indexOf(archive);
    const hash = line >= 0 && lines[line + 1]?.match(/^\s+sha256 ([a-f0-9]{64})$/)?.[1];
    if (!hash) throw new Error(`Missing published SHA-256 for ${archive}`);
    for (const directory of [deployed, source]) {
      const path = join(directory, archive);
      if (sha256(readFileSync(path)) !== hash) throw new Error(`${path} differs from its published SHA-256`);
    }
    return { archive, hash };
  });
  if (readFileSync(join(deployed, 'README.txt'), 'utf8') !== readme) {
    throw new Error('The distributed sources/README.txt differs from its published source');
  }
  return archives;
}

export function renderNotices({ rootDirectory = root, distDirectory = dist, ...trace } = {}) {
  const inventory = emittedInventory({ rootDirectory, distDirectory, ...trace });
  const components = inventory.packages.map(packageNotice);
  const wrapper = inventory.packages.find(({ name }) => name === 'wasm-media-encoders');
  for (const binary of inventory.codecs) {
    const libraries = codecLibraries[binary];
    if (!libraries || wrapper?.version !== '0.7.0') {
      throw new Error(`Update corresponding source and notices for ${binary} in wasm-media-encoders ${wrapper?.version}`);
    }
    for (const { name, version, license, credit, file } of libraries) {
      const licenseText = readFileSync(join(rootDirectory, 'scripts/notices', file), 'utf8')
        .replaceAll('\t', '    ').replace(/[ \t]+$/gm, '').trim();
      components.push({ name, version, license, text: `Included in ${binary}. ${credit}\n\n${licenseText}` });
    }
  }
  components.sort((a, b) => heading(a).localeCompare(heading(b), 'en'));

  const archiveNotes = archiveNotices(rootDirectory, distDirectory, inventory.codecs);
  const markdown = [
    '# Third-party notices',
    'LabSound is licensed under Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE), published on the site as [/LICENSE.txt](https://labsound.org/LICENSE.txt) and [/NOTICE.txt](https://labsound.org/NOTICE.txt).',
    'This inventory covers third-party code and fonts shipped by the production build. The [sample credits](docs/SAMPLES.md) document CC0, public-domain and CC BY 3.0 recordings.',
    'See the [model weights, model cards and training-source credits](scripts/notices/model-licenses.txt).',
    ...(archiveNotes.length ? [
      'See the [codec source and rebuild instructions](public/sources/README.txt).',
      archiveNotes.map(({ archive, hash }) => `- [${archive}](public/sources/${archive}) (SHA-256 \`${hash}\`)`).join('\n'),
    ] : []),
    ...components.map((component) => `## ${heading(component)}\n\n\`\`\`text\n${component.text}\n\`\`\``),
  ].join('\n\n') + '\n';
  const plainText = [
    'LabSound third-party notices',
    'LabSound is licensed under Apache-2.0. See /LICENSE.txt and /NOTICE.txt.',
    'This inventory covers third-party code and fonts shipped by the production build.\nSample credits for CC0, public-domain and CC BY 3.0 recordings: /audio/CREDITS.txt',
    'Model weights, model cards and training-source credits: /models/LICENSES.txt',
    ...(archiveNotes.length ? [
      'Codec source and rebuild instructions: /sources/README.txt',
      archiveNotes.map(({ archive, hash }) => `/sources/${archive}\nSHA-256 ${hash}`).join('\n\n'),
    ] : []),
    ...components.map((component) => `${'='.repeat(72)}\n${heading(component)}\n${'='.repeat(72)}\n\n${component.text}`),
  ].join('\n\n') + '\n';

  return { markdown, plainText, components: components.length, chunks: inventory.chunks };
}
