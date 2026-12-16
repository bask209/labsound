/** @jsxImportSource preact */
/**
 * Mastering Studio (room 12). A real recording runs through an ordered chain built in the browser:
 * three-band EQ → compressor → drive (gain) → clipper → true-peak limiter (Sol's validated DSP, run in a worker).
 * Before/after gain staging (BS.1770 loudness, LRA, PLR, true peak, crest, samples over full scale), peak
 * envelopes and long-term spectra are measured on the rendered audio. Listening is EXPERIMENTAL playback of
 * processed audio, loudness-matched by default and verified by re-measurement; it never feeds pure playback.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import Predict from '../engage/Predict';
import { stampRoom } from '../../lib/engagement/progress';
import ClipOptions, { ClipCredit } from '../ClipOptions';
import type { DecodedAudio, Locale, ProcessingRecord } from '../../contracts';
import { translate, formatDb, formatFixed } from '../../lib/i18n';
import { loadManifest, loadVariant, type Clip, forListening } from '../../lib/state/library';
import { truePeakOversamplingFactor } from '../../lib/loudness/bs1770';
import { useComparisonPlayback } from '../useComparisonPlayback';
import { getEngine, currentOwner } from '../../lib/state/session';
import { setupPlot, drawSeries, themeColors, formatHz } from '../../lib/viz/plot2d';
import type { MasteringStage, GainStagingMeasurement } from '../../lib/mastering';

export interface Params {
  gain: number; eqOn: boolean; low: number; mid: number; high: number;
  compOn: boolean; thr: number; ratio: number; clipOn: boolean; clipType: 'hard' | 'soft'; clipDb: number; limOn: boolean; ceil: number;
}
export const PRESETS: Record<'flat' | 'gentle' | 'loud' | 'over', Params> = {
  flat: { gain: 0, eqOn: false, low: 0, mid: 0, high: 0, compOn: false, thr: -24, ratio: 2, clipOn: false, clipType: 'soft', clipDb: -3, limOn: false, ceil: -1 },
  gentle: { gain: 2, eqOn: true, low: 1, mid: 0, high: 1.5, compOn: true, thr: -22, ratio: 1.5, clipOn: false, clipType: 'soft', clipDb: -3, limOn: true, ceil: -1 },
  loud: { gain: 12, eqOn: true, low: 2, mid: 1, high: 2, compOn: true, thr: -24, ratio: 3, clipOn: false, clipType: 'soft', clipDb: -3, limOn: true, ceil: -1 },
  over: { gain: 20, eqOn: true, low: 4, mid: 2, high: 4, compOn: true, thr: -28, ratio: 6, clipOn: true, clipType: 'hard', clipDb: -3, limOn: true, ceil: -1 },
};

/** The chain, in processing order. Every stage is listed (bypassed ones carry bypass: true) so provenance is complete. */
export function buildChain(p: Params): MasteringStage[] {
  return [
    { kind: 'eq', options: { type: 'low-shelf', frequencyHz: 100, gainDb: p.low }, bypass: !p.eqOn || p.low === 0 },
    { kind: 'eq', options: { type: 'peaking', frequencyHz: 3000, gainDb: p.mid, q: 1 }, bypass: !p.eqOn || p.mid === 0 },
    { kind: 'eq', options: { type: 'high-shelf', frequencyHz: 10000, gainDb: p.high }, bypass: !p.eqOn || p.high === 0 },
    { kind: 'compressor', options: { detector: 'rms', thresholdDb: p.thr, ratio: p.ratio, kneeDb: 6, attackMs: 10, releaseMs: 150, makeupDb: 0 }, bypass: !p.compOn },
    { kind: 'gain', options: { gainDb: p.gain }, bypass: p.gain === 0 },
    { kind: 'clipper', options: { type: p.clipType, thresholdDbfs: p.clipDb }, bypass: !p.clipOn },
    { kind: 'limiter', options: { ceilingDbtp: p.ceil }, bypass: !p.limOn },
  ];
}

