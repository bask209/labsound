/** @jsxImportSource preact */
/**
 * Ear Tricks: a deck of twelve full-screen cards that ends every three. Press the disc, answer, and the disc splits
 * open to show the inside of the sound. Nothing plays or moves on by itself, there is no score, and answers are not kept.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '../../contracts';
import { FOOLED, TRICK_ROOM, TRICK_TEXT } from '../../content/tricks';
import { translate } from '../../lib/i18n';
import { pathFor } from '../../lib/i18n/routes';
import type { Picture } from '../../lib/tricks/pictures';
import { playSound, type Playing } from '../../lib/tricks/play';
import { prepare } from '../../lib/tricks/prepare';
import { noteTrick, seenTricks } from '../../lib/tricks/progress';
import { BEATS, FS, HEADPHONES, PAIRS, TRICKS, type Part, type TrickId } from '../../lib/tricks/sounds';
import { getAudioContext, registerSound, stopAll, stopAllGeneration, unregisterSound } from '../../lib/state/audio';
import { paint } from './paint';

const COLOURS = ['pink', 'uv', 'lemon', 'mint', 'tangerine', 'sky', 'coral', 'lilac', 'pink', 'uv', 'mint', 'lemon'];
/** A pause after these cards. */
const PAUSES = [3, 6, 9, 10, 12];
/** The part of a sound that must be heard before the question makes sense. */
const ENOUGH: Record<TrickId, number> = { clicks: 0.85, hole: 0.5, smile: 0.72, reverse: 0.4, beats: 0.4, endless: 0.6, masking: 0.55, missing: 0.75, gallop: 0.75, tritone: 0.35, ears: 0.8, scale: 0.4 };
type Answer = 0 | 1 | 'unsure';
type PlayingPart = Part | 'left' | 'right';

const put = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]));
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const goTo = (element: Element | null, focus?: string) => {
  element?.scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' });
  (focus ? element?.querySelector<HTMLElement>(focus) : null)?.focus({ preventScroll: true });
};

/** Without the silence at the end, so the button does not say Stop after the last note. */
function sounding(left: Float32Array, right: Float32Array | null): [Float32Array, Float32Array | null] {
  let end = left.length;
  while (end > 1 && !left[end - 1] && !right?.[end - 1]) end--;
  return [left.subarray(0, end), right && right.subarray(0, end)];
}

/** The two notes of a pair on a circle of twelve, equally far both ways round. */
function Circle({ from }: { from: number }) {
  const at = (step: number, r: number) => { const a = (step / 12) * 2 * Math.PI - Math.PI / 2; return [100 + r * Math.cos(a), 100 + r * Math.sin(a)]; };
  const arrow = (dir: 1 | -1) => { const [x1, y1] = at(from + dir * 0.9, 70), [x2, y2] = at(from + dir * 5, 70); return `M${x1} ${y1}A70 70 0 0 ${dir === 1 ? 1 : 0} ${x2} ${y2}`; };
  return <svg class="trick__circle" viewBox="0 0 200 200" aria-hidden="true">
    <defs><marker id={`tip-${from}`} viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z" /></marker></defs>
    <path d={arrow(1)} marker-end={`url(#tip-${from})`} /><path d={arrow(-1)} marker-end={`url(#tip-${from})`} />
    {Array.from({ length: 12 }, (_, k) => { const [cx, cy] = at(k, 70), step = (k - from + 12) % 12; return <g key={k}>
      <circle cx={cx} cy={cy} r={step % 6 ? 5 : 15} data-note={step === 0 ? 'first' : step === 6 ? 'second' : undefined} />
      {step % 6 === 0 && <text x={cx} y={cy}>{step === 0 ? 1 : 2}</text>}
    </g>; })}
  </svg>;
}

