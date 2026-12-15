import { describe, expect, it } from 'vitest';
import type { ExperimentConfig } from '../../src/contracts';
import { createAbx } from '../../src/lib/experiments/abx';

const config: ExperimentConfig = {
  id: 'gate', kind: 'abx', protocolVersion: 'labsound.abx@1', trials: 4, sourceA: 'a', sourceB: 'b',
  range: { start: 0, end: 48000, sampleRate: 48000 }, gainDecision: null, alpha: 0.05, createdAt: '2026-01-01T00:00:00.000Z',
};

describe('ABX routing and play-request accounting', () => {
  it('reading the hidden X alias never records a play', () => {
    const s = createAbx(config, () => 0.7);
    const alias = s.xAlias();
    for (let i = 0; i < 50; i++) expect(s.xAlias()).toBe(alias);
    expect(['XA', 'XB']).toContain(alias);
    expect(s.route('X')).toBe(alias); // one explicit play request …
    s.answer('A');
    const r = s.exportState().trials[0];
    expect(r.playsX).toBe(1); // … is counted exactly once
    expect(r.playsA + r.playsB).toBe(0);
  });
});
