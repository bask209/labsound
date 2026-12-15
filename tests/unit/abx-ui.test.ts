import { describe, expect, it } from 'vitest';
import { binomialTail } from '../../src/lib/experiments/stats';
import { criticalScore, guessDistribution, trialShortcut, verdictFor } from '../../src/components/abx/abx-ui';

/** Minimal element: `matches` lists the selectors it (or an ancestor) satisfies. */
const el = (matches: string[] = [], inside = true) => ({
  inside,
  closest(selector: string) { return selector.split(',').map((s) => s.trim()).some((s) => matches.includes(s)) ? this : null; },
});
const scope = { contains: (node: any) => !!node.inside };
const doc = (open = false) => ({ querySelector: () => (open ? ({} as Element) : null) }) as any;
const key = (k: string, target: unknown = el(), extra: Record<string, unknown> = {}) =>
  ({ key: k, altKey: false, ctrlKey: false, metaKey: false, repeat: false, defaultPrevented: false, target, ...extra });

describe('ABX trial shortcuts (audit M10)', () => {
  it('maps A/B/X, 1/2 and Space when focus is on the page or inside the trial', () => {
    expect(trialShortcut(key('x'), scope, doc())).toEqual({ kind: 'play', slot: 'X' });
    expect(trialShortcut(key('B'), scope, doc())).toEqual({ kind: 'play', slot: 'B' });
    expect(trialShortcut(key('1'), scope, doc())).toEqual({ kind: 'answer', choice: 'A' });
    expect(trialShortcut(key('2'), scope, doc())).toEqual({ kind: 'answer', choice: 'B' });
    expect(trialShortcut(key(' '), scope, doc())).toEqual({ kind: 'toggle' });
    expect(trialShortcut(key('a', el(['button'], true)), scope, doc())).toEqual({ kind: 'play', slot: 'A' });
  });
  it('ignores consumed events, chords, repeats and unrelated keys', () => {
    for (const extra of [{ defaultPrevented: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }, { repeat: true }]) {
      expect(trialShortcut(key('1', el(), extra), scope, doc())).toBeNull();
    }
    expect(trialShortcut(key('Enter'), scope, doc())).toBeNull();
    expect(trialShortcut(key('ArrowLeft'), scope, doc())).toBeNull();
  });
  it('never acts while a modal dialog is open', () => {
    expect(trialShortcut(key('1'), scope, doc(true))).toBeNull();
    expect(trialShortcut(key(' '), scope, doc(true))).toBeNull();
  });
  it('leaves editable controls and controls outside the trial alone', () => {
    expect(trialShortcut(key('a', el(['input'])), scope, doc())).toBeNull();
    expect(trialShortcut(key('1', el(['select'])), scope, doc())).toBeNull();
    expect(trialShortcut(key('x', el(['button'], false)), scope, doc())).toBeNull();
    expect(trialShortcut(key(' ', el(['a[href]'], false)), scope, doc())).toBeNull();
  });
  it('lets Space activate a focused button or slider natively, even inside the trial', () => {
    expect(trialShortcut(key(' ', el(['button'], true)), scope, doc())).toBeNull();
    expect(trialShortcut(key(' ', el(['[role="slider"]'], true)), scope, doc())).toBeNull();
  });
});

describe('ABX results display helpers', () => {
  it('guessing distribution sums to 1 and matches the stored tail', () => {
    for (const n of [10, 16, 20, 25]) {
      const pmf = guessDistribution(n);
      expect(pmf).toHaveLength(n + 1);
      expect(pmf.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
      for (let k = 0; k <= n; k++) expect(pmf.slice(k).reduce((a, b) => a + b, 0)).toBeCloseTo(binomialTail(k, n), 12);
    }
  });
  it('critical scores are the classical one-sided 5 % thresholds', () => {
    expect(criticalScore(10)).toBe(9);
    expect(criticalScore(16)).toBe(12);
    expect(criticalScore(20)).toBe(15);
    expect(criticalScore(25)).toBe(18);
    expect(criticalScore(4)).toBe(5); // unreachable: n + 1
  });
  it('verdict tiers follow the p-value', () => {
    expect(verdictFor(0.004)).toBe('strong');
    expect(verdictFor(0.03)).toBe('evidence');
    expect(verdictFor(0.05)).toBe('none');
    expect(verdictFor(0.6)).toBe('none');
  });
});
