/**
 * Lossless Compression (E05). Exact-integer pipeline on a real recording (24-bit FLAC master, left channel):
 * samples → fixed predictor (order 0–4) → residual → Rice-coded bits (Sol's toy coder, FLAC's simplest mode)
 * → decode → sample-by-sample comparison and SHA-256 of both sample arrays. Plus the real FLAC file's own
 * per-frame encoder decisions from LabSound's decoder (decodeFlac stats).
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import ClipOptions, { ClipCredit } from '../ClipOptions';
import SampleCaveat from '../SampleCaveat';
import type { Locale } from '../../contracts';
import { translate, formatFixed, formatNumber } from '../../lib/i18n';
import { loadDetailed, loadManifest, type Clip } from '../../lib/state/library';
import { useClipLoad } from '../useClipLoad';
import ClipLoadStatus from '../ClipLoadStatus';
import { analyze, encode, decode } from '../../lib/lossless/toy';
import { setupPlot, drawSeries } from '../../lib/viz/plot2d';
import PcmStaircase from './PcmStaircase';
import PredictionLens from './PredictionLens';

import { stampRoom } from '../../lib/engagement/progress';
import RoomOpening, { RoomPlayButton } from '../waves/RoomOpening';
import { playLoop, type LoopHandle } from '../../lib/state/synth';

const SPAN = 4096, BLOCK = 1024;
type Src = 'clip' | 'noise' | 'silence';

/** The room works on one channel of the first seconds; only the encoder's decisions need the rest of the file. */
async function loadMaster(...args: Parameters<typeof loadDetailed>) {
  const { int, stats, sampleRate, bitsPerSample, frames, descriptor } = await loadDetailed(...args);
  return { int: [int[0]], stats, sampleRate, bitsPerSample, frames, fileBytes: descriptor.byteLength };
}

async function sha256(x: Int32Array) {
  const h = await crypto.subtle.digest('SHA-256', x.slice().buffer as ArrayBuffer);
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, '0')).join('');
}
function predict(x: Int32Array, order: number): Int32Array {
  // FLAC fixed predictors: binomial coefficients; residual e[n] = x[n] − x̂[n] (exact integers)
  const C = [[], [1], [2, -1], [3, -3, 1], [4, -6, 4, -1]][order];
  const e = new Int32Array(x.length);
  for (let n = 0; n < x.length; n++) {
    if (n < order) { e[n] = 0; continue; }
    let p = 0; for (let k = 0; k < order; k++) p += C[k] * x[n - 1 - k];
    e[n] = x[n] - p;
  }
  return e;
}

/** Exact Rice-coded size of a residual in bits/sample: per block, zigzag-mapped values, best k in 0..30 (FLAC's escape-free case). */
export function riceBitsPerSample(e: Int32Array, block = BLOCK): number {
  let total = 0;
  for (let s = 0; s < e.length; s += block) {
    const end = Math.min(e.length, s + block); let best = Infinity;
    for (let k = 0; k <= 30; k++) {
      let bits = 0;
      for (let i = s; i < end; i++) { const v = e[i]; const u = v >= 0 ? 2 * v : -2 * v - 1; bits += 1 + k + Math.floor(u / 2 ** k); }
      if (bits < best) best = bits; else if (k > 2 && bits > best * 1.5) break;
    }
    total += best + 5; // + 5-bit Rice parameter per block
  }
  return total / e.length;
}
function rms(x: Int32Array, from = 0) { let s = 0; for (let i = from; i < x.length; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, x.length - from)); }

