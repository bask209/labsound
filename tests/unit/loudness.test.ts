import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { parseWav } from '../../src/lib/audio/wav';
import { compare } from '../../src/lib/compare/pipeline';
import { compareInChunks } from '../../src/lib/worker-client/compare';
import { decideGain, measureLoudness } from '../../src/lib/loudness/index.ts';

function sine(rate: number, hz: number, dbPeak: number, seconds: number, phase = 0, fade = false) {
  return Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => {
    const t = i / rate;
    const taper = fade ? Math.sin(Math.PI / 2 * Math.min(1, t / 0.02, (seconds - t) / 0.02)) ** 2 : 1;
    return taper * 10 ** (dbPeak / 20) * Math.sin(2 * Math.PI * hz * t + phase);
  });
}

function kGainAt48k(hz: number): number {
  // Independent reference from the published 48 kHz coefficient tables.
  const stages = [
    [[1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585]],
    [[1, -2, 1], [1, -1.99004745483398, 0.99007225036621]],
  ];
  const omega = 2 * Math.PI * hz / 48000;
  const response = (coefficients: number[]) => Math.hypot(
    coefficients.reduce((sum, c, i) => sum + c * Math.cos(i * omega), 0),
    coefficients.reduce((sum, c, i) => sum - c * Math.sin(i * omega), 0),
  );
  return stages.reduce((sum, [b, a]) => sum + 20 * Math.log10(response(b) / response(a)), 0);
}

