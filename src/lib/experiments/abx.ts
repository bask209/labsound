import type { ExperimentConfig, ExperimentResult, Trial } from '../../contracts/index.ts';
import { binomialTail, clopperPearson } from './stats.ts';

type State = 'configure' | 'ready' | 'trial' | 'completed' | 'invalid';
type Choice = 'A' | 'B';
type Slot = Choice | 'X';

export interface AbxSession {
  readonly state: State;
  current(): number;
  record(slot: Slot): void;
  answer(a: Choice): void;
  invalidate(reason: string): void;
  result(): ExperimentResult;
  publicView(): { trialIndex: number; n: number; state: State };
  /**
   * Trusted playback route: records the play and returns the engine slot to
   * switch to. X maps to a DUPLICATE slot ('XA' | 'XB') holding a copy of A or B,
   * so every press goes through the same distinct-slot crossfade path (ADR-004).
   * Callers must never render the returned id.
   */
  route(slot: Slot): 'A' | 'B' | 'XA' | 'XB';
}

function cryptoRandom(): number {
  return globalThis.crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
}

export function createAbx(config: ExperimentConfig, rng = cryptoRandom): AbxSession {
  if (!Number.isSafeInteger(config.trials) || config.trials < 1
    || !(config.alpha > 0 && config.alpha < 1)) {
    throw new RangeError('Invalid experiment trial count or significance level');
  }

  // The caller completes setup before creating a ready-to-run session.
  const frozen = structuredClone(config);
  Object.freeze(frozen.range);
  if (frozen.gainDecision) {
    Object.freeze(frozen.gainDecision.gainsDb);
    Object.freeze(frozen.gainDecision.reasonCodes);
    Object.freeze(frozen.gainDecision);
  }
  Object.freeze(frozen);

  const trials = Array.from({ length: frozen.trials }, (_, index): Trial => {
    const draw = rng();
    if (!(draw >= 0 && draw < 1)) throw new RangeError('ABX RNG must return a value in [0, 1)');
    return {
      index, xIs: draw < 0.5 ? 'A' : 'B', answer: null,
      playsA: 0, playsB: 0, playsX: 0, durationMs: 0,
    };
  });

  let state: State = 'ready';
  let index = 0;
  let startedAt = 0;
  let invalidReason: string | undefined;
  let completedAt: string | undefined;

  function activeTrial(): Trial {
    if (state === 'ready') {
      state = 'trial';
      startedAt = performance.now();
    }
    if (state !== 'trial') throw new Error('ABX session has no active trial');
    return trials[index];
  }

  return {
    get state() { return state; },
    current: () => index,
    record(slot) {
      if (slot !== 'A' && slot !== 'B' && slot !== 'X') throw new RangeError('Invalid ABX play slot');
      const trial = activeTrial();
      const counter = `plays${slot}` as const;
      trial[counter]++;
    },
    answer(choice) {
      if (choice !== 'A' && choice !== 'B') throw new RangeError('Invalid ABX choice');
      const trial = activeTrial();
      trial.answer = choice;
      const now = performance.now();
      trial.durationMs = now - startedAt;
      startedAt = now;
      if (++index === frozen.trials) {
        state = 'completed';
        completedAt = new Date().toISOString();
      }
    },
    invalidate(reason) {
      if (state === 'invalid') return;
      invalidReason = reason;
      state = 'invalid';
    },
    result() {
      if (state !== 'completed') {
        return {
          config: frozen,
          status: state === 'invalid' ? 'invalid' : 'incomplete',
          trials: [],
          correct: 0,
          n: index,
          pValue: null,
          ci95: null,
          ...(state === 'invalid' ? { invalidReason } : {}),
        };
      }
      const correct = trials.reduce((sum, trial) => sum + Number(trial.answer === trial.xIs), 0);
      return {
        config: frozen,
        status: 'completed',
        trials: trials.map(trial => ({ ...trial })),
        correct,
        n: index,
        pValue: binomialTail(correct, index),
        ci95: clopperPearson(correct, index),
        completedAt,
      };
    },
    publicView: () => ({ trialIndex: index, n: frozen.trials, state }),
    route(slot) {
      const trial = activeTrial();
      trial[`plays${slot}` as const]++;
      if (slot === 'X') return trial.xIs === 'A' ? 'XA' : 'XB';
      return slot;
    },
  };
}
