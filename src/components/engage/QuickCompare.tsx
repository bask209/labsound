/** @jsxImportSource preact */
/**
 * "What do you hear?" — the six-second hook (engagement idea #6).
 * Two buttons, A and B, play the same short excerpt of a library clip: one is the lossless original, the other a
 * clearly audible low-bitrate copy, loudness-matched and time-aligned by the same pipeline the Lossy room uses.
 * The visitor listens to both, guesses which one is compressed, and gets a reveal that says what was removed.
 *
 * This is a labelled quick demo, NOT a scored test: nothing is stored, no result is kept, and it never mixes with
 * the formal blind ABX test (which stays a separate, statistically valid page). Sound starts only from a button press,
 * through the shared comparison transport (so Stop All, the volume preference and listening safety all apply).
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DecodedAudio, Locale } from '../../contracts';
import { translate, pathFor } from '../../lib/i18n';
import { loadManifest, loadVariant, type Clip, type Variant } from '../../lib/state/library';
import { compare } from '../../lib/compare/pipeline';
import { getEngine } from '../../lib/state/session';
import { useComparisonPlayback } from '../useComparisonPlayback';

type Side = 'A' | 'B';
interface Round { clip: string; variant: string }
/** Clips and variants chosen so the difference is plain on ordinary speakers or headphones. */
const ROUNDS: Round[] = [
  { clip: 'brushed-cymbals', variant: 'opus-64' },
  { clip: 'jazz-trio', variant: 'opus-64' },
  { clip: 'castanets-transients', variant: 'vorbis-q3' },
];
const CODEC_NAME: Record<string, string> = { opus: 'Opus', vorbis: 'Ogg Vorbis', mp3: 'MP3', aac: 'AAC' };
/** Excerpt length, and the quiet playback offset applied on top of the loudness match. */
const SECONDS = 6;
const PLAY_DB = -12;

interface Ready {
  prepared: Record<Side, { audio: DecodedAudio; gain: number }>;
  compressed: Side;
  frames: number;
  rate: number;
  info: { codec: string; kbps: number; flacKbps: number; times: number };
}

/** The loudest SECONDS-long window, so the excerpt is never a quiet intro. Returns the start frame. */
function loudestStart(ch: Float32Array[], rate: number): number {
  const win = Math.round(SECONDS * rate), len = ch[0].length;
  if (len <= win) return 0;
  const block = Math.round(rate / 4), n = Math.ceil(len / block);
  const e = new Float64Array(n);
  for (let b = 0; b < n; b++) {
    let s = 0; const end = Math.min(len, (b + 1) * block);
    for (const c of ch) for (let i = b * block; i < end; i += 4) s += c[i] * c[i];
    e[b] = s;
  }
  const w = Math.round(win / block);
  let best = 0, bestSum = -1, run = 0;
  for (let b = 0; b < n; b++) {
    run += e[b]; if (b >= w) run -= e[b - w];
    if (b >= w - 1 && run > bestSum) { bestSum = run; best = b - w + 1; }
  }
  return Math.min(len - win, best * block);
}

function excerpt(ch: Float32Array[], start: number, frames: number, rate: number): Float32Array[] {
  const fade = Math.round(0.02 * rate);
  return ch.map((c) => {
    const out = c.slice(start, start + frames);
    for (let i = 0; i < fade && i < out.length; i++) { const g = i / fade; out[i] *= g; out[out.length - 1 - i] *= g; }
    return out;
  });
}

async function prepare(round: Round, signal: AbortSignal): Promise<Ready> {
  const manifest = await loadManifest();
  const clip: Clip | undefined = manifest.clips.find((c) => c.id === round.clip);
  const master: Variant | undefined = clip?.variants.find((v) => v.id === 'flac');
  const lossy: Variant | undefined = clip?.variants.find((v) => v.id === round.variant);
  if (!clip || !master || !lossy) throw new Error('E_INTERNAL');
  const [a, b] = await Promise.all([loadVariant(clip, master, signal), loadVariant(clip, lossy, signal)]);
  signal.throwIfAborted();
  const cmp = compare(a, b);
  const rate = cmp.sampleRate;
  const start = loudestStart(cmp.ref, rate);
  const frames = Math.min(Math.round(SECONDS * rate), cmp.ref[0].length);
  const side = (ch: Float32Array[], gainDb: number | null | undefined) => ({
    audio: { sourceId: 'quick-compare', sampleRate: rate, channels: ch.length, frames, float: excerpt(ch, start, frames, rate), bitsPerSample: null } as DecodedAudio,
    gain: (gainDb ?? 0) + PLAY_DB,
  });
  const ref = side(cmp.ref, cmp.gain.gainsDb.ref), cand = side(cmp.cand, cmp.gain.gainsDb.cand);
  const compressed: Side = Math.random() < 0.5 ? 'A' : 'B';
  return {
    prepared: compressed === 'A' ? { A: cand, B: ref } : { A: ref, B: cand },
    compressed, frames, rate,
    info: {
      codec: CODEC_NAME[lossy.codec] ?? lossy.codec,
      kbps: Math.round(lossy.effectiveFileBitrateBps / 1000),
      flacKbps: Math.round(master.effectiveFileBitrateBps / 1000),
      times: Math.max(2, Math.round(master.byteLength / lossy.byteLength)),
    },
  };
}

