import type { DecodedAudio } from '../../contracts';

/** Short, identical source windows keep casual A/B switches and preparation responsive. */
export function listeningExcerpt(audio: DecodedAudio): DecodedAudio {
  const { sourceId, sampleRate, channels, bitsPerSample, channelMask } = audio;
  const frames = Math.min(audio.frames, Math.round(sampleRate * 2.2));
  return { sourceId, sampleRate, channels, bitsPerSample, channelMask, frames, float: audio.float.map((ch) => ch.subarray(0, frames)) };
}
