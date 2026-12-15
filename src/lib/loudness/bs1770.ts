import { DB_FLOOR, type GainDecision, type LoudnessReport, type TimeRange } from '../../contracts/index.ts';
import { kaiserSinc, sincDot } from '../dsp/sinc.ts';

type Biquad = readonly [b0: number, b1: number, b2: number, a1: number, a2: number];

const absoluteGate = -70;
const calibration = -0.691;
const gateEnergy = 10 ** ((absoluteGate - calibration) / 10);
const radius = 32;
const createPeakFilters = (factor: number) =>
  Array.from({ length: factor - 1 }, (_, i) => kaiserSinc(radius, 0.5, 8.6, (i + 1) / factor));
const peakFilters = { 4: createPeakFilters(4), 8: createPeakFilters(8) };

export function truePeakOversamplingFactor(sampleRate: number): 4 | 8 {
  return sampleRate < 96_000 ? 8 : 4;
}

export function kWeighting(sampleRate: number): [Biquad, Biquad] {
  // Bilinear transform with prewarped pole frequencies, as in libebur128.
  const shelfK = Math.tan(Math.PI * 1681.974450955533 / sampleRate);
  const shelfQ = 0.7071752369554196;
  const shelfK2 = shelfK * shelfK;
  const vh = 10 ** (3.999843853973347 / 20);
  const vb = vh ** 0.4996667741545416;
  const shelfA0 = 1 + shelfK / shelfQ + shelfK2;
  const shelf: Biquad = [
    (vh + vb * shelfK / shelfQ + shelfK2) / shelfA0,
    2 * (shelfK2 - vh) / shelfA0,
    (vh - vb * shelfK / shelfQ + shelfK2) / shelfA0,
    2 * (shelfK2 - 1) / shelfA0,
    (1 - shelfK / shelfQ + shelfK2) / shelfA0,
  ];

  const highpassK = Math.tan(Math.PI * 38.13547087602444 / sampleRate);
  const highpassQ = 0.5003270373238773;
  const highpassK2 = highpassK * highpassK;
  const highpassA0 = 1 + highpassK / highpassQ + highpassK2;
  // BS.1770's RLB stage fixes the numerator instead of normalising it by A0.
  return [shelf, [
    1, -2, 1,
    2 * (highpassK2 - 1) / highpassA0,
    (1 - highpassK / highpassQ + highpassK2) / highpassA0,
  ]];
}

function loudness(energy: number): number {
  return calibration + 10 * Math.log10(energy);
}

function integratedLoudness(blocks: number[]): number | null {
  if (!blocks.length) return null;
  const average = blocks.reduce((sum, block) => sum + block, 0) / blocks.length;
  const relativeGate = average / 10;
  let sum = 0;
  let count = 0;
  for (const block of blocks) {
    if (block < relativeGate) continue;
    sum += block;
    count++;
  }
  return loudness(sum / count);
}

function loudnessRange(blocks: number[]): number | null {
  if (blocks.length < 2) return null;
  const relativeGate = blocks.reduce((sum, block) => sum + block, 0) / (100 * blocks.length);
  const gated = blocks.filter(block => block >= relativeGate).sort((a, b) => a - b);
  if (gated.length < 2) return null;
  const low = gated[Math.ceil(0.10 * gated.length) - 1];
  const high = gated[Math.ceil(0.95 * gated.length) - 1];
  return 10 * Math.log10(high / low);
}

type LoudnessOptions = { range?: TimeRange; channelWeights?: number[]; channelMask?: number };

// Horizontal WAVE positions from front left through side right, in mask-bit order.
const wavWeights = [1, 1, 1, 0, 1.41, 1.41, 1, 1, 1.41, 1.41, 1.41];
function weightsForMask(mask: number | undefined, channels: number): number[] | undefined {
  if (!mask || mask >= 2 ** wavWeights.length) return undefined;
  const weights = wavWeights.filter((_, bit) => mask & (1 << bit));
  return weights.length === channels ? weights : undefined;
}

