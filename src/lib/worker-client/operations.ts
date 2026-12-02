import { LabSoundError, type Spectrogram } from '../../contracts';
import { decodeFile } from '../audio/decode';
import { guardBytes } from '../audio/pcm';
import { sniffContainer } from '../audio/sniff';
import { createSpectrumWriter } from '../dsp/spectral-frame';
import { measureLoudness } from '../loudness/bs1770';
import { estimateStftBytes } from '../memory/budget';
import { checkCancelled, createCheckpoint, type Checkpoint } from './checkpoint';
import { compareInChunks } from './compare';
import { MAIN_THREAD_AUDIO_REASON, type AnalysisResult, type AnalysisTask } from './protocol';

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

export async function runAnalysis(
  task: AnalysisTask,
  signal: AbortSignal,
  progress: (fraction: number) => void,
  inWorker: boolean,
): Promise<AnalysisResult> {
  if (inWorker && task.op === 'decode') {
    const container = sniffContainer(task.payload.bytes);
    if (container === 'mp3' || container === 'ogg' || container === 'mp4' || container === 'webm') {
      throw new LabSoundError('E_UNSUPPORTED_CODEC', { reason: MAIN_THREAD_AUDIO_REASON, container });
    }
  }

  const checkpoint = createCheckpoint(signal, progress);
  await checkpoint(0);
  let result: AnalysisResult;
  switch (task.op) {
    case 'decode':
      result = await decodeFile(task.payload.bytes);
      break;
    case 'stft':
      result = await stftInChunks(task.payload, checkpoint);
      break;
    case 'compare':
      result = await compareInChunks(task.payload.ref, task.payload.cand, checkpoint);
      break;
    case 'loudness': {
      const { channels, sampleRate, config } = task.payload;
      result = measureLoudness(channels, sampleRate, config);
      break;
    }
  }
  checkCancelled(signal);
  progress(1);
  checkCancelled(signal);
  return result;
}

export function resultTransfers(result: AnalysisResult): ArrayBuffer[] {
  let views: ArrayBufferView[];
  if ('descriptor' in result) views = [...result.float, ...(result.int ?? [])];
  else if ('db' in result) views = [result.db, result.frameCentres];
  else if ('residual' in result) views = [...result.ref, ...result.cand, ...(result.residual ?? [])];
  else return [];
  return [...new Set(views.map(view => view.buffer).filter(buffer => buffer instanceof ArrayBuffer))];
}
