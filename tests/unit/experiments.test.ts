import { describe, expect, it } from 'vitest';
import type { ExperimentConfig } from '../../src/contracts/index.ts';
import { binomialTail, clopperPearson, createAbx } from '../../src/lib/experiments/index.ts';

function tailNumerator(k: number, n: number, heads: bigint, denominator: bigint): bigint {
  let sum = 0n;
  let choose = 1n;
  for (let j = 0; j <= n; j++) {
    if (j >= k) sum += choose * heads ** BigInt(j) * (denominator - heads) ** BigInt(n - j);
    choose = choose * BigInt(n - j) / BigInt(j + 1);
  }
  return sum;
}

it.each([[15, 20, 1, 2], [14, 20, 1, 2], [583, 1000, 1, 2], [1000, 1000, 1, 2], [10, 21, 3, 7]])(
  'matches the exact rational binomial tail for k=%i n=%i p=%i/%i', (k, n, heads, denominator) => {
    const p = Number(tailNumerator(k, n, BigInt(heads), BigInt(denominator))) / Number(BigInt(denominator) ** BigInt(n));
    expect(Math.abs(binomialTail(k, n, heads / denominator) / p - 1)).toBeLessThan(2e-12);
  },
);

it.each([[0, 20, 20], [15, 20, 20], [20, 20, 20], [3, 10, 10], [999, 1000, 20]])(
  'places both Clopper–Pearson limits at the exact binomial tail for %i/%i (alpha=1/%i)',
  (k, n, alphaDenominator) => {
    const [low, high] = clopperPearson(k, n, 1 / alphaDenominator);
    // Compare exact tail probabilities at the two decimal-grid points
    // bracketing the numerical result; no incomplete beta reference code.
    const denominator = 10_000_000_000n;
    const target = denominator ** BigInt(n);
    const factor = BigInt(2 * alphaDenominator);
    const bracket = (value: number, success: number) => {
      const lower = BigInt(Math.floor(value * Number(denominator)));
      const upper = lower + 1n;
      expect(factor * tailNumerator(success, n, lower, denominator)).toBeLessThan(target);
      expect(factor * tailNumerator(success, n, upper, denominator)).toBeGreaterThan(target);
    };
    if (k === 0) expect(low).toBe(0);
    else bracket(low, k);
    if (k === n) expect(high).toBe(1);
    else bracket(1 - high, n - k);
  },
);

it('handles binomial probability and count boundaries', () => {
  expect(binomialTail(0, 0)).toBe(1);
  expect(binomialTail(1, 0)).toBe(0);
  expect(binomialTail(1, 1000, 0)).toBe(0);
  expect(binomialTail(1000, 1000, 1)).toBe(1);
  expect(clopperPearson(0, 0)).toEqual([0, 1]);
  expect(() => clopperPearson(4, 3)).toThrow(RangeError);
  const [low] = clopperPearson(1000, 1000, Number.MIN_VALUE);
  expect(low).toBeCloseTo(2 ** (-1075 / 1000), 14);
});

function config(trials: number): ExperimentConfig {
  return {
    id: 'run', kind: 'abx', protocolVersion: 'labsound.abx@1', trials, sourceA: 'a', sourceB: 'b',
    range: { start: 0, end: 480000, sampleRate: 48000 }, alpha: 0.05,
    gainDecision: {
      referenceId: 'a', gainsDb: { a: 0, b: -1 }, commonAttenuationDb: 0, residualMismatchLu: 0,
      headroomDbtp: 1, status: 'matched', reasonCodes: [],
    },
    createdAt: '2025-01-01T00:00:00Z',
  };
}

it('freezes config, keeps answers private, then reveals final trials and statistics', () => {
  const input = config(2);
  let draws = 0;
  const run = createAbx(input, () => [0.25, 0.75][draws++]);
  input.trials = 9;
  input.range.start++;
  input.gainDecision!.gainsDb.b = -100;
  expect(run.publicView()).toEqual({ trialIndex: 0, n: 2, state: 'ready' });
  const snapshots = () => [run, run.publicView(), run.result()];
  expect(JSON.stringify(snapshots())).not.toContain('xIs');
  run.record('A');
  run.record('X');
  run.record('X');
  expect(run.state).toBe('trial');
  run.answer('A');
  expect(run.current()).toBe(1);
  expect(run.result()).toMatchObject({
    config: { trials: 2, range: { start: 0 }, gainDecision: { gainsDb: { b: -1 } } },
    status: 'incomplete', trials: [], n: 1, pValue: null, ci95: null, correct: 0,
  });
  expect(JSON.stringify(snapshots())).not.toContain('xIs');
  expect(Object.isFrozen(run.result().config.gainDecision!.gainsDb)).toBe(true);

  run.record('B');
  run.answer('A');
  const result = run.result();
  expect(result).toMatchObject({
    status: 'completed', n: 2, correct: 1, pValue: 3 / 4,
    trials: [
      { index: 0, xIs: 'A', answer: 'A', playsA: 1, playsB: 0, playsX: 2 },
      { index: 1, xIs: 'B', answer: 'A', playsA: 0, playsB: 1, playsX: 0 },
    ],
  });
  expect(draws).toBe(2);
  expect(result.trials.every(trial => trial.durationMs >= 0)).toBe(true);
  result.trials[0].answer = 'B';
  expect(run.result().trials[0].answer).toBe('A');
  expect(() => run.answer('B')).toThrow();
  expect(() => run.record('X')).toThrow();
});

