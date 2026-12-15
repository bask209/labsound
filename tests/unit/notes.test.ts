import { describe, expect, it } from 'vitest';
import { describeFrequency, describeNote, frequencyToMidi, frequencyToNote, midiToFrequency, noteLabel } from '../../src/lib/music/notes.ts';

describe('frequencyToNote (12-TET, A4 = 440 Hz)', () => {
  it('names A4 exactly', () => {
    const n = frequencyToNote(440)!;
    expect(n).toMatchObject({ name: 'A', octave: 4, midi: 69, exact: true, noteHz: 440 });
    expect(n.cents).toBeCloseTo(0, 9);
  });
  it('uses scientific octaves: middle C is C4, octave changes at C not A', () => {
    expect(noteLabel(frequencyToNote(261.6256)!)).toBe('C4');
    expect(noteLabel(frequencyToNote(246.9417)!)).toBe('B3');
    expect(noteLabel(frequencyToNote(110)!)).toBe('A2');
    expect(noteLabel(frequencyToNote(880)!)).toBe('A5');
    expect(noteLabel(frequencyToNote(27.5)!)).toBe('A0');
    expect(noteLabel(frequencyToNote(16.3516)!)).toBe('C0');
    expect(noteLabel(frequencyToNote(4186.009)!)).toBe('C8');
  });
  it('measures cents off the nearest note, signed', () => {
    const up = frequencyToNote(452)!;
    expect(up.name).toBe('A'); expect(up.exact).toBe(false);
    expect(up.cents).toBeCloseTo(1200 * Math.log2(452 / 440), 6); // ≈ +46.6
    const down = frequencyToNote(430)!;
    expect(down.name).toBe('A'); expect(down.cents).toBeLessThan(-39);
    // just past the half-way point the nearest note flips to A♯
    expect(frequencyToNote(440 * 2 ** (51 / 1200))!.name).toBe('A♯');
  });
  it('treats ±1 cent as exact and anything beyond as approximate', () => {
    expect(frequencyToNote(440 * 2 ** (0.99 / 1200))!.exact).toBe(true);
    expect(frequencyToNote(440 * 2 ** (-0.99 / 1200))!.exact).toBe(true);
    expect(frequencyToNote(440 * 2 ** (1.2 / 1200))!.exact).toBe(false);
  });
  it('uses solfège names in Spanish with the same octave numbers', () => {
    expect(noteLabel(frequencyToNote(440, 'es')!)).toBe('La4');
    expect(noteLabel(frequencyToNote(261.6256, 'es')!)).toBe('Do4');
    expect(noteLabel(frequencyToNote(277.1826, 'es')!)).toBe('Do♯4');
    expect(noteLabel(frequencyToNote(392, 'es')!)).toBe('Sol4');
    expect(noteLabel(frequencyToNote(493.8833, 'es')!)).toBe('Si4');
  });
  it('rejects non-positive and non-finite input', () => {
    for (const v of [0, -440, NaN, Infinity]) expect(frequencyToNote(v)).toBeNull();
  });
  it('midi ↔ frequency round-trips', () => {
    for (let m = 0; m <= 127; m++) expect(frequencyToMidi(midiToFrequency(m))).toBeCloseTo(m, 9);
  });
});

describe('describeFrequency / describeNote', () => {
  it('says the note when the frequency is (within a cent) exactly that note', () => {
    expect(describeFrequency(440, 'en')).toBe('440 Hz · A4');
    expect(describeFrequency(440, 'es')).toBe('440 Hz · La4');
    expect(describeFrequency(110, 'en')).toBe('110 Hz · A2');
  });
  it('says "≈ note ±cents" otherwise', () => {
    expect(describeFrequency(452, 'en')).toBe('452 Hz ≈ A4 +47 cents');
    expect(describeFrequency(452, 'es')).toBe('452 Hz ≈ La4 +47 cents');
    expect(describeFrequency(430, 'en')).toBe('430 Hz ≈ A4 −40 cents');
    expect(describeNote(440 * 2 ** (1.2 / 1200), 'en')).toBe('≈ A4 +1 cent');
  });
  it('localizes the hertz number', () => {
    expect(describeFrequency(1046.5, 'es')).toMatch(/^1047 Hz · Do6$|^1\.047 Hz · Do6$/);
  });
  it('returns just the hertz for invalid input', () => {
    expect(describeNote(0, 'en')).toBe('');
  });
});