export default function QuickCompare({ locale, headingLevel = 2 }: { locale: Locale; headingLevel?: 2 | 3 }) {
  const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
  const [round, setRound] = useState(0);
  const [ready, setReady] = useState<Ready | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [heard, setHeard] = useState<Record<Side, boolean>>({ A: false, B: false });
  const [pick, setPick] = useState<Side | null>(null);
  const [wanted, setWanted] = useState<Side | null>(null);
  const [visible, setVisible] = useState(false);
  const root = useRef<HTMLElement>(null);
  const { now, hear, stop, reset } = useComparisonPlayback('quick-compare', ready?.prepared ?? null, setErr);

  // Fetch and decode (not sound) once the card is near the screen, so the first press feels instant.
  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { setVisible(true); io.disconnect(); } }, { rootMargin: '300px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) return;
    const ctl = new AbortController();
    setReady(null); setErr(null); setHeard({ A: false, B: false }); setPick(null); setWanted(null);
    // Give the main thread to the page first; the alignment step is a short burst of work.
    const timer = setTimeout(() => {
      prepare(ROUNDS[round % ROUNDS.length], ctl.signal)
        .then((r) => { if (!ctl.signal.aborted) setReady(r); })
        .catch((e) => { if (!ctl.signal.aborted) setErr(e?.code ?? 'E_DECODE_FAILED'); });
    }, 60);
    return () => { clearTimeout(timer); ctl.abort(); reset(); };
  }, [visible, round]);
  // A short excerpt loops, so it keeps playing while the visitor compares A and B.
  useEffect(() => {
    if (!ready || now === null) return;
    void getEngine().then((e) => { try { e.setLoop({ start: 0, end: ready.frames, sampleRate: ready.rate }); } catch { /* leave unlooped */ } }).catch(() => {});
  }, [ready, now !== null]);
  // Pressed before the clip was ready: play it as soon as it is (the press was the gesture).
  useEffect(() => { if (ready && wanted) { const s = wanted; setWanted(null); void press(s); } }, [ready]);

  async function press(side: Side) {
    if (!ready) { setWanted(side); return; }
    if (now === side) { stop(); return; }
    setHeard((h) => ({ ...h, [side]: true }));
    await hear(side);
  }
  function guess(side: Side) {
    if (!ready || pick) return;
    stop();
    setPick(side);
  }
  function again() { setRound((r) => r + 1); }

  const Heading = (headingLevel === 2 ? 'h2' : 'h3') as 'h2';
  const both = heard.A && heard.B;
  const revealed = pick !== null && ready !== null;
  const right = revealed && pick === ready!.compressed;
  const status = err ? t('engNav.qc.error')
    : revealed ? ''
    : !ready ? (wanted ? t('engNav.qc.loading') : t('engNav.qc.loadingQuiet'))
    : both ? t('engNav.qc.ask')
    : t('engNav.qc.hearBoth');
  const loading = !ready && !err;

  return (
    <section class="qc" ref={root} aria-labelledby="qc-title" data-qc data-state={revealed ? 'revealed' : both ? 'guess' : 'listen'}>
      <p class="qc__badge"><span aria-hidden="true" class="qc__dot" />{t('engNav.qc.badge')}</p>
      <Heading id="qc-title" class="qc__title">{t('engNav.qc.title')}</Heading>
      <p class="qc__lede">{t('engNav.qc.lede')}</p>
      <div class="qc__pads" role="group" aria-label={t('engNav.qc.padsLabel')}>
        {(['A', 'B'] as Side[]).map((s) => (
          <button type="button" class="qc__pad" data-qc-play={s} data-playing={now === s ? '' : undefined}
            aria-pressed={now === s} aria-busy={loading && wanted ? 'true' : undefined} disabled={!!err}
            aria-label={now === s ? t('engNav.qc.stopSide', { x: s }) : t('engNav.qc.playSide', { x: s })} onClick={() => void press(s)}>
            <span class="qc__letter" aria-hidden="true">{s}</span>
            <span class="qc__label" aria-hidden="true">{now === s ? t('engNav.qc.playing') : heard[s] ? t('engNav.qc.again') : t('engNav.qc.play')}</span>
            <span class="qc__bars" aria-hidden="true"><i /><i /><i /><i /><i /></span>
          </button>
        ))}
      </div>
      <p class="qc__status" role="status" aria-live="polite" data-qc-status>{status}</p>
      {!revealed && !err && (
        <div class="qc__guess" role="group" aria-label={t('engNav.qc.guessLabel')} data-visible={both ? '' : undefined}>
          {(['A', 'B'] as Side[]).map((s) => (
            <button type="button" class="qc__opt" data-qc-guess={s} disabled={!both} onClick={() => guess(s)}>{t('engNav.qc.pick', { x: s })}</button>
          ))}
        </div>
      )}
      {err && (
        <p class="qc__retry"><button type="button" class="btn btn--small" onClick={again}>{t('engNav.qc.retry')}</button></p>
      )}
      {revealed && (
        <div class="qc__reveal" data-qc-reveal data-verdict={right ? 'right' : 'wrong'} tabIndex={-1} ref={(el) => el?.focus({ preventScroll: true })}>
          <p class="qc__verdict">{right ? t('engNav.qc.right') : t('engNav.qc.wrong')}</p>
          <p>{t('engNav.qc.reveal', { x: ready!.compressed, codec: ready!.info.codec, kbps: ready!.info.kbps, flac: ready!.info.flacKbps.toLocaleString(locale), times: ready!.info.times })}</p>
          <p>{t('engNav.qc.removed')}</p>
          <p class="qc__caution">{t('engNav.qc.luck')}</p>
          <div class="cluster qc__next">
            <a class="btn btn--lemon" href={pathFor('challenge.abx', locale)}>{t('engNav.qc.toAbx')}</a>
            <button type="button" class="btn" data-qc-again onClick={again}>{t('engNav.qc.another')}</button>
          </div>
        </div>
      )}
      <p class="qc__fine small">{t('engNav.qc.fine')}</p>
    </section>
  );
}
