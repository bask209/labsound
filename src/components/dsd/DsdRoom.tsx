/** @jsxImportSource preact */
/**
 * DSD World (flagship room). Everything shown is computed from real DSF/DFF files in the browser:
 *  1. Pulse microscope: the raw one-bit stream of a 1 kHz DSD64 file, with its measured pulse density.
 *  2. Where the noise goes: the spectrum of the raw stream (noise pushed above the audio band).
 *  3. Make a one-bit stream: the educational delta-sigma model turns a level into a pulse density.
 *  4. Listen: the piano excerpt is converted DSD → PCM in a worker, DSF and DFF are compared bit for bit,
 *     and the result is played level-matched against the PCM it was made from.
 * The modulator that made these files is an educational order-2 model, not a commercial one (labelled).
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, Locale } from '../../contracts';
import { translate, formatFixed } from '../../lib/i18n';
import { parseDsf, createDeltaSigma, type ParsedDsd } from '../../lib/dsd';
import type { CheckRequest } from '../../lib/dsd/check.worker';
import { setupPlot, drawSeries, formatHz } from '../../lib/viz/plot2d';
import { loadManifest, loadPrefix } from '../../lib/state/library';
import Predict from '../engage/Predict';
import { useComparisonPlayback } from '../useComparisonPlayback';
import { stampRoom } from '../../lib/engagement/progress';
import { failureCode } from '../games/failure';
import NoiseLandscape from './NoiseLandscape';
import DensityScope from './DensityScope';
import { animateWhenVisible } from '../fourier/visibleAnimation';

const SINE_URL = '/audio/dsd/sine-1khz.dsf';
const PIANO = { dsf: '/audio/dsd/piano-nocturne.dsf', dff: '/audio/dsd/piano-nocturne.dff', seconds: 2, dsfBytes: 1417308 };
const ZOOMS = [64, 512, 4096, 32768];
const AVG = 64; // moving-average window for the density curve, in bits (≈ 23 µs at DSD64)
const PCM_RATE = 88200;
const PLAY_DB = -6;

/** `total` is the size of the decoded file: a compressed response does not state it. */
async function fetchBytes(url: string, signal?: AbortSignal, onProgress?: (fraction: number) => void, total = 0): Promise<Uint8Array> {
  const r = await fetch(url, { signal }); if (!r.ok) throw Object.assign(new Error(`fetch ${r.status}`), { code: 'E_DECODE_FAILED' });
  const reader = onProgress && total ? r.body?.getReader() : undefined;
  if (!reader) return new Uint8Array(await r.arrayBuffer());
  const parts: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); received += value.length;
    onProgress!(received / total);
  }
  const bytes = new Uint8Array(received);
  let at = 0;
  for (const part of parts) { bytes.set(part, at); at += part.length; }
  return bytes;
}
function check<T>(request: CheckRequest, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const worker = new Worker(new URL('../../lib/dsd/check.worker.ts', import.meta.url), { type: 'module' });
    signal.addEventListener('abort', () => { worker.terminate(); reject(signal.reason); }, { once: true });
    worker.onerror = worker.onmessageerror = () => { worker.terminate(); reject(new Error('DSD check failed')); };
    worker.onmessage = ({ data }) => {
      worker.terminate();
      if (data.ok) resolve(data.result); else reject(Object.assign(new Error(data.code), { code: data.code }));
    };
    worker.postMessage(request);
  });
}
const rms = (ch: Float32Array[]) => { let s = 0, n = 0; for (const c of ch) for (const v of c) { s += v * v; n++; } return Math.sqrt(s / Math.max(1, n)); };

/** Fraction of ones and mean bipolar level of a bit window. */
export function bitStats(bits: Uint8Array) { let k = 0; for (const b of bits) k += b; const p = k / Math.max(1, bits.length); return { ones: k, p, level: 2 * p - 1 }; }

/** Mean power ratio (dB) of the spectrum in [b0,b1] over [a0,a1]. */
export function bandRiseDb(freqs: ArrayLike<number>, db: ArrayLike<number>, a: [number, number], b: [number, number]) {
  const mean = ([lo, hi]: [number, number]) => { let s = 0, n = 0; for (let i = 0; i < freqs.length; i++) if (freqs[i] >= lo && freqs[i] <= hi) { s += 10 ** (db[i] / 10); n++; } return s / Math.max(1, n); };
  return 10 * Math.log10(mean(b) / mean(a));
}

