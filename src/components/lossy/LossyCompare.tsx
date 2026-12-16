/** @jsxImportSource preact */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import Predict from '../engage/Predict';
import { stampRoom } from '../../lib/engagement/progress';
import ClipOptions, { ClipCredit } from '../ClipOptions';
import type { DecodedAudio, Locale, PlaybackState } from '../../contracts';
import { translate, formatFixed, formatBytes, formatDb, formatNumber, formatRate, pathFor } from '../../lib/i18n';
import { loadManifest, loadVariant, type Clip, type Variant, asReference } from '../../lib/state/library';
import { AnalysisClient } from '../../lib/worker-client';
import { comparisonReport, type Comparison } from '../../lib/compare/pipeline';
import { PlaybackEngine } from '../../lib/playback/engine';
import { getEngine, claim, currentOwner, onOwnerChange } from '../../lib/state/session';
import { stopAllGeneration } from '../../lib/state/audio';
import { useDepth, atLeast, usePersisted, downloadText } from '../../lib/state/depth';
import SpectroView, { computeSpectro, DEFAULT_SPECTRO, type SpectroSettings } from '../spectro/SpectroView';
import { differenceSpectrogram } from '../spectro/difference';
import { setPreset, takePreset } from '../../lib/state/journey';
import CodecLens, { type Rung } from './CodecLens';

const VARIANT_ORDER = ['mp3-128', 'mp3-v2', 'mp3-320', 'aac-128', 'opus-64', 'opus-128', 'vorbis-q3'];
const VARIANT_LABEL: Record<string, string> = {
  'mp3-128': 'MP3 128 kbps CBR', 'mp3-v2': 'MP3 VBR V2', 'mp3-320': 'MP3 320 kbps CBR', 'aac-128': 'AAC-LC 128 kbps',
  'opus-64': 'Opus 64 kbps', 'opus-128': 'Opus 128 kbps', 'vorbis-q3': 'Vorbis q3',
};
type Slot = 'A' | 'B' | 'R';
interface S { clip: string; variant: string; residualGainDb: number }

function mid(ch: Float32Array[], gainDb = 0): Float32Array {
  const [left, right = left] = ch;
  const out = new Float32Array(left.length);
  const gain = Math.pow(10, gainDb / 20);
  for (let i = 0; i < out.length; i++) out[i] = 0.5 * (left[i] + right[i]) * gain;
  return out;
}
const peak = (ch: Float32Array[]) => { let m = 0; for (const c of ch) for (let i = 0; i < c.length; i++) m = Math.max(m, Math.abs(c[i])); return m; };

export function comparisonSpectrograms(cmp: Pick<Comparison, 'ref' | 'cand' | 'residual' | 'sampleRate' | 'gain'>, settings: SpectroSettings) {
  const { ref, cand, residual, sampleRate, gain } = cmp;
  const specA = computeSpectro(mid(ref, gain.gainsDb.ref), sampleRate, settings);
  const specB = computeSpectro(mid(cand, gain.gainsDb.cand), sampleRate, settings);
  const specR = residual ? computeSpectro(mid(residual), sampleRate, settings) : null;
  return { specA, specB, specR };
}

