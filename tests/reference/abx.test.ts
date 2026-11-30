import { it, expect } from 'vitest';
import type { ExperimentConfig } from '../../src/contracts';
import { createAbx } from '../../src/lib/experiments/abx';
import cases from '../../fixtures/golden/stats.json';
import { closeArray } from './check';

const config: ExperimentConfig = {
  id: 'reference', kind: 'abx', protocolVersion: 'labsound.abx@1', trials: 10, sourceA: 'a', sourceB: 'b',
  range: { start: 0, end: 48000, sampleRate: 48000 }, gainDecision: null, alpha: .05,
  createdAt: '2026-01-01T00:00:00.000Z',
};

it('binomial-5-10 fixed-N reveal against SciPy, per-row tailRelTol/ciAbsTol', () => {
  // A constant draw assigns the same hidden slot each time. Five answers of
  // each kind give five successes for either choice of bit-to-slot convention.
  const s = createAbx(config, () => 0);
  for (let j = 0; j < config.trials; j++) {
    const view = s.publicView();
    expect(Object.keys(view).sort()).toEqual(['n', 'state', 'trialIndex']);
    expect(view.n).toBe(config.trials);
    for (const slot of ['A', 'B', 'X'] as const) s.record(slot);
    s.answer(j % 2 === 0 ? 'A' : 'B');
  }
  const result = s.result();
  expect(s.state).toBe('completed');
  expect(() => s.answer('A')).toThrow();
  expect(result.status).toBe('completed');
  expect(result.trials).toHaveLength(config.trials);
  expect(result.n).toBe(config.trials);
  for (const [j, trial] of result.trials.entries()) {
    expect(['A', 'B']).toContain(trial.xIs);
    expect(trial.answer).toBe(j % 2 === 0 ? 'A' : 'B');
  }
  const f = cases.find(x => x.id === 'binomial-5-10')!;
  expect(result.correct).toBe(f.k);
  expect(result.trials.filter(t => t.xIs === t.answer)).toHaveLength(f.k);
  expect(result.pValue).toBeTypeOf('number');
  closeArray([result.pValue! / f.tail], [1], f.tailRelTol);
  closeArray(result.ci95!, f.ci, f.ciAbsTol);
});

it('binomial-0-10 interrupted protocol has exact null inference', () => {
  const s = createAbx(config, () => .25);
  s.record('X');
  s.invalidate('route-changed');
  expect(s.state).toBe('invalid');
  expect(s.result().pValue).toBeNull();
  expect(s.result().ci95).toBeNull();
});