function Card({ locale, id, n, room, seen, onSeen }: { locale: Locale; id: TrickId; n: number; room: string; seen: TrickId[]; onSeen: (id: TrickId, picture: Picture | null) => void }) {
  const t = TRICK_TEXT[locale], text = t.tricks[id], ears = HEADPHONES.includes(id);
  const root = useRef<HTMLElement>(null), disc = useRef<HTMLButtonElement>(null), canvas = useRef<HTMLCanvasElement>(null), head = useRef<HTMLDivElement>(null), title = useRef<HTMLHeadingElement>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [busy, setBusy] = useState<PlayingPart | null>(null);
  const [heard, setHeard] = useState(false);
  const [error, setError] = useState('');
  const [early, setEarly] = useState(0);
  const [shown, setShown] = useState<Part>('trick');
  const [shared, setShared] = useState(false);
  const playing = useRef<Playing | null>(null), turn = useRef(0);
  /** A sound still being prepared: Stop, Escape and other sounds can cancel it. */
  const waiting = useRef<(() => void) | null>(null);
  const open = answer !== null;

  function settle() { if (waiting.current) unregisterSound('ear-tricks', waiting.current); waiting.current = null; }
  function stop() { settle(); turn.current++; playing.current?.stop(); playing.current = null; setBusy(null); }

  // Ready before the press: the sound is made as soon as the card is one screen away. It stops when the card leaves.
  useEffect(() => {
    const element = root.current!;
    const near = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { near.disconnect(); prepare(id, 'trick').catch(() => {}); } }, { rootMargin: '100% 0px' });
    const here = new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) stop(); }, { threshold: 0.15 });
    near.observe(element); here.observe(element);
    return () => { near.disconnect(); here.disconnect(); stop(); };
  }, []);

  async function show(part: Part) {
    const { picture } = await prepare(id, part);
    setShown(part);
    if (picture && canvas.current) paint(canvas.current, picture);
    return picture;
  }

  async function press(part: PlayingPart) {
    if (busy === part) { stop(); return; }
    stop();
    stopAll();
    const mine = turn.current, generation = stopAllGeneration();
    setBusy(part); setError('');
    registerSound('ear-tricks', waiting.current = () => stop(), { pending: true });
    void getAudioContext().catch(() => {}); // inside the press, or Safari keeps the sound locked
    try {
      let sound: { left: Float32Array; right: Float32Array | null };
      if (part === 'left' || part === 'right') {
        const blip = Float32Array.from({ length: FS * 0.5 }, (_, i) => 0.12 * Math.sin(2 * Math.PI * 440 * i / FS) * Math.min(1, i / 900, (FS * 0.5 - i) / 900)), none = new Float32Array(blip.length);
        sound = part === 'left' ? { left: blip, right: none } : { left: none, right: blip };
      } else {
        sound = await prepare(id, part);
        if (open) await show(part);
      }
      if (turn.current !== mine) return;
      const now = await playSound('ear-tricks', ...sounding(sound.left, sound.right), generation);
      if (turn.current !== mine) { now?.stop(); return; }
      settle();
      if (!now) { setBusy(null); return; }
      playing.current = now;
      const length = sound.left.length / FS, still = calm();
      const frame = () => {
        if (playing.current !== now) return;
        const at = now.time() / length;
        if (now.muted()) setError(translate(locale, 'common.mutedReplay'));
        else if (part === 'trick' && at >= ENOUGH[id]) setHeard(true);
        if (head.current) head.current.style.left = `${100 * place(at)}%`;
        if (disc.current && !still) disc.current.style.setProperty('--beat', now.level().toFixed(3));
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
      const end = await now.done;
      if (end === 'completed' && part === 'trick' && !now.muted()) setHeard(true);
      if (playing.current === now) { playing.current = null; setBusy(null); disc.current?.style.removeProperty('--beat'); }
    } catch (cause) {
      if (turn.current !== mine) return;
      settle();
      setBusy(null);
      setError(id === 'reverse' && (cause as Error).message !== 'E_WORKER' ? t.offline : t.error);
    }
  }
  /** Where the playhead stands in the picture: some pictures show only a part of the sound. */
  const span = useRef<[number, number]>([0, 1]);
  const place = (at: number) => Math.max(0, Math.min(1, (at - span.current[0]) / (span.current[1] - span.current[0])));

  async function reveal(choice: Answer) {
    if (!heard && !open) setEarly((n) => n + 1); // a changed text is read out again
    if (!heard || open) return;
    stop();
    setAnswer(choice);
    try {
      const { picture } = await prepare(id, 'trick');
      if (picture?.kind === 'wave') span.current = picture.span;
      onSeen(id, picture);
    } catch { onSeen(id, null); }
  }
  useEffect(() => {
    if (!open) return;
    void show('trick').catch(() => setError(t.error));
    title.current?.focus({ preventScroll: true });
    // A tall text on a small screen: bring the whole card back into place.
    const box = root.current!.getBoundingClientRect();
    if (Math.abs(box.top - parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)) > 4) goTo(root.current);
  }, [open]);

  async function share() {
    const url = `${location.origin}${location.pathname}#${id}`;
    try {
      if (navigator.share) await navigator.share({ title: `${t.title}: ${text.ask}`, url });
      else { await navigator.clipboard.writeText(url); setShared(true); }
    } catch { /* closed without sharing */ }
  }

  const fooled = FOOLED[id], answers: [Answer, string][] = [[0, text.answers[0]], [1, text.answers[1]], ['unsure', t.unsure]];
  const reaction = answer === 'unsure' || answer === null ? '' : fooled === undefined ? put(t.either, { answer: text.answers[answer] }) : answer === fooled ? t.fooled : t.notFooled;
  const resume = n === 0 && !open && seen.length > 0 && seen.length < TRICKS.length ? TRICKS.find((x) => !seen.includes(x)) : undefined;
  const Mark = ({ on }: { on: boolean }) => <svg viewBox="0 0 24 24" aria-hidden="true">{on ? <rect x="6" y="6" width="12" height="12" rx="2" /> : <path d="M8 4.5v15l12-7.5z" />}</svg>;

  return <section class="trick" id={id} ref={root} data-c={COLOURS[n]} data-open={open ? '' : undefined} aria-labelledby={`${id}-q`}>
    <header class="trick__top">
      {n === 0 ? <h1 class="trick__deck">{t.title}</h1> : <span class="trick__deck" aria-hidden="true">{t.title}</span>}
      <span class="trick__count">{put(t.count, { n: n + 1, total: TRICKS.length })}</span>
    </header>
    <div class="trick__ask">
      <h2 id={`${id}-q`}>{text.ask}</h2>
      {n === 0 && !open && <p class="trick__lede">{t.lede}</p>}
      {ears && !open && <p class="trick__ears"><strong>{t.headphones}</strong>
        <button type="button" onClick={() => press('left')}>{t.testLeft}</button><button type="button" onClick={() => press('right')}>{t.testRight}</button></p>}
    </div>
    <div class="trick__stage">
      {!open ? <button type="button" class="trick__disc" ref={disc} data-play aria-label={busy === 'trick' ? t.stop : t.play} data-on={busy === 'trick' ? '' : undefined} onClick={() => press('trick')}>
        <Mark on={busy === 'trick'} />
      </button> : <>
        <button type="button" class="trick__half trick__half--top" data-again onClick={() => press('trick')}><Mark on={busy === 'trick'} />{busy === 'trick' ? t.stop : t.again}</button>
        <figure class="trick__inside" data-id={id}>
          {id === 'tritone' ? <Circle from={PAIRS[shown]} /> : <canvas ref={canvas} role="img" aria-label={shown === 'trick' ? text.picture : text.apart} />}
          {id === 'tritone' && <figcaption class="visually-hidden">{text.picture}</figcaption>}
          <Labels locale={locale} id={id} />
          {id !== 'tritone' && id !== 'ears' && <div class="trick__head" ref={head} data-on={busy === 'trick' || busy === 'apart' ? '' : undefined} />}
        </figure>
        <button type="button" class="trick__half trick__half--bottom" data-apart onClick={() => press('apart')}><Mark on={busy === 'apart'} />{busy === 'apart' ? t.stop : text.action}</button>
      </>}
    </div>
    <div class="trick__foot">
      {!open ? <>
        <p class="trick__hint" role="status">{error || (heard ? t.choose : `${busy === 'trick' ? t.listening : t.playFirst}${early % 2 ? '\u00a0' : ''}`)}</p>
        <div class="trick__answers" role="group" aria-labelledby={`${id}-q`}>
          {answers.map(([value, label]) => <button type="button" key={value} data-answer={value} aria-disabled={!heard} onClick={() => reveal(value)}>{label}</button>)}
        </div>
        {resume && <a class="trick__resume" href={`#${resume}`}>{t.resume}</a>}
      </> : <div class="trick__truth">
        <p class="trick__you">{reaction || ' '}</p>
        <h3 ref={title} tabIndex={-1}>{text.truth}</h3>
        <p class="trick__why">{text.why}</p>
        {text.note && <p class="trick__note">{text.note}</p>}
        {error && <p role="alert">{error}</p>}
        <div class="trick__go">
          <button type="button" class="trick__next" data-next onClick={(event) => goTo(event.currentTarget.closest('.trick')!.nextElementSibling, '[data-play], [data-again], [data-go]')}>{t.next}
            <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M9 3v11M4 9l5 5 5-5" /></svg></button>
          <button type="button" class="trick__share" onClick={share}>{shared ? t.shared : t.share}</button>
          <a href={pathFor(TRICK_ROOM[id], locale)}>{put(t.room, { room })}</a>
        </div>
      </div>}
    </div>
  </section>;
}

