import { describe, expect, it } from 'vitest';
// The worklet ships as standalone JavaScript; it is type-checked loosely here.
import { TransportCore } from '../../public/worklets/transport-core.js';

type Report = { type: string; positionFrames?: number; frame?: number; underruns?: number; missedFrames?: number };

function setup(rate = 48000) {
  let clock = 0;
  const reports: { clock: number; message: Report }[] = [];
  const core = new TransportCore(rate, ((message: Report) => { reports.push({ clock, message }); }) as any);
  const load = (slot: string, data: Float32Array, gain = 1) =>
    core.command({ type: 'load', slot, channels: [data], gain });
  const command = (type: string, args?: object) => core.command({ type, ...args });
  const render = (frames: number, missing = 0) => {
    const out = new Float32Array(frames);
    clock += missing;
    core.render([out], clock);
    clock += frames;
    return out;
  };
  return { core, reports, load, command, render };
}

const ones = (length = 5000) => new Float32Array(length).fill(1);

describe('sample-clock transport', () => {
  it('uses the same sample index on either side of every switch', () => {
    const { core, load, command, render } = setup();
    const count = Float32Array.from({ length: 3000 }, (_, i) => i / 4096);
    load('A', count);
    load('B', count.map((x) => -x));
    command('volume', { gain: 1 });
    command('play');
    render(334);
    command('switch', { slot: 'B' });
    const fade = render(240);
    expect(core.position).toBe(574);
    expect(fade[0]).toBe(334 / 4096);
    expect(fade[239]).toBe(-573 / 4096);
    expect(render(1)[0]).toBe(-574 / 4096);
    command('switch', { slot: 'A' });
    expect(render(240)[239]).toBe(814 / 4096);
    expect(core.position).toBe(815);
  });

  it('uses linear amplitude-complementary gains (ADR-004) and symmetric 5 ms endpoints independently of slot pair', () => {
    function ramp(active: boolean, from: string, to: string) {
      const { load, command, render } = setup();
      load(from, ones().fill(active ? 1 : 0));
      load(to, ones().fill(active ? 0 : 1));
      command('volume', { gain: 1 });
      command('play');
      render(500);
      command('switch', { slot: to });
      return render(240);
    }
    const fadeOut = ramp(true, 'A', 'X');
    const fadeIn = ramp(false, 'B', 'A');
    expect([fadeOut[0], fadeOut[239], fadeIn[0], fadeIn[239]]).toEqual([1, 0, 0, 1]);
    for (let i = 0; i < 240; i++) {
      expect(Math.abs(fadeOut[i] + fadeIn[i] - 1)).toBeLessThan(1e-7);
      expect(fadeOut[i]).toBe(fadeIn[239 - i]);
    }
  });

  it('switching between identical buffers equals not switching (ADR-004 null test)', () => {
    const noise = Float32Array.from({ length: 4000 }, (_, i) => Math.sin(i * 12.9898) * 0.5);
    const run = (doSwitch: boolean) => {
      const { load, command, render } = setup();
      load('A', noise); load('X', noise.slice());
      command('volume', { gain: 1 });
      command('play');
      const head = render(700);
      if (doSwitch) command('switch', { slot: 'X' });
      return [...head, ...render(1200)];
    };
    const plain = run(false), switched = run(true);
    for (let i = 0; i < plain.length; i++) expect(Math.abs(plain[i] - switched[i])).toBeLessThan(2 ** -23);
  });

  it('treats loop bounds as inclusive start and exclusive end, including during fades', () => {
    const { core, load, command, render } = setup();
    const saw = Float32Array.from({ length: 2000 }, (_, i) => i / 2048);
    load('A', saw);
    load('B', saw);
    command('volume', { gain: 1 });
    command('play');
    render(307);
    command('loop', { range: { start: 307, end: 311, sampleRate: 48000 } });
    expect([...render(10)]).toEqual([307, 308, 309, 310, 307, 308, 309, 310, 307, 308].map((n) => n / 2048));
    expect(core.position).toBe(309);
    command('switch', { slot: 'B' });
    const crossfade = render(241);
    expect(crossfade[0]).toBe(309 / 2048);
    expect(crossfade[239]).toBe(308 / 2048);
    expect(crossfade[240]).toBe(309 / 2048);
    expect(core.position).toBe(310);
  });

  it('reduces loop boundary clicks without moving the exact wrap frame', () => {
    const { core, load, command, render } = setup();
    const data = ones();
    data.fill(-1, 1360, 1600);
    load('A', data);
    command('volume', { gain: 1 });
    command('play');
    render(300);
    command('loop', { range: { start: 800, end: 1600 }, smooth: true });
    const output = render(802);
    expect([output[0], output[239], output[560], output[799], output[800]])
      .toEqual([0, 1, -1, 0, 0]);
    expect(core.position).toBe(802);
  });

  it('finishes a switch at shared EOF without reporting missing frames', () => {
    const { core, reports, load, command, render } = setup();
    load('A', ones(500));
    load('B', ones(500).fill(0.5));
    command('volume', { gain: 1 });
    command('play');
    render(497);
    command('switch', { slot: 'B' });
    expect([...render(6)]).toEqual([1, 0.75, 0.5, 0, 0, 0]);
    expect(core.position).toBe(500);
    expect(reports.some(({ message }) => message.type === 'underrun')).toBe(false);
  });

  it('ramps play, pause and seek, and stops immediately at frame zero', () => {
    const { core, load, command, render } = setup();
    load('A', ones());
    command('volume', { gain: 1 });
    command('play');
    const start = render(240);
    expect(start[0]).toBe(0);
    expect(start[100]).toBeCloseTo(100 / 239, 7);
    expect(start[239]).toBe(1);
    command('seek', { frame: 2500 });
    const seek = render(480);
    expect(seek[0]).toBe(1);
    expect(seek[100]).toBeCloseTo(139 / 239, 7);
    expect(seek[239]).toBe(0);
    expect(seek[339]).toBeCloseTo(100 / 239, 7);
    expect(seek[478]).toBe(1);
    expect(core.position).toBe(2741);
    command('pause');
    expect(render(240)[239]).toBe(0);
    const paused = core.position;
    expect([...render(30)]).toEqual(new Array(30).fill(0));
    expect(core.position).toBe(paused);
    command('play');
    render(300);
    command('stop');
    expect(render(8).every((sample) => sample === 0)).toBe(true);
    expect(core.position).toBe(0);
  });

  it('queues the latest switch during a fade and rejects missing slots without moving the clock', () => {
    const { core, reports, load, command, render } = setup();
    for (const [slot, value] of [['A', 1], ['B', 0.5], ['X', -1]] as const) load(slot, ones().fill(value));
    command('volume', { gain: 1 });
    command('play');
    render(300);
    command('switch', { slot: 'B' });
    render(100);
    command('switch', { slot: 'A' });
    command('switch', { slot: 'X' });
    command('switch', { slot: 'missing' });
    expect(core.position).toBe(400);
    expect(reports.at(-1)?.message).toMatchObject({ type: 'underrun', frame: 400, underruns: 1 });
    const remaining = render(380);
    expect([remaining[139], remaining[140], remaining[379]]).toEqual([0.5, 0.5, -1]);
    expect(core.position).toBe(780);
  });

  it('applies identical volume, slot gain, and finite normal PCM output', () => {
    const { load, command, render } = setup();
    const source = ones();
    source.set([NaN, Infinity, -Infinity, 2 ** -130, 0.5], 300);
    load('A', source, 10 ** (6 / 20));
    command('play');
    render(300);
    expect([...render(5)]).toEqual([0, 0, 0, 0, Math.fround(0.5 * 10 ** (-12 / 20))]);
    command('volume', { gain: 10 ** (-6 / 20) });
    expect(render(1)[0]).toBe(1);
  });

  it('reports late render quanta and underruns without sending progress over 30 Hz', () => {
    const { reports, load, command, render } = setup();
    load('A', ones(100000));
    load('B', ones(10));
    command('play');
    render(128);
    render(128, 128);
    command('switch', { slot: 'B' });
    render(128);
    expect(reports.map(({ message }) => message)).toEqual([
      { type: 'state', status: 'playing', activeSlot: 'A', positionFrames: 128, revision: 0, rendered: { A: 127 } },
      { type: 'late', frame: 128, underruns: 1, missedFrames: 128 },
      { type: 'underrun', frame: 384, underruns: 2 },
    ]);
    command('switch', { slot: 'A' });
    for (let i = 0; i < 400; i++) render(128);
    const progress = reports.filter(({ message }) => message.type === 'state');
    expect(progress.length).toBeGreaterThan(25);
    for (let i = 1; i < progress.length; i++) expect(progress[i].clock - progress[i - 1].clock).toBeGreaterThanOrEqual(1600);
  });

  it.each(['XA', 'XB'])('reports 500 ms of audible X only after 24000 rendered frames on %s', (slot) => {
    const { core, load, command, render } = setup();
    load('A', ones(100000));
    load(slot, ones(100000));
    command('play');
    render(128);
    expect(core.rendered[slot] ?? 0).toBe(0);
    command('switch', { slot });
    render(23999);
    expect(core.rendered[slot]).toBe(23999);
    render(1);
    expect(core.rendered[slot]).toBe(24000);
  });

  it('counts rendered frames per slot, unmoved by seeks and loop wraps (Astra UX review #2)', () => {
    const { core, load, command, render } = setup();
    load('XA', ones(100000));
    load('A', ones(100000));
    command('switch', { slot: 'XA' });
    command('play');
    render(1000);
    const first = core.rendered.XA;
    expect(first).toBeGreaterThan(990);
    command('seek', { frame: 40000 }); // a forward jump while playing
    render(1000);
    expect(core.position).toBeGreaterThan(40000);
    expect(core.rendered.XA - first).toBeLessThanOrEqual(1000);
    command('loop', { range: { start: 40000, end: 40100 } });
    render(1000);
    expect(core.rendered.XA - first).toBeLessThanOrEqual(2000);
    command('pause');
    render(1000);
    const paused = core.rendered.XA;
    render(1000);
    expect(core.rendered.XA).toBe(paused);
    expect(core.rendered.A ?? 0).toBe(0);
  });
});

it('keeps samples continuous during an ordinary stop and acknowledges only after the ramp', () => {
  const { core, reports, load, command, render } = setup();
  load('A', ones());
  command('volume', { gain: 1 });
  command('play');
  const before = render(600);
  command('stop-ramped', { revision: 2 });
  const start = render(128);
  expect(start[0]).toBe(before[599]);
  expect(start[127]).toBeGreaterThan(0);
  expect(reports.some((r) => r.message.type === 'stopped')).toBe(false);
  const end = render(128);
  expect(Math.abs(start[127] - end[0])).toBeCloseTo(1 / 239, 6);
  expect(end[127]).toBe(0);
  expect(core.position).toBe(0);
  expect(reports.filter((r) => r.message.type === 'stopped')).toHaveLength(1);
  load('A', ones().fill(0.5));
  command('play');
  expect(render(240)[239]).toBe(0.5);
  command('interrupt');
  expect(render(1)[0]).toBe(0);
});
