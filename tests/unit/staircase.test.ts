import { describe, expect, it } from 'vitest';
import { createStaircase, DEFAULT_2DOWN1UP } from '../../src/lib/experiments/staircase';
import { mulberry32 } from '../../src/lib/dsp/quantize';

// Simulated 2AFC observer with logistic psychometric function in log units.
// p(correct) = 0.5 + 0.5/(1+exp(-(ln x - ln T)/s)). The 70.7% point is at x = T·exp(s·ln(0.414/0.586)·-1)
const observer = (T: number, s: number, rnd: () => number) => (x: number) => rnd() < 0.5 + 0.5 / (1 + Math.exp(-(Math.log(x) - Math.log(T)) / s));
const x707 = (T: number, s: number) => T * Math.exp(-s * Math.log(1 / (2 * 0.7071 - 1) - 1));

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
  it('steps down after 2 correct, up after 1 wrong, and records reversals', () => {
    const st = createStaircase({ ...DEFAULT_2DOWN1UP, start: 16, factor: 2, min: 1, max: 64 });
    st.respond(true); expect(st.state.value).toBe(16);
    st.respond(true); expect(st.state.value).toBe(8);
    st.respond(false); expect(st.state.value).toBe(16); expect(st.state.reversals).toEqual([8]);
  });
});