it('invalidates a session without reporting assignments or significance', () => {
  const run = createAbx(config(2), () => 0.1);
  run.answer('A');
  run.invalidate('experiment.reason.routeChange');
  run.invalidate('experiment.reason.unrelated');
  expect(run.state).toBe('invalid');
  expect(run.result()).toMatchObject({
    status: 'invalid', invalidReason: 'experiment.reason.routeChange', trials: [], pValue: null, ci95: null,
  });
  expect(JSON.stringify([run, run.result(), run.publicView()])).not.toContain('xIs');
  expect(() => run.answer('A')).toThrow();
});

it('has balanced assignment over 10,000 trials with a seeded generator', () => {
  let seed = 1983;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const run = createAbx(config(10000), random);
  for (let i = 0; i < 10000; i++) run.answer('A');
  const a = run.result().trials.filter(t => t.xIs === 'A').length;
  const chiSquare = 2 * (a - 5000) ** 2 / 5000;
  if (process.env.LABSOUND_ENGINE_METRICS === '1') {
    console.info('ABX assignment', { a, b: 10000 - a, chiSquare });
  }
  expect(chiSquare).toBeLessThan(6.635); // 1 df, 1% significance
});

describe('ABX trusted route (integration addition)', () => {
  it('maps X to the duplicate slot of the hidden assignment and counts plays', async () => {
    const { createAbx } = await import('../../src/lib/experiments/abx');
    const seq = [0.1, 0.9, 0.2];
    let i = 0;
    const s = createAbx({ id: 't', kind: 'abx', protocolVersion: 'labsound.abx@1', trials: 3, sourceA: 'a', sourceB: 'b', range: { start: 0, end: 10, sampleRate: 48000 }, gainDecision: null, alpha: 0.05, createdAt: '2026-11-30T00:00:00Z' }, () => seq[i++]);
    expect(s.route('A')).toBe('A');
    expect(s.route('X')).toBe('XA');
    s.answer('A');
    expect(s.route('X')).toBe('XB');
    expect(JSON.stringify(s.publicView())).not.toMatch(/XA|XB|xIs/);
    s.answer('B'); s.route('B'); s.answer('A');
    const r = s.result();
    expect(r.trials[0].playsA).toBe(1);
    expect(r.trials[0].playsX).toBe(1);
    expect(r.correct).toBe(3);
  });
});

describe('ABX snapshot/restore (locale switch)', () => {
  it('restores answers, trial index and the exact hidden assignment without new randomness', async () => {
    const { createAbx, restoreAbx } = await import('../../src/lib/experiments/abx');
    const cfg = { id: 'r', kind: 'abx' as const, protocolVersion: 'labsound.abx@1', trials: 6, sourceA: 'a', sourceB: 'b', range: { start: 0, end: 10, sampleRate: 48000 }, gainDecision: null, alpha: 0.05, createdAt: '2026-11-30T00:00:00Z' };
    const s = createAbx(cfg);
    s.route('X'); s.answer('A'); s.route('X'); s.answer('B');
    const snap = JSON.parse(JSON.stringify(s.exportState()));
    const r = restoreAbx(snap);
    expect(r.current()).toBe(2);
    for (let i = 2; i < 6; i++) { r.route('X'); r.answer('A'); s.route('X'); s.answer('A'); }
    expect(r.result().trials.map((t) => t.xIs)).toEqual(s.result().trials.map((t) => t.xIs));
    expect(r.result().correct).toBe(s.result().correct);
    expect(r.result().trials[0].answer).toBe('A');
    expect(() => restoreAbx({ ...snap, trials: snap.trials.slice(1) })).toThrow();
  });
});
