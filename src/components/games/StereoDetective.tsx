/**
 * Stereo detective: one of two versions of a real stereo recording has a stereo modification
 * (swap L/R, fold to mono, flip the polarity of R, or halve the width). Step 1: find the altered version.
 * Step 2: name the change. Instant feedback (casual game). Both versions are RMS-matched (mono fold and
 * width change alter level), so loudness is not a clue.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, Locale } from '../../contracts';
import { translate } from '../../lib/i18n';
import { loadManifest, loadVariant, type Clip, forStereoScoring } from '../../lib/state/library';
import { getEngine, claim } from '../../lib/state/session';

import { recordPractice } from '../../lib/engagement/practice';
import PracticeResult, { type PracticeResultData } from './PracticeResult';

const MODS = ['swap', 'mono', 'polarity', 'narrow'] as const;
type Mod = (typeof MODS)[number];
const ROUNDS = 4;
const rnd = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;

export function applyMod(L: Float32Array, R: Float32Array, m: Mod): [Float32Array, Float32Array] {
  const n = L.length, l = new Float32Array(n), r = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = L[i], b = R[i];
    if (m === 'swap') { l[i] = b; r[i] = a; }
    else if (m === 'mono') { l[i] = r[i] = (a + b) / 2; }
    else if (m === 'polarity') { l[i] = a; r[i] = -b; }
    else { const mid = (a + b) / 2, side = (a - b) / 4; l[i] = mid + side; r[i] = mid - side; } // width 50 %
  }
  return [l, r];
}
const power = (ch: Float32Array[]) => { let s = 0, n = 0; for (const c of ch) { for (let i = 0; i < c.length; i++) s += c[i] * c[i]; n += c.length; } return s / Math.max(1, n); };

export default function StereoDetective({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [clips, setClips] = useState<Clip[]>([]);
  const [state, setState] = useState<'idle' | 'preparing' | 'find' | 'name' | 'feedback' | 'done'>('idle');
  const [round, setRound] = useState(0);
  const [mod, setMod] = useState<Mod>('swap');
  const [altered, setAltered] = useState<1 | 2>(1);
  const [found, setFound] = useState<boolean | null>(null);
  const [named, setNamed] = useState<Mod | null>(null);
  const [score, setScore] = useState({ found: 0, named: 0 });
  const [playing, setPlaying] = useState(false);
  const [result, setResult] = useState<PracticeResultData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const unsub = useRef<(() => void) | null>(null);

  useEffect(() => { loadManifest().then((m) => setClips(m.clips.filter(forStereoScoring))).catch(() => setErr('E_INTERNAL')); return () => unsub.current?.(); }, []);

  async function prepare() {
    setState('preparing'); setFound(null); setNamed(null); setErr(null);
    try {
      const clip = clips[rnd(clips.length)];
      const a = await loadVariant(clip, clip.variants.find((v) => v.id === 'flac')!);
      if (a.float.length < 2) throw { code: 'E_INTERNAL' };
      const m = MODS[rnd(MODS.length)];
      const [l, r] = applyMod(a.float[0], a.float[1], m);
      // RMS-matched without boosting above −3 dB: if the modified version is quieter, lower the original instead
      const delta = 10 * Math.log10(power(a.float) / Math.max(1e-20, power([l, r])));
      const gOrig = -3 - Math.max(0, delta), gMod = gOrig + delta;
      const mk = (ch: Float32Array[]): DecodedAudio => ({ sourceId: 'stereo-detective', sampleRate: a.sampleRate, channels: 2, frames: ch[0].length, float: ch, bitsPerSample: null });
      const alt: 1 | 2 = rnd(2) === 0 ? 1 : 2;
      const engine = await getEngine(); claim('stereo-detective'); engine.stop(); engine.setLoop(null);
      await engine.load(alt === 1 ? 'S1' : 'S2', mk([l, r]), gMod);
      await engine.load(alt === 1 ? 'S2' : 'S1', mk(a.float), gOrig);
      engine.switchTo('S1');
      unsub.current?.(); unsub.current = engine.onState((s) => setPlaying(s.status === 'playing'));
      setMod(m); setAltered(alt); setState('find');
    } catch (e: any) { setErr(e?.code ?? 'E_DECODE_FAILED'); setState('idle'); }
  }
  const start = () => { setRound(0); setScore({ found: 0, named: 0 }); prepare(); };
  const play = async (v: 1 | 2) => { const e = await getEngine(); e.switchTo(v === 1 ? 'S1' : 'S2'); if (!playing) await e.play(); };
  const pick = (v: 1 | 2) => { const ok = v === altered; setFound(ok); setScore((s) => ({ ...s, found: s.found + (ok ? 1 : 0) })); setState('name'); };
  const name = (m: Mod) => { if (state !== 'name') return; void getEngine().then((e) => e.pause()); setNamed(m); setScore((s) => ({ ...s, named: s.named + (m === mod ? 1 : 0) })); setState('feedback'); };
  const next = () => {
    void getEngine().then((e) => e.stop());
    if (round + 1 < ROUNDS) { setRound(round + 1); void prepare(); }
    else {
      setResult(recordPractice({ game: 'stereo', score: score.found + score.named, total: ROUNDS * 2 }));
      setState('done');
    }
  };

  return (
    <section class="abx spot sd" aria-live="polite">
      <p class="small note">{t('sdet.note')}</p>
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
      {state === 'idle' && <button type="button" class="btn btn--solid" disabled={!clips.length} onClick={start}>{t('sdet.start')}</button>}
      {state === 'preparing' && <p role="status">{t('spot.preparing')}</p>}
      {(state === 'find' || state === 'name' || state === 'feedback') && (
        <>
          <p class="spot__level"><strong>{t('spot.round', { n: round + 1, total: ROUNDS })}</strong></p>
          <p>{state === 'find' ? t('sdet.find') : t('sdet.name')}</p>
          <div class="spot__pair">
            {([1, 2] as const).map((v) => (
              <div class={`spot__side${state === 'feedback' && v === altered ? ' is-master' : ''}`}>
                <button type="button" class="abx__pad spot__pad" onClick={() => play(v)}><b>{v}</b><span>{t(v === 1 ? 'spot.playA' : 'spot.playB')}</span></button>
                {state === 'find' && <button type="button" class="btn btn--solid" onClick={() => pick(v)}>{t('sdet.altered', { n: v })}</button>}
              </div>
            ))}
          </div>
          {state === 'name' && (
            <div class="cluster" role="group" aria-label={t('sdet.name')}>
              {MODS.map((m) => <button type="button" class="btn" onClick={() => name(m)}>{t(`sdet.mod_${m}`)}</button>)}
            </div>
          )}
          {state === 'feedback' && (
            <div class="spot__fb">
              <p class="ld__big">{found ? t('sdet.foundYes', { n: altered }) : t('sdet.foundNo', { n: altered })} {named === mod ? t('sdet.namedYes') : t('sdet.namedNo', { mod: t(`sdet.mod_${mod}`) })}</p>
              <p>{t(`sdet.why_${mod}`)}</p>
              <button type="button" class="btn btn--solid" onClick={next}>{t(round + 1 === ROUNDS ? 'engGames.finish' : 'engGames.next')}</button>
            </div>
          )}
        </>
      )}
      {state === 'done' && result && <PracticeResult locale={locale} score={score.found + score.named} total={ROUNDS * 2} result={result}
        next="exhibit.stereo" invitation={t('sdet.toRoom')} onAgain={() => setState('idle')}>
        <p>{t('sdet.final', { f: score.found, n2: score.named, n: ROUNDS })}</p>
      </PracticeResult>}
    </section>
  );
}
