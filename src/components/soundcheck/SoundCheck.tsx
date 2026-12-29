/** @jsxImportSource preact */
/**
 * Speaker and headphone check: five short steps, one per screen. Each is a sound, a picture and one question.
 * Answers live in this component only: nothing is stored, scored or sent.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Locale } from '../../contracts';
import { CHECK_TEXT, type CheckText } from '../../content/soundcheck';
import { pathFor } from '../../lib/i18n/routes';
import { bassUse, canTellPolarity, judgePolarity, judgeSides, nextFor, stereoUse, type Findings, type Late, type PairAnswer, type Place, type Setup } from '../../lib/soundcheck/result';
import { BASS, carried, CLICKS, clicks, oneSide, pair, series, STEP, TREBLE, type Stereo } from '../../lib/soundcheck/sounds';
import { getAudioContext, peekAudioContext, registerSound, stopAll, stopAllGeneration, unregisterSound, volumePreference } from '../../lib/state/audio';
import { onRouteChange } from '../../lib/state/route';
import { playSound, type Playing } from '../../lib/tricks/play';
import { Column, Head, SetupIcon, Waves } from './pictures';

type StepId = 'sides' | 'polarity' | 'bass' | 'treble' | 'delay';
type Screen = 'start' | StepId | 'end';
const SETUPS: Setup[] = ['headphones', 'speakers', 'device'];
const put = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]));
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const toneName = (t: CheckText, hz: number) => hz < 1000 ? put(t.tones.hz, { n: hz }) : put(t.tones.khz, { n: hz / 1000 });

interface Watch { frame?(seconds: number, now: Playing): void; ended?(completed: boolean): void }
/** One sound at a time. It ends with the header Stop, Escape, another sound, page hide or the end of the step. */
function useSound() {
  const [on, setOn] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  /** The last sound was muted, all of it or in part: it has to play again before an answer counts. */
  const [muted, setMuted] = useState(false);
  const playing = useRef<Playing | null>(null), turn = useRef(0), waiting = useRef<(() => void) | null>(null);
  const settle = () => { if (waiting.current) unregisterSound('sound-check', waiting.current); waiting.current = null; };
  const stop = () => { settle(); turn.current++; playing.current?.stop(); playing.current = null; setOn(null); };
  useEffect(() => stop, []);
  async function toggle(id: string, make: (rate: number) => Stereo, watch: Watch = {}) {
    if (on === id) { stop(); return; }
    stop();
    stopAll();
    const mine = turn.current, generation = stopAllGeneration();
    setOn(id); setFailed(false); setMuted(false);
    registerSound('sound-check', waiting.current = stop, { pending: true });
    try {
      const { sampleRate } = await getAudioContext();
      if (turn.current !== mine) return;
      const { left, right } = make(sampleRate);
      const now = await playSound('sound-check', left, right, generation, sampleRate);
      if (turn.current !== mine) { now?.stop(); return; }
      settle();
      if (!now) { setOn(null); return; }
      playing.current = now;
      const frame = () => { if (playing.current === now) { if (now.muted()) setMuted(true); watch.frame?.(now.time(), now); requestAnimationFrame(frame); } };
      requestAnimationFrame(frame);
      const end = await now.done;
      // Stopped from outside: the same as our own Stop, but it must not close a sound that started since.
      if (playing.current === now) { playing.current = null; setOn(null); }
      if (turn.current === mine) { if (now.muted()) setMuted(true); watch.ended?.(end === 'completed' && !now.muted()); }
    } catch {
      if (turn.current !== mine) return;
      settle(); setOn(null); setFailed(true);
    }
  }
  return { on, failed, muted, stop, toggle };
}
type Sound = ReturnType<typeof useSound>;

const Mark = ({ on }: { on: boolean }) => <svg viewBox="0 0 24 24" aria-hidden="true">{on ? <rect x="6" y="6" width="12" height="12" rx="2" /> : <path d="M8 4.5v15l12-7.5z" />}</svg>;
const Arrow = () => <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M4 9h10M10 4l5 5-5 5" /></svg>;

