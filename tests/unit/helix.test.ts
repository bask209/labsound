import { expect, it } from 'vitest';
import { harmonicAngle, mixTime } from '../../src/components/fourier/helixMath';

it('places harmonic n at its analytical phase at the worklet position', () => {
  const n = { n: 3, amp: 0.5, phase: Math.PI / 6 };
  // At 8000 Hz, 10 frames is 1/800 s. A 200 Hz fundamental has made a quarter turn.
  const t = mixTime(10, 8000);
  expect(t).toBe(0.00125);
  const angle = harmonicAngle(n, 200, t);
  expect(angle).toBeCloseTo(5 * Math.PI / 3, 13);
  expect(n.amp * Math.cos(angle)).toBeCloseTo(1 / 4, 13);
  expect(n.amp * Math.sin(angle)).toBeCloseTo(-Math.sqrt(3) / 4, 13);
});

it('returns to the same complex point after one harmonic period', () => {
  const n = { n: 5, amp: 0.25, phase: -Math.PI / 2 };
  const angle = harmonicAngle(n, 220, 1 / 1100);
  expect(angle).toBeCloseTo(3 * Math.PI / 2, 13);
  expect(n.amp * Math.sin(angle)).toBeCloseTo(-0.25, 13);
});

import { editFromDrag, phasorChain, sumAt, wrapPhase } from '../../src/components/fourier/helixMath';
import { createClock } from '../../src/components/fourier/clock';

it('chains phasors tip to tail and the imaginary part of the tip is the signal', () => {
  const partials = [{ n: 1, amp: 1, phase: 0.3 }, { n: 3, amp: 0.4, phase: -1 }];
  for (const t of [0, 0.13, 0.5, 1.7]) {
    const chain = phasorChain(partials, t);
    expect(chain).toHaveLength(3);
    expect(chain.at(-1)!.y).toBeCloseTo(sumAt(partials, t), 12);
  }
});

it('dragging a tip back to where it is drawn reproduces its amplitude and phase', () => {
  const p = { n: 5, amp: 0.7, phase: 1.1 };
  const t = 0.37;
  const [, tip] = phasorChain([p], t);
  const edit = editFromDrag(5, tip.x, tip.y, t, 1.3);
  expect(edit.amp).toBeCloseTo(0.7, 12);
  expect(edit.phase).toBeCloseTo(1.1, 12);
  expect(editFromDrag(1, 3, 0, 0, 1.3).amp).toBe(1.3);
  expect(wrapPhase(3 * Math.PI)).toBeCloseTo(Math.PI, 12);
  expect(wrapPhase(-Math.PI)).toBeCloseTo(Math.PI, 12);
});

it('the visual clock advances in slow motion, clamps gaps and stops when paused', () => {
  let now = 0;
  const frames: FrameRequestCallback[] = [];
  const clock = createClock({ speed: 0.25, now: () => now, raf: (cb) => frames.push(cb), caf: () => {} });
  const seen: number[] = [];
  clock.subscribe(() => seen.push(clock.t));
  expect(clock.running).toBe(false);
  expect(frames).toHaveLength(0);
  clock.play();
  now = 40; frames.shift()!(now);
  expect(clock.t).toBeCloseTo(0.01, 12);
  now = 10_040; frames.shift()!(now); // A stalled frame advances at most 50 ms.
  expect(clock.t).toBeCloseTo(0.01 + 0.05 * 0.25, 12);
  clock.pause();
  expect(frames).toHaveLength(1);
  frames.shift()!(now + 16);
  expect(clock.t).toBeCloseTo(0.0225, 12);
  clock.set(1.5);
  expect(seen.at(-1)).toBe(1.5);
});

it('the visual clock cancels invisible frames and preserves manual pause', () => {
  let now = 0;
  let nextId = 0;
  const frames = new Map<number, FrameRequestCallback>();
  const clock = createClock({
    visible: false, running: true, now: () => now,
    raf: (callback) => { frames.set(++nextId, callback); return nextId; },
    caf: (id) => { frames.delete(id); },
  });
  clock.subscribe(() => {});
  expect(frames.size).toBe(0);
  clock.setVisible(true);
  expect(frames.size).toBe(1);
  clock.setVisible(false);
  expect(frames.size).toBe(0);
  expect(clock.running).toBe(true);
  now = 60_000;
  clock.setVisible(true);
  const [id, frame] = [...frames][0];
  frames.delete(id);
  frame(now + 16);
  expect(clock.t).toBe(0);
  clock.pause();
  clock.setVisible(false);
  clock.setVisible(true);
  expect(frames.size).toBe(0);
});