type PlaybackGains = { O: number; P: number; residual: number | null };
interface Render {
  key: string;
  preview: boolean;
  out: [Float32Array, Float32Array];
  records: ProcessingRecord[];
  staging: { input: GainStagingMeasurement; output: GainStagingMeasurement };
  ltas: { freqs: Float64Array; before: Float64Array; after: Float64Array } | null;
  playback: PlaybackGains | null;
  ms: number;
}
type Prepared = Record<'O' | 'P', { audio: DecodedAudio; gain: number }>;
const PLAY_DB = -6;

function envelope(ch: readonly Float32Array[], cols: number): Float32Array {
  const n = ch[0].length, env = new Float32Array(cols);
  for (let k = 0; k < cols; k++) { let p = 0; for (let i = Math.floor((k * n) / cols), e = Math.floor(((k + 1) * n) / cols); i < e; i++) for (const c of ch) { const v = Math.abs(c[i]); if (v > p) p = v; } env[k] = p; }
  return env;
}
export default function MasteringStudio({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const fmt = (v: number, d = 1) => formatFixed(v, d, locale);
  const [clips, setClips] = useState<Clip[]>([]);
  const [clipId, setClipId] = useState('jazz-trio');
  const [src, setSrc] = useState<{ ch: [Float32Array, Float32Array]; rate: number } | null>(null);
  const [p, setP] = useState<Params>(PRESETS.gentle);
  const [r, setR] = useState<Render | null>(null);
  const [busy, setBusy] = useState(true);
  const [match, setMatch] = useState(true);
  const [rendered, setRendered] = useState<Render | null>(null);
  const [playingPair, setPlayingPair] = useState<{ render: Render; prepared: Prepared } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { now, hear, stop, reset } = useComparisonPlayback('mastering', playingPair?.prepared ?? null, setErr);
  const [reveal, setReveal] = useState<Render | null>(null);
  const [starting, setStarting] = useState(false);
  const heard = useRef<{ render: Render; sides: Set<'O' | 'P'> } | null>(null);

  const envO = useRef<HTMLCanvasElement>(null), envP = useRef<HTMLCanvasElement>(null), spec = useRef<HTMLCanvasElement>(null);
  const key = JSON.stringify(p) + clipId + match;
  const initialKey = JSON.stringify(PRESETS.gentle) + clipId + match;

  useEffect(() => {
    loadManifest().then((m) => setClips(m.clips.filter(forListening))).catch(() => setErr('E_INTERNAL'));
  }, []);
  useLayoutEffect(() => {
    const clip = clips.find((c) => c.id === clipId); if (!clip) return;
    const request = new AbortController();
    reset();
    setBusy(true); setSrc(null); setR(null); setRendered(null); setPlayingPair(null); setReveal(null); setErr(null);
    loadVariant(clip, clip.variants.find((v) => v.id === 'flac')!, request.signal).then((a) => {
      if (request.signal.aborted) return;
      const ch = a.float.length === 1 ? [a.float[0], a.float[0]] : a.float;
      setSrc({ ch: [ch[0], ch[1]], rate: a.sampleRate });
    }).catch((e) => {
      if (!request.signal.aborted) { setErr(e?.code ?? 'E_DECODE_FAILED'); setBusy(false); }
    });
    return () => request.abort();
  }, [clips, clipId]);

  // Debounce parameter changes and terminate superseded renders, including work already in progress.
  useLayoutEffect(() => {
    if (!src) return;
    let worker: Worker | undefined;
    let live = true;
    setBusy(true);
    const finish = (code?: string) => {
      if (!live) return;
      live = false;
      worker?.terminate();
      if (code) { setErr(code); setBusy(false); }
    };
    const timer = setTimeout(() => {
      try {
        worker = new Worker(new URL('./preview.worker.ts', import.meta.url), { type: 'module' });
        worker.onerror = () => finish('E_INTERNAL');
        worker.onmessageerror = () => finish('E_INTERNAL');
        worker.onmessage = (e) => {
          if (!live) return;
          const d = e.data;
          if (!d.ok) { finish(d.code ?? 'E_INTERNAL'); return; }
          const render: Render = { key, preview: d.preview, out: d.out, records: d.records, staging: d.staging, ltas: d.ltas, playback: d.playback, ms: d.ms };
          if (render.playback) setRendered(render);
          if (!render.preview) {
            setR(render);
            setBusy(false);
            finish();
          }
        };
        const left = src.ch[0].slice(), right = src.ch[1].slice();
        worker.postMessage({ chain: buildChain(p), left, right, rate: src.rate, match }, [left.buffer, right.buffer]);
      } catch { finish('E_INTERNAL'); }
    }, playingPair ? 120 : 0);
    return () => { clearTimeout(timer); finish(); };
  }, [src, key]);

  // Keep the currently audible version stable while a preview or full render finishes.
  useEffect(() => {
    // A looping short preview is replaced as soon as the full render is ready; a full render is never swapped mid-play.
    if ((now && !playingPair?.render.preview) || starting || !src || !rendered || rendered.key !== key || !rendered.playback) return;
    if (playingPair?.render === rendered) return;
    const side = (float: Float32Array[], gain: number) => ({
      audio: { sourceId: 'mastering', sampleRate: src.rate, channels: 2, frames: float[0].length, float, bitsPerSample: null },
      gain: PLAY_DB + gain,
    });
    const source = src.ch.map((c) => c.subarray(0, rendered.out[0].length));
    setPlayingPair({
      render: rendered,
      prepared: { O: side(source, rendered.playback.O), P: side(rendered.out, rendered.playback.P) },
    });
  }, [now, starting, rendered, src, key]);

  useEffect(() => {
    if (!now || !playingPair || playingPair.render.key !== key || key === initialKey) return;
    const current = playingPair.render;
    if (heard.current?.render !== current) heard.current = { render: current, sides: new Set() };
    heard.current.sides.add(now);
    if (heard.current.sides.size === 2) {
      setReveal(current);
      stampRoom('exhibit.mastering');
    }
  }, [now]);

  // The 1.25 s preview loops (smoothed at the seam) while the visitor compares, instead of stopping by itself.
  useEffect(() => {
    if (!now || !playingPair?.render.preview) return;
    const frames = playingPair.prepared.O.audio.frames, rate = playingPair.prepared.O.audio.sampleRate;
    let dead = false, off: (() => void) | undefined;
    getEngine().then((engine) => {
      if (dead) return;
      off = engine.onState((s) => {
        if (s.status !== 'playing' || s.loop || currentOwner() !== 'mastering') return;
        try { engine.setLoop({ start: 0, end: Math.floor((frames * s.contextRate) / rate) - 1, sampleRate: s.contextRate }, 'click-reduced'); } catch { /* the preview then plays once */ }
      });
    }).catch(() => {});
    return () => { dead = true; off?.(); };
  }, [now, playingPair]);

  async function listen(side: 'O' | 'P') {
    if (now === side) { stop(); return; }
    setStarting(true);
    try { await hear(side); }
    finally { setStarting(false); }
  }

  // drawing
  useEffect(() => {
    if (!src || !playingPair) return;
    const draw = () => {
      for (const [ref, ch, color] of [[envO, playingPair.prepared.O.audio.float, 'ink2'], [envP, playingPair.prepared.P.audio.float, 'room']] as const) {
        const c = ref.current; if (!c) continue;
        const dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
        c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
        const ctx = c.getContext('2d')!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
        const colors = themeColors(c), env = envelope(ch, Math.max(1, Math.floor(w)));
        for (let x = 0; x < env.length; x++) {
          const over = env[x] > 1, a = Math.min(1, env[x]) * (h / 2 - 1);
          ctx.fillStyle = over ? colors.b : colors[color]; ctx.fillRect(x, h / 2 - a, 1, Math.max(1, 2 * a));
        }
        ctx.fillStyle = colors.axis; ctx.fillRect(0, 1, w, 1); ctx.fillRect(0, h - 2, w, 1);
      }
      const c = spec.current; if (!c || !r?.ltas) return;
      const { freqs, before, after } = r.ltas;
      const xs: number[] = [], b: number[] = [], a: number[] = [];
      for (let k = 1; k < freqs.length; k++) if (freqs[k] >= 30 && freqs[k] <= 20000) { xs.push(freqs[k]); b.push(before[k]); a.push(after[k]); }
      const top = Math.ceil(Math.max(...b, ...a) / 10) * 10 + 5;
      const f = setupPlot(c, { min: 30, max: 20000, scale: 'log', label: t('mastering.axisF'), format: formatHz }, { min: top - 80, max: top, label: t('mastering.axisDb') });
      drawSeries(f, xs, b, f.colors.ink2, 1.5, [6, 4]);
      drawSeries(f, xs, a, f.colors.room, 2.5);
    };
    draw(); const ro = new ResizeObserver(draw); if (spec.current) ro.observe(spec.current); return () => ro.disconnect();
  }, [r, src, playingPair, locale]);

  const set = (patch: Partial<Params>) => setP((q) => ({ ...q, ...patch }));
  const ready = !busy && r?.key === key;
  const residual = r?.playback?.residual ?? null;
  const matched = ready && match && residual !== null && residual <= 0.1;
  const currentReveal = reveal?.key === key ? reveal : null;
  const crestBefore = currentReveal?.staging.input.crestFactorDb;
  const crestAfter = currentReveal?.staging.output.crestFactorDb;
  const crestChange = crestBefore == null || crestAfter == null ? 0 : crestAfter - crestBefore;
  const sl = (id: string, label: string, v: number, min: number, max: number, step: number, on: (v: number) => void, disabled = false, unit = 'dB') => (
    <div class="field ms__ctl"><label for={id}>{label}: <strong>{v > 0 && unit === 'dB' ? '+' : ''}{fmt(v, step < 1 ? 1 : 0)} {unit}</strong></label>
      <input id={id} type="range" min={min} max={max} step={step} value={v} disabled={disabled} aria-valuetext={`${fmt(v, step < 1 ? 1 : 0)} ${unit}`} onChange={(e) => on(+(e.target as HTMLInputElement).value)} onInput={(e) => on(+(e.target as HTMLInputElement).value)} /></div>
  );
  const sw = (label: string, v: boolean, on: (v: boolean) => void) => <label class="lw__switch"><input type="checkbox" checked={v} onChange={(e) => on((e.target as HTMLInputElement).checked)} /> <span>{label}</span></label>;
  const row = (label: string, f: (m: GainStagingMeasurement) => string) => r && <tr><th scope="row">{label}</th><td>{f(r.staging.input)}</td><td>{f(r.staging.output)}</td></tr>;
  const lufs = (v: number | null) => formatDb(v, 'LUFS', locale);

  return (
    <section class="panel ms" aria-labelledby="ms-title">
      <h2 id="ms-title" class="visually-hidden">{t('mastering.studioTitle')}</h2>
      <div class="rooms-b-opener">
        <Predict locale={locale} question={t('engRoomsB.mastering.question')} options={[
          { id: 'sharp', label: t('engRoomsB.mastering.sharper') },
          { id: 'flat', label: t('engRoomsB.mastering.flatter') },
        ]} correct={crestChange < -0.1 ? 'flat' : crestChange > 0.1 ? 'sharp' : undefined} revealed={crestBefore != null && crestAfter != null}>
          {crestBefore != null && crestAfter != null && t(Math.abs(crestChange) > 0.1 ? 'engRoomsB.mastering.reveal' : 'engRoomsB.mastering.same', {
            before: fmt(crestBefore), after: fmt(crestAfter),
          })}
        </Predict>
        <div class="rooms-b-console mastering-b-console ms__listen">
        <div class="ms__waves">
          <figure><figcaption class="small">{t('mastering.before')}</figcaption><canvas ref={envO} class="lw__wave" role="img" aria-label={t('mastering.waveLabel', { v: t('mastering.before') })} /></figure>
          <figure><figcaption class="small">{t('mastering.after')}</figcaption><canvas ref={envP} class="lw__wave" role="img" aria-label={t('mastering.waveLabel', { v: t('mastering.after') })} /></figure>
        </div>
        <div class="rooms-b-transport">
          <button type="button" class="btn btn--solid" aria-pressed={now === 'O'} disabled={!playingPair || starting} onClick={() => listen('O')}>{now === 'O' ? t('loudness.warStop') : t('mastering.hearO')}</button>
          <button type="button" class="btn btn--solid" aria-pressed={now === 'P'} disabled={!playingPair || starting} onClick={() => listen('P')}>{now === 'P' ? t('loudness.warStop') : t('mastering.hearP')}</button>
        </div>
          <p class="small note note--safety">{t('safety.short')}</p>
                    <p class="small" aria-live="polite">{!playingPair ? (busy ? t('loudness.warMeasuring') : '') : (playingPair.render.key !== key
            ? t('engRoomsB.mastering.previous')
            : playingPair.render.preview
              ? t(match && playingPair.render.playback?.residual != null && playingPair.render.playback.residual <= 0.1
                ? 'engRoomsB.mastering.matchedPreview' : 'engRoomsB.mastering.preview')
              : '')}</p>
        <div class="seg" role="group" aria-label={t('mastering.presets')}>
          {(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((k) => <button type="button" aria-pressed={JSON.stringify(PRESETS[k]) === JSON.stringify(p)} onClick={() => setP(PRESETS[k])}>{t(`mastering.preset_${k}`)}</button>)}
        </div>
        </div>
      </div>
      <p>{t('mastering.studioIntro')}</p>
      <div class="cluster ms__top">
        <div class="field"><label for="ms-clip">{t('samples.choose')}</label>
          <select id="ms-clip" value={clipId} onChange={(e) => setClipId((e.target as HTMLSelectElement).value)}><ClipOptions clips={clips} locale={locale} /></select></div>
      </div>
      <ClipCredit clip={clips.find((clip) => clip.id === clipId)} locale={locale} />
      <ol class="ms__rack">
        <li><fieldset><legend>{t('mastering.stEq')}</legend>{sw(t('mastering.on'), p.eqOn, (v) => set({ eqOn: v }))}
          {sl('ms-low', t('mastering.low'), p.low, -12, 12, 0.5, (v) => set({ low: v }), !p.eqOn)}
          {sl('ms-mid', t('mastering.mid'), p.mid, -12, 12, 0.5, (v) => set({ mid: v }), !p.eqOn)}
          {sl('ms-high', t('mastering.high'), p.high, -12, 12, 0.5, (v) => set({ high: v }), !p.eqOn)}</fieldset></li>
        <li><fieldset><legend>{t('mastering.stComp')}</legend><p class="small">{t('mastering.stCompNote')}</p>{sw(t('mastering.on'), p.compOn, (v) => set({ compOn: v }))}
          {sl('ms-thr', t('mastering.thr'), p.thr, -48, 0, 1, (v) => set({ thr: v }), !p.compOn, 'dBFS')}
          {sl('ms-ratio', t('mastering.ratio'), p.ratio, 1, 20, 0.5, (v) => set({ ratio: v }), !p.compOn, ': 1')}</fieldset></li>
        <li><fieldset><legend>{t('mastering.stGain')}</legend><p class="small">{t('mastering.stGainNote')}</p>{sl('ms-gain', t('mastering.gain'), p.gain, -12, 24, 1, (v) => set({ gain: v }))}</fieldset></li>
        <li><fieldset><legend>{t('mastering.stClip')}</legend>{sw(t('mastering.on'), p.clipOn, (v) => set({ clipOn: v }))}
          <div class="seg" role="group" aria-label={t('mastering.clipType')}>{(['soft', 'hard'] as const).map((k) => <button type="button" disabled={!p.clipOn} aria-pressed={p.clipType === k} onClick={() => set({ clipType: k })}>{t(`mastering.clip_${k}`)}</button>)}</div>
          {sl('ms-clip-db', t('mastering.clipDb'), p.clipDb, -12, 0, 0.5, (v) => set({ clipDb: v }), !p.clipOn, 'dBFS')}</fieldset></li>
        <li><fieldset><legend>{t('mastering.stLim')}</legend><p class="small">{t('mastering.stLimNote')}</p>{sw(t('mastering.on'), p.limOn, (v) => set({ limOn: v }))}
          {sl('ms-ceil', t('mastering.ceil'), p.ceil, -6, 0, 0.5, (v) => set({ ceil: v }), !p.limOn, 'dBTP')}</fieldset></li>
      </ol>

      <div class="ms__out" aria-busy={!ready}>
        <p class="small">{t('mastering.waveNote')}</p>
        <p class="small note"><span class="evidence" data-e="inferred">{t('mastering.expBadge')}</span> {t('mastering.expNote')}</p>
        {sw(t('mastering.match'), match, setMatch)}
        <p role="status" aria-live="polite" data-testid="ms-status">{!ready ? t('loudness.warMeasuring')
          : match ? (matched ? t('mastering.matched', { r: fmt(residual!, 2) }) : t('mastering.noMatch'))
          : t('mastering.unmatched', { d: fmt((r!.staging.output.integratedLufs ?? 0) - (r!.staging.input.integratedLufs ?? 0), 1) })}</p>
        <table class="ms__table" data-testid="ms-table">
          <caption class="visually-hidden">{t('mastering.tableCaption')}</caption>
          <thead><tr><th scope="col"></th><th scope="col">{t('mastering.before')}</th><th scope="col">{t('mastering.after')}</th></tr></thead>
          <tbody>
            {row(t('loudness.integrated'), (m) => lufs(m.integratedLufs))}
            {row(t('loudness.lra'), (m) => formatDb(m.loudnessRangeLu, 'LU', locale, 1, false))}
            {row('PLR', (m) => formatDb(m.plrDb, 'dB', locale, 1, false))}
            {row(t('loudness.truePeak'), (m) => formatDb(m.truePeakDbtp, 'dBTP', locale))}
            {row(t('loudness.crest'), (m) => formatDb(m.crestFactorDb, 'dB', locale, 1, false))}
            {row(t('mastering.over'), (m) => m.clippedSampleCount.toLocaleString(locale))}
          </tbody>
        </table>
        <figure class="lw__fig"><canvas ref={spec} class="ff__plot" role="img" aria-label={t('mastering.specLabel')} />
          <figcaption class="small"><span class="k k--o">{t('mastering.before')}</span> · <span class="k k--p">{t('mastering.after')}</span> · {t('mastering.specCaption')}</figcaption></figure>
      </div>

      <details class="ms__prov"><summary>{t('mastering.prov', { n: r?.records.length ?? 0 })}</summary>
        <ol>{r?.records.map((rec) => <li><code>{rec.kind}</code> {Object.entries(rec.params).map(([k, v]) => `${k}=${typeof v === 'number' ? +v.toFixed(3) : v}`).join(', ')} <span class="small">({rec.method}, {rec.mode})</span></li>)}</ol>
        {r && <p class="small">{t('mastering.renderTime', { s: fmt(r.ms / 1000, 2) })}</p>}
      </details>
      {src && r?.key === key && <p class="small"><span class="evidence" data-e="measured">{t('common.measured')}</span> {t('mastering.method', { factor: truePeakOversamplingFactor(src.rate) })}</p>}
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
    </section>
  );
}
