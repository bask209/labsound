/** @jsxImportSource preact */
/**
 * Digital volume vs bit depth (signature interaction of the Hardware room).
 * Path simulated on the real samples: volume turned down in software by A dB → quantized to the output
 * bit depth (16 or 24, TPDF dither or plain rounding) → turned back up by A dB, as the analogue amplifier
 * would after a fixed-gain DAC. Both versions are played at the same level, so only the noise and
 * distortion added by the digital volume differ. The SNR shown is measured on the exact output samples.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import Predict from '../engage/Predict';
import { stampRoom } from '../../lib/engagement/progress';
import ClipOptions, { ClipCredit } from '../ClipOptions';
import type { DecodedAudio, Locale } from '../../contracts';
import { translate, formatFixed } from '../../lib/i18n';
import { type Clip, forListening } from '../../lib/state/library';
import ClipLoadStatus from '../ClipLoadStatus';
import { useClipLoad } from '../useClipLoad';
import { digitalVolumePath } from './digitalVolumePath';
import { useComparisonPlayback } from '../useComparisonPlayback';
import { useManifest } from '../useManifest';
import ManifestError from '../ManifestError';

const PLAY_DB = -6;
const PREFIX_SECONDS = 2;

/** Both sides of one comparison and its measurement, always from the same samples. */
interface Pair {
  key: string;
  /** Only the first seconds of the recording: playable, but its measurement is not shown. */
  partial: boolean;
  prepared: Record<'D' | 'V', { audio: DecodedAudio; gain: number }>;
  snrDb: number | null;
}