/** n one-bit samples from the educational modulator for a constant level x (−0.5…0.5). */
export function constantStream(x: number, order: 1 | 2, n: number) { const m = createDeltaSigma(order), out = new Uint8Array(n); for (let i = 0; i < n; i++) out[i] = m(x); return out; }

export default function DsdRoom({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const fmt = (v: number, d: number) => formatFixed(v, d, locale);
  const [sine, setSine] = useState<ParsedDsd | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [zoom, setZoom] = useState(2);
  const [posUs, setPosUs] = useState(0);
  const [spec, setSpec] = useState<{ freqs: Float64Array; db: Float64Array; rise: number } | null>(null);
  const [lvl, setLvl] = useState(0.25);
  const [order, setOrder] = useState<1 | 2>(2);
  const micro = useRef<HTMLCanvasElement>(null), specCv = useRef<HTMLCanvasElement>(null), cells = useRef<HTMLCanvasElement>(null);

  // The sine serves this lower part of the page only, so it does not compete with the files the opener plays.
  useEffect(() => {
    const request = new AbortController(), { signal } = request;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      fetchBytes(SINE_URL, signal).then(async (b) => {
        setSine(parseDsf(b));
        const s = await check<{ freqs: Float64Array; db: Float64Array }>({ dsf: b, fftSize: 262144 }, signal);
        setSpec({ ...s, rise: bandRiseDb(s.freqs, s.db, [2000, 20000], [100000, 500000]) });
      }).catch((e) => { if (!signal.aborted) setErr(failureCode(e)); });
    }, { rootMargin: '600px' });
    observer.observe(micro.current!);
    return () => { observer.disconnect(); request.abort(); };
  }, []);

  // 1. pulse microscope
  const n = ZOOMS[zoom];
  const start = sine ? Math.min(sine.sampleCount - n, Math.round((posUs / 1e6) * sine.sampleRate)) : 0;
  const view = sine ? sine.bitsAt(0, start, n) : null;
  const st = view ? bitStats(view) : null;
  useEffect(() => {
    const draw = () => {
      const c = micro.current; if (!c || !sine || !view) return;
      const fs = sine.sampleRate, us = (i: number) => (i / fs) * 1e6;
      const f = setupPlot(c, { min: 0, max: us(n), label: t('dsd.axisTime') }, { min: -1.2, max: 1.2, label: t('dsd.axisLevel') });
      const { ctx } = f, y0 = f.yToPx(0);
      ctx.globalAlpha = n > 4096 ? 0.12 : n > 512 ? 0.35 : 0.9;
      for (let i = 0; i < n; i++) {
        const x0 = f.xToPx(us(i)), x1 = Math.max(x0 + 0.6, f.xToPx(us(i + 1)) - (n <= 64 ? 1 : 0));
        ctx.fillStyle = view[i] ? f.colors.a : f.colors.ink2;
        const yy = f.yToPx(view[i] ? 1 : -1); ctx.fillRect(x0, Math.min(y0, yy), x1 - x0, Math.abs(yy - y0));
      }
      ctx.globalAlpha = 1;
      // measured density as a moving average (needs AVG/2 bits either side of the view)
      const pad = AVG / 2, s0 = Math.max(0, start - pad), wide = sine.bitsAt(0, s0, Math.min(sine.sampleCount - s0, n + AVG));
      const xs: number[] = [], ys: number[] = [], step = Math.max(1, Math.floor(n / 600));
      for (let i = 0; i < n; i += step) {
        const c0 = start + i - s0; let k = 0, m = 0;
        for (let j = Math.max(0, c0 - pad); j < Math.min(wide.length, c0 + pad); j++) { k += wide[j]; m++; }
        xs.push(us(i)); ys.push(2 * (k / Math.max(1, m)) - 1);
      }
      drawSeries(f, xs, ys, f.colors.b, 2.5);
    };
    draw(); const ro = new ResizeObserver(draw); if (micro.current) ro.observe(micro.current); return () => ro.disconnect();
  }, [sine, start, n, locale]);

  // 2. spectrum of the raw stream
  useEffect(() => {
    const draw = () => {
      const c = specCv.current; if (!c || !spec || !sine) return;
      const f = setupPlot(c, { min: 200, max: sine.sampleRate / 2, scale: 'log', label: t('dsd.axisFreq'), format: formatHz }, { min: -160, max: 0, label: t('dsd.axisDb') });
      const { ctx } = f;
      ctx.fillStyle = f.colors.c; ctx.globalAlpha = 0.15; ctx.fillRect(f.xToPx(200), f.plot.y, f.xToPx(20000) - f.xToPx(200), f.plot.h); ctx.globalAlpha = 1;
      // one point per pixel column (max), so the noise floor is drawn honestly on a log axis
      const cols = new Map<number, number>();
      for (let i = 1; i < spec.freqs.length; i++) { if (spec.freqs[i] < 200) continue; const px = Math.round(f.xToPx(spec.freqs[i])); cols.set(px, Math.max(cols.get(px) ?? -999, spec.db[i])); }
      const px = [...cols.keys()].sort((a, b) => a - b);
      drawSeries(f, px.map((p) => f.pxToX(p)), px.map((p) => Math.max(-160, cols.get(p)!)), f.colors.a, 1.5);
    };
    draw(); const ro = new ResizeObserver(draw); if (specCv.current) ro.observe(specCv.current); return () => ro.disconnect();
  }, [spec, sine, locale]);

  // 3. make your own one-bit stream
  const made = constantStream(lvl, order, 4096), ms = bitStats(made);
  useEffect(() => {
    const c = cells.current; if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2), w = c.clientWidth || 600, cols = w < 500 ? 32 : 64, rows = 128 / cols, cell = w / cols, h = cell * rows;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); c.style.height = `${h}px`;
    const ctx = c.getContext('2d')!; ctx.scale(dpr, dpr);
    const cs = getComputedStyle(c), on = cs.getPropertyValue('--data-a').trim() || '#0072B2', off = cs.getPropertyValue('--paper').trim() || '#fff', line = cs.getPropertyValue('--data-grid').trim() || '#ccc';
    for (let i = 0; i < cols * rows; i++) {
      const x = (i % cols) * cell, y = Math.floor(i / cols) * cell;
      ctx.fillStyle = made[i] ? on : off; ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
      ctx.strokeStyle = line; ctx.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
    }
  }, [lvl, order]);

  return (
    <div class="dsd">
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
      <DensityScope locale={locale} />
      <section class="panel" aria-labelledby="dsd-micro">
        <h3 id="dsd-micro">{t('dsd.microTitle')}</h3>
        <p>{t('dsd.microIntro')}</p>
        <div class="lw__controls">
          <div class="field"><label for="dsd-zoom">{t('dsd.zoom')}</label>
            <div class="room-range"><input id="dsd-zoom" type="range" min="0" max={ZOOMS.length - 1} step="1" value={zoom} aria-valuetext={`${ZOOMS[zoom]} bits`} onInput={(e) => setZoom(+(e.target as HTMLInputElement).value)} /><output aria-live="off" for="dsd-zoom">{ZOOMS[zoom].toLocaleString(locale)} · {fmt((ZOOMS[zoom] / 2822400) * 1e6, ZOOMS[zoom] < 512 ? 1 : 0)} µs</output></div></div>
          <div class="field"><label for="dsd-pos">{t('dsd.pos')}</label>
            <div class="room-range"><input id="dsd-pos" type="range" min="0" max="1000" step="10" value={posUs} aria-valuetext={`${posUs} µs`} onInput={(e) => setPosUs(+(e.target as HTMLInputElement).value)} /><output aria-live="off" for="dsd-pos">{fmt(posUs, 0)} µs</output></div></div>
        </div>
        <canvas ref={micro} class="ff__plot dsd__plot" role="img" aria-label={t('dsd.microChart')} />
        <p class="small"><span class="k k--a">{t('dsd.legendBits')}</span> · <span class="k k--b">{t('dsd.legendDensity')}</span></p>
        <p aria-live="polite" data-testid="dsd-density">{st ? t('dsd.density', { k: st.ones.toLocaleString(locale), n: n.toLocaleString(locale), p: fmt(st.p * 100, 1), v: fmt(st.level, 3) }) : t('loudness.warMeasuring')}</p>
        <p class="small">{t('dsd.rateNote')}</p>
      </section>

      <section class="panel" aria-labelledby="dsd-noise">
        <h3 id="dsd-noise">{t('dsd.noiseTitle')}</h3>
        <p>{t('dsd.noiseIntro')}</p>
        <canvas ref={specCv} class="ff__plot dsd__plot" role="img" aria-label={t('dsd.noiseChart')} />
        <p class="small"><span class="k k--c">{t('dsd.legendAudible')}</span></p>
        <p aria-live="polite" data-testid="dsd-rise"><strong>{spec ? t('dsd.rise', { db: fmt(spec.rise, 1) }) : t('loudness.warMeasuring')}</strong></p>
        <p class="small" data-depth-min="understand"><span class="evidence" data-e="measured">{t('common.measured')}</span> {t('dsd.noiseMethod')}</p>
      </section>

      <NoiseLandscape locale={locale} />

      <section class="panel" aria-labelledby="dsd-make">
        <h3 id="dsd-make">{t('dsd.makeTitle')}</h3>
        <p>{t('dsd.makeIntro')}</p>
        <div class="lw__controls">
          <div class="field"><label for="dsd-lvl">{t('dsd.level')}</label>
            <div class="room-range"><input id="dsd-lvl" type="range" min="-0.5" max="0.5" step="0.05" value={lvl} aria-valuetext={fmt(lvl, 2)} onInput={(e) => setLvl(+(e.target as HTMLInputElement).value)} /><output aria-live="off" for="dsd-lvl">{fmt(lvl, 2)}</output></div></div>
          <fieldset class="dv__bits"><legend>{t('dsd.order')}</legend>
            {([1, 2] as const).map((o) => <label><input type="radio" name="dsd-order" checked={order === o} onChange={() => setOrder(o)} /> {t(`dsd.order${o}`)}</label>)}</fieldset>
        </div>
        <canvas ref={cells} class="dsd__cells" role="img" aria-label={t('dsd.cellsChart', { n: 128 })} />
        <p aria-live="polite" data-testid="dsd-made">{t('dsd.made', { p: fmt(ms.p * 100, 1), e: fmt(((1 + lvl) / 2) * 100, 1), v: fmt(ms.level, 3) })}</p>
        <p class="small">{t(order === 1 ? 'dsd.order1Note' : 'dsd.order2Note')}</p>
      </section>

      <p class="small note"><span class="evidence" data-e="inferred">{t('common.illustrative')}</span> {t('dsd.modelNote')}</p>
    </div>
  );
}

