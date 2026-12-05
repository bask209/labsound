import type { DecodedAudio } from '../../contracts/index.ts';
import { spectrumReader } from '../ml/spectrum.ts';

export const PROVENANCE_SECONDS = 4;
const frameSize = 2048;
const frameCount = 128;
const binWidthHz = 500;
const narrowBinWidthHz = 125;
const highStartHz = 12000;
const floor = 1e-20;
const blockPeriods = [120, 576, 960, 1024, 1152];

export const provenanceFeatureNames = [
  'rolloff95Khz', 'rolloff999Khz', 'edgeKhz', 'edgeSpreadKhz', 'edgeDropDb', 'edgeCoverage',
  'narrowDropDb', 'narrowEdgeStability',
  'highBandHoleRate', 'highBandFloorDb', 'highBandRelativeDb', 'highBandFlatness',
  'block120', 'block576', 'block960', 'block1024', 'block1152',
  'image16k', 'image22k', 'image32k', 'effectiveBits', 'lsbOneFraction',
];

export interface ProvenanceEvidence {
  highBandSpectrogram: { timeSeconds: number[]; bandEdgesHz: number[]; powerDbfs: number[][] };
  cutoff: { estimateHz: number; lowerHz: number; upperHz: number; medianDropDb: number; frameCoverage: number } | null;
  effectiveBits: number;
  lsbOneFraction: number;
}

export interface ProvenanceFeatures {
  features: number[];
  evidence: ProvenanceEvidence;
  sufficientSignal: boolean;
}

const db = (power: number) => 10 * Math.log10(Math.max(floor, power));

function quantile(values: number[], p: number) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const i = p * (sorted.length - 1);
  const from = Math.floor(i);
  return sorted[from] + (sorted[Math.ceil(i)] - sorted[from]) * (i - from);
}

function degreeOfImage(power: Float64Array, nativeRate: number, oldRate: number) {
  const axis = Math.round((oldRate / 2) * frameSize / nativeRate);
  const span = Math.round(2800 * frameSize / nativeRate);
  const margin = Math.round(700 * frameSize / nativeRate);
  let dot = 0;
  let a = 0;
  let b = 0;
  for (let k = margin; k <= span && axis + k < power.length; k++) {
    const left = power[axis - k];
    const right = power[axis + k];
    dot += Math.sqrt(left * right);
    a += left;
    b += right;
  }
  // Weight reflection similarity by relative image strength.
  return dot / (Math.max(a, b) + floor);
}

function blockModulation(audio: DecodedAudio, frames: number) {
  const hop = 64;
  const count = Math.floor(frames / hop);
  const envelope = new Float64Array(count);
  let last = 0;
  let changes = 0;
  for (let j = 0; j < count; j++) {
    let energy = 0;
    for (const channel of audio.float) {
      for (let i = Math.max(j * hop, 2); i < (j + 1) * hop; i++) {
        const value = channel[i] - 2 * channel[i - 1] + channel[i - 2];
        energy += value * value;
      }
    }
    const level = Math.log(Math.max(1e-12, energy));
    envelope[j] = j === 0 ? 0 : Math.min(4, Math.abs(level - last));
    changes += envelope[j];
    last = level;
  }
  const mean = changes / count;
  const sd = Math.sqrt(envelope.reduce((sum, value) => sum + (value - mean) ** 2, 0) / count);
  return blockPeriods.map((period) => {
    let real = 0;
    let imag = 0;
    for (let i = 0; i < envelope.length; i++) {
      const phase = 2 * Math.PI * (i * hop % period) / period;
      real += (envelope[i] - mean) * Math.cos(phase);
      imag += (envelope[i] - mean) * Math.sin(phase);
    }
    return Math.hypot(real, imag) / (count * (sd + 1e-12));
  });
}

function resolution(channels: Int32Array[], frames: number, bits: number) {
  let used = 0;
  let ones = 0;
  for (const channel of channels) {
    for (let i = 0; i < frames; i++) {
      used |= channel[i];
      ones += channel[i] & 1;
    }
  }
  const zeroBits = used === 0 ? bits : 31 - Math.clz32(used & -used);
  return { effectiveBits: bits - zeroBits, lsbOneFraction: ones / (channels.length * frames) };
}

