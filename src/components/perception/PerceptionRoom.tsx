/** @jsxImportSource preact */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { translate, formatFixed, formatNumber } from '../../lib/i18n';
import { createStaircase, PERCEPTION_STAIRCASES } from '../../lib/experiments/staircase';
import { toneSamples, lowpassNoise, withGap, sequence } from '../../lib/dsp/stimuli';
import { playOnce, playLoop, ramp, type LoopHandle } from '../../lib/state/synth';
import { stopAll } from '../../lib/state/audio';
import { saveResult } from '../../lib/state/results';
import { useDepth, atLeast } from '../../lib/state/depth';

const FS = 48000;
const TONE_DB = -30, NOISE_DB = -32;
const coin = (): 0 | 1 => (crypto.getRandomValues(new Uint8Array(1))[0] & 1) as 0 | 1;

type Kind = keyof typeof PERCEPTION_STAIRCASES;

function Experiment({ kind, locale, equipment }: { kind: Kind; locale: Locale; equipment: string }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const cfg = PERCEPTION_STAIRCASES[kind];
  const sc = useRef<ReturnType<typeof createStaircase> | null>(null);
  const [trialN, setTrialN] = useState(0);
  const [target, setTarget] = useState<0 | 1>(0);
  const [busy, setBusy] = useState(false);
  const [heard, setHeard] = useState(false);
  /** The finished row, kept while saving failed so the visitor can retry. */
  type Row = Parameters<typeof saveResult>[0] & Record<string, unknown>;
  const [unsaved, setUnsaved] = useState<Row | null>(null);
  const persist = (row: Row) => {
    setUnsaved(null);
    saveResult(row).catch(() => setUnsaved(row));
  };
  const [result, setResult] = useState<{ threshold: number | null; trials: number; reversals: number } | null>(null);
  const seed = useRef(1);

  const stimulus = (which: 0 | 1, value: number) => {
    if (kind === 'pitch') {
      const a = ramp(toneSamples(1000, FS, 300), FS, 20), b = ramp(toneSamples(1000 + value, FS, 300), FS, 20);
      return which === 0 ? sequence(FS, [b, a], 400) : sequence(FS, [a, b], 400); // `which` = index of the higher tone
    }
    const n1 = ramp(lowpassNoise(FS, 400, 8000, seed.current++), FS, 5), n2 = ramp(lowpassNoise(FS, 400, 8000, seed.current++), FS, 5);
    return which === 0 ? sequence(FS, [withGap(n1, FS, value), n2], 400) : sequence(FS, [n1, withGap(n2, FS, value)], 400);
  };
  const play = async () => {
    if (!sc.current) return;
    setBusy(true);
    try { await playOnce(`perception-${kind}`, stimulus(target, sc.current.state.value), FS, kind === 'pitch' ? TONE_DB : NOISE_DB); setHeard(true); }
    finally { setBusy(false); }
  };
  const start = () => { sc.current = createStaircase(cfg); setResult(null); setUnsaved(null); setTrialN(1); setTarget(coin()); setHeard(false); };
  const answer = (a: 0 | 1) => {
    const s = sc.current!; s.respond(a === target);
    if (s.state.done) {
      const th = s.threshold();
      setResult({ threshold: th, trials: s.state.trials, reversals: s.state.reversals.length });
      persist({ config: { id: crypto.randomUUID() }, kind: `perception.${kind}`, status: th ? 'completed' : 'incomplete', n: s.state.trials, correct: s.state.history.filter((h) => h.correct).length, pValue: null, threshold: th, unit: kind === 'pitch' ? 'Hz' : 'ms', method: 'labsound.staircase.2down1up@1', equipment: equipment.slice(0, 200) });
      setTrialN(0);
    } else { setTrialN(s.state.trials + 1); setTarget(coin()); setHeard(false); }
  };
  const unit = kind === 'pitch' ? 'Hz' : 'ms';
  return (
    <div class="pc__exp">
      {trialN === 0 ? (
        <>
          {result && (
            <div class="pc__result" role="status">
              {result.threshold === null ? <p>{t('perception.tooFew')}</p> : (
                <p class="ld__big">{kind === 'pitch'
                  ? t('perception.pitchResult', { value: formatFixed(result.threshold, 1, locale), cents: formatFixed(1200 * Math.log2((1000 + result.threshold) / 1000), 1, locale) })
                  : t('perception.gapResult', { value: formatFixed(result.threshold, 1, locale) })}</p>
              )}
              <p class="small">{t('perception.resultCounts', { trials: result.trials, reversals: result.reversals })}</p>
              <p class="small note">{t('perception.resultNote')}</p>
              {unsaved && (
                <p class="note" role="alert">{t('perception.saveFailed')}{' '}
                  <button type="button" class="btn" onClick={() => persist(unsaved)}>{t('perception.saveRetry')}</button></p>
              )}
            </div>
          )}
          <button type="button" class="btn btn--solid" onClick={start}>{t('perception.start')}</button>
        </>
      ) : (
        <>
          <p class="small">{t('perception.trial', { n: trialN })} · {t('perception.current', { value: `${formatNumber(+sc.current!.state.value.toFixed(2), locale)} ${unit}` })}</p>
          <button type="button" class="btn" onClick={play} disabled={busy}>{heard ? t('perception.replay') : t('perception.playPair')}</button>
          <div class="ld__pair">
            <button type="button" class="btn btn--solid abx__answer" disabled={!heard || busy} onClick={() => answer(0)}>{t('perception.first')}</button>
            <button type="button" class="btn btn--solid abx__answer" disabled={!heard || busy} onClick={() => answer(1)}>{t('perception.second')}</button>
          </div>
        </>
      )}
    </div>
  );
}