interface StepProps { t: CheckText; locale: Locale; sound: Sound; found: Findings; note(found: Partial<Findings>): void; next(): void; repeat(): void; last: boolean }

/** The frame every step shares: a question, a stage, then either the answers or what they mean. */
function Step({ t, ask, hint, stage, children, truth, why, more, next, repeat, last, blocked }: {
  t: CheckText; ask: string; hint?: string; stage: ComponentChildren; children?: ComponentChildren;
  truth?: string; why?: string; more?: ComponentChildren; next(): void; repeat(): void; last: boolean;
  /** Without any sound the other steps have nothing to tell: the only way on is to try again. */
  blocked?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null), open = truth !== undefined;
  useEffect(() => { if (open) heading.current?.focus({ preventScroll: true }); }, [open]);
  return <>
    <div class="sc__ask"><h2 id="sc-q" data-question tabIndex={-1}>{ask}</h2>{hint && !open && <p>{hint}</p>}</div>
    <div class="sc__stage">{stage}</div>
    <div class="sc__foot">
      {!open ? children : <div class="sc__truth">
        <h3 ref={heading} tabIndex={-1}>{truth}</h3>
        <p>{why}</p>
        {more}
        <div class="sc__go">
          {blocked ? <button type="button" class="sc__next" data-repeat onClick={repeat}>{t.repeat}<Arrow /></button> : <>
            <button type="button" class="sc__next" data-next onClick={next}>{last ? t.toEnd : t.next}<Arrow /></button>
            <button type="button" class="sc__link" data-repeat onClick={repeat}>{t.repeat}</button></>}
        </div>
      </div>}
    </div>
  </>;
}
function Disc({ t, sound, id, press, label }: { t: CheckText; sound: Sound; id: string; press(): void; label?: string }) {
  const on = sound.on === id;
  return <button type="button" class="sc__disc" data-play={id} data-on={on ? '' : undefined} aria-label={on ? t.stop : label ?? t.play} aria-describedby="sc-q" onClick={press}><Mark on={on} /></button>;
}
/** Says what to do now. When LabSound itself is muted, that comes first: an unheard sound would be a wrong finding. */
function Hint({ t, sound, ready, children }: { t: CheckText; sound: Sound; ready: boolean; children?: string }) {
  return <p class="sc__hint" role="status">{sound.failed ? t.error : sound.muted ? t.muted : children ?? (ready ? ' ' : sound.on ? t.listening : t.playFirst)}</p>;
}
function Answers({ ready, options, small = [], pick }: { ready: boolean; options: [string, string][]; small?: [string, string][]; pick(value: string): void }) {
  const button = ([value, label]: [string, string], minor: boolean) => <button type="button" key={value} data-answer={value} data-minor={minor ? '' : undefined} aria-disabled={!ready} onClick={() => { if (ready) pick(value); }}>{label}</button>;
  return <div class="sc__answers" role="group" aria-labelledby="sc-q">{options.map((o) => button(o, false))}{small.length > 0 && <div>{small.map((o) => button(o, true))}</div>}</div>;
}

