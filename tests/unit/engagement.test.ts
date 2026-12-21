import { describe, expect, it } from 'vitest';
import {
  classify, extractFeatures, prune, skimScore, type Features, type Signal,
  IDLE_MS, READING_STILL_MS, WINDOW_MS, SKIM_ON,
} from '../../src/lib/engagement/classifier';
import { advance, decide, emptyTally, FLOW_COOLDOWN_MS, MAX_TOASTS, type PolicyInput, type Tally } from '../../src/lib/engagement/policy';
import { engageRoute, NEVER_ROUTES } from '../../src/lib/engagement/routes';
import { LIVE_ROUTES } from '../../src/lib/i18n/routes';

const VH = 800;
const base: Features = { visible: true, speed: 0, reversals: 0, inputs: 0, sinceInput: Infinity, sinceActive: 1000, textInView: false };
/** Run classify for n ticks, feeding the smoothed skim score forward as the runtime does. */
function settle(f: Features, n = 4, start = 0) {
  let skim = start, out = classify(f, skim);
  for (let i = 0; i < n; i++) { out = classify(f, skim, 60_000); skim = out.skim; }
  return out;
}
/** Scrolling at `vps` viewports per second for `ms`, sampled every 100 ms, optionally flipping direction every `flipMs`. */
function scrollTrace(t0: number, ms: number, vps: number, flipMs = 0): Signal[] {
  const out: Signal[] = []; let y = 5000, dir = 1;
  for (let t = 0; t <= ms; t += 100) {
    if (flipMs && t > 0 && t % flipMs === 0) dir = -dir;
    out.push({ t: t0 + t, k: 'scroll', y });
    y += dir * vps * VH * 0.1;
  }
  return out;
}

describe('engagement features', () => {
  it('measures scroll speed in viewports per second over the recent span', () => {
    const sigs = scrollTrace(0, 8000, 1.5);
    const f = extractFeatures(sigs, 8000, VH, false, true);
    expect(f.speed).toBeGreaterThan(1.3);
    expect(f.speed).toBeLessThan(1.7);
    expect(f.reversals).toBe(0);
  });
  it('counts real direction reversals but ignores jitter', () => {
    const flips = extractFeatures(scrollTrace(0, 8000, 1.2, 2000), 8000, VH, false, true);
    expect(flips.reversals).toBe(3);
    const jitter: Signal[] = [0, 1, 2, 3, 4, 5, 6].map((i) => ({ t: i * 500, k: 'scroll', y: 1000 + (i % 2) * 20 }));
    expect(extractFeatures(jitter, 3500, VH, false, true).reversals).toBe(0);
  });
  it('counts recent interactive inputs and time since the last one', () => {
    const sigs: Signal[] = [{ t: 0, k: 'input', main: true }, { t: 9000, k: 'input', main: false }, { t: 14_000, k: 'input', main: true }];
    const f = extractFeatures(sigs, 20_000, VH, false, true);
    expect(f.inputs).toBe(2); // the one at t=0 is older than 15 s
    expect(f.sinceInput).toBe(6000);
  });
  it('prune keeps at most the window plus one anchor per signal kind, so stillness is still measured', () => {
    const sigs: Signal[] = [{ t: 0, k: 'move' }, { t: 1000, k: 'move' }, { t: 2000, k: 'scroll', y: 0 }, { t: 40_000, k: 'move' }];
    const kept = prune(sigs, 45_000);
    expect(kept).toEqual([{ t: 1000, k: 'move' }, { t: 2000, k: 'scroll', y: 0 }, { t: 40_000, k: 'move' }]);
    const stale = prune([{ t: 0, k: 'move' }], WINDOW_MS + 30_000);
    expect(extractFeatures(stale, WINDOW_MS + 30_000, VH, true, true).sinceActive).toBe(WINDOW_MS + 30_000);
  });
});

describe('engagement classifier', () => {
  it('fast scrolling is skimming', () => {
    expect(settle({ ...base, speed: 1.2 }).state).toBe('skimming');
  });
  it('back-and-forth scrolling at moderate speed is skimming', () => {
    expect(settle({ ...base, speed: 0.7, reversals: 2 }).state).toBe('skimming');
  });
  it('slow scrolling with prose in view is reading', () => {
    expect(settle({ ...base, speed: 0.1, textInView: true }).state).toBe('reading');
    expect(skimScore({ ...base, speed: 0.1, textInView: true })).toBeLessThan(0.1);
  });
  it('one fast flick does not flip a reader to skimming immediately (smoothing)', () => {
    const reader = settle({ ...base, speed: 0.05, textInView: true });
    expect(classify({ ...base, speed: 1.0 }, reader.skim, 60_000).state).not.toBe('skimming');
    expect(SKIM_ON).toBeGreaterThan(0.5);
  });
  it('recent hands-on input is engaged, and beats skimming', () => {
    expect(settle({ ...base, inputs: 3, sinceInput: 1000 }).state).toBe('engaged');
    expect(settle({ ...base, speed: 2, inputs: 0, sinceInput: 1000 }).state).toBe('engaged');
  });
  it('idle after IDLE_MS of stillness; readers get longer', () => {
    expect(settle({ ...base, sinceActive: IDLE_MS }).state).toBe('idle');
    expect(settle({ ...base, sinceActive: IDLE_MS, textInView: true }).state).toBe('reading');
    expect(settle({ ...base, sinceActive: READING_STILL_MS, textInView: true }).state).toBe('idle');
  });
  it('never calls someone idle before they have been on the page that long', () => {
    expect(classify({ ...base, sinceActive: Infinity }, 0, 2000).state).not.toBe('idle');
  });
  it('hidden tab is away', () => {
    expect(settle({ ...base, visible: false, speed: 3 }).state).toBe('away');
  });
});

