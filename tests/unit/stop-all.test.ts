import { afterEach, describe, expect, it, vi } from 'vitest';

/** Astra 6.3 audit H8: Stop All must reach every sound, including overlapping starts that share an id. */

class FakeParam {
  value = 0;
  setValueAtTime() { return this; }
  linearRampToValueAtTime() { return this; }
  cancelScheduledValues() { return this; }
  setTargetAtTime() { return this; }
}
class FakeNode { gain = new FakeParam(); connect(n: unknown) { return n; } disconnect() {} }
const sources: FakeSource[] = [];
class FakeSource extends FakeNode {
  buffer: unknown = null; loop = false; started = false; stopped = false; onended: (() => void) | null = null;
  start() { this.started = true; }
  stop() { this.stopped = true; }
}
let releaseContext: () => void = () => {};
class FakeContext {
  state = 'running'; currentTime = 0; destination = new FakeNode(); sampleRate = 48000;
  addEventListener() {}
  async resume() {}
  createGain() { return new FakeNode(); }
  createBufferSource() { const s = new FakeSource(); sources.push(s); return s; }
  createBuffer(_c: number, n: number) { const d = new Float32Array(n); return { getChannelData: () => d }; }
}

async function load() {
  vi.resetModules();
  sources.length = 0;
  const gate = new Promise<void>((r) => { releaseContext = r; });
  // The constructor is synchronous; delay resume() so starts stay pending like a cold AudioContext.
  class SlowContext extends FakeContext { state = 'suspended'; async resume() { await gate; this.state = 'running'; } }
  vi.stubGlobal('window', Object.assign(new EventTarget(), { AudioContext: SlowContext }));
  vi.stubGlobal('document', { addEventListener() {} });
  vi.stubGlobal('AudioContext', SlowContext);
  const audio = await import('../../src/lib/state/audio');
  const synth = await import('../../src/lib/state/synth');
  return { audio, synth };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('Stop All (H8)', () => {
  it('stops every overlapping sound that shares an id', async () => {
    const { audio, synth } = await load();
    const a = synth.playLoop('perception-mask', new Float32Array(16), 48000);
    const b = synth.playLoop('perception-mask', new Float32Array(16), 48000);
    releaseContext();
    await Promise.all([a, b]);
    expect(sources.filter((s) => s.started)).toHaveLength(2);
    expect(audio.activeCount()).toBe(2);
    audio.stopAll();
    expect(audio.activeCount()).toBe(0);
    expect(sources.every((s) => s.stopped)).toBe(true);
  });

  it('a start still waiting for the AudioContext does not sound after Stop All', async () => {
    const { audio, synth } = await load();
    const pending = synth.playLoop('sound-pad', new Float32Array(16), 48000) as Promise<{ onstop?: () => void }>;
    audio.stopAll();
    releaseContext();
    const handle = await pending;
    const stopped = new Promise<void>((r) => { handle.onstop = r; });
    await stopped;
    expect(sources.some((s) => s.started)).toBe(false);
    expect(audio.activeCount()).toBe(0);
  });

  it('a finished sound removes only its own entry, not a newer one with the same id', async () => {
    const { audio, synth } = await load();
    releaseContext();
    const first = synth.playOnce('trial', new Float32Array(16), 48000, -20);
    await vi.waitFor(() => expect(sources).toHaveLength(1));
    const second = synth.playOnce('trial', new Float32Array(16), 48000, -20);
    await vi.waitFor(() => expect(sources).toHaveLength(2));
    sources[0].onended?.();
    await first;
    expect(audio.activeCount()).toBe(1);
    audio.stopAll();
    expect(sources[1].stopped).toBe(true);
    sources[1].onended?.();
    await second;
    expect(audio.activeCount()).toBe(0);
  });

  it('playOnce reports a stopped sound as stopped, and a finished one as completed (N4)', async () => {
    const { audio, synth } = await load();
    releaseContext();
    const first = synth.playOnce('stim', new Float32Array(16), 48000, -20);
    await vi.waitFor(() => expect(sources).toHaveLength(1));
    sources[0].onended?.();
    expect(await first).toBe('completed');
    const second = synth.playOnce('stim', new Float32Array(16), 48000, -20);
    await vi.waitFor(() => expect(sources).toHaveLength(2));
    audio.stopAll();
    sources[1].onended?.();
    expect(await second).toBe('stopped');
    const pending = synth.playOnce('stim', new Float32Array(16), 48000, -20);
    audio.stopAll();
    expect(await pending).toBe('stopped');
  });

  it('rejects a muted presentation even after unmuting, then credits a clean replay', async () => {
    const { audio, synth } = await load();
    const play = () => synth.playOnce('trial', new Float32Array(16), 48000, -20);
    audio.setVolumePreference(audio.MUTED_VOLUME_DB);
    const initiallyMuted = play();
    audio.setVolumePreference(-18);
    releaseContext();
    await vi.waitFor(() => expect(sources).toHaveLength(1));
    sources[0].onended?.();
    expect(await initiallyMuted).toBe('muted');

    const mutedMidway = play();
    await vi.waitFor(() => expect(sources).toHaveLength(2));
    audio.setVolumePreference(audio.MUTED_VOLUME_DB);
    audio.setVolumePreference(-18);
    sources[1].onended?.();
    expect(await mutedMidway).toBe('muted');

    const clean = play();
    await vi.waitFor(() => expect(sources).toHaveLength(3));
    sources[2].onended?.();
    expect(await clean).toBe('completed');
  });

  it('keeps the previous volume when reloading while muted', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
    const { audio } = await load();
    audio.setVolumePreference(-32);
    audio.setVolumePreference(audio.MUTED_VOLUME_DB);
    expect(store.get('labsound.volumeDb')).toBe(String(audio.MUTED_VOLUME_DB));

    const reloaded = (await load()).audio;
    expect(reloaded.volumePreference()).toEqual({ db: -32, muted: true });
    reloaded.setVolumePreference(reloaded.volumePreference().db);
    expect(reloaded.volumePreference()).toEqual({ db: -32, muted: false });
    expect(store.get('labsound.volumeDb')).toBe('-32');
  });

  it('synthesized sounds follow a lowered starting-volume preference, never boosted above calibration (N3)', async () => {
    const store = new Map<string, string>([['labsound.volumeDb', '-38']]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null });
    const { audio } = await load();
    releaseContext();
    const ctx = await audio.getAudioContext();
    const bus = audio.synthOutput(ctx) as unknown as FakeNode;
    expect(bus.gain.value).toBeCloseTo(0.1, 6); // −38 vs the −18 default: 20 dB lower
    expect(audio.synthOutput(ctx)).toBe(bus);
    vi.resetModules();
    store.set('labsound.volumeDb', '-6');
    const again = await load();
    releaseContext();
    const c2 = await again.audio.getAudioContext();
    expect((again.audio.synthOutput(c2) as unknown as FakeNode).gain.value).toBe(1);
  });
});