function SidesStep(p: StepProps) {
  const { t, sound } = p, w = t.sides;
  const [order] = useState<['left' | 'right', 'left' | 'right']>(() => Math.random() < 0.5 ? ['left', 'right'] : ['right', 'left']);
  const [answers, setAnswers] = useState<Place[]>([]);
  const [heard, setHeard] = useState(false);
  const turn = Math.min(answers.length, 1), sides = p.found.sides, disc = useRef<HTMLDivElement>(null);
  const pick = (place: string) => {
    sound.stop();
    const all = [...answers, place as Place];
    setAnswers(all); setHeard(false);
    if (all.length === 2) p.note({ sides: order[0] === 'left' ? judgeSides(all[0], all[1]) : judgeSides(all[1], all[0]) });
    else disc.current?.querySelector('button')?.focus({ preventScroll: true });
  };
  return <Step {...p} ask={w.ask} truth={sides && w.found[sides][0]} why={sides && w.found[sides][1]} blocked={sides === 'silent'}
    stage={sides ? <figure class="sc__figure" role="img" aria-label={`${w.picture} ${w.found[sides][0]}`}><Head sides={sides} t={t} /></figure>
      : <div class="sc__between" ref={disc}><Head t={t} /><Disc t={t} sound={sound} id="side" press={() => sound.toggle('side', (rate) => oneSide(order[turn], rate), {
        frame: (_, now) => { if (!calm()) disc.current?.style.setProperty('--beat', now.level().toFixed(3)); },
        ended: (whole) => { disc.current?.style.removeProperty('--beat'); if (whole) setHeard(true); } })} /></div>}>
    <Hint t={t} sound={sound} ready={heard}>{turn === 1 && !sound.on && !heard ? w.more : undefined}</Hint>
    <Answers ready={heard} pick={pick} options={[['left', t.left], ['right', t.right]]} small={[['middle', w.middle], ['none', w.none]]} />
  </Step>;
}

function PolarityStep(p: StepProps) {
  const { t, sound, found } = p, w = t.polarity;
  const draw = () => (Math.random() < 0.5 ? 'in' : 'out') as 'in' | 'out';
  const [first, setFirst] = useState(draw);
  const [answers, setAnswers] = useState<PairAnswer[]>([]);
  const [heard, setHeard] = useState<number[]>([]);
  const [chosen, setChosen] = useState<1 | 2>();
  const ready = heard.length === 2, result = found.polarity, stage = useRef<HTMLDivElement>(null);
  const isOut = (n: number) => (n === 1) === (first === 'out');
  const pick = (value: string) => {
    sound.stop();
    const n = value === '1' ? 1 : value === '2' ? 2 : undefined;
    const all = [...answers, n ? (isOut(n) ? 'opposite' : 'normal') : value as PairAnswer], judged = judgePolarity(all, found.sides);
    setAnswers(all);
    if (judged) { setChosen(n); p.note({ polarity: judged }); return; }
    setHeard([]); setFirst(draw());
    stage.current?.querySelector('button')?.focus({ preventScroll: true });
  };
  const near = found.setup === 'headphones' ? 'near' : 'air';
  const [truth, why] = !result ? [] : result === 'fine' || result === 'reversed' ? [w[result], w.why[result][near]] : w.found[result];
  return <Step {...p} ask={w.ask} hint={w.hint[found.setup]} truth={truth} why={why}
    stage={result ? <Waves first={first} t={t} chosen={chosen} /> : <div class="sc__two" ref={stage}>
      {[1, 2].map((n) => { const name = put(w.sound, { n }); return <div key={n} data-heard={heard.includes(n) ? '' : undefined}>
        <Disc t={t} sound={sound} id={`pair-${n}`} label={`${t.play}: ${name}`} press={() => sound.toggle(`pair-${n}`, (rate) => pair(isOut(n), rate), { ended: (whole) => { if (whole) setHeard((all) => all.includes(n) ? all : [...all, n]); } })} />
        <span aria-hidden="true">{name}</span></div>; })}
    </div>}>
    <Hint t={t} sound={sound} ready={ready}>{answers.length && !sound.on && !ready ? w.more : undefined}</Hint>
    <Answers ready={ready} pick={pick} options={[['1', put(w.sound, { n: 1 })], ['2', put(w.sound, { n: 2 })]]} small={[['one', w.one], ['unsure', w.unsure]]} />
  </Step>;
}

