/**
 * Transformed up-down staircase (Levitt 1971). With `down` = 2, `up` = 1 it
 * targets the 70.7%-correct point of a stationary psychometric function.
 * Steps are multiplicative (log domain), so the tracked quantity must be > 0.
 */
export interface StaircaseConfig { start: number; factor: number; min: number; max: number; down: number; up: number; maxTrials: number; maxReversals: number; finalReversals: number }
export interface StaircaseState { value: number; trials: number; reversals: number[]; history: { value: number; correct: boolean }[]; done: boolean }

export const DEFAULT_2DOWN1UP: Omit<StaircaseConfig, 'start' | 'min' | 'max'> = { factor: Math.SQRT2, down: 2, up: 1, maxTrials: 40, maxReversals: 10, finalReversals: 6 };

export const PERCEPTION_STAIRCASES = {
  pitch: { ...DEFAULT_2DOWN1UP, start: 20, min: 0.25, max: 100 },
  gap: { ...DEFAULT_2DOWN1UP, start: 20, min: 0.5, max: 80 },
};

export function createStaircase(cfg: StaircaseConfig): { state: StaircaseState; respond(correct: boolean): StaircaseState; threshold(): number | null } {
  const state: StaircaseState = { value: cfg.start, trials: 0, reversals: [], history: [], done: false };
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
        // Only an actual change of the presented level counts: a step blocked at a bound is not a reversal (Astra A2).
        const next = Math.min(cfg.max, Math.max(cfg.min, move < 0 ? state.value / cfg.factor : state.value * cfg.factor));
        if (next !== state.value) {
          if (dir !== 0 && move !== dir) state.reversals.push(state.value);
          dir = move;
          state.value = next;
        }
      }
      if (state.trials >= cfg.maxTrials || state.reversals.length >= cfg.maxReversals) state.done = true;
      return state;
    },
    /** Geometric mean of the last `finalReversals` reversal values; null unless all of them exist (no silent 4- or 5-reversal estimates). */
    threshold() {
      const r = state.reversals.slice(-cfg.finalReversals);
      if (r.length < cfg.finalReversals) return null;
      return Math.exp(r.reduce((s, v) => s + Math.log(v), 0) / r.length);
    },
  };
}
