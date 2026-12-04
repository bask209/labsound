// Generate the plain-text notices from the public manifest after updating its metadata.
import { readFileSync, writeFileSync } from 'node:fs';

const audio = new URL('../../public/audio/', import.meta.url);
const { clips } = JSON.parse(readFileSync(new URL('manifest.json', audio), 'utf8'));
const dsd = JSON.parse(readFileSync(new URL('dsd/manifest.json', audio), 'utf8'));
const real = clips.filter((clip) => clip.kind);
const procedural = clips.filter((clip) => !clip.kind);
const title = 'LabSound audio credits / Créditos de audio de LabSound';

function creditLines(clip) {
  const credit = clip.credit;
  if (credit) {
    return [clip.id, credit.text.en, `Original recording: ${credit.sourceUrl}`,
      `${credit.licenseLabel}: ${credit.licenseUrl.en}`, '',
      credit.text.es, `Grabación original: ${credit.sourceUrl}`,
      `${credit.licenseLabel}: ${credit.licenseUrl.es}`];
  }
  const license = clip.license === 'PD' ? 'Public Domain Mark 1.0' : clip.license;
  return [clip.id, clip.attribution, `Source / Fuente: ${clip.sourcePage}`, `${license}: ${clip.licenseUrl}`];
}

const blocks = [
  title,
  ...real.map((clip) => creditLines(clip).join('\n')),
  ['Procedural recordings / Grabaciones generadas por LabSound',
    'LabSound contributors / Colaboradores de LabSound',
    `CC0 1.0: ${procedural[0].licenseUrl}`, ...procedural.map(({ id }) => id)].join('\n'),
  ['DSD64 fixtures / Muestras DSD64',
    'LabSound contributors / Colaboradores de LabSound',
    `CC0 1.0: ${procedural[0].licenseUrl}`, ...dsd.fixtures.map(({ id }) => `dsd/${id}`)].join('\n'),
];
writeFileSync(new URL('CREDITS.txt', audio), blocks.join('\n\n') + '\n');
for (const clip of real.filter(({ credit }) => credit)) {
  writeFileSync(new URL(`${clip.id}/LICENSE.txt`, audio), [
    title, 'Keep this notice with any copy of these LabSound audio files.',
    'Conserva este aviso con cualquier copia de estos archivos de audio de LabSound.',
    '', ...creditLines(clip), '',
  ].join('\n'));
}