export function measureLoudness(channels: Float32Array[], sampleRate: number, opts?: LoudnessOptions): LoudnessReport {
  const batches = loudnessBatches(channels, sampleRate, opts);
  let step = batches.next();
  while (!step.done) step = batches.next();
  return step.value;
}

export function* loudnessBatches(
  channels: Float32Array[],
  sampleRate: number,
  opts?: LoudnessOptions,
): Generator<number, LoudnessReport, void> {
  if (!Number.isSafeInteger(sampleRate) || sampleRate <= 2 * 1681.974450955533) {
    throw new RangeError('Sample rate must place the K-weighting pole below Nyquist');
  }
  const length = channels[0]?.length;
  if (length === undefined || channels.some(channel => channel.length !== length)) {
    throw new RangeError('Loudness requires equal-length planar channels');
  }
  const range = { ...(opts?.range ?? { start: 0, end: length, sampleRate }) };
  const { start, end } = range;
  if (range.sampleRate !== sampleRate || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)
    || start < 0 || start > end || end > length) {
    throw new RangeError('Invalid loudness analysis range');
  }
  const layoutWeights = opts?.channelWeights ?? weightsForMask(opts?.channelMask, channels.length);
  const weights = layoutWeights?.slice() ?? channels.map(() => 1);
  if (weights.length !== channels.length || weights.some(weight => !Number.isFinite(weight) || weight < 0)) {
    throw new RangeError('Invalid loudness channel weights');
  }

  const [shelf, highpass] = kWeighting(sampleRate);
  const [s0, s1, s2, sa1, sa2] = shelf;
  const [h0, h1, h2, ha1, ha2] = highpass;
  const states = channels.map(() => ({ sZ1: 0, sZ2: 0, hZ1: 0, hZ2: 0 }));
  const filters = peakFilters[truePeakOversamplingFactor(sampleRate)];
  const energies = new Float64Array(30);
  const integratedBlocks: number[] = [];
  const rangeBlocks: number[] = [];
  let samplePeak = 0;
  let truePeak = 0;
  let unweightedEnergy = 0;
  let momentaryMax: number | null = null;
  let shortTermMax: number | null = null;
  let previous = start;
  let momentaryEnergy = 0;
  let shortTermEnergy = 0;
  const batchHops = Math.max(1, Math.floor(2 ** 17 / (sampleRate / 10 * channels.length)));

  // Accumulate complete 100 ms hops for loudness windows. The final partial
  // hop still contributes to peaks and RMS.
  for (let hop = 1; previous < end; hop++) {
    if (hop > 1 && (hop - 1) % batchHops === 0) yield (previous - start) / (end - start);
    const expected = start + Math.round(hop * sampleRate / 10);
    const boundary = Math.min(expected, end);
    let energy = 0;
    for (let ch = 0; ch < channels.length; ch++) {
      const channel = channels[ch];
      let { sZ1, sZ2, hZ1, hZ2 } = states[ch];
      let channelEnergy = 0;
      for (let i = previous; i < boundary; i++) {
        const sample = channel[i];
        samplePeak = Math.max(samplePeak, Math.abs(sample));
        unweightedEnergy += sample * sample;
        for (const taps of filters) {
          truePeak = Math.max(truePeak, Math.abs(sincDot(channel, i - radius, taps, start, end)));
        }

        // Transposed direct form II for each biquad.
        const shelved = s0 * sample + sZ1;
        sZ1 = s1 * sample - sa1 * shelved + sZ2;
        sZ2 = s2 * sample - sa2 * shelved;
        const weighted = h0 * shelved + hZ1;
        hZ1 = h1 * shelved - ha1 * weighted + hZ2;
        hZ2 = h2 * shelved - ha2 * weighted;
        channelEnergy += weighted * weighted;
      }
      const state = states[ch];
      state.sZ1 = sZ1;
      state.sZ2 = sZ2;
      state.hZ1 = hZ1;
      state.hZ2 = hZ2;
      energy += weights[ch] * channelEnergy;
    }
    previous = boundary;
    if (boundary < expected) break;

    const slot = (hop - 1) % 30;
    momentaryEnergy += energy - (hop > 4 ? energies[(slot + 26) % 30] : 0);
    shortTermEnergy += energy - energies[slot];
    energies[slot] = energy;
    if (hop >= 4) {
      const block = momentaryEnergy / (boundary - start - Math.round((hop - 4) * sampleRate / 10));
      momentaryMax = Math.max(momentaryMax ?? 0, block);
      if (block >= gateEnergy) integratedBlocks.push(block);
    }
    if (hop >= 30) {
      const block = shortTermEnergy / (boundary - start - Math.round((hop - 30) * sampleRate / 10));
      shortTermMax = Math.max(shortTermMax ?? 0, block);
      if (block >= gateEnergy) rangeBlocks.push(block);
    }
  }

  const notes: string[] = [];
  if (!layoutWeights && (channels.length > 2 || opts?.channelMask)) notes.push('loudness.note.undeclaredLayout');
  const integratedLufs = integratedLoudness(integratedBlocks);
  if (momentaryMax === null) notes.push('loudness.note.shortExcerpt');
  else if (integratedLufs === null) notes.push('loudness.note.belowGate');
  const dbfs = (amplitude: number) => Math.max(DB_FLOOR, 20 * Math.log10(amplitude));
  const rms = Math.sqrt(unweightedEnergy / (Math.max(1, end - start) * channels.length));

  return {
    method: 'labsound.bs1770-5@1',
    range,
    integratedLufs,
    momentaryMaxLufs: momentaryMax === null ? null : Math.max(DB_FLOOR, loudness(momentaryMax)),
    shortTermMaxLufs: shortTermMax === null ? null : Math.max(DB_FLOOR, loudness(shortTermMax)),
    loudnessRangeLu: loudnessRange(rangeBlocks),
    samplePeakDbfs: dbfs(samplePeak),
    truePeakDbtp: dbfs(Math.max(samplePeak, truePeak)),
    rmsDbfs: dbfs(rms),
    crestFactorDb: rms === 0 ? 0 : 20 * Math.log10(samplePeak / rms),
    channelWeights: weights,
    notes,
  };
}

