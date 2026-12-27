/// <reference lib="webworker" />
/** Slow reads of the room's DSD files, off the main thread: a bit-by-bit comparison, or the spectrum of the raw stream. */
import { dsdSpectrum, parseDff, parseDsf } from './index.ts';
import { sameBits } from './compare.ts';

export type CheckRequest = { dsf: Uint8Array; dff: Uint8Array } | { dsf: Uint8Array; fftSize: number };

self.onmessage = ({ data }: MessageEvent<CheckRequest>) => {
  try {
    const dsf = parseDsf(data.dsf);
    const result = 'dff' in data ? sameBits(dsf, parseDff(data.dff)) : dsdSpectrum(dsf.channelBits(0), dsf.sampleRate, data.fftSize);
    self.postMessage({ ok: true, result });
  } catch (error) {
    self.postMessage({ ok: false, code: (error as { code?: string }).code ?? 'E_DECODE_FAILED' });
  }
};
