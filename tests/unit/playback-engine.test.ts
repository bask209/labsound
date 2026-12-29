import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DecodedAudio, PlaybackState } from '../../src/contracts';
import { TransportCore } from '../../public/worklets/transport-core.js';
import { PlaybackEngine, type PlaybackEvent } from '../../src/lib/playback/engine';

class Context extends EventTarget {
  static latest: Context;
  readonly sampleRate = 48000;
  readonly baseLatency = 0.02;
  destination = { maxChannelCount: 2, channelCount: 2, channelInterpretation: 'speakers' };
  readonly audioWorklet = { addModule: vi.fn(async (_path: string) => {}) };
  state = 'running';
  sinkId = '';
  resume = vi.fn(async () => { this.state = 'running'; });
  close = vi.fn(async () => { this.state = 'closed'; });

  constructor(readonly options: AudioContextOptions) {
    super();
    Context.latest = this;
  }

  async setSinkId(id: string) { this.sinkId = id; }
}

class Worklet {
  static latest: Worklet | undefined;
  readonly commands: Record<string, unknown>[] = [];
  readonly transferred: ArrayBuffer[] = [];
  readonly port = {
    postMessage: (message: Record<string, unknown>, transfer: ArrayBuffer[] = []) => {
      this.commands.push(structuredClone(message, { transfer }));
      this.transferred.push(...transfer);
    },
    onmessage: null as ((event: { data: object }) => void) | null,
    close: vi.fn(),
  };
  readonly connect = vi.fn();
  readonly disconnect = vi.fn();

  constructor(_context: Context, readonly name: string, readonly options: AudioWorkletNodeOptions) {
    Worklet.latest = this;
  }
}

function setupNavigator() {
  const devices = new EventTarget();
  const document = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('AudioContext', Context);
  vi.stubGlobal('AudioWorkletNode', Worklet);
  vi.stubGlobal('navigator', { mediaDevices: devices });
  vi.stubGlobal('document', document);
  return { devices, document };
}

function source(sampleRate = 48000): DecodedAudio {
  return {
    sourceId: 'source', sampleRate, channels: 2, frames: 4, bitsPerSample: null,
    float: [Float32Array.of(0.125, 0.125, 0.125, 0.125), Float32Array.of(0.125, 0.125, 0.125, 0.125)],
  };
}

afterEach(() => {
  Worklet.latest = undefined;
  vi.unstubAllGlobals();
});

