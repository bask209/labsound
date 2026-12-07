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
}
type G = Record<'en' | 'es', Guide>;

export const GUIDES: Record<'guide.flacmp3' | 'guide.abx' | 'guide.spectrogram', G> = {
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
      ctas: [{ route: 'challenge.abx', label: 'Start a blind ABX test' }, { route: 'results', label: 'Review your results' }],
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
      ctas: [{ route: 'challenge.abx', label: 'Empezar una prueba ABX a ciegas' }, { route: 'results', label: 'Revisar tus resultados' }],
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
