import { h, render } from 'preact';
import ClipPlayer from '../../../src/components/ClipPlayer';
import SpectroView, { DEFAULT_SPECTRO } from '../../../src/components/spectro/SpectroView';
import { decodeLocalFile, type FileAudio } from '../../../src/lib/audio/decode';
import { capabilities, encodeVariant } from '../../../src/lib/encode';
import { loadManifest, loadVariant } from '../../../src/lib/state/library';
import { getEngine } from '../../../src/lib/state/session';
import { AnalysisClient } from '../../../src/lib/worker-client';

const stftConfig = { fftSize: 4096, hopSize: 256, window: 'hann', scaling: 'amplitude', center: true, dbFloor: -200 } as const;
let audio: FileAudio;
let largeFile: File;
let longSignal: Float32Array;
let encodeOpus: boolean;
let opusReason: string | undefined;
let renderedFrames = 0;
let sliderEvents = 0;
const seekValues: number[] = [];
const seekTimes: number[] = [];

function wavFixture(input: Float32Array[], rate: number): File {
  const frames = 90 * rate;
  const payloadBytes = frames * 4;
  const bytes = new ArrayBuffer(44 + payloadBytes);
  const view = new DataView(bytes);
  const fourcc = (offset: number, value: string) => {
    for (let i = 0; i < 4; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  fourcc(0, 'RIFF'); view.setUint32(4, bytes.byteLength - 8, true);
  fourcc(8, 'WAVE'); fourcc(12, 'fmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 2, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 4, true);
  view.setUint16(32, 4, true); view.setUint16(34, 16, true);
  fourcc(36, 'data'); view.setUint32(40, payloadBytes, true);
  for (let i = 0; i < frames; i++) {
    const index = i % input[0].length;
    view.setInt16(44 + i * 4, Math.round(input[0][index] * 16383), true);
    view.setInt16(46 + i * 4, Math.round(input[1][index] * 16383), true);
  }
  return new File([bytes], 'stress-fixture.wav', { type: 'audio/wav' });
}

export async function prepare() {
  const { clips } = await loadManifest();
  const clip = clips.find((entry) => entry.id === 'piano-nocturne')!;
  audio = await loadVariant(clip, clip.variants.find((variant) => variant.id === 'flac')!);
  const opus = (await capabilities()).find((entry) => entry.codec === 'opus')!;
  encodeOpus = opus.supported;
  opusReason = opus.reason;
  largeFile = wavFixture(audio.float, audio.sampleRate);
  longSignal = new Float32Array(32 * audio.sampleRate);
  for (let offset = 0; offset < longSignal.length; offset += audio.frames) {
    longSignal.set(audio.float[0].subarray(0, longSignal.length - offset), offset);
  }
  // Both Three.js backends submit through the same renderer method.
  const { WebGPURenderer } = await import('three/webgpu');
  const renderFrame = WebGPURenderer.prototype.render;
  WebGPURenderer.prototype.render = function (scene, camera) {
    renderFrame.call(this, scene, camera);
    if (this.domElement instanceof HTMLCanvasElement && this.domElement.closest('.spectro__3d')) renderedFrames++;
  };
  const slider = document.querySelector<HTMLInputElement>('#volume')!;
  slider.oninput = () => {
    sliderEvents++;
    window.dispatchEvent(new CustomEvent('labsound:volume', { detail: slider.valueAsNumber }));
  };
  render(h(ClipPlayer, { locale: 'en', audio, label: clip.id }), document.querySelector('#player')!);
  const seek = document.querySelector<HTMLInputElement>('.clip-player__seek')!;
  seek.addEventListener('change', () => { seekValues.push(seek.valueAsNumber); seekTimes.push(performance.now()); }, { capture: true });
  render(h(SpectroView, {
    locale: 'en', signal: audio.float[0], sampleRate: audio.sampleRate, settings: DEFAULT_SPECTRO,
  }), document.querySelector('#view')!);
}

export async function runLoad() {
  // The seek reaches the reported position a few reports after the input's change event; on loaded CI
  // runners reports arrive up to ~0.8 s apart behind ~0.5 s main-thread tasks, so allow 3 s.
  const seekedBetween = (from: number, to: number) => seekTimes.some((t) => t >= from - 3000 && t <= to);
  const engine = await getEngine();
  const initialDraws = renderedFrames;
  const initialSliderEvents = sliderEvents;
  const initialSeeks = seekValues.length;
  const times: Record<string, { start: number; finish: number }> = {};
  const positions: { at: number; frame: number }[] = [];
  let underruns = 0;
  let errorCode: string | undefined;
  // Every reported position, playing or not: on a loaded runner the seek can be handled after the clip has ended.
  const anyPositions: { at: number; frame: number }[] = [];
  const off = engine.onState((state, event) => {
    anyPositions.push({ at: performance.now(), frame: state.positionFrames });
    if (state.status === 'playing') positions.push({ at: performance.now(), frame: state.positionFrames });
    underruns = state.underruns;
    if (event?.type === 'error') errorCode = event.code;
  });
  const longTasks: number[] = [];
  const observer = PerformanceObserver.supportedEntryTypes.includes('longtask')
    ? new PerformanceObserver((list) => longTasks.push(...list.getEntries().map((entry) => entry.duration))) : null;
  observer?.observe({ entryTypes: ['longtask'] });
  const clients = [new AnalysisClient(), new AnalysisClient(), new AnalysisClient()];
  const [model, spectra, importer] = clients;
  const start = performance.now();
  const measure = async <T>(id: string, work: () => Promise<T>) => {
    const began = performance.now();
    const result = await work();
    times[id] = { start: began - start, finish: performance.now() - start };
    return result;
  };
  try {
    const [encoded, provenance, spectrum, imported] = await Promise.all([
      measure('encode', async () => {
        const input = { channels: audio.float, sampleRate: audio.sampleRate };
        // Run the two production encoder jobs in succession so at most four
        // compute workers compete with playback on this CPU-only host.
        const mp3 = await encodeVariant(input, { codec: 'mp3' });
        // Record (not hide) an Opus refusal after a positive 48 kHz capability probe, e.g. a 44.1 kHz source.
        let opus: Awaited<ReturnType<typeof encodeVariant>> | null = null;
        let opusFailure: string | undefined;
        if (encodeOpus) {
          try { opus = await encodeVariant(input, { codec: 'opus' }); }
          catch (error) { opusFailure = `${(error as { code?: string }).code ?? (error as Error).name}@${input.sampleRate}`; }
        }
        return { mp3: mp3.bytes.length, opus: opus?.bytes.length ?? null, opusReason, opusFailure };
      }),
      measure('provenance', () => model.provenance(audio)),
      measure('spectrogram', () => spectra.stft(longSignal, audio.sampleRate, stftConfig)),
      measure('import', () => decodeLocalFile(largeFile, (bytes) => importer.decode(bytes, { workspaceBytes: 0 }))),
    ]);
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, 1800 - (performance.now() - start))));
    // On a loaded CI runner the seek can reach the engine after the work above: wait (up to 8 s) for a position
    // report that follows it, so the seek is judged on evidence rather than on timing.
    for (const waitStart = performance.now(); performance.now() - waitStart < 8000;) {
      const at = seekTimes.length > initialSeeks ? seekTimes.at(-1)! : undefined;
      if (at === undefined || anyPositions.some((item) => item.at >= at)) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    observer && longTasks.push(...observer.takeRecords().map((entry) => entry.duration));
    const overlap = Math.min(...Object.values(times).map(({ finish }) => finish)) -
      Math.max(...Object.values(times).map(({ start: begin }) => begin));
    return {
      sampleRate: engine.diagnostics().contextRate.value,
      durationMs: performance.now() - start, times, overlapMs: overlap, underruns, errorCode,
      positionReports: positions.length,
      // A seek may move backwards when slow hosts have already played past its target; only
      // movement without a seek between two reports is a regression.
      positionRegressions: positions.filter((item, i) => i > 0 && item.frame < positions[i - 1].frame
        && !seekedBetween(positions[i - 1].at, item.at)).length,
      forwardPositionJumps: positions.filter((item, i) => i > 0 && item.frame - positions[i - 1].frame > 10000).length,
      seekJumps: positions.filter((item, i) => i > 0 && Math.abs(item.frame - positions[i - 1].frame) > 10000
        && seekedBetween(positions[i - 1].at, item.at)).length,
      // The seek landed: after the input's change event, playback is reported at the requested place (then moves on).
      // Unlike seekJumps this holds even when a slow host had already played close to the target.
      seekLanded: (() => {
        const at = seekTimes.at(-1), value = seekValues.at(-1);
        const rate = engine.diagnostics().contextRate.value;
        if (at === undefined || value === undefined || !rate) return false;
        const target = value / 1000 * audio.frames * (rate / audio.sampleRate);
        return anyPositions.some((item) => item.at >= at && item.frame >= target - rate * 0.25 && item.frame <= target + rate * 4);
      })(),
      maxPositionReportGapMs: Math.max(0, ...positions.slice(1).map((item, n) => item.at - positions[n].at)),
      firstPosition: positions[0]?.frame, lastPosition: positions.at(-1)?.frame,
      longTasks: observer ? longTasks : null, renderedFrames: renderedFrames - initialDraws,
      sliderEvents: sliderEvents - initialSliderEvents, seekValues: seekValues.slice(initialSeeks),
      encoded, provenance: provenance.status, spectrogramFrames: spectrum.frames,
      importBytes: largeFile.size, importFrames: imported.frames,
    };
  } finally {
    observer?.disconnect();
    off();
    for (const client of clients) client.dispose();
    engine.pause();
  }
}