export default function LossyCompare({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [depth] = useDepth();
  const [s, setS] = usePersisted<S>('lossy', { clip: 'jazz-trio', variant: 'mp3-128', residualGainDb: 12 });
  useEffect(() => { const p = takePreset('lossy'); if (p) setS({ ...s, clip: p.clip, variant: p.b }); }, []);
  const [clips, setClips] = useState<Clip[]>([]);
  const [cmp, setCmp] = useState<Comparison | null>(null);
  const [full, setFull] = useState<Comparison | null>(null);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState(0);
  const [starting, setStarting] = useState(false);
  const [stamped, setStamped] = useState(false);
  const heard = useRef<{ clip: string; variant: Variant } | null>(null);
  const [result, setResult] = useState<{ clip: string; low: Variant; high: Variant } | null>(null);
  const [plotsNear, setPlotsNear] = useState(false);
  const plotsAnchor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!plotsAnchor.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setPlotsNear(true); observer.disconnect(); }
    });
    observer.observe(plotsAnchor.current);
    return () => observer.disconnect();
  }, []);
  const [err, setErr] = useState<string | null>(null);
  const [wipe, setWipe] = useState(55); // % of width showing the master (left); encoded on the right
  const [layout, setLayout] = useState<'wipe' | 'side'>('wipe');
  const wipeBox = useRef<HTMLDivElement>(null);
  const dragWipe = useRef(false);
  // Keep the divider and tags on the plot itself (measured from the bottom layer's canvas).
  useEffect(() => {
    const box = wipeBox.current; if (!box) return;
    const place = () => {
      const c = box.querySelector('canvas'); if (!c) return;
      const br = box.getBoundingClientRect(), cr = c.getBoundingClientRect(); const top = cr.top - br.top, h = cr.height;
      box.querySelectorAll<HTMLElement>('.lc__wipe-line').forEach((el) => { el.style.top = `${top}px`; el.style.height = `${h}px`; el.style.bottom = 'auto'; });
      box.querySelectorAll<HTMLElement>('.lc__wipe-tag').forEach((el) => { el.style.top = `${top + 8}px`; });
    };
    place(); const ro = new ResizeObserver(place); ro.observe(box); return () => ro.disconnect();
  }, [layout, full, plotsNear]);
  const [slot, setSlot] = useState<Slot>('B');
  const [st, setSt] = useState<PlaybackState | null>(null);
  const [cursor, setCursor] = useState<[number, number] | null>(null);
  const loaded = useRef<{ cmp: Comparison; rg: number } | null>(null);
  const unsub = useRef<(() => void) | null>(null);
  const player = useRef<PlaybackEngine | null>(null);
  const releases = useRef<(() => boolean)[]>([]);
  const loadId = useRef(0);
  const me = useRef('lossy-compare');
  const lensTime = useRef<number | null>(null);
  /** Set when a new clip or codec replaces the one playing: resume the replacement at the same place (review #10). */
  const resume = useRef<{ frame: number; gen: number } | null>(null);
  const stRef = useRef<PlaybackState | null>(null);
  const cmpRef = useRef(cmp); cmpRef.current = cmp;

  function releasePlayback() {
    loadId.current++;
    loaded.current = null;
    unsub.current?.();
    unsub.current = null;
    for (const release of releases.current.splice(0)) release();
    stRef.current = null;
    setSt(null);
  }

  useEffect(() => {
    loadManifest().then((m) => setClips(m.clips.filter(asReference))).catch(() => setErr('E_INTERNAL'));
    const off = onOwnerChange((owner) => {
      if (owner !== me.current) { resume.current = null; releasePlayback(); }
    });
    return () => { off(); releasePlayback(); };
  }, []);
  const clip = clips.find((c) => c.id === s.clip);
  const master = clip?.variants.find((v) => v.id === 'flac');
  const variant = clip?.variants.find((v) => v.id === s.variant);

  useLayoutEffect(() => {
    const request = new AbortController();
    const analysis = new AnalysisClient();
    // Resume the replacement at the previous position if playback was active.
    const x = stRef.current;
    if (currentOwner() === me.current) {
      if (x?.status === 'playing' && loaded.current?.cmp === cmpRef.current) {
        resume.current = { frame: x.positionFrames, gen: stopAllGeneration() };
      }
      player.current?.stop();
    }
    releasePlayback();
    cmpRef.current = null;
    setCmp(null); setFull(null); setCursor(null); setErr(null); setStarting(false); setProgress(0);
    if (!clip || !master || !variant) { setLoading(clips.length === 0); return; }
    setLoading(true);
    (async () => {
      try {
        const [a, b] = await Promise.all([loadVariant(clip, master, request.signal), loadVariant(clip, variant, request.signal)]);
        if (request.signal.aborted) return;
        const excerpt = (audio: DecodedAudio): DecodedAudio => {
          const frames = Math.min(audio.frames, Math.round(audio.sampleRate * 1.6));
          return { ...audio, int: undefined, frames, float: audio.float.map((c) => c.subarray(0, frames)) };
        };
        if (Math.min(a.frames / a.sampleRate, b.frames / b.sampleRate) > 1.6 && !resume.current) {
          const preview = await analysis.compare(excerpt(a), excerpt(b), { signal: request.signal }).catch(() => null);
          if (!request.signal.aborted && preview?.eligible && preview.gain.status !== 'refused') setCmp(preview);
        }
        const comparison = await analysis.compare(a, b, { signal: request.signal, onProgress: setProgress });
        if (!request.signal.aborted) setFull(comparison);
      } catch (e: any) {
        if (!request.signal.aborted) setErr(e?.code ?? 'E_DECODE_FAILED');
      } finally {
        analysis.dispose();
        if (!request.signal.aborted) setLoading(false);
      }
    })();
    return () => { request.abort(); analysis.dispose(); };
  }, [clip?.id, variant?.id]);

  // Upgrade after the currently audible excerpt ends. Never swap the source during a comparison.
  useLayoutEffect(() => {
    if (full && full !== cmp && !starting && st?.status !== 'playing') setCmp(full);
  }, [full, cmp, starting, st?.status]);

  // Residual playback gain capped so the amplified difference never exceeds −1 dBFS sample peak.
  const residualPeak = useMemo(() => (cmp?.residual ? peak(cmp.residual) : 0), [cmp]);
  const maxResidualGain = residualPeak > 0 ? Math.floor(-1 - 20 * Math.log10(residualPeak)) : 0;
  const rg = Math.min(s.residualGainDb, maxResidualGain);

  const ensure = async () => {
    if (!cmp || cmpRef.current !== cmp) throw { code: 'E_CANCELLED' };
    const generation = stopAllGeneration();
    const engine = await getEngine();
    if (cmpRef.current !== cmp || generation !== stopAllGeneration()) throw { code: 'E_CANCELLED' };
    player.current = engine;
    if (claim(me.current) || loaded.current?.cmp !== cmp || loaded.current?.rg !== rg) {
      engine.stop();
      releasePlayback();
      engine.setLoop(null);
      const id = loadId.current;
      const load = async (slot: Slot, ch: Float32Array[], gain: number) => {
        const audio: DecodedAudio = { sourceId: 'x', sampleRate: cmp.sampleRate, channels: ch.length, frames: ch[0].length, float: ch, bitsPerSample: null };
        const scoped = PlaybackEngine.scopeSource(audio, () => {});
        releases.current.push(scoped.release);
        await engine.load(slot, scoped.audio, gain);
        if (id !== loadId.current || cmpRef.current !== cmp || generation !== stopAllGeneration()) throw { code: 'E_CANCELLED' };
      };
      await load('A', cmp.ref, cmp.gain.gainsDb.ref ?? 0);
      await load('B', cmp.cand, cmp.gain.gainsDb.cand ?? 0);
      if (cmp.residual) await load('R', cmp.residual, rg);
      engine.switchTo(slot === 'R' && !cmp.residual ? 'A' : slot);
      loaded.current = { cmp, rg };
      let previousPosition: number | null = null;
      unsub.current = engine.onState((x) => {
        stRef.current = x; setSt({ ...x });
        const position = x.status === 'playing' && x.activeSlot === 'B' ? x.positionFrames : null;
        if (clip && variant && position !== null && previousPosition !== null && position > previousPosition) {
          const first = heard.current;
          if (!first || first.clip !== clip.id) heard.current = { clip: clip.id, variant };
          else if (first.variant.effectiveFileBitrateBps !== variant.effectiveFileBitrateBps) {
            const [low, high] = [first.variant, variant].sort((a, b) => a.effectiveFileBitrateBps - b.effectiveFileBitrateBps);
            setResult({ clip: clip.id, low, high });
            heard.current = { clip: clip.id, variant };
            if (stampRoom('exhibit.lossy')) setStamped(true);
          }
        }
        previousPosition = position;
      });
    }
    return engine;
  };

  useEffect(() => {
    const r = resume.current;
    if (!cmp || !r) return;
    resume.current = null;
    if (r.gen !== stopAllGeneration() || currentOwner() !== me.current) return;
    void (async () => {
      try {
        const e = await ensure();
        if (r.gen !== stopAllGeneration() || currentOwner() !== me.current || cmpRef.current !== cmp) return;
        e.seek(Math.max(0, Math.min(Math.round(r.frame), cmp.overlap.frames - 1)));
        await e.play();
      } catch { /* the visitor can press Play */ }
    })();
  }, [cmp]);
  const playPause = async () => {
    if (starting) return;
    if (stRef.current?.status === 'playing') { player.current?.pause(); return; }
    setStarting(true);
    try {
      const e = await ensure();
      await e.play();
    } catch (x: any) {
      if (x?.code !== 'E_CANCELLED') setErr(x?.code ?? 'E_NO_AUDIO_CONTEXT');
    } finally {
      setStarting(false);
    }
  };
  const choose = (x: Slot) => {
    setSlot(x);
    if (currentOwner() === me.current && loaded.current?.cmp === cmp) player.current?.switchTo(x);
  };
  const chooseBitrate = (id: string) => {
    choose('B');
    setS({ ...s, variant: id });
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,select,textarea')) return;
      if (e.key === 'a' || e.key === 'A') choose('A');
      if (e.key === 'b' || e.key === 'B') choose('B');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Spectrograms on identical settings and scale (spec 09: paired graphs share ranges)
  const settings = DEFAULT_SPECTRO;
  const sourceDuration = full ? full.overlap.frames / full.sampleRate : 0;
  const { specA, specB, specR } = useMemo(() => full && plotsNear
    ? comparisonSpectrograms(full, settings)
    : { specA: null, specB: null, specR: null }, [full, settings, plotsNear]);
  const specDiff = useMemo(() => specA && specB ? differenceSpectrogram(specA, specB, settings.dbMin) : null, [specA, specB, settings.dbMin]);

  const playing = st?.status === 'playing' && loaded.current?.cmp === cmp;
  const rungs: Rung[] = useMemo(() => (clip?.variants ?? []).filter((v) => VARIANT_ORDER.includes(v.id))
    .map((v) => ({ id: v.id, label: VARIANT_LABEL[v.id], kbps: Math.round(v.effectiveFileBitrateBps / 1000) })).sort((a, b) => a.kbps - b.kbps), [clip]);
  const lensSignals = useMemo(() => full && full.eligible ? { a: mid(full.ref, full.gain.gainsDb.ref ?? 0), b: mid(full.cand, full.gain.gainsDb.cand ?? 0) } : null, [full]);
  const otherVariant = variant && clip?.variants.find((v) => v.id !== variant.id && v.codec === variant.codec
    && v.effectiveFileBitrateBps !== variant.effectiveFileBitrateBps && VARIANT_ORDER.includes(v.id));
  const rate = (v: Variant) => formatNumber(Math.round(v.effectiveFileBitrateBps / 1000), locale);
  const shown = result?.clip === clip?.id ? result : null;
  const ratio = master && variant ? (variant.byteLength / master.byteLength) * 100 : 0;
  const exportJson = () => full && downloadText(`labsound-comparison-${s.clip}-${s.variant}.json`, JSON.stringify(comparisonReport(full, {
    clip: s.clip, master: master && { sha256: master.sha256, bytes: master.byteLength }, variant: variant && { id: variant.id, sha256: variant.sha256, bytes: variant.byteLength, encoder: variant.encoderVersion, args: variant.encoderArgs },
    limitations: ['Residual and spectra describe this master, encoder and setting only.', 'Alignment uses the integer part of the estimated lag; sub-sample remainder reported, not applied.'],
  }), null, 2));

  return (
    <div class="lc">
      <div class="panel rooms-b-opener lossy-b-opener">
        <Predict locale={locale} question={t('engRoomsB.lossy.question')} options={[
          { id: 'lower', label: t('engRoomsB.lossy.lower') },
          { id: 'higher', label: t('engRoomsB.lossy.higher') },
        ]} correct={shown && shown.low.byteLength < shown.high.byteLength ? 'lower' : undefined} revealed={!!shown}>
          {shown && t('engRoomsB.lossy.reveal', {
            lowRate: rate(shown.low), lowSize: formatBytes(shown.low.byteLength, locale),
            highRate: rate(shown.high), highSize: formatBytes(shown.high.byteLength, locale),
          })}
        </Predict>
        <div class="rooms-b-console">
          <p class="rooms-b-cue">{t('engRoomsB.lossy.size')}{variant && ` · ${rate(variant)} kbps`}</p>
          <div class="lossy-b-sizes">
            <span>A</span><meter min={0} max={Math.max(master?.byteLength ?? 1, variant?.byteLength ?? 1)}
              value={master?.byteLength ?? 0} aria-label={t('lossy.listenA')} />
            <span>B</span><meter min={0} max={Math.max(master?.byteLength ?? 1, variant?.byteLength ?? 1)}
              value={variant?.byteLength ?? 0} aria-label={t('lossy.listenB')} />
          </div>
          <div class="lc__deck" role="group" aria-label={t('lossy.title')}>
            <button type="button" class="btn btn--solid lc__play" onClick={playPause} aria-pressed={playing} disabled={!cmp || starting}>{playing ? t('lossy.pause') : t('lossy.play')}</button>
            <div class="seg lc__slots" role="radiogroup" aria-label={t('lossy.title')}>
              <button type="button" role="radio" aria-checked={slot === 'A'} onClick={() => choose('A')}><kbd>A</kbd> {t('lossy.listenA')}</button>
              <button type="button" role="radio" aria-checked={slot === 'B'} onClick={() => choose('B')}><kbd>B</kbd> {t('lossy.listenB')}</button>
              {cmp?.residual && <button type="button" role="radio" aria-checked={slot === 'R'} aria-describedby="lc-residual-note" onClick={() => choose('R')}>{t('lossy.listenResidual')}</button>}
            </div>
            {slot === 'R' && (
              <div class="lc__residual">
                <div class="field">
                  <label for="lc-rg">{t('lossy.residualGain')}</label>
                  <div class="ff__row"><input id="lc-rg" type="range" min={0} max={Math.max(0, maxResidualGain)} step={1} value={rg} onInput={(e) => setS({ ...s, residualGainDb: +(e.target as HTMLInputElement).value })} /><output for="lc-rg">{formatDb(rg, 'dB', locale, 0)}</output></div>
                </div>
              </div>
            )}
          </div>
          {cmp?.residual && slot === 'R' && <p class="note note--safety small" id="lc-residual-note">{t('lossy.residualWarn')}</p>}
          {otherVariant && <button type="button" class="btn lossy-b-bitrate" onClick={() => chooseBitrate(otherVariant.id)}>
            {t('engRoomsB.lossy.switch', { rate: rate(otherVariant) })}
          </button>}
          <div class="lossy-b-feedback">
            {loading && <progress aria-label={t('lossy.loading')} max={1} value={progress} />}
            <p class="small rooms-b-status" role="status" data-stamped={stamped}>
              {stamped ? t('engCore.passport.stamped') : cmp && cmp !== full ? t('engRoomsB.lossy.preview')
                : loading ? t('lossy.loading') : ''}
            </p>
          </div>
        </div>
      </div>
      <div class="lc__controls">
        <div class="field">
          <label for="lc-clip">{t('samples.choose')}</label>
          <select id="lc-clip" value={s.clip} onChange={(e) => setS({ ...s, clip: (e.target as HTMLSelectElement).value })}>
            <ClipOptions clips={clips} locale={locale} />
          </select>
        </div>
        <div class="field">
          <label for="lc-var">{t('lossy.candidate')}</label>
          <select id="lc-var" value={s.variant} onChange={(e) => setS({ ...s, variant: (e.target as HTMLSelectElement).value })}>
            {VARIANT_ORDER.filter((v) => clip?.variants.some((x) => x.id === v)).map((v) => <option value={v}>{VARIANT_LABEL[v]}</option>)}
          </select>
        </div>
      </div>
      <ClipCredit clip={clip} locale={locale} />
      <p class="lc__first">{t('lossy.listenFirst')} <a href={pathFor('challenge.abx', locale)} data-abx-preset={`${s.clip}|${s.variant}`}
        onClick={() => { try { sessionStorage.setItem('labsound.state.abx.preset', JSON.stringify({ clip: s.clip, variant: s.variant })); } catch { /* ignore */ } }}>{t('lossy.blindCta')}</a>
        {' · '}<a href={pathFor('lab', locale)} onClick={() => setPreset('lab', { clip: s.clip, a: 'flac', b: s.variant })}>{t('lossy.labCta')}</a></p>

      <p class="small">{t('lossy.switchHint')}</p>
      {cmp?.residual && slot !== 'R' && <p class="note note--safety small" id="lc-residual-note">{t('lossy.residualWarn')}</p>}
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}

      <div ref={plotsAnchor} class="lossy-b-plots-anchor" />
      {full && (
        <>
          <span class="visually-hidden" data-testid="lossy-full">{t('engRoomsB.lossy.complete')}</span>
          <dl class="readouts">
            <div><dt>{t('lossy.fileSize')}</dt><dd>{variant && formatBytes(variant.byteLength, locale)}</dd><dd class="small">{t('lossy.ratio', { value: formatFixed(ratio, 1, locale) })}</dd></div>
            <div><dt>{t('lossy.bitrate')}</dt><dd>{variant && `${formatNumber(Math.round(variant.effectiveFileBitrateBps / 1000), locale)} kbps`}</dd><dd class="small">FLAC: {master && `${formatNumber(Math.round(master.effectiveFileBitrateBps / 1000), locale)} kbps`}</dd></div>
            <div><dt>{t('lossy.residualLevel')}</dt><dd>{full.residualRmsDb !== null ? formatDb(full.residualRmsDb, 'dBFS', locale) : '—'}</dd><dd class="small">{full.residualRelDb !== null ? t('lossy.residualRel', { value: formatDb(full.residualRelDb, 'dB', locale) }) : t('lossy.noAlign')}</dd></div>
          </dl>

          {lensSignals && <CodecLens locale={locale} refSig={lensSignals.a} candSig={lensSignals.b} sampleRate={full.sampleRate}
            rungs={rungs} current={s.variant} onRung={(id) => setS({ ...s, variant: id })} time={lensTime.current ?? undefined} onTime={(v) => { lensTime.current = v; }} />}
          {full.residualRelDb !== null && full.residualRelDb > -12 && <p class="note lc__noise">{t('lossy.noiseNote')}</p>}
          {full.eligible && plotsNear ? (
            <div class="lc__spectra">
              <div class="seg lc__layout" role="group" aria-label={t('lossy.layout')}>
                <button type="button" aria-pressed={layout === 'wipe'} onClick={() => setLayout('wipe')}>{t('lossy.layoutWipe')}</button>
                <button type="button" aria-pressed={layout === 'side'} onClick={() => setLayout('side')}>{t('lossy.layoutSide')}</button>
              </div>
              {layout === 'wipe' ? (
                <figure class="lc__wipe">
                  <div class="lc__wipe-stage" ref={wipeBox}
                    onPointerMove={(e) => { if (!dragWipe.current || !wipeBox.current) return; const r = wipeBox.current.getBoundingClientRect(); setWipe(Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100))); }}
                    onPointerUp={() => { dragWipe.current = false; }} onPointerCancel={() => { dragWipe.current = false; }}>
                    <SpectroView locale={locale} signal={null} spectrogram={specA} sampleRate={full.sampleRate} sourceDuration={sourceDuration} settings={settings} title={`${t('lossy.spectroA')} ◀ ▶ ${t('lossy.spectroB')}`} cursor={cursor} onCursor={setCursor} allow3d={false} />
                    {/* Same component, settings and colour scale; clipped so only the right part shows the encoded version. CSSOM (CSP-safe). */}
                    <div class="lc__wipe-top" ref={(el) => { if (el) { el.inert = true; el.style.clipPath = `inset(0 0 0 ${wipe}%)`; } }}>
                      <SpectroView locale={locale} signal={null} spectrogram={specB} sampleRate={full.sampleRate} sourceDuration={sourceDuration} settings={settings} title={`${t('lossy.spectroA')} ◀ ▶ ${t('lossy.spectroB')}`} cursor={cursor} onCursor={setCursor} allow3d={false} />
                    </div>
                    <span class="lc__wipe-line" aria-hidden="true" ref={(el) => { if (el) el.style.left = `${wipe}%`; }}
                      onPointerDown={(e) => { dragWipe.current = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }}>
                      <span class="lc__wipe-knob">⟷</span>
                    </span>
                    <span class="lc__wipe-tag lc__wipe-tag--a" aria-hidden="true">{t('lossy.spectroA')}</span>
                    <span class="lc__wipe-tag lc__wipe-tag--b" aria-hidden="true">{t('lossy.spectroB')}</span>
                  </div>
                  <label class="field lc__wipe-range"><span class="label">{t('lossy.wipeLabel')}</span>
                    <input type="range" min={0} max={100} step={1} value={wipe} onInput={(e) => setWipe(+(e.target as HTMLInputElement).value)}
                      aria-valuetext={t('lossy.wipeValue', { a: Math.round(wipe), b: 100 - Math.round(wipe) })} /></label>
                  <figcaption class="small">{t('lossy.wipeNote')}</figcaption>
                </figure>
              ) : (
                <>
                  <SpectroView locale={locale} signal={null} spectrogram={specA} sampleRate={full.sampleRate} sourceDuration={sourceDuration} settings={settings} title={t('lossy.spectroA')} cursor={cursor} onCursor={setCursor} allow3d={false} />
                  <SpectroView locale={locale} signal={null} spectrogram={specB} sampleRate={full.sampleRate} sourceDuration={sourceDuration} settings={settings} title={t('lossy.spectroB')} cursor={cursor} onCursor={setCursor} allow3d={false} />
                </>
              )}
              <SpectroView locale={locale} signal={null} spectrogram={specDiff} sampleRate={full.sampleRate} sourceDuration={sourceDuration} settings={{ ...settings, dbMin: -24, dbMax: 24 }} title={t('lossy.spectroDiff')} cursor={cursor} onCursor={setCursor} allow3d={false} />
              {specR && <SpectroView locale={locale} signal={null} spectrogram={specR} sampleRate={full.sampleRate} sourceDuration={sourceDuration} settings={settings} title={t('lossy.spectroResidual')} cursor={cursor} onCursor={setCursor} />}
            </div>
          ) : !full.eligible && <p class="note">{t('lossy.noAlign')}</p>}

          <div class="explain">
            <p>{t('lossy.explore')}</p>
            {atLeast(depth, 'understand') && <p>{t('lossy.understand')}</p>}
            {atLeast(depth, 'investigate') && <p>{t('lossy.investigate')}</p>}
          </div>

          {atLeast(depth, 'understand') && (
            <div class="lc__details">
              <section class="panel">
                <h3>{t('lossy.alignment')}</h3>
                <p>{t('lossy.aligned', { lag: t('common.samples', { count: full.integerLag }), rate: formatRate(full.sampleRate, locale), corr: formatFixed(full.alignment.peakCorrelation, 5, locale) })}</p>
                <h3>{t('lossy.levels')}</h3>
                <p>{t('lossy.levelsBody', { a: formatDb(full.loudness.ref.integratedLufs, 'LUFS', locale, 2), b: formatDb(full.loudness.cand.integratedLufs, 'LUFS', locale, 2), gain: formatDb((full.gain.gainsDb.cand ?? 0) - (full.gain.gainsDb.ref ?? 0), 'dB', locale, 2) })}</p>
              </section>
              {atLeast(depth, 'investigate') && (
                <section class="panel">
                  <div class="section-row"><h3>{t('lossy.processing')}</h3><button type="button" class="btn btn--small" onClick={exportJson}>{t('common.exportJson')}</button></div>
                  <ol class="small mono-list">{full.processing.map((p) => <li><code>{p.kind}</code> {Object.entries(p.params).map(([k, v]) => `${k}=${typeof v === 'number' ? +v.toFixed(4) : v}`).join(', ')} <span class="evidence">{p.method}</span></li>)}</ol>
                  <h3>{t('lossy.codecDetails')}</h3>
                  <p class="small"><code>{variant?.encoderVersion.split(' Copyright')[0]}</code></p>
                  <p class="small"><code>ffmpeg {variant?.encoderArgs.join(' ')}</code></p>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
