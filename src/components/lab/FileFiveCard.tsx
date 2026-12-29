/** @jsxImportSource preact */
/** "Your file in five numbers": a compact first result shown as soon as a file is decoded and measured. Local only. */
import { useMemo } from 'preact/hooks';
import type { Codec, Container, Locale, LoudnessReport } from '../../contracts';
import { translate, formatDb, formatFixed } from '../../lib/i18n';
import { bandEdge, type AveragedSpectrum } from '../../lib/dsp/avgspec';
import { channelsVerdict, hasFlatTops, loudnessVerdict, peakVerdict, rangeVerdict, storageVerdict, type Verdict } from './verdict';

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

export default function FileFiveCard({ locale, loud, loudError, spec, specError, float, descriptor, sampleRate, origin }: {
  /** What is known about earlier lossy encoding of a lossless file. */
  origin?: { text: string; onOpen?: () => void };
  locale: Locale; descriptor: { codec: Codec; container: Container }; sampleRate: number; loud: LoudnessReport | null | undefined; loudError?: string; spec: AveragedSpectrum | null | undefined; specError?: string; float: Float32Array[];
}) {
  const t = (k: string) => translate(locale, `engResults.five.${k}`);
  const width = useMemo(() => stereoWidth(float), [float]);
  const edge = spec ? bandEdge(spec.freqs, spec.db) : null;
  const na = t('unavailable');
  // `null` is a finished measurement without a result: the file is shorter than the measurement needs.
  const level = (value: (report: LoudnessReport) => string) =>
    loud ? loud.samplePeakDbfs <= -190 ? t('silent') : value(loud) : loudError ? na : loud === null ? t('tooShort') : t('pending');
  const silent = loud && loud.samplePeakDbfs <= -190;
  const band = edge ? `${formatFixed(edge / 1000, 1, locale)} kHz` : edge === 0 ? t(silent ? 'silent' : 'noBand')
    : specError ? na : spec === null ? t('tooShort') : t('pending');
  const fmt = (v: number, d: number) => formatFixed(v, d, locale);
  const say = (v: Verdict) => translate(locale, `engResults.five.verdict.${v.key}`, v.params);
  const flat = useMemo(() => hasFlatTops(float), [float]);
  const pending = translate(locale, 'engResults.five.verdict.pending');
  const loudDone = loud !== undefined || !!loudError, specDone = spec !== undefined || !!specError;
  const measuredLoud = loud ? loud.samplePeakDbfs > -190 : false;
  const storage = storageVerdict(descriptor.codec, descriptor.container);
  const verdicts: [string, string][] = [
    ['loudness', loud ? (loud.samplePeakDbfs <= -190 ? t('silent') : say(loudnessVerdict(loud.integratedLufs, fmt))) : loud === null ? t('tooShort') : loudError ? say({ key: 'loudNone' }) : pending],
    ['peaks', measuredLoud ? say(peakVerdict(loud!.truePeakDbtp, flat, fmt)) : loud ? t('silent') : loud === null ? t('tooShort') : loudError ? na : pending],
    ['range', edge ? say(rangeVerdict(edge, sampleRate, fmt)) : edge === 0 ? (silent ? t('silent') : say({ key: 'rangeNone' })) : spec === null ? t('tooShort') : specError ? na : pending],
    ['channels', say(channelsVerdict(float.length, width))],
    ...(storage ? [['file', say(storage)] as [string, string]] : []),
  ];
  const step = !loudDone ? 'stepLoudness' : !specDone ? 'stepSpectrum' : 'stepDone';
  const stepsDone = 1 + Number(loudDone) + Number(specDone);
  const items: { name: string; num: string; text: string }[] = [
    { name: t('loudness'), num: level((r) => r.integratedLufs === null ? na : formatDb(r.integratedLufs, 'LUFS', locale)), text: t('loudnessText') },
    { name: t('peak'), num: level((r) => formatDb(r.truePeakDbtp, 'dBTP', locale, 1, false)), text: loud && loud.truePeakDbtp > 0 ? t('peakHot') : t('peakText') },
    { name: t('band'), num: band, text: t(float.length > 1 ? 'bandMidText' : 'bandText') },
    { name: t('width'), num: width === null ? na : `${Math.round(width * 100)}%`, text: width !== null && width < 0.005 ? t('widthMono') : t('widthText') },
    { name: t('dynamics'), num: level((r) => formatDb(r.crestFactorDb, 'dB', locale, 1, false)), text: t('dynamicsText') },
  ];
  return (
    <section class="panel five" aria-labelledby="five-title" data-testid="file-five">
      <div class="five__head"><h2 id="five-title" tabIndex={-1}>{t('title')}</h2><p class="small five__local">{t('local')}</p></div>
      <div class="five__prog">
        <progress max={3} value={stepsDone} aria-label={translate(locale, 'engResults.five.verdict.title')} />
        <span class="small" role="status">{step === 'stepDone' ? translate(locale, 'engResults.five.verdict.stepDone') : translate(locale, 'engResults.five.verdict.stepTitle', { n: stepsDone, step: translate(locale, `engResults.five.verdict.${step}`) })}</span>
      </div>
      <div class="five__verdict" data-testid="file-verdict">
        <h3 class="five__vh">{translate(locale, 'engResults.five.verdict.title')}</h3>
        <ul>{verdicts.map(([k, text]) => <li><b>{translate(locale, `engResults.five.verdict.${k}`)}</b><span>{text}</span></li>)}
          {origin && <li><b>{translate(locale, 'engResults.five.verdict.origin')}</b><span>{origin.text}{origin.onOpen && <> <button type="button" class="linklike" onClick={origin.onOpen}>{translate(locale, 'lab.originCheck')}</button></>}</span></li>}
        </ul>
      </div>
      <ul class="five__list">
        {items.map((i) => <li><span class="five__name">{i.name}</span><span class="five__num">{i.num}</span><span class="five__txt">{i.text}</span></li>)}
      </ul>
    </section>
  );
}