function Labels({ locale, id }: { locale: Locale; id: TrickId }) {
  const t = TRICK_TEXT[locale], tone = (hz: number) => put(t.tone, { hz });
  if (id === 'tritone' || id === 'reverse') return null;
  const lanes = id === 'beats' ? [tone(BEATS.a), tone(BEATS.b), t.together] : id === 'ears' ? [t.leftEar, t.rightEar] : null;
  return <div class="trick__labels" data-lanes={lanes?.length} aria-hidden="true">{(lanes ?? [t.high, t.low]).map((label) => <span key={label}>{label}</span>)}</div>;
}

function Mini({ picture }: { picture: Picture | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (picture && canvas.current) paint(canvas.current, picture); }, [picture]);
  return picture ? <canvas ref={canvas} aria-hidden="true" /> : <Circle from={PAIRS.trick} />;
}

/** `roomNames`: titles of the rooms the cards point to, so the deck does not need the whole dictionary. */
export default function EarTricks({ locale, roomNames }: { locale: Locale; roomNames: Record<TrickId, string> }) {
  const t = TRICK_TEXT[locale];
  const [seen, setSeen] = useState<TrickId[]>([]);
  const [pictures, setPictures] = useState<Partial<Record<TrickId, Picture | null>>>({});
  useEffect(() => {
    setSeen(seenTricks());
    // The browser looked for #trick before this deck was ready to be scrolled exactly.
    const target = document.getElementById(location.hash.slice(1));
    if (target?.classList.contains('trick')) target.scrollIntoView({ block: 'start' });
  }, []);
  const note = (id: TrickId, picture: Picture | null) => { setSeen(noteTrick(id)); setPictures((all) => ({ ...all, [id]: picture })); };

  return <div class="tricks">
    {TRICKS.map((id, n) => {
      const pause = PAUSES.indexOf(n + 1), from = PAUSES[pause - 1] ?? 0, set = t.sets[pause];
      return [
        <Card key={id} locale={locale} id={id} n={n} room={roomNames[id]} seen={seen} onSeen={note} />,
        pause >= 0 && <section class="trick-pause" key={`after-${id}`} aria-label={set.title}>
          <h2>{set.title}</h2>
          <ul class="trick-pause__minis" data-count={n + 1 - from}>
            {TRICKS.slice(from, n + 1).map((trick) => <li key={trick}><a href={`#${trick}`} aria-label={(trick in pictures ? '' : `${t.unopened}. `) + put(t.replay, { trick: t.tricks[trick].ask })}>
              {trick in pictures ? <Mini picture={pictures[trick]!} /> : <span class="trick-pause__shut"><i />{t.unopened}</span>}
            </a></li>)}
          </ul>
          <p>{set.body}</p>
          <div class="trick-pause__go">
            {n + 1 < TRICKS.length
              ? <button type="button" class="trick__next" data-go onClick={(event) => goTo(event.currentTarget.closest('.trick-pause')!.nextElementSibling, '[data-play], [data-again]')}>{set.go}</button>
              : <a class="trick__next" data-go href={pathFor('challenges', locale)}>{set.go}</a>}
            {n + 1 < TRICKS.length && <a class="trick__end" href={pathFor('challenges', locale)}>{t.finish}</a>}
          </div>
        </section>,
      ];
    })}
  </div>;
}