export function decideGain(
  reports: Record<string, LoudnessReport>,
  referenceId: string,
  opts?: { maxTruePeakDbtp?: number },
): GainDecision {
  const requestedCeiling = opts?.maxTruePeakDbtp ?? -1;
  if (!Number.isFinite(requestedCeiling)) throw new RangeError('Invalid true-peak ceiling');
  const ceiling = Math.min(0, requestedCeiling);
  const entries = Object.entries(reports);
  const reference = Object.hasOwn(reports, referenceId) ? reports[referenceId].integratedLufs : null;
  if (reference === null || entries.some(([, report]) => report.integratedLufs === null
    || !Number.isFinite(report.integratedLufs) || !Number.isFinite(report.truePeakDbtp))) {
    return {
      referenceId,
      gainsDb: {},
      commonAttenuationDb: 0,
      residualMismatchLu: 0,
      headroomDbtp: 0,
      status: 'refused',
      reasonCodes: ['loudness.reason.undefined'],
    };
  }

  let loudestPeak = -Infinity;
  const relativeGains = entries.map(([id, report]) => {
    const gain = reference - report.integratedLufs!;
    loudestPeak = Math.max(loudestPeak, report.truePeakDbtp + gain);
    return [id, gain] as const;
  });
  const commonAttenuationDb = Math.max(0, loudestPeak - ceiling);
  const gainsDb = Object.fromEntries(relativeGains.map(([id, gain]) => [id, gain - commonAttenuationDb]));
  const reasonCodes: string[] = [];
  if (commonAttenuationDb > 0) reasonCodes.push('loudness.reason.truePeakHeadroom');
  if (reference - commonAttenuationDb <= absoluteGate) reasonCodes.push('loudness.reason.belowGateAfterGain');
  return {
    referenceId,
    gainsDb,
    commonAttenuationDb,
    residualMismatchLu: 0,
    headroomDbtp: commonAttenuationDb - loudestPeak,
    status: reasonCodes.length ? 'matched-with-warning' : 'matched',
    reasonCodes,
  };
}

