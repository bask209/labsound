/** Measured in Chromium with LabSound's own pipeline (scripts/check-pairs.mjs → docs/review/evidence/pairs-chromium.txt).
 * Residual = RMS of (master − aligned, loudness-matched encode) relative to the master, in dB. Generated, do not edit. */
export const MEASURED_PAIRS: Record<string, Record<string, { residualDb: number | null; r: number | null; status: 'ok' | 'refused' }>> = {
 "piano-nocturne": {
  "mp3-128": {
   "residualDb": -41.3,
   "r": 1.0,
   "status": "ok"
  },
  "mp3-v2": {
   "residualDb": -42.2,
   "r": 1.0,
   "status": "ok"
  },
  "mp3-320": {
   "residualDb": -76.3,
   "r": 1.0,
   "status": "ok"
  },
  "aac-128": {
   "residualDb": -36.7,
   "r": 0.9999,
   "status": "ok"
  },
  "opus-64": {
   "residualDb": -20.4,
   "r": 0.9977,
   "status": "ok"
  },
  "opus-128": {
   "residualDb": -26.1,
   "r": 0.9993,
   "status": "ok"
  },
  "vorbis-q3": {
   "residualDb": -25.1,
   "r": 0.999,
   "status": "ok"
  }
 },
 "brushed-cymbals": {
  "mp3-128": {
   "residualDb": -2.3,
   "r": 0.7288,
   "status": "ok"
  },
  "mp3-v2": {
   "residualDb": -6.3,
   "r": 0.8852,
   "status": "ok"
  },
  "mp3-320": {
   "residualDb": -8.2,
   "r": 0.9282,
   "status": "ok"
  },
  "aac-128": {
   "residualDb": -4.3,
   "r": 0.8327,
   "status": "ok"
  },
  "opus-64": {
   "residualDb": null,
   "r": 0.644,
   "status": "refused"
  },
  "opus-128": {
   "residualDb": -3.0,
   "r": 0.7538,
   "status": "ok"
  },
  "vorbis-q3": {
   "residualDb": -3.9,
   "r": 0.8025,
   "status": "ok"
  }
 },
 "plucked-guitar": {
  "mp3-128": {
   "residualDb": -11.2,
   "r": 0.9668,
   "status": "ok"
  },
  "mp3-v2": {
   "residualDb": -14.1,
   "r": 0.9821,
   "status": "ok"
  },
  "mp3-320": {
   "residualDb": -17.9,
   "r": 0.9923,
   "status": "ok"
  },
  "aac-128": {
   "residualDb": -11.4,
   "r": 0.9705,
   "status": "ok"
  },
  "opus-64": {
   "residualDb": -10.0,
   "r": 0.9551,
   "status": "ok"
  },
  "opus-128": {
   "residualDb": -11.8,
   "r": 0.9676,
   "status": "ok"
  },
  "vorbis-q3": {
   "residualDb": -11.9,
   "r": 0.9724,
   "status": "ok"
  }
 },
 "synth-pulse": {
  "mp3-128": {
   "residualDb": -29.3,
   "r": 0.9996,
   "status": "ok"
  },
  "mp3-v2": {
   "residualDb": -33.6,
   "r": 0.9998,
   "status": "ok"
  },
  "mp3-320": {
   "residualDb": -37.7,
   "r": 0.9999,
   "status": "ok"
  },
  "aac-128": {
   "residualDb": -20.9,
   "r": 0.9977,
   "status": "ok"
  },
  "opus-64": {
   "residualDb": -22.3,
   "r": 0.9978,
   "status": "ok"
  },
  "opus-128": {
   "residualDb": -24.8,
   "r": 0.9986,
   "status": "ok"
  },
  "vorbis-q3": {
   "residualDb": -26.4,
   "r": 0.9992,
   "status": "ok"
  }
 },
 "castanets-transients": {
  "mp3-128": {
   "residualDb": -26.2,
   "r": 0.9991,
   "status": "ok"
  },
  "mp3-v2": {
   "residualDb": -30.5,
   "r": 0.9996,
   "status": "ok"
  },
  "mp3-320": {
   "residualDb": -32.4,
   "r": 0.9997,
   "status": "ok"
  },
  "aac-128": {
   "residualDb": -30.3,
   "r": 0.9996,
   "status": "ok"
  },
  "opus-64": {
   "residualDb": -28.6,
   "r": 0.9994,
   "status": "ok"
  },
  "opus-128": {
   "residualDb": -31.3,
   "r": 0.9997,
   "status": "ok"
  },
  "vorbis-q3": {
   "residualDb": -16.9,
   "r": 0.9903,
   "status": "ok"
  }
 },
 "choir-pad": {
  "mp3-128": {
   "residualDb": -20.0,
   "r": 0.9986,
   "status": "ok"
  },
  "mp3-v2": {
   "residualDb": -25.8,
   "r": 0.999,
   "status": "ok"
  },
  "mp3-320": {
   "residualDb": -40.7,
   "r": 1.0,
   "status": "ok"
  },
  "aac-128": {
   "residualDb": -19.9,
   "r": 0.9965,
   "status": "ok"
  },
  "opus-64": {
   "residualDb": -14.8,
   "r": 0.9911,
   "status": "ok"
  },
  "opus-128": {
   "residualDb": -20.8,
   "r": 0.9976,
   "status": "ok"
  },
  "vorbis-q3": {
   "residualDb": -17.2,
   "r": 0.9936,
   "status": "ok"
  }
 },
 "sweep-tones": {
  "mp3-128": {
   "residualDb": -44.8,
   "r": 1.0,
   "status": "ok"
  },
  "mp3-v2": {
   "residualDb": -35.3,
   "r": 0.9999,
   "status": "ok"
  },
  "mp3-320": {
   "residualDb": -71.1,
   "r": 1.0,
   "status": "ok"
  },
  "aac-128": {
   "residualDb": -45.4,
   "r": 1.0,
   "status": "ok"
  },
  "opus-64": {
   "residualDb": -21.0,
   "r": 0.9968,
   "status": "ok"
  },
  "opus-128": {
   "residualDb": -32.7,
   "r": 0.9997,
   "status": "ok"
  },
  "vorbis-q3": {
   "residualDb": -31.8,
   "r": 0.9997,
   "status": "ok"
  }
 },
 "jazz-trio": {
  "mp3-128": {
   "residualDb": -10.7,
   "r": 0.9639,
   "status": "ok"
  },
  "mp3-v2": {
   "residualDb": -12.4,
   "r": 0.9747,
   "status": "ok"
  },
  "mp3-320": {
   "residualDb": -16.0,
   "r": 0.989,
   "status": "ok"
  },
  "aac-128": {
   "residualDb": -10.2,
   "r": 0.9611,
   "status": "ok"
  },
  "opus-64": {
   "residualDb": -9.1,
   "r": 0.9468,
   "status": "ok"
  },
  "opus-128": {
   "residualDb": -12.4,
   "r": 0.9762,
   "status": "ok"
  },
  "vorbis-q3": {
   "residualDb": -11.0,
   "r": 0.9658,
   "status": "ok"
  }
 }
};
