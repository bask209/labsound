# Procedencia de audio sin pérdida v2

`labsound.provenance@2` evalúa indicios de una codificación con pérdida previa
en PCM entero nativo de 16 y 24 bits a 44.1 o 48 kHz, mono o estéreo. Toma
hasta siete intervalos no solapados de cuatro segundos, repartidos de forma
uniforme entre el principio y el final de la grabación. Si solo hay un
intervalo, se centra. Cada intervalo se analiza mediante la caída espectral,
los artefactos temporales, la profundidad efectiva y la actividad del bit
menos significativo. Una señal débil o más de dos características fuera
de los límites de entrenamiento provocan abstención para ese intervalo.
El modelo de potenciación de gradiente por histogramas, entrenado en CPU y
de 16,565 bytes, usa los umbrales de 0.18 y 0.88 por intervalo. El veredicto
del archivo requiere respaldo en al menos el 60% de los intervalos, con un
mínimo de dos si existen dos o más. Si algún intervalo da un veredicto
opuesto, el resultado del archivo es no concluyente.

El Laboratorio muestra la puntuación de los indicios, el corte espectral
estimado y el estado de cada intervalo. También grafica los indicios
medidos en la banda alta de un intervalo representativo. La exportación
JSON incluye los resultados de los intervalos. La puntuación va de 0 a 1.
Incluso con una puntuación baja, la historia de codificación del archivo
sigue siendo desconocida y el resultado no certifica que sea un máster.

## Derechos de las grabaciones

> El entrenamiento utilizó el cuarteto de Suk, el tango de Arturo de Nava y la sonata K.10 de Scarlatti. La validación utilizó la grabación de violín de la BWV 1001 y la grabación de Clark. En el modelo de procedencia, la validación también sirvió para calibrar el modelo y seleccionar su familia. La redistribución pública de las cinco grabaciones sigue en suspenso. Estos archivos de modelo contienen parámetros numéricos aprendidos a partir de mediciones de audio. El permiso para distribuir los modelos no otorga permiso para usar ni redistribuir las grabaciones. No se ha acreditado la autorización mundial para todas las grabaciones y todos los usos durante el desarrollo. El registro de fuentes detalla los créditos, las licencias declaradas y los derechos pendientes de aclaración.