describe('PlaybackEngine browser boundary', () => {
  it('requires a prior gesture when browser activation evidence is available', async () => {
    setupNavigator();
    const priorContext = Context.latest;
    vi.stubGlobal('navigator', { userActivation: { hasBeenActive: false } });
    await expect(PlaybackEngine.create()).rejects.toMatchObject({ code: 'E_NO_AUDIO_CONTEXT' });
    expect(Context.latest).toBe(priorContext);
  });

  it('creates a single silent context and transfers one copy while preserving the source', async () => {
    setupNavigator();
    const engine = await PlaybackEngine.create({ sinkId: 'browser-route' });
    expect(Context.latest.options).toEqual({ latencyHint: 'playback' });
    expect(Context.latest.audioWorklet.addModule).toHaveBeenCalledExactlyOnceWith('/worklets/transport-processor.js');
    expect(Worklet.latest).toBeUndefined();
    const audio = source();
    await engine.load('A', audio);
    await engine.load('B', audio, -3);
    const worklet = Worklet.latest!;
    expect(worklet.name).toBe('labsound-transport');
    expect(worklet.options).toMatchObject({ outputChannelCount: [2] });
    expect(worklet.commands.map(({ type }) => type)).toEqual(['volume', 'load', 'load']);
    expect(worklet.commands[2]).toMatchObject({ slot: 'B', gain: 10 ** (-3 / 20), channels: audio.float });
    expect(worklet.transferred.every((buffer) => buffer.byteLength === 0)).toBe(true);
    expect(audio.float[0].byteLength).toBe(16);
    expect(engine.diagnostics()).toMatchObject({
      requestedRate: { value: null, evidence: 'unavailable' },
      contextRate: { value: 48000, evidence: 'reported' },
      baseLatency: { value: 0.02, evidence: 'reported' },
      outputLatency: { value: null, evidence: 'unavailable' },
      sinkSelectionSupported: true, sinkId: { value: 'browser-route', evidence: 'reported' },
      bitPerfect: { value: null, evidence: 'unavailable' },
      appProcessing: [{ kind: 'gain', params: { slot: 'B', gainDb: -3 } }],
    });
    await engine.dispose();
    expect(Context.latest.close).toHaveBeenCalledOnce();
    expect(worklet.port.close).toHaveBeenCalledOnce();
  });

  it('notifies listeners about route changes, interruptions, hidden pages and renderer underruns', async () => {
    const { devices, document } = setupNavigator();
    const engine = await PlaybackEngine.create();
    const events: (PlaybackEvent | undefined)[] = [];
    const states: PlaybackState[] = [];
    const unsubscribe = engine.onState((state, event) => { states.push(state); events.push(event); });
    await engine.load('A', source());
    await engine.play();
    Worklet.latest!.port.onmessage!({ data: { type: 'underrun', frame: 2, underruns: 1 } });
    expect(states.at(-1)?.underruns).toBe(1);
    Context.latest.state = 'interrupted';
    Context.latest.dispatchEvent(new Event('statechange'));
    expect(events.at(-1)).toEqual({ type: 'interrupted' });
    expect(states.at(-1)?.status).toBe('paused');
    document.hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(events.at(-1)).toEqual({ type: 'visibility-hidden' });
    devices.dispatchEvent(new Event('devicechange'));
    expect(events.at(-1)).toEqual({ type: 'route-change', source: 'devicechange' });
    expect(engine.diagnostics()).toMatchObject({ routeChanges: 1, underruns: { value: 1, evidence: 'measured' } });
    const commands = Worklet.latest!.commands.length;
    await engine.play();
    expect(Worklet.latest!.commands).toHaveLength(commands);
    unsubscribe();
    await engine.dispose();
    devices.dispatchEvent(new Event('devicechange'));
    expect(engine.diagnostics().routeChanges).toBe(1);
  });

  it('publishes X for either blinded slot while the worklet still switches to the private slot', async () => {
    setupNavigator();
    const engine = await PlaybackEngine.create();
    const observed: (string | null)[] = [];
    engine.onState((state) => observed.push(state.activeSlot));
    await engine.load('XA', source(), -3);
    await engine.load('XB', source(), -4);
    await engine.load('A', source());
    await engine.load('B', source());
    const worklet = Worklet.latest!;
    for (const slot of ['A', 'XA', 'B', 'XB']) {
      engine.switchTo(slot);
      const command = worklet.commands.at(-1)!;
      expect(command).toMatchObject({ type: 'switch', slot });
      worklet.port.onmessage!({ data: {
        type: 'state', status: 'playing', activeSlot: slot, positionFrames: 1, revision: command.revision,
      } });
    }
    engine.onState((state) => observed.push(state.activeSlot));
    expect(observed).toEqual([null, 'X', 'X', 'X', 'X', 'A', 'X', 'B', 'X', 'X']);
    expect(engine.diagnostics().appProcessing.map(({ params }) => params.slot)).toEqual(['X', 'X']);
    // Rendered-frame counters: both private X slots are published together as X, and stale revisions still count.
    let rendered: Record<string, number> | undefined;
    engine.onState((state) => { rendered = state.renderedFrames; });
    worklet.port.onmessage!({ data: {
      type: 'state', status: 'playing', activeSlot: 'XB', positionFrames: 1, revision: -1, rendered: { XA: 10, XB: 5, A: 3 },
    } });
    engine.setVolumeDb(-20);
    expect(rendered).toEqual({ X: 15, A: 3 });
    await engine.dispose();
  });

  it('plays stereo on a device that reports fewer channels (mono output, or WebKit reporting 0), but refuses 6 discrete channels there', async () => {
    setupNavigator();
    const engine = await PlaybackEngine.create();
    Context.latest.destination.maxChannelCount = 0;
    await expect(engine.load('A', source())).resolves.toBeUndefined();
    const six: DecodedAudio = { sourceId: 'six', sampleRate: 48000, channels: 6, frames: 4, bitsPerSample: null, float: Array.from({ length: 6 }, () => new Float32Array(4)) };
    const fresh = await PlaybackEngine.create();
    Context.latest.destination.maxChannelCount = 2;
    await expect(fresh.load('A', six)).rejects.toMatchObject({ code: 'E_UNSUPPORTED_LAYOUT' });
    Context.latest.destination.maxChannelCount = 6;
    await expect(fresh.load('A', six)).resolves.toBeUndefined();
  });

  it('cancels a pending resume when stopped', async () => {
    setupNavigator();
    const engine = await PlaybackEngine.create();
    await engine.load('A', source());
    Context.latest.state = 'suspended';
    const pending = engine.play();
    engine.setVolumeDb(-7);
    engine.stop();
    await pending;
    expect(Worklet.latest!.commands.map(({ type }) => type)).toEqual(['volume', 'load', 'volume', 'stop']);
    await engine.dispose();
  });

  it('releases scoped worklet PCM and permits a new output layout', async () => {
    setupNavigator();
    const context = new Context({});
    const engine = await PlaybackEngine.create({ context: context as unknown as AudioContext });
    const admit = vi.fn();
    const first = PlaybackEngine.scopeSource(source(), admit);
    await engine.load('A', first.audio);
    expect(admit).toHaveBeenCalledExactlyOnceWith(32);
    const old = Worklet.latest!;
    await engine.play();
    const released = vi.fn();
    const unsubscribe = PlaybackEngine.onSharedPcmRelease(released);
    expect(first.release()).toBe(true);
    expect(first.release()).toBe(false);
    expect(old.commands.slice(-3)).toMatchObject([
      { type: 'stop' }, { type: 'loop', range: null }, { type: 'load', slot: 'A', channels: [new Float32Array(0)] },
    ]);
    expect(PlaybackEngine.sharedPcmBytes()).toBe(32);
    expect(released).not.toHaveBeenCalled();
    await expect(engine.load('A', first.audio)).rejects.toMatchObject({ code: 'E_CANCELLED' });

    const stereo = source();
    await engine.load('A', { ...stereo, channels: 1, float: stereo.float.slice(0, 1) });
    const current = Worklet.latest!;
    expect(current).not.toBe(old);
    expect(current.options.outputChannelCount).toEqual([1]);
    await engine.play();
    const listener = vi.fn();
    engine.onState(listener);
    expect(PlaybackEngine.sharedPcmBytes()).toBe(48);
    old.port.onmessage!({ data: { type: 'state', status: 'paused', revision: old.commands.at(-1)!.revision } });
    expect(old.disconnect).toHaveBeenCalledOnce();
    expect(old.port.close).toHaveBeenCalledOnce();
    expect(PlaybackEngine.sharedPcmBytes()).toBe(16);
    expect(released).toHaveBeenCalledOnce();
    unsubscribe();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'playing' }));
    await engine.dispose();
    expect(PlaybackEngine.sharedPcmBytes()).toBe(0);
  });

  it('cancels a queued scoped load and leaves a newer slot owner alone', async () => {
    setupNavigator();
    const engine = await PlaybackEngine.create();
    const queued = PlaybackEngine.scopeSource(source(), vi.fn());
    const pending = engine.load('A', queued.audio);
    expect(queued.release()).toBe(false);
    await expect(pending).rejects.toMatchObject({ code: 'E_CANCELLED' });
    expect(Worklet.latest).toBeUndefined();

    const first = PlaybackEngine.scopeSource(source(), vi.fn());
    await engine.load('A', first.audio);
    await engine.load('A', source());
    await engine.play();
    expect(first.release()).toBe(false);
    expect(Worklet.latest!.commands.at(-1)?.type).toBe('play');
    await engine.dispose();
  });

  it('restores speaker routing when releasing a discrete multichannel source', async () => {
    setupNavigator();
    const engine = await PlaybackEngine.create();
    Context.latest.destination.maxChannelCount = 6;
    const surround = PlaybackEngine.scopeSource({
      ...source(), channels: 6, float: Array.from({ length: 6 }, () => new Float32Array(4)),
    }, vi.fn());
    await engine.load('A', surround.audio);
    expect(Context.latest.destination).toMatchObject({ channelCount: 6, channelInterpretation: 'discrete' });
    await engine.play();
    expect(surround.release()).toBe(true);
    const stereo = source();
    await engine.load('A', { ...stereo, channels: 1, float: stereo.float.slice(0, 1) });
    expect(Worklet.latest!.options.outputChannelCount).toEqual([1]);
    expect(Context.latest.destination).toMatchObject({ channelCount: 2, channelInterpretation: 'speakers' });
    await engine.dispose();
  });
});

