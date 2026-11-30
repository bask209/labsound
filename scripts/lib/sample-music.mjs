const RATE = 48000;
const SECONDS = 12;
const TAU = 2 * Math.PI;
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

function seededNoise(seed) {
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 2 ** 31 - 1;
  };
}

class Score {
  channels = Array.from({ length: 2 }, () => new Float64Array(RATE * SECONDS));

  constructor(seed) {
    this.noise = seededNoise(seed);
  }

  voice(start, duration, pan, sampler) {
    const first = Math.round(start * RATE);
    const end = Math.min(RATE * SECONDS, first + Math.round(duration * RATE));
    const [left, right] = this.channels;
    const angle = Math.PI * (pan + 1) / 4;
    const l = Math.cos(angle), r = Math.sin(angle);
    for (let i = first; i < end; i++) {
      const sample = sampler((i - first) / RATE, i - first);
      left[i] += l * sample;
      right[i] += r * sample;
    }
  }

  piano(start, midi, velocity, pan, length = 2.5) {
    const frequency = hz(midi);
    const partials = [1, 0.46, 0.23, 0.15, 0.08, 0.05, 0.027, 0.018].flatMap((amp, i) => {
      const harmonic = i + 1;
      const stretched = frequency * harmonic * Math.sqrt(1 + 0.00024 * harmonic ** 2);
      return stretched < 18000 ? [{ amp, omega: TAU * stretched, decay: (0.75 + 0.28 * i) * (1 + frequency / 1300) }] : [];
    });
    this.voice(start, length, pan, (t) => {
      let tone = 0;
      for (const { amp, omega, decay } of partials) tone += amp * Math.exp(-t * decay) * Math.sin(omega * t);
      return velocity * tone * (1 - Math.exp(-t * 520)) * Math.min(1, (length - t) * 12);
    });
  }

  pluck(start, midi, velocity, pan, length = 1.55, damping = 0.996) {
    const period = RATE / hz(midi) - 0.5;
    const ring = Float64Array.from({ length: Math.floor(period) }, () => this.noise());
    // A first-order all-pass section adds the fractional part of the delay.
    const integer = Math.floor(period);
    const fraction = period - integer;
    const allpass = (1 - fraction) / (1 + fraction);
    let index = 0, previous = 0, filtered = 0;
    this.voice(start, length, pan, (t) => {
      const current = ring[index];
      const next = (index + 1) % ring.length;
      const excitation = damping * (current + ring[next]) * 0.5;
      const delayed = fraction > 0.01 ? allpass * (excitation - filtered) + previous : excitation;
      ring[index] = delayed;
      previous = excitation;
      filtered = delayed;
      index = next;
      return velocity * current * Math.min(1, t * 700, (length - t) * 13);
    });
  }

  cymbal(start, duration, velocity, pan, brush = false) {
    let slow = 0, fast = 0;
    const phases = Array.from({ length: 4 }, () => TAU * this.noise());
    this.voice(start, duration, pan, (t) => {
      const noise = this.noise();
      slow += 0.24 * (noise - slow);
      fast += 0.82 * (noise - fast);
      const wash = (fast - slow) * (brush ? 0.65 + 0.35 * Math.sin(TAU * 17 * t) ** 2 : 1);
      const metal = Math.sin(TAU * 3470 * t + phases[0]) + Math.sin(TAU * 5279 * t + phases[1]) +
        Math.sin(TAU * 7191 * t + phases[2]) + Math.sin(TAU * 10079 * t + phases[3]);
      const attack = brush ? Math.min(1, t * 300) : 1 - Math.exp(-t * 3800);
      return velocity * attack * Math.exp(-t * 3.7 / duration) * (wash + 0.048 * metal);
    });
  }

  click(start, velocity, pan) {
    const base = 1580 + this.noise() * 420;
    this.voice(start, 0.112, pan, (t) => {
      const body = Math.sin(TAU * base * t) * Math.exp(-t * 57) +
        0.42 * Math.sin(TAU * base * 2.33 * t) * Math.exp(-t * 180) +
        0.27 * Math.sin(TAU * base * 0.71 * t) * Math.exp(-t * 40);
      const impact = this.noise() * Math.exp(-t * 1700);
      return velocity * (1 - Math.exp(-t * 4700)) * (body + 0.6 * impact) * Math.min(1, (0.112 - t) * 150);
    });
  }

  saw(start, length, midi, velocity, pan, bright) {
    const frequency = hz(midi);
    const harmonics = Math.min(bright ? 30 : 12, Math.floor(16500 / frequency));
    this.voice(start, length, pan, (t) => {
      const phase = TAU * frequency * t;
      let value = 0;
      for (let n = 1; n <= harmonics; n++) {
        value += Math.sin(n * phase) * Math.exp(-n * (0.025 + 0.13 * t / length)) / n;
      }
      return velocity * value * Math.min(1, t * (bright ? 430 : 130), (length - t) * (bright ? 42 : 22));
    });
  }

