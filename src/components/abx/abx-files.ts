import { LabSoundError, type DecodedAudio } from '../../contracts';
import { requireBudget } from '../../lib/memory/budget';
import type { AnalysisClient } from '../../lib/worker-client';

export async function prepareStandaloneComparison(
  client: Pick<AnalysisClient, 'matching' | 'compare'>,
  reference: DecodedAudio,
  candidate: DecodedAudio,
  workspaceBytes: number,
) {
  const match = await client.matching(reference, candidate, { workspaceBytes });
  if (match.condition !== 'stable') throw new LabSoundError('E_ALIGNMENT_UNCERTAIN');
  return client.compare(reference, candidate, { workspaceBytes, prealigned: match.alignment });
}

export function retainedAbxPcmBytes(views: ArrayBufferView[]): number {
  const buffers = new Set(views.map(view => view.buffer));
  let bytes = 0;
  for (const buffer of buffers) bytes += buffer.byteLength;
  return bytes;
}

export async function decodeStandaloneFile(
  client: Pick<AnalysisClient, 'decode'>,
  file: Pick<File, 'size' | 'arrayBuffer'>,
  workspaceBytes: () => number,
) {
  const { decodeLocalFile } = await import('../../lib/audio/decode');
  return decodeLocalFile({
    size: file.size,
    arrayBuffer: () => {
      requireBudget(workspaceBytes() + file.size * 2);
      return file.arrayBuffer();
    },
  }, bytes => client.decode(bytes, { workspaceBytes: workspaceBytes() }));
}

export function admitAbxPlayback(
  frames: number, channels: number, sourceRate: number, playbackRate: number, workspaceBytes: number,
): number {
  const slotBytes = Math.round(frames * (playbackRate / sourceRate)) * channels * Float32Array.BYTES_PER_ELEMENT;
  // The blind transport has four independent worklet slots: A, B and both hidden X assignments.
  requireBudget(workspaceBytes + 4 * slotBytes);
  return slotBytes;
}
