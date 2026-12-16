/** @jsxImportSource preact */
/** "Your file in five numbers": a compact first result shown as soon as a file is decoded and measured. Local only. */
import { useMemo } from 'preact/hooks';
import type { Locale, LoudnessReport } from '../../contracts';
import { translate, formatDb, formatFixed } from '../../lib/i18n';
import { bandEdge, type AveragedSpectrum } from '../../lib/dsp/avgspec';

/** Side-to-mid level ratio as a 0..1 width (0 = mono). Strided so long files stay instant. */
export function stereoWidth(float: Float32Array[]): number | null {
  if (float.length < 2) return null;
  const [l, r] = float, n = Math.min(l.length, r.length);
  if (n === 0) return null;
  const stride = Math.max(1, Math.floor(n / 400_000));
  let m = 0, s = 0;
  for (let i = 0; i < n; i += stride) { const a = (l[i] + r[i]) / 2, b = (l[i] - r[i]) / 2; m += a * a; s += b * b; }
  if (m + s === 0) return 0;
  return Math.min(1, Math.sqrt(s / Math.max(m, 1e-20)));
}

export default function FileFiveCard({ locale, loud, spec, float }: { locale: Locale; loud: LoudnessReport | null | undefined; spec: AveragedSpectrum | null | undefined; float: Float32Array[] }) {
  const t = (k: string) => translate(locale, `engResults.five.${k}`);
  const width = useMemo(() => stereoWidth(float), [float]);
  const edge = spec ? bandEdge(spec.freqs, spec.db) : null;
  const na = t('unavailable');
  const items: { name: string; num: string; text: string }[] = [
    { name: t('loudness'), num: loud ? formatDb(loud.integratedLufs, 'LUFS', locale) : t('pending'), text: t('loudnessText') },
    { name: t('peak'), num: loud ? formatDb(loud.truePeakDbtp, 'dBTP', locale, 1, false) : t('pending'), text: loud && loud.truePeakDbtp > 0 ? t('peakHot') : t('peakText') },
    { name: t('band'), num: edge ? `${formatFixed(edge / 1000, 1, locale)} kHz` : spec === undefined ? t('pending') : na, text: t('bandText') },
    { name: t('width'), num: width === null ? na : `${Math.round(width * 100)}%`, text: width !== null && width < 0.005 ? t('widthMono') : t('widthText') },
    { name: t('dynamics'), num: loud ? formatDb(loud.crestFactorDb, 'dB', locale, 1, false) : t('pending'), text: t('dynamicsText') },
  ];
  return (
    <section class="panel five" aria-labelledby="five-title" data-testid="file-five">
      <div class="five__head"><h2 id="five-title">{t('title')}</h2><p class="small five__local">{t('local')}</p></div>
      <ul class="five__list">
        {items.map((i) => <li><span class="five__name">{i.name}</span><span class="five__num">{i.num}</span><span class="five__txt">{i.text}</span></li>)}
      </ul>
    </section>
  );
}
