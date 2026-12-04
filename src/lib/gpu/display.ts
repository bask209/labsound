import { LabSoundError, type AnalysisConfig, type Spectrogram } from '../../contracts';
import { MAX_GPU_FFT, MIN_GPU_FFT } from './device';
import { cpuEvidence, GpuSelector, type BackendEvidence, type DisplayPreference } from './select';
import { admitStft } from './stft-budget';

export type AdapterFailure = 'software' | 'unavailable' | 'limits';

export interface DisplayRequest {
  input: Float32Array;
  sampleRate: number;
  config: AnalysisConfig;
  preference: DisplayPreference;
  workspaceBytes?: number;
  cachedFailure?: AdapterFailure;
}

export interface DisplayResult {
  spectrogram: Spectrogram;
  evidence: BackendEvidence;
}

export interface DisplayStatusRequest {
  preference: DisplayPreference;
  cachedFailure?: AdapterFailure;
}

export function cachedCpuEvidence(reason: AdapterFailure): BackendEvidence {
  return {
    ...cpuEvidence(reason),
    adapter: {
      kind: reason === 'software' ? 'software' : reason === 'limits' ? 'hardware' : 'unknown',
      limitsMeetRequirements: reason === 'limits' ? false : null,
    },
  };
}

const selector = new GpuSelector();

export function displayStatus({ preference, cachedFailure }: DisplayStatusRequest, signal: AbortSignal) {
  if (preference === 'auto' && cachedFailure) return Promise.resolve(cachedCpuEvidence(cachedFailure));
  return selector.select(preference, Infinity, signal);
}

export async function displayStft(
  request: DisplayRequest, signal: AbortSignal, reference: () => Promise<Spectrogram>,
): Promise<DisplayResult> {
  const { input, sampleRate, config, preference, workspaceBytes, cachedFailure } = request;
  const { fftSize } = config;
  const frames = admitStft(input, sampleRate, config, 'cpu', true, workspaceBytes);
  const work = fftSize >= MIN_GPU_FFT && fftSize <= MAX_GPU_FFT ? frames * fftSize * Math.log2(fftSize) : 0;
  let evidence = preference === 'auto' && cachedFailure ? cachedCpuEvidence(cachedFailure)
    : await selector.select(preference, work, signal);
  if (evidence.backend === 'gpu') {
    try {
      // A cancelled dispatch can still release its partial grid while the CPU fallback starts.
      const fallbackBytes = frames * ((Math.floor(fftSize / 2) + 1) * 4 + 8);
      admitStft(input, sampleRate, config, 'gpu', true, (workspaceBytes ?? 0) + fallbackBytes);
      let accelerated = false;
      const spectrogram = await selector.withGpu(signal, (compute, jobSignal) => compute.stft(input, sampleRate, config, {
        backend: 'gpu', signal: jobSignal, measurePhases: false,
        onMetrics: (metrics) => { accelerated = metrics.backend === 'gpu'; },
      }));
      if (spectrogram) {
        if (!accelerated) evidence = selector.evidence.backend === 'cpu' ? selector.evidence : cpuEvidence('job-fallback', evidence);
        return { spectrogram, evidence };
      }
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof LabSoundError && error.code !== 'E_TOO_LARGE') throw error;
    }
    evidence = selector.evidence.backend === 'cpu' ? selector.evidence : cpuEvidence('job-fallback', evidence);
  }
  return { spectrogram: await reference(), evidence };
}