interface Converted { dsd: Float32Array[]; src: Float32Array[]; srcRate: number; matchDb: number; ms: number; info: ParsedDsd; dsfBytes: Uint8Array }

type ListenSide = { audio: DecodedAudio; gain: number };

const PULSE_COLUMNS = 96;
const DENSITY_WINDOW = 1024;

function PianoBitScope({ info, playing, positionSeconds, locale }: {
  info?: ParsedDsd; playing: boolean; positionSeconds: { current: number }; locale: Locale;
}) {
  const plot = useRef<SVGSVGElement>(null);
  const high = useRef<SVGPathElement>(null);
  const low = useRef<SVGPathElement>(null);
  const density = useRef<SVGPathElement>(null);
  useEffect(() => {
    if (!plot.current || !info) return;
    const desktop = matchMedia('(min-width: 1000px)');
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let stop: (() => void) | undefined;
    let last = -1;
    const count = PULSE_COLUMNS * DENSITY_WINDOW;
    const draw = (seconds: number) => {
      const start = Math.max(0, Math.min(info.sampleCount - count, Math.floor(seconds * info.sampleRate)));
      if (last === start) return;
      last = start;
      const bits = info.bitsAt(0, start, count);
      let ones = '', zeros = '', trace = '';
      for (let x = 0; x < PULSE_COLUMNS; x++) {
        const column = `M${x * 10 + 1} ${bits[x] ? 0 : 35}h8v33h-8Z`;
        if (bits[x]) ones += column; else zeros += column;
        let sum = 0;
        for (let i = 0; i < DENSITY_WINDOW; i++) sum += bits[x * DENSITY_WINDOW + i];
        trace += `${x === 0 ? 'M' : 'L'}${x * 10 + 5} ${(100 - 100 * sum / DENSITY_WINDOW).toFixed(2)}`;
      }
      high.current?.setAttribute('d', ones);
      low.current?.setAttribute('d', zeros);
      density.current?.setAttribute('d', trace);
    };
    const sync = () => {
      stop?.();
      stop = undefined;
      if (!desktop.matches || !plot.current) return;
      if (playing && !motion.matches) {
        stop = animateWhenVisible(plot.current, () => draw(positionSeconds.current), 50);
      } else {
        draw(playing ? positionSeconds.current : 0.5);
      }
    };
    sync();
    desktop.addEventListener('change', sync);
    motion.addEventListener('change', sync);
    return () => {
      stop?.();
      desktop.removeEventListener('change', sync);
      motion.removeEventListener('change', sync);
    };
  }, [info, playing, positionSeconds]);
  return <div class="dsd-b-scope">
    <svg class="dsd-b-pulses" ref={plot} viewBox="0 0 960 68" preserveAspectRatio="none" aria-hidden="true">
      <path ref={high} /><path ref={low} />
    </svg>
    <p class="small">{translate(locale, 'engRoomsB.dsd.density')}</p>
    <div class="dsd-b-density">
      <span aria-hidden="true">100%</span><span aria-hidden="true">50%</span><span aria-hidden="true">0%</span>
      <svg viewBox="0 0 960 100" preserveAspectRatio="none" aria-hidden="true">
        <path class="dsd-b-density-guide" d="M0 0H960 M0 50H960 M0 100H960" vector-effect="non-scaling-stroke" />
        <path ref={density} class="dsd-b-density-trace" vector-effect="non-scaling-stroke" />
      </svg>
    </div>
  </div>;
}

