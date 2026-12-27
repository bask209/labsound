import { alignmentBatches, alignmentScratchBytes, type AlignmentRead } from '../alignment/recording';
import { assessRecordingConfidence } from '../ml/recording-confidence';
import { provenanceBatches } from '../provenance/recording';
import { LabSoundError, type Spectrogram } from '../../contracts';
import { decodeFile, decodeFileWithinBudget } from '../audio/decode';
import { guardBytes } from '../audio/pcm';
import { createSpectrumWriter } from '../dsp/spectral-frame';
import { averageSpectrumBatches, averageSpectrumScratchBytes } from '../dsp/avgspec';
import { resampleBatches } from '../dsp/resample';
import { loudnessBatches } from '../loudness/bs1770';
import { estimateStftBytes, requireBudget } from '../memory/budget';
import { checkCancelled, createCheckpoint, type Checkpoint } from './checkpoint';
import { compareInChunks } from './compare';
import { type AnalysisResult, type AnalysisTask } from './protocol';

async function stftInChunks(
  { input, sampleRate, config }: Extract<AnalysisTask, { op: 'stft' }>['payload'],
  checkpoint: Checkpoint,
): Promise<Spectrogram> {
  const { fftSize: n, hopSize: hop } = config;
  if (!Number.isSafeInteger(hop) || hop <= 0) throw new RangeError('Invalid STFT hop size');
  const frames = Math.max(0, 1 + Math.floor((input.length - (config.center ? 0 : n)) / hop));
  const half = Math.floor(n / 2);
  const bins = half + 1;
  guardBytes(estimateStftBytes(input.length, config));
  const write = createSpectrumWriter(n, config.window, sampleRate, config.scaling, config.dbFloor, true);
  const db = new Float32Array(frames * bins);
  const frameCentres = new Float64Array(frames);
  const batch = Math.max(1, Math.min(128, Math.floor(2 ** 20 / (n * Math.max(1, Math.log2(n))))));
  for (let start = 0; start < frames; start += batch) {
    if (start > 0) await checkpoint(start / frames);
    for (let frame = start; frame < Math.min(start + batch, frames); frame++) {
      const offset = frame * hop - (config.center ? half : 0);
      frameCentres[frame] = offset + half;
      write(input, offset, db, frame * bins);
    }
  }
  return { config: { ...config }, sampleRate, frames, bins, db, frameCentres };
}

function pullPcm(port: MessagePort, request: AlignmentRead, signal: AbortSignal): Promise<Float32Array> {
  return new Promise((resolve, reject) => {
    checkCancelled(signal);
    const finish = () => {
      signal.removeEventListener('abort', abort);
      port.onmessage = null;
      port.onmessageerror = null;
    };
    const fail = (code: 'E_CANCELLED' | 'E_INTERNAL') => {
      finish();
      reject(new LabSoundError(code));
    };
    const abort = () => fail('E_CANCELLED');
    signal.addEventListener('abort', abort, { once: true });
    port.onmessage = ({ data }) => {
      if (!(data instanceof Float32Array) || data.length !== request.end - request.start) {
        fail('E_INTERNAL');
        return;
      }
      finish();
      resolve(data);
    };
    port.onmessageerror = () => fail('E_INTERNAL');
    port.postMessage(request);
  });
}