export default function PerceptionRoom({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [depth] = useDepth();
  const [equipment, setEquipment] = useState('');
  const [mask, setMask] = useState<'tone' | 'both' | 'noise' | null>(null);
  const loop = useRef<LoopHandle | null>(null);
  useEffect(() => () => loop.current?.stop(), []);

  const maskSignal = (m: 'tone' | 'both' | 'noise') => {
    // 1 s loop: tone at −45 dBFS-equivalent relative to noise masker; band-limited noise via 1.25 kHz low-pass minus 0.8 kHz low-pass (≈ band around 1 kHz)
    const tone = toneSamples(1000, FS, 1000);
    const hi = lowpassNoise(FS, 1000, 1250, 11, 511, false), lo = lowpassNoise(FS, 1000, 800, 11, 511, false);
    let bp = 0; for (let i = 0; i < FS; i++) bp = Math.max(bp, Math.abs(hi[i] - lo[i]));
    const out = new Float32Array(FS);
    for (let i = 0; i < FS; i++) {
      const band = (hi[i] - lo[i]) / (bp || 1);
      out[i] = (m !== 'noise' ? 0.06 * tone[i] : 0) + (m !== 'tone' ? 0.45 * band : 0);
    }
    return ramp(out, FS, 5);
  };
  const toggleMask = async (m: 'tone' | 'both' | 'noise') => {
    if (mask === m) { loop.current?.stop(); return; }
    if (loop.current) { loop.current.update(maskSignal(m)); setMask(m); return; }
    const h = await playLoop('perception-mask', maskSignal(m), FS, -12) as LoopHandle & { onstop?: () => void };
    h.onstop = () => { loop.current = null; setMask(null); };
    loop.current = h; setMask(m);
  };
  const hf = (f: number) => { stopAll(); playOnce('perception-hf', ramp(toneSamples(f, FS, 700), FS, 30), FS, -36); };

  return (
    <div class="pc">
      <p class="note note--safety pc__safety">{t('perception.safety')}</p>
      <label class="field pc__equip"><span class="label">{t('perception.equipment')}</span>
        <input type="text" maxLength={200} value={equipment} placeholder={t('perception.equipmentPlaceholder')} onInput={(e) => setEquipment((e.target as HTMLInputElement).value)} /></label>
      <div class="pc__grid">
        <section class="panel" aria-labelledby="pt"><h3 id="pt">{t('perception.pitchTitle')}</h3><p>{t('perception.pitchBody')}</p><Experiment kind="pitch" locale={locale} equipment={equipment} /></section>
        <section class="panel" aria-labelledby="gt"><h3 id="gt">{t('perception.gapTitle')}</h3><p>{t('perception.gapBody')}</p><Experiment kind="gap" locale={locale} equipment={equipment} /></section>
      </div>
      <section class="panel" aria-labelledby="mt">
        <h3 id="mt">{t('perception.maskTitle')}</h3><p>{t('perception.maskBody')}</p>
        <div class="cluster">
          {(['tone', 'both', 'noise'] as const).map((m) => <button type="button" class="btn" aria-pressed={mask === m} onClick={() => toggleMask(m)}>{mask === m ? t('common.stop') : t(m === 'tone' ? 'perception.maskTone' : m === 'both' ? 'perception.maskBoth' : 'perception.maskNoise')}</button>)}
        </div>
      </section>
      <section class="panel" aria-labelledby="ht">
        <h3 id="ht">{t('perception.hfTitle')}</h3><p>{t('perception.hfBody')}</p>
        <div class="cluster">{[1000, 4000, 8000, 12000, 14000, 16000].map((f) => <button type="button" class="btn btn--small" onClick={() => hf(f)}>{t('perception.hfPlay', { f: `${formatNumber(f / 1000, locale)} kHz` })}</button>)}</div>
        <p class="small">{t('perception.hfNote')}</p>
      </section>
      <div class="explain">
        <p>{t('perception.explore')}</p>
        {atLeast(depth, 'understand') && <p>{t('perception.understand')}</p>}
        {atLeast(depth, 'investigate') && <p>{t('perception.investigate')}</p>}
      </div>
    </div>
  );
}