function TonesStep(p: StepProps & { kind: 'bass' | 'treble' }) {
  const { t, sound, kind, found } = p, w = t[kind], all: readonly number[] = kind === 'bass' ? BASS : TREBLE;
  const [tones, setTones] = useState(() => { const rate = peekAudioContext()?.sampleRate; return rate ? carried(all, rate) : [...all]; });
  const [now, setNow] = useState(-1);
  const [heard, setHeard] = useState(false);
  const last = found[kind], open = last !== undefined, { every, sound: length } = STEP[kind];
  const play = () => sound.toggle(kind, (rate) => { const can = carried(all, rate); setTones(can); return series(can, kind, rate); }, {
    frame: (s) => setNow(s % every < length + 0.05 ? Math.floor(s / every) : -1),
    ended: (whole) => { if (whole) setHeard(true); },
  });
  useEffect(() => { if (!sound.on) setNow(-1); }, [sound.on]);
  const pick = (hz: number | null) => { if (!heard) return; sound.stop(); p.note(kind === 'bass' ? { bass: hz } : { treble: hz, trebleTop: tones[tones.length - 1] }); };
  const until = last ? tones.indexOf(last) : -1, rate = peekAudioContext()?.sampleRate ?? 0;
  return <Step {...p} ask={w.ask} hint={put(w.hint, { n: tones.length })}
    truth={!open ? undefined : last === null ? w.nothing : put(until === tones.length - 1 ? w.all : w.to, { tone: toneName(t, last) })} why={w.why}
    more={kind === 'treble' && <>{tones.length < all.length && <p>{put(t.treble.cut, { rate: toneName(t, rate) })}</p>}<a class="sc__link" href={pathFor('exhibit.perception', p.locale)}>{t.treble.link}</a></>}
    stage={<figure class="sc__tones">
      <div class="sc__columns" data-kind={kind} data-open={open ? '' : undefined} role="group" aria-label={w.ask}>
        {tones.map((hz, i) => <button type="button" key={hz} data-hz={hz} data-now={now === i ? '' : undefined} data-lit={open && i <= until ? '' : undefined} aria-pressed={open ? last === hz : undefined}
          aria-disabled={!heard} aria-label={toneName(t, hz)} onClick={() => pick(hz)}><Column hz={hz} kind={kind} /><b>{hz < 1000 ? hz : hz / 1000}</b></button>)}
      </div>
      <figcaption>{w.window}<span>{kind === 'bass' ? 'Hz' : 'kHz'}</span></figcaption>
    </figure>}>
    <div class="sc__bar"><Disc t={t} sound={sound} id={kind} press={play} label={heard ? t.again : t.play} />
      <Hint t={t} sound={sound} ready={heard}>{heard && !sound.on ? w.mark : undefined}</Hint></div>
    <Answers ready={heard} pick={() => pick(null)} options={[]} small={[['none', t.tones.none]]} />
  </Step>;
}

