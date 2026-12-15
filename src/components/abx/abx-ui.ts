/**
 * Display-only helpers for the formal ABX UI. Nothing here touches the protocol:
 * the binomial numbers are derived read-only from `binomialTail` (the same function
 * that produces the stored p-value), and the keyboard filter only decides whether a
 * key press belongs to the test.
 */
import { binomialTail } from '../../lib/experiments/stats';
import { shortcutContext, type KeyLike, type ScopeLike } from '../../lib/ui/shortcuts';

/** P(K = k) under pure guessing (p = 0.5), from the tail used for the stored p-value. */
export function guessDistribution(n: number): number[] {
  const out: number[] = [];
  for (let k = 0; k <= n; k++) out.push(Math.max(0, binomialTail(k, n) - binomialTail(k + 1, n)));
  return out;
}

/** Smallest score whose one-sided exact binomial p-value is below alpha (n + 1 when none is). */
export function criticalScore(n: number, alpha = 0.05): number {
  for (let k = 0; k <= n; k++) if (binomialTail(k, n) < alpha) return k;
  return n + 1;
}

export type Verdict = 'strong' | 'evidence' | 'none';
/** Plain-language tier for a completed run; the thresholds are fixed and shown with the p-value. */
export function verdictFor(p: number): Verdict {
  return p < 0.01 ? 'strong' : p < 0.05 ? 'evidence' : 'none';
}

export type AbxKeyAction =
  | { kind: 'play'; slot: 'A' | 'B' | 'X' }
  | { kind: 'answer'; choice: 'A' | 'B' }
  | { kind: 'toggle' };

/**
 * Maps a keydown to a trial shortcut, or null when the key belongs to someone else (audit M10):
 * consumed events, modifier chords, auto-repeat, editable controls and sliders, any open modal
 * dialog, and controls outside the trial. Space is only taken when no button or link has focus,
 * so native activation of a focused control is never prevented.
 */
export function trialShortcut(e: KeyLike, scope: ScopeLike | null, doc: Pick<Document, 'querySelector'> = document): AbxKeyAction | null {
  const ctx = shortcutContext(e, scope, doc);
  if (!ctx) return null;
  const k = e.key.toLowerCase();
  if (k === 'a' || k === 'b' || k === 'x') return { kind: 'play', slot: k.toUpperCase() as 'A' | 'B' | 'X' };
  if (k === '1') return { kind: 'answer', choice: 'A' };
  if (k === '2') return { kind: 'answer', choice: 'B' };
  if (k === ' ' && !ctx.interactive) return { kind: 'toggle' };
  return null;
}

/** Seconds, one decimal, for the timeline readout. */
export const seconds = (frames: number, rate: number) => (rate > 0 ? frames / rate : 0);
