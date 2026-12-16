/// <reference lib="webworker" />
import type { DecodedAudio } from '../../contracts';
import { compare } from '../../lib/compare/pipeline';

self.onmessage = ({ data: [reference, candidate] }: MessageEvent<[DecodedAudio, DecodedAudio]>) => {
  try {
    const comparison = compare(reference, candidate);
    const channels = [...comparison.ref, ...comparison.cand, ...(comparison.residual ?? [])];
    const buffers = [...new Set(channels.map((channel) => channel.buffer))];
    (self as unknown as Worker).postMessage({ comparison }, buffers);
  } catch (error) {
    const code = (error as { code?: string }).code ?? 'E_DECODE_FAILED';
    self.postMessage({ code });
  }
};