  vowel(start, length, midi, velocity, pan, formants) {
    const frequency = hz(midi);
    const phase = this.noise() * TAU;
    const partials = [];
    for (let n = 1; n * frequency < 11500; n++) {
      const f = n * frequency;
      const resonance = formants.reduce((sum, [centre, width, gain]) => sum + gain * Math.exp(-0.5 * ((f - centre) / width) ** 2), 0);
      const level = (0.12 + resonance) / n ** 0.9;
      if (level > 0.004) partials.push([n, level]);
    }
    this.voice(start, length, pan, (t) => {
      const fundamental = TAU * frequency * t + 0.19 * Math.sin(TAU * 4.9 * t + phase);
      let value = 0;
      for (const [n, level] of partials) value += level * Math.sin(n * fundamental + n * n * 0.36);
      const envelope = Math.sin(Math.PI / 2 * Math.min(1, t / 0.67, (length - t) / 0.84)) ** 2;
      const breath = (this.noise() * 0.025) * Math.sin(TAU * 6700 * t + phase);
      return velocity * envelope * (value + breath);
    });
  }
}

function nocturne(s) {
  const chords = [[45, 52, 58, 60, 64], [41, 48, 55, 57, 60], [48, 55, 59, 62, 64], [43, 50, 57, 59, 62],
    [45, 52, 55, 60, 64], [45, 52, 59, 60, 69]];
  const melody = [76, 72, 74, 71, 72, 69, 76, 79, 77, 74, 72, 69];
  chords.forEach((chord, bar) => {
    [0, 2, 1, 3, 2, 4].forEach((note, beat) => {
      s.piano(0.08 + bar * 1.92 + beat * 0.31, chord[note], 0.11 + (beat === 0 ? 0.055 : 0), -0.54 + note * 0.22);
    });
    s.piano(0.23 + bar * 1.92, melody[bar * 2], 0.2, 0.29);
    s.piano(1.17 + bar * 1.92, melody[bar * 2 + 1], 0.18, 0.36);
  });
}

function cymbals(s) {
  for (let bar = 0; bar < 6; bar++) {
    for (let step = 0; step < 8; step++) {
      const t = 0.14 + bar * 1.88 + step * 0.235 + (step % 2 ? 0.039 : 0);
      const accent = step === 0 || step === 5;
      s.cymbal(t, accent ? 0.74 : step === 4 ? 0.38 : 0.12, accent ? 0.51 : 0.24, step % 2 ? 0.46 : -0.39, step === 4);
    }
    s.cymbal(0.55 + bar * 1.88, 0.29, 0.33, 0.15, true);
  }
}

function guitar(s) {
  const voicings = [[40, 47, 52, 55, 59, 64], [43, 50, 55, 57, 59, 62], [38, 45, 50, 57, 60, 64],
    [36, 43, 48, 55, 59, 64], [45, 52, 57, 60, 64, 67], [40, 47, 52, 55, 59, 64]];
  voicings.forEach((chord, bar) => {
    [0, 3, 2, 4, 1, 5, 3, 4].forEach((note, beat) => {
      s.pluck(0.07 + bar * 1.91 + beat * 0.223 + s.noise() * 0.008,
        chord[note], (beat === 0 ? 0.43 : 0.29) + s.noise() * 0.035, note * 0.2 - 0.5);
    });
  });
}

function pulse(s) {
  const chords = [[33, 57, 60, 64], [29, 57, 60, 65], [36, 55, 60, 64], [31, 55, 59, 62], [33, 57, 60, 67], [28, 56, 59, 64]];
  chords.forEach(([bass, ...notes], bar) => {
    for (let i = 0; i < 16; i++) {
      const t = 0.06 + bar * 1.92 + i * 0.12;
      const note = notes[[0, 2, 1, 2, 0, 1, 2, 1][i % 8]] + (i % 4 === 3 ? 12 : 0);
      s.saw(t, 0.112, note, i % 4 === 0 ? 0.10 : 0.075, i % 2 ? 0.48 : -0.48, true);
      if ([0, 3, 6, 8, 10, 14].includes(i)) s.saw(t, 0.21, bass + (i === 14 ? 12 : 0), 0.26, 0, false);
      if (i % 4 === 2) s.cymbal(t, 0.07, 0.09, 0.37);
    }
  });
}

function castanets(s) {
  const phrases = [[0, 0.21, 0.31], [0, 0.49, 0.61, 0.75], [0, 0.17, 0.35, 0.72], [0, 0.27, 0.31, 0.43, 0.85]];
  for (let bar = 0; bar < 8; bar++) {
    phrases[bar % phrases.length].forEach((beat, i) => {
      s.click(0.46 + bar * 1.43 + beat, (i === 0 ? 0.7 : 0.36) + 0.05 * s.noise(), i % 2 ? 0.55 : -0.44);
    });
  }
}

