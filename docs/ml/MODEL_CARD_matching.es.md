# Alineación y confianza v2

`labsound.align.recording@2` busca correspondencias a lo largo de las dos
grabaciones completas. Lee el PCM nativo en bloques de tamaño limitado, lo
integra a 8 kHz y busca huellas de ocho bandas espectrales cada 20 ms. Hasta
32 puntos de anclaje distribuidos por grabación proponen desfases en ambas
direcciones. La correlación cruzada normalizada mediante FFT comprueba cada
propuesta localmente y refina las coincidencias con respaldo a la frecuencia
de muestreo de referencia. Utiliza remuestreo de Kaiser cuando las frecuencias
difieren. Para mono usa su único canal y para estéreo, (L + R) / 2. Un desfase
positivo significa que `candidate[t + lag] ≈ reference[t]`. El análisis y la
exportación conservan las estimaciones locales con resolución inferior a
una muestra y el desfase redondeado para la reproducción.

El sistema compara los desfases entre segmentos. Si varios desfases compiten
en la misma región de referencia, el resultado es ambiguo. Si corresponden a
regiones distintas, el resultado indica una edición. Un ajuste basado en la
mediana de las pendientes entre pares de puntos estima la deriva en ppm
cuando al menos cuatro puntos abarcan tres segundos y la deriva acumulada
supera el umbral de ruido residual. La incertidumbre se estima a partir de
los residuos. La deriva y las ediciones impiden la reproducción con desfase
constante. Las diferencias de nivel y espectro aportan indicios sobre el par
y pueden surgir de cambios de ganancia, polaridad o códec. Incluso una
correlación alta deja abierta la identidad del máster.

El modelo logístico de 339 bytes `labsound.match.confidence@2` es orientativo.
Aprende de la correlación, la concordancia, el número de segmentos, su
cobertura temporal y la incertidumbre. Asigna una puntuación de confianza a
los resultados estables y se abstiene por debajo de 0.80. El procesamiento
digital de señales (DSP) determina el desfase, la aptitud para la reproducción
comparada y la ganancia. Se entrenó con 234 casos generados a partir de la
[partición de fuentes y sesiones de desarrollo](DEVELOPMENT_SPLITS.md).

## Derechos de las grabaciones

> El entrenamiento utilizó el cuarteto de Suk, el tango de Arturo de Nava y la sonata K.10 de Scarlatti. La validación utilizó la grabación de violín de la BWV 1001 y la grabación de Clark. En el modelo de procedencia, la validación también sirvió para calibrar el modelo y seleccionar su familia. La redistribución pública de las cinco grabaciones sigue en suspenso. Estos archivos de modelo contienen parámetros numéricos aprendidos a partir de mediciones de audio. El permiso para distribuir los modelos no otorga permiso para usar ni redistribuir las grabaciones. No se ha acreditado la autorización mundial para todas las grabaciones y todos los usos durante el desarrollo. El registro de fuentes detalla los créditos, las licencias declaradas y los derechos pendientes de aclaración.