export default function LosslessRoom({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [clips, setClips] = useState<Clip[]>([]);
  const [clipId, setClipId] = useState('piano-nocturne');
  const clip = clips.find((entry) => entry.id === clipId);
  const [src, setSrc] = useState<Src>('clip');
  const load = useClipLoad(clip, 2, loadMaster);
  // The prefix stays in use after the whole file arrives: everything below reads the same exact samples from either.
  const samples = load.prefix ?? load.full;
  const pcm = useMemo(() => samples && { x: samples.int![0], bits: samples.bitsPerSample ?? 24, rate: samples.sampleRate }, [samples]);
  const [order, setOrder] = useState(2);
  const [check, setCheck] = useState<null | 'running' | { diffs: number; n: number; a: string; b: string; bytes: number }>(null);
  const [hearing, setHearing] = useState<null | 'original' | 'decoded'>(null);
  const loop = useRef<LoopHandle | null>(null);
  const decoded = useRef<{ clip: string; y: Float32Array } | null>(null);
  const [error, setError] = useState(false);
  const [listFailed, setListFailed] = useState(false);
  const checkRun = useRef(0);
  const [tick, setTick] = useState(0);
  const cvX = useRef<HTMLCanvasElement>(null), cvE = useRef<HTMLCanvasElement>(null);

  useEffect(() => { loadManifest().then((m) => setClips(m.clips)).catch(() => setListFailed(true)); const on = () => setTick((v) => v + 1); addEventListener('labsound:theme', on); addEventListener('resize', on); return () => { removeEventListener('labsound:theme', on); removeEventListener('resize', on); }; }, []);
  useEffect(() => () => { checkRun.current++; }, [clipId]);

  const x = useMemo(() => {
    if (!pcm) return null;
    const bits = pcm.bits;
    if (src === 'silence') return new Int32Array(SPAN);
    if (src === 'noise') { // seeded uniform noise at the same RMS as the clip excerpt: unpredictable by construction
      const ref = pcm.x.subarray(48000, 48000 + SPAN); let s = 0; for (const v of ref) s += v * v;
      const a = Math.sqrt((3 * s) / SPAN); let st = 12345;
      return Int32Array.from({ length: SPAN }, () => { st = (Math.imul(st, 1664525) + 1013904223) >>> 0; return Math.round(((st / 2 ** 32) * 2 - 1) * a); });
    }
    void bits; return pcm.x.slice(48000, 48000 + SPAN); // 1 s in, past any fade-in
  }, [pcm, src]);

  const an = useMemo(() => (x && pcm ? analyze(x, pcm.bits, BLOCK) : null), [x, pcm]);
  const perOrder = useMemo(() => {
    if (!x) return null;
    // Actual Rice-coded bits per sample for each fixed order (not empirical entropy, which saturates at log2(block) for high-resolution audio)
    return [0, 1, 2, 3, 4].map((o) => riceBitsPerSample(predict(x, o).subarray(o)));
  }, [x]);
  const e = useMemo(() => (x ? predict(x, order) : null), [x, order]);

  useEffect(() => {
    if (!x || !e || !pcm || !cvX.current || !cvE.current) return;
    const full = 2 ** (pcm.bits - 1);
    let m = 1; for (const v of x) m = Math.max(m, Math.abs(v));
    const idx = Array.from({ length: SPAN }, (_, i) => i);
    const fx = setupPlot(cvX.current, { min: 0, max: SPAN, label: t('lossless.axisSample') }, { min: -m * 1.1, max: m * 1.1, label: t('lossless.axisValue') , format: (v) => (Math.abs(v) >= 1e6 ? `${formatFixed(v / 1e6, 1, locale)} M` : Math.abs(v) >= 1e3 ? `${formatFixed(v / 1e3, 0, locale)} k` : formatNumber(Math.round(v), locale)) }, { padding: { l: 76 } });
    drawSeries(fx, idx, x, fx.colors.a, 1.2);
    // Same vertical scale as the original so the shrinking is visible
    const fe = setupPlot(cvE.current, { min: 0, max: SPAN, label: t('lossless.axisSample') }, { min: -m * 1.1, max: m * 1.1, label: t('lossless.axisValue'), format: (v) => (Math.abs(v) >= 1e6 ? `${formatFixed(v / 1e6, 1, locale)} M` : Math.abs(v) >= 1e3 ? `${formatFixed(v / 1e3, 0, locale)} k` : formatNumber(Math.round(v), locale)) }, { padding: { l: 76 } });
    drawSeries(fe, idx, e, fe.colors.room, 1.2);
    void full;
  }, [x, e, tick, locale]);

  const clearCheck = () => {
    checkRun.current++;
    setError(false);
    setCheck(null);
  };
  const run = async () => {
    if (!x || !pcm || check === 'running') return;
    const current = ++checkRun.current;
    setError(false);
    setCheck('running');
    try {
      const bytes = encode(x, pcm.bits, BLOCK);
      const y = decode(bytes);
      let diffs = Math.abs(y.length - x.length);
      for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) diffs++;
      const [a, b] = await Promise.all([sha256(x), sha256(y)]);
      if (current !== checkRun.current) return;
      setCheck({ diffs, n: x.length, a, b, bytes: bytes.length });
      if (diffs === 0) stampRoom('exhibit.lossless');
    } catch {
      if (current === checkRun.current) { setError(true); setCheck(null); }
    }
  };

  /** One second of the recording: the original samples, or the same samples after a full encode and decode round trip. */
  const hear = async (which: 'original' | 'decoded') => {
    if (!pcm) return;
    if (hearing === which) { loop.current?.stop(); return; }
    const scale = 2 ** (pcm.bits - 1);
    const from = Math.min(48000, Math.max(0, pcm.x.length - pcm.rate)), to = Math.min(pcm.x.length, from + pcm.rate);
    const excerpt = pcm.x.slice(from, to);
    let out: Float32Array;
    if (which === 'original') out = Float32Array.from(excerpt, (v) => v / scale);
    else {
      if (decoded.current?.clip !== clipId) decoded.current = { clip: clipId, y: Float32Array.from(decode(encode(excerpt, pcm.bits, BLOCK)), (v) => v / scale) };
      out = decoded.current.y;
    }
    if (loop.current) { loop.current.update(out); setHearing(which); return; }
    const h = await playLoop('lossless-hear', out, pcm.rate, -24) as LoopHandle & { onstop?: () => void };
    h.onstop = () => { loop.current = null; setHearing(null); };
    loop.current = h; setHearing(which);
  };
  useEffect(() => () => loop.current?.stop(), []);

  const pcmBytes = x && pcm ? (x.length * pcm.bits) / 8 : 0;
  const real = useMemo(() => {
    const file = load.full;
    if (!file) return null;
    const types: Record<string, number> = {}; const orders: number[] = [];
    for (const f of file.stats) for (const s of f.subframes) { types[s.type] = (types[s.type] ?? 0) + 1; if (s.type === 'lpc' && s.order != null) orders.push(s.order); }
    const raw = (file.frames * 2 * (file.bitsPerSample ?? 24)) / 8;
    return { types, meanOrder: orders.length ? orders.reduce((a, b) => a + b, 0) / orders.length : null, ratio: file.fileBytes / raw, frames: file.stats.length };
  }, [load.full]);
  const best = perOrder ? perOrder.reduce<number>((bi, v, i, arr) => (v != null && (arr[bi] == null || v < (arr[bi] as number)) ? i : bi), 0) : 0;

  return (
    <div class="ll">
      <RoomOpening locale={locale} question={t('engRoomsA.lQuestion')} correct={check && check !== 'running' ? check.diffs === 0 ? 'none' : 'some' : undefined}
        options={[{ id: 'none', label: t('engRoomsA.lNone') }, { id: 'some', label: t('engRoomsA.lSome') }]}
        reveal={check && check !== 'running' ? t('engRoomsA.lReveal', {
          count: formatNumber(check.n, locale), pct: formatFixed(check.bytes / pcmBytes * 100, 1, locale), diffs: formatNumber(check.diffs, locale),
        }) : undefined}
        action={<>
          <button type="button" class="btn btn--solid ll__run" onClick={run} disabled={!pcm || check === 'running'}>{t('lossless.verify')}</button>
          <RoomPlayButton play={t('engRoomsA.lHearOriginal')} stop={t('waves.stop')} secondary disabled={!pcm} playing={hearing === 'original'} onClick={() => void hear('original')} />
          <RoomPlayButton play={t('engRoomsA.lHearDecoded')} stop={t('waves.stop')} secondary disabled={!pcm} playing={hearing === 'decoded'} onClick={() => void hear('decoded')} />
          {check === 'running' && <span role="status">{t('engRoomsA.lWait')}</span>}
        </>}>
        <figure class="ll__preview">
          <figcaption>{t('lossless.original')} · {formatNumber(SPAN, locale)}</figcaption>
          <canvas ref={cvX} class="ff__plot" role="img" aria-label={t('lossless.original')} />
        </figure>
        <ClipLoadStatus locale={locale} load={load} />
      </RoomOpening>
      {error && <p role="alert">{t('engRoomsA.lError')}</p>}
      <div class="ll__pick cluster">
        <div class="seg" role="group" aria-label={t('lossless.source')}>
          <button type="button" aria-pressed={src === 'clip'} onClick={() => { if (src !== 'clip') { setSrc('clip'); clearCheck(); } }}>{t('lossless.srcClip')}</button>
          <button type="button" aria-pressed={src === 'noise'} onClick={() => { if (src !== 'noise') { setSrc('noise'); clearCheck(); } }}>{t('lossless.srcNoise')}</button>
          <button type="button" aria-pressed={src === 'silence'} onClick={() => { if (src !== 'silence') { setSrc('silence'); clearCheck(); } }}>{t('lossless.srcSilence')}</button>
        </div>
        {src === 'clip' && <label class="field"><span class="visually-hidden">{t('stereo.recording')}</span>
          <select value={clipId} onChange={(ev) => { clearCheck(); loop.current?.stop(); setClipId(ev.currentTarget.value); }}><ClipOptions clips={clips} locale={locale} /></select></label>}
      </div>
      {src === 'clip' && <><SampleCaveat clip={clip} locale={locale} /><ClipCredit clip={clip} locale={locale} /></>}
      {!pcm ? !load.error && <div class={listFailed ? undefined : 'll__wait'}><p role="status">{t(listFailed ? 'errors.E_INTERNAL' : 'common.loading')}</p></div> : (
        <>
          <div class="ll__verify">
            {an && <p class="readout-line">{t('lossless.ratio', { value: formatFixed((an.totals.totalBits / 8 / pcmBytes) * 100, 1, locale) })}</p>}
            {check && check !== 'running' && (
              <div class={`ll__result ${check.diffs === 0 ? 'ok' : 'bad'}`} role="status">
                <p><strong>{check.diffs === 0 ? t('lossless.verified', { n: formatNumber(check.n, locale) }) : t('lossless.mismatch', { d: check.diffs })}</strong></p>
                <p class="ll__hash"><span>SHA-256 {t('lossless.before')}</span><code>{check.a.slice(0, 32)}…</code></p>
                <p class="ll__hash"><span>SHA-256 {t('lossless.after')}</span><code>{check.b.slice(0, 32)}…</code></p>
                <p class="small">{t('lossless.sizes', { pcm: formatNumber(pcmBytes, locale), enc: formatNumber(check.bytes, locale) })}</p>
              </div>
            )}
          </div>
          <details class="ll__details" data-depth-min="understand"><summary>{t('fmt.lens.flacTitle')}</summary><p>{t('fmt.lens.flacIntro')}</p></details>
          <figure class="ll__residual panel"><figcaption>{t('lossless.residual')} · {t('lossless.orderN', { n: order })}</figcaption>
            <canvas ref={cvE} class="ff__plot" role="img" aria-label={`${t('lossless.residual')}, ${t('lossless.orderN', { n: order })}`} /></figure>
          {x && <PredictionLens locale={locale} x={x} order={order} bits={pcm.bits} />}
          <div class="ll__orders" role="group" aria-label={t('lossless.predictor')}>
            {[0, 1, 2, 3, 4].map((o) => {
              const v = perOrder?.[o];
              return (
                <button type="button" class="ll__bar" aria-pressed={order === o} onClick={() => setOrder(o)}>
                  <span class="ll__fill" ref={(el) => { if (el) el.style.height = `${v == null ? 0 : Math.max(3, (v / pcm.bits) * 100)}%`; }} />
                  <strong>{v == null ? '—' : formatFixed(v, 1, locale)}<span class="visually-hidden"> {t('lossless.bitsPerSample')},</span></strong>
                  <span>{t('lossless.orderN', { n: o })}{o === best && ' ★'}</span>
                </button>
              );
            })}
          </div>
          <p class="readout-line" aria-live="polite">{x && e && rms(x) > 0 ? t('lossless.residualLevel', { db: formatFixed(20 * Math.log10(Math.max(1e-9, rms(e, order) / rms(x))), 1, locale), n: order }) : t('lossless.silent')}</p>
          <p class="small">{t('lossless.barsNote', { bits: pcm.bits })}</p>
          {src === 'clip' && (real || !load.error) && (
            <section class="ll__real panel" aria-labelledby="ll-real">
              <h3 id="ll-real">{t('lossless.realTitle')}</h3>
              <p>{t('lossless.realBody')}</p>
              <dl class="readouts">
                <div><dt>{t('lossless.realRatio')}</dt><dd>{real ? `${formatFixed(real.ratio * 100, 1, locale)} %` : '…'}</dd></div>
                <div data-depth-min="understand"><dt>{t('lossless.realFrames')}</dt><dd>{real ? formatNumber(real.frames, locale) : '…'}</dd></div>
                <div data-depth-min="understand"><dt>{t('lossless.realTypes')}</dt><dd>{real ? Object.entries(real.types).map(([k, v]) => `${k} ${formatNumber(v, locale)}`).join(' · ') : '…'}</dd></div>
                {(!real || real.meanOrder != null) && <div data-depth-min="understand"><dt>{t('lossless.realOrder')}</dt><dd>{real ? formatFixed(real.meanOrder!, 1, locale) : '…'}</dd></div>}
              </dl>
              <p class="small">{t('lossless.toyNote')} {t('lossless.levelsNote')}</p>
            </section>
          )}
        </>
      )}
      <PcmStaircase locale={locale} />
    </div>
  );
}
