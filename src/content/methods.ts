/**
 * Method cards (Investigate depth). Every value here must match the code and
 * the tests listed under `verify`. Equations are MathML (language-neutral).
 */
const REPO = 'https://github.com/bask209/labsound/blob/main/';
export interface MethodCard {
  equations: { mathml: string; label: { en: string; es: string } }[];
  params: { name: { en: string; es: string }; value: string | { en: string; es: string } }[];
  verify: { path: string; what: { en: string; es: string } }[];
  limits: { en: string[]; es: string[] };
}
// Single-letter <mi> would be remapped to Unicode math-italic code points that many system fonts lack
// (rendered as tofu). Force mathvariant="normal" and italicise with CSS instead — works with any font.
const m = (s: string) => `<math display="block">${s.replace(/<mi>([^<])<\/mi>/gu, '<mi mathvariant="normal" class="v">$1</mi>')}</math>`;
const L = (en: string, es: string) => ({ en, es });

export const METHODS: Record<string, MethodCard> = {
  fourier: {
    equations: [
      { label: L('Fourier series used by the synthesizer', 'Serie de Fourier que usa el sintetizador'), mathml: m('<mi>x</mi><mo>(</mo><mi>t</mi><mo>)</mo><mo>=</mo><munderover><mo>∑</mo><mrow><mi>n</mi><mo>=</mo><mn>1</mn></mrow><mi>H</mi></munderover><msub><mi>a</mi><mi>n</mi></msub><mi>sin</mi><mo>(</mo><mn>2</mn><mi>π</mi><mi>n</mi><msub><mi>f</mi><mn>0</mn></msub><mi>t</mi><mo>+</mo><msub><mi>φ</mi><mi>n</mi></msub><mo>)</mo><mo>,</mo><mspace width="1em"/><mi>n</mi><msub><mi>f</mi><mn>0</mn></msub><mo>&lt;</mo><mi>min</mi><mo>(</mo><mn>20</mn><mtext> kHz</mtext><mo>,</mo><msub><mi>f</mi><mi>s</mi></msub><mo>/</mo><mn>2</mn><mo>)</mo>') },
      { label: L('Square wave coefficients (odd n)', 'Coeficientes de la onda cuadrada (n impar)'), mathml: m('<msub><mi>a</mi><mi>n</mi></msub><mo>=</mo><mfrac><mn>4</mn><mrow><mi>π</mi><mi>n</mi></mrow></mfrac><mo>,</mo><mspace width="1em"/><msub><mi>φ</mi><mi>n</mi></msub><mo>=</mo><mn>0</mn>') },
      { label: L('Gibbs limit for the truncated square-wave series (fraction of the jump)', 'Límite de Gibbs para la serie truncada de la onda cuadrada (fracción del salto)'), mathml: m('<munder><mo>lim</mo><mrow><mi>H</mi><mo>→</mo><mi>∞</mi></mrow></munder><mfrac><mrow><mo>max</mo><msub><mi>S</mi><mi>H</mi></msub><mo>−</mo><mn>1</mn></mrow><mn>2</mn></mfrac><mo>=</mo><mfrac><mrow><mtext>Si</mtext><mo>(</mo><mi>π</mi><mo>)</mo></mrow><mi>π</mi></mfrac><mo>−</mo><mfrac><mn>1</mn><mn>2</mn></mfrac><mo>≈</mo><mn>0.0895</mn>') },
      { label: L('DFT and amplitude scaling shown in the leakage lab', 'DFT y escala de amplitud del laboratorio de fuga'), mathml: m('<mi>X</mi><mo>[</mo><mi>k</mi><mo>]</mo><mo>=</mo><munderover><mo>∑</mo><mrow><mi>n</mi><mo>=</mo><mn>0</mn></mrow><mrow><mi>N</mi><mo>−</mo><mn>1</mn></mrow></munderover><mi>w</mi><mo>[</mo><mi>n</mi><mo>]</mo><mi>x</mi><mo>[</mo><mi>n</mi><mo>]</mo><msup><mi>e</mi><mrow><mo>−</mo><mi>i</mi><mn>2</mn><mi>π</mi><mi>k</mi><mi>n</mi><mo>/</mo><mi>N</mi></mrow></msup><mo>,</mo><mspace width="1em"/><msub><mi>A</mi><mi>k</mi></msub><mo>=</mo><mfrac><mrow><mn>2</mn><mo>|</mo><mi>X</mi><mo>[</mo><mi>k</mi><mo>]</mo><mo>|</mo></mrow><mrow><mstyle displaystyle="false"><munderover><mo>∑</mo><mi>n</mi><mrow/></munderover></mstyle><mi>w</mi><mo>[</mo><mi>n</mi><mo>]</mo></mrow></mfrac>') },
    ],
    params: [
      { name: L('Synthesis sample rate', 'Frecuencia de muestreo de la síntesis'), value: '48 000 Hz' },
      { name: L('Audio loop', 'Bucle de audio'), value: L('round(f₀) periods; f₀ retuned to round(f₀)·fs/len so the loop is exactly periodic', 'round(f₀) periodos; f₀ se reajusta a round(f₀)·fs/len para que el bucle sea exactamente periódico') },
      { name: L('Playback level', 'Nivel de reproducción'), value: L('peak-normalised to 0.9, then −24 dB digital gain', 'pico normalizado a 0,9 y luego ganancia digital de −24 dB') },
      { name: L('Windows', 'Ventanas'), value: L('periodic (DFT-even); CG: rect 1, Hann 0.5; ENBW: rect 1, Hann 1.5 bins', 'periódicas (simétricas para la DFT); CG: rect. 1, Hann 0,5; ENBW: rect. 1, Hann 1,5 bins') },
      { name: L('Worst-case scalloping loss', 'Peor pérdida por festoneado'), value: L('rectangular 3.92 dB · Hann 1.42 dB', 'rectangular 3,92 dB · Hann 1,42 dB') },
    ],
    verify: [
      { path: 'tests/reference/fourier.test.ts', what: L('Series coefficients & band-limited synthesis vs NumPy (Astra fixtures)', 'Coeficientes y síntesis de banda limitada frente a NumPy (referencias de Astra)') },
      { path: 'tests/reference/spectrum.test.ts', what: L('Bin-centred, half-bin and scalloping levels ±0.01 dB vs SciPy', 'Niveles centrados en un bin, a medio bin y pérdida por festoneado ±0,01 dB frente a SciPy') },
      { path: 'tests/reference/fft.test.ts', what: L('FFT vs numpy.fft within 5·10⁻¹⁰', 'FFT frente a numpy.fft dentro de 5·10⁻¹⁰') },
    ],
    limits: {
      en: ['The Gibbs readout is measured on a 4000-point grid near the jump; its resolution limits the third decimal.', 'Real instruments are not periodic; this is a model of a steady tone.'],
      es: ['La lectura de Gibbs se mide en una cuadrícula de 4000 puntos cerca del salto; su resolución limita el tercer decimal.', 'Los instrumentos reales no son periódicos; esto es un modelo de un tono estable.'],
    },
  },
  frequency: {
    equations: [
      { label: L('Short-time Fourier transform (frame k, hop H)', 'Transformada de Fourier de tiempo corto (cuadro k, salto H)'), mathml: m('<mi>X</mi><mo>[</mo><mi>k</mi><mo>,</mo><mi>m</mi><mo>]</mo><mo>=</mo><munderover><mo>∑</mo><mrow><mi>n</mi><mo>=</mo><mn>0</mn></mrow><mrow><mi>N</mi><mo>−</mo><mn>1</mn></mrow></munderover><mi>w</mi><mo>[</mo><mi>n</mi><mo>]</mo><mi>x</mi><mo>[</mo><mi>k</mi><mi>H</mi><mo>+</mo><mi>n</mi><mo>−</mo><mfrac><mi>N</mi><mn>2</mn></mfrac><mo>]</mo><msup><mi>e</mi><mrow><mo>−</mo><mi>i</mi><mn>2</mn><mi>π</mi><mi>m</mi><mi>n</mi><mo>/</mo><mi>N</mi></mrow></msup>') },
      { label: L('Bin spacing and time between frames', 'Separación entre bins y tiempo entre ventanas'), mathml: m('<msub><mi>t</mi><mi>k</mi></msub><mo>=</mo><mfrac><mrow><mi>k</mi><mi>H</mi></mrow><msub><mi>f</mi><mi>s</mi></msub></mfrac><mo>,</mo><mspace width="1em"/><msub><mi>f</mi><mi>m</mi></msub><mo>=</mo><mfrac><mrow><mi>m</mi><msub><mi>f</mi><mi>s</mi></msub></mrow><mi>N</mi></mfrac><mo>,</mo><mspace width="1em"/><mi>Δ</mi><mi>f</mi><mo>=</mo><mfrac><msub><mi>f</mi><mi>s</mi></msub><mi>N</mi></mfrac><mo>,</mo><mspace width="1em"/><mi>Δ</mi><mi>t</mi><mo>=</mo><mfrac><mi>H</mi><msub><mi>f</mi><mi>s</mi></msub></mfrac>') },
      { label: L('White-noise bin reading vs its sine-referenced RMS', 'Lectura de un bin con ruido blanco frente a su RMS referido a senoidal'), mathml: m('<msub><mi>L</mi><mtext>RMS</mtext></msub><mo>−</mo><msub><mi>L</mi><mtext>bin</mtext></msub><mo>=</mo><mn>10</mn><msub><mi>log</mi><mn>10</mn></msub><mfrac><mi>N</mi><mrow><mn>2</mn><mspace width="0.2em"/><mtext>ENBW</mtext></mrow></mfrac>') },
    ],
    params: [
      { name: L('Default FFT / hop / window', 'FFT / salto / ventana por defecto'), value: L('N = 2048, H = 512, Hann (periodic)', 'N = 2048, H = 512, Hann (periódica)') },
      { name: L('Padding', 'Relleno'), value: L('N/2 zeros at both ends (frames centred on kH)', 'N/2 ceros en ambos extremos (cuadros centrados en kH)') },
      { name: L('Display', 'Visualización'), value: L('max-hold per pixel cell; viridis, −120…0 dBFS; log axis from 20 Hz (DC not drawn)', 'máximo por celda de píxel; viridis, −120…0 dBFS; eje logarítmico desde 20 Hz (sin dibujar la continua)') },
      { name: L('Channel', 'Canal'), value: L('mid (L+R)/2 unless left/right chosen', 'medio (L+R)/2 salvo que elijas izquierdo o derecho') },
    ],
    verify: [
      { path: 'tests/reference/stft.test.ts', what: L('Frame count/centres, impulse & chirp tracks vs NumPy', 'Cantidad y centros de cuadros, impulso y barrido frente a NumPy') },
      { path: 'tests/unit/noise-reading.test.ts', what: L('First-null spacing, equivalent noise bandwidth and noise bin offset (Hann and rectangular)', 'Separación hasta el primer cero, ancho de banda equivalente de ruido y nivel de ruido por bin (Hann y rectangular)') },
      { path: 'tests/e2e/site.spec.ts', what: L('Playhead and click-to-seek linked to playback', 'Cursor de reproducción y clic para saltar, vinculados a la reproducción') },
    ],
    limits: {
      en: ['Max-hold resampling to screen pixels shows peaks faithfully but overstates the level of dense noise compared with averaging.', 'The 3D landscape is qualitative; read values in the 2D view.'],
      es: ['El remuestreo con máximo por píxel muestra los picos con fidelidad, pero exagera el nivel del ruido denso frente a un promedio.', 'El paisaje 3D es cualitativo; lee los valores en la vista 2D.'],
    },
  },
  lossy: {
    equations: [
      { label: L('Lag estimate (normalised cross-correlation, positive = candidate late)', 'Estimación del desfase (correlación cruzada normalizada; positivo = la candidata llega tarde)'), mathml: m('<mover><mi>τ</mi><mo>^</mo></mover><mo>=</mo><munder><mo>argmax</mo><mi>τ</mi></munder><mfrac><mrow><munder><mo>∑</mo><mi>n</mi></munder><mo>(</mo><mi>r</mi><mo>[</mo><mi>n</mi><mo>]</mo><mo>−</mo><mover><mi>r</mi><mo>¯</mo></mover><mo>)</mo><mo>(</mo><mi>c</mi><mo>[</mo><mi>n</mi><mo>+</mo><mi>τ</mi><mo>]</mo><mo>−</mo><mover><mi>c</mi><mo>¯</mo></mover><mo>)</mo></mrow><mrow><msub><mi>σ</mi><mi>r</mi></msub><msub><mi>σ</mi><mi>c</mi></msub></mrow></mfrac>') },
      { label: L('Residual after alignment and constant gains', 'Residuo después de alinear y aplicar ganancias constantes'), mathml: m('<mi>e</mi><mo>[</mo><mi>n</mi><mo>]</mo><mo>=</mo><msub><mi>g</mi><mi>r</mi></msub><mi>r</mi><mo>[</mo><mi>n</mi><mo>]</mo><mo>−</mo><msub><mi>g</mi><mi>c</mi></msub><mi>c</mi><mo>[</mo><mi>n</mi><mo>+</mo><mo>round</mo><mo>(</mo><mover><mi>τ</mi><mo>^</mo></mover><mo>)</mo><mo>]</mo><mo>,</mo><mspace width="1em"/><msub><mi>L</mi><mi>e</mi></msub><mo>=</mo><mn>20</mn><msub><mi>log</mi><mn>10</mn></msub><mfrac><mrow><mtext>RMS</mtext><mo>(</mo><mi>e</mi><mo>)</mo></mrow><mrow><mtext>RMS</mtext><mo>(</mo><msub><mi>g</mi><mi>r</mi></msub><mi>r</mi><mo>)</mo></mrow></mfrac>') },
    ],
    params: [
      { name: L('Search range', 'Rango de búsqueda'), value: L('±0.5 s; min. overlap max(32, L/2) samples', '±0,5 s; superposición mínima max(32, L/2) muestras') },
      { name: L('Ambiguity rule', 'Regla de ambigüedad'), value: L('refuse if 2nd peak ≥ peak/1.05 (periodic material)', 'se rechaza si el 2.º pico ≥ pico/1,05 (material periódico)') },
      { name: L('Applied shift', 'Desplazamiento aplicado'), value: L('integer samples only (trim); fractional remainder reported, not applied', 'solo muestras enteras (recorte); el resto fraccionario se informa, no se aplica') },
      { name: L('Gain', 'Ganancia'), value: L('BS.1770-5 match on the same aligned interval; common attenuation for ≤ −1 dBTP; no limiter', 'igualación BS.1770-5 en el mismo intervalo alineado; atenuación común para ≤ −1 dBTP; sin limitador') },
      { name: L('Encoders', 'Codificadores'), value: L('FFmpeg 7.0.2: libmp3lame, native aac, libopus, libvorbis (arguments in /audio/manifest.json)', 'FFmpeg 7.0.2: libmp3lame, aac nativo, libopus, libvorbis (argumentos en /audio/manifest.json)') },
    ],
    verify: [
      { path: 'tests/reference/alignment.test.ts', what: L('Integer/fractional lags, polarity, noise, periodic, unrelated (Astra)', 'Desfases enteros y fraccionarios, polaridad, ruido, periódico, no relacionado (Astra)') },
      { path: 'tests/unit/compare.test.ts', what: L('Pipeline recovers a 1105-sample delay and −2.5 dB, residual < −100 dB', 'El proceso recupera un retardo de 1105 muestras y −2,5 dB; residuo < −100 dB') },
    ],
    limits: {
      en: ['Integer-only alignment leaves up to ±0.5 sample of offset, which raises the residual at high frequencies; under review (audit S-4).', 'The residual level is a measured difference, not a statement about audibility.'],
      es: ['Alinear solo con muestras enteras deja hasta ±0,5 muestra de desfase, lo que eleva el residuo en agudos; en revisión (auditoría S-4).', 'El nivel del residuo es una diferencia medida, no una afirmación sobre si se oye.'],
    },
  },
  loudness: {
    equations: [
      { label: L('Block loudness (400 ms, 75 % overlap) with K-weighted channel mean squares', 'Sonoridad por bloque (400 ms, 75 % de superposición) con medias cuadráticas ponderadas K'), mathml: m('<msub><mi>l</mi><mi>j</mi></msub><mo>=</mo><mo>−</mo><mn>0.691</mn><mo>+</mo><mn>10</mn><msub><mi>log</mi><mn>10</mn></msub><munder><mo>∑</mo><mi>i</mi></munder><msub><mi>G</mi><mi>i</mi></msub><msub><mi>z</mi><mrow><mi>i</mi><mo>,</mo><mi>j</mi></mrow></msub>') },
      { label: L('Gated integrated loudness', 'Sonoridad integrada con compuertas'), mathml: m('<msub><mi>L</mi><mi>K</mi></msub><mo>=</mo><mo>−</mo><mn>0.691</mn><mo>+</mo><mn>10</mn><msub><mi>log</mi><mn>10</mn></msub><munder><mo>∑</mo><mi>i</mi></munder><msub><mi>G</mi><mi>i</mi></msub><mfrac><mn>1</mn><mrow><mo>|</mo><msub><mi>J</mi><mi>g</mi></msub><mo>|</mo></mrow></mfrac><munder><mo>∑</mo><mrow><mi>j</mi><mo>∈</mo><msub><mi>J</mi><mi>g</mi></msub></mrow></munder><msub><mi>z</mi><mrow><mi>i</mi><mo>,</mo><mi>j</mi></mrow></msub><mo>,</mo><mspace width="1em"/><msub><mi>J</mi><mi>g</mi></msub><mo>:</mo><msub><mi>l</mi><mi>j</mi></msub><mo>&gt;</mo><mo>−</mo><mn>70</mn><mtext> LUFS</mtext><mo>∧</mo><msub><mi>l</mi><mi>j</mi></msub><mo>&gt;</mo><msub><mi>Γ</mi><mi>r</mi></msub><mo>−</mo><mn>10</mn><mtext> LU</mtext>') },
    ],
    params: [
      { name: L('K-weighting', 'Ponderación K'), value: L('high-shelf + high-pass biquads, recomputed for each fs (48 kHz coefficients shown in the plot)', 'biquads de realce de agudos + pasa altos, recalculados para cada fs (el gráfico muestra los de 48 kHz)') },
      { name: L('True peak', 'Pico verdadero'), value: L('≥ 4× polyphase oversampling', 'sobremuestreo polifásico ≥ 4×') },
      { name: L('Experiment gains', 'Ganancias del experimento'), value: L('louder −0.5 dB, quieter −1.5 dB (attenuation only)', 'más fuerte −0,5 dB, más baja −1,5 dB (solo atenuación)') },
    ],
    verify: [
      { path: 'tests/reference/loudness.test.ts', what: L('Independent NumPy BS.1770 + FFmpeg ebur128 (±0.1 LU), EBU 3341 cases 1–2', 'BS.1770 independiente en NumPy + ebur128 de FFmpeg (±0,1 LU), casos 1 y 2 de EBU 3341') },
      { path: 'tests/unit/loudness.test.ts', what: L('997 Hz closed form, gating, true peak', 'Forma cerrada a 997 Hz, compuertas, pico verdadero') },
    ],
    limits: {
      en: ['Full EBU Tech 3341/3342 conformance suites have not been run.', 'Loudness models perception on average; it cannot measure sound pressure at your ears.'],
      es: ['No se ejecutaron las baterías completas de conformidad EBU Tech 3341/3342.', 'La sonoridad modela la percepción en promedio; no puede medir la presión sonora en tus oídos.'],
    },
  },
  waves: {
    equations: [
      { label: L('Superposition of two tones', 'Superposición de dos tonos'), mathml: m('<mi>s</mi><mo>(</mo><mi>t</mi><mo>)</mo><mo>=</mo><msub><mi>A</mi><mn>1</mn></msub><mi>sin</mi><mo>(</mo><mn>2</mn><mi>π</mi><msub><mi>f</mi><mn>1</mn></msub><mi>t</mi><mo>+</mo><msub><mi>φ</mi><mn>1</mn></msub><mo>)</mo><mo>+</mo><msub><mi>A</mi><mn>2</mn></msub><mi>sin</mi><mo>(</mo><mn>2</mn><mi>π</mi><msub><mi>f</mi><mn>2</mn></msub><mi>t</mi><mo>+</mo><msub><mi>φ</mi><mn>2</mn></msub><mo>)</mo>') },
      { label: L('Equal amplitudes: product form (beat envelope at |f₁ − f₂|)', 'Amplitudes iguales: forma de producto (envolvente de batimiento en |f₁ − f₂|)'), mathml: m('<mi>s</mi><mo>(</mo><mi>t</mi><mo>)</mo><mo>=</mo><mn>2</mn><mi>A</mi><mi>cos</mi><mo>(</mo><mi>π</mi><mo>(</mo><msub><mi>f</mi><mn>1</mn></msub><mo>−</mo><msub><mi>f</mi><mn>2</mn></msub><mo>)</mo><mi>t</mi><mo>−</mo><mfrac><mrow><mi>Δ</mi><mi>φ</mi></mrow><mn>2</mn></mfrac><mo>)</mo><mspace width="0.2em"/><mi>sin</mi><mo>(</mo><mi>π</mi><mo>(</mo><msub><mi>f</mi><mn>1</mn></msub><mo>+</mo><msub><mi>f</mi><mn>2</mn></msub><mo>)</mo><mi>t</mi><mo>+</mo><mover><mi>φ</mi><mo>¯</mo></mover><mo>)</mo>') },
      { label: L('Wavelength in air (c ≈ 343 m/s at 20 °C)', 'Longitud de onda en el aire (c ≈ 343 m/s a 20 °C)'), mathml: m('<mi>λ</mi><mo>=</mo><mfrac><mi>c</mi><mi>f</mi></mfrac>') },
    ],
    params: [
      { name: L('Plot/audio sampling', 'Muestreo de gráficos y audio'), value: '48 000 Hz' },
      { name: L('Audio scale', 'Escala del audio'), value: L('fixed ×½ (never re-normalised), then −20 dB digital; 5 ms loop-seam fades', 'fija ×½ (nunca se renormaliza), luego −20 dB digitales; fundidos de 5 ms en la unión del bucle') },
      { name: L('Silence stamp threshold', 'Umbral del sello de silencio'), value: L('peak of the sum < 2 % of A₁ + A₂', 'pico de la suma < 2 % de A₁ + A₂') },
    ],
    verify: [{ path: 'tests/unit/waves.test.ts', what: L('Product-to-sum identity, exact cancellation, wavelength', 'Identidad de producto a suma, cancelación exacta, longitud de onda') }],
    limits: { en: ['The sum is electrical; acoustic cancellation in a room depends on position and reflections.'], es: ['La suma es eléctrica; la cancelación acústica en una habitación depende de la posición y los reflejos.'] },
  },
  perception: {
    equations: [
      { label: L('Theoretical 2-down-1-up target for a stationary observer', 'Objetivo teórico de la escalera 2 abajo, 1 arriba con un observador estable'), mathml: m('<msup><mi>p</mi><mn>2</mn></msup><mo>=</mo><mfrac><mn>1</mn><mn>2</mn></mfrac><mspace width="0.5em"/><mo>⇒</mo><mspace width="0.5em"/><mi>p</mi><mo>=</mo><mfrac><mn>1</mn><msqrt><mn>2</mn></msqrt></mfrac><mo>≈</mo><mn>0.707</mn>') },
      { label: L('Threshold estimate (last k reversals)', 'Estimación del umbral (últimas k inversiones)'), mathml: m('<mover><mi>θ</mi><mo>^</mo></mover><mo>=</mo><mi>exp</mi><mo>(</mo><mfrac><mn>1</mn><mi>k</mi></mfrac><munder><mo>∑</mo><mi>i</mi></munder><mi>ln</mi><msub><mi>r</mi><mi>i</mi></msub><mo>)</mo><mo>,</mo><mspace width="1em"/><mtext>cents</mtext><mo>=</mo><mn>1200</mn><msub><mi>log</mi><mn>2</mn></msub><mfrac><mrow><mi>f</mi><mo>+</mo><mi>Δ</mi><mi>f</mi></mrow><mi>f</mi></mfrac>') },
    ],
    params: [
      { name: L('Step', 'Paso'), value: L('multiplicative ×2 until 2 reversals, then ×√2; max 40 trials or 8 reversals; k = 6 (fine-step reversals only)', 'multiplicativo ×2 hasta 2 inversiones, luego ×√2; máx. 40 ensayos u 8 inversiones; k = 6 (solo inversiones con paso fino)') },
      { name: L('Levels', 'Niveles'), value: L('tones −30 dBFS, noise −32 dBFS peak; no tone above 16 kHz', 'tonos −30 dBFS, ruido −32 dBFS de pico; ningún tono por encima de 16 kHz') },
      { name: L('Noise filter', 'Filtro del ruido'), value: L('511-tap Blackman windowed-sinc low-pass at 8 kHz', 'pasa bajos de sinc con ventana Blackman de 511 coeficientes a 8 kHz') },
    ],
    verify: [
      { path: 'tests/unit/staircase.test.ts', what: L('Bias and spread for 1000 simulated runs per task with the visitor settings', 'Sesgo y dispersión de 1000 rondas simuladas por tarea con los parámetros de la sala') },
      { path: 'tests/unit/stimuli.test.ts', what: L('Noise ≥ 60 dB down at 12 and 20 kHz; gap exactly silent', 'Ruido ≥ 60 dB por debajo en 12 y 20 kHz; pausa exactamente silenciosa') },
    ],
    limits: { en: ['Estimates from short runs can vary with the responses.', 'Not an audiogram: levels are digital and uncalibrated.'], es: ['Las estimaciones de rondas breves pueden variar según las respuestas.', 'No es un audiograma: los niveles son digitales y no están calibrados.'] },
  },
  dsd: {
    equations: [
      { label: L('Pulse density and mean level (bipolar 0 → −1, 1 → +1)', 'Densidad de pulsos y nivel medio (bipolar 0 → −1, 1 → +1)'), mathml: m('<mover><mi>y</mi><mo>¯</mo></mover><mo>=</mo><mn>2</mn><mi>p</mi><mo>−</mo><mn>1</mn><mo>,</mo><mspace width="1em"/><mi>p</mi><mo>=</mo><mfrac><mtext>ones</mtext><mi>N</mi></mfrac>') },
      { label: L('First-order modulator and its noise transfer function', 'Modulador de primer orden y su función de transferencia del ruido'), mathml: m('<mi>v</mi><mo>[</mo><mi>n</mi><mo>]</mo><mo>=</mo><mi>x</mi><mo>[</mo><mi>n</mi><mo>]</mo><mo>−</mo><mi>e</mi><mo>[</mo><mi>n</mi><mo>−</mo><mn>1</mn><mo>]</mo><mo>,</mo><mspace width="1em"/><mi>NTF</mi><mo>(</mo><mi>z</mi><mo>)</mo><mo>=</mo><mn>1</mn><mo>−</mo><msup><mi>z</mi><mrow><mo>−</mo><mn>1</mn></mrow></msup>') },
      { label: L('Second-order model used for the files', 'Modelo de segundo orden usado en los archivos'), mathml: m('<mi>NTF</mi><mo>(</mo><mi>z</mi><mo>)</mo><mo>=</mo><mfrac><msup><mrow><mo>(</mo><mn>1</mn><mo>−</mo><msup><mi>z</mi><mrow><mo>−</mo><mn>1</mn></mrow></msup><mo>)</mo></mrow><mn>2</mn></msup><msup><mrow><mo>(</mo><mn>1</mn><mo>−</mo><mn>0.75</mn><msup><mi>z</mi><mrow><mo>−</mo><mn>1</mn></mrow></msup><mo>)</mo></mrow><mn>2</mn></msup></mfrac>') },
    ],
    params: [
      { name: L('Files', 'Archivos'), value: L('DSD64 (2.8224 MHz): 1 kHz sine at 25 % modulation, 1 s mono; CC0 piano excerpt, 2 s stereo; each as DSF and DFF', 'DSD64 (2,8224 MHz): seno de 1 kHz al 25 % de modulación, 1 s mono; fragmento de piano CC0, 2 s estéreo; cada uno en DSF y DFF') },
      { name: L('Conversion', 'Conversión'), value: L('Kaiser FIR, β = 14.5: 321 taps ÷8, 85 taps ÷2 (0–3 times), 371-tap 25 kHz low-pass; output 88.2 kHz; 0 dB DSD (50 % modulation) → −12 dBFS', 'FIR de Kaiser, β = 14,5: 321 coeficientes ÷8, 85 coeficientes ÷2 (0–3 veces), pasa bajos de 371 coeficientes a 25 kHz; salida de 88,2 kHz; 0 dB DSD (50 % de modulación) → −12 dBFS') },
      { name: L('Spectrum', 'Espectro'), value: L('Hann window, first 262,144 bits; noise rise = mean power 100–500 kHz over 2–20 kHz', 'Ventana de Hann, primeros 262.144 bits; aumento del ruido = potencia media 100–500 kHz sobre 2–20 kHz') },
    ],
    verify: [
      { path: 'tests/unit/dsd-parsers.test.ts', what: L('DSF/DFF headers, bit order and padding; DSF and DFF identical bit for bit', 'Cabeceras DSF/DFF, orden de bits y relleno; DSF y DFF idénticos bit a bit') },
      { path: 'tests/unit/dsd-dsp.test.ts', what: L('Filter passband ≤ 0.05 dB, stopband ≤ −140 dB vs SciPy; 1 kHz amplitude and frequency; ultrasonic rejection', 'Banda de paso ≤ 0,05 dB, banda de rechazo ≤ −140 dB frente a SciPy; amplitud y frecuencia de 1 kHz; rechazo ultrasónico') },
      { path: 'tests/unit/dsd-room.test.ts', what: L('Density equals (1 + level)/2 for both modulators; noise rise measured on the real file', 'La densidad es igual a (1 + nivel)/2 en ambos moduladores; aumento del ruido medido en el archivo real') },
    ],
    limits: { en: ['The room’s files use an educational second-order modulator. DSF and DFF leave the modulator order and noise floor unspecified.', 'Browsers play PCM only: native DSD and DoP output are not possible here.', 'DST-compressed DFF and the 48 kHz-family DSD rates are not supported.'], es: ['Los archivos de la sala usan un modulador educativo de segundo orden. DSF y DFF dejan sin especificar el orden del modulador y el nivel de fondo del ruido.', 'Los navegadores solo reproducen PCM: aquí no es posible la salida DSD nativa ni DoP.', 'No se admiten DFF comprimidos con DST ni las frecuencias DSD de la familia de 48 kHz.'] },
  },
  mastering: {
    equations: [
      { label: L('Compressor static curve (threshold T, ratio R, knee K; x = level − T)', 'Curva estática del compresor (umbral T, relación R, rodilla K; x = nivel − T)'), mathml: m('<mi>G</mi><mo>(</mo><mi>x</mi><mo>)</mo><mo>=</mo><mrow><mo>{</mo><mtable><mtr><mtd><mn>0</mn></mtd><mtd><mi>x</mi><mo>≤</mo><mo>−</mo><mi>K</mi><mo>/</mo><mn>2</mn></mtd></mtr><mtr><mtd><mo>(</mo><mn>1</mn><mo>/</mo><mi>R</mi><mo>−</mo><mn>1</mn><mo>)</mo><mfrac><msup><mrow><mo>(</mo><mi>x</mi><mo>+</mo><mi>K</mi><mo>/</mo><mn>2</mn><mo>)</mo></mrow><mn>2</mn></msup><mrow><mn>2</mn><mi>K</mi></mrow></mfrac></mtd><mtd><mo>|</mo><mi>x</mi><mo>|</mo><mo>&lt;</mo><mi>K</mi><mo>/</mo><mn>2</mn></mtd></mtr><mtr><mtd><mo>(</mo><mn>1</mn><mo>/</mo><mi>R</mi><mo>−</mo><mn>1</mn><mo>)</mo><mi>x</mi></mtd><mtd><mi>x</mi><mo>≥</mo><mi>K</mi><mo>/</mo><mn>2</mn></mtd></mtr></mtable></mrow>') },
      { label: L('Peak-to-loudness ratio', 'Relación pico/sonoridad'), mathml: m('<mi>PLR</mi><mo>=</mo><msub><mi>L</mi><mtext>TP</mtext></msub><mo>−</mo><msub><mi>L</mi><mtext>I</mtext></msub>') },
    ],
    params: [
      { name: L('Chain (fixed order)', 'Cadena (orden fijo)'), value: L('low shelf 100 Hz → peaking 3 kHz (Q 1) → high shelf 10 kHz → RMS compressor (10 ms / 150 ms, knee 6 dB, no make-up) → drive gain → clipper → true-peak limiter (5 ms look-ahead, 50 ms release)', 'estante de graves 100 Hz → pico 3 kHz (Q 1) → estante de agudos 10 kHz → compresor RMS (10 ms / 150 ms, rodilla 6 dB, sin compensación) → ganancia de empuje → recortador → limitador de pico verdadero (5 ms de anticipación, 50 ms de liberación)') },
      { name: L('Comparison', 'Comparación'), value: L('BS.1770-5 loudness match to the original with −1 dBTP ceiling; match re-measured, shown only if ≤ 0.1 LU', 'igualación de sonoridad BS.1770-5 con el original y techo de −1 dBTP; igualación medida de nuevo, solo se muestra si es ≤ 0,1 LU') },
      { name: L('Spectrum', 'Espectro'), value: L('mid signal, Hann N = 4096, 50 % overlap, power average', 'señal media, Hann N = 4096, 50 % de solapamiento, promedio de potencia') },
    ],
    verify: [
      { path: 'tests/unit/mastering-eq.test.ts', what: L('EQ at DC, centre and Nyquist against closed-form gains', 'Ecualizador en DC, centro y Nyquist frente a ganancias en forma cerrada') },
      { path: 'tests/unit/mastering-compressor.test.ts', what: L('RMS compression against the quadratic knee and slope; peak steps', 'Compresión RMS frente a la rodilla cuadrática y la pendiente; escalones de pico') },
      { path: 'tests/unit/mastering-limiter.test.ts', what: L('Rendered true peak at or below the ceiling', 'Pico verdadero procesado en el techo o por debajo') },
      { path: 'tests/unit/mastering-studio.test.ts', what: L('Chain order and bypass; long-term spectrum reads a −6 dBFS sine at −6 dB', 'Orden de la cadena y desvío; el espectro a largo plazo marca −6 dB para una senoidal de −6 dBFS') },
    ],
    limits: { en: ['A fixed-order teaching chain, not a professional mastering tool.', 'Processed audio plays only as labelled Experimental playback.', 'Loudness matching removes the level difference, not every bias in a sighted comparison.'], es: ['Una cadena didáctica de orden fijo, no una herramienta profesional de masterización.', 'El audio procesado solo suena como reproducción Experimental etiquetada.', 'Igualar la sonoridad quita la diferencia de nivel, no todos los sesgos de una comparación a la vista.'] },
  },
  hardware: {
    equations: [
      { label: L('Voltage for a target level, sensitivity in dB SPL/mW', 'Voltaje para un nivel deseado, sensibilidad en dB SPL/mW'), mathml: m('<mi>P</mi><mo>=</mo><msup><mn>10</mn><mrow><mo>(</mo><mi>L</mi><mo>−</mo><mi>S</mi><mo>)</mo><mo>/</mo><mn>10</mn></mrow></msup><mtext> mW</mtext><mo>,</mo><mspace width="1em"/><mi>V</mi><mo>=</mo><msqrt><mrow><mi>P</mi><mi>Z</mi></mrow></msqrt>') },
      { label: L('Sensitivity in dB SPL/V', 'Sensibilidad en dB SPL/V'), mathml: m('<mi>V</mi><mo>=</mo><msup><mn>10</mn><mrow><mo>(</mo><mi>L</mi><mo>−</mo><mi>S</mi><mo>)</mo><mo>/</mo><mn>20</mn></mrow></msup><mtext> V</mtext>') },
    ],
    params: [{ name: L('Assumptions', 'Supuestos'), value: L('purely resistive load; sensitivity at 1 kHz; steady sine', 'carga puramente resistiva; sensibilidad a 1 kHz; senoidal estable') }],
    verify: [{ path: 'tests/unit/hardware.test.ts', what: L('Hand-computed voltage/power cases', 'Casos de voltaje y potencia calculados a mano') }],
    limits: { en: ['Exact integer samples are retained for integer PCM and supported lossless integer formats. Floating-point PCM uses a Float32 working buffer, so Float64 WAV can lose precision.', 'Browsers cannot observe the OS mixer, connection codec, DAC or amplifier.'], es: ['Se conservan las muestras enteras exactas para PCM entero y los formatos enteros sin pérdida compatibles. El PCM de punto flotante usa un búfer de trabajo Float32, así que los WAV Float64 pueden perder precisión.', 'Los navegadores no pueden observar el mezclador del sistema, el códec de la conexión, el DAC ni el amplificador.'] },
  },
  microscope: {
    equations: [
      { label: L('Whittaker–Shannon reconstruction (windowed, half-width K)', 'Reconstrucción de Whittaker–Shannon (con ventana, semiancho K)'), mathml: m('<mi>x</mi><mo>(</mo><mi>t</mi><mo>)</mo><mo>≈</mo><munderover><mo>∑</mo><mrow><mi>n</mi><mo>=</mo><mo>⌊</mo><mi>t</mi><msub><mi>f</mi><mi>s</mi></msub><mo>⌋</mo><mo>−</mo><mi>K</mi></mrow><mrow><mo>⌊</mo><mi>t</mi><msub><mi>f</mi><mi>s</mi></msub><mo>⌋</mo><mo>+</mo><mi>K</mi></mrow></munderover><mi>x</mi><mo>[</mo><mi>n</mi><mo>]</mo><mspace width="0.2em"/><mi>sinc</mi><mo>(</mo><mi>t</mi><msub><mi>f</mi><mi>s</mi></msub><mo>−</mo><mi>n</mi><mo>)</mo><mspace width="0.2em"/><mi>w</mi><mo>(</mo><mi>t</mi><msub><mi>f</mi><mi>s</mi></msub><mo>−</mo><mi>n</mi><mo>)</mo>') },
      { label: L('Apparent (aliased) frequency', 'Frecuencia aparente (con aliasing)'), mathml: m('<msub><mi>f</mi><mi>a</mi></msub><mo>=</mo><mo>|</mo><mi>f</mi><mo>−</mo><msub><mi>f</mi><mi>s</mi></msub><mspace width="0.2em"/><mi>round</mi><mo>(</mo><mi>f</mi><mo>/</mo><msub><mi>f</mi><mi>s</mi></msub><mo>)</mo><mo>|</mo>') },
      { label: L('Ideal SNR, full-scale sine, b bits (no dither)', 'SNR ideal, senoidal a escala completa, b bits (sin dither)'), mathml: m('<mi>SNR</mi><mo>=</mo><mn>6.02</mn><mi>b</mi><mo>+</mo><mn>1.76</mn><mtext> dB</mtext><mo>,</mo><mspace width="1em"/><msubsup><mi>σ</mi><mi>e</mi><mn>2</mn></msubsup><mo>=</mo><mfrac><msup><mi>Δ</mi><mn>2</mn></msup><mn>12</mn></mfrac><mspace width="0.5em"/><mtext>(TPDF: </mtext><mfrac><msup><mi>Δ</mi><mn>2</mn></msup><mn>4</mn></mfrac><mtext>)</mtext>') },
    ],
    params: [
      { name: L('Reconstruction kernel', 'Núcleo de reconstrucción'), value: L('Kaiser-windowed sinc, β = 8.6, half-width 32 samples', 'sinc con ventana de Kaiser, β = 8,6, semiancho de 32 muestras') },
      { name: L('Quantizer', 'Cuantizador'), value: L('mid-tread rounding with clipping; seeded TPDF dither of ±1 LSB peak', 'cuantización de tipo mid-tread (con un nivel en cero) con recorte; dither TPDF con semilla, ±1 LSB de pico') },
      { name: L('SNR measurement', 'Medición de SNR'), value: L('997.3 Hz full-scale sine, 8192 samples, signal power / error variance', 'senoidal de 997,3 Hz a escala completa, 8192 muestras, potencia de señal / varianza del error') },
    ],
    verify: [{ path: 'tests/unit/sampling.test.ts', what: L('Alias table, reconstruction error < 1e-3 for a band-limited multitone, error variance Δ²/12 and Δ²/4 (TPDF), SNR within 0.5 dB of theory', 'Tabla de aliasing, error de reconstrucción < 1e-3 para un multitono de banda limitada, varianza del error Δ²/12 y Δ²/4 (TPDF), SNR a menos de 0,5 dB de la teoría') }],
    limits: { en: ['The view is computed, not measured from a DAC. Truncating the sinc to ±32 samples leaves a small error at the edges of the window.'], es: ['La vista está calculada, no medida en un DAC. Truncar la sinc a ±32 muestras deja un pequeño error en los bordes de la ventana.'] },
  },
  lossless: {
    equations: [
      { label: L('Fixed predictors (FLAC orders 0–4)', 'Predictores fijos (órdenes 0–4 de FLAC)'), mathml: m('<msub><mover><mi>x</mi><mo>^</mo></mover><mn>2</mn></msub><mo>[</mo><mi>n</mi><mo>]</mo><mo>=</mo><mn>2</mn><mi>x</mi><mo>[</mo><mi>n</mi><mo>−</mo><mn>1</mn><mo>]</mo><mo>−</mo><mi>x</mi><mo>[</mo><mi>n</mi><mo>−</mo><mn>2</mn><mo>]</mo><mo>,</mo><mspace width="1em"/><mi>e</mi><mo>[</mo><mi>n</mi><mo>]</mo><mo>=</mo><mi>x</mi><mo>[</mo><mi>n</mi><mo>]</mo><mo>−</mo><mover><mi>x</mi><mo>^</mo></mover><mo>[</mo><mi>n</mi><mo>]</mo>') },
      { label: L('Rice code length for parameter k (zigzag u ≥ 0)', 'Longitud del código Rice con parámetro k (zigzag u ≥ 0)'), mathml: m('<mi>ℓ</mi><mo>(</mo><mi>u</mi><mo>)</mo><mo>=</mo><mn>1</mn><mo>+</mo><mi>k</mi><mo>+</mo><mo>⌊</mo><mi>u</mi><mo>/</mo><msup><mn>2</mn><mi>k</mi></msup><mo>⌋</mo><mo>,</mo><mspace width="1em"/><mi>u</mi><mo>=</mo><mrow><mo>{</mo><mtable><mtr><mtd><mn>2</mn><mi>e</mi></mtd><mtd><mi>e</mi><mo>≥</mo><mn>0</mn></mtd></mtr><mtr><mtd><mo>−</mo><mn>2</mn><mi>e</mi><mo>−</mo><mn>1</mn></mtd><mtd><mi>e</mi><mo>&lt;</mo><mn>0</mn></mtd></mtr></mtable></mrow>') },
    ],
    params: [
      { name: L('Excerpt', 'Fragmento'), value: L('4096 samples of the left channel, 1 s into the 24-bit master', '4096 muestras del canal izquierdo, a 1 s del inicio del máster de 24 bits') },
      { name: L('Block', 'Bloque'), value: L('1024 samples; best k in 0–30 per block (+5 bits for k)', '1024 muestras; mejor k entre 0 y 30 por bloque (+5 bits para k)') },
      { name: L('Equality proof', 'Prueba de igualdad'), value: L('every sample compared, plus SHA-256 of the Int32 sample arrays', 'se compara cada muestra, más SHA-256 de los arreglos de muestras Int32') },
    ],
    verify: [
      { path: 'tests/unit/lossless-toy.test.ts', what: L('Exact round trip for random, extreme, silent and sine inputs; size accounting equals the bitstream length', 'Ida y vuelta exacta con entradas aleatorias, extremas, silenciosas y senoidales; el conteo de tamaño coincide con el flujo de bits') },
      { path: 'tests/unit/lossless-flac-stats.test.ts', what: L('FLAC frame statistics agree with independent fixtures', 'Las estadísticas de cuadros FLAC coinciden con archivos de referencia independientes') },
    ],
    limits: { en: ['The educational coder has no LPC or stereo decorrelation, so it compresses less than real FLAC.'], es: ['El codificador educativo no tiene LPC ni decorrelación estéreo, así que comprime menos que FLAC real.'] },
  },
  stereo: {
    equations: [
      { label: L('Width via mid/side', 'Anchura mediante medio/lateral'), mathml: m('<msup><mi>L</mi><mo>′</mo></msup><mo>=</mo><mfrac><mrow><mn>1</mn><mo>+</mo><mi>w</mi></mrow><mn>2</mn></mfrac><mi>L</mi><mo>+</mo><mfrac><mrow><mn>1</mn><mo>−</mo><mi>w</mi></mrow><mn>2</mn></mfrac><mi>R</mi><mo>,</mo><mspace width="1em"/><msup><mi>R</mi><mo>′</mo></msup><mo>=</mo><mfrac><mrow><mn>1</mn><mo>−</mo><mi>w</mi></mrow><mn>2</mn></mfrac><mi>L</mi><mo>+</mo><mfrac><mrow><mn>1</mn><mo>+</mo><mi>w</mi></mrow><mn>2</mn></mfrac><mi>R</mi>') },
      { label: L('Zero-lag correlation (Pearson)', 'Correlación a desfase cero (Pearson)'), mathml: m('<mi>r</mi><mo>=</mo><mfrac><mrow><mo>∑</mo><mo>(</mo><msub><mi>L</mi><mi>i</mi></msub><mo>−</mo><mover><mi>L</mi><mo>¯</mo></mover><mo>)</mo><mo>(</mo><msub><mi>R</mi><mi>i</mi></msub><mo>−</mo><mover><mi>R</mi><mo>¯</mo></mover><mo>)</mo></mrow><msqrt><mrow><mo>∑</mo><msup><mrow><mo>(</mo><msub><mi>L</mi><mi>i</mi></msub><mo>−</mo><mover><mi>L</mi><mo>¯</mo></mover><mo>)</mo></mrow><mn>2</mn></msup><mo>∑</mo><msup><mrow><mo>(</mo><msub><mi>R</mi><mi>i</mi></msub><mo>−</mo><mover><mi>R</mi><mo>¯</mo></mover><mo>)</mo></mrow><mn>2</mn></msup></mrow></msqrt></mfrac>') },
      { label: L('Mono compatibility', 'Compatibilidad con mono'), mathml: m('<msub><mi>M</mi><mi>dB</mi></msub><mo>=</mo><mn>20</mn><msub><mi>log</mi><mn>10</mn></msub><mfrac><mrow><mi>rms</mi><mo>(</mo><mo>(</mo><mi>L</mi><mo>+</mo><mi>R</mi><mo>)</mo><mo>/</mo><mn>2</mn><mo>)</mo></mrow><msqrt><mrow><mi>rms</mi><msup><mo>(</mo><mn>2</mn></msup><mi>L</mi><mo>)</mo><mo>+</mo><mi>rms</mi><msup><mo>(</mo><mn>2</mn></msup><mi>R</mi><mo>)</mo></mrow></msqrt></mfrac>') },
    ],
    params: [
      { name: L('Live meters', 'Medidores en vivo'), value: L('AnalyserNode on the processed output, 2048-sample windows', 'AnalyserNode sobre la salida procesada, ventanas de 2048 muestras') },
      { name: L('Balance', 'Balance'), value: L('gL = min(1, 1 − b), gR = min(1, 1 + b)', 'gL = mín(1, 1 − b), gR = mín(1, 1 + b)') },
      { name: L('Level', 'Nivel'), value: '−18 dB' },
    ],
    verify: [{ path: 'tests/unit/stereo.test.ts', what: L('Mono → r = 1, inverted → r = −1, independent noise and quarter-period-delayed tone ≈ 0, pan-law identities, exact M/S round trip', 'Mono → r = 1, invertido → r = −1, ruido independiente y tono retrasado un cuarto de período ≈ 0, identidades de leyes de paneo, ida y vuelta M/S exacta') }],
    limits: { en: ['Correlation and mono level describe the signal, not where you will hear the sound in your room.'], es: ['La correlación y el nivel en mono describen la señal, no dónde oirás el sonido en tu habitación.'] },
  },
};
export const methodUrl = (p: string) => REPO + p;