const tallyWith = (t: Partial<Tally>): Tally => ({ ...emptyTally(), elapsedMs: 10_000, ...t });
const input = (p: Partial<PolicyInput> = {}): PolicyInput => ({
  enabled: true, audioPlaying: false, quiet: false, state: 'skimming', sinceInputMs: Infinity, tally: tallyWith({}),
  hasMain: true, hasNextDoor: true, hasChallenge: true, open: false, ...p,
});

describe('hint policy', () => {
  it('a skimmer who has not touched the interactive gets the try-it pointer', () => {
    expect(decide(input())).toEqual({ hint: 'try', reason: 'show' });
  });
  it('not on arrival, and not when there is no main interactive or they already used it', () => {
    expect(decide(input({ tally: tallyWith({ elapsedMs: 1000 }) })).hint).toBeNull();
    expect(decide(input({ hasMain: false })).hint).toBeNull();
    expect(decide(input({ tally: tallyWith({ mainInputs: 1 }) })).hint).toBeNull();
  });
  it('each hint at most once per page view', () => {
    expect(decide(input({ tally: tallyWith({ shown: ['try'] }) }))).toEqual({ hint: null, reason: 'waiting' });
  });
  it('at most MAX_TOASTS text hints per page view', () => {
    expect(MAX_TOASTS).toBeLessThanOrEqual(2);
    const t = tallyWith({ shown: ['try', 'challenge'], engagedMs: 60_000 });
    expect(decide(input({ tally: t, state: 'idle' })).hint).toBeNull();
  });
  it('nothing when the setting is off', () => {
    expect(decide(input({ enabled: false }))).toEqual({ hint: null, reason: 'off' });
  });
  it('nothing while audio plays, a dialog/test is open, the tab is hidden, or a hint is showing', () => {
    expect(decide(input({ audioPlaying: true })).reason).toBe('audio');
    expect(decide(input({ quiet: true })).reason).toBe('quiet');
    expect(decide(input({ state: 'away' })).reason).toBe('away');
    expect(decide(input({ open: true })).reason).toBe('open');
  });
  it('never interrupts flow: nothing while engaged or within the cooldown after input', () => {
    expect(decide(input({ state: 'engaged' })).reason).toBe('flow');
    expect(decide(input({ sinceInputMs: FLOW_COOLDOWN_MS - 1 })).reason).toBe('flow');
    expect(decide(input({ sinceInputMs: FLOW_COOLDOWN_MS + 1 })).hint).toBe('try');
  });
  it('one dismissal ends all hints on that page view', () => {
    expect(decide(input({ tally: tallyWith({ dismissed: 1 }) })).reason).toBe('dismissed');
  });
  it('a reader who reached the end gets the next-room door, a skimmer does not', () => {
    const t = tallyWith({ readingMs: 20_000, endReached: true, mainInputs: 2 });
    expect(decide(input({ state: 'reading', tally: t })).hint).toBe('next');
    expect(decide(input({ state: 'reading', tally: { ...t, endReached: false } })).hint).toBeNull();
    expect(decide(input({ state: 'reading', tally: { ...t, readingMs: 5000 } })).hint).toBeNull();
    expect(decide(input({ state: 'skimming', tally: t })).hint).not.toBe('next');
  });
  it('idle after engaging gets the challenge; idle without engaging gets nothing', () => {
    expect(decide(input({ state: 'idle', tally: tallyWith({ engagedMs: 12_000, mainInputs: 3 }) })).hint).toBe('challenge');
    expect(decide(input({ state: 'idle', tally: tallyWith({ mainInputs: 6 }) })).hint).toBe('challenge');
    expect(decide(input({ state: 'idle', tally: tallyWith({ engagedMs: 2000, mainInputs: 1 }) })).hint).toBeNull();
    expect(decide(input({ state: 'idle', hasChallenge: false, tally: tallyWith({ engagedMs: 60_000 }) })).hint).toBeNull();
  });
  it('someone engaged for a long time gets nothing while engaged', () => {
    expect(decide(input({ state: 'engaged', sinceInputMs: 500, tally: tallyWith({ engagedMs: 300_000, mainInputs: 90 }) })).hint).toBeNull();
  });
  it('advance accumulates time by state and freezes while away', () => {
    let t = emptyTally();
    t = advance(t, 'reading', 1000); t = advance(t, 'engaged', 1000); t = advance(t, 'away', 1000);
    expect(t).toMatchObject({ elapsedMs: 2000, readingMs: 1000, engagedMs: 1000 });
  });
});

describe('where sensing may run', () => {
  it('never on tests, experiments or private workflows', () => {
    for (const id of NEVER_ROUTES) expect(engageRoute(id), id).toBeNull();
    for (const id of LIVE_ROUTES) {
      if (id.startsWith('challenge.') || id.startsWith('quality') || id.startsWith('science')) expect(engageRoute(id), id).toBeNull();
    }
  });
  it('only on the home page, the museum hub and museum rooms without personal listening exercises', () => {
    // Independent list on purpose: adding sensing to any other page must be a deliberate change to this test.
    const ALLOWED = new Set(['home', 'museum', 'exhibit.waves', 'exhibit.fourier', 'exhibit.frequency', 'exhibit.microscope',
      'exhibit.lossless', 'exhibit.lossy', 'exhibit.dsd', 'exhibit.stereo', 'exhibit.mastering', 'exhibit.hardware']);
    for (const id of LIVE_ROUTES) if (engageRoute(id)) expect(ALLOWED.has(id), id).toBe(true);
  });
});
