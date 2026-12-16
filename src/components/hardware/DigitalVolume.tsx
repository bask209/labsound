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
import { loadManifest, loadVariant, type Clip, forListening } from '../../lib/state/library';
import { quantize } from '../../lib/dsp/quantize';
import { useComparisonPlayback } from '../useComparisonPlayback';

export function digitalVolumePath(ch: Float32Array[], attDb: number, bits: number, dither: boolean, seed = 1) {
  const down = 10 ** (-attDb / 20), up = 1 / down;
  let se = 0, ss = 0;
  const out = ch.map((c, k) => {
    const q = quantize(Float64Array.from(c, (v) => v * down), bits, { dither: dither ? 'tpdf' : 'none', seed: seed + k }).y;
    const y = new Float32Array(c.length);
    for (let i = 0; i < c.length; i++) { y[i] = q[i] * up; const e = y[i] - c[i]; se += e * e; ss += c[i] * c[i]; }
    return y;
  });
  // Signal-to-error ratio: +∞ for identical samples, null when there is no signal (never an invented floor).
  return { out, snrDb: ss === 0 ? null : se === 0 ? Infinity : 10 * Math.log10(ss / se) };
}

const PLAY_DB = -6;

export default function DigitalVolume({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [clips, setClips] = useState<Clip[]>([]);
  const [clipId, setClipId] = useState('piano-nocturne');
  const [src, setSrc] = useState<{ ch: Float32Array[]; rate: number } | null>(null);
  const [att, setAtt] = useState(48);
  const [pending, setPending] = useState(48);
  const [bits, setBits] = useState(16);
  const [dither, setDither] = useState(true);
  const [snr, setSnr] = useState<{ db: number | null; key: string } | null>(null);
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const job = useRef(0);
  const [prepared, setPrepared] = useState<Record<'D' | 'V', { audio: DecodedAudio; gain: number }> | null>(null);
  const { now, hear, stop, reset } = useComparisonPlayback('digital-volume', prepared, setErr);

  useEffect(() => { loadManifest().then((m) => setClips(m.clips.filter(forListening))).catch(() => setErr('E_INTERNAL')); }, []);
  useLayoutEffect(() => {
    const clip = clips.find((c) => c.id === clipId); if (!clip) return;
    const request = new AbortController();
    job.current++;
    reset();
    setBusy(true); setSrc(null); setPrepared(null); setSnr(null); setErr(null);
    loadVariant(clip, clip.variants.find((v) => v.id === 'flac')!, request.signal)
      .then((a) => { if (!request.signal.aborted) setSrc({ ch: a.float, rate: a.sampleRate }); })
      .catch((e) => { if (!request.signal.aborted) { setErr(e?.code ?? 'E_DECODE_FAILED'); setBusy(false); } });
    return () => request.abort();
  }, [clips, clipId]);
  useEffect(() => {
    if (!src) return;
    const id = ++job.current; setBusy(true);
    (async () => {
      await new Promise((r) => setTimeout(r, 20));
      if (id !== job.current) return;
      const { out, snrDb } = digitalVolumePath(src.ch, att, bits, dither);
      const side = (float: Float32Array[]) => ({
        audio: { sourceId: 'digital-volume', sampleRate: src.rate, channels: float.length, frames: float[0].length, float, bitsPerSample: null },
        gain: PLAY_DB,
      });
      setPrepared({ D: side(src.ch), V: side(out) });
      setSnr({ db: snrDb, key: `${att}|${bits}|${dither}` }); setBusy(false);
    })();
    return () => { if (id === job.current) job.current++; };
  }, [src, att, bits, dither]);

  const compared = useRef<{ pair: typeof prepared; sides: Set<'D' | 'V'> }>({ pair: null, sides: new Set() });
  const [reveal, setReveal] = useState<typeof prepared>(null);
  const [stamped, setStamped] = useState(false);
  useEffect(() => {
    if (!now || !prepared) return;
    if (compared.current.pair !== prepared) compared.current = { pair: prepared, sides: new Set() };
    compared.current.sides.add(now);
    if (compared.current.sides.size === 2) {
      setReveal(prepared);
      if (stampRoom('exhibit.hardware')) setStamped(true);
    }
  }, [now]);

  const ready = !busy && snr?.key === `${att}|${bits}|${dither}`;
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
        ]} correct={att > 0 ? 'software' : undefined} revealed={ready && reveal !== null && reveal === prepared}>
          {t('engRoomsB.hardware.reveal', { db: formatFixed(att, 0, locale), bits: formatFixed(eff, 1, locale) })}
        </Predict>
        <div class="rooms-b-console">
          <p class="rooms-b-cue">{t('engRoomsB.hardware.compare')}</p>
          <figure class="dv__fig">
            <div class="dv__meter" aria-hidden="true"><span ref={full} class="dv__full" /><span ref={bar} class="dv__eff" /></div>
            <figcaption class="small">{t('hardware.dvMeter', { bits })}</figcaption>
          </figure>
          <div class="rooms-b-transport">
            <button type="button" class="btn btn--solid" aria-pressed={now === 'D'} disabled={!ready && now !== 'D'}
              onClick={() => (now === 'D' ? stop() : hear('D'))}>{now === 'D' ? t('loudness.warStop') : t('hardware.dvHearDirect')}</button>
            <button type="button" class="btn btn--solid" aria-pressed={now === 'V'} disabled={!ready && now !== 'V'}
              onClick={() => (now === 'V' ? stop() : hear('V'))}>{now === 'V' ? t('loudness.warStop') : t('hardware.dvHearVol')}</button>
          </div>
          <p class="small rooms-b-status" aria-live="polite" data-stamped={stamped}>
            {stamped ? t('engCore.passport.stamped') : busy ? t('loudness.warMeasuring') : ''}
          </p>
          <p class="small note note--safety">{t('safety.short')}</p>
        </div>
      </div>
      <p>{t('hardware.dvIntro')}</p>
      <div class="lw__controls">
        <div class="field"><label for="dv-clip">{t('samples.choose')}</label>
          <select id="dv-clip" value={clipId} onChange={(e) => setClipId((e.target as HTMLSelectElement).value)}><ClipOptions clips={clips} locale={locale} /></select></div>
        <div class="field lw__drive"><label for="dv-att">{t('hardware.dvAtt', { db: formatFixed(pending, 0, locale) })}</label>
          <input id="dv-att" type="range" min="0" max="72" step="6" value={pending} aria-valuetext={`−${formatFixed(pending, 0, locale)} dB`}
            onInput={(e) => setPending(+(e.target as HTMLInputElement).value)} onChange={(e) => setAtt(+(e.target as HTMLInputElement).value)} /></div>
        <fieldset class="dv__bits"><legend>{t('hardware.dvBits')}</legend>
          {[16, 24].map((b) => <label><input type="radio" name="dv-bits" checked={bits === b} onChange={() => setBits(b)} /> {b}-bit</label>)}</fieldset>
        <label class="lw__switch"><input type="checkbox" checked={dither} onChange={(e) => setDither((e.target as HTMLInputElement).checked)} /> <span>{t('hardware.dvDither')}</span></label>
      </div>
      <ClipCredit clip={clips.find((clip) => clip.id === clipId)} locale={locale} />
      <dl class="lw__nums dv__nums">
        <div><dt>{t('hardware.dvEff')}</dt><dd>{formatFixed(eff, 1, locale)} bit</dd></div>
        <div><dt>{t('hardware.dvSnr')}</dt><dd>{!ready ? '…' : snr!.db === null ? '—' : snr!.db === Infinity ? t('hardware.dvIdentical') : `${formatFixed(snr!.db, 1, locale)} dB`}</dd></div>
      </dl>
      <p aria-live="polite" role="status">{!ready ? t('loudness.warMeasuring') : t(bits === 24 ? (eff >= 16 ? 'hardware.dvVerdict24' : 'hardware.dvVerdict24Low') : eff < 10 ? 'hardware.dvVerdictBad' : 'hardware.dvVerdictOk', { db: formatFixed(att, 0, locale), b: formatFixed(eff, 1, locale) })}</p>
      <p class="small"><span class="evidence" data-e="measured">{t('common.measured')}</span> {t('hardware.dvMethod')}</p>
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
    </section>
  );
}
