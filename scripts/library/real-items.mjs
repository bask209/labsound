// Editorial data for the real-recording library: what each excerpt is good for hearing (EN/ES), licence wording,
// kind (acoustic | historical | electronic | field) and excerpt search start. Licences and hashes live in sources.json.
const CC0 = { licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/legalcode', licenseText: 'Dedicated to the public domain under CC0 1.0 Universal by the rights holder.' };
const PD = { licenseUrl: 'https://creativecommons.org/publicdomain/mark/1.0/', licenseText: 'Public domain (see publicDomainBasis for the legal basis of the sound recording and the composition).' };
const BY3 = { licenseUrl: 'https://creativecommons.org/licenses/by/3.0/', licenseText: 'Creative Commons Attribution 3.0 Unported.' };

export const ITEMS = [
  { id: 'piano-bach-ishizaka', kind: 'acoustic', ...CC0, attribution: 'Kimiko Ishizaka — J.S. Bach, The Art of Fugue, Contrapunctus 1 (CC0, Open Goldberg / Libre Art of the Fugue)',
    concept: { en: 'A concert grand in a real room: hammer attacks, long decays and the hall around them', es: 'Un piano de cola en una sala real: ataques de martillo, decaimientos largos y la sala que los rodea' } },
  { id: 'harpsichord-scarlatti-k10', kind: 'acoustic', ...CC0, attribution: 'D. J. Stith — D. Scarlatti, Sonata K. 10 (CC0)',
    concept: { en: 'Plucked harpsichord strings: bright, dense high harmonics that codecs find hard', es: 'Cuerdas pulsadas de clavecín: armónicos agudos densos y brillantes que a los códecs les cuestan' } },
  { id: 'guitar-spanish-chords-08', kind: 'acoustic', ...CC0, attribution: 'Wilfredor — Spanish guitar chords 08 (CC0)', skipSeconds: 0.2,
    concept: { en: 'Nylon-string guitar chords: string noise, attack and a natural fade', es: 'Acordes de guitarra de nailon: ruido de cuerdas, ataque y un desvanecimiento natural' } },
  { id: 'orchestra-figaro-musopen', kind: 'acoustic', ...PD, attribution: 'Musopen Symphony — W. A. Mozart, Le nozze di Figaro, Overture (public domain, Musopen)',
    concept: { en: 'A full orchestra: many instruments at once, wide dynamics and a real stage', es: 'Una orquesta completa: muchos instrumentos a la vez, dinámica amplia y un escenario real' } },
  { id: 'strings-suk-musopen', kind: 'acoustic', ...PD, attribution: 'Musopen String Quartet — J. Suk, Meditation on St Wenceslas, Op. 35a (public domain, Musopen)',
    concept: { en: 'A string quartet: bow texture, vibrato and the blend of four close-miked instruments', es: 'Un cuarteto de cuerdas: textura del arco, vibrato y la mezcla de cuatro instrumentos captados de cerca' } },
  { id: 'trumpet-figaro-stem', kind: 'acoustic', ...CC0, attribution: 'Musopen Symphony — Figaro session, mono trumpet spot microphone (CC0)',
    concept: { en: 'A mono trumpet spot microphone that also picks up the orchestra. Captured at 96 kHz and 24 bits, with identical left and right channels for LabSound playback at 48 kHz.', es: 'Un micrófono puntual mono de trompeta que también capta la orquesta. Se grabó a 96 kHz y 24 bits, y se reproduce en LabSound a 48 kHz con canales izquierdo y derecho idénticos.' } },
  { id: 'flute-figaro-stem', kind: 'acoustic', ...CC0, attribution: 'Musopen Symphony — Figaro session, mono flute spot microphone (CC0)',
    concept: { en: 'A mono flute spot microphone captures breath, flute harmonics and the orchestra, which is also audible during rests. Captured at 96 kHz and 24 bits, with identical left and right channels for LabSound playback at 48 kHz.', es: 'Un micrófono puntual mono capta el soplo y los armónicos de la flauta, además de la orquesta, que también se oye en las pausas. Se grabó a 96 kHz y 24 bits, y se reproduce en LabSound a 48 kHz con canales izquierdo y derecho idénticos.' } },
  { id: 'violin-bach-bwv1001', kind: 'acoustic', ...CC0, attribution: 'J.S. Bach, Violin Sonata No. 1, Adagio — unnamed violinist, recorded at Goodenough College, London, 2014 (CC0, archive.org)',
    concept: { en: 'Solo violin from a raw 96 kHz stereo microphone pair: bow noise, room and real stereo width', es: 'Violín solo desde un par estéreo de micrófonos a 96 kHz sin procesar: ruido de arco, sala y amplitud estéreo real' } },
  { id: 'jazz-revolution-void', kind: 'electronic', ...BY3, attribution: 'Revolution Void (Jonah Dempcy) — “As We May Think” (CC BY 3.0 Unported). Copyright Jonah Dempcy / Revolution Void Records / Cheshire.',
    credit: {
      text: {
        en: '“As We May Think” by Revolution Void (Jonah Dempcy), from Thread Soul. Copyright Jonah Dempcy / Revolution Void Records / Cheshire. LabSound excerpted, resampled, level-adjusted, faded and re-encoded the recording.',
        es: '«As We May Think», de Revolution Void (Jonah Dempcy), del álbum Thread Soul. Copyright Jonah Dempcy / Revolution Void Records / Cheshire. LabSound seleccionó el fragmento, lo remuestreó, ajustó su nivel, aplicó fundidos y lo recodificó.',
      },
      sourceUrl: 'https://archive.org/details/RevolutionVoid-ThreadSoul2006',
      licenseUrl: { en: BY3.licenseUrl, es: `${BY3.licenseUrl}deed.es` },
      licenseLabel: 'CC BY 3.0 Unported',
    },
    concept: { en: 'Nu-jazz with programmed drums and bass: sharp transients against a sustained groove', es: 'Nu-jazz con batería y bajo programados: transitorios nítidos sobre un ritmo sostenido' } },
  { id: 'electronic-xedone-inter1', kind: 'electronic', note: 'Spectrogram shows block-wise high-frequency patterns that may indicate an earlier lossy encode of this FLAC; not used as a lossless reference.', ...CC0, attribution: 'Xedone — Inter Album, Track 1 (CC0)',
    concept: { en: 'Electronic production: synthetic timbres, stereo effects and dense low end', es: 'Producción electrónica: timbres sintéticos, efectos estéreo y graves densos' } },
  { id: 'ambient-rain-street', kind: 'field', ...CC0, attribution: 'Extemporalist — Urban Street on a Rainy Afternoon (CC0)',
    concept: { en: 'A field recording of rain in a street: noise-like texture with no pitch, hard for lossy codecs', es: 'Una grabación de campo de lluvia en la calle: textura parecida al ruido, sin altura definida, difícil para los códecs con pérdida' } },
  { id: 'tango-de-nava-1907', kind: 'historical', ...PD, attribution: 'Arturo de Nava — “Tango de los negros”, Victor 62206, Buenos Aires 1907 (public domain)', skipSeconds: 4,
    concept: { en: 'A 1907 shellac record: the high frequencies were never captured, so the band limit is natural, not a codec', es: 'Un disco de pizarra de 1907: los agudos nunca se grabaron, así que el límite de banda es natural y no de un códec' } },
  { id: 'voice-clark-belmont-1913', kind: 'historical', ...PD, attribution: 'Helen Clark and Joe Belmont — “On an Afternoon in June”, Victor 17488, 1913 (public domain; Library of Congress National Jukebox transfer)', skipSeconds: 4,
    concept: { en: 'A 1913 acoustic recording of a soprano and a whistler: surface noise and a narrow, horn-shaped frequency range', es: 'Una grabación acústica de 1913 de una soprano y un silbador: ruido de superficie y un rango de frecuencias estrecho, moldeado por la bocina' } },
];
