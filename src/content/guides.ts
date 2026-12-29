/**
 * Practical guides (genuine content for real queries; each links to a working tool).
 * EN and ES are written independently, same facts.
 */
export interface Guide {
  slug: string;
  title: string; description: string; lede: string;
  sections: { h: string; p: string[] }[];
  ctas: { route: string; label: string }[];
  measuredTable?: boolean;
  /** Something to play inside the guide, placed after the section with this index. */
  demo?: { kind: 'compare' | 'volume' | 'cd' | 'detective'; after: number; h: string; p: string };
  /** Where outside figures come from. */
  sources?: { label: string; url: string }[];
}
type G = Record<'en' | 'es', Guide>;

export const GUIDES: Record<'guide.flacmp3' | 'guide.hires' | 'guide.lufs' | 'guide.fakeflac' | 'guide.abx' | 'guide.spectrogram', G> = {
  'guide.flacmp3': {
    en: {
      slug: 'flac-vs-mp3', title: 'FLAC vs MP3: what changes, and can you hear it?',
      description: 'Measured differences between lossless FLAC and MP3, AAC, Opus and Vorbis on eight recordings, how to read them, and how to test your own ears with a blind ABX test.',
      lede: 'FLAC keeps every sample; MP3 throws information away. That part is certain. Whether you can hear the difference depends on the music, the bitrate, the encoder, your equipment and you — so here is what we measured, and how to find out for yourself.',
      sections: [
        { h: 'Lossless and lossy in one paragraph', p: ['FLAC is lossless: decoding gives back exactly the original samples, which LabSound verifies with checksums. MP3, AAC, Opus and Vorbis are lossy: they use a model of hearing to spend fewer bits on details you are less likely to notice.'] },
        { h: 'What we measured', p: ['For each recording we encoded the same 24-bit FLAC master with FFmpeg, decoded it in the browser, aligned it to the sample and matched loudness (ITU-R BS.1770). The table shows how large the remaining waveform difference is, relative to the music. Lower (more negative) means closer to the original.', 'Two patterns stand out. Tonal material (piano, sweeps) comes very close at high bitrates: MP3 320 reaches −76 dB on piano. Noise-like material (cymbals, the jazz ride) keeps a large waveform difference at every bitrate — even MP3 320 is only −8 dB on brushed cymbals — because codecs preserve the energy of noise, not its exact waveform.'] },
        { h: 'Measured is not the same as audible', p: ['A big waveform difference does not prove you would hear anything, and a small one does not prove you would not. Masking, level and context decide that. The only way to answer “can I hear it?” is a blind test, under your own conditions, with a fixed number of trials decided in advance.'] },
        { h: 'How to test it yourself', p: ['Use the blind ABX test with our recordings or with two versions of your own music. Matching loudness first matters: even a 1 dB level difference is often heard as “better quality”. A result that is not significant does not prove the files sound the same; a significant one applies to that music, encoder and equipment.'] },
      ],
      ctas: [{ route: 'challenge.abx', label: 'Take the blind ABX test' }, { route: 'exhibit.lossy', label: 'See and hear the differences' }, { route: 'lab', label: 'Analyze your own files' }],
      measuredTable: true,
      demo: { kind: 'compare', after: 0, h: 'Hear one right now', p: 'Play both, then say which one was compressed.' },
    },
    es: {
      slug: 'flac-vs-mp3', title: 'FLAC frente a MP3: qué cambia y si puedes oírlo',
      description: 'Diferencias medidas entre FLAC sin pérdida y MP3, AAC, Opus y Vorbis en ocho grabaciones, cómo interpretarlas y cómo poner a prueba tus oídos con una prueba ABX a ciegas.',
      lede: 'FLAC conserva cada muestra; MP3 descarta información. Eso es seguro. Que puedas oír la diferencia depende de la música, la tasa de bits, el codificador, tu equipo y de ti; aquí tienes lo que medimos y cómo comprobarlo por tu cuenta.',
      sections: [
        { h: 'Sin pérdida y con pérdida en un párrafo', p: ['FLAC es sin pérdida: al decodificarlo se recuperan exactamente las muestras originales, algo que LabSound verifica con sumas de comprobación. MP3, AAC, Opus y Vorbis son con pérdida: usan un modelo auditivo para gastar menos bits en los detalles que es menos probable que notes.'] },
        { h: 'Lo que medimos', p: ['Para cada grabación codificamos el mismo máster FLAC de 24 bits con FFmpeg, lo decodificamos en el navegador, lo alineamos con precisión de una muestra e igualamos la sonoridad (ITU-R BS.1770). La tabla muestra qué tan grande es la diferencia de forma de onda que queda, en relación con la música. Más bajo (más negativo) significa más cerca del original.', 'Hay dos patrones claros. El material tonal (piano, barridos) se acerca mucho con tasas de bits altas: MP3 320 llega a −76 dB en el piano. El material parecido al ruido (platillos, el ride del jazz) mantiene una diferencia grande con cualquier tasa —incluso MP3 320 queda en −8 dB con los platillos con escobillas—, porque los códecs conservan la energía del ruido, no su forma de onda exacta.'] },
        { h: 'Lo medido no es lo mismo que lo audible', p: ['Una diferencia grande de forma de onda no prueba que oirías algo, y una pequeña no prueba que no lo oirías. Eso lo deciden el enmascaramiento, el nivel y el contexto. La única forma de responder «¿lo puedo oír?» es una prueba a ciegas, en tus propias condiciones, con un número de ensayos fijado de antemano.'] },
        { h: 'Cómo comprobarlo por tu cuenta', p: ['Usa la prueba ABX a ciegas con nuestras grabaciones o con dos versiones de tu propia música. Igualar primero la sonoridad importa: incluso 1 dB de diferencia suele percibirse como «mejor calidad». Un resultado no significativo no prueba que los archivos suenen igual; uno significativo vale para esa música, ese codificador y ese equipo.'] },
      ],
      ctas: [{ route: 'challenge.abx', label: 'Hacer la prueba ABX a ciegas' }, { route: 'exhibit.lossy', label: 'Ver y escuchar las diferencias' }, { route: 'lab', label: 'Analizar tus propios archivos' }],
      measuredTable: true,
      demo: { kind: 'compare', after: 0, h: 'Escucha una ahora mismo', p: 'Reproduce las dos y di cuál se comprimió.' },
    },
  },
  'guide.hires': {
    en: {
      slug: 'hi-res-vs-cd', title: 'Hi-res audio vs CD: can you hear 24-bit and 96 kHz?',
      description: 'What 24-bit and 96 kHz add over CD quality, what blind listening studies found, why a hi-res album can still sound different, and a game that lets you try it now.',
      lede: 'CD quality is 16 bits at 44.1 kHz. Hi-res files go beyond that, often 24 bits at 96 kHz. The extra numbers are real. Whether they change what you hear is a separate question, and one you can test.',
      sections: [
        { h: 'What the two numbers do', p: ['Bits set the noise floor. With 16 bits it sits about 96 dB below the loudest possible sound; with 24 bits, about 144 dB below, lower than the noise of any playback equipment. The sample rate sets the highest pitch that can be stored: just under half the rate. That is 22.05 kHz for a CD and 48 kHz for a 96 kHz file.', 'Young, healthy ears hear up to roughly 20 kHz, and that limit falls with age. So a CD already covers the pitches people hear. More bits and more samples do not make the picture “smoother” in between: below the limit, the original wave is rebuilt, not a staircase.'] },
        { h: 'What blind tests found', p: ['In a 2007 study, listeners compared hi-res discs with the same signal passed through a CD-quality recorder. They were right 276 times out of 554, or 49.8%: the same as guessing. With the volume turned up well past normal on very quiet passages, the CD noise floor could be heard.', 'A 2016 review pooled 18 studies and over 12,000 trials, and found 52.3% correct answers. That is a small effect, but larger than luck explains. Listeners who had been trained first did better, around 60%. The review could not say what they were hearing.', 'So the fair summary is: under some conditions some people can tell, barely. It is not the obvious step up that the labels suggest.'] },
        { h: 'Why a hi-res album can still sound better', p: ['Often it is a different master. A new release may be mixed, equalized or compressed in another way, and that is easy to hear in any format. A small difference in volume does the same: the louder version tends to win.', 'To compare the formats alone, start from the hi-res file and make the CD-quality version yourself, then match the volume. The game above does exactly that.'] },
        { h: 'Where the extra bits do help', p: ['In the studio. Recording with 24 bits leaves room for unexpected peaks, and editing in high resolution keeps rounding errors far below the music. For listening at home, a good master at CD quality is a sound choice, and the files are several times smaller.'] },
      ],
      demo: { kind: 'cd', after: 1, h: 'Try it: which one is the CD?', p: 'Your browser makes a true CD-quality copy of each recording. Afterwards you can see what changed and hear it raised.' },
      ctas: [{ route: 'challenge.abx', label: 'Test your own two versions blind' }, { route: 'exhibit.microscope', label: 'See bits and samples up close' }],
      sources: [
        { label: 'Meyer and Moran (2007), “Audibility of a CD-Standard A/D/A Loop Inserted into High-Resolution Audio Playback”, Journal of the AES 55(9)', url: 'https://aes2.org/publications/elibrary-page/?id=14195' },
        { label: 'The 276 of 554 figure, as reported by Mix magazine', url: 'https://www.mixonline.com/recording/emperors-new-sampling-rate-365968' },
        { label: 'Reiss (2016), “A Meta-Analysis of High Resolution Audio Perceptual Evaluation”, Journal of the AES 64(6)', url: 'https://aes2.org/publications/elibrary-page/?id=18296' },
        { label: 'The 52.3% figure, as reported by Scientific American', url: 'https://www.scientificamerican.com/podcast/episode/human-ears-can-hear-better-than-cd-quality-just-barely/' },
      ],
    },
    es: {
      slug: 'alta-resolucion-vs-cd', title: 'Audio de alta resolución o CD: ¿se oyen los 24 bits y los 96 kHz?',
      description: 'Qué añaden 24 bits y 96 kHz a la calidad de CD, qué encontraron los estudios a ciegas, por qué un álbum en alta resolución puede sonar distinto y un juego para probarlo ya.',
      lede: 'La calidad de CD son 16 bits a 44,1 kHz. Los archivos de alta resolución van más allá, a menudo con 24 bits a 96 kHz. Esos números de más son reales. Que cambien lo que oyes es otra pregunta, y puedes ponerla a prueba.',
      sections: [
        { h: 'Qué hace cada número', p: ['Los bits fijan el ruido de fondo. Con 16 bits queda unos 96 dB por debajo del sonido más fuerte posible; con 24, unos 144 dB por debajo, menos que el ruido de cualquier equipo. La frecuencia de muestreo fija el sonido más agudo que se puede guardar: algo menos de la mitad. Son 22,05 kHz en un CD y 48 kHz en un archivo de 96 kHz.', 'Un oído joven y sano llega a unos 20 kHz, y ese límite baja con la edad. Un CD ya cubre, entonces, los tonos que oímos. Más bits y más muestras no hacen el sonido «más suave» entre muestra y muestra: por debajo del límite se reconstruye la onda original, no una escalera.'] },
        { h: 'Qué encontraron las pruebas a ciegas', p: ['En un estudio de 2007 se compararon discos de alta resolución con la misma señal pasada por una grabadora de calidad CD. Hubo 276 aciertos en 554 intentos, un 49,8 %: lo mismo que adivinar. Al subir el volumen muy por encima de lo normal en pasajes muy silenciosos, sí se podía oír el ruido de fondo del CD.', 'Una revisión de 2016 reunió 18 estudios y más de 12 000 intentos, con un 52,3 % de aciertos. Es un efecto pequeño, pero mayor de lo que explica la suerte. A quienes entrenaron antes les fue mejor: cerca del 60 %. La revisión no pudo decir qué era lo que oían.', 'El resumen justo es este: en ciertas condiciones, algunas personas notan la diferencia, y por poco. No es el gran salto que sugieren las etiquetas.'] },
        { h: 'Por qué un álbum en alta resolución puede sonar mejor', p: ['Muchas veces es otro máster. Una edición nueva puede tener otra mezcla, otra ecualización u otra compresión, y eso se oye con facilidad en cualquier formato. Una pequeña diferencia de volumen hace lo mismo: la versión más fuerte suele ganar.', 'Para comparar solo los formatos, parte del archivo de alta resolución, crea tú la versión de CD e iguala el volumen. Es justo lo que hace el juego de arriba.'] },
        { h: 'Dónde sí ayudan los bits de más', p: ['En el estudio. Grabar con 24 bits deja margen para picos inesperados, y editar en alta resolución mantiene los errores de redondeo muy por debajo de la música. Para escuchar en casa, un buen máster en calidad de CD es una gran opción, y los archivos ocupan varias veces menos.'] },
      ],
      demo: { kind: 'cd', after: 1, h: 'Pruébalo: ¿cuál es el CD?', p: 'Tu navegador crea una copia con calidad de CD real de cada grabación. Después puedes ver qué cambió y oírlo aumentado.' },
      ctas: [{ route: 'challenge.abx', label: 'Compara tus dos versiones a ciegas' }, { route: 'exhibit.microscope', label: 'Mira de cerca los bits y las muestras' }],
      sources: [
        { label: 'Meyer y Moran (2007), «Audibility of a CD-Standard A/D/A Loop Inserted into High-Resolution Audio Playback», Journal of the AES 55(9), en inglés', url: 'https://aes2.org/publications/elibrary-page/?id=14195' },
        { label: 'La cifra de 276 de 554, según la revista Mix, en inglés', url: 'https://www.mixonline.com/recording/emperors-new-sampling-rate-365968' },
        { label: 'Reiss (2016), «A Meta-Analysis of High Resolution Audio Perceptual Evaluation», Journal of the AES 64(6), en inglés', url: 'https://aes2.org/publications/elibrary-page/?id=18296' },
        { label: 'La cifra del 52,3 %, según Scientific American, en inglés', url: 'https://www.scientificamerican.com/podcast/episode/human-ears-can-hear-better-than-cd-quality-just-barely/' },
      ],
    },
  },
  'guide.lufs': {
    en: {
      slug: 'what-is-lufs', title: 'What is LUFS, and why are some songs louder than others?',
      description: 'LUFS explained in plain words: how loudness is measured, why streaming apps turn songs up or down, what −14 LUFS means, and how to measure your own files for free.',
      lede: 'LUFS is a number for how loud a recording sounds, not how high its peaks reach. Streaming apps use it to play every song at a similar volume.',
      sections: [
        { h: 'Peaks are not loudness', p: ['A single drum hit can reach full scale in a quiet song. A dense song can stay below that peak and still sound much louder, because it is strong all the time. LUFS follows the average instead: it weights low and high pitches roughly as ears do, ignores the silent parts, and gives one number for the whole recording.', 'Numbers are negative, and closer to zero is louder. One LUFS step is one decibel, so a song at −8 LUFS is 6 dB louder than one at −14.'] },
        { h: 'What streaming apps do with it', p: ['Spotify adjusts songs to about −14 LUFS while they play. Louder songs are simply turned down. Quieter ones are turned up, but only as far as their peaks leave room. When you play an album in order, the whole album moves together, so its quiet songs stay quiet. Apple Music has a similar setting called Sound Check.', 'This is why making a master as loud as possible gains little there: the app turns it back down, and the squashed peaks remain.'] },
        { h: 'Why volume matters when you compare', p: ['A slightly louder copy often sounds “better”: clearer, fuller, more detailed. The game above shows how small that step can be. If you compare two headphones, two files or two apps without matching the volume, you may only be picking the louder one.'] },
        { h: 'Measure your own files', p: ['Open a song in the Audio Lab to see its LUFS, its true peak and its range. The file stays on your device. For music you are releasing, treat −14 as a playback level, not a rule: pick the loudness that suits the song, and leave about 1 dB below full scale so that compression has room.'] },
      ],
      demo: { kind: 'volume', after: 1, h: 'Try it: which one sounds better?', p: 'Two versions, five rounds. Afterwards you see what was really different.' },
      ctas: [{ route: 'lab', label: 'Measure one of your songs' }, { route: 'exhibit.loudness', label: 'Visit the Loudness room' }],
      sources: [
        { label: 'Spotify for Artists, “Loudness normalization”', url: 'https://support.spotify.com/artists/article/loudness-normalization/' },
        { label: 'Apple Support, “If music in Apple Music sounds quiet”', url: 'https://support.apple.com/109331' },
        { label: 'ITU-R BS.1770, the measurement standard', url: 'https://www.itu.int/rec/R-REC-BS.1770' },
      ],
    },
    es: {
      slug: 'que-son-los-lufs', title: '¿Qué son los LUFS y por qué unas canciones suenan más fuerte que otras?',
      description: 'Los LUFS en palabras sencillas: cómo se mide la sonoridad, por qué las apps suben o bajan las canciones, qué significa −14 LUFS y cómo medir gratis tus propios archivos.',
      lede: 'Los LUFS son un número que dice qué tan fuerte suena una grabación, no qué tan alto llegan sus picos. Las apps de música los usan para que todas las canciones suenen a un volumen parecido.',
      sections: [
        { h: 'Los picos no son la sonoridad', p: ['Un solo golpe de batería puede llegar al máximo en una canción tranquila. Una canción densa puede quedarse por debajo de ese pico y sonar mucho más fuerte, porque lo es todo el tiempo. Los LUFS siguen el promedio: dan a graves y agudos un peso parecido al que les da el oído, ignoran los silencios y resumen toda la grabación en un número.', 'Son números negativos, y más cerca de cero es más fuerte. Un LUFS equivale a un decibelio: una canción a −8 LUFS suena 6 dB más fuerte que otra a −14.'] },
        { h: 'Qué hacen con ellos las apps', p: ['Spotify ajusta las canciones a unos −14 LUFS mientras suenan. Las más fuertes simplemente se bajan. Las más suaves se suben, pero solo hasta donde lo permiten sus picos. Si escuchas un álbum en orden, se mueve completo, y sus canciones suaves siguen siendo suaves. Apple Music tiene un ajuste parecido llamado Ajuste de volumen.', 'Por eso hacer un máster lo más fuerte posible sirve de poco ahí: la app lo vuelve a bajar, y los picos aplastados se quedan.'] },
        { h: 'Por qué importa el volumen al comparar', p: ['Una copia un poco más fuerte suele parecer «mejor»: más clara, más llena, con más detalle. El juego de arriba muestra lo pequeño que puede ser ese paso. Si comparas dos audífonos, dos archivos o dos apps sin igualar el volumen, quizá solo estés eligiendo el que suena más fuerte.'] },
        { h: 'Mide tus propios archivos', p: ['Abre una canción en el Laboratorio de audio para ver sus LUFS, su pico verdadero y su rango. El archivo no sale de tu dispositivo. Si vas a publicar música, toma −14 como un nivel de reproducción, no como una regla: elige la sonoridad que le va bien a la canción y deja cerca de 1 dB libre para que la compresión tenga margen.'] },
      ],
      demo: { kind: 'volume', after: 1, h: 'Pruébalo: ¿cuál suena mejor?', p: 'Dos versiones, cinco rondas. Al final ves qué cambiaba de verdad.' },
      ctas: [{ route: 'lab', label: 'Mide una de tus canciones' }, { route: 'exhibit.loudness', label: 'Visita la sala de sonoridad' }],
      sources: [
        { label: 'Spotify for Artists, sobre la normalización de sonoridad', url: 'https://support.spotify.com/artists/article/loudness-normalization/' },
        { label: 'Soporte técnico de Apple, sobre la música que suena baja en Apple Music', url: 'https://support.apple.com/es-lamr/109331' },
        { label: 'ITU-R BS.1770, la norma de medición', url: 'https://www.itu.int/rec/R-REC-BS.1770' },
      ],
    },
  },
  'guide.fakeflac': {
    en: {
      slug: 'fake-flac', title: 'Is my FLAC really lossless? How to spot a fake',
      description: 'A FLAC made from an MP3 is still missing what the MP3 removed. How to read the cut-off in a spectrum, why it is a clue and not proof, and how to check a file without uploading it.',
      lede: 'FLAC keeps whatever it is given. If someone converts an MP3 to FLAC, the file grows, but nothing that the MP3 removed comes back. There is often a trace, and you can learn to look for it.',
      sections: [
        { h: 'The usual trace', p: ['To save space, many lossy encoders drop the highest pitches. In a spectrum, the sound then ends in a steep edge. In our own recordings, AAC at 128 kbps usually ends between 17.5 and 19 kHz, and MP3 at 320 kbps between 20 and 21 kHz. A lossless master usually carries on to the limit of the file, 22 kHz for CD quality.'] },
        { h: 'Why an edge is not proof', p: ['Old tapes, some microphones, synthesizers and mastering choices also end early. Quiet or dark music may have little up there in the first place. And it works the other way: a high-bitrate file can keep nearly everything, so a clean spectrum does not prove that a file was always lossless.', 'What helps is a comparison. If you can get a copy from a trusted source, such as your own CD, compare the two: a real difference is stronger evidence than any single picture.'] },
        { h: 'Check your file', p: ['Open it in the Audio Lab. It shows how the file is stored and where the sound ends, and it can look for signs of past lossy encoding. That check is careful on purpose: it often answers “inconclusive”, and that never means “clean”. Your file is read on your own device and is not uploaded.'] },
        { h: 'Does it matter?', p: ['If you paid for lossless, yes: you should get what you paid for. For listening, it depends. A good 320 kbps file is hard to tell from the original, even when the spectrum shows the cut. A blind test tells you whether you hear it.'] },
      ],
      demo: { kind: 'detective', after: 1, h: 'Practise on five cases', p: 'Look at where the sound ends, then name the suspect. Sometimes the right answer is that there is not enough evidence.' },
      ctas: [{ route: 'lab', label: 'Check one of your files' }, { route: 'guide.flacmp3', label: 'FLAC vs MP3: what changes' }],
    },
    es: {
      slug: 'flac-falso', title: '¿Mi FLAC es realmente sin pérdida? Cómo detectar uno falso',
      description: 'A un FLAC creado desde un MP3 le sigue faltando lo que el MP3 quitó. Cómo leer el corte en un espectro, por qué es una pista y no una prueba, y cómo revisar un archivo sin subirlo.',
      lede: 'FLAC conserva lo que le den. Si alguien convierte un MP3 en FLAC, el archivo crece, pero no vuelve nada de lo que el MP3 quitó. A menudo queda un rastro, y puedes aprender a buscarlo.',
      sections: [
        { h: 'El rastro habitual', p: ['Para ahorrar espacio, muchos codificadores con pérdida eliminan los tonos más agudos. En el espectro, el sonido termina entonces en un borde abrupto. En nuestras grabaciones, AAC a 128 kbps suele terminar entre 17,5 y 19 kHz, y MP3 a 320 kbps entre 20 y 21 kHz. Un máster sin pérdida suele seguir hasta el límite del archivo: 22 kHz con calidad de CD.'] },
        { h: 'Por qué un borde no es una prueba', p: ['Las cintas antiguas, algunos micrófonos, los sintetizadores y ciertas decisiones de masterización también terminan antes. Una música suave u oscura puede tener poco ahí arriba desde el principio. Y también pasa al revés: un archivo con una tasa de bits alta puede conservar casi todo, así que un espectro limpio no demuestra que siempre fue sin pérdida.', 'Lo que ayuda es comparar. Si puedes conseguir una copia de una fuente confiable, como tu propio CD, compara las dos: una diferencia real pesa más que cualquier imagen aislada.'] },
        { h: 'Revisa tu archivo', p: ['Ábrelo en el Laboratorio de audio. Muestra cómo está guardado y dónde termina el sonido, y puede buscar señales de una compresión con pérdida anterior. Esa revisión es prudente a propósito: muchas veces responde «no concluyente», y eso nunca significa «limpio». El archivo se lee en tu dispositivo y no se sube.'] },
        { h: '¿Importa?', p: ['Si pagaste por música sin pérdida, sí: deberías recibir lo que pagaste. Para escuchar, depende. Un buen archivo a 320 kbps es difícil de distinguir del original, aunque el espectro muestre el corte. Una prueba a ciegas te dice si tú lo oyes.'] },
      ],
      demo: { kind: 'detective', after: 1, h: 'Practica con cinco casos', p: 'Mira dónde termina el sonido y nombra al sospechoso. A veces la respuesta correcta es que faltan pruebas.' },
      ctas: [{ route: 'lab', label: 'Revisa uno de tus archivos' }, { route: 'guide.flacmp3', label: 'FLAC frente a MP3: qué cambia' }],
    },
  },
  'guide.abx': {
    en: {
      slug: 'blind-abx-test', title: 'How a blind ABX listening test works',
      description: 'What an ABX test is, why the number of trials must be fixed in advance, how the p-value is computed, and what a result can and cannot prove. Free, in your browser.',
      lede: 'In an ABX test you hear A and B, then an unknown X that is secretly one of them. If you can identify X reliably over many trials, you can tell A and B apart — under those conditions.',
      sections: [
        { h: 'The protocol', p: ['X is assigned to A or B at random in every trial, independently of the previous ones. You do not get feedback until the end. Both versions play through the same path with matched loudness, and switching between them is identical every time, so nothing but the sound itself can give the answer away.'] },
        { h: 'Why the number of trials is fixed first', p: ['If you stop as soon as the score looks good, chance alone will eventually produce an impressive-looking run. Deciding N in advance keeps the statistics honest. LabSound locks N before the first trial.'] },
        { h: 'Reading the result', p: ['The p-value is the probability of scoring at least as well by pure guessing: with 20 trials, 15 correct gives p ≈ 0.021 and 14 correct gives p ≈ 0.058. It is not the probability that you were guessing. A non-significant result does not prove the versions sound identical, and repeating tests until one “passes” inflates false positives.'] },
        { h: 'A null test keeps everyone honest', p: ['LabSound can run a test where A and B are bit-identical. If you score clearly above chance there, something other than the audio is leaking the answer. Expect about 50 %.'] },
      ],
      ctas: [{ route: 'challenge.abx', label: 'Start a blind ABX test' }, { route: 'soundCheck', label: 'Check your headphones first' }, { route: 'results', label: 'Review your results' }],
    },
    es: {
      slug: 'prueba-abx-a-ciegas', title: 'Cómo funciona una prueba de escucha ABX a ciegas',
      description: 'Qué es una prueba ABX, por qué el número de ensayos debe fijarse de antemano, cómo se calcula el valor p y qué puede y no puede probar un resultado. Gratis, en tu navegador.',
      lede: 'En una prueba ABX escuchas A y B, y luego una X desconocida que en secreto es una de las dos. Si puedes identificar X de forma confiable en muchos ensayos, puedes distinguir A de B, en esas condiciones.',
      sections: [
        { h: 'El protocolo', p: ['X se asigna a A o B al azar en cada ensayo, de forma independiente de los anteriores. No sabrás si acertaste hasta el final. Ambas versiones pasan por la misma ruta con la sonoridad igualada, y el cambio entre ellas es idéntico cada vez, así que nada más que el propio sonido puede revelar la respuesta.'] },
        { h: 'Por qué el número de ensayos se fija primero', p: ['Si te detienes en cuanto el puntaje se ve bien, tarde o temprano el azar producirá una racha que parece impresionante. Fijar N de antemano mantiene honesta la estadística. LabSound bloquea N antes del primer ensayo.'] },
        { h: 'Cómo leer el resultado', p: ['El valor p es la probabilidad de obtener al menos ese puntaje adivinando: con 20 ensayos, 15 aciertos dan p ≈ 0,021 y 14 aciertos dan p ≈ 0,058. No es la probabilidad de que hayas adivinado. Un resultado no significativo no prueba que las versiones suenen idénticas, y repetir pruebas hasta que una «salga bien» aumenta los falsos positivos.'] },
        { h: 'Una prueba nula mantiene la honestidad', p: ['LabSound puede hacer una prueba en la que A y B son idénticas bit a bit. Si ahí aciertas claramente por encima del azar, algo distinto del audio está revelando la respuesta. Lo esperable es alrededor del 50 %.'] },
      ],
      ctas: [{ route: 'challenge.abx', label: 'Empezar una prueba ABX a ciegas' }, { route: 'soundCheck', label: 'Prueba antes tus audífonos' }, { route: 'results', label: 'Revisar tus resultados' }],
    },
  },
  'guide.spectrogram': {
    en: {
      slug: 'what-is-a-spectrogram', title: 'What is a spectrogram, and how do you read one?',
      description: 'A practical guide to audio spectrograms: time, frequency and level axes, FFT size and resolution, windows, and what a spectrogram cannot tell you. With a live analyzer.',
      lede: 'A spectrogram is a picture of sound: time runs left to right, frequency rises upward, and brightness shows how strong each frequency is at each moment.',
      sections: [
        { h: 'How it is made', p: ['The signal is cut into short overlapping blocks. Each block is multiplied by a smooth window and analyzed with a Fast Fourier Transform. Each column of the image is one block; each row is one frequency bin, spaced sample rate ÷ FFT size apart.'] },
        { h: 'The resolution trade-off', p: ['For steady tones, a longer block separates nearby pitches better but blurs quick events (a pitch that glides within the block smears instead); a shorter one shows attacks sharply but smears pitch. At 48 kHz, a 2048-sample block lasts 42.7 ms and the bins are 23.4 Hz apart. The time between frames depends on the hop in samples. How close two tones can be and still show as separate peaks also depends on the window shape and the tones’ relative levels.'] },
        { h: 'What to look for', p: ['Horizontal lines are steady tones and their harmonics. Vertical streaks are attacks: drums, consonants, plucks. A sharp shelf near the top can mean the audio was low-passed — by a lossy encoder, or simply by the recording chain, so it is a clue, not proof.'] },
        { h: 'What a spectrogram cannot show', p: ['How loud it sounds to you, what masks what, and how your headphones and room change it. The colour scale also changes how dramatic differences look, so compare two spectrograms only with identical settings and scale.'] },
      ],
      ctas: [{ route: 'exhibit.frequency', label: 'Open the live spectrogram' }, { route: 'lab', label: 'Analyze your own file' }],
    },
    es: {
      slug: 'que-es-un-espectrograma', title: '¿Qué es un espectrograma y cómo se lee?',
      description: 'Guía práctica sobre espectrogramas de audio: ejes de tiempo, frecuencia y nivel, tamaño de la FFT y resolución, ventanas y lo que un espectrograma no puede mostrar. Con un analizador en vivo.',
      lede: 'Un espectrograma es una imagen del sonido: el tiempo avanza de izquierda a derecha, la frecuencia aumenta hacia arriba y el brillo indica qué tan fuerte está cada frecuencia en cada momento.',
      sections: [
        { h: 'Cómo se construye', p: ['La señal se corta en bloques cortos que se superponen. Cada bloque se multiplica por una ventana suave y se analiza con una transformada rápida de Fourier. Cada columna de la imagen es un bloque y cada fila es un bin de frecuencia, separados por frecuencia de muestreo ÷ tamaño de la FFT.'] },
        { h: 'El compromiso de resolución', p: ['Con tonos estables, un bloque más largo separa mejor alturas cercanas pero difumina los eventos rápidos (una altura que se desliza dentro del bloque se difumina); uno más corto muestra los ataques con nitidez pero difumina la altura. A 48 kHz, un bloque de 2048 muestras dura 42,7 ms y los bins están separados por 23,4 Hz. El tiempo entre ventanas depende del salto en muestras. Lo cerca que pueden estar dos tonos y aun así verse como picos separados también depende de la forma de la ventana y del nivel de un tono respecto al otro.'] },
        { h: 'Qué buscar', p: ['Las líneas horizontales son tonos estables y sus armónicos. Las franjas verticales son ataques: baterías, consonantes, punteos. Un corte nítido cerca de la parte superior puede indicar que el audio pasó por un filtro pasa bajos —de un codificador con pérdida o simplemente de la cadena de grabación—, así que es una pista, no una prueba.'] },
        { h: 'Lo que un espectrograma no puede mostrar', p: ['Qué tan fuerte te suena, qué enmascara a qué y cómo lo cambian tus audífonos y tu habitación. La escala de color también cambia qué tan dramáticas se ven las diferencias, así que compara dos espectrogramas solo con los mismos ajustes y la misma escala.'] },
      ],
      ctas: [{ route: 'exhibit.frequency', label: 'Abrir el espectrograma en vivo' }, { route: 'lab', label: 'Analizar tu propio archivo' }],
    },
  },
};