export async function runAnalysis(
  task: AnalysisTask,
  signal: AbortSignal,
  progress: (fraction: number) => void,
  inWorker: boolean,
): Promise<AnalysisResult> {
  const checkpoint = createCheckpoint(signal, progress);
  await checkpoint(0);
  let result: AnalysisResult;
  switch (task.op) {
    case 'decode': {
      const { bytes, workspaceBytes, range } = task.payload;
      result = workspaceBytes === undefined && !inWorker && !range ? await decodeFile(bytes)
        : await decodeFileWithinBudget(bytes, (workspaceBytes ?? 0) + (inWorker ? bytes.byteLength : 0), signal, inWorker, range);
      break;
    }
    case 'stft': {
      const spectrogram = await stftInChunks(task.payload, checkpoint);
      if (task.payload.landmarks) {
        const { findLandmarks } = await import('../../components/spectro/findLandmarks');
        checkCancelled(signal);
        result = { ...spectrogram, landmarks: findLandmarks(spectrogram) };
      } else result = spectrogram;
      break;
    }
    case 'displayStft': {
      const { displayStft } = await import('../gpu/display');
      result = await displayStft(task.payload, signal, () => stftInChunks(task.payload, checkpoint));
      break;
    }
    case 'gpuDiagnostic': {
      const { runGpuDiagnostic } = await import('../gpu/diagnostic');
      result = await runGpuDiagnostic(signal, progress);
      break;
    }
    case 'displayStatus': {
      const { displayStatus } = await import('../gpu/display');
      result = await displayStatus(task.payload, signal);
      break;
    }
    case 'averageSpectrum': {
      const { input, sampleRate } = task.payload;
      requireBudget(input.byteLength * 2 + averageSpectrumScratchBytes);
      const batches = averageSpectrumBatches(input, sampleRate);
      let step = batches.next();
      while (!step.done) {
        await checkpoint(step.value);
        step = batches.next();
      }
      result = step.value;
      break;
    }
    case 'compare':
      result = await compareInChunks(task.payload.ref, task.payload.cand, checkpoint, task.payload.workspaceBytes,
        task.payload.prealigned);
      break;
    case 'matching': {
      const { ref, cand, pcmPort, workspaceBytes } = task.payload;
      try {
        requireBudget(workspaceBytes + alignmentScratchBytes(ref, cand));
        const batches = alignmentBatches(ref, cand);
        const total = ref.frames + cand.frames;
        let read = 0;
        let next = batches.next();
        while (!next.done) {
          const request = next.value;
          if (request) {
            next = batches.next(await pullPcm(pcmPort, request, signal));
            read += request.end - request.start;
          } else {
            // Both files are read once, then in parts whose number depends on the match, so this approaches 1 without a jump.
            await checkpoint(read / (read + total));
            next = batches.next();
          }
        }
        result = assessRecordingConfidence(next.value);
      } finally {
        pcmPort.close();
      }
      break;
    }
    case 'provenance': {
      const batches = provenanceBatches(task.payload.excerpts);
      let next = batches.next();
      let measured = 0;
      while (!next.done) {
        await checkpoint(++measured / task.payload.excerpts.length);
        next = batches.next();
      }
      result = next.value;
      break;
    }
    case 'playbackRender': {
      const { channels, sampleRate, playbackRate, gainDb } = task.payload;
      const share = gainDb === null ? 1 : 0.6;
      const rendered: Float32Array[] = [];
      for (let ch = 0; ch < channels.length; ch++) {
        const batches = resampleBatches(channels[ch], sampleRate, playbackRate);
        let step = batches.next();
        while (!step.done) {
          await checkpoint(share * (ch + step.value) / channels.length);
          step = batches.next();
        }
        rendered.push(step.value);
      }
      let report = null;
      if (gainDb !== null) {
        const linear = 10 ** (gainDb / 20);
        const gained = rendered.map((channel) => {
          const out = new Float32Array(channel.length);
          for (let i = 0; i < out.length; i++) out[i] = channel[i] * linear;
          return out;
        });
        const batches = loudnessBatches(gained, playbackRate);
        let step = batches.next();
        while (!step.done) {
          await checkpoint(share + (1 - share) * step.value);
          step = batches.next();
        }
        report = step.value;
      }
      result = { rendered, report };
      break;
    }
    case 'loudness': {
      const { channels, sampleRate, config } = task.payload;
      const batches = loudnessBatches(channels, sampleRate, config);
      let step = batches.next();
      while (!step.done) {
        await checkpoint(step.value);
        step = batches.next();
      }
      result = step.value;
      break;
    }
  }
  await checkpoint();
  progress(1);
  checkCancelled(signal);
  return result;
}

export function resultTransfers(result: AnalysisResult): ArrayBuffer[] {
  if (result === null) return [];
  let views: ArrayBufferView[];
  if ('descriptor' in result) views = [...result.float, ...(result.int ?? [])];
  else if ('freqs' in result) views = [result.freqs, result.db];
  else if ('spectrogram' in result) views = [result.spectrogram.db, result.spectrogram.frameCentres];
  else if ('db' in result) views = [result.db, result.frameCentres];
  else if ('rendered' in result) views = result.rendered;
  else if ('residual' in result) views = [...result.ref, ...result.cand, ...(result.residual ?? [])];
  else return [];
  return [...new Set(views.map(view => view.buffer).filter(buffer => buffer instanceof ArrayBuffer))];
}