/** Largest integrated-loudness difference, after gain, that still counts as level-matched. */
export const MATCH_TOLERANCE_LU = 0.1;

/**
 * Check a gain decision on the gained signals and correct it when needed (Astra 6.3 audit H4).
 * Gating makes integrated loudness non-linear in gain: amplifying a signal can bring quiet blocks above the
 * relative gate, so `decideGain` alone can leave several LU between the sources. `reports` are the sources
 * measured with `decision.gainsDb` applied; `remeasure` measures them again with other gains. The candidate
 * gains are adjusted toward the reference a few times, the true-peak ceiling is kept, and the remaining
 * mismatch is recorded. A decision still outside MATCH_TOLERANCE_LU is refused.
 */
export function refineGain(
  decision: GainDecision,
  reports: Record<string, LoudnessReport>,
  remeasure: (gainsDb: Record<string, number>) => Record<string, LoudnessReport>,
  opts?: { maxTruePeakDbtp?: number },
): { decision: GainDecision; reports: Record<string, LoudnessReport>; changed: boolean } {
  if (decision.status === 'refused') return { decision, reports, changed: false };
  const ceiling = Math.min(0, opts?.maxTruePeakDbtp ?? -1);
  const gains = { ...decision.gainsDb };
  const ids = Object.keys(gains);
  let current = reports;
  let changed = false;
  const mismatch = (r: Record<string, LoudnessReport>) => {
    const reference = r[decision.referenceId]?.integratedLufs;
    let worst = 0;
    for (const id of ids) {
      const level = r[id]?.integratedLufs;
      if (reference === null || reference === undefined || level === null || level === undefined) return Infinity;
      worst = Math.max(worst, Math.abs(reference - level));
    }
    return worst;
  };
  for (let round = 0; round < 4 && mismatch(current) > MATCH_TOLERANCE_LU && Number.isFinite(mismatch(current)); round++) {
    const reference = current[decision.referenceId].integratedLufs!;
    for (const id of ids) if (id !== decision.referenceId) gains[id] += reference - current[id].integratedLufs!;
    current = remeasure(gains);
    changed = true;
  }
  let extraAttenuation = 0;
  const loudestPeak = Math.max(...ids.map((id) => current[id].truePeakDbtp));
  if (changed && loudestPeak > ceiling) {
    extraAttenuation = loudestPeak - ceiling;
    for (const id of ids) gains[id] -= extraAttenuation;
    current = remeasure(gains);
  }
  const residual = mismatch(current);
  const reasonCodes = [...decision.reasonCodes];
  if (extraAttenuation > 0 && !reasonCodes.includes('loudness.reason.truePeakHeadroom')) reasonCodes.push('loudness.reason.truePeakHeadroom');
  const refused = !(residual <= MATCH_TOLERANCE_LU);
  if (refused) reasonCodes.push('loudness.reason.residualMismatch');
  const peak = Math.max(...ids.map((id) => current[id].truePeakDbtp));
  return {
    decision: {
      ...decision,
      gainsDb: gains,
      commonAttenuationDb: decision.commonAttenuationDb + extraAttenuation,
      residualMismatchLu: Number.isFinite(residual) ? residual : decision.residualMismatchLu,
      headroomDbtp: -peak,
      status: refused ? 'refused' : decision.status,
      reasonCodes,
    },
    reports: current,
    changed,
  };
}
