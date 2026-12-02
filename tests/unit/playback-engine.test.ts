import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DecodedAudio, PlaybackState } from '../../src/contracts';
import { PlaybackEngine, type PlaybackEvent } from '../../src/lib/playback/engine';

class Context extends EventTarget {
  static latest: Context;
  readonly sampleRate = 48000;
  readonly baseLatency = 0.02;
  destination = { maxChannelCount: 2, channelCount: 2 };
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
    await engine.dispose();
  });

  it('plays stereo on a device that reports fewer channels (mono output, or WebKit reporting 0), but refuses 6 discrete channels there', async () => {
    setupNavigator();
    const engine = await PlaybackEngine.create();
    Context.latest.destination = { maxChannelCount: 0, channelCount: 2 };
    await expect(engine.load('A', source())).resolves.toBeUndefined();
    const six: DecodedAudio = { sourceId: 'six', sampleRate: 48000, channels: 6, frames: 4, bitsPerSample: null, float: Array.from({ length: 6 }, () => new Float32Array(4)) };
    const fresh = await PlaybackEngine.create();
    Context.latest.destination = { maxChannelCount: 2, channelCount: 2 };
    await expect(fresh.load('A', six)).rejects.toMatchObject({ code: 'E_UNSUPPORTED_LAYOUT' });
    Context.latest.destination = { maxChannelCount: 6, channelCount: 2 };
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
});