[Registro de fuentes](../../scripts/library/sources.json) · [Particiones de desarrollo](DEVELOPMENT_SPLITS.md) · [Revisión de derechos de A8](../review/ASTRA_A8.md#high--training-permissions-and-label-quality)

## Datos y validación de desarrollo

La [partición de fuentes y sesiones](DEVELOPMENT_SPLITS.md) incluye en
entrenamiento la transferencia histórica del tango de 1907 y en validación
la transferencia histórica vocal de 1913. Los controles incluyen
ecualización, cuatro frecuencias de corte, un método reproducible de reducción
de ruido espectral y restauración, conversión a 44.1 kHz y conversiones de
ida y vuelta a 16, 22.05 y 32 kHz con filtros polifásicos y retención de
muestras. Las variantes positivas usan FFmpeg 7.0.2 con LAME MP3, AAC nativo,
libopus y libvorbis a tres tasas de bits cada uno, además de transcodificaciones
a 44.1 kHz y con ecualización previa. El paquete para navegador
`wasm-media-encoders` se probó en Node para MP3 y Vorbis. Ambas clases se
volvieron a guardar en FLAC con valores enteros redondeados, expandidos o con
dither. El entrenamiento usó 1,645 intervalos utilizables y la validación, 630.

Los 210 archivos de validación incluyen 126 transcodificaciones conocidas y
84 controles. Los valores son porcentajes con intervalos bootstrap del 95%
por sesión. La precisión usa las clasificaciones positivas. La sensibilidad
usa todas las transcodificaciones conocidas y cuenta las abstenciones como
fallos. La tasa de falsos positivos en controles usa todos los controles.
La tasa de abstención usa todos los archivos.

<div class="table-wrap table-wrap--scroll" role="region" tabindex="0" aria-label="Datos y validación de desarrollo">

| Método | Precisión | Sensibilidad | Tasa de falsos positivos en controles | Abstención |
| --- | ---: | ---: | ---: | ---: |
| V1 publicada | 79.59 [70.33, 92.86] | 61.90 [30.14, 88.89] | 23.81 [4.76, 45.24] | 42.38 [16.67, 71.43] |
| V2 | 93.85 [83.67, 100] | 48.41 [20.63, 76.19] | 4.76 [0, 14.29] | 53.33 [26.19, 80.95] |

</div>

V2 dio cuatro falsos positivos, todos en variantes filtradas o remuestreadas
de `synth-pulse`. La v1 publicada dio 20. La mayor precisión coincide con
17 detecciones positivas menos y más abstenciones. El número reducido de
sesiones y el uso de la validación para escoger la familia del estimador
limitan la generalización. Las variantes aproximan la restauración y la
conversión de frecuencia de muestreo. Hay poca representación de cadenas
de transferencia históricas y versiones de codificadores. Un muestreo de
intervalos uniforme puede pasar por alto cambios breves. La banda limitada
de forma natural o por procesamiento puede imitar artefactos de códec.
[Clasificaciones por fuente y puntuaciones por intervalo](evaluation-provenance-v2.json)

Consulta las [instrucciones para reproducir el desarrollo](../../ml/README.md).

## Resultados de v1 citados por la revisión externa

La [evaluación archivada de v1](evaluation-provenance.json) recoge las
categorías publicadas en `test.ml`. Entre 260 variantes de cinco fuentes
obtuvo 65 detecciones de 140 transcodificaciones (46.43% de sensibilidad),
65 aciertos de 83 clasificaciones positivas (78.31% de precisión), 18 falsos
positivos en 120 controles sin pérdida (15.00%) y 121 abstenciones (46.54%).
La publicación de la probabilidad estaba desactivada. La prueba reservada
anterior se volvió a ejecutar tras refinar las características y constituye
evidencia histórica de desarrollo.

## Evaluación sellada

La [evaluación sellada concluida](SEALED_EVALUATION.md) utilizó cuatro archivos
de tres sesiones, con 84 transcodificaciones conocidas y 56 controles. Los
intervalos del 95% se calcularon con 1,000 réplicas bootstrap por sesión.
Cuando las tres sesiones dan el mismo resultado, el intervalo se reduce a
un único valor.

<div class="table-wrap table-wrap--scroll" role="region" tabindex="0" aria-label="Evaluación sellada">

| Modelo | Precisión | Sensibilidad | Tasa de falsas alarmas en controles | Abstención |
| --- | ---: | ---: | ---: | ---: |
| v2 | 100% (42/42) | 50.0% [33.3–69.8] | 0% (0/56) | 49.3% [27.6–68.6] |

</div>

V2 marcó 42 de 84 transcodificaciones, indicó ausencia de indicios en 1 y
se abstuvo en 41. Las 42 transcodificaciones sin marcar cuentan como fallos.
Entre los 56 controles, indicó ausencia de indicios en 28 y se abstuvo en
28. El evaluador no añadió codificación con pérdida a los controles. Sus
historiales de codificación anteriores son desconocidos.

Las grabaciones y sesiones selladas son distintas de las del desarrollo.
Es posible que el violinista de la Allemande también toque en la grabación
de validación de la BWV 1001, de modo que la independencia de los intérpretes
sigue sin resolverse. El análisis previsto sin la Allemande conservó 70
casos. V2 marcó 28 de 42 transcodificaciones, indicó ausencia de indicios en
1 y se abstuvo en 13. La sensibilidad fue del 66.7% [57.1–76.2], sin falsas
alarmas en 28 controles y con 30.0% de abstención en total. Tres sesiones
aportan evidencia limitada sobre las tasas de error en otras grabaciones.

## Ficha archivada del modelo v1

`labsound.provenance@1` examina PCM decodificado sin pérdida en busca de
indicios compatibles con una codificación previa con pérdida. El análisis
devuelve los indicios medidos, un motivo cuando el resultado es no
concluyente y una categoría conservadora. Un contenedor sin pérdida puede
conservar muestras producto de una codificación con pérdida anterior. Un
corte espectral también puede provenir de la grabación, la mezcla, la
ecualización o la conversión de frecuencia de muestreo. La historia del
archivo sigue sin resolverse.

### Datos

La partición sin fuentes compartidas tiene 8 fuentes de entrenamiento, 4
de validación y 5 de prueba. Usa 8 másteres CC0 del catálogo y 9 referencias
auditadas localmente. Las referencias relacionadas de Fígaro permanecen en
entrenamiento. Las etiquetas indican si el experimento aplicó una
codificación adicional con pérdida. Los másteres del catálogo tienen
procedencia conocida. La historia completa de las referencias locales
puede ser desconocida.

FFmpeg 7.0.2 codificó MP3, AAC, Opus y Vorbis a tres tasas de bits cada uno
y los decodificó de vuelta a PCM. Los ejemplos de Opus usan 48 kHz. Algunas
entradas se filtraron con un paso bajo antes de codificar. Los controles
sin pérdida incluyen PCM original, cuatro frecuencias de paso bajo con
pendiente pronunciada, caída gradual de estilo antiguo, conversión
limitada en banda desde 16/22.05/32 kHz y conversión con retención de orden
cero e imágenes espectrales audibles. Ambos grupos se guardaron y
decodificaron como FLAC real de 16 o 24 bits, con muestras redondeadas, con
dither y con muestras de 16 bits completadas con ceros hasta 24 bits.
El JSON de evaluación incluye hashes de las fuentes originales,
atribución, partición, preprocesamiento y resultados por transformación.
[JSON de evaluación](evaluation-provenance.json)

### Mediciones y criterios de publicación

Se analizan los primeros cuatro segundos de PCM nativo a 44.1 o 48 kHz,
mono o estéreo, con valores enteros exactos para medir la resolución. Se
obtienen 128 espectros Hann periódicos de 2,048 muestras, espaciados de
manera uniforme. Se promedian las potencias de los canales y se informa de
la potencia en bandas de 0.5 kHz por encima de 12 kHz. Las características
miden la caída espectral al 95% y al 99.9%, caídas y huecos de bandas
locales, percentiles bajos de potencia en la banda alta, potencia relativa y
planitud. El corte estimado combina caídas por ventana en dos bandas
vecinas de 1 kHz y su rango usa los percentiles de ventana 10 a 90
ampliados en media banda. Describe la variación a lo largo del extracto.
Otro par de características usa intervalos de 125 Hz para medir caídas
abruptas en bandas de 250 Hz y la frecuencia con que un corte estrecho
queda a menos de 250 Hz de la mediana.

Una envolvente de energía de la segunda diferencia mide actividad en
periodos de transformación comunes de 120, 576, 960, 1024 y 1152 muestras.
Las puntuaciones de reflexión espectral miden potencia similar a imágenes
cerca de anteriores frecuencias de Nyquist. Los bits efectivos cuentan
los planos de bits por encima de los planos inferiores compuestos solo
por ceros. La característica LSB indica la fracción de muestras enteras
cuyo bit menos significativo está activado. Estas medidas también pueden
reflejar edición, dither y conversión de frecuencia de muestreo.

La regresión logística y la potenciación de gradiente por histogramas se
ajustan con las fuentes de entrenamiento. Se selecciona el método por la
pérdida logarítmica de validación después de calibrar con regresión
logística. Para publicar se requieren al menos ocho clasificaciones y un
valor predictivo de al menos 75% por categoría en ambas particiones.
Para mostrar la probabilidad también deben cumplir ambas categorías y el
ECE de cinco grupos de igual anchura debe ser como máximo 0.10 en cada
partición independiente. Los límites de decisión son 0.20 y 0.80. Un
extracto requiere señal utilizable en al menos el 65% de las ventanas y
valores nativos de 16 o 24 bits. También hay abstención cuando más de dos
características quedan fuera del rango entre los percentiles 1 y 99 de
entrenamiento, ampliado en la mitad de su anchura. Esto comprueba la
distribución de las características medidas dentro de un alcance limitado.

### Resultados de la prueba reservada

La prueba reservada contiene 260 FLAC de cinco fuentes, con 140
transcodificaciones conocidas y 120 controles sin pérdida. La regla
heurística que solo usa el corte compara los extremos de bandas de 14 a
20 kHz y marca caídas medianas de al menos 18 dB.

<div class="table-wrap table-wrap--scroll" role="region" tabindex="0" aria-label="Resultados de la prueba reservada">

| Método | Precisión de las detecciones | Sensibilidad a las transcodificaciones | Falsos positivos | Abstención |
| --- | ---: | ---: | ---: | ---: |
| Regla heurística basada solo en el corte | 78.79% | 18.57% | 7/120 | 0% |
| Potenciación de gradiente calibrada con umbrales de puntuación | 78.31% | 46.43% | 18/120 | 46.54% |

</div>

Los intervalos bootstrap del 95% por fuente para el clasificador son
63.63–98.28% de precisión, 22.14–72.14% de sensibilidad, 0.83–37.50% de
tasa de falsos positivos y 22.69–70.38% de abstención. Entre los 18 falsos
positivos, 10 procedieron de los 40 controles con paso bajo y 5 de los 30
controles convertidos con banda limitada. La regla del corte dio menos
positivos y pasó por alto muchas más transcodificaciones conocidas. Ambas
categorías aprendidas cumplen el criterio de publicación. El valor
predictivo de la categoría de puntuación baja en la prueba reservada fue
de 78.57% (intervalo del 95% de 63.62–100% por fuente). El ECE fue de 0.1328
en prueba y 0.0305 en validación. La aplicación omite la probabilidad para
estos pesos.

Añadir las características espectrales más estrechas redujo la pérdida
logarítmica de validación de 0.3980 a 0.3176. Las fuentes de la prueba
reservada se volvieron a usar para evaluar el refinamiento tras la
evaluación inicial. El ajuste y la selección en validación usaron otras
fuentes.

El modelo ocupa 17,128 bytes. El entrenamiento y la evaluación tardaron
124.07 s con el preprocesamiento, con un máximo de memoria residente
declarado de 248,784 KiB. En Chromium ya inicializado, la inferencia tardó
una mediana de 16.8 ms de principio a fin y 2.44 μs por llamada independiente
al evaluador.
[Prueba de rendimiento en navegador](browser-benchmark.json)

### Limitaciones

El corpus es reducido, incluye material generado por procedimientos y usa
una sola versión de FFmpeg. Un límite natural de banda, un solo hueco
espectral, una profundidad de bits baja estimada o una periodicidad sin
explicación pueden tener distintas causas. Los códecs con pérdida de alta
tasa y el audio con pérdida restaurado después pueden ser difíciles de
detectar. La ausencia de indicios se refiere al extracto y las
características examinadas. El estado del original sigue sin resolverse.
La prevalencia real y las historias de grabación desconocidas pueden
cambiar el valor predictivo. El motor y los indicios visuales se ejecutan
en el dispositivo.
