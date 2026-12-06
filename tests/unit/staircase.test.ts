import { describe, expect, it } from 'vitest';
import { createStaircase, DEFAULT_2DOWN1UP, PERCEPTION_STAIRCASES } from '../../src/lib/experiments/staircase';
import { mulberry32 } from '../../src/lib/dsp/quantize';

// Simulated 2AFC observer with logistic psychometric function in log units.
// p(correct) = 0.5 + 0.5/(1+exp(-(ln x - ln T)/s)). Invert it at p = 1/√2.
const observer = (T: number, s: number, rnd: () => number) => (x: number) => rnd() < 0.5 + 0.5 / (1 + Math.exp(-(Math.log(x) - Math.log(T)) / s));
const x707 = (T: number, s: number) => T * Math.exp(-s * Math.log(1 / (Math.SQRT2 - 1) - 1));

describe('2-down-1-up staircase (Levitt 1971)', () => {
  it('converges near the 70.7% point of a known psychometric function (median of 200 simulated runs)', () => {
    const T = 5, s = 0.3, target = x707(T, s);
    const ests: number[] = [];
    for (let seed = 1; seed <= 200; seed++) {
      const rnd = mulberry32(seed), obs = observer(T, s, rnd);
      const st = createStaircase({ ...DEFAULT_2DOWN1UP, start: 40, min: 0.1, max: 100, maxTrials: 80, maxReversals: 14, finalReversals: 8 });
      while (!st.state.done) st.respond(obs(st.state.value));
      const th = st.threshold(); if (th) ests.push(th);
    }
    ests.sort((a, b) => a - b);
    const median = ests[Math.floor(ests.length / 2)];
    expect(ests.length).toBeGreaterThan(190);
    expect(Math.abs(Math.log(median / target))).toBeLessThan(Math.log(1.25)); // within ±25 %
  });
  it.each(['pitch', 'gap'] as const)('reports bias and spread for 1000 visitor %s runs against a known target', (kind) => {
    const cfg = PERCEPTION_STAIRCASES[kind];
    expect(cfg).toMatchObject({ maxTrials: 40, maxReversals: 10, finalReversals: 6 });
    const T = 5, s = 0.3, target = x707(T, s);
    const errors: number[] = [];
    for (let seed = 1; seed <= 1000; seed++) {
      const respondsCorrectly = observer(T, s, mulberry32(seed));
      const st = createStaircase(cfg);
      while (!st.state.done) st.respond(respondsCorrectly(st.state.value));
      const estimate = st.threshold();
      if (estimate !== null) errors.push(100 * (estimate / target - 1));
    }
    errors.sort((a, b) => a - b);
    const percentile = (p: number) => errors[Math.floor(p * (errors.length - 1))];
    const mean = errors.reduce((sum, error) => sum + error, 0) / errors.length;
    console.info(`${kind}: ${errors.length}/1000 estimates, mean bias ${mean.toFixed(1)}%, median error ${percentile(0.5).toFixed(1)}%, central 90% errors ${percentile(0.05).toFixed(1)}% to ${percentile(0.95).toFixed(1)}%`);
    expect(errors.length).toBeGreaterThanOrEqual(900);
    expect(Math.abs(percentile(0.5))).toBeLessThan(25);
    expect(percentile(0.05)).toBeLessThan(0);
    expect(percentile(0.95)).toBeGreaterThan(0);
  });
  it('steps down after 2 correct, up after 1 wrong, and records reversals', () => {
    const st = createStaircase({ ...DEFAULT_2DOWN1UP, start: 16, factor: 2, min: 1, max: 64 });
    st.respond(true); expect(st.state.value).toBe(16);
    st.respond(true); expect(st.state.value).toBe(8);
    st.respond(false); expect(st.state.value).toBe(16); expect(st.state.reversals).toEqual([8]);
  });
  it('a step blocked at a bound is not a reversal, and fewer than six reversals give no threshold (Astra A2)', () => {
    const sc = createStaircase({ ...DEFAULT_2DOWN1UP, start: 2, min: 1, max: 4 });
    // at the floor: correct, correct → wants to go down (blocked); wrong → goes up. No level change before the wrong answer.
    sc.respond(true); sc.respond(true); // 2 → √2
    sc.respond(true); sc.respond(true); // √2 → 1
    sc.respond(true); sc.respond(true); // blocked at 1: no move
    expect(sc.state.value).toBe(1);
    expect(sc.state.reversals).toEqual([]);
    sc.respond(false); // 1 → √2: first real reversal (down → up)
    expect(sc.state.reversals).toEqual([1]);
    expect(sc.threshold()).toBeNull();
  });
});

