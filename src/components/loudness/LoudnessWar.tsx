/** @jsxImportSource preact */
/**
 * Loudness war (signature interaction of the Loudness room).
 * The visitor pushes a real recording into a look-ahead limiter (built in the browser) and sees the
 * waveform flatten and the short-term loudness rise. Then they switch on loudness normalisation
 * (as streaming services do): both versions are matched by measured integrated loudness (BS.1770),
 * the match is verified by measuring the gain-adjusted signals again, and the "loud" master keeps
 * only its lost dynamics. Every number on screen is measured on the audio that is actually played.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import ClipOptions, { ClipCredit } from '../ClipOptions';
import type { DecodedAudio, Locale, LoudnessReport } from '../../contracts';
import { translate, formatDb, formatFixed } from '../../lib/i18n';
import { loadManifest, loadVariant, type Clip, forListening } from '../../lib/state/library';
import { truePeakOversamplingFactor, measureLoudness, decideGain } from '../../lib/loudness/bs1770';
import { shortTermSeries, limit } from '../../lib/loudness/series';
import { getEngine, claim } from '../../lib/state/session';
import { setupPlot, drawSeries, themeColors } from '../../lib/viz/plot2d';

type Ver = 'M' | 'C';
interface Side { ch: Float32Array[]; report: LoudnessReport; series: { t: number[]; lufs: number[] } }

const scaled = (ch: Float32Array[], db: number) => { const g = 10 ** (db / 20); return ch.map((c) => Float32Array.from(c, (v) => v * g)); };
const tick = () => new Promise((r) => setTimeout(r, 20));

function envelope(ch: Float32Array[], cols: number): Float32Array {
  const n = ch[0].length, env = new Float32Array(cols);
  for (let k = 0; k < cols; k++) {
    let p = 0;
    for (let i = Math.floor((k * n) / cols), e = Math.floor(((k + 1) * n) / cols); i < e; i++) for (const c of ch) { const v = Math.abs(c[i]); if (v > p) p = v; }
    env[k] = p;
  }
  return env;
}

export default function LoudnessWar({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [clips, setClips] = useState<Clip[]>([]);
  const [clipId, setClipId] = useState('jazz-trio');
  const [rate, setRate] = useState(48000);
  const [master, setMaster] = useState<Side | null>(null);
  const [crushed, setCrushed] = useState<Side | null>(null);
  const [drive, setDrive] = useState(9);
  const [pending, setPending] = useState(9);
  const [norm, setNorm] = useState(false);
  const [gains, setGains] = useState<{ M: number; C: number; norm: boolean; att: number; ok: boolean }>({ M: 0, C: 0, norm: false, att: 0, ok: false });
  // Integrated loudness RE-MEASURED on the exact scaled samples sent to playback (not pre-gain loudness + gain).
  const [played, setPlayed] = useState<{ M: number | null; C: number | null; same: boolean; unlimited: boolean } | null>(null);
  const [residual, setResidual] = useState<number | null>(null);
  const [busy, setBusy] = useState(true);
  const [now, setNow] = useState<Ver | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const plot = useRef<HTMLCanvasElement>(null);
  const waveM = useRef<HTMLCanvasElement>(null);
  const waveC = useRef<HTMLCanvasElement>(null);
  const unsub = useRef<(() => void) | null>(null);
  const job = useRef(0);
  /** Direct manipulation: dragging the loud master's waveform previews the drive; releasing applies it. */
  const grab = useRef<{ y: number; d: number } | null>(null);
  const pendingRef = useRef(9);
  pendingRef.current = pending;

  useEffect(() => { loadManifest().then((m) => setClips(m.clips.filter(forListening))).catch(() => setErr('E_INTERNAL')); return () => { unsub.current?.(); }; }, []);

  // 1. load and measure the lossless master
  useEffect(() => {
    const clip = clips.find((c) => c.id === clipId); if (!clip) return;
    const id = ++job.current; setBusy(true); setMaster(null); setCrushed(null); stop();
    (async () => {
      try {
        const a = await loadVariant(clip, clip.variants.find((v) => v.id === 'flac')!); await tick();
        if (id !== job.current) return;
        setRate(a.sampleRate);
        setMaster({ ch: a.float, report: measureLoudness(a.float, a.sampleRate), series: shortTermSeries(a.float, a.sampleRate) });
      } catch (e: any) { setErr(e?.code ?? 'E_DECODE_FAILED'); setBusy(false); }
    })();
  }, [clips, clipId]);

  // 2. build and measure the limited master whenever the drive or the source changes
  useEffect(() => {
    if (!master) return;
    const id = ++job.current; setBusy(true);
    (async () => {
      await tick();
      const ch = limit(master.ch, rate, drive, -1);
      await tick(); if (id !== job.current) return;
      setCrushed({ ch, report: measureLoudness(ch, rate), series: shortTermSeries(ch, rate) });
    })();
  }, [master, drive]);

  // 3. decide playback gains (none, or loudness-matched with a −1 dBTP ceiling), verify, and load the engine
  useEffect(() => {
    if (!master || !crushed) return;
    const id = ++job.current; setBusy(true); setResidual(null);
    (async () => {
      // Without normalisation both keep their own level, but are turned down together (never boosted) so that
      // neither exceeds −1 dBTP: the loudness gap stays intact and the limiter's inter-sample overs cannot clip.
      let g = { M: 0, C: 0, norm, att: 0, ok: !norm };
      if (norm) {
        const d = decideGain({ M: master.report, C: crushed.report }, 'M', { maxTruePeakDbtp: -1 });
        if (d.status !== 'refused' && Number.isFinite(d.gainsDb.M) && Number.isFinite(d.gainsDb.C)) g = { M: d.gainsDb.M, C: d.gainsDb.C, norm, att: d.commonAttenuationDb, ok: true };
      } else {
        const att = Math.max(0, Math.max(master.report.truePeakDbtp, crushed.report.truePeakDbtp) + 1);
        g = { M: -att, C: -att, norm, att, ok: true };
      }
      const pm = scaled(master.ch, g.M), pc = scaled(crushed.ch, g.C);
      await tick();
      const a = measureLoudness(pm, rate).integratedLufs, b = measureLoudness(pc, rate).integratedLufs;
      if (id !== job.current) return;
      const same = master.ch.every((c, k) => c.every((v, i) => v === crushed.ch[k][i]));
      // no gain reduction anywhere: the output is the input times the drive gain (to float32 rounding)
      const gd = 10 ** (drive / 20), unlimited = !same && master.ch.every((c, k) => c.every((v, i) => Math.abs(crushed.ch[k][i] - v * gd) <= 1e-6 * Math.max(1, Math.abs(v * gd))));
      setPlayed({ M: a, C: b, same, unlimited });
      setResidual(a !== null && b !== null ? Math.abs(a - b) : null);
      try {
        const engine = await getEngine(); if (id !== job.current) return;
        const wasPlaying = now; claim('loudness-war'); engine.stop();
        const mk = (ch: Float32Array[]): DecodedAudio => ({ sourceId: 'loudness-war', sampleRate: rate, channels: ch.length, frames: ch[0].length, float: ch, bitsPerSample: null });
        await engine.load('WM', mk(master.ch), g.M);
        await engine.load('WC', mk(crushed.ch), g.C);
        unsub.current?.(); unsub.current = engine.onState((s) => { if (s.status !== 'playing') setNow(null); });
        if (wasPlaying) { engine.switchTo(wasPlaying === 'M' ? 'WM' : 'WC'); await engine.play(); setNow(wasPlaying); }
      } catch (e: any) { setErr(e?.code ?? 'E_NO_AUDIO_CONTEXT'); }
      setGains(g); setBusy(false);
    })();
  }, [master, crushed, norm]);

  async function hear(v: Ver) {
    const e = await getEngine(); claim('loudness-war');
    e.switchTo(v === 'M' ? 'WM' : 'WC');
    if (!now) await e.play();
    setNow(v);
  }
  async function stop() { if (!now) return; (await getEngine()).pause(); setNow(null); }

  // drawing
  useEffect(() => {
    const draw = () => {
      if (!master || !crushed) return;
      for (const [ref, side, g] of [[waveM, master, gains.M], [waveC, crushed, gains.C]] as const) {
        const c = ref.current; if (!c) continue;
        const dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
        c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
        const ctx = c.getContext('2d')!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
        const colors = themeColors(c);
        // While the visitor drags the loud master, preview the new drive (the original pushed into the −1 dBFS ceiling);
        // the measured limiter output replaces it on release.
        const preview = side === crushed && pending !== drive;
        const env = envelope(preview ? master.ch : side.ch, Math.max(1, Math.floor(w))), k = 10 ** (g / 20);
        const pre = preview ? 10 ** (pending / 20) : 1, ceil = preview ? 10 ** (-1 / 20) : Infinity;
        ctx.fillStyle = side === crushed ? colors.room : colors.ink2;
        for (let x = 0; x < env.length; x++) { const a = Math.min(1, Math.min(env[x] * pre, ceil) * k) * (h / 2 - 1); ctx.fillRect(x, h / 2 - a, 1, Math.max(1, 2 * a)); }
        ctx.fillStyle = colors.axis; ctx.fillRect(0, 1, w, 1); ctx.fillRect(0, h - 2, w, 1); // full scale lines
      }
      const sm = master.series, sc = crushed.series;
      const all = [...sm.lufs.map((v) => v + gains.M), ...sc.lufs.map((v) => v + gains.C)].filter(Number.isFinite);
      const hi = Math.ceil((Math.max(...all) + 2) / 3) * 3, lo = Math.min(hi - 12, Math.floor((Math.min(...all) - 2) / 3) * 3);
      const end = Math.max(sm.t[sm.t.length - 1] ?? 3, 3.1);
      const f = setupPlot(plot.current!, { min: 3, max: end, label: t('loudness.warAxisT'), format: (v) => formatFixed(v, 0, locale) }, { min: lo, max: hi, label: 'LUFS' });
      drawSeries(f, sm.t, sm.lufs.map((v) => v + gains.M), f.colors.ink2, 2, [6, 4]);
      drawSeries(f, sc.t, sc.lufs.map((v) => v + gains.C), f.colors.room, 3);
    };
    draw();
    const ro = new ResizeObserver(draw); if (plot.current) ro.observe(plot.current);
    return () => ro.disconnect();
  }, [master, crushed, gains, locale, pending, drive]);

  const I = (v: Ver) => (played ? played[v] : null);
  const gap = played && played.M !== null && played.C !== null ? played.C - played.M : null;
  const matched = gains.norm && gains.ok && residual !== null && Number.isFinite(residual) && residual <= 0.1;
  const crestLost = master && crushed ? master.report.crestFactorDb - crushed.report.crestFactorDb : null;
  const card = (v: Ver, s: Side | null, g: number, wave: typeof waveM) => (
    <div class={`lw__ver${now === v ? ' is-on' : ''}`}>
      <div class="lw__head">
        <h4>{t(v === 'M' ? 'loudness.warOriginal' : 'loudness.warLoud')}</h4>
        <button type="button" class="btn btn--solid" aria-pressed={now === v} disabled={busy || !s} onClick={() => (now === v ? stop() : hear(v))}>{now === v ? t('loudness.warStop') : t('loudness.warHear')}</button>
      </div>
      {v === 'C'
        ? <canvas ref={wave} class="lw__wave lw__wave--drag" role="img" aria-label={`${t('loudness.warWaveLabel')} ${t('loudness.warDragHint')}`}
            onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); grab.current = { y: e.clientY, d: pendingRef.current }; }}
            onPointerMove={(e) => { if (!grab.current) return; const h = (e.currentTarget as HTMLElement).clientHeight; setPending(Math.max(0, Math.min(18, Math.round(grab.current.d + ((grab.current.y - e.clientY) / h) * 18)))); }}
            onPointerUp={() => { if (grab.current) { grab.current = null; setDrive(pendingRef.current); } }}
            onPointerCancel={() => { grab.current = null; setPending(drive); }} />
        : <canvas ref={wave} class="lw__wave" role="img" aria-label={t('loudness.warWaveLabel')} />}
      <dl class="lw__nums">
        <div><dt>{t('loudness.integrated')}</dt><dd>{s && !busy ? formatDb(I(v), 'LUFS', locale) : '…'}</dd></div>
        <div><dt>{t('loudness.lra')}</dt><dd>{s ? formatDb(s.report.loudnessRangeLu, 'LU', locale, 1, false) : '…'}</dd></div>
        <div><dt>{t('loudness.crest')}</dt><dd>{s ? formatDb(s.report.crestFactorDb, 'dB', locale, 1, false) : '…'}</dd></div>
        <div><dt>{t('loudness.truePeak')}</dt><dd>{s ? formatDb(s.report.truePeakDbtp + g, 'dBTP', locale) : '…'}</dd></div>
      </dl>
    </div>
  );

  return (
    <section class="panel lw" aria-labelledby="lw-title">
      <h3 id="lw-title">{t('loudness.warTitle')}</h3>
      <p>{t('loudness.warIntro')}</p>
      <div class="lw__controls">
        <div class="field"><label for="lw-clip">{t('samples.choose')}</label>
          <select id="lw-clip" value={clipId} onChange={(e) => setClipId((e.target as HTMLSelectElement).value)}><ClipOptions clips={clips} locale={locale} /></select></div>
        <div class="field lw__drive"><label for="lw-drive">{t('loudness.warDrive', { db: formatFixed(pending, 0, locale) })}</label>
          <input id="lw-drive" type="range" min="0" max="18" step="1" value={pending} aria-valuetext={`${formatFixed(pending, 0, locale)} dB`}
            onInput={(e) => setPending(+(e.target as HTMLInputElement).value)} onChange={(e) => setDrive(+(e.target as HTMLInputElement).value)} /></div>
        <label class="lw__switch"><input type="checkbox" role="switch" aria-describedby="lw-norm-hint" checked={norm} onChange={(e) => setNorm((e.target as HTMLInputElement).checked)} /> <span>{t('loudness.warNorm')}</span></label>
      </div>
      <p class="small lw__hint" id="lw-norm-hint">{t('loudness.warNormHint')} {t('loudness.warDragHint')}</p>
      <ClipCredit clip={clips.find((clip) => clip.id === clipId)} locale={locale} />
      <p class="small note note--safety">{t('safety.short')}</p>
      <div class="lw__pair">{card('M', master, gains.M, waveM)}{card('C', crushed, gains.C, waveC)}</div>
      <figure class="lw__fig">
        <canvas ref={plot} class="ff__plot" role="img" aria-label={t('loudness.warChartLabel')} />
        <figcaption class="small"><span class="k k--muted">{t('loudness.warOriginal')}</span> · <span class="k k--s">{t('loudness.warLoud')}</span> · {t('loudness.warCaption')}</figcaption>
      </figure>
      <div class="lw__verdict" aria-live="polite" role="status">
        {busy || gains.norm !== norm ? <p>{t('loudness.warMeasuring')}</p>
          : played?.same ? <p class="lw__big">{t('loudness.warInactive')}</p>
          : gains.norm ? (matched
            ? <p class="lw__big">{played?.unlimited ? t('loudness.warUnlimited') : t('loudness.warMatched', { r: formatFixed(residual!, 2, locale), crest: crestLost !== null ? formatFixed(crestLost, 1, locale) : '—' })}</p>
            : <p class="lw__big">{t('loudness.warNoMatch')}</p>)
          : gap !== null && <p class="lw__big">{t('loudness.warGap', { gap: formatFixed(gap, 1, locale) })}</p>}
        {!busy && gains.att > 0.05 && <p class="small">{t('loudness.warCeiling', { db: formatFixed(gains.att, 1, locale) })}</p>}
        {master && <p class="small"><span class="evidence" data-e="measured">{t('common.measured')}</span> {t('loudness.warMethod', { factor: truePeakOversamplingFactor(rate) })}</p>}
      </div>
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
    </section>
  );
}
