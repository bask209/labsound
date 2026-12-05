/** Stereo WAVs of the same nonperiodic signal, with B delayed 300 samples and attenuated 2 dB. */
export function wavPair(seconds = 3) {
  const sampleRate = 48000;
  const frames = sampleRate * seconds;
  const delay = 300;
  const attenuation = Math.pow(10, -2 / 20);
  let seed = 12345;
  const random = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return seed / 2 ** 32 * 2 - 1;
  };
  const signal = new Float64Array(frames + delay);
  let filtered = 0;
  for (let frame = 0; frame < signal.length; frame++) {
    filtered = 0.6 * filtered + 0.4 * random();
    signal[frame] = 0.35 * filtered * (0.5 + 0.5 * Math.abs(Math.sin((2 * Math.PI * 1.3 * frame) / sampleRate)));
  }

  const encode = (offset: number, gain: number) => {
    const buffer = Buffer.alloc(44 + frames * 4);
    buffer.write('RIFF', 0);
    buffer.writeUInt32LE(36 + frames * 4, 4);
    buffer.write('WAVEfmt ', 8);
    buffer.writeUInt32LE(16, 16);
    buffer.writeUInt16LE(1, 20);
    buffer.writeUInt16LE(2, 22);
    buffer.writeUInt32LE(sampleRate, 24);
    buffer.writeUInt32LE(sampleRate * 4, 28);
    buffer.writeUInt16LE(4, 32);
    buffer.writeUInt16LE(16, 34);
    buffer.write('data', 36);
    buffer.writeUInt32LE(frames * 4, 40);
    for (let frame = 0; frame < frames; frame++) {
      const scaled = (signal[frame + delay - offset] ?? 0) * gain;
      const sample = Math.round(Math.max(-1, Math.min(1, scaled)) * 32767);
      buffer.writeInt16LE(sample, 44 + frame * 4);
      buffer.writeInt16LE(sample, 46 + frame * 4);
    }
    return buffer;
  };
  return [encode(0, 1), encode(delay, attenuation)];
}
