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
      { label: L('Gibbs overshoot limit (fraction of the jump)', 'Límite del sobreimpulso de Gibbs (fracción del salto)'), mathml: m('<munder><mo>lim</mo><mrow><mi>H</mi><mo>→</mo><mi>∞</mi></mrow></munder><mfrac><mrow><mo>max</mo><msub><mi>S</mi><mi>H</mi></msub><mo>−</mo><mn>1</mn></mrow><mn>2</mn></mfrac><mo>=</mo><mfrac><mrow><mtext>Si</mtext><mo>(</mo><mi>π</mi><mo>)</mo></mrow><mi>π</mi></mfrac><mo>−</mo><mfrac><mn>1</mn><mn>2</mn></mfrac><mo>≈</mo><mn>0.0895</mn>') },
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
      { path: 'tests/reference/spectrum.test.ts', what: L('Bin-centred, half-bin and scalloping levels ±0.01 dB vs SciPy', 'Niveles en bin, a medio bin y festoneado ±0,01 dB frente a SciPy') },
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
      { label: L('Time and frequency of each cell', 'Tiempo y frecuencia de cada celda'), mathml: m('<msub><mi>t</mi><mi>k</mi></msub><mo>=</mo><mfrac><mrow><mi>k</mi><mi>H</mi></mrow><msub><mi>f</mi><mi>s</mi></msub></mfrac><mo>,</mo><mspace width="1em"/><msub><mi>f</mi><mi>m</mi></msub><mo>=</mo><mfrac><mrow><mi>m</mi><msub><mi>f</mi><mi>s</mi></msub></mrow><mi>N</mi></mfrac><mo>,</mo><mspace width="1em"/><mi>Δ</mi><mi>f</mi><mo>=</mo><mfrac><msub><mi>f</mi><mi>s</mi></msub><mi>N</mi></mfrac><mo>,</mo><mspace width="1em"/><mi>Δ</mi><mi>t</mi><mo>=</mo><mfrac><mi>H</mi><msub><mi>f</mi><mi>s</mi></msub></mfrac>') },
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
      { path: 'tests/unit/noise-reading.test.ts', what: L('Noise bin offset formula (Hann and rectangular)', 'Fórmula del desplazamiento del ruido por bin (Hann y rectangular)') },
      { path: 'tests/e2e/site.spec.ts', what: L('Playhead and click-to-seek linked to playback', 'Cursor de reproducción y clic para saltar, vinculados') },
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
};
export const methodUrl = (p: string) => REPO + p;