describe('output peak protection (Astra 6.3 audit N2)', () => {
  it('lowers the output for a float slot above full scale, equally for all slots, and restores it after release', async () => {
    setupNavigator();
    const engine = await PlaybackEngine.create();
    const quiet = source();
    const hot: DecodedAudio = { ...source(), float: [Float32Array.of(16, -16, 16, -16), Float32Array.of(16, -16, 16, -16)] };
    await engine.load('A', quiet);
    const worklet = Worklet.latest!;
    const volumes = () => worklet.commands.filter(({ type }) => type === 'volume').map(({ gain }) => gain as number);
    expect(volumes().at(-1)).toBeCloseTo(10 ** (-18 / 20));
    await engine.load('B', hot, -3);
    // 16 × −3 dB × −18 dB ≈ +3 dBFS: the output gain must bring the loudest slot to full scale.
    expect(16 * 10 ** (-3 / 20) * volumes().at(-1)!).toBeCloseTo(1, 6);
    expect((engine as any).state.protectionDb).toBeCloseTo(20 * Math.log10(1 / (16 * 10 ** (-3 / 20) * 10 ** (-18 / 20))), 6);
    engine.setVolumeDb(-40);
    expect(16 * 10 ** (-3 / 20) * volumes().at(-1)!).toBeLessThanOrEqual(1);
    expect((engine as any).state.protectionDb).toBe(0);
    await engine.dispose();
  });
});