export function extractProvenanceFeatures(audio: DecodedAudio): ProvenanceFeatures | null {
  const { sampleRate: rate, channels, bitsPerSample: bits, float, int } = audio;
  const frames = rate * PROVENANCE_SECONDS;
  if (![44100, 48000].includes(rate) || ![1, 2].includes(channels) || (bits !== 16 && bits !== 24)
    || audio.frames < frames || float.length !== channels || int?.length !== channels
    || float.some((c) => c.length < frames) || int.some((c) => c.length < frames)) return null;
  for (const channel of float) {
    for (let i = 0; i < frames; i++) {
      if (!Number.isFinite(channel[i])) return null;
    }
  }

  const read = spectrumReader(frameSize);
  const average = new Float64Array(frameSize / 2 + 1);
  const power = new Float64Array(average.length);
  const bandCount = Math.ceil(rate / (2 * binWidthHz));
  const bands = new Float64Array(bandCount);
  const bandIndex = average.map((_, k) => Math.min(bandCount - 1, Math.floor(k * rate / frameSize / binWidthHz)));
  const highIndex = highStartHz / binWidthHz;
  const fullBandCount = Math.floor(rate / (2 * binWidthHz));
  const narrowCount = Math.floor(rate / (2 * narrowBinWidthHz));
  const narrow = new Float64Array(narrowCount);
  const narrowIndex = average.map((_, k) => Math.floor(k * rate / frameSize / narrowBinWidthHz));
  const timeSeconds: number[] = [];
  const powerDbfs: number[][] = [];
  const frameEdges: number[] = [];
  const frameDrops: number[] = [];
  const narrowEdges: number[] = [];
  const narrowDrops: number[] = [];
  const frameHigh: number[] = [];
  const relativeHigh: number[] = [];
  let active = 0;
  let holes = 0;
  let holeSites = 0;
  let highLogPower = 0;
  let highPower = 0;
  let highBins = 0;
  for (let i = 0; i < frameCount; i++) {
    const at = Math.floor(i * (frames - frameSize) / (frameCount - 1));
    timeSeconds.push((at + frameSize / 2) / rate);
    power.fill(0);
    bands.fill(0);
    narrow.fill(0);
    for (const channel of float) {
      const spectrum = read(channel, at).power;
      for (let k = 1; k < power.length; k++) {
        const scale = (k === power.length - 1 ? 1 : 2) / (channels * frameSize ** 2 * 0.375);
        power[k] += scale * spectrum[k];
      }
    }
    let total = 0;
    for (let k = 1; k < power.length; k++) {
      total += power[k];
      bands[bandIndex[k]] += power[k];
      if (narrowIndex[k] < narrowCount) narrow[narrowIndex[k]] += power[k];
    }
    const high = bands.subarray(highIndex).reduce((sum, value) => sum + value, 0);
    powerDbfs.push(Array.from(bands.subarray(highIndex), db));
    if (total < 1e-8) continue;
    active++;
    frameHigh.push(db(high));
    relativeHigh.push(db(high / total));
    for (let k = 1; k < power.length; k++) {
      average[k] += power[k];
      if (bandIndex[k] < highIndex) continue;
      highLogPower += Math.log(Math.max(floor, power[k] / total));
      highPower += power[k] / total;
      highBins++;
    }
    let edge = 0;
    let best = 0;
    for (let j = 10; j + 1 < fullBandCount; j++) {
      const left = bands[j - 2] + bands[j - 1];
      const right = bands[j] + bands[j + 1];
      if (left < total * 1e-7) continue;
      const drop = db(left / total) - db(right / total);
      if (drop > best) {
        best = drop;
        edge = j * binWidthHz;
      }
    }
    frameDrops.push(best);
    if (best >= 9) frameEdges.push(edge);
    let narrowEdge = 0;
    let narrowDrop = 0;
    for (let j = 7000 / narrowBinWidthHz; j + 1 < narrowCount; j++) {
      const left = narrow[j - 2] + narrow[j - 1];
      if (left < total * 1e-8) continue;
      const drop = db(left / total) - db((narrow[j] + narrow[j + 1]) / total);
      if (drop > narrowDrop) {
        narrowDrop = drop;
        narrowEdge = j;
      }
    }
    narrowDrops.push(narrowDrop);
    if (narrowDrop >= 12) narrowEdges.push(narrowEdge);
    for (let j = 20; j + 1 < fullBandCount; j++) {
      const neighbor = Math.min(bands[j - 1], bands[j + 1]);
      if (neighbor <= total * 1e-8) continue;
      holeSites++;
      if (bands[j] < neighbor * 0.1) holes++;
    }
  }

  const sum = average.reduce((s, v) => s + v, 0);
  let cumulative = 0;
  let k = 0;
  const rolloff = (fraction: number) => {
    while (k + 1 < average.length && cumulative < sum * fraction) cumulative += average[++k];
    return k * rate / frameSize / 1000;
  };
  const edge = quantile(frameEdges, .5);
  const lower = Math.max(0, quantile(frameEdges, .1) - binWidthHz / 2);
  const upper = quantile(frameEdges, .9) + binWidthHz / 2;
  const drop = quantile(frameDrops, .5);
  const coverage = frameEdges.length / Math.max(1, active);
  const depth = resolution(int, frames, bits);
  const cutoff = coverage >= .5 ? {
    estimateHz: edge, lowerHz: lower, upperHz: upper, medianDropDb: drop, frameCoverage: coverage,
  } : null;
  const narrowMedian = quantile(narrowEdges, .5);
  const narrowStability = narrowEdges.filter((site) => Math.abs(site - narrowMedian) <= 2).length / Math.max(1, active);
  const result = [
    rolloff(.95), rolloff(.999), edge / 1000, frameEdges.length ? (upper - lower) / 1000 : 0, drop, coverage,
    quantile(narrowDrops, .5), narrowStability,
    holes / Math.max(1, holeSites), quantile(frameHigh, .1), quantile(relativeHigh, .5),
    highBins ? Math.exp(highLogPower / highBins) / Math.max(floor, highPower / highBins) : 0,
    ...blockModulation(audio, frames), ...[16000, 22050, 32000].map((old) => degreeOfImage(average, rate, old)),
    depth.effectiveBits, depth.lsbOneFraction,
  ];
  return {
    features: result, sufficientSignal: active / frameCount >= .65 && depth.effectiveBits > 0,
    evidence: {
      highBandSpectrogram: {
        timeSeconds,
        bandEdgesHz: Array.from({ length: bandCount - highIndex + 1 }, (_, i) =>
          Math.min(rate / 2, highStartHz + i * binWidthHz)),
        powerDbfs,
      },
      cutoff,
      ...depth,
    },
  };
}
