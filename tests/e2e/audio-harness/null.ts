import type { DecodedAudio } from '../../../src/contracts';
import { PlaybackEngine } from '../../../src/lib/playback/engine';

const renderRate = 48000;
const captureFrames = 16384;
const pcmScale = 2 ** 23;
const rampFrames = 240;
const loop = { start: 987, end: 3254, sampleRate: renderRate };
const volumeDb = -9;
const volumeGain = 10 ** (volumeDb / 20);

type Scenario = 'unity' | 'volume' | 'switch' | 'loop' | 'resample';

// Nonzero, asymmetric stereo signals make alignment and channel order observable.
function ideal(channel: number, seconds: number): number {
  return channel === 0
    ? 0.23 + 0.11 * Math.sin(2 * Math.PI * seconds * 997) + 0.07 * Math.cos(2 * Math.PI * seconds * 19800)
    : -0.23 + 0.09 * Math.cos(2 * Math.PI * seconds * 733) + 0.05 * Math.sin(2 * Math.PI * seconds * 17291);
}

function source(id: string, sampleRate: number): DecodedAudio {
  const frames = Math.round(0.65 * sampleRate);
  const int = Array.from({ length: 2 }, (_, c) => Int32Array.from({ length: frames }, (_, f) =>
    Math.round(ideal(c, f / sampleRate) * pcmScale * (id === 'B' ? -0.5 : 1))));
  const float = int.map((channel) => Float32Array.from(channel, (value) => value / pcmScale));
  return { sourceId: id, sampleRate, channels: 2, frames, int, float, bitsPerSample: 24 };
}

function residual(samples: Float32Array[], first: number, start: number, end: number, expected: (channel: number, frame: number) => number) {
  let peak = 0;
  let sumSquares = 0;
  for (let c = 0; c < samples.length; c++) {
    for (let frame = start; frame < end; frame++) {
      const delta = samples[c][first + frame] - expected(c, frame);
      if (!Number.isFinite(delta)) throw new Error('Missing render frames');
      peak = Math.max(peak, Math.abs(delta));
      sumSquares += delta * delta;
    }
  }
  const rms = Math.sqrt(sumSquares / ((end - start) * samples.length));
  const dbfs = (amplitude: number) => amplitude === 0 ? null : 20 * Math.log10(amplitude);
  return { frames: end - start, peak, rms, peakDbfs: dbfs(peak), rmsDbfs: dbfs(rms) };
}

async function render(scenario: Scenario, captureModule: string) {
  const context = new AudioContext({ sampleRate: renderRate, latencyHint: 'playback' });
  let engine: PlaybackEngine | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const connect = AudioNode.prototype.connect;
  try {
    if (context.sampleRate !== renderRate) throw new Error(`Bad context rate ${context.sampleRate}`);
    await context.suspend();
    await context.audioWorklet.addModule(captureModule);
    const tap = new AudioWorkletNode(context, 'phase3-capture', {
      channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'discrete', outputChannelCount: [2],
    });
    tap.connect(context.destination);
    engine = await PlaybackEngine.create({ context });
    const a = source('A', scenario === 'resample' ? 44100 : renderRate);
    const b = source('B', renderRate);
    // Redirect only the production transport node's destination connection in
    // this test context. The capture node forwards the same PCM to destination.
    AudioNode.prototype.connect = function (this: AudioNode, destination: AudioNode, output?: number, input?: number) {
      const target = this.context === context && this instanceof AudioWorkletNode && destination === context.destination
        ? tap : destination;
      return Reflect.apply(connect, this, [target, output ?? 0, input ?? 0]);
    } as typeof connect;
    try {
      await engine.load('A', a);
      if (scenario === 'switch') await engine.load('B', b);
    } finally {
      AudioNode.prototype.connect = connect;
    }
    if (scenario === 'loop') {
      engine.setLoop(loop);
      engine.seek(loop.start);
    }
    engine.setVolumeDb(0);
    const captured = [new Float32Array(captureFrames), new Float32Array(captureFrames)];
    let write = 0;
    let changed = false;
    let underruns = 0;
    const playback = engine;
    engine.onState((state) => { underruns = state.underruns; });
    const data = new Promise<void>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`Only captured ${write} frames, context ${context.state}`)), 5000);
      tap.port.onmessage = ({ data: chunk }: MessageEvent<Float32Array[]>) => {
        if (write === captureFrames) return;
        for (let c = 0; c < captured.length; c++) captured[c].set(chunk[c], write);
        write += chunk[0].length;
        if (!changed && write >= 4096 && captured[0].some((value) => value !== 0)) {
          if (scenario === 'volume') playback.setVolumeDb(volumeDb);
          if (scenario === 'switch') playback.switchTo('B');
          changed = true;
        }
        if (write === captureFrames) resolve();
      };
    });
    await Promise.all([engine.play(), data]);
    const first = captured[0].findIndex((sample) => sample !== 0) - 1;
    if (first < 0 || captured[0].length - first < 12288) throw new Error(`Missing start at render frame ${first}`);
    const expectedA = (c: number, frame: number) => a.float[c][frame];
    const start = 512;
    const end = 12288;
    let boundary: number | undefined;
    let expected = expectedA;
    if (scenario === 'volume' || scenario === 'switch') {
      const firstChanged = captured[0].subarray(first + start, first + end)
        .findIndex((value, i) => Math.abs(value - expectedA(0, start + i)) > 1e-6);
      if (firstChanged < 256 || firstChanged >= end - start - rampFrames) throw new Error('No measurable transition');
      boundary = start + firstChanged - Number(scenario === 'switch');
      const frameOfChange = boundary;
      expected = (c, frame) => {
        const input = expectedA(c, frame);
        if (scenario === 'volume') return frame < frameOfChange ? input : input * volumeGain;
        const weight = Math.min(1, Math.max(0, (frame - frameOfChange) / (rampFrames - 1)));
        return input * (1 - weight) + b.float[c][frame] * weight;
      };
    } else if (scenario === 'loop') {
      boundary = loop.end - loop.start;
      expected = (c, f) => expectedA(c, loop.start + f % (loop.end - loop.start));
    } else if (scenario === 'resample') {
      expected = (c, frame) => ideal(c, frame / renderRate);
    }
    return { scenario, inputRate: a.sampleRate, renderRate, underruns, boundary, ...residual(captured, first, start, end, expected) };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    await engine?.dispose();
    await context.close();
  }
}

export async function runNullTests(captureSource: string) {
  const captureModule = URL.createObjectURL(new Blob([captureSource], { type: 'text/javascript' }));
  try {
    const results = [];
    for (const scenario of ['unity', 'volume', 'switch', 'loop', 'resample'] as const) {
      results.push(await render(scenario, captureModule));
    }
    return results;
  } finally {
    URL.revokeObjectURL(captureModule);
  }
}
