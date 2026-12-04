/**
 * Stereo Space (E10) signature interaction: play a real stereo recording through a live, sample-accurate
 * Web Audio matrix and watch the OUTPUT on a vectorscope and correlation meter (both computed from AnalyserNodes
 * tapping the actual processed signal — measured, not illustrated).
 *   polarity:  R ← −R (optional)
 *   width:     L′ = ½(1+w)·L + ½(1−w)·R,  R′ = ½(1−w)·L + ½(1+w)·R   (M/S: S′ = w·S)
 *   balance:   gL = min(1, 1−b), gR = min(1, 1+b)
 *   mono fold (experiment only): L″ = R″ = ½(L′ + R′)
 * Mono-compatibility for the whole clip uses Sol's monoCompatibilityDb on the same matrix applied offline.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import ClipOptions, { ClipCredit } from '../ClipOptions';
import type { Locale } from '../../contracts';
import { translate, formatFixed } from '../../lib/i18n';
import { loadManifest, loadVariant, type Clip } from '../../lib/state/library';
import { getAudioContext, registerSound, unregisterSound, dbToGain } from '../../lib/state/audio';
import { correlation, monoCompatibilityDb, vectorscopePoints } from '../../lib/dsp/stereo';

const N = 2048;
type Graph = { src: AudioBufferSourceNode; set: (p: Params) => void; stop: () => void; aL: AnalyserNode; aR: AnalyserNode };
type Params = { w: number; b: number; inv: boolean; mono: boolean };

function matrix(p: Params) {
  const a = (1 + p.w) / 2, c = (1 - p.w) / 2, s = p.inv ? -1 : 1;
  const gL = Math.min(1, 1 - p.b), gR = Math.min(1, 1 + p.b);
  // rows: out L / out R; columns: in L / in R (after polarity), before mono fold
  const m = [[a * gL, c * s * gL], [c * gR, a * s * gR]];
  if (!p.mono) return m;
  return [[(m[0][0] + m[1][0]) / 2, (m[0][1] + m[1][1]) / 2], [(m[0][0] + m[1][0]) / 2, (m[0][1] + m[1][1]) / 2]];
}

export default function StereoStage({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [clips, setClips] = useState<Clip[]>([]);
  const [clipId, setClipId] = useState('jazz-trio');
  const clip = clips.find((entry) => entry.id === clipId);
  const [audio, setAudio] = useState<Float32Array[] | null>(null);
  const [p, setP] = useState<Params>({ w: 1, b: 0, inv: false, mono: false });
  const [playing, setPlaying] = useState(false);
  const [corr, setCorr] = useState<number | null>(null);
  const g = useRef<Graph | null>(null);
  const scope = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  useEffect(() => { loadManifest().then((m) => setClips(m.clips)).catch(() => {}); }, []);
  useEffect(() => {
    if (!clip) return;
    let live = true; setAudio(null);
    loadVariant(clip, clip.variants.find((v) => v.id === 'flac')!).then((a) => { if (live) setAudio(a.float); });
    return () => { live = false; };
  }, [clip]);
  useEffect(() => g.current?.set(p), [p]);
  useEffect(() => () => g.current?.stop(), []);

  // Whole-clip numbers from the same matrix, offline.
  const whole = useMemo(() => {
    if (!audio || audio.length < 2) return null;
    const m = matrix({ ...p, mono: false });
    const L = audio[0], R = audio[1], n = L.length;
    const l = new Float64Array(n), r = new Float64Array(n);
    for (let i = 0; i < n; i++) { l[i] = m[0][0] * L[i] + m[0][1] * R[i]; r[i] = m[1][0] * L[i] + m[1][1] * R[i]; }
    return { corr: correlation(l, r), mono: monoCompatibilityDb(l, r), l, r };
  }, [audio, p.w, p.b, p.inv]);

  const start = async () => {
    if (g.current) { g.current.stop(); return; }
    if (!audio) return;
    const ctx = await getAudioContext();
    const buf = ctx.createBuffer(2, audio[0].length, 48000);
    buf.copyToChannel(audio[0] as Float32Array<ArrayBuffer>, 0); buf.copyToChannel(audio[1] as Float32Array<ArrayBuffer>, 1);
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2);
    const gains = [0, 1, 2, 3].map(() => ctx.createGain()); // [LL, LR, RL, RR] = out row, in column
    src.connect(split);
    split.connect(gains[0], 0); split.connect(gains[1], 1); split.connect(gains[2], 0); split.connect(gains[3], 1);
    gains[0].connect(merge, 0, 0); gains[1].connect(merge, 0, 0); gains[2].connect(merge, 0, 1); gains[3].connect(merge, 0, 1);
    const out = ctx.createGain(); out.gain.value = 0; merge.connect(out); out.connect(ctx.destination);
    const split2 = ctx.createChannelSplitter(2); merge.connect(split2);
    const aL = ctx.createAnalyser(), aR = ctx.createAnalyser(); aL.fftSize = aR.fftSize = N;
    split2.connect(aL, 0); split2.connect(aR, 1);
    const set = (q: Params) => { const m = matrix(q); const tt = ctx.currentTime; [m[0][0], m[0][1], m[1][0], m[1][1]].forEach((v, i) => gains[i].gain.setTargetAtTime(v, tt, 0.01)); };
    set(p);
    const level = dbToGain(-18), t0 = ctx.currentTime;
    out.gain.setValueAtTime(0, t0); out.gain.linearRampToValueAtTime(level, t0 + 0.03);
    src.start();
    const stop = () => {
      const tt = ctx.currentTime; out.gain.cancelScheduledValues(tt); out.gain.setValueAtTime(out.gain.value, tt); out.gain.linearRampToValueAtTime(0, tt + 0.03);
      src.stop(tt + 0.05); setTimeout(() => out.disconnect(), 120);
      unregisterSound('stereo-stage'); g.current = null; setPlaying(false); setCorr(null);
    };
    registerSound('stereo-stage', stop);
    g.current = { src, set, stop, aL, aR }; setPlaying(true);
  };

  // Vectorscope: live from the analysers while playing, otherwise from the middle of the processed clip.
  useEffect(() => {
    const c = scope.current; if (!c) return;
    const ctx2 = c.getContext('2d')!; let raf = 0;
    const l = new Float32Array(N), r = new Float32Array(N);
    const draw = (live: boolean) => {
      const dpr = Math.min(2, devicePixelRatio || 1), size = c.clientWidth;
      if (c.width !== Math.round(size * dpr)) { c.width = c.height = Math.round(size * dpr); }
      const W = c.width, H = c.height, cx = W / 2, cy = H / 2, R = W * 0.46;
      let L: ArrayLike<number>, Rr: ArrayLike<number>;
      if (live && g.current) { g.current.aL.getFloatTimeDomainData(l); g.current.aR.getFloatTimeDomainData(r); L = l; Rr = r; }
      else if (whole) { const mid = Math.floor(whole.l.length / 2); L = whole.l.subarray(mid, mid + 8192); Rr = whole.r.subarray(mid, mid + 8192); if (p.mono) { const mm = Float64Array.from(L, (v, i) => (v + (Rr as Float64Array)[i]) / 2); L = mm; Rr = mm; } }
      else return;
      ctx2.fillStyle = live ? 'rgba(8,5,42,.28)' : '#08052A'; ctx2.fillRect(0, 0, W, H);
      ctx2.strokeStyle = 'rgba(255,255,255,.16)'; ctx2.lineWidth = dpr;
      ctx2.beginPath(); ctx2.arc(cx, cy, R, 0, Math.PI * 2); ctx2.moveTo(cx, cy - R); ctx2.lineTo(cx, cy + R); ctx2.moveTo(cx - R, cy); ctx2.lineTo(cx + R, cy); ctx2.stroke();
      const pts = vectorscopePoints(L as Float64Array, Rr as Float64Array, live ? N : 4096);
      let peak = 1e-6; for (let i = 0; i < pts.x.length; i++) peak = Math.max(peak, Math.abs(pts.x[i]), Math.abs(pts.y[i]));
      const k = R / Math.max(0.25, peak); // fixed floor so quiet passages do not blow up
      ctx2.fillStyle = '#14E0B0';
      for (let i = 0; i < pts.x.length; i++) ctx2.fillRect(cx + pts.x[i] * k, cy - pts.y[i] * k, 1.6 * dpr, 1.6 * dpr);
      if (live) { setCorr(correlation(l, r)); raf = requestAnimationFrame(() => draw(true)); }
    };
    draw(playing);
    return () => cancelAnimationFrame(raf);
  }, [playing, whole, p.mono]);

  const onStage = (e: PointerEvent) => {
    if (!dragging.current && e.type === 'pointermove') return;
    const r = stage.current!.getBoundingClientRect();
    const b = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
    setP((q) => ({ ...q, b: Math.round(b * 20) / 20 }));
  };
  const c = playing ? corr : whole?.corr ?? null;
  const cPos = c === null ? 50 : ((c + 1) / 2) * 100;

  return (
    <div class="st">
      <div class="st__left">
        <label class="field"><span class="label">{t('stereo.recording')}</span>
          <select value={clipId} onChange={(e) => { g.current?.stop(); setClipId((e.target as HTMLSelectElement).value); }}>
            <ClipOptions clips={clips} locale={locale} />
          </select></label>
        {clip?.native?.channels === 1 && <p class="small note">{clip.concept[locale]}</p>}
        <ClipCredit clip={clip} locale={locale} />
        <div class="st__stage" ref={stage} onPointerDown={(e) => { dragging.current = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); onStage(e); }}
          onPointerMove={onStage} onPointerUp={() => { dragging.current = false; }} aria-hidden="true">
          <span class="st__spk st__spk--l">L</span><span class="st__spk st__spk--r">R</span>
          <span class="st__image" ref={(el) => { if (el) { const wPct = Math.max(4, Math.min(1.8, p.mono ? 0 : p.w) * 34); el.style.width = `${wPct}%`; el.style.left = `${50 + p.b * 34}%`; } }} />
          <span class="st__head">◡</span>
        </div>
        <p class="small"><span class="evidence">{t('common.illustrative')}</span> {t('stereo.stageNote')}</p>
        <label class="field"><span class="label">{t('stereo.width')}: <output>{formatFixed(p.w * 100, 0, locale)} %</output></span>
          <input type="range" min={0} max={1.8} step={0.05} value={p.w} onInput={(e) => setP({ ...p, w: +(e.target as HTMLInputElement).value })} /></label>
        <label class="field"><span class="label">{t('stereo.balance')}: <output>{p.b === 0 ? t('stereo.centre') : p.b < 0 ? `${t('stereo.left')} ${formatFixed(-p.b * 100, 0, locale)} %` : `${t('stereo.right')} ${formatFixed(p.b * 100, 0, locale)} %`}</output></span>
          <input type="range" min={-1} max={1} step={0.05} value={p.b} onInput={(e) => setP({ ...p, b: +(e.target as HTMLInputElement).value })} /></label>
        <label class="if__check"><input type="checkbox" checked={p.inv} onChange={(e) => setP({ ...p, inv: (e.target as HTMLInputElement).checked })} /> {t('stereo.invert')}</label>
        <label class="if__check"><input type="checkbox" checked={p.mono} onChange={(e) => setP({ ...p, mono: (e.target as HTMLInputElement).checked })} /> {t('stereo.monoTry')}</label>
        {p.mono && <p class="small note">{t('stereo.monoWarn')}</p>}
        <button type="button" class="btn btn--solid" disabled={!audio} aria-pressed={playing} onClick={start}>{!audio ? t('common.loading') : playing ? t('waves.stop') : t('stereo.play')}</button>
        <p class="small note note--safety">{t('safety.short')}</p>
      </div>
      <div class="st__right">
        <figure class="st__scope">
          <canvas ref={scope} role="img" aria-label={`${t('stereo.vectorscope')}. ${t('stereo.correlation')}: ${c === null ? '—' : formatFixed(c, 2, locale)}`} />
          <figcaption class="small">{t('stereo.vectorscope')} · {playing ? t('stereo.liveOut') : t('stereo.staticOut')}</figcaption>
        </figure>
        <div class="st__meter" role="meter" aria-valuemin={-1} aria-valuemax={1} aria-valuenow={c ?? 0} aria-label={t('stereo.correlation')}>
          <span class="st__needle" ref={(el) => { if (el) el.style.left = `${cPos}%`; }} />
          <span>−1</span><span>0</span><span>+1</span>
        </div>
        <dl class="readouts" aria-live="polite">
          <div><dt>{t('stereo.correlation')}</dt><dd>{c === null ? '—' : formatFixed(c, 2, locale)}</dd></div>
          <div><dt>{t('stereo.mono')}</dt><dd>{whole?.mono == null ? '—' : whole.mono === -Infinity ? '−∞ dB' : `${formatFixed(whole.mono, 1, locale)} dB`}</dd><dd>{t('stereo.monoNote')}</dd></div>
        </dl>
        {whole && whole.mono !== null && whole.mono < -12 && <p class="stamp" role="status">{t('stereo.cancelStamp')}</p>}
        <p class="small">{t('stereo.vectorNote')}</p>
      </div>
    </div>
  );
}
