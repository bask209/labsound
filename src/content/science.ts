import type { ProseDoc } from './prose';

/**
 * Public methodology (EN/ES). Every number here must come from a recorded test
 * run (docs/science/*, CI logs). Update together with docs/TRACEABILITY.md.
 */
export const SCIENCE: Record<'en' | 'es', ProseDoc> = {
  en: {
    title: 'Open Science',
    lede: 'How LabSound computes every number it shows, what has been verified, and what remains unknown.',
    sections: [
      { h: 'Three different questions', p: [
        'LabSound keeps three answers apart: what can be measured (numbers computed from the samples), what can be visualized (pictures of those numbers, which depend on display choices), and what you can actually hear (only answered by a blind test under your conditions). A large measured difference is not proof of an audible one, and a failed blind test is not proof that two files are identical.',
      ] },
      { h: 'Decoding at the native rate', p: [
        'LabSound’s TypeScript decoders preserve exact integer samples at the file’s native rate for integer PCM and supported lossless integer formats (FLAC, ALAC and WavPack). Floating-point PCM is decoded into a Float32 working buffer. This conversion can change sample values from Float64 WAV files. FLAC frame CRCs and the stored MD5 signature are verified. MP3, AAC, Opus and Vorbis are decoded by the browser inside an offline audio context created at the file’s own sample rate, so the browser does not resample them; declared encoder delay and padding are trimmed only when the file’s timing information is consistent and the decoded frame count confirms it. When the evidence conflicts or is ambiguous, the decoded samples are kept untrimmed and the report says so; cross-correlation then measures the remaining offset.',
        'Lossless decoding is tested against independently generated files: integer sample hashes must match exactly (16, 24 and 32-bit; 44.1, 96 and 192 kHz; mono and stereo; FLAC levels 0 and 8).',
      ] },
      { h: 'Spectra and spectrograms', p: [
        'FFTs are unnormalised forward transforms with periodic windows. Amplitude spectra are one-sided and divided by the window’s coherent gain, so a full-scale sine centred on a bin reads 0 dBFS. Power spectral density uses the window’s energy and the sample rate (FS²/Hz). Spectrogram frames are centred with N/2 zero padding at both ends. Paired views always share the same settings, range and colour scale. The difference view subtracts two magnitude spectrograms in dB and is labelled as such; the spectrogram of the time-domain difference is shown separately.',
      ] },
      { h: 'Loudness and level matching', p: [
        'Loudness follows ITU-R BS.1770-5: K-weighting recomputed for each sample rate, 400 ms blocks with 75% overlap, an absolute gate at −70 LUFS and a relative gate at −10 LU; true peak uses polyphase oversampling. For comparisons, both versions are measured over the same aligned interval, one constant gain is applied (no limiter or compressor), and a common attenuation keeps true peaks at or below −1 dBTP. Loudness is then measured again.',
      ] },
      { h: 'Alignment', p: [
        'Lag is estimated with normalised FFT cross-correlation on the mid signal, with sub-sample refinement and an ambiguity check for periodic or silent material. Positive lag means the candidate is late. For listening, only whole-sample shifts are applied (trimming), so neither signal is interpolated; the fractional remainder is reported. Uncertain or incompatible pairs are excluded from difference views and formal tests.',
      ] },
      { h: 'Blind ABX statistics', p: [
        'The number of trials is fixed before the test. X is assigned independently in each trial with the browser’s cryptographic random generator. There is no feedback until the end. The result is the exact one-sided binomial probability of scoring at least as well by guessing (for example, 15 of 20 gives p ≈ 0.0207 and 14 of 20 gives p ≈ 0.0577), with a Clopper–Pearson 95% confidence interval. All versions play through one identical path, with constant gains and identical 5 ms linear crossfades, so that switching itself cannot reveal X.',
      ] },
      { h: 'Perception and preference experiments', p: [
        'Pitch and gap experiments use two-alternative forced choice with a 2-down-1-up adaptive staircase (Levitt 1971), with a theoretical target of 70.7% correct (1/√2) when the observer’s response pattern is stable. Steps are ×2 until the first two reversals and ×√2 after that; each run stops at 40 trials or 8 reversals, and the estimate is the geometric mean of the last six reversals, all taken at the fine step. Trial-by-trial feedback (right or wrong) is shown after every answer. The staircase unit test simulates 1000 runs per task with these settings and measures bias and spread against a known observer model. Noise stimuli are low-passed at 8 kHz with a 511-tap FIR (measured ≥ 60 dB down at 12 and 20 kHz). The perception exercises play no tone above 16 kHz. The Loudness Illusion uses randomized pairs with a 1 dB level difference implemented as constant attenuation only (−0.5 dB vs −1.5 dB). Results describe one person under declared conditions; they are not clinical measurements or population findings.',
      ] },
      { h: 'How this was verified', p: [
        'Two independent teams worked on the engine: one implemented it, the other wrote reference fixtures with NumPy, SciPy and FFmpeg without seeing the implementation, with tolerances fixed in advance. The current build passes all of them, including: FFT agreement with NumPy within 5·10⁻¹⁰; window gains; spectrum levels within ±0.01 dB; resampler passband within ±0.01 dB and stopband rejection of at least 100 dB at tested ratios; loudness within 0.04 LU and true peak within 0.011 dB of FFmpeg’s ebur128 on generated signals; integer and fractional lag recovery (fractional error ≤ 0.05 samples at high SNR); exact binomial and Clopper–Pearson values.',
      ] },
      { h: 'Known limitations', p: [
        'A browser cannot guarantee or verify bit-perfect output to your DAC, cannot see your system volume or audio effects, and may resample to the device rate. No physical DAC or headphone measurements have been made for this release. Loudness tests cover generated signals and the EBU Tech 3341 cases 1–2; the full EBU conformance suite has not yet been run. Lossy decoding depends on your browser’s decoders. The sample library combines LabSound’s procedurally generated CC0 recordings with excerpts of real recordings. The sample credits list each source and its licence.',
      ], list: [
        'Source code, tests and fixtures: public repository (Apache 2.0).',
        'Sample manifest with encoder versions, exact commands and checksums: /audio/manifest.json.',
      ] },
    ],
  },
  es: {
    title: 'Ciencia abierta',
    lede: 'Cómo calcula LabSound cada número que muestra, qué se verificó y qué sigue sin saberse.',
    sections: [
      { h: 'Tres preguntas distintas', p: [
        'LabSound mantiene separadas tres respuestas: qué se puede medir (números calculados a partir de las muestras), qué se puede visualizar (imágenes de esos números, que dependen de decisiones de representación) y qué puedes oír de verdad (solo lo responde una prueba a ciegas en tus condiciones). Una diferencia medida grande no prueba una diferencia audible, y una prueba a ciegas fallida no prueba que dos archivos sean idénticos.',
      ] },
      { h: 'Decodificación a la frecuencia nativa', p: [
        'Los decodificadores de LabSound, escritos en TypeScript, conservan las muestras enteras exactas a la frecuencia nativa del archivo para PCM entero y los formatos enteros sin pérdida compatibles (FLAC, ALAC y WavPack). El PCM de punto flotante se decodifica en un búfer de trabajo Float32. Esta conversión puede cambiar los valores de las muestras de archivos WAV Float64. Se verifican los CRC de cada trama FLAC y la firma MD5 guardada. MP3, AAC, Opus y Vorbis los decodifica el navegador dentro de un contexto de audio fuera de línea creado a la frecuencia de muestreo del propio archivo, así que el navegador no los remuestrea; el retardo y el relleno declarados del codificador se recortan solo cuando la información de tiempo del archivo es coherente y el número de muestras decodificadas lo confirma. Si los datos se contradicen o son ambiguos, las muestras decodificadas se conservan sin recortar y el informe lo indica; después, la correlación cruzada mide el desfase restante.',
        'La decodificación sin pérdida se prueba con archivos generados de forma independiente: los hashes de las muestras enteras deben coincidir exactamente (16, 24 y 32 bits; 44,1, 96 y 192 kHz; mono y estéreo; FLAC niveles 0 y 8).',
      ] },
      { h: 'Espectros y espectrogramas', p: [
        'Las FFT son transformadas directas sin normalizar, con ventanas periódicas. Los espectros de amplitud son unilaterales y se dividen por la ganancia coherente de la ventana, de modo que una senoidal a escala completa centrada en un bin marca 0 dBFS. La densidad espectral de potencia usa la energía de la ventana y la frecuencia de muestreo (FS²/Hz). Los cuadros del espectrograma están centrados, con relleno de ceros de N/2 en ambos extremos. Las vistas pareadas siempre comparten ajustes, rango y escala de color. La vista de diferencias resta dos espectrogramas de magnitud en dB y así se indica; el espectrograma de la diferencia en el tiempo se muestra por separado.',
      ] },
      { h: 'Sonoridad e igualación de nivel', p: [
        'La sonoridad sigue la ITU-R BS.1770-5: ponderación K recalculada para cada frecuencia de muestreo, bloques de 400 ms con 75 % de superposición, compuerta absoluta en −70 LUFS y relativa en −10 LU; el pico verdadero usa sobremuestreo polifásico. En las comparaciones, ambas versiones se miden sobre el mismo intervalo alineado, se aplica una única ganancia constante (sin limitador ni compresor) y una atenuación común mantiene los picos verdaderos en −1 dBTP o menos. Después se vuelve a medir la sonoridad.',
      ] },
      { h: 'Alineación', p: [
        'El desfase se estima con correlación cruzada normalizada mediante FFT sobre el canal medio, con refinamiento por debajo de una muestra y una verificación de ambigüedad para material periódico o silencioso. Un desfase positivo significa que la versión candidata llega tarde. Para escuchar solo se aplican desplazamientos de muestras enteras (recortes), así que ninguna señal se interpola; el resto fraccionario se informa. Los pares inciertos o incompatibles quedan fuera de las vistas de diferencias y de las pruebas formales.',
      ] },
      { h: 'Estadística de la prueba ABX a ciegas', p: [
        'El número de ensayos se fija antes de la prueba. X se asigna de forma independiente en cada ensayo con el generador aleatorio criptográfico del navegador. No hay retroalimentación hasta el final. El resultado es la probabilidad binomial exacta y unilateral de obtener al menos ese puntaje adivinando (por ejemplo, 15 de 20 da p ≈ 0,0207 y 14 de 20 da p ≈ 0,0577), con un intervalo de confianza del 95 % de Clopper-Pearson. Todas las versiones pasan por una misma ruta, con ganancias constantes y fundidos lineales idénticos de 5 ms, para que el cambio en sí no pueda delatar a X.',
      ] },
      { h: 'Experimentos de percepción y de preferencia', p: [
        'Los experimentos de altura y de pausas usan una elección forzada entre dos alternativas con una escalera adaptativa 2 abajo, 1 arriba (Levitt, 1971), con un objetivo teórico del 70,7 % de aciertos (1/√2) si el patrón de respuestas es estable. Los pasos son ×2 hasta las dos primeras inversiones y ×√2 después; cada ronda termina a los 40 ensayos o las 8 inversiones, y la estimación es la media geométrica de las últimas seis inversiones, todas con el paso fino. Tras cada respuesta se indica si fue correcta. La prueba unitaria de la escalera simula 1000 rondas por tarea con estos parámetros y mide el sesgo y la dispersión frente a un modelo de observador conocido. Los estímulos de ruido se filtran a 8 kHz con un FIR de 511 coeficientes (medido al menos 60 dB por debajo en 12 y 20 kHz). Los ejercicios de percepción no reproducen ningún tono por encima de 16 kHz. La Ilusión de sonoridad usa pares aleatorios con una diferencia de nivel de 1 dB aplicada solo como atenuación constante (−0,5 dB frente a −1,5 dB). Los resultados describen a una persona en condiciones declaradas; no son mediciones clínicas ni hallazgos sobre la población.',
      ] },
      { h: 'Cómo se verificó', p: [
        'Dos equipos independientes trabajaron en el motor: uno lo implementó y el otro escribió referencias con NumPy, SciPy y FFmpeg sin ver la implementación, con tolerancias fijadas de antemano. La versión actual las supera todas, entre ellas: concordancia de la FFT con NumPy dentro de 5·10⁻¹⁰; ganancias de ventana; niveles de espectro dentro de ±0,01 dB; banda de paso del remuestreador dentro de ±0,01 dB y rechazo de banda eliminada de al menos 100 dB en las relaciones probadas; sonoridad dentro de 0,04 LU y pico verdadero dentro de 0,011 dB respecto de ebur128 de FFmpeg en señales generadas; recuperación de desfases enteros y fraccionarios (error fraccionario ≤ 0,05 muestras con SNR alta); valores exactos de la binomial y de Clopper-Pearson.',
      ] },
      { h: 'Limitaciones conocidas', p: [
        'Un navegador no puede garantizar ni verificar que la salida llegue a tu DAC sin cambios en los bits, no puede ver el volumen ni los efectos de audio de tu sistema y puede remuestrear a la frecuencia del dispositivo. En esta versión no se hicieron mediciones físicas de DAC ni de audífonos. Las pruebas de sonoridad cubren señales generadas y los casos 1 y 2 de EBU Tech 3341; todavía no se ejecutó la batería completa de conformidad de la EBU. La decodificación con pérdida depende de los decodificadores de tu navegador. La biblioteca combina grabaciones CC0 generadas por LabSound con fragmentos de grabaciones reales. Los créditos de audio indican la fuente y la licencia de cada grabación.',
      ], list: [
        'Código fuente, pruebas y referencias: repositorio público (Apache 2.0).',
        'Manifiesto de muestras con versiones de codificador, comandos exactos y sumas de verificación: /audio/manifest.json.',
      ] },
    ],
  },
};
