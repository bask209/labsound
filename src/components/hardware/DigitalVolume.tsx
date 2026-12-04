/** @jsxImportSource preact */
/**
 * Digital volume vs bit depth (signature interaction of the Hardware room).
 * Path simulated on the real samples: volume turned down in software by A dB → quantized to the output
 * bit depth (16 or 24, TPDF dither or plain rounding) → turned back up by A dB, as the analogue amplifier
 * would after a fixed-gain DAC. Both versions are played at the same level, so only the noise and
 * distortion added by the digital volume differ. The SNR shown is measured on the exact output samples.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import ClipOptions, { ClipCredit } from '../ClipOptions';
import type { DecodedAudio, Locale } from '../../contracts';
import { translate, formatFixed } from '../../lib/i18n';
import { loadManifest, loadVariant, type Clip, forListening } from '../../lib/state/library';
import { quantize } from '../../lib/dsp/quantize';
import { getEngine, claim } from '../../lib/state/session';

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
  const [now, setNow] = useState<'D' | 'V' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const job = useRef(0);
  const unsub = useRef<(() => void) | null>(null);

  useEffect(() => { loadManifest().then((m) => setClips(m.clips.filter(forListening))).catch(() => setErr('E_INTERNAL')); return () => unsub.current?.(); }, []);
  useEffect(() => {
    const clip = clips.find((c) => c.id === clipId); if (!clip) return;
    setBusy(true); setSrc(null);
    loadVariant(clip, clip.variants.find((v) => v.id === 'flac')!).then((a) => setSrc({ ch: a.float, rate: a.sampleRate })).catch((e) => { setErr(e?.code ?? 'E_DECODE_FAILED'); setBusy(false); });
  }, [clips, clipId]);
  useEffect(() => {
    if (!src) return;
    const id = ++job.current; setBusy(true);
    (async () => {
      await new Promise((r) => setTimeout(r, 20));
      const { out, snrDb } = digitalVolumePath(src.ch, att, bits, dither);
      if (id !== job.current) return;
      try {
        const engine = await getEngine(); if (id !== job.current) return;
        const was = now; claim('digital-volume'); engine.stop();
        const mk = (ch: Float32Array[]): DecodedAudio => ({ sourceId: 'digital-volume', sampleRate: src.rate, channels: ch.length, frames: ch[0].length, float: ch, bitsPerSample: null });
        await engine.load('DVD', mk(src.ch), PLAY_DB);
        await engine.load('DVV', mk(out), PLAY_DB);
        unsub.current?.(); unsub.current = engine.onState((s) => { if (s.status !== 'playing') setNow(null); });
        if (was) { engine.switchTo(was === 'D' ? 'DVD' : 'DVV'); await engine.play(); setNow(was); }
      } catch (e: any) { setErr(e?.code ?? 'E_NO_AUDIO_CONTEXT'); }
      setSnr({ db: snrDb, key: `${att}|${bits}|${dither}` }); setBusy(false);
    })();
  }, [src, att, bits, dither]);

  async function hear(v: 'D' | 'V') {
    const e = await getEngine(); claim('digital-volume');
    e.switchTo(v === 'D' ? 'DVD' : 'DVV'); if (!now) await e.play(); setNow(v);
  }
  async function stop() { (await getEngine()).pause(); setNow(null); }

  const ready = !busy && snr?.key === `${att}|${bits}|${dither}`;
  const eff = Math.max(0, bits - att / 6.02);
  const pct = (b: number) => `${Math.min(100, (b / 24) * 100)}%`;
  const bar = useRef<HTMLSpanElement>(null), full = useRef<HTMLSpanElement>(null);
  useEffect(() => { if (bar.current) bar.current.style.width = pct(eff); if (full.current) full.current.style.width = pct(bits); }, [eff, bits]);

  return (
    <section class="panel dv" aria-labelledby="dv-title">
      <h3 id="dv-title">{t('hardware.dvTitle')}</h3>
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
      <p class="small note note--safety">{t('safety.short')}</p>
      <figure class="dv__fig"><div class="dv__meter" aria-hidden="true"><span ref={full} class="dv__full" /><span ref={bar} class="dv__eff" /></div>
        <figcaption class="small">{t('hardware.dvMeter', { bits })}</figcaption></figure>
      <dl class="lw__nums dv__nums">
        <div><dt>{t('hardware.dvEff')}</dt><dd>{formatFixed(eff, 1, locale)} bit</dd></div>
        <div><dt>{t('hardware.dvSnr')}</dt><dd>{!ready ? '…' : snr!.db === null ? '—' : snr!.db === Infinity ? t('hardware.dvIdentical') : `${formatFixed(snr!.db, 1, locale)} dB`}</dd></div>
      </dl>
      <div class="cluster">
        <button type="button" class="btn btn--solid" aria-pressed={now === 'D'} disabled={busy} onClick={() => (now === 'D' ? stop() : hear('D'))}>{now === 'D' ? t('loudness.warStop') : t('hardware.dvHearDirect')}</button>
        <button type="button" class="btn btn--solid" aria-pressed={now === 'V'} disabled={busy} onClick={() => (now === 'V' ? stop() : hear('V'))}>{now === 'V' ? t('loudness.warStop') : t('hardware.dvHearVol')}</button>
      </div>
      <p aria-live="polite" role="status">{!ready ? t('loudness.warMeasuring') : t(bits === 24 ? (eff >= 16 ? 'hardware.dvVerdict24' : 'hardware.dvVerdict24Low') : eff < 10 ? 'hardware.dvVerdictBad' : 'hardware.dvVerdictOk', { db: formatFixed(att, 0, locale), b: formatFixed(eff, 1, locale) })}</p>
      <p class="small"><span class="evidence" data-e="measured">{t('common.measured')}</span> {t('hardware.dvMethod')}</p>
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
    </section>
  );
}