it('shares mute with the lazy engine without storage, silences hot PCM and ramps back to the saved level', async () => {
  setupNavigator();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { AudioContext: Context }));
  vi.stubGlobal('localStorage', {
    getItem: () => { throw new Error('Storage blocked'); },
    setItem: () => { throw new Error('Storage blocked'); },
  });
  const { setVolumePreference, MUTED_VOLUME_DB } = await import('../../src/lib/state/audio');
  const { getEngine, MUTED_PLAYBACK_DB } = await import('../../src/lib/state/session');
  setVolumePreference(-30);
  setVolumePreference(MUTED_VOLUME_DB);
  const engine = await getEngine();
  expect(engine.volumeDb).toBe(MUTED_PLAYBACK_DB);
  const channel = new Float32Array(1200).fill(1_000_000);
  await engine.load('A', { ...source(), frames: channel.length, float: [channel, channel] }, 6);
  await engine.play();
  const { commands } = Worklet.latest!;
  expect(commands.find(({ type }) => type === 'volume')?.gain).toBe(0);
  const core = new TransportCore(48000);
  commands.splice(0).forEach((command) => core.command(command));
  const output = new Float32Array(300);
  core.render([output], 0);
  expect(output.every((sample) => sample === 0)).toBe(true);
  expect(core.rendered).toEqual({});

  setVolumePreference(-30);
  expect(engine.volumeDb).toBe(-30);
  commands.forEach((command) => core.command(command));
  core.render([output], 300);
  expect(output[0]).toBe(0);
  expect(output[120]).toBeCloseTo(0.5, 2);
  expect(output.at(-1)).toBeCloseTo(1);
  await engine.dispose();
});

it('waits for the ramp acknowledgement before replacing a game slot', async () => {
  setupNavigator();
  const engine = await PlaybackEngine.create();
  await engine.load('S1', source());
  await engine.play();
  const worklet = Worklet.latest!;
  const stopped = engine.stopRamped();
  const command = worklet.commands.at(-1)!;
  expect(command.type).toBe('stop-ramped');
  const replacement = engine.load('S1', source());
  await Promise.resolve();
  expect(worklet.commands.at(-1)).toBe(command);
  worklet.port.onmessage!({ data: { type: 'stopped', revision: command.revision } });
  await stopped;
  await replacement;
  expect(worklet.commands.at(-1)).toMatchObject({ type: 'load', slot: 'S1' });
  await engine.dispose();
});

it('gives up on the ramp when the output never acknowledges it', async () => {
  setupNavigator();
  const engine = await PlaybackEngine.create();
  await engine.load('S1', source());
  await engine.play();
  await engine.stopRamped();
  expect(Worklet.latest!.commands.at(-1)!.type).toBe('stop');
  await engine.dispose();
});

it('does not start a resumed context after the caller loses ownership', async () => {
  setupNavigator();
  const engine = await PlaybackEngine.create();
  await engine.load('clip-1-A', source());
  Context.latest.state = 'suspended';
  let owns = true;
  const pending = engine.play(() => owns);
  owns = false;
  await pending;
  expect(Worklet.latest!.commands.some(({ type }) => type === 'play')).toBe(false);
  await engine.dispose();
});
