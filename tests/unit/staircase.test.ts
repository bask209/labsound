import { describe, expect, it } from 'vitest';
import { createStaircase, DEFAULT_2DOWN1UP, PERCEPTION_STAIRCASES, VISITOR_2DOWN1UP, lastStep, provisionalEstimate, staircaseProgress } from '../../src/lib/experiments/staircase';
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
    expect(cfg).toMatchObject({ maxTrials: 40, maxReversals: 8, finalReversals: 6, initialFactor: 2, initialReversals: 2, factor: Math.SQRT2 });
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
  it('uses the coarse ×2 step only until the second reversal, and never averages coarse reversals', () => {
    const cfg = { ...VISITOR_2DOWN1UP, start: 16, min: 0.01, max: 64 };
    const st = createStaircase(cfg);
    st.respond(true); st.respond(true); expect(st.state.value).toBe(8); // coarse ×2 down
    st.respond(false); expect(st.state.reversals).toEqual([8]); expect(st.state.value).toBe(16); // reversal 1, still coarse
    st.respond(true); st.respond(true); expect(st.state.reversals).toEqual([8, 16]);
    expect(st.state.value).toBeCloseTo(16 / Math.SQRT2, 10); // the step at reversal 2 is already fine
    // six more fine reversals: alternate wrong / right-right
    for (let i = 0; i < 6; i++) { if (i % 2 === 0) st.respond(false); else { st.respond(true); st.respond(true); } }
    expect(st.state.done).toBe(true);
    expect(st.state.reversals).toHaveLength(8);
    const fine = st.state.reversals.slice(2);
    expect(st.threshold()).toBeCloseTo(Math.exp(fine.reduce((s, v) => s + Math.log(v), 0) / 6), 10);
  });
  it('refuses a configuration where coarse reversals would enter the estimate', () => {
    expect(() => createStaircase({ ...VISITOR_2DOWN1UP, start: 10, min: 1, max: 100, maxReversals: 7 })).toThrow(RangeError);
  });
  it('is faster than the single-step run at the same precision class (2000 simulated runs, three observers)', () => {
    const run = (c: typeof DEFAULT_2DOWN1UP, T: number) => {
      let trials = 0, valid = 0; const errs: number[] = [];
      for (let seed = 1; seed <= 2000; seed++) {
        const o = observer(T, 0.3, mulberry32(seed)); const st = createStaircase({ ...c, start: 20, min: 0.25, max: 100 });
        while (!st.state.done) st.respond(o(st.state.value));
        trials += st.state.trials; const th = st.threshold(); if (th) { valid++; errs.push(Math.log(th / x707(T, 0.3))); }
      }
      const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
      return { trials: trials / 2000, valid, bias: Math.exp(mean) - 1, sd: Math.sqrt(errs.reduce((a, b) => a + (b - mean) ** 2, 0) / errs.length) };
    };
    for (const T of [1, 3, 8]) {
      const old = run(DEFAULT_2DOWN1UP, T), now = run(VISITOR_2DOWN1UP, T);
      console.info(`T=${T}: trials ${old.trials.toFixed(1)} → ${now.trials.toFixed(1)}, valid ${old.valid} → ${now.valid}, bias ${(100 * old.bias).toFixed(1)}% → ${(100 * now.bias).toFixed(1)}%, sd(ln) ${old.sd.toFixed(3)} → ${now.sd.toFixed(3)}`);
      expect(now.trials).toBeLessThan(old.trials * 0.9);
      // With coarse reversals correctly excluded (Astra UX review #3), completion stays within 5 % of the single-step run (measured: −0.1 % to −2.1 %).
      expect(now.valid).toBeGreaterThanOrEqual(Math.floor(old.valid * 0.95));
      expect(Math.abs(now.bias)).toBeLessThan(0.1);
      expect(now.sd).toBeLessThan(old.sd * 1.2);
    }
  });
  it('reports progress and a provisional estimate from fine-step reversals only', () => {
    const cfg = { ...VISITOR_2DOWN1UP, start: 16, min: 0.01, max: 64 };
    const st = createStaircase(cfg);
    expect(staircaseProgress(cfg, st.state)).toBe(0);
    st.respond(true); st.respond(true); st.respond(false); st.respond(true); st.respond(true);
    expect(provisionalEstimate(cfg, st.state)).toBeNull(); // only coarse reversals so far
    expect(staircaseProgress(cfg, st.state)).toBeCloseTo(2 / 8, 10);
    st.respond(false); st.respond(true); st.respond(true);
    const fine = st.state.reversals.slice(2);
    expect(fine).toHaveLength(2);
    expect(provisionalEstimate(cfg, st.state)).toBeCloseTo(Math.sqrt(fine[0] * fine[1]), 10);
    while (!st.state.done) st.respond(false);
    expect(staircaseProgress(cfg, st.state)).toBe(1);
  });

  // Astra UX review #3: a run ended by the 40-trial cap must not average coarse-phase reversals.
  const capped = (reversalPattern: boolean[], fill: boolean) => {
    const st = createStaircase({ ...VISITOR_2DOWN1UP, start: 16, min: 0.01, max: 64 });
    for (const c of reversalPattern) st.respond(c);
    while (!st.state.done) st.respond(fill);
    return st;
  };
  const R = { down: [true, true], up: [false] };
  it('gives no threshold at the trial cap with six reversals (only four fine ones)', () => {
    const st = capped([...R.down, ...R.up, ...R.down, ...R.up, ...R.down, ...R.up, ...R.down], true);
    expect(st.state.trials).toBe(40);
    expect(st.state.reversals).toHaveLength(6);
    expect(st.threshold()).toBeNull();
  });
  it('gives no threshold at the trial cap with seven reversals (only five fine ones)', () => {
    const st = capped([...R.down, ...R.up, ...R.down, ...R.up, ...R.down, ...R.up, ...R.down, ...R.up], false);
    expect(st.state.trials).toBe(40);
    expect(st.state.reversals).toHaveLength(7);
    expect(st.threshold()).toBeNull();
  });
  it('records the trial of every reversal, so the chart can circle each one, including the last (review #12)', () => {
    const st = createStaircase({ ...VISITOR_2DOWN1UP, start: 16, min: 0.01, max: 64 });
    for (let i = 0; i < 8; i++) { if (i % 2) { st.respond(true); st.respond(true); } else st.respond(false); }
    while (!st.state.done) st.respond(st.state.history.length % 3 !== 0);
    expect(st.state.reversalTrials).toHaveLength(st.state.reversals.length);
    st.state.reversalTrials.forEach((trial, i) => expect(st.state.history[trial].value).toBe(st.state.reversals[i]));
    expect(st.state.reversalTrials.at(-1)).toBe(st.state.history.length - 1); // the run ended on its 8th reversal
  });
  it('reports the real level change of the latest answer (two-down-one-up)', () => {
    const st = createStaircase({ ...VISITOR_2DOWN1UP, start: 16, min: 0.01, max: 64 });
    st.respond(true); expect(lastStep(st.state)).toBe('same'); // first right answer: no change yet
    st.respond(true); expect(lastStep(st.state)).toBe('harder');
    st.respond(false); expect(lastStep(st.state)).toBe('easier');
  });
});
