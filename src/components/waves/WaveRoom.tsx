/** @jsxImportSource preact */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate, formatFixed, formatNumber } from '../../lib/i18n';
import { sampleTones, beatFrequency, wavelength, type Tone } from '../../lib/dsp/waves';
import { playLoop, type LoopHandle } from '../../lib/state/synth';
import { RoomPlayButton } from './RoomOpening';
import { useDepth, atLeast, usePersisted } from '../../lib/state/depth';
import { setupPlot, drawSeries } from '../../lib/viz/plot2d';

const FS = 48000;
interface S { a: Tone; b: Tone; windowMs: number; deg: boolean }
const INIT: S = { a: { f: 440, a: 0.8, phase: 0 }, b: { f: 444, a: 0.8, phase: 0 }, windowMs: 500, deg: true };
type Which = 'A' | 'B' | 'S';

export default function WaveRoom({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [depth] = useDepth();
  const [s, setS] = usePersisted<S>('waves', INIT);
  const [playing, setPlaying] = useState<Which | null>(null);
  const loop = useRef<LoopHandle | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const zoom = useRef<HTMLCanvasElement>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => { const on = () => setTick((x) => x + 1); window.addEventListener('labsound:theme', on); return () => { window.removeEventListener('labsound:theme', on); loop.current?.stop(); }; }, []);

  const n = Math.round((s.windowMs / 1000) * FS);
  const data = useMemo(() => sampleTones(s.a, s.b, FS, n), [s.a, s.b, n]);
  const peak = useMemo(() => data.S.reduce((m, v) => Math.max(m, Math.abs(v)), 0), [data]);

  useEffect(() => {
    const draw = () => {
      if (!canvas.current || !zoom.current) return;
      const xs = new Float64Array(n); for (let i = 0; i < n; i++) xs[i] = (i / FS) * 1000;
      const f = setupPlot(canvas.current, { min: 0, max: s.windowMs, label: t('waves.axisTime') }, { min: -2, max: 2, label: t('waves.axisAmp') });
      drawSeries(f, xs, data.A, f.colors.a, 1, [5, 4]);
      drawSeries(f, xs, data.B, f.colors.b, 1, [2, 3]);
      drawSeries(f, xs, data.S, f.colors.room, 2);
      // zoom: first 3 periods of the lower tone
      const zMs = Math.min(s.windowMs, (3 / Math.min(s.a.f, s.b.f)) * 1000), zn = Math.max(2, Math.round((zMs / 1000) * FS));
      const z = setupPlot(zoom.current, { min: 0, max: zMs, label: t('waves.axisTime'), format: (v) => formatFixed(v, 1, locale) }, { min: -2, max: 2, label: t('waves.axisAmp') });
      drawSeries(z, xs.subarray(0, zn), data.A.subarray(0, zn), z.colors.a, 1.5, [5, 4]);
      drawSeries(z, xs.subarray(0, zn), data.B.subarray(0, zn), z.colors.b, 1.5, [2, 3]);
      drawSeries(z, xs.subarray(0, zn), data.S.subarray(0, zn), z.colors.room, 2.5);
    };
    draw();
    const ro = new ResizeObserver(draw); canvas.current && ro.observe(canvas.current);
    return () => ro.disconnect();
  }, [data, tick, locale]);

  /** One-second loop with whole-cycle-friendly length; fixed ½ scale, never normalised. */
  const audio = (w: Which) => {
    const len = FS;
    const { A, B, S } = sampleTones(s.a, s.b, FS, len);
    const src = w === 'A' ? A : w === 'B' ? B : S;
    const out = new Float32Array(len);
    // 5 ms fades at loop seam to avoid clicks when frequencies are not loop-periodic
    const fade = Math.round(0.005 * FS);
    for (let i = 0; i < len; i++) { const g = Math.min(1, i / fade, (len - 1 - i) / fade); out[i] = 0.5 * src[i] * g; }
    return out;
  };
  // While a slider moves, the tone follows at most every 60 ms: rebuilding a second of sound per event would queue up.
  useEffect(() => {
    if (!playing) return;
    const id = setTimeout(() => loop.current?.update(audio(playing)), 60);
    return () => clearTimeout(id);
  }, [s.a, s.b]);
  const toggle = async (w: Which) => {
    if (playing === w) { loop.current?.stop(); return; }
    if (loop.current) { loop.current.update(audio(w)); setPlaying(w); return; }
    const h = await playLoop('wave-room', audio(w), FS, -20) as LoopHandle & { onstop?: () => void };
    h.onstop = () => { loop.current = null; setPlaying(null); };
    loop.current = h; setPlaying(w);
  };

  const setTone = (k: 'a' | 'b', patch: Partial<Tone>) => setS({ ...s, [k]: { ...s[k], ...patch } });
  const preset = (p: 'beats' | 'cancel' | 'octave' | 'fifth' | 'unison') => {
    const base = { f: 440, a: 0.8, phase: 0 };
    const b = { beats: { f: 444, a: 0.8, phase: 0 }, cancel: { f: 440, a: 0.8, phase: Math.PI }, octave: { f: 880, a: 0.8, phase: 0 }, fifth: { f: 660, a: 0.8, phase: 0 }, unison: { f: 440, a: 0.8, phase: 0 } }[p];
    setS({ ...s, a: base, b, windowMs: p === 'beats' ? 500 : 20 });
  };
  const silent = peak < 0.02 * Math.max(1e-9, s.a.a + s.b.a);
  const phaseShown = (ph: number) => (s.deg ? formatFixed((ph * 180) / Math.PI, 0, locale) + '°' : formatFixed(ph, 3, locale) + ' rad');

  const toneCtl = (k: 'a' | 'b', label: string) => (
    <fieldset class={`wr__tone wr__tone--${k}`}>
      <legend>{label}</legend>
      <label class="field"><span class="label">{t('waves.frequency')}</span>
        <span class="room-range"><input type="range" min={55} max={1760} step={1} value={s[k].f} onInput={(e) => setTone(k, { f: +(e.target as HTMLInputElement).value })} /><output aria-live="off">{formatNumber(s[k].f, locale)} Hz</output></span></label>
      <label class="field"><span class="label">{t('waves.amplitude')}</span>
        <span class="room-range"><input type="range" min={0} max={1} step={0.01} value={s[k].a} onInput={(e) => setTone(k, { a: +(e.target as HTMLInputElement).value })} /><output aria-live="off">{formatFixed(s[k].a, 2, locale)}</output></span></label>
      <label class="field"><span class="label">{t('waves.phase')}</span>
        <span class="room-range"><input type="range" min={0} max={2 * Math.PI} step={Math.PI / 180} value={s[k].phase} onInput={(e) => setTone(k, { phase: +(e.target as HTMLInputElement).value })} /><output aria-live="off">{phaseShown(s[k].phase)}</output></span></label>
    </fieldset>
  );

  return (
    <div class="wr">
      <div class="wr__presets" role="group" aria-label={t('waves.presets')}>
        <span class="label">{t('waves.presets')}</span>
        <button type="button" class="btn btn--small" onClick={() => preset('beats')}>{t('waves.presetBeats')}</button>
        <button type="button" class="btn btn--small" onClick={() => preset('cancel')}>{t('waves.presetCancel')}</button>
        <button type="button" class="btn btn--small" onClick={() => preset('unison')}>{t('waves.presetUnison')}</button>
        <button type="button" class="btn btn--small" onClick={() => preset('octave')}>{t('waves.presetOctave')}</button>
        <button type="button" class="btn btn--small" onClick={() => preset('fifth')}>{t('waves.presetFifth')}</button>
      </div>
      <div class="wr__grid">
        <div class="wr__controls">
          {toneCtl('a', t('waves.waveA'))}
          {toneCtl('b', t('waves.waveB'))}
          {atLeast(depth, 'investigate') && (
            <div class="seg" role="group" aria-label={t('waves.phase')}>
              <button type="button" aria-pressed={s.deg} onClick={() => setS({ ...s, deg: true })}>{t('waves.degrees')}</button>
              <button type="button" aria-pressed={!s.deg} onClick={() => setS({ ...s, deg: false })}>{t('waves.radians')}</button>
            </div>
          )}
          <div class="cluster wr__cluster">
            {(['A', 'B', 'S'] as Which[]).map((w) => (
              <RoomPlayButton key={w} play={t(w === 'A' ? 'waves.listenA' : w === 'B' ? 'waves.listenB' : 'waves.listenSum')}
                stop={t('waves.stop')} playing={playing === w} secondary={w !== 'S'} onClick={() => toggle(w)} />
            ))}
          </div>
          <p class="small wr__silent" role="status">{silent ? t('waves.silenceHere') : ''}</p>
          <p class="small note note--safety">{t('waves.listenNote')} {t('safety.short')}</p>
        </div>
        <div class="wr__plots">
          <figure class="panel">
            <div class="section-row">
              <div class="wr__legend"><span class="k k--a">{t('waves.waveA')}</span><span class="k k--b">{t('waves.waveB')}</span><span class="k k--s">{t('waves.sum')}</span></div>
              <label class="field wr__window"><span class="label">{t('waves.window')}</span>
                <select value={s.windowMs} onChange={(e) => setS({ ...s, windowMs: +(e.target as HTMLSelectElement).value })}>{[10, 20, 50, 100, 500, 1000].map((v) => <option value={v}>{v} ms</option>)}</select></label>
            </div>
            <canvas ref={canvas} class="ff__plot ff__plot--tall" role="img" aria-label={`${t('waves.beatReadout', { value: formatFixed(beatFrequency(s.a, s.b), 1, locale) })}. ${t('waves.peakReadout', { value: formatFixed(peak, 3, locale), max: formatFixed(s.a.a + s.b.a, 2, locale) })}`} />
          </figure>
          <figure class="panel wr__zoom"><canvas ref={zoom} class="ff__plot" role="img" aria-label={t('waves.sum')} /></figure>
          <dl class="readouts" aria-live="polite">
            <div><dt>|f₁ − f₂|</dt><dd>{formatFixed(beatFrequency(s.a, s.b), 1, locale)} Hz</dd></div>
            <div><dt>{t('waves.sum')}</dt><dd>{formatFixed(peak, 3, locale)}</dd><dd>{t('waves.peakReadout', { value: formatFixed(peak, 3, locale), max: formatFixed(s.a.a + s.b.a, 2, locale) })}</dd></div>
            <div><dt>f₂/f₁</dt><dd>{formatFixed(s.b.f / s.a.f, 4, locale)}</dd></div>
          </dl>
        </div>
      </div>
      {silent && <p class="stamp stamp--silence" role="status">{t('waves.silence')}</p>}
      <div class="explain">
        <p>{t('waves.explore')}</p>
        {atLeast(depth, 'understand') && <p>{t('waves.understand')}</p>}
        {atLeast(depth, 'investigate') && <p>{t('waves.investigate')}</p>}
      </div>
      <section class="wr__lambda panel" data-depth-min="understand" aria-labelledby="wl-title">
        <h3 id="wl-title">{t('waves.wavelengthTitle')}</h3>
        <p>{t('waves.wavelengthBody')}</p>
        <ul class="wr__lambda-list">
          {[s.a.f, s.b.f, 20, 1000, 20000].filter((v, i, arr) => arr.indexOf(v) === i).map((f) => {
            const l = wavelength(f);
            const lambda = l >= 1 ? `${formatFixed(l, 2, locale)} m` : `${formatFixed(l * 100, 1, locale)} cm`;
            return <li>{t('waves.wavelengthReadout', { f: formatNumber(f, locale), lambda })}</li>;
          })}
        </ul>
        <p class="small"><span class="evidence">{t('common.illustrative')}</span> {t('waves.wavelengthNote')}</p>
      </section>
    </div>
  );
}