function choir(s) {
  const vowels = [
    [[530, 130, 1.5], [1140, 210, 2.4], [2620, 300, 4], [3350, 270, 3]],
    [[320, 110, 1.4], [1540, 270, 2.8], [2570, 320, 4], [3020, 280, 3.4]],
  ];
  const chords = [[48, 55, 60, 64, 67], [45, 52, 57, 60, 64], [41, 53, 57, 60, 69], [43, 55, 59, 62, 67], [48, 55, 60, 64, 72]];
  chords.forEach((chord, bar) => chord.forEach((note, voice) => {
    s.vowel(0.13 + bar * 2.11 + voice * 0.037, bar === 4 ? 3.15 : 2.78, note, 0.11, voice * 0.38 - 0.76, vowels[(bar + voice) % 2]);
  }));
}

function sweep(s) {
  const duration = 6.6;
  const slope = Math.log(15500 / 50) / duration;
  s.voice(0.18, duration, 0, (t) =>
    0.42 * Math.min(1, 16 * t, 16 * (duration - t)) * Math.sin(TAU * 50 / slope * Math.expm1(slope * t)));
  [137, 509, 1763, 4019, 8111, 12907].forEach((frequency, i) => {
    s.voice(7.3 + 0.17 * i, 4.41 - 0.17 * i, (i - 2.5) * 0.23, (t) =>
      0.088 * Math.min(1, 15 * t, 15 * (4.41 - 0.17 * i - t)) * Math.sin(TAU * frequency * t + i ** 2));
  });
}

function jazz(s) {
  const bass = [[41, 45, 48, 50], [43, 47, 50, 51], [45, 48, 52, 49], [38, 42, 45, 46],
    [43, 47, 50, 52], [48, 52, 55, 47], [45, 48, 47, 41], [43, 47, 50, 48]];
  const voicings = [[57, 60, 64, 67], [53, 59, 62, 69], [55, 60, 64, 71], [54, 60, 65, 69],
    [53, 59, 62, 68], [55, 59, 62, 64], [55, 60, 64, 67], [52, 55, 59, 62]];
  bass.forEach((notes, bar) => {
    const t = 0.09 + bar * 1.43;
    notes.forEach((midi, beat) => {
      const kick = t + beat * 0.354;
      s.pluck(kick, midi, 0.33, -0.13, 0.36, 0.994);
      s.cymbal(kick + 0.014, 0.47, beat % 2 ? 0.18 : 0.25, 0.54);
      if (beat % 2) s.cymbal(kick + 0.236, 0.29, 0.17, 0.58);
    });
    for (const [hit, offset] of [0.26, bar % 2 ? 0.94 : 1.01].entries()) {
      voicings[bar].forEach((note, i) => s.piano(t + offset + i * 0.009, note, hit ? 0.064 : 0.087, -0.58 + i * 0.11, 0.67));
    }
  });
}

export const recordings = [
  ['piano-nocturne', 131, -16.2, nocturne, 'Piano attacks and decaying partials', 'Ataques de piano y decaimiento de los parciales'],
  ['brushed-cymbals', 271, -17.0, cymbals, 'Bright percussion, transients and pre-echo', 'Percusión brillante, transitorios y preeco'],
  ['plucked-guitar', 359, -16.8, guitar, 'Plucked-string attacks and stereo placement', 'Ataques de cuerda pulsada y ubicación estéreo'],
  ['synth-pulse', 419, -16.0, pulse, 'Bass and bright arpeggios in a dense mix', 'Bajo y arpegios brillantes en una mezcla densa'],
  ['castanets-transients', 523, -18.0, castanets, 'Sparse attacks for pre-echo inspection', 'Ataques aislados para inspeccionar el preeco'],
  ['choir-pad', 617, -17.3, choir, 'Vowel formants, breath and sustained harmonics', 'Formantes vocálicos, respiración y armónicos sostenidos'],
  ['sweep-tones', 743, -17.7, sweep, 'Logarithmic sweep and separated spectral lines', 'Barrido logarítmico y líneas espectrales separadas'],
  ['jazz-trio', 839, -16.5, jazz, 'Walking bass, ride and syncopated piano chords', 'Bajo caminante, platillo ride y acordes sincopados de piano'],
].map(([id, seed, targetLufs, arrange, en, es]) => ({ id, seed, targetLufs, arrange, concept: { en, es } }));

export function renderRecording({ seed, arrange }) {
  const score = new Score(seed);
  arrange(score);
  const fadeFrames = Math.round(0.14 * RATE);
  for (const channel of score.channels) {
    for (let i = 0; i < fadeFrames; i++) {
      const gain = Math.sin(Math.PI / 2 * i / fadeFrames) ** 2;
      channel[channel.length - 1 - i] *= gain;
    }
  }
  return score.channels;
}

export { RATE, SECONDS };
