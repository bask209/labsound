/**
 * On-device engagement sensing: a small, transparent, hand-tuned model. No training data, no AI, no network.
 *
 * The runtime (src/scripts/engage.ts) records a sliding window of coarse interaction signals in memory for the
 * current page view only. These pure functions turn that window into one of six states:
 *
 *   away      the tab is hidden
 *   idle      no scroll, pointer or key activity for IDLE_MS (readers looking at text get READING_STILL_MS)
 *   engaged   recent hands-on use of an interactive (ENGAGED_INPUTS in INPUT_WINDOW_MS, or one within ENGAGED_RECENT_MS)
 *   skimming  a logistic "skim score" over scroll speed and direction reversals, smoothed over ticks, is high
 *   reading   prose sits in the middle of the viewport while scrolling is slow and the skim score is low
 *   browsing  none of the above (neutral; never triggers anything)
 *
 * All thresholds are named constants below so they can be read, argued about and changed in one place.
 */

export type EngageState = 'away' | 'idle' | 'engaged' | 'skimming' | 'reading' | 'browsing';

export type Signal =
  | { t: number; k: 'scroll'; y: number }          // window.scrollY in CSS px
  | { t: number; k: 'input'; main: boolean }       // pointerdown / keydown / input inside an interactive island
  | { t: number; k: 'move' }                       // pointer movement anywhere (presence only, throttled)
  | { t: number; k: 'vis'; visible: boolean };     // tab visibility change

/** How much history the window keeps. Older signals are dropped. */
export const WINDOW_MS = 20_000;
/** Scroll speed and reversals are measured over this recent span. */
export const SCROLL_SPAN_MS = 8_000;
/** A direction change only counts as a reversal when both legs move at least this fraction of the viewport. */
export const REVERSAL_MIN_VH = 0.15;
/** Hands-on: this many interactive inputs within INPUT_WINDOW_MS, or any input within ENGAGED_RECENT_MS. */
export const ENGAGED_INPUTS = 2;
export const INPUT_WINDOW_MS = 15_000;
export const ENGAGED_RECENT_MS = 5_000;
/** No activity at all for this long means idle... */
export const IDLE_MS = 20_000;
/** ...unless prose is in view, where sitting still is normal reading; then idle starts after this long. */
export const READING_STILL_MS = 60_000;
/** Reading needs scrolling slower than this (viewports per second). */
export const READING_MAX_SPEED = 0.25;

/** Logistic skim score: p = sigmoid(B0 + B_SPEED·speed + B_REV·reversals + B_TEXT·slowOverText). */
export const SKIM_WEIGHTS = { b0: -2.2, speed: 3.0, reversals: 0.6, slowOverText: -1.5 } as const;
/** Exponential smoothing of the skim score between ticks (weight of the previous value). */
export const SKIM_SMOOTHING = 0.5;
export const SKIM_ON = 0.6;
export const READ_MAX_SKIM = 0.4;

export interface Features {
  visible: boolean;
  /** Mean absolute scroll speed over SCROLL_SPAN_MS, in viewport heights per second. */
  speed: number;
  /** Direction reversals over SCROLL_SPAN_MS. */
  reversals: number;
  /** Interactive inputs in the last INPUT_WINDOW_MS. */
  inputs: number;
  /** Milliseconds since the last interactive input (Infinity if none in the window). */
  sinceInput: number;
  /** Milliseconds since any activity: scroll, pointer movement, input or the tab becoming visible. */
  sinceActive: number;
  /** Prose is in the reading band of the viewport right now (supplied by the runtime's IntersectionObserver). */
  textInView: boolean;
}

/**
 * Drop signals older than WINDOW_MS, except the most recent signal of each kind, which anchors scroll speed and
 * "time since last activity" beyond the window. The window therefore never holds more than WINDOW_MS of history
 * plus four anchors. Pure.
 */
export function prune(sigs: readonly Signal[], now: number): Signal[] {
  const cut = now - WINDOW_MS;
  const lastOld = new Map<Signal['k'], Signal>();
  for (const s of sigs) if (s.t < cut) lastOld.set(s.k, s);
  const anchors = new Set(lastOld.values());
  return sigs.filter((s) => s.t >= cut || anchors.has(s));
}

export function extractFeatures(sigs: readonly Signal[], now: number, viewportH: number, textInView: boolean, visible: boolean): Features {
  const vh = Math.max(1, viewportH);
  const from = now - SCROLL_SPAN_MS;
  const scrolls = sigs.filter((s): s is Extract<Signal, { k: 'scroll' }> => s.k === 'scroll');
  // Include the last scroll before the span as the starting point, so a single jump inside the span has a distance.
  const before = scrolls.filter((s) => s.t < from).at(-1);
  const recent = scrolls.filter((s) => s.t >= from);
  const path = before ? [before, ...recent] : recent;
  let distance = 0, reversals = 0, dir = 0, leg = 0;
  for (let i = 1; i < path.length; i++) {
    const dy = path[i].y - path[i - 1].y;
    if (dy === 0) continue;
    distance += Math.abs(dy);
    const d = Math.sign(dy);
    if (dir !== 0 && d !== dir) {
      // a reversal needs a real previous leg; tiny jitters do not count
      if (leg >= REVERSAL_MIN_VH * vh) reversals++;
      leg = 0;
    }
    dir = d;
    leg += Math.abs(dy);
  }
  // A reversal is only confirmed when the new leg is also long enough.
  if (reversals > 0 && leg < REVERSAL_MIN_VH * vh) reversals--;
  const speed = distance / vh / (SCROLL_SPAN_MS / 1000);
  const inputs = sigs.filter((s) => s.k === 'input' && s.t >= now - INPUT_WINDOW_MS).length;
  const lastInput = sigs.filter((s) => s.k === 'input').at(-1);
  const lastActive = sigs.filter((s) => s.k !== 'vis' || s.visible).at(-1);
  return {
    visible,
    speed,
    reversals: Math.max(0, reversals),
    inputs,
    sinceInput: lastInput ? now - lastInput.t : Infinity,
    sinceActive: lastActive ? now - lastActive.t : Infinity,
    textInView,
  };
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/** Raw skim probability for one tick, before smoothing. */
export function skimScore(f: Features): number {
  const w = SKIM_WEIGHTS;
  const slowOverText = f.textInView && f.speed < READING_MAX_SPEED ? 1 : 0;
  return sigmoid(w.b0 + w.speed * f.speed + w.reversals * Math.min(f.reversals, 4) + w.slowOverText * slowOverText);
}

export interface Classified { state: EngageState; skim: number }

/**
 * Classify one tick. `prevSkim` is the smoothed skim score from the previous tick (start with 0).
 * `sinceStart` is how long the page has been observed; idle is never declared before IDLE_MS has passed.
 */
export function classify(f: Features, prevSkim: number, sinceStart = Infinity): Classified {
  const skim = SKIM_SMOOTHING * prevSkim + (1 - SKIM_SMOOTHING) * skimScore(f);
  if (!f.visible) return { state: 'away', skim };
  const still = Math.min(f.sinceActive, sinceStart);
  const idleAfter = f.textInView ? READING_STILL_MS : IDLE_MS;
  if (still >= idleAfter) return { state: 'idle', skim };
  if (f.inputs >= ENGAGED_INPUTS || f.sinceInput < ENGAGED_RECENT_MS) return { state: 'engaged', skim };
  if (skim >= SKIM_ON) return { state: 'skimming', skim };
  if (f.textInView && f.speed < READING_MAX_SPEED && skim <= READ_MAX_SKIM) return { state: 'reading', skim };
  return { state: 'browsing', skim };
}
