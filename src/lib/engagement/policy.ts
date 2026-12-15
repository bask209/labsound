/**
 * Which gentle hint, if any, to offer right now. Pure: the runtime passes in everything it knows.
 *
 * Rules that make this ethical rather than manipulative (each is unit-tested):
 * - Every hint is offered at most once per page view, and at most MAX_TOASTS text hints per page view.
 * - After any dismissal nothing else is offered on that page view.
 * - Nothing while the setting is off, while sound is playing, while a dialog/menu/test is open or a field has focus,
 *   while the tab is hidden, or while someone is hands-on (flow is never interrupted: FLOW_COOLDOWN_MS).
 * - Only one hint is visible at a time.
 */
import type { EngageState } from './classifier';

export type HintId = 'try' | 'next' | 'challenge';
export type Reason = 'show' | 'off' | 'away' | 'audio' | 'quiet' | 'open' | 'dismissed' | 'flow' | 'budget' | 'waiting';

/** Cumulative facts about this page view (memory only). */
export interface Tally {
  /** Time the page has been observed while visible. */
  elapsedMs: number;
  /** Time classified as reading. */
  readingMs: number;
  /** Time classified as engaged. */
  engagedMs: number;
  /** Inputs inside the page's main interactive. */
  mainInputs: number;
  /** The end of the room text (closing notes or the next-room door) has been on screen. */
  endReached: boolean;
  /** Hints already offered on this page view. */
  shown: HintId[];
  /** Hints the visitor closed. */
  dismissed: number;
}

export const emptyTally = (): Tally => ({ elapsedMs: 0, readingMs: 0, engagedMs: 0, mainInputs: 0, endReached: false, shown: [], dismissed: 0 });

export interface PolicyInput {
  enabled: boolean;
  audioPlaying: boolean;
  /** A modal dialog, the phone menu, a running test or focus in a text field. */
  quiet: boolean;
  state: EngageState;
  sinceInputMs: number;
  tally: Tally;
  hasMain: boolean;
  hasNextDoor: boolean;
  hasChallenge: boolean;
  /** A hint is on screen right now. */
  open: boolean;
}

export interface Decision { hint: HintId | null; reason: Reason }

export const MAX_TOASTS = 2;
/** After the last hands-on input, wait this long before anything may appear. */
export const FLOW_COOLDOWN_MS = 8_000;
/** Skimmers get the "try it" pointer only after this much time on the page (not on arrival). */
export const TRY_MIN_ELAPSED_MS = 3_000;
/** The next-room door is highlighted once the visitor has read this long and reached the end. */
export const NEXT_MIN_READING_MS = 15_000;
/** The challenge suggestion needs this much hands-on time (or CHALLENGE_MIN_INPUTS main inputs) before idling. */
export const CHALLENGE_MIN_ENGAGED_MS = 10_000;
export const CHALLENGE_MIN_INPUTS = 5;

const TOASTS: readonly HintId[] = ['try', 'challenge'];

export function decide(p: PolicyInput): Decision {
  const none = (reason: Reason): Decision => ({ hint: null, reason });
  if (!p.enabled) return none('off');
  if (p.state === 'away') return none('away');
  if (p.audioPlaying) return none('audio');
  if (p.quiet) return none('quiet');
  if (p.open) return none('open');
  if (p.tally.dismissed > 0) return none('dismissed');
  if (p.state === 'engaged' || p.sinceInputMs < FLOW_COOLDOWN_MS) return none('flow');
  const t = p.tally;
  const fresh = (h: HintId) => !t.shown.includes(h);
  const toastsLeft = t.shown.filter((h) => TOASTS.includes(h)).length < MAX_TOASTS;

  if (fresh('next') && p.hasNextDoor && t.endReached && t.readingMs >= NEXT_MIN_READING_MS && p.state !== 'skimming')
    return { hint: 'next', reason: 'show' };
  if (fresh('try') && p.hasMain && t.mainInputs === 0 && p.state === 'skimming' && t.elapsedMs >= TRY_MIN_ELAPSED_MS)
    return toastsLeft ? { hint: 'try', reason: 'show' } : none('budget');
  if (fresh('challenge') && p.hasChallenge && p.state === 'idle'
    && (t.engagedMs >= CHALLENGE_MIN_ENGAGED_MS || t.mainInputs >= CHALLENGE_MIN_INPUTS))
    return toastsLeft ? { hint: 'challenge', reason: 'show' } : none('budget');
  return none('waiting');
}

/** Advance the page-view tally by one tick. Pure. */
export function advance(t: Tally, state: EngageState, dtMs: number): Tally {
  if (state === 'away') return t;
  return {
    ...t,
    elapsedMs: t.elapsedMs + dtMs,
    readingMs: t.readingMs + (state === 'reading' ? dtMs : 0),
    engagedMs: t.engagedMs + (state === 'engaged' ? dtMs : 0),
  };
}
