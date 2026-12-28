import { describe, expect, it } from 'vitest';
import { channelsVerdict, compareVerdict, hasFlatTops, loudnessVerdict, peakVerdict, rangeVerdict, storageVerdict } from '../../src/components/lab/verdict';

const fmt = (v: number, d: number) => v.toFixed(d);
const align = (fineLag = 0, polarityInverted = false) => ({ fineLag, sampleRate: 48000, polarityInverted });
const m = (over = {}) => ({ loudnessRefLufs: -15, loudnessCandLufs: -15, gainDiffDb: 0, residualRelDb: -80, identical: false, ...over });

describe('lab verdicts', () => {
  it('loudness against the streaming reference', () => {
    expect(loudnessVerdict(-15.1, fmt)).toEqual({ key: 'loudQuieter', params: { db: '1' } });
    expect(loudnessVerdict(-10, fmt).key).toBe('loudLouder');
    expect(loudnessVerdict(-14.2, fmt).key).toBe('loudNear');
    expect(loudnessVerdict(null, fmt).key).toBe('loudNone');
  });
  it('detects flat tops but not one limited peak or quiet signals', () => {
    const clipped = new Float32Array(2000);
    for (let i = 0; i < 2000; i++) clipped[i] = Math.max(-0.5, Math.min(0.5, 0.8 * Math.sin(i / 7)));
    expect(hasFlatTops([clipped])).toBe(true);
    const clean = Float32Array.from({ length: 2000 }, (_, i) => 0.5 * Math.sin(i / 7));
    expect(hasFlatTops([clean])).toBe(false);
    const one = clean.slice(); one[10] = one[11] = one[12] = 0.9;
    expect(hasFlatTops([one])).toBe(false);
    expect(hasFlatTops([new Float32Array(100).fill(0.01)])).toBe(false);
  });
  it('peak wording only claims what the data shows', () => {
    expect(peakVerdict(-1, false, fmt).key).toBe('peakOk');
    expect(peakVerdict(1.7, false, fmt)).toEqual({ key: 'peakOver', params: { db: '1.7' } });
    expect(peakVerdict(-3, true, fmt).key).toBe('peakFlat');
  });
  it('range never says lossless or lossy', () => {
    expect(rangeVerdict(21000, 44100, fmt).key).toBe('rangeFull');
    expect(rangeVerdict(16600, 44100, fmt)).toEqual({ key: 'rangeCut', params: { khz: '16.6' } });
    expect(rangeVerdict(7500, 16000, fmt).key).toBe('rangeFull');
    expect(rangeVerdict(0, 44100, fmt).key).toBe('rangeNone');
  });
  it('names the container separately', () => {
    expect(storageVerdict('flac', 'flac')).toEqual({ key: 'storedLossless', params: { name: 'FLAC' } });
    expect(storageVerdict('pcm_int', 'wav')?.params).toEqual({ name: 'WAV' });
    expect(storageVerdict('mp3', 'mp3')?.key).toBe('storedLossy');
    expect(storageVerdict('unknown', 'unknown')).toBeNull();
  });
  it('channels', () => {
    expect(channelsVerdict(1, null).key).toBe('chMono');
    expect(channelsVerdict(2, 0).key).toBe('chIdentical');
    expect(channelsVerdict(2, 0.4).key).toBe('chStereo');
  });
  it('compare: bit-identical, same but quieter, different', () => {
    const stable = { condition: 'stable' as const, candidates: [], alignment: align() };
    expect(compareVerdict(stable, m({ identical: true }), fmt).parts).toEqual([{ key: 'pairBitIdentical' }]);
    const quiet = compareVerdict(stable, m({ loudnessCandLufs: -21 }), fmt);
    expect(quiet.parts).toEqual([{ key: 'pairSame' }, { key: 'pairQuieter', params: { db: '6.0' } }]);
    expect(quiet.notes).toEqual([{ key: 'pairRelative' }]);
    expect(compareVerdict(stable, m({ residualRelDb: -30 }), fmt).parts[0].key).toBe('pairNear');
    expect(compareVerdict(stable, m({ residualRelDb: -3 }), fmt).parts[0].key).toBe('pairDifferent');
    const late = compareVerdict({ ...stable, alignment: align(12000) }, m({ identical: true }), fmt);
    expect(late.parts).toEqual([{ key: 'pairSame' }, { key: 'pairLater', params: { s: '0.250' } }]);
  });
  it('compare: ambiguous with a leading candidate is a low-confidence best guess', () => {
    const base = { condition: 'ambiguous' as const, alignment: align() };
    const led = compareVerdict({ ...base, candidates: [{ lagSeconds: 0.25, support: 5, correlation: 0.99 }, { lagSeconds: 8.25, support: 3, correlation: 0.99 }] }, null, fmt);
    expect(led.parts).toEqual([{ key: 'pairGuess' }, { key: 'pairLater', params: { s: '0.250' } }]);
    expect(led.notes[0].key).toBe('pairGuessNote');
    const tied = compareVerdict({ ...base, candidates: [{ lagSeconds: 0.25, support: 4, correlation: 0.99 }, { lagSeconds: 8.25, support: 4, correlation: 0.99 }] }, null, fmt);
    expect(tied.parts).toEqual([{ key: 'pairAmbiguous' }]);
  });
  it('compare: other conditions never claim a match', () => {
    const c = (condition: 'edited' | 'drift' | 'insufficient') => compareVerdict({ condition, candidates: [], alignment: align() }, null, fmt).parts[0].key;
    expect([c('edited'), c('drift'), c('insufficient')]).toEqual(['pairEdited', 'pairDrift', 'pairNoMatch']);
  });
});