export default function DigitalVolume({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const manifest = useManifest(forListening); const clips = manifest.clips;
  const [clipId, setClipId] = useState('piano-nocturne');
  const [att, setAtt] = useState(48);
  const [pending, setPending] = useState(48);
  const [bits, setBits] = useState(16);
  const [dither, setDither] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const load = useClipLoad(clips.find((c) => c.id === clipId), PREFIX_SECONDS);
  const src = load.full ?? load.prefix;
  const key = `${clipId}|${att}|${bits}|${dither}`;
  const [latest, setLatest] = useState<Pair | null>(null);
  const [pair, setPair] = useState<Pair | null>(null);
  const { now, active, hear, stop, reset } = useComparisonPlayback('digital-volume', pair?.prepared ?? null, setErr, pair?.partial);
  useLayoutEffect(() => { reset(); setLatest(null); setPair(null); setErr(null); }, [clipId]);
  useEffect(() => {
    if (!src) return;
    let live = true;
    const done = ({ out, snrDb }: ReturnType<typeof digitalVolumePath>) => {
      if (!live) return;
      const side = (float: Float32Array[]) => ({
        audio: { sourceId: 'digital-volume', sampleRate: src.sampleRate, channels: float.length, frames: float[0].length, float, bitsPerSample: null },
        gain: PLAY_DB,
      });
      setLatest({ key, partial: src === load.prefix, prepared: { D: side(src.float), V: side(out) }, snrDb });
    };
    const job: Parameters<typeof digitalVolumePath> = [src.float, att, bits, dither];
    const here = () => { if (live) done(digitalVolumePath(...job)); };
    let worker: Worker | undefined;
    try {
      worker = new Worker(new URL('./volume.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => done(data);
      worker.onerror = here;
      worker.postMessage(job);
    } catch { here(); }
    return () => { live = false; worker?.terminate(); };
  }, [src, key]);
  // A new setting replaces what is playing; the whole recording under the same setting waits for Stop.
  const waiting = active && !!latest && latest !== pair && latest.key === pair?.key;
  useEffect(() => { if (latest && !waiting) setPair(latest); }, [latest, waiting]);

  const compared = useRef<{ key: string; sides: Set<'D' | 'V'> }>({ key: '', sides: new Set() });
  const [reveal, setReveal] = useState('');
  useEffect(() => {
    if (!now || !pair) return;
    if (compared.current.key !== pair.key) compared.current = { key: pair.key, sides: new Set() };
    compared.current.sides.add(now);
    if (compared.current.sides.size === 2) {
      setReveal(pair.key);
      stampRoom('exhibit.hardware');
    }
  }, [now]);

  const ready = pair?.key === key;
  const measured = ready && !pair.partial;
  const eff = Math.max(0, bits - att / 6.02);
  const pct = (b: number) => `${Math.min(100, (b / 24) * 100)}%`;
  const bar = useRef<HTMLSpanElement>(null), full = useRef<HTMLSpanElement>(null);
  useEffect(() => { if (bar.current) bar.current.style.width = pct(eff); if (full.current) full.current.style.width = pct(bits); }, [eff, bits]);

  return (
    <section class="panel dv" aria-labelledby="dv-title">
      <h2 id="dv-title" class="visually-hidden">{t('hardware.dvTitle')}</h2>
      <div class="rooms-b-opener">
        <Predict locale={locale} question={t('engRoomsB.hardware.question')} options={[
          { id: 'amp', label: t('engRoomsB.hardware.amp') },
          { id: 'software', label: t('engRoomsB.hardware.software') },
        ]} correct={att > 0 ? 'software' : undefined} revealed={ready && reveal === key}>
          {t('engRoomsB.hardware.reveal', { db: formatFixed(att, 0, locale), bits: formatFixed(eff, 1, locale) })}
        </Predict>
        <div class="rooms-b-console">
          <p class="rooms-b-cue">{t('engRoomsB.hardware.compare')}</p>
          <figure class="dv__fig">
            <div class="dv__meter" aria-hidden="true"><span ref={full} class="dv__full" /><span ref={bar} class="dv__eff" /></div>
            <svg class="dv__bit-picture" viewBox="0 0 240 56" preserveAspectRatio="none" aria-hidden="true">
              <rect class="dv__bit-bed" width="240" height="56" />
              <rect class="dv__bit-output" width={bits * 10} height="56" />
              <rect class="dv__bit-effective" width={eff * 10} height="56" />
              <path class="dv__bit-divisions" d={Array.from({ length: 23 }, (_, i) => `M${(i + 1) * 10} 0v56`).join(' ')} vector-effect="non-scaling-stroke" />
            </svg>
            <figcaption class="small">{t('hardware.dvMeter', { bits })}</figcaption>
          </figure>
          <div class="rooms-b-transport">
            <button type="button" class="btn btn--solid" aria-pressed={now === 'D'} disabled={!ready && now !== 'D'}
              onClick={() => (now === 'D' ? stop() : hear('D'))}>{now === 'D' ? t('loudness.warStop') : t('hardware.dvHearDirect')}</button>
            <button type="button" class="btn btn--solid" aria-pressed={now === 'V'} disabled={!ready && now !== 'V'}
              onClick={() => (now === 'V' ? stop() : hear('V'))}>{now === 'V' ? t('loudness.warStop') : t('hardware.dvHearVol')}</button>
          </div>
          <ClipLoadStatus locale={locale} load={load} seconds={PREFIX_SECONDS} ready={ready} waiting={waiting} />
          <p class="small note note--safety">{t('safety.short')}</p>
        </div>
      </div>
      <p class="rooms-b-explanation">{t('hardware.dvIntro')}</p>
      <div class="lw__controls">
        <div class="field"><label for="dv-clip">{t('samples.choose')}</label>
          <select id="dv-clip" value={clipId} onChange={(e) => setClipId((e.target as HTMLSelectElement).value)}><ClipOptions clips={clips} locale={locale} /></select></div>
        <div class="field lw__drive"><label for="dv-att">{t('hardware.dvAtt')}</label>
          <div class="room-range"><input id="dv-att" type="range" min="0" max="72" step="6" value={pending} aria-valuetext={`−${formatFixed(pending, 0, locale)} dB`}
            onInput={(e) => setPending(+(e.target as HTMLInputElement).value)} onChange={(e) => setAtt(+(e.target as HTMLInputElement).value)} /><output aria-live="off" for="dv-att">{formatFixed(-pending, 0, locale)} dB</output></div></div>
        <fieldset class="dv__bits"><legend>{t('hardware.dvBits')}</legend>
          {[16, 24].map((b) => <label><input type="radio" name="dv-bits" checked={bits === b} onChange={() => setBits(b)} /> {b}-bit</label>)}</fieldset>
        <label class="lw__switch"><input type="checkbox" checked={dither} onChange={(e) => setDither((e.target as HTMLInputElement).checked)} /> <span>{t('hardware.dvDither')}</span></label>
      </div>
      <ClipCredit clip={clips.find((clip) => clip.id === clipId)} locale={locale} />
      <dl class="lw__nums dv__nums" data-depth-min="understand">
        <div><dt>{t('hardware.dvEff')}</dt><dd>{formatFixed(eff, 1, locale)} bit</dd></div>
        <div><dt>{t('hardware.dvSnr')}</dt><dd>{!measured ? '…' : pair.snrDb === null ? '—' : pair.snrDb === Infinity ? t('hardware.dvIdentical') : `${formatFixed(pair.snrDb, 1, locale)} dB`}</dd></div>
      </dl>
      <p class="dv__verdict" aria-live="polite" role="status">{!measured ? load.error ? '' : t('loudness.warMeasuring') : t(bits === 24 ? (eff >= 16 ? 'hardware.dvVerdict24' : 'hardware.dvVerdict24Low') : eff < 10 ? 'hardware.dvVerdictBad' : 'hardware.dvVerdictOk', { db: formatFixed(att, 0, locale), b: formatFixed(eff, 1, locale) })}</p>
      <p class="small" data-depth-min="understand"><span class="evidence" data-e="measured">{t('common.measured')}</span> {t('hardware.dvMethod')}</p>
      <ManifestError locale={locale} load={manifest} />
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
    </section>
  );
}
