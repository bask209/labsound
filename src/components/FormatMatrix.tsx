/** @jsxImportSource preact */
import { useState } from 'preact/hooks';
import type { Locale } from '../contracts';
import { translate, formatRate } from '../lib/i18n';

type Sup = 'native' | 'nativePcm' | 'convert' | 'browser' | 'none';
interface Row { format: string; sup: Sup; ver: 'exact' | 'pcmExact' | 'e2e' | 'dsd' | 'none'; probe?: string }
const ROWS: Row[] = [
  { format: 'WAV / RF64 (PCM 8–32-bit int, 32/64-bit float)', sup: 'nativePcm', ver: 'pcmExact' },
  { format: 'AIFF / AIFC (NONE, sowt, fl32)', sup: 'nativePcm', ver: 'pcmExact' },
  { format: 'FLAC (4–32-bit, 1–8 ch, MD5 + CRC)', sup: 'native', ver: 'exact' },
  { format: 'MP3', sup: 'browser', ver: 'e2e', probe: '/audio/piano-nocturne/mp3-128.mp3' },
  { format: 'AAC-LC (M4A)', sup: 'browser', ver: 'none', probe: '/audio/piano-nocturne/aac-128.m4a' },
  { format: 'Opus (Ogg)', sup: 'browser', ver: 'e2e', probe: '/audio/piano-nocturne/opus-64.opus' },
  { format: 'Vorbis (Ogg)', sup: 'browser', ver: 'none', probe: '/audio/piano-nocturne/vorbis-q3.ogg' },
  { format: 'ALAC (M4A, 1–2 ch)', sup: 'native', ver: 'exact' },
  { format: 'WavPack (.wv, 1–2 ch)', sup: 'native', ver: 'exact' },
  { format: 'DSF / DFF (DSD64–512, uncompressed, 1–2 ch)', sup: 'convert', ver: 'dsd' },
];

export default function FormatMatrix({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [here, setHere] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    const { decodeFile } = await import('../lib/audio/decode');
    for (const r of ROWS.filter((x) => x.probe)) {
      try {
        const bytes = new Uint8Array(await (await fetch(r.probe!)).arrayBuffer());
        const a = await decodeFile(bytes);
        setHere((h) => ({ ...h, [r.format]: t('quality.here.ok', { rate: formatRate(a.sampleRate, locale) }) }));
      } catch { setHere((h) => ({ ...h, [r.format]: t('quality.here.fail') })); }
    }
    setBusy(false);
  }
  return (
    <div class="fm">
      <p>{t('quality.formatsIntro')}</p>
      <button type="button" class="btn" onClick={run} disabled={busy}>{busy ? t('common.loading') : t('quality.formatsRun')}</button>
      <div class="table-wrap" role="region" tabIndex={0} aria-label={t('quality.formatsTitle')}><table class="data fm__table">
        <thead><tr><th scope="col">{t('quality.colFormat')}</th><th scope="col">{t('quality.colDecode')}</th><th scope="col">{t('quality.colVerified')}</th><th scope="col">{t('quality.colHere')}</th></tr></thead>
        <tbody>{ROWS.map((r) => (
          <tr data-sup={r.sup}>
            <th scope="row">{r.format}</th><td>{t(`quality.sup.${r.sup}`)}</td><td>{t(`quality.ver.${r.ver}`)}</td>
            <td>{r.sup === 'native' ? t('quality.here.na') : r.sup === 'none' ? '—' : here[r.format] ?? t('quality.here.untested')}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}