function DelayStep(p: StepProps) {
  const { t, sound, found } = p, w = t.delay, late = found.late;
  const [count, setCount] = useState(0);
  const [reported, setReported] = useState(0);
  const flash = useRef<HTMLDivElement>(null), moved = useRef(0), ready = count >= 3;
  const play = () => {
    let offset = Infinity, last = -1;
    const still = calm();
    void sound.toggle('delay', clicks, {
      frame: (_, now) => {
        const context = peekAudioContext(), stage = flash.current;
        if (!context || !stage) return;
        // The audio clock moves in jumps the size of a buffer; the earliest reading of each jump gives a steady line.
        offset = Math.min(offset, performance.now() - context.currentTime * 1000);
        // The flash comes when the browser has handed the click over. What is left is the way through the system and the air.
        const start = offset + (now.start + CLICKS.first + (context.baseLatency || 0)) * 1000 + moved.current;
        const since = performance.now() + 8 - start, period = CLICKS.every * 1000, k = Math.floor(since / period), at = since - k * period;
        const lit = k >= 0 && k < CLICKS.count && at < 130;
        stage.toggleAttribute('data-flash', lit);
        // A ring closes on the circle, so the eye knows when to expect the flash.
        if (!still && k < CLICKS.count - 1) stage.style.setProperty('--ring', String(Math.max(0, (period - at) / period)));
        if (k > last) { last = k; if (!volumePreference().muted) setCount((n) => n + 1); }
      },
      ended: () => { flash.current?.removeAttribute('data-flash'); flash.current?.style.removeProperty('--ring'); },
    });
  };
  useEffect(() => { if (!sound.on) { flash.current?.removeAttribute('data-flash'); flash.current?.style.removeProperty('--ring'); } }, [sound.on]);
  const pick = (value: string) => {
    sound.stop();
    setReported(Math.round((peekAudioContext()?.outputLatency || 0) * 1000));
    p.note({ late: value as Late, lateMs: undefined });
  };
  return <Step {...p} ask={w.ask} hint={w.hint} truth={late && w.found[late][0]} why={late && w.found[late][1]}
    stage={<div class="sc__one sc__flash" ref={flash} data-on={sound.on ? '' : undefined}><Disc t={t} sound={sound} id="delay" press={play} /></div>}
    more={<>
      {late === 'late' && <div class="sc__move">
        <label for="sc-move">{w.move}</label>
        <input id="sc-move" type="range" min="0" max="500" step="10" value={found.lateMs ?? 0} aria-valuetext={put(w.moved, { ms: found.lateMs ?? 0 })} aria-describedby="sc-move-hint"
          onInput={(event) => { moved.current = event.currentTarget.valueAsNumber; p.note({ lateMs: moved.current || undefined }); }} />
        <output for="sc-move">{put(w.moved, { ms: found.lateMs ?? 0 })}</output>
        <p id="sc-move-hint">{w.moveHint}</p>
      </div>}
      <p class="sc__fine">{reported >= 1 ? put(w.reported, { ms: reported }) : w.notReported}</p>
    </>}>
    <Hint t={t} sound={sound} ready={ready} />
    <Answers ready={ready} pick={pick} options={[['together', w.together], ['late', w.late]]} small={[['unsure', w.unsure]]} />
  </Step>;
}

function End({ t, locale, found, again }: { t: CheckText; locale: Locale; found: Findings; again(): void }) {
  const w = t.end, next = nextFor(found), stereo = stereoUse(found), sides = found.sides ?? 'unclear';
  const low = found.bass ? put(w.low, { low: toneName(t, found.bass) }) : w.lowNone, high = found.treble ? put(w.high, { high: toneName(t, found.treble) }) : w.highNone;
  const lines = [w.sides[sides], ...(found.polarity === 'reversed' || found.polarity === 'vanishes' ? [w.polarity[found.polarity]] : []), put(w.both, { low, high }),
    found.late === 'late' ? (found.lateMs ? put(w.lateBy, { ms: found.lateMs }) : w.late) : found.late === 'together' ? w.together : w.lateOpen];
  const abx = stereo === 'half' ? w.abxHalf : stereo === 'mono' ? w.abxMono : found.late === 'late' ? w.abxLate : w.abx;
  const uses = [
    { id: 'stereo', title: w.stereoTitle, text: w.stereo[stereo], href: pathFor('challenge.stereo', locale), ok: stereo === 'fine' },
    { id: 'bass', title: w.bassTitle, text: w.bass[bassUse(found)], href: pathFor('exhibit.frequency', locale), ok: bassUse(found) !== 'little' },
    { id: 'abx', title: w.abxTitle, text: abx, href: pathFor('challenge.abx', locale), ok: stereo !== 'half' },
  ];
  const columns = [...[...BASS].reverse().map((hz) => ({ hz, on: !!found.bass && hz >= found.bass })), ...TREBLE.map((hz) => ({ hz, on: !!found.treble && hz <= found.treble }))];
  const go = { abx: 'challenge.abx', stereo: 'challenge.stereo', tricks: 'challenge.tricks' } as const;
  return <div class="sc__end">
    <h2 data-question tabIndex={-1}>{w.title}</h2>
    <figure class="sc__portrait" role="img" aria-label={`${lines.join(' ')} ${w.picture}`}>
      <Head sides={sides} t={t} />
      <div class="sc__range" aria-hidden="true">{columns.map(({ hz, on }) => <span key={hz} data-on={on ? '' : undefined}><i />{(hz === 30 || hz === 200 || hz === 2000 || hz === 16000) && <b>{toneName(t, hz)}</b>}</span>)}</div>
    </figure>
    <ul class="sc__lines">{lines.map((line) => <li key={line}>{line}</li>)}</ul>
    <div class="sc__uses"><h3>{w.means}</h3><ul>{uses.map((use) => <li key={use.id} data-use={use.id} data-ok={use.ok ? '' : undefined}><a href={use.href}>{use.title}</a><p>{use.text}</p></li>)}</ul></div>
    <div class="sc__go">
      {next === 'repair' ? <button type="button" class="sc__next" data-again onClick={again}>{w.next.repair}<Arrow /></button> : <a class="sc__next" data-best={next} href={pathFor(go[next], locale)}>{w.next[next]}<Arrow /></a>}
      {next !== 'repair' && <button type="button" class="sc__link" data-again onClick={again}>{w.again}</button>}
    </div>
    <p class="sc__fine">{w.kept}</p>
  </div>;
}