function wav(channels: Float32Array[], rate: number, channelMask?: number): Buffer {
  const blockAlign = channels.length * 4;
  const size = channels[0].length * blockAlign;
  const extensible = channelMask !== undefined;
  const header = extensible ? 68 : 44;
  const buffer = Buffer.alloc(header + size);
  buffer.write('RIFF');
  buffer.writeUInt32LE(size + header - 8, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(extensible ? 40 : 16, 16);
  buffer.writeUInt16LE(extensible ? 0xfffe : 3, 20); // IEEE float
  buffer.writeUInt16LE(channels.length, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * blockAlign, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(32, 34);
  if (extensible) {
    buffer.writeUInt16LE(22, 36);
    buffer.writeUInt16LE(32, 38);
    buffer.writeUInt32LE(channelMask, 40);
    Buffer.from('0300000000001000800000aa00389b71', 'hex').copy(buffer, 44);
  }
  buffer.write('data', header - 8);
  buffer.writeUInt32LE(size, header - 4);
  for (let i = 0, offset = header; i < channels[0].length; i++) {
    for (const channel of channels) {
      buffer.writeFloatLE(channel[i], offset);
      offset += 4;
    }
  }
  return buffer;
}

function ffmpegEbur128(channels: Float32Array[], sampleRate: number) {
  const directory = mkdtempSync(join(import.meta.dirname, 'loudness-wav-'));
  const input = join(directory, 'signal.wav');
  try {
    writeFileSync(input, wav(channels, sampleRate));
    const ffmpeg = spawnSync('ffmpeg', [
      '-hide_banner', '-nostats', '-nostdin', '-threads', '1', '-filter_threads', '1', '-i', input,
      '-af', 'ebur128=peak=true', '-threads', '1', '-f', 'null', '-',
    ], { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'], timeout: 10000 });
    if (ffmpeg.error) throw ffmpeg.error;
    expect(ffmpeg.status, ffmpeg.stderr).toBe(0);
    const summary = /Integrated loudness:\s+I:\s+(-?[\d.]+) LUFS[\s\S]*True peak:\s+Peak:\s+(-?[\d.]+) dBFS/.exec(ffmpeg.stderr);
    expect(summary, ffmpeg.stderr).not.toBeNull();
    return { integratedLufs: Number(summary![1]), truePeakDbtp: Number(summary![2]) };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function compareWithFfmpeg(channels: Float32Array[], rate: number, integrated: number, peak: number, label: string) {
  const reference = ffmpegEbur128(channels, rate);
  const luError = integrated - reference.integratedLufs;
  const peakError = peak - reference.truePeakDbtp;
  if (process.env.LABSOUND_ENGINE_METRICS === '1') {
    console.info(label, { integrated, peak, reference, luError, peakError });
  }
  expect(Math.abs(luError)).toBeLessThanOrEqual(0.1);
  expect(Math.abs(peakError)).toBeLessThanOrEqual(0.2);
}

it.each([
  { dbPeak: -20, label: '997 Hz at -20 dBFS peak' },
  { dbPeak: -20 + 10 * Math.log10(2), label: '997 Hz at -20 dBFS mean square per channel' },
])('matches analytical K weighting and ffmpeg for $label', ({ dbPeak, label }) => {
  const tone = sine(48000, 997, dbPeak, 4);
  const measured = measureLoudness([tone, tone], 48000);
  const dbRms = dbPeak - 10 * Math.log10(2);
  const expected = dbRms + 10 * Math.log10(2) + kGainAt48k(997) - 0.691;
  expect(Math.abs(measured.integratedLufs! - expected)).toBeLessThan(0.05);
  expect(Math.abs(measured.momentaryMaxLufs! - expected)).toBeLessThan(0.05);
  expect(Math.abs(measured.shortTermMaxLufs! - expected)).toBeLessThan(0.05);
  expect(measured.rmsDbfs).toBeCloseTo(dbRms, 5);
  expect(measured.crestFactorDb).toBeCloseTo(10 * Math.log10(2), 5);
  expect(Math.abs(measured.truePeakDbtp - dbPeak)).toBeLessThan(0.01);
  if (process.env.LABSOUND_ENGINE_METRICS === '1') {
    console.info('Analytical K weighting', { expected, kGainDb: kGainAt48k(997) });
  }
  compareWithFfmpeg([tone, tone], 48000, measured.integratedLufs!, measured.truePeakDbtp, label);
});

it.each([-23, -33])('matches the synthesized 20 s EBU 3341 %i LUFS case', level => {
  const tone = sine(48000, 1000, level, 20);
  const report = measureLoudness([tone, tone], 48000);
  if (process.env.LABSOUND_ENGINE_METRICS === '1') {
    console.info('Synthesized EBU case', { level, measured: report.integratedLufs });
  }
  expect(Math.abs(report.integratedLufs! - level)).toBeLessThanOrEqual(0.1);
  expect(report.loudnessRangeLu!).toBeLessThan(0.01);
});

it.each([44100, 48000, 96000])('measures intersample peaks and agrees with ffmpeg at %i Hz', rate => {
  const tone = sine(rate, rate / 4, -3, 2, Math.PI / 4, true);
  const report = measureLoudness([tone, tone], rate);
  expect(Math.abs(report.samplePeakDbfs - (-3 - 10 * Math.log10(2)))).toBeLessThan(0.001);
  expect(Math.abs(report.truePeakDbtp - (-3))).toBeLessThan(0.02);
  compareWithFfmpeg([tone, tone], rate, report.integratedLufs!, report.truePeakDbtp, `Intersample peaks at ${rate} Hz`);
});

it('uses the declared interval and weights and reports when windows are unavailable', () => {
  const rate = 8000;
  const chan = sine(rate, 1000, -27, 2);
  const silent = new Float32Array(chan.length);
  chan[0] = 1;
  const range = { start: rate / 2, end: 3 * rate / 2, sampleRate: rate };
  const unweighted = measureLoudness([chan], rate, { range });
  const weighted = measureLoudness([chan, silent, chan], rate, { range, channelWeights: [1.41, 1, 0] });
  expect(weighted.range).toEqual(range);
  expect(weighted.channelWeights).toEqual([1.41, 1, 0]);
  expect(weighted.integratedLufs! - unweighted.integratedLufs!).toBeCloseTo(10 * Math.log10(1.41), 12);
  expect(weighted.samplePeakDbfs).toBeCloseTo(-27, 5);
  expect(weighted.shortTermMaxLufs).toBeNull();
  expect(weighted.loudnessRangeLu).toBeNull();
  expect(measureLoudness([chan, chan, silent], rate).notes).toContain('loudness.note.undeclaredLayout');
  expect(measureLoudness([new Float32Array(8)], rate)).toMatchObject({
    integratedLufs: null, momentaryMaxLufs: null, samplePeakDbfs: -200, truePeakDbtp: -200,
  });
  expect(measureLoudness([silent], rate)).toMatchObject({
    integratedLufs: null, momentaryMaxLufs: -200, samplePeakDbfs: -200, truePeakDbtp: -200,
  });
});

it('gates quiet passages and measures a two-level loudness range', () => {
  const rate = 8000;
  const x = sine(rate, 1000, -20, 30);
  const y = sine(rate, 1000, -38, 15);
  x.set(y, 15 * rate);
  const rated = [x, x];
  const report = measureLoudness(rated, rate);
  const ref = ffmpegEbur128(rated, rate);
  expect(Math.abs(report.integratedLufs! - ref.integratedLufs)).toBeLessThanOrEqual(0.1);
  expect(Math.abs(report.loudnessRangeLu! - 18)).toBeLessThan(0.02);
  expect(report.momentaryMaxLufs! - report.integratedLufs!).toBeLessThan(0.1);
  const quiet = sine(rate, 1000, -80, 15);
  x.set(quiet, 15 * rate);
  // The floor is gated out. The 10th percentile still contains a 3 s
  // window split evenly between the two levels at the step.
  const expectedRange = -10 * Math.log10((1 + 10 ** (-60 / 10)) / 2);
  expect(Math.abs(measureLoudness(rated, rate).loudnessRangeLu! - expectedRange)).toBeLessThan(0.01);
});

it('uses common attenuation to keep a matched pair under the true-peak ceiling', () => {
  const rate = 8000;
  const a = sine(rate, 1000, 0, 1, 0, true);
  const b = sine(rate, 1000, -12, 1, 0, true);
  const reports = { a: measureLoudness([a, a], rate), b: measureLoudness([b, b], rate) };
  const decision = decideGain(reports, 'a');
  expect(decision.status).toBe('matched-with-warning');
  expect(decision.commonAttenuationDb).toBeCloseTo(1, 3);
  expect(decision.gainsDb.a).toBeCloseTo(-1, 3);
  expect(decision.gainsDb.b).toBeCloseTo(11, 3);
  const corrected = (x: Float32Array, gainDb: number) => {
    const channel = Float32Array.from(x, v => v * 10 ** (gainDb / 20));
    return measureLoudness([channel, channel], rate);
  };
  const afterA = corrected(a, decision.gainsDb.a);
  const afterB = corrected(b, decision.gainsDb.b);
  expect(Math.abs(afterA.integratedLufs! - afterB.integratedLufs!)).toBeLessThan(0.1);
  expect(Math.max(afterA.truePeakDbtp, afterB.truePeakDbtp)).toBeLessThanOrEqual(-1 + 1e-6);
  expect(decideGain(reports, 'b')).toMatchObject({ status: 'matched', commonAttenuationDb: 0 });
  expect(decideGain(reports, 'missing').status).toBe('refused');
  expect(decideGain({ a: measureLoudness([new Float32Array(rate)], rate) }, 'a').status).toBe('refused');
});

it('preserves declared 5.1 weighting through WAV decoding and comparison gain', async () => {
  const rate = 48_000;
  const tone = sine(rate, 997, -20, 1);
  const lfe = sine(rate, 90, -5, 1);
  const channels = [tone, tone, tone, new Float32Array(rate), tone, tone];
  const reference = parseWav(wav(channels, rate, 0x3f));
  channels[3] = lfe;
  const candidate = parseWav(wav(channels, rate, 0x3f));
  const comparison = compare(reference, candidate);
  const expected = -20 + 10 * Math.log10((3 + 2 * 1.41) / 2) + kGainAt48k(997) - 0.691;
  const worker = await compareInChunks(reference, candidate, async () => {}, undefined, comparison.alignment);
  for (const result of [comparison, worker]) {
    expect(result.loudness.ref.integratedLufs).toBeCloseTo(expected, 2);
    expect(result.loudness.cand.integratedLufs).toBeCloseTo(expected, 2);
    expect(result.gain.gainsDb.cand).toBeCloseTo(0, 6);
    expect(result.loudness.cand.truePeakDbtp).toBeCloseTo(-5, 2);
  }
});