export function DsdListen({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const fmt = (v: number, d: number) => formatFixed(v, d, locale);
  const [attempt, retry] = useState(0);
  const [res, setRes] = useState<Converted | null>(null);
  /** The comparison with the DFF file, which loads once the piano can play. */
  const [dff, setDff] = useState<{ identical: boolean; size: number } | null>(null);
  const [dffFailed, setDffFailed] = useState(false);
  const [dffAttempt, retryDff] = useState(0);
  const [progress, setProgress] = useState(0);
  const [prepared, setPrepared] = useState<Record<'D' | 'P', ListenSide> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const heardSides = useRef({ D: false, P: false });
  const { now, positionSeconds, hear, stop } = useComparisonPlayback('dsd-listen', prepared, setErr);

  useEffect(() => {
    const request = new AbortController();
    const { signal } = request;
    let worker: Worker | undefined;
    async function prepare() {
      setErr(null);
      try {
        worker = new Worker(new URL('../../lib/dsd/convert.worker.ts', import.meta.url), { type: 'module' });
        const conversion = new Promise<{ channels: Float32Array[]; ms: number }>((resolve, reject) => {
          worker!.onmessage = ({ data }) => data.ok ? resolve(data) : reject(Object.assign(new Error('dsd'), { code: data.code }));
          worker!.onerror = worker!.onmessageerror = () => reject(new Error('DSD conversion failed'));
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
        const dsf = fetchBytes(PIANO.dsf, signal, (f) => setProgress(Math.floor(f * 25) / 25), PIANO.dsfBytes).then((bytes) => {
          worker!.postMessage({ bytes, rate: PCM_RATE });
          return bytes;
        });
        const original = loadManifest().then((manifest) => {
          const clip = manifest.clips.find((c) => c.id === 'piano-nocturne')!;
          return loadPrefix(clip, clip.variants.find((v) => v.id === 'flac')!, PIANO.seconds, signal);
        });
        const [dsfBytes, src, { channels, ms }] = await Promise.all([dsf, original, conversion]);
        if (signal.aborted) return;
        const info = parseDsf(dsfBytes);
        const frames = Math.round(info.durationSeconds * src.sampleRate);
        const srcCh = src.float.map((c) => c.slice(0, frames));
        const matchDb = 20 * Math.log10(rms(srcCh) / rms(channels));
        const side = (float: Float32Array[], sampleRate: number, gain: number): ListenSide => ({
          audio: { sourceId: 'dsd-listen', sampleRate, channels: float.length, frames: float[0].length, float, bitsPerSample: null },
          gain,
        });
        setPrepared({ D: side(channels, PCM_RATE, PLAY_DB + matchDb), P: side(srcCh, src.sampleRate, PLAY_DB) });
        setRes({ dsd: channels, src: srcCh, srcRate: src.sampleRate, matchDb, ms, info, dsfBytes });
      } catch (error) {
        if (!signal.aborted) setErr(failureCode(error));
        request.abort();
      } finally {
        worker?.terminate();
      }
    }
    void prepare();
    return () => { request.abort(); worker?.terminate(); };
  }, [attempt]);
  useEffect(() => {
    if (!res) return;
    const request = new AbortController(), { signal } = request;
    setDffFailed(false);
    fetchBytes(PIANO.dff, signal).then(async (bytes) => {
      const size = bytes.length, identical = await check<boolean>({ dsf: res.dsfBytes, dff: bytes }, signal);
      setDff({ identical, size });
    }).catch(() => { if (!signal.aborted) setDffFailed(true); });
    return () => request.abort();
  }, [res, dffAttempt]);

  useEffect(() => {
    if (now !== 'D') return;
    setRevealed(true);
  }, [now]);
  // The stamp needs the converted DSD heard and the PCM original heard to compare it with.
  useEffect(() => {
    if (now !== 'D' && now !== 'P') return;
    heardSides.current[now] = true;
    if (heardSides.current.D && heardSides.current.P) stampRoom('exhibit.dsd');
  }, [now]);

  const bits = res ? Array.from(res.info.bitsAt(0, Math.floor(res.info.sampleRate / 2), 48)) : [];
  const same = !res || !dff ? '…' : dff.identical
    ? t('dsd.identical', { n: (res.info.sampleCount * res.info.channels).toLocaleString(locale) })
    : t('dsd.different');
  const mb = (b: number) => fmt(b / 1e6, 2);
  return (
    <section class="panel dsd-b-listen" aria-labelledby="dsd-listen">
      <h2 id="dsd-listen" class="visually-hidden">{t('dsd.listenTitle')}</h2>
      <div class="rooms-b-opener">
        <Predict locale={locale} question={t('engRoomsB.dsd.question')} options={[
          { id: 'yes', label: t('engRoomsB.dsd.yes') },
          { id: 'no', label: t('engRoomsB.dsd.no') },
        ]} correct="yes" revealed={revealed && !!res}>
          {res && t('engRoomsB.dsd.reveal', { rate: fmt(res.info.sampleRate / 1e6, 4) })}
        </Predict>
        <div class="rooms-b-console">
          <figure>
            <figcaption class="rooms-b-cue">{t('engRoomsB.dsd.strip')}</figcaption>
            <div class="dsd-b-bits" aria-hidden="true" data-playing={now === 'D'}>
              {bits.map((bit, i) => <span key={i} data-bit={bit} />)}
            </div>
            <PianoBitScope info={res?.info} playing={now === 'D'} positionSeconds={positionSeconds} locale={locale} />
          </figure>
          <div class="rooms-b-transport dsd-b-transport">
            <button type="button" class="btn btn--solid" aria-pressed={now === 'D'} disabled={!prepared}
              onClick={() => (now === 'D' ? stop() : hear('D'))}>{now === 'D' ? t('loudness.warStop') : t('dsd.hearDsd')}</button>
            {revealed && <button type="button" class="btn btn--solid" aria-pressed={now === 'P'}
              onClick={() => (now === 'P' ? stop() : hear('P'))}>{now === 'P' ? t('loudness.warStop') : t('dsd.hearPcm')}</button>}
          </div>
          <p class="small note note--safety">{t('safety.short')}</p>
          <div class="clip-load">
            {!res && !err && <progress aria-label={t('engRoomsB.dsd.loading')} max={1} value={progress} />}
            <p class="small" role="status">{err && !res ? '' : !res ? t('engRoomsB.dsd.loading') : dffFailed ? t('engRoomsB.dsd.checkFailed') : !dff ? t('engRoomsB.dsd.checking') : ''}</p>
            {dffFailed && <button type="button" class="btn btn--small" onClick={() => retryDff(dffAttempt + 1)}>{t('common.retry')}</button>}
          </div>
          {!prepared && err && <button type="button" class="btn" onClick={() => retry(attempt + 1)}>{t('engRoomsB.dsd.retry')}</button>}
        </div>
      </div>
      <p class="rooms-b-explanation">{t('dsd.listenIntro')}</p>
      {res && revealed && <>
        <dl class="lw__nums dsd__facts">
          <div><dt>{t('dsd.fRate')}</dt><dd>{fmt(res.info.sampleRate / 1e6, 4)} MHz</dd></div>
          <div><dt>{t('dsd.fCh')}</dt><dd>{res.info.channels} · {fmt(res.info.durationSeconds, 2)} s</dd></div>
          <div><dt>DSF / DFF</dt><dd>{mb(res.dsfBytes.length)} / {dff ? mb(dff.size) : '…'} MB</dd></div>
          <div><dt>{t('dsd.fSame')}</dt><dd data-testid="dsd-identical">{same}</dd></div>
          <div><dt>{t('dsd.fOut')}</dt><dd>{fmt(PCM_RATE / 1000, 1)} kHz · {fmt(res.ms / 1000, 2)} s</dd></div>
          <div><dt>{t('dsd.fMatch')}</dt><dd>{res.matchDb >= 0 ? '+' : '−'}{fmt(Math.abs(res.matchDb), 1)} dB</dd></div>
        </dl>
        <p class="small" data-depth-min="understand"><span class="evidence" data-e="measured">{t('common.measured')}</span> {t('dsd.listenMethod')}</p>
      </>}
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
    </section>
  );
}
