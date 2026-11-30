/** @jsxImportSource preact */
/**
 * Casual game: pick the lossless master out of a level-matched pair. Instant
 * feedback (unlike formal ABX). Uses the same validated comparison pipeline,
 * so the pair is aligned and loudness-matched; only codec differences remain.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, Locale } from '../../contracts';
import { translate, pathFor } from '../../lib/i18n';
import { loadManifest, loadVariant, type Clip } from '../../lib/state/library';
import { compare } from '../../lib/compare/pipeline';
import { getEngine, claim } from '../../lib/state/session';

const LADDER = ['opus-64', 'mp3-128', 'aac-128', 'opus-128', 'mp3-v2', 'mp3-320'];
const LABEL: Record<string, string> = { 'mp3-128': 'MP3 128 kbps', 'mp3-v2': 'MP3 VBR V2', 'mp3-320': 'MP3 320 kbps', 'aac-128': 'AAC 128 kbps', 'opus-64': 'Opus 64 kbps', 'opus-128': 'Opus 128 kbps', 'vorbis-q3': 'Vorbis q3' };
const ROUNDS = 3;
const rnd = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;

export default function SpotGame({ locale }: { locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [clips, setClips] = useState<Clip[]>([]);
  const [state, setState] = useState<'idle' | 'preparing' | 'round' | 'feedback' | 'done'>('idle');
  const [level, setLevel] = useState(0);
  const [round, setRound] = useState(0);
  const [masterIs, setMasterIs] = useState<1 | 2>(1);
  const [picked, setPicked] = useState<1 | 2 | null>(null);
  const [score, setScore] = useState<number[]>([]);
  const [playing, setPlaying] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const unsub = useRef<(() => void) | null>(null);
  const variant = LADDER[level];

  useEffect(() => { loadManifest().then((m) => setClips(m.clips.filter((c) => c.id !== 'sweep-tones'))).catch(() => setErr('E_INTERNAL')); return () => unsub.current?.(); }, []);

  async function prepare(lv: number) {
    setState('preparing'); setPicked(null); setErr(null);
    try {
      // Some recording/codec pairs cannot be aligned with confidence (e.g. noise-like cymbals at Opus 64,
      // whose waveform is not preserved). Try other recordings instead of stalling.
      let c: ReturnType<typeof compare> | null = null;
      const order = [...clips].sort(() => (rnd(2) ? 1 : -1));
      for (const clip of order.slice(0, 6)) {
        const v = clip.variants.find((x) => x.id === LADDER[lv]); if (!v) continue;
        const [a, b] = await Promise.all([loadVariant(clip, clip.variants.find((x) => x.id === 'flac')!), loadVariant(clip, v)]);
        const cc = compare(a, b);
        if (cc.eligible && cc.gain.status !== 'refused') { c = cc; break; }
      }
      if (!c) throw { code: 'E_ALIGNMENT_UNCERTAIN' };
      const mk = (ch: Float32Array[]): DecodedAudio => ({ sourceId: 'spot', sampleRate: c.sampleRate, channels: ch.length, frames: ch[0].length, float: ch, bitsPerSample: null });
      const m: 1 | 2 = rnd(2) === 0 ? 1 : 2;
      const engine = await getEngine(); claim('spot'); engine.stop();
      await engine.load(m === 1 ? 'S1' : 'S2', mk(c.ref), c.gain.gainsDb.ref ?? 0);
      await engine.load(m === 1 ? 'S2' : 'S1', mk(c.cand), c.gain.gainsDb.cand ?? 0);
      engine.switchTo('S1');
      unsub.current?.(); unsub.current = engine.onState((s) => setPlaying(s.status === 'playing'));
      setMasterIs(m); setState('round');
    } catch (e: any) { setErr(e?.code ?? 'E_DECODE_FAILED'); setState('idle'); }
  }
  const start = () => { setLevel(0); setRound(0); setScore([]); prepare(0); };
  const play = async (v: 1 | 2) => { const e = await getEngine(); e.switchTo(v === 1 ? 'S1' : 'S2'); if (!playing) await e.play(); };
  const pick = async (v: 1 | 2) => {
    (await getEngine()).pause();
    setPicked(v); setScore((s) => { const n = [...s]; n[level] = (n[level] ?? 0) + (v === masterIs ? 1 : 0); return n; });
    setState('feedback');
  };
  const next = () => {
    if (round + 1 < ROUNDS) { setRound(round + 1); prepare(level); }
    else if (level + 1 < LADDER.length) { setLevel(level + 1); setRound(0); prepare(level + 1); }
    else setState('done');
  };
  const total = score.reduce((a, b) => a + (b ?? 0), 0);

  return (
    <section class="abx spot" aria-live="polite">
      <p class="small note">{t('spot.casualNote')}</p>
      {err && <p class="error" role="alert">{t(`errors.${err}`)}</p>}
      {state === 'idle' && <button type="button" class="btn btn--solid" disabled={!clips.length} onClick={start}>{t('spot.start')}</button>}
      {state === 'preparing' && <p role="status">{t('spot.preparing')}</p>}
      {(state === 'round' || state === 'feedback') && (
        <>
          <p class="spot__level"><strong>{t('spot.level', { n: level + 1, total: LADDER.length })}</strong> · {t('spot.round', { n: round + 1, total: ROUNDS })}</p>
          <div class="ld__pair">
            {([1, 2] as const).map((v) => (
              <div class={`ld__ver${picked && v === masterIs ? ' is-master' : ''}`}>
                <button type="button" class="abx__pad" onClick={() => play(v)}><b>{v}</b><span>{t(v === 1 ? 'spot.playA' : 'spot.playB')}</span></button>
                <button type="button" class="btn btn--solid" disabled={state === 'feedback'} onClick={() => pick(v)}>{t(v === 1 ? 'spot.pickA' : 'spot.pickB')}</button>
              </div>
            ))}
          </div>
          {state === 'feedback' && (
            <div class="spot__fb">
              <p class="ld__big">{t(picked === masterIs ? 'spot.correct' : 'spot.wrong', { n: masterIs, codec: LABEL[variant] })}</p>
              {round + 1 === ROUNDS && <p>{t('spot.levelDone', { k: score[level] ?? 0, n: ROUNDS })}</p>}
              <button type="button" class="btn btn--solid" onClick={next}>{t('spot.next')}</button>
            </div>
          )}
        </>
      )}
      {state === 'done' && (
        <div class="spot__fb">
          <p class="abx__score">{t('spot.finished', { k: total, n: ROUNDS * LADDER.length, levels: LADDER.length })}</p>
          <p>{t('spot.finishedNote')}</p>
          <div class="cluster"><button type="button" class="btn btn--solid" onClick={start}>{t('spot.again')}</button><a class="btn" href={pathFor('challenge.abx', locale)}>{t('spot.toAbx')}</a></div>
        </div>
      )}
    </section>
  );
}