export default function SoundCheck({ locale }: { locale: Locale }) {
  const t = CHECK_TEXT[locale], sound = useSound(), root = useRef<HTMLElement>(null), moved = useRef(false);
  const [screen, setScreen] = useState<Screen>('start');
  const [found, setFound] = useState<Findings>({ setup: 'headphones' });
  const [round, setRound] = useState(0);
  const [changed, setChanged] = useState(false);
  const steps: StepId[] = canTellPolarity(found.sides) ? ['sides', 'polarity', 'bass', 'treble', 'delay'] : ['sides', 'bass', 'treble', 'delay'];
  const at = steps.indexOf(screen as StepId);
  const show = (next: Screen) => { sound.stop(); moved.current = true; setScreen(next); setRound((n) => n + 1); };
  const note = (more: Partial<Findings>) => setFound((all) => ({ ...all, ...more }));
  const restart = () => { setChanged(false); setFound({ setup: 'headphones' }); show('start'); };

  // A new screen: back to its top, with the question ready to be read out.
  useEffect(() => {
    if (!moved.current) return;
    root.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
    root.current?.querySelector<HTMLElement>('[data-question]')?.focus({ preventScroll: true });
  }, [round]);
  useEffect(() => onRouteChange(() => setChanged(true)), []);

  const step = {
    t, locale, sound, found, note, last: at === steps.length - 1,
    next: () => show(steps[at + 1] ?? 'end'),
    repeat: () => { const id = screen as StepId; setFound((all) => ({ ...all, [id === 'delay' ? 'late' : id]: undefined, ...(id === 'delay' ? { lateMs: undefined } : {}) })); show(screen); },
  };

  return <section class="sc" ref={root} data-screen={screen} aria-label={t.title}>
    <header class="sc__top">
      <h1>{t.title}</h1>
      {at >= 0 && <span class="sc__count">{put(t.count, { n: at + 1, total: steps.length })}</span>}
    </header>
    {changed && screen !== 'start' && <p class="sc__changed" role="status">{t.changed} <button type="button" class="sc__link" onClick={restart}>{t.restart}</button></p>}
    {screen === 'start' && <div class="sc__start">
      <p class="lede">{t.lede}</p>
      <div class="sc__choice"><h2 data-question tabIndex={-1}>{t.setupAsk}</h2>
      <div class="sc__setups">{SETUPS.map((setup) => <button type="button" key={setup} data-setup={setup} onClick={() => { setChanged(false); setFound({ setup }); show('sides'); }}>
        <span><SetupIcon setup={setup} /></span>{t.setups[setup]}</button>)}</div></div>
      <p class="sc__volume">{t.volume}</p>
    </div>}
    {screen === 'sides' && <SidesStep key={round} {...step} />}
    {screen === 'polarity' && <PolarityStep key={round} {...step} />}
    {(screen === 'bass' || screen === 'treble') && <TonesStep key={round} kind={screen} {...step} />}
    {screen === 'delay' && <DelayStep key={round} {...step} />}
    {screen === 'end' && <End t={t} locale={locale} found={found} again={restart} />}
  </section>;
}
