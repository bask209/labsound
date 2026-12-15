/**
 * Transformed up-down staircase (Levitt 1971). With `down` = 2, `up` = 1 it
 * targets the 70.7%-correct point of a stationary psychometric function.
 * Steps are multiplicative (log domain), so the tracked quantity must be > 0.
 *
 * Optional two-phase step size (Levitt 1971, §IV; common practice in psychoacoustics):
 * a coarse `initialFactor` is used until `initialReversals` reversals have occurred,
 * so the track reaches the threshold region in fewer trials; after that the fine `factor`
 * applies. The coarse-phase reversals are never part of the estimate: `threshold()` drops them first and
 * returns null unless `finalReversals` fine-step reversals exist, which also holds for a run ended early by
 * the trial cap (Astra UX review #3). `createStaircase` refuses a configuration that could never reach that.
 */
export interface StaircaseConfig {
  start: number; factor: number; min: number; max: number; down: number; up: number;
  maxTrials: number; maxReversals: number; finalReversals: number;
  initialFactor?: number; initialReversals?: number;
}
export interface StaircaseState {
  value: number; trials: number; reversals: number[];
  /** For each entry of `reversals`, the index in `history` of the trial whose answer turned the track around. */
  reversalTrials: number[];
  history: { value: number; correct: boolean }[]; done: boolean;
}

export const DEFAULT_2DOWN1UP: Omit<StaircaseConfig, 'start' | 'min' | 'max'> = { factor: Math.SQRT2, down: 2, up: 1, maxTrials: 40, maxReversals: 10, finalReversals: 6 };

/**
 * Visitor settings: ×2 steps until the first 2 reversals (discarded), then ×√2 for 6 more,
 * and the estimate is the geometric mean of those 6 fine-step reversals. Same estimator and the
 * same number of averaged reversals as the earlier 10-reversal ×√2 run, in about 20 % fewer trials.
 * A run stopped by the 40-trial cap before six fine reversals gives no estimate; in simulation
 * (tests/unit/staircase.test.ts) that leaves completion within about 2 % of the single-step run.
 */
export const VISITOR_2DOWN1UP: Omit<StaircaseConfig, 'start' | 'min' | 'max'> = { ...DEFAULT_2DOWN1UP, initialFactor: 2, initialReversals: 2, maxReversals: 8, finalReversals: 6 };

export const PERCEPTION_STAIRCASES = {
  pitch: { ...VISITOR_2DOWN1UP, start: 20, min: 0.25, max: 100 },
  gap: { ...VISITOR_2DOWN1UP, start: 20, min: 0.5, max: 80 },
};

export function createStaircase(cfg: StaircaseConfig): { state: StaircaseState; respond(correct: boolean): StaircaseState; threshold(): number | null } {
  const coarse = cfg.initialFactor !== undefined ? (cfg.initialReversals ?? 0) : 0;
  if (coarse > 0 && cfg.maxReversals - coarse < cfg.finalReversals) throw new RangeError('coarse-step reversals would enter the estimate');
  const state: StaircaseState = { value: cfg.start, trials: 0, reversals: [], reversalTrials: [], history: [], done: false };
  let run = 0, dir: -1 | 0 | 1 = 0;
  return {
    state,
    respond(correct) {
      if (state.done) return state;
      state.history.push({ value: state.value, correct });
      state.trials++;
      let move: -1 | 0 | 1 = 0;
      if (correct) { run = run > 0 ? run + 1 : 1; if (run >= cfg.down) { move = -1; run = 0; } }
      else { run = run < 0 ? run - 1 : -1; if (-run >= cfg.up) { move = 1; run = 0; } }
      if (move !== 0) {
        // A reversal is counted before the step, so the step taken at the last coarse reversal is already fine.
        const isReversal = dir !== 0 && move !== dir;
        const factor = (state.reversals.length + (isReversal ? 1 : 0)) < coarse ? cfg.initialFactor! : cfg.factor;
        // Only an actual change of the presented level counts: a step blocked at a bound is not a reversal (Astra A2).
        const next = Math.min(cfg.max, Math.max(cfg.min, move < 0 ? state.value / factor : state.value * factor));
        if (next !== state.value) {
          if (isReversal) { state.reversals.push(state.value); state.reversalTrials.push(state.history.length - 1); }
          dir = move;
          state.value = next;
        }
      }
      if (state.trials >= cfg.maxTrials || state.reversals.length >= cfg.maxReversals) state.done = true;
      return state;
    },
    /**
     * Geometric mean of the last `finalReversals` fine-step reversals (coarse-phase reversals removed first);
     * null unless all of them exist, so a run stopped by the trial cap never mixes in coarse reversals.
     */
    threshold() {
      const r = state.reversals.slice(coarse).slice(-cfg.finalReversals);
      if (r.length < cfg.finalReversals) return null;
      return geoMean(r);
    },
  };
}

/** How the presented level changed with the latest answer: harder (smaller difference), easier, or unchanged. */
export function lastStep(state: StaircaseState): 'harder' | 'easier' | 'same' {
  const last = state.history[state.history.length - 1];
  if (!last || state.value === last.value) return 'same';
  return state.value < last.value ? 'harder' : 'easier';
}

const geoMean = (r: number[]) => Math.exp(r.reduce((s, v) => s + Math.log(v), 0) / r.length);

/** Share of the run completed, 0…1: whichever limit (reversals or trials) is closer to ending it. */
export function staircaseProgress(cfg: StaircaseConfig, state: StaircaseState): number {
  if (state.done) return 1;
  return Math.min(1, Math.max(state.reversals.length / cfg.maxReversals, state.trials / cfg.maxTrials));
}

/**
 * Provisional running estimate for display while the run is in progress: geometric mean of the
 * fine-step reversals so far (at least 2), otherwise null. Never saved; only `threshold()` is a result.
 */
export function provisionalEstimate(cfg: StaircaseConfig, state: StaircaseState): number | null {
  const coarse = cfg.initialFactor !== undefined ? (cfg.initialReversals ?? 0) : 0;
  const fine = state.reversals.slice(coarse).slice(-cfg.finalReversals);
  return fine.length >= 2 ? geoMean(fine) : null;
}