[Registro de fuentes](../../scripts/library/sources.json) · [Particiones de desarrollo](DEVELOPMENT_SPLITS.md) · [Revisión de derechos de A8](../review/ASTRA_A8.md#high--training-permissions-and-label-quality)

## Validación de desarrollo

Se evaluaron 108 pares de seis sesiones, con 78 casos positivos de desfase
estable y 30 casos en los que se debía rechazar un desfase constante. Un
desfase aceptado cuenta como correcto dentro del margen de ±0.125 ms fijado
de antemano. Los valores son porcentajes con intervalos bootstrap del 95%
por sesión. La precisión divide los desfases correctos entre los aceptados.
La sensibilidad divide los desfases correctos entre las coincidencias
esperadas y cuenta las abstenciones como fallos. La tasa de abstención usa
todos los pares y la aceptación errónea usa todos los casos que se debían
rechazar. La fila del modelo orientativo v1 evalúa su primer candidato.
El umbral de decisión estaba desactivado en el Laboratorio v1 publicado.
El DSP para extractos compara cuatro segundos y el del Laboratorio usa el
par completo. Ambos usan el límite de búsqueda de ±0.5 segundos de v1.

<div class="table-wrap table-wrap--scroll" role="region" tabindex="0" aria-label="Validación de desarrollo">

| Método | Precisión | Sensibilidad | Abstención | Aceptación errónea entre los casos que se debían rechazar |
| --- | ---: | ---: | ---: | ---: |
| DSP v1 para extractos | 72.92 [70.00, 75.00] | 44.87 [42.31, 46.15] | 19.44 [17.59, 21.30] | 43.33 [40.00, 50.00] |
| DSP v1 del Laboratorio | 81.40 [76.19, 85.71] | 44.87 [42.31, 46.15] | 11.11 [8.33, 13.89] | 26.67 [20.00, 33.33] |
| Modelo orientativo v1 | 62.50 [51.72, 71.43] | 38.46 [38.46, 38.46] | 45.37 [36.11, 52.78] | 46.67 [40.00, 53.33] |
| DSP v2 | 100 [100, 100] | 98.72 [96.15, 100] | 23.15 [22.22, 25.00] | 0 [0, 0] |
| V2 con el umbral orientativo simulado | 100 [100, 100] | 98.72 [96.15, 100] | 23.15 [22.22, 25.00] | 0 [0, 0] |

</div>

V2 recuperó 77/78 desfases positivos y clasificó como ambiguo un extracto de
piano de un segundo. Identificó los seis casos de cada condición de rechazo
(deriva, sección insertada, secciones repetidas, silencio y fuentes
distintas). La deriva estimada en los casos de 500 ppm fue de 498.2–508.6 ppm.
El error en el percentil 95 de los desfases aceptados fue de 0.00040 ms. En
los 108 pares, la puntuación de Brier calculada fuera de la aplicación mejoró
de 0.0823 a 0.0370 y el error de calibración esperado (ECE) subió de 0.0663 a
0.0875. El umbral orientativo mantuvo todos los casos aceptados. La mejora
de alineación medida se debió al DSP. [Métricas por caso y grupos de calibración](evaluation-matching-v2.json)

La prueba aparte de diez minutos usa un par mono a 48 kHz por fuente de
validación, con tres extractos de dos segundos distribuidos en cada línea de
tiempo. V2 recuperó el desfase establecido de 7.375 segundos en los seis
pares, sin abstenciones. Solo la FFT del Laboratorio v1 superó el presupuesto
de análisis de 256 MiB del navegador. La búsqueda v2 a la frecuencia de
referencia leyó bloques de PCM de tamaño limitado incluso con un extracto
cercano al final. La prueba abarca líneas de tiempo largas con contenido
disperso. El audio largo y denso, así como el multicanal, sigue dependiendo
de la memoria disponible para el PCM decodificado y el análisis.
[Validación de larga duración e intervalos](evaluation-matching-v2.json)

## Resultados de v1 citados por la revisión externa

La [evaluación archivada de v1](evaluation-matching.json) indica
`test.deterministic.recall = 106/115 = 92.17%` y
`test.ml.recall = 105/115 = 91.30%` en 145 pares al contar las abstenciones
como fallos. Ambos métodos alcanzaron una precisión del 100%. El ECE fue
de 0.0624 para las puntuaciones deterministas y de 0.0067 para el modelo
entre los pares medibles. Los pesos publicados de v1 desactivan las
decisiones de coincidencia y ordenación. La evaluación archivada midió los
primeros cuatro segundos de un extracto y buscó en un rango de desfases
limitado. Sus tasas describen la clasificación de identidad en esa prueba
anterior. La prueba de v2 exige recuperar el desfase correcto y rechazar
ediciones, secciones repetidas y deriva.

## Límites actuales

Las señales casi periódicas, débiles o con poco solapamiento y las
coincidencias en conflicto pueden provocar una abstención. El análisis
admite mono y estéreo de 8 a 384 kHz. El promedio de canales deja
indeterminado su orden y puede cancelar señales en oposición de fase.
El PCM nativo decodificado debe caber en la memoria del dispositivo, aunque
el análisis lo lea por bloques. Las pruebas de deriva y edición abarcan
transformaciones individuales controladas. Una deriva intensa y prolongada
puede dispersarse entre varios grupos de candidatos iniciales. Las ediciones
pequeñas o complejas pueden producir un resultado insuficiente o ambiguo.

Consulta las [instrucciones para reproducir el desarrollo](../../ml/README.md).

## Evaluación sellada

La [evaluación sellada concluida](SEALED_EVALUATION.md) usó cuatro archivos de
tres sesiones para generar 72 pares, con 52 coincidencias esperadas. Los
intervalos del 95% se calcularon con 1,000 réplicas bootstrap por sesión.
La sensibilidad cuenta las abstenciones como fallos. Cuando las tres
sesiones dan el mismo resultado, el intervalo se reduce a un único valor.

<div class="table-wrap table-wrap--scroll" role="region" tabindex="0" aria-label="Evaluación sellada">

| Método | Precisión | Sensibilidad | Tasa de coincidencias falsas | Abstención |
| --- | ---: | ---: | ---: | ---: |
| DSP v2 | 100% | 100% | 0% | 22.2% |
| V2 con umbral orientativo | 100% | 98.1% [96.2–100] | 0% | 23.6% [22.2–25.0] |

</div>

Las grabaciones y sesiones selladas son distintas de las del desarrollo.
Es posible que el violinista de la Allemande también toque en la grabación
de validación de la BWV 1001, de modo que la independencia de los intérpretes
sigue sin resolverse. El análisis previsto sin la Allemande conservó dos
sesiones y 34 pares, con 26 coincidencias esperadas. V2 obtuvo 100% de
precisión, 100% de sensibilidad y 23.5% de abstención. Las 0/8 coincidencias
falsas de este subconjunto corresponden únicamente a los otros casos que se
debían rechazar. Se excluyeron todos los pares de grabaciones no relacionadas.
Tres sesiones aportan evidencia limitada sobre las tasas de error en otras
grabaciones.

## Ficha archivada del modelo v1

`labsound.match@1` evalúa si dos extractos contienen una grabación común y
puede indicar cambios de masterización. La correlación cruzada determinista
a la frecuencia de muestreo nativa decide la alineación. Su cálculo de
desfase, polaridad y ganancia sigue gobernando la comparación. El modelo
ofrece una probabilidad orientativa de identidad, hipótesis iniciales con
puntuaciones y un aviso de posibles cambios de masterización. La aptitud
para una prueba ABX formal se determina aparte.

### Datos y métodos

Ocho grabaciones CC0 del catálogo de LabSound y nueve extractos auditados
localmente (CC0, dominio público o CC BY 3.0) se dividen por fuente original
en 8 de entrenamiento, 4 de validación y 5 de prueba reservada. Los extractos
relacionados de Fígaro se mantienen juntos y se excluyen de los pares
negativos. El manifiesto registra identificadores, procedencia, sumas de
verificación, licencias y ubicaciones de los extractos. Los ejemplos de
alineación incluyen MP3, AAC, Opus y Vorbis con FFmpeg a tres tasas de bits
cada uno, cambios de ±12 dB y recorte de amplitud, recortes temporales,
polaridad, conversión de frecuencia de muestreo, ruido, ecualización,
compresión, limitación, intercambio de canales y deriva de 500 ppm.
Grabaciones distintas de piano, guitarra y jazz aportan pares negativos de
tipo similar. También se incluyen grabaciones sin relación, cuartos del
audio repetidos en bucle y silencio. El par periódico idéntico tiene identidad
de fuente conocida y alineación temporal ambigua.

Los primeros cuatro segundos de PCM mono o estéreo de 44.1/48 kHz se reducen
a una señal central de 8 kHz mediante promediado ponderado por las fracciones
de cada muestra. La correlación cruzada global normalizada mediante FFT
propone los tres máximos locales principales dentro de ±0.5 s. Cuatro
segmentos analizados de forma independiente permiten estimar la concordancia
de desfase y la correlación. Las características espectrales usan 24 ventanas
Hann solapadas de 512 muestras, 16 bandas resumen en escala log-mel, 12 clases
cromáticas, huellas de dos picos y tres bandas de coherencia espectral cruzada.
Las diferencias de energía por cuartos del solapamiento son aproximaciones
en dB RMS sin ponderar. La ganancia de escucha se rige por BS.1770.

Se ajustan modelos de regresión logística y de potenciación de gradiente
por histogramas para cada salida. La selección usa la pérdida logarítmica
de validación con calibración logística unidimensional ajustada en
validación. Las etiquetas de entrenamiento de los candidatos usan un error
real ≤125 μs. La identidad se acepta con ≥0.8, se rechaza con ≤0.2
y queda sin veredicto entre ambos límites. También causan abstención una
relación entre los dos picos principales inferior a 1.05, un pico en el
límite de búsqueda, silencio o desfases discordantes entre segmentos con
correlación máxima ≥0.35. Los avisos de masterización requieren ≥0.8 y una
identidad de alta confianza y sin ambigüedad. Tanto la extracción de
características como la puntuación se ejecutan íntegramente en el dispositivo.
[Evaluación, identificadores de las particiones y procedencia](evaluation-matching.json)

### Resultados de la prueba reservada

<div class="table-wrap table-wrap--scroll" role="region" tabindex="0" aria-label="Resultados de la prueba reservada">

| Método | Precisión | Sensibilidad | Tasa de coincidencias falsas | Abstención |
| --- | ---: | ---: | ---: | ---: |
| Correlación cruzada nativa con los umbrales existentes | 100% | 92.17% | 0/30 | 8.97% |
| Potenciación de gradiente calibrada con filtros de ambigüedad | 100% | 91.30% | 0/30 | 25.52% |

</div>

El conjunto de prueba contiene 145 pares con 115 positivos. Las abstenciones
cuentan como fallos para la sensibilidad. Los intervalos bootstrap del 95%
por fuente para la sensibilidad son 91.30–93.91% para la correlación cruzada
y 91.30–91.30% para el modelo. Para la abstención son 7.59–10.34% y
24.14–26.90%, respectivamente. Los intervalos reducidos a 100% de precisión
y 0% de coincidencias falsas describen las fuentes observadas. Las tasas de
error en otras grabaciones siguen abiertas. Para 110 pares de desfase
constante, la mediana y el percentil 95 del error con el método nativo fueron
0.000030/0.0414 ms frente a 0/0.0688 ms con cualquiera de las dos ordenaciones
iniciales. Los tres métodos resolvieron el 95.45% dentro de 125 μs. Por ello se
conserva el orden de propuestas del método determinista. El estado de la
correlación cruzada actual sigue determinando la decisión.

En 140 pares de prueba con entradas medibles, el ECE de identidad fue de
0.0067 frente a 0.0624 para la confianza sin calibrar de la correlación
cruzada y 0.0106 al usar únicamente las características de la correlación
cruzada. La evaluación incluye los grupos de calibración y las puntuaciones
de Brier. El clasificador de masterización en los 110 positivos conocidos
de desfase constante obtuvo 78.95% de precisión (intervalo del 95% por
fuente de 72.22–88.24%) y 65.22% de sensibilidad (56.52–73.91%) con el umbral
de 0.8, antes de aplicar los filtros de identidad y ambigüedad. Los pesos
seleccionados para los tres clasificadores ocupan 25,599 bytes sin compresión.
El comando de entrenamiento y evaluación tardó 66.85 s. En el navegador
ya inicializado, la inferencia sobre PCM sintético tardó una mediana de
36.9 ms de principio a fin y 1.08 μs por llamada al evaluador.
[Prueba de rendimiento en navegador](browser-benchmark.json)

### Limitaciones

La muestra es reducida, la proporción de pares relacionados es artificial y
se usó una sola compilación de FFmpeg. La probabilidad del modelo describe
las condiciones de esta evaluación. Instrumentos similares, variaciones de
tempo, compresión intensa, ediciones, diferencias de reloj y pasajes
repetidos pueden causar errores. El análisis del canal central puede perder
indicios exclusivos del estéreo y por sí solo deja indeterminado si se
intercambiaron los canales. Una puntuación baja de masterización deja abierta
la identidad del máster. Las frecuencias y disposiciones de canales no
admitidas, así como el PCM demasiado breve, se señalan como casos fuera de
la distribución. Las entradas débiles o ambiguas provocan abstención. Este
filtro cubre las condiciones de entrada conocidas.
