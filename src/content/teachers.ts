/**
 * Lessons for teachers. EN and ES are written independently, same facts.
 * `[[key]]` is replaced by the dictionary text of that key, so a step always names a button exactly as the room does.
 * In a table, a cell that starts with "?" is the answer: the student sheet leaves it blank.
 * Curriculum lines paraphrase wording read on the official page on 2026-12-29. They say what a lesson supports, never that it covers it.
 */
import type { Locale } from '../contracts';
import type { ExhibitId } from '../lib/i18n/routes';

export type LessonId = 'waves' | 'fourier' | 'microscope';
export interface Lesson {
  id: LessonId;
  title: string; subject: string; ages: string; minutes: number; aim: string;
  need: string[];
  steps: { min: number; h: string; p: string[] }[];
  /** What a pair does with the room open, printed on the student sheet. */
  tasks: string[];
  table: { caption: string; head: string[]; rows: string[][] };
  picture: { task: string; answer: string; alt: string };
  questions: { q: string; a: string; lines: number }[];
  belief: { wrong: string; right: string };
  leaves: string[];
  supports: { name: string; text: string; url: string }[];
}
interface TeachersText {
  title: string; metaTitle: string; description: string; lede: string;
  pick: string; minutes: string; min: string; open: string; printStudent: string; printTeacher: string;
  factsTitle: string; facts: { h: string; p: string; privacy?: true }[];
  aim: string; need: string; steps: string; table: string; questions: string; answer: string; onSheet: string; belief: string; leaves: string; supports: string; supportsNote: string;
  name: string; date: string; inRoom: string; teacherSheet: string;
  lessons: Lesson[];
}

export const LESSON_ROUTE: Record<LessonId, ExhibitId> = { waves: 'exhibit.waves', fourier: 'exhibit.fourier', microscope: 'exhibit.microscope' };

const NGSS_HS = 'https://www.nextgenscience.org/dci-arrangement/hs-ps4-waves-and-their-applications-technologies-information-transfer';
const NGSS_MS = 'https://www.nextgenscience.org/dci-arrangement/ms-ps4-waves-and-their-applications-technologies-information-transfer';
const KS3 = 'https://www.gov.uk/government/publications/national-curriculum-in-england-science-programmes-of-study/national-curriculum-in-england-science-programmes-of-study';
const AQA_PHYSICS = 'https://www.aqa.org.uk/subjects/physics/gcse/physics-8463/specification/subject-content/waves';
const AQA_CS = 'https://www.aqa.org.uk/subjects/computer-science/gcse/computer-science-8525/specification/subject-content/fundamentals-of-data-representation';
const ESO = 'https://www.boe.es/buscar/act.php?id=BOE-A-2022-4975';
const BACH = 'https://www.boe.es/buscar/act.php?id=BOE-A-2022-5521';
const DBA = 'https://www.colombiaaprende.edu.co/sites/default/files/files_public/2022-06/DBA_C.Naturales-min.pdf';
const EBC = 'https://www.mineducacion.gov.co/1621/articles-81033_archivo_pdf.pdf';

const en: TeachersText = {
  title: 'Three sound lessons, ready to teach',
  metaTitle: 'Sound lessons for teachers: waves, harmonics and sampling | LabSound',
  description: 'Three free lessons on sound for ages 12 to 18, with timed steps, answers and printable sheets. They run in the browser, with no accounts and no adverts.',
  lede: 'For physics, music and technology classes. Each one needs a projector or a phone per pair, and nothing to install.',
  pick: 'Choose a lesson', minutes: '{n} minutes', min: '{n} min', open: 'Open the room: {room}', printStudent: 'Print student sheet', printTeacher: 'Print teacher sheet',
  factsTitle: 'Before you plan',
  facts: [
    { h: 'Free, with no accounts', p: 'No sign-up for you or your students, and no adverts.' },
    { h: 'Nothing leaves the device', p: 'LabSound does not collect names, answers or results. Like any website, its host sees which pages are requested.', privacy: true },
    { h: 'Phones, tablets, Chromebooks', p: 'Any recent browser works. One computer and a projector are enough for the whole class.' },
    { h: 'No headphones needed', p: 'All three lessons work through one speaker. If every pair plays sound at once, share earphones or take turns.' },
    { h: 'Quiet from the start', p: 'Sounds start at a low level. Set a comfortable volume once. While something plays, the red button at the top stops it.' },
    { h: 'One address to allow', p: 'Pages and sounds all come from labsound.org. Play one sound on the school network the day before.' },
  ],
  aim: 'Aim', need: 'What you need', steps: 'Steps', table: 'Table', questions: 'Questions', answer: 'Answer', onSheet: 'On the student sheet', belief: 'A likely misconception', leaves: 'What the model leaves out', supports: 'Curriculum links',
  supportsNote: 'This lesson supports these points. It does not cover them in full.',
  name: 'Name', date: 'Date', inRoom: 'In the room', teacherSheet: 'Teacher sheet',
  lessons: [
    {
      id: 'waves', title: 'Can two sounds make silence?', subject: 'Physics', ages: '12 to 16', minutes: 30,
      aim: 'Students show that two waves can add up or cancel, and use the difference between two frequencies to predict beats.',
      need: ['A computer, a projector and a speaker, or one phone or tablet per pair', 'The student sheet, one per pair'],
      steps: [
        { min: 4, h: 'Vote', p: ['Open the Wave Room and read its question aloud: “[[engRoomsA.wQuestion]]” Count hands, then press [[engRoomsA.wYes]] or [[engRoomsA.wNo]] for the majority.'] },
        { min: 8, h: 'Find a quiet spot', p: ['Press [[engRoomsA.wPlay]], then [[engRoomsA.wQuietBtn]]. The listener moves and the tone almost disappears, although both speakers are still playing.', 'Read [[field.pathDiff]] under the picture: 0.50 m. Press [[field.level]] to see all the dark, quiet bands.'] },
        { min: 5, h: 'Double the frequency', p: ['Leave the listener there. Ask what will happen, then move [[waves.frequency]] from 343 to 686 Hz. The tone comes back. On a computer, the arrow keys move a slider one step at a time.'] },
        { min: 8, h: 'Count beats', p: ['Scroll down to [[waves.presets]]. Press [[waves.presetBeats]] and [[waves.listenSum]]. Set [[waves.waveB]] to 441, 442 and 443 Hz in turn, and count the swells for five seconds each time.', 'Finish with [[waves.presetCancel]]: two equal tones, exactly out of step, add up to nothing.'] },
        { min: 5, h: 'Answer the questions', p: ['Pairs write their answers, then compare them with another pair.'] },
      ],
      tasks: ['Press [[engRoomsA.wPlay]], then [[engRoomsA.wQuietBtn]]. What is the path difference at the quiet spot?', 'Scroll down to [[waves.presets]] and press [[waves.presetBeats]], then [[waves.listenSum]]. Set [[waves.waveB]] to each frequency in the table and count.'],
      table: { caption: 'Wave A stays at 440 Hz. Count how often the sound swells.', head: ['Wave B', 'Swells in 5 seconds', 'Swells per second'], rows: [['441 Hz', '?5', '?1'], ['442 Hz', '?10', '?2'], ['443 Hz', '?15', '?3']] },
      picture: {
        task: 'Two speakers send out waves, seen from above. Solid circles are crests and dashed circles are troughs. Mark three places where a solid line crosses a dashed one. What would you hear there?',
        answer: 'Almost nothing. A crest and a trough arrive together, so they push against each other. The marked spots are examples: any solid line crossing a dashed one is right.',
        alt: 'Two sets of circles around two speakers. Rings mark points where a crest of one meets a trough of the other.',
      },
      questions: [
        { q: 'Sound travels about 343 metres per second. How long is one wave of a 343 Hz tone? How much farther must one of the two sounds travel to arrive exactly out of step?', a: 'One wave is 343 ÷ 343 = 1 m long. Half a wave is 0.5 m, which is the path difference the room shows.', lines: 3 },
        { q: 'At the same spot, the frequency doubles to 686 Hz. Why does the sound come back?', a: 'The wave is now 0.5 m long, so the extra 0.5 m is one whole wave. The two sounds arrive in step again.', lines: 3 },
        { q: 'Tones of 440 Hz and 437 Hz play together. How many swells do you hear per second?', a: 'Three. The number of beats per second is the difference between the frequencies: 440 − 437 = 3.', lines: 2 },
        { q: 'It is almost silent at the quiet spot. Has the energy of the sound disappeared?', a: 'No. Other places are louder than they would be with one speaker. The waves spread the energy differently, as the bright and dark bands show.', lines: 3 },
      ],
      belief: { wrong: 'Two sounds together are always louder than one.', right: 'It depends on whether they arrive in step. Equal sounds can add up, partly cancel or cancel completely.' },
      leaves: ['The room is open air with two perfect point sources. In a classroom, sound bounces off walls, so quiet spots are blurred and harder to find.', 'The picture is in slow motion.', 'The beat tones repeat one second of sound, so you may notice a faint tick each second.'],
      supports: [
        { name: 'NGSS HS-PS4-1', text: 'Uses mathematics to relate the frequency, wavelength and speed of waves.', url: NGSS_HS },
        { name: 'NGSS core idea PS4.A, listed with HS-PS4-3', text: 'Waves can add or cancel as they cross, depending on their relative phase.', url: NGSS_HS },
        { name: 'England, key stage 3 science, physics: observed waves', text: 'Water waves can be reflected, and can add or cancel (superposition). This lesson shows the same idea with sound.', url: KS3 },
        { name: 'AQA GCSE Physics 8463, 4.6.1.2', text: 'Describes waves by amplitude, wavelength, frequency and period, and uses the wave equation.', url: AQA_PHYSICS },
      ],
    },
    {
      id: 'fourier', title: 'What is a square wave made of?', subject: 'Music and physics', ages: '12 to 16', minutes: 35,
      aim: 'Students hear that harmonics change the character of a note and not the note itself, and build a wave from its recipe.',
      need: ['A computer, a projector and a speaker, or one tablet or laptop per pair (phones work, with more scrolling)', 'The student sheet, one per pair, and a calculator'],
      steps: [
        { min: 5, h: 'Vote', p: ['Open the Fourier Factory and read its question: “[[engRoomsA.fQuestion]]” Vote, press [[fourier.listen]], then [[engRoomsA.fEdit]]. The shape changes and so does the sound. Press [[engRoomsA.fUndo]].'] },
        { min: 8, h: 'One note, four sounds', p: ['Ask the class to hum the note. Under [[fourier.harmonics]], choose [[fourier.shapes.sine]], [[fourier.shapes.triangle]], [[fourier.shapes.square]] and [[fourier.shapes.sawtooth]] while it plays. The hummed note still fits every time.', 'Which one sounds softest, and which one buzzes most?'] },
        { min: 7, h: 'Read the recipe', p: ['Choose [[fourier.shapes.square]]. Move [[fourier.count]] down to 1, then slowly up to 9. The corners sharpen as harmonics join.', 'Look at [[fourier.spectrumTitle]]: only 1, 3, 5, 7 and 9 have a bar. Harmonic 3 is a third as strong as the first, harmonic 5 a fifth. Pairs fill in the table.'] },
        { min: 10, h: 'Build it by hand', p: ['Press [[depth.understand]] at the top, then [[common.reset]] and [[fourier.shapes.sine]]. Move the numbered sliders to the amplitudes in the table. The line under the circles shows the value of the slider you are moving.', 'Close is enough. When the recipe fits, the room says that you built a square wave by hand.'] },
        { min: 5, h: 'Answer the questions', p: ['Pairs write their answers, then compare them with another pair.'] },
      ],
      tasks: ['Choose [[fourier.shapes.sine]], [[fourier.shapes.triangle]], [[fourier.shapes.square]] and [[fourier.shapes.sawtooth]] under [[fourier.harmonics]] and listen. What changes, and what stays the same?', 'Fill in the table. Then press [[depth.understand]], [[common.reset]] and [[fourier.shapes.sine]], and move the numbered sliders to your amplitudes.'],
      table: { caption: 'Recipe for a square wave at 220 Hz. Frequency: 220 × harmonic. Amplitude: 1.27 ÷ harmonic.', head: ['Harmonic', 'Frequency', 'Amplitude'], rows: [['1', '220 Hz', '1.27'], ['3', '?660 Hz', '?0.42'], ['5', '?1,100 Hz', '?0.25'], ['7', '?1,540 Hz', '?0.18'], ['9', '?1,980 Hz', '?0.14']] },
      picture: {
        task: 'Draw the bars of the square wave: how strong is each harmonic?',
        answer: 'Five bars, at 1, 3, 5, 7 and 9. Each is the first bar divided by its number.',
        alt: 'Bar chart of amplitude for harmonics 1 to 9. Bars at 1, 3, 5, 7 and 9: 1.27, 0.42, 0.25, 0.18 and 0.14.',
      },
      questions: [
        { q: 'Which harmonics are missing from a square wave?', a: 'The even ones: 2, 4, 6, 8 and so on.', lines: 1 },
        { q: 'You add harmonics to a 220 Hz tone. Why do you still hear the same note?', a: 'The whole wave still repeats 220 times per second, and the pitch normally follows that repetition. The harmonics change the timbre, which is the character of the sound.', lines: 3 },
        { q: 'In a triangle wave, harmonic 3 has a ninth of the strength of the first. In a square wave it has a third. Which one sounds brighter, and why?', a: 'The square wave. More of its strength is in the higher harmonics.', lines: 2 },
        { q: 'A flute and a violin play the same note. Name one reason why they sound different.', a: 'Their harmonics have different strengths. Other good answers: the way the note starts, and the noise of breath or bow.', lines: 2 },
      ],
      belief: { wrong: 'Adding higher harmonics makes a higher note.', right: 'It makes the same note brighter. The note rises when the whole wave repeats more often.' },
      leaves: ['These tones are perfectly steady. In a real instrument the harmonics shift and fade at different rates, and there is noise from breath, bow or fingers.', 'A true square wave has endless harmonics. With only a few, small ripples stay near the corners.', 'All mixes are played at the same peak level, so some sound louder than others.'],
      supports: [
        { name: 'NGSS MS-PS4-1', text: 'Describes a simple wave model with mathematics, including how amplitude relates to energy. This lesson works on frequency and amplitude, not on energy.', url: NGSS_MS },
        { name: 'England, key stage 3 science, physics: sound waves', text: 'Frequencies of sound waves, measured in hertz.', url: KS3 },
        { name: 'AQA GCSE Physics 8463, 4.6.1.2', text: 'Describes waves by amplitude, wavelength, frequency and period.', url: AQA_PHYSICS },
      ],
    },
    {
      id: 'microscope', title: 'How often must you measure a sound?', subject: 'Technology, computing and physics', ages: '13 to 18', minutes: 35,
      aim: 'Students find that a recording must take more than two samples per wave, and hear what goes wrong when it does not.',
      need: ['A computer, a projector and a speaker, or one phone or tablet per pair', 'The student sheet, one per pair, and a calculator'],
      steps: [
        { min: 4, h: 'Vote', p: ['A digital recording is a list of measurements, called samples. Open the Digital Microscope and read its question: “[[engRoomsA.mQuestion]]” Vote with [[engRoomsA.mYes]] or [[engRoomsA.mNo]].'] },
        { min: 6, h: 'Hear it drop', p: ['Press [[engRoomsA.mPlay]]: a 5,000 Hz tone, measured 48,000 times per second. Then press [[engRoomsA.mDemo]]. Now you hear 3,000 Hz.', 'In the picture, the dots are the samples and the dashed line is the original. The slower wave passes through the same dots, so the samples cannot tell the two apart.'] },
        { min: 10, h: 'Find the rule', p: ['Stay at [[microscope.sampleRate]] 8 kHz. Set [[microscope.signalF]] to each value in the table. The line under the buttons gives the frequency you hear.', 'Up to half the sample rate, nothing changes. Above it, the tone folds back: 8,000 minus the frequency.'] },
        { min: 5, h: 'Repair it', p: ['Set the tone to 5,000 Hz again and press 16 kHz. Half of 16,000 is 8,000, so 5,000 Hz fits and the right pitch returns.'] },
        { min: 5, h: 'Fewer bits', p: ['Choose 48 kHz and set the tone to 440 Hz. Slide [[microscope.bits]] from 16 down to 3. The pitch stays, but each measurement is rounded more, and the tone turns rough.'] },
        { min: 5, h: 'Answer the questions', p: ['Pairs write their answers, then compare them with another pair.'] },
      ],
      tasks: ['Press [[engRoomsA.mPlay]], then [[engRoomsA.mDemo]]. What happens to the pitch?', 'Stay at 8 kHz. Set [[microscope.signalF]] to each value in the table and write down the frequency you hear.'],
      table: { caption: 'Sample rate: 8 kHz, which is 8,000 samples per second.', head: ['Tone played', 'Tone heard'], rows: [['1,000 Hz', '?1,000 Hz'], ['3,000 Hz', '?3,000 Hz'], ['5,000 Hz', '?3,000 Hz'], ['6,000 Hz', '?2,000 Hz'], ['7,000 Hz', '?1,000 Hz']] },
      picture: {
        task: 'The dashed line is a 5,000 Hz tone. The dots are its samples, 8,000 per second. Draw the slowest smooth wave that passes through every dot. Count its waves: what is its frequency?',
        answer: '3,000 Hz: three waves in one thousandth of a second. The original makes five in the same time.',
        alt: 'One millisecond of a dashed 5,000 Hz wave with nine dots. A solid 3,000 Hz wave passes through the same nine dots.',
      },
      questions: [
        { q: 'At 8,000 samples per second, which tone do you hear if the original is 6,500 Hz?', a: '8,000 − 6,500 = 1,500 Hz.', lines: 2 },
        { q: 'A CD takes 44,100 samples per second. What is the highest frequency it can store? Is that enough for human hearing, which reaches about 20,000 Hz?', a: 'Just under half: 22,050 Hz. Yes, that is enough.', lines: 2 },
        { q: 'One minute of CD sound has 44,100 samples per second, 16 bits per sample and 2 channels. How big is it in megabytes, without compression?', a: '44,100 × 16 × 2 × 60 = 84,672,000 bits. Divided by 8, that is 10,584,000 bytes, or about 10.6 MB.', lines: 3 },
        { q: 'Is the sound between two samples lost?', a: 'No, as long as every frequency is below half the sample rate. Then only one wave fits the samples, and the player rebuilds it.', lines: 3 },
      ],
      belief: { wrong: 'Digital sound comes out as a staircase, so more samples always sound smoother.', right: 'The player rebuilds a smooth wave. More samples let it store higher tones, and add nothing to the tones that already fit.' },
      leaves: ['Real recorders remove the tones that are too high before measuring, so you rarely hear this effect in music.', 'The room uses one pure tone. Music contains many at once.', 'Real converters have small errors of their own that are not modelled here.'],
      supports: [
        { name: 'NGSS MS-PS4-3', text: 'Uses information to support the claim that digitized signals carry information more reliably than analog ones. This lesson explains what a digitized signal is.', url: NGSS_MS },
        { name: 'NGSS HS-PS4-2', text: 'Evaluates questions about the advantages of storing and sending information digitally.', url: NGSS_HS },
        { name: 'AQA GCSE Computer Science 8525, 3.3.7', text: 'Representing sound: sampling, sampling rate, sample resolution and file size.', url: AQA_CS },
      ],
    },
  ],
};

const es: TeachersText = {
  title: 'Tres clases de sonido listas para dar',
  metaTitle: 'Clases de sonido para docentes: ondas, armónicos y muestreo | LabSound',
  description: 'Tres clases gratuitas sobre el sonido para estudiantes de 12 a 18 años, con tiempos, respuestas y hojas para imprimir. Funcionan en el navegador, sin cuentas ni anuncios.',
  lede: 'Para física, música y tecnología. Basta un proyector o un celular por pareja, y no hay que instalar nada.',
  pick: 'Elige una clase', minutes: '{n} minutos', min: '{n} min', open: 'Abrir la sala: {room}', printStudent: 'Imprimir hoja para estudiantes', printTeacher: 'Imprimir hoja para docentes',
  factsTitle: 'Antes de planear',
  facts: [
    { h: 'Gratis y sin cuentas', p: 'Ni tú ni tus estudiantes tienen que registrarse. Tampoco hay anuncios.' },
    { h: 'Nada sale del dispositivo', p: 'LabSound no recoge nombres, respuestas ni resultados. Como en cualquier sitio web, el servidor ve qué páginas se piden.', privacy: true },
    { h: 'Celulares, tabletas y Chromebooks', p: 'Sirve cualquier navegador reciente. Una computadora con proyector alcanza para todo el grupo.' },
    { h: 'No hacen falta audífonos', p: 'Las tres clases funcionan con un solo parlante. Si todas las parejas ponen sonido a la vez, compartan audífonos o túrnense.' },
    { h: 'El volumen empieza bajo', p: 'Ajusta un volumen cómodo una sola vez. Mientras algo suena, el botón rojo de arriba lo detiene.' },
    { h: 'Una sola dirección que permitir', p: 'Las páginas y los sonidos vienen de labsound.org. Prueba un sonido en la red de la escuela el día anterior.' },
  ],
  aim: 'Objetivo', need: 'Qué necesitas', steps: 'Pasos', table: 'Tabla', questions: 'Preguntas', answer: 'Respuesta', onSheet: 'En la hoja para estudiantes', belief: 'Una idea equivocada frecuente', leaves: 'Lo que el modelo deja fuera', supports: 'Relación con el currículo',
  supportsNote: 'Esta clase apoya estos puntos. No los cubre por completo.',
  name: 'Nombre', date: 'Fecha', inRoom: 'En la sala', teacherSheet: 'Hoja para docentes',
  lessons: [
    {
      id: 'waves', title: '¿Pueden dos sonidos hacer silencio?', subject: 'Física', ages: '12 a 16', minutes: 30,
      aim: 'El grupo comprueba que dos ondas pueden sumarse o cancelarse, y predice los batimientos a partir de la diferencia entre dos frecuencias.',
      need: ['Una computadora, un proyector y un parlante, o un celular o tableta por pareja', 'La hoja para estudiantes, una por pareja'],
      steps: [
        { min: 4, h: 'Votar', p: ['Abre la Sala de ondas y lee la pregunta en voz alta: «[[engRoomsA.wQuestion]]». Cuenta las manos y presiona [[engRoomsA.wYes]] o [[engRoomsA.wNo]] según lo que diga la mayoría.'] },
        { min: 8, h: 'Buscar un punto silencioso', p: ['Presiona [[engRoomsA.wPlay]] y luego [[engRoomsA.wQuietBtn]]. El oyente se mueve y el tono casi desaparece, aunque los dos parlantes siguen sonando.', 'Lee [[field.pathDiff]] debajo de la imagen: 0,50 m. Presiona [[field.level]] para ver todas las franjas oscuras, que son las silenciosas.'] },
        { min: 5, h: 'Duplicar la frecuencia', p: ['Deja al oyente ahí. Pregunta qué va a pasar y lleva [[waves.frequency]] de 343 a 686 Hz. El tono vuelve. En una computadora, las flechas del teclado mueven el control de uno en uno.'] },
        { min: 8, h: 'Contar batimientos', p: ['Baja hasta [[waves.presets]]. Presiona [[waves.presetBeats]] y [[waves.listenSum]]. Pon la [[waves.waveB]] en 441, 442 y 443 Hz, una por una, y cuenten durante cinco segundos cuántas veces crece el sonido.', 'Termina con [[waves.presetCancel]]: dos tonos iguales, justo al revés uno del otro, suman cero.'] },
        { min: 5, h: 'Responder las preguntas', p: ['Cada pareja escribe sus respuestas y las compara con las de otra pareja.'] },
      ],
      tasks: ['Presionen [[engRoomsA.wPlay]] y luego [[engRoomsA.wQuietBtn]]. ¿Cuál es la diferencia de trayecto en el punto silencioso?', 'Bajen hasta [[waves.presets]] y presionen [[waves.presetBeats]] y [[waves.listenSum]]. Pongan la [[waves.waveB]] en cada frecuencia de la tabla y cuenten.'],
      table: { caption: 'La onda A se queda en 440 Hz. Cuenten cuántas veces crece el sonido.', head: ['Onda B', 'Veces en 5 segundos', 'Veces por segundo'], rows: [['441 Hz', '?5', '?1'], ['442 Hz', '?10', '?2'], ['443 Hz', '?15', '?3']] },
      picture: {
        task: 'Dos parlantes emiten ondas, vistos desde arriba. Los círculos continuos son crestas y los punteados son valles. Marquen tres lugares donde una línea continua cruza una punteada. ¿Qué se oiría ahí?',
        answer: 'Casi nada. Una cresta y un valle llegan juntos y se contrarrestan. Los puntos marcados son ejemplos: vale cualquier cruce de una línea continua con una punteada.',
        alt: 'Dos grupos de círculos alrededor de dos parlantes. Unos anillos marcan puntos donde la cresta de uno coincide con el valle del otro.',
      },
      questions: [
        { q: 'El sonido viaja a unos 343 metros por segundo. ¿Cuánto mide una onda de un tono de 343 Hz? ¿Cuánto más tiene que recorrer uno de los dos sonidos para llegar justo al revés que el otro?', a: 'Una onda mide 343 ÷ 343 = 1 m. Media onda son 0,5 m, la diferencia de trayecto que muestra la sala.', lines: 3 },
        { q: 'En el mismo punto, la frecuencia se duplica a 686 Hz. ¿Por qué vuelve el sonido?', a: 'Ahora la onda mide 0,5 m, así que los 0,5 m de más son una onda completa. Los dos sonidos vuelven a llegar al mismo paso.', lines: 3 },
        { q: 'Suenan juntos un tono de 440 Hz y otro de 437 Hz. ¿Cuántas veces por segundo crece el sonido?', a: 'Tres. Los batimientos por segundo son la diferencia entre las frecuencias: 440 − 437 = 3.', lines: 2 },
        { q: 'En el punto silencioso no se oye casi nada. ¿Desapareció la energía del sonido?', a: 'No. En otros lugares suena más fuerte que con un solo parlante. Las ondas reparten la energía de otra manera, como muestran las franjas claras y oscuras.', lines: 3 },
      ],
      belief: { wrong: 'Dos sonidos juntos siempre suenan más fuerte que uno.', right: 'Depende de si llegan al mismo paso. Dos sonidos iguales pueden sumarse, cancelarse en parte o cancelarse por completo.' },
      leaves: ['La sala imita el aire libre, con dos fuentes perfectas. En un salón el sonido rebota en las paredes, y los puntos silenciosos son menos claros y más difíciles de encontrar.', 'La imagen va en cámara lenta.', 'Los tonos de los batimientos repiten un segundo de sonido, así que quizá notes un chasquido muy leve cada segundo.'],
      supports: [
        { name: 'España, Bachillerato, Física, bloque C (Real Decreto 243/2022)', text: 'Fenómenos ondulatorios, y ondas sonoras y sus cualidades.', url: BACH },
        { name: 'España, 4.º de ESO, Física y Química, bloque C (Real Decreto 217/2022)', text: 'La luz y el sonido como ondas que transfieren energía.', url: ESO },
        { name: 'Colombia, DBA de Ciencias Naturales, grado 11, n.º 1', text: 'El sonido y la luz como fenómenos ondulatorios, incluida la interferencia.', url: DBA },
        { name: 'Colombia, Estándares de Ciencias Naturales, grados 8 y 9', text: 'Relación entre frecuencia, amplitud, velocidad y longitud de onda en ondas mecánicas.', url: EBC },
      ],
    },
    {
      id: 'fourier', title: '¿De qué está hecha una onda cuadrada?', subject: 'Música y física', ages: '12 a 16', minutes: 35,
      aim: 'El grupo oye que los armónicos cambian el carácter de una nota sin cambiar la nota, y construye una onda a partir de su receta.',
      need: ['Una computadora, un proyector y un parlante, o una tableta o computadora por pareja (con celulares también se puede, aunque hay que desplazarse más)', 'La hoja para estudiantes, una por pareja, y una calculadora'],
      steps: [
        { min: 5, h: 'Votar', p: ['Abre la Fábrica de Fourier y lee la pregunta: «[[engRoomsA.fQuestion]]». Después de votar, presiona [[fourier.listen]] y luego [[engRoomsA.fEdit]]. Cambia la forma y también el sonido. Presiona [[engRoomsA.fUndo]].'] },
        { min: 8, h: 'Una nota, cuatro sonidos', p: ['Pide al grupo que tararee la nota. En [[fourier.harmonics]], elige [[fourier.shapes.sine]], [[fourier.shapes.triangle]], [[fourier.shapes.square]] y [[fourier.shapes.sawtooth]] mientras suena. La nota tarareada sigue coincidiendo cada vez.', '¿Cuál suena más suave y cuál zumba más?'] },
        { min: 7, h: 'Leer la receta', p: ['Elige [[fourier.shapes.square]]. Baja [[fourier.count]] hasta 1 y súbela despacio hasta 9. Las esquinas se marcan más con cada armónico.', 'Mira el [[fourier.spectrumTitle]]: solo 1, 3, 5, 7 y 9 tienen barra. El armónico 3 tiene un tercio de la fuerza del primero, y el 5, un quinto. Cada pareja completa la tabla.'] },
        { min: 10, h: 'Construirla a mano', p: ['Presiona [[depth.understand]] arriba, luego [[common.reset]] y [[fourier.shapes.sine]]. Lleva los controles numerados a las amplitudes de la tabla. La línea debajo de los círculos muestra el valor del control que mueves.', 'No tiene que ser exacto. Cuando la receta coincide, la sala avisa que construiste a mano una onda cuadrada.'] },
        { min: 5, h: 'Responder las preguntas', p: ['Cada pareja escribe sus respuestas y las compara con las de otra pareja.'] },
      ],
      tasks: ['En [[fourier.harmonics]], elijan [[fourier.shapes.sine]], [[fourier.shapes.triangle]], [[fourier.shapes.square]] y [[fourier.shapes.sawtooth]], y escuchen. ¿Qué cambia y qué sigue igual?', 'Completen la tabla. Luego presionen [[depth.understand]], [[common.reset]] y [[fourier.shapes.sine]], y lleven los controles numerados a sus amplitudes.'],
      table: { caption: 'Receta de una onda cuadrada de 220 Hz. Frecuencia: 220 × armónico. Amplitud: 1,27 ÷ armónico.', head: ['Armónico', 'Frecuencia', 'Amplitud'], rows: [['1', '220 Hz', '1,27'], ['3', '?660 Hz', '?0,42'], ['5', '?1100 Hz', '?0,25'], ['7', '?1540 Hz', '?0,18'], ['9', '?1980 Hz', '?0,14']] },
      picture: {
        task: 'Dibujen las barras de la onda cuadrada: ¿qué tan fuerte es cada armónico?',
        answer: 'Cinco barras, en 1, 3, 5, 7 y 9. Cada una mide lo que la primera dividida entre su número.',
        alt: 'Gráfica de barras de la amplitud de los armónicos 1 a 9. Hay barras en 1, 3, 5, 7 y 9: 1,27, 0,42, 0,25, 0,18 y 0,14.',
      },
      questions: [
        { q: '¿Qué armónicos le faltan a una onda cuadrada?', a: 'Los pares: 2, 4, 6, 8 y los que siguen.', lines: 1 },
        { q: 'A un tono de 220 Hz le agregan armónicos. ¿Por qué se sigue oyendo la misma nota?', a: 'La onda completa se sigue repitiendo 220 veces por segundo, y la altura de la nota normalmente depende de esa repetición. Los armónicos cambian el timbre, que es el carácter del sonido.', lines: 3 },
        { q: 'En una onda triangular, el armónico 3 tiene un noveno de la fuerza del primero. En una cuadrada tiene un tercio. ¿Cuál suena más brillante y por qué?', a: 'La cuadrada. Una parte mayor de su fuerza está en los armónicos agudos.', lines: 2 },
        { q: 'Una flauta y un violín tocan la misma nota. Den una razón por la que suenan distinto.', a: 'Sus armónicos tienen fuerzas distintas. También vale: la forma en que empieza la nota, o el ruido del aire o del arco.', lines: 2 },
      ],
      belief: { wrong: 'Si se agregan armónicos agudos, la nota sube.', right: 'Es la misma nota, pero más brillante. La nota sube cuando la onda completa se repite más veces por segundo.' },
      leaves: ['Estos tonos son totalmente estables. En un instrumento real los armónicos varían y se apagan a ritmos distintos, y se oye el ruido del aire, del arco o de los dedos.', 'Una onda cuadrada perfecta tiene infinitos armónicos. Con unos pocos quedan pequeñas ondulaciones cerca de las esquinas.', 'Todas las mezclas suenan con el mismo pico, así que unas parecen más fuertes que otras.'],
      supports: [
        { name: 'España, 1.º a 3.º de ESO, Música, bloque B (Real Decreto 217/2022)', text: 'Elementos básicos del lenguaje musical, entre ellos los parámetros del sonido.', url: ESO },
        { name: 'España, Bachillerato, Física, bloque C (Real Decreto 243/2022)', text: 'Movimiento ondulatorio y sus gráficas, y ondas sonoras y sus cualidades.', url: BACH },
        { name: 'Colombia, DBA de Ciencias Naturales, grado 11, n.º 1', text: 'Las cualidades del sonido explicadas con la frecuencia y la amplitud de la onda.', url: DBA },
      ],
    },
    {
      id: 'microscope', title: '¿Cada cuánto hay que medir un sonido?', subject: 'Tecnología, informática y física', ages: '13 a 18', minutes: 35,
      aim: 'El grupo descubre que una grabación necesita más de dos muestras por onda, y oye qué falla cuando no las tiene.',
      need: ['Una computadora, un proyector y un parlante, o un celular o tableta por pareja', 'La hoja para estudiantes, una por pareja, y una calculadora'],
      steps: [
        { min: 4, h: 'Votar', p: ['Una grabación digital es una lista de medidas, llamadas muestras. Abre el Microscopio digital y lee la pregunta: «[[engRoomsA.mQuestion]]». Voten con [[engRoomsA.mYes]] o [[engRoomsA.mNo]].'] },
        { min: 6, h: 'Oír cómo baja', p: ['Presiona [[engRoomsA.mPlay]]: es un tono de 5000 Hz, medido 48 000 veces por segundo. Luego presiona [[engRoomsA.mDemo]]. Ahora se oyen 3000 Hz.', 'En la imagen, los puntos son las muestras y la línea punteada es el original. La onda más lenta pasa por los mismos puntos, así que las muestras no permiten distinguirlas.'] },
        { min: 10, h: 'Encontrar la regla', p: ['Sigan con [[microscope.sampleRate]] de 8 kHz. Lleva [[microscope.signalF]] a cada valor de la tabla. La línea debajo de los botones dice qué frecuencia se oye.', 'Hasta la mitad de la frecuencia de muestreo no cambia nada. Más arriba, el tono se pliega: 8000 menos la frecuencia.'] },
        { min: 5, h: 'Arreglarlo', p: ['Vuelve a poner el tono en 5000 Hz y presiona 16 kHz. La mitad de 16 000 es 8000, así que 5000 Hz cabe y vuelve la altura correcta.'] },
        { min: 5, h: 'Menos bits', p: ['Elige 48 kHz y pon el tono en 440 Hz. Baja [[microscope.bits]] de 16 a 3. La altura no cambia, pero cada medida se redondea más y el tono se vuelve áspero.'] },
        { min: 5, h: 'Responder las preguntas', p: ['Cada pareja escribe sus respuestas y las compara con las de otra pareja.'] },
      ],
      tasks: ['Presionen [[engRoomsA.mPlay]] y luego [[engRoomsA.mDemo]]. ¿Qué le pasa al tono?', 'Sigan en 8 kHz. Lleven [[microscope.signalF]] a cada valor de la tabla y anoten la frecuencia que se oye.'],
      table: { caption: 'Frecuencia de muestreo: 8 kHz, es decir, 8000 muestras por segundo.', head: ['Tono original', 'Tono que se oye'], rows: [['1000 Hz', '?1000 Hz'], ['3000 Hz', '?3000 Hz'], ['5000 Hz', '?3000 Hz'], ['6000 Hz', '?2000 Hz'], ['7000 Hz', '?1000 Hz']] },
      picture: {
        task: 'La línea punteada es un tono de 5000 Hz. Los puntos son sus muestras, 8000 por segundo. Dibujen la onda suave más lenta que pase por todos los puntos. Cuenten sus ondas: ¿cuál es su frecuencia?',
        answer: '3000 Hz: tres ondas en una milésima de segundo. El original hace cinco en el mismo tiempo.',
        alt: 'Un milisegundo de una onda punteada de 5000 Hz con nueve puntos. Una onda continua de 3000 Hz pasa por los mismos nueve puntos.',
      },
      questions: [
        { q: 'Con 8000 muestras por segundo, ¿qué tono se oye si el original es de 6500 Hz?', a: '8000 − 6500 = 1500 Hz.', lines: 2 },
        { q: 'Un CD guarda 44 100 muestras por segundo. ¿Cuál es la frecuencia más alta que puede guardar? ¿Alcanza para el oído humano, que llega a unos 20 000 Hz?', a: 'Un poco menos de la mitad: 22 050 Hz. Sí, alcanza.', lines: 2 },
        { q: 'Un minuto de sonido de CD tiene 44 100 muestras por segundo, 16 bits por muestra y 2 canales. ¿Cuántos megabytes ocupa sin comprimir?', a: '44 100 × 16 × 2 × 60 = 84 672 000 bits. Entre 8, son 10 584 000 bytes: unos 10,6 MB.', lines: 3 },
        { q: '¿Se pierde el sonido que hay entre dos muestras?', a: 'No, siempre que todas las frecuencias estén por debajo de la mitad de la frecuencia de muestreo. Entonces una sola onda coincide con las muestras, y el reproductor la reconstruye.', lines: 3 },
      ],
      belief: { wrong: 'El sonido digital sale en forma de escalera, así que con más muestras siempre suena más suave.', right: 'El reproductor reconstruye una onda suave. Con más muestras se pueden guardar tonos más agudos, pero los que ya cabían no mejoran.' },
      leaves: ['Las grabadoras reales quitan los tonos demasiado agudos antes de medir, así que este efecto casi nunca se oye en la música.', 'La sala usa un solo tono puro. La música tiene muchos a la vez.', 'Los convertidores reales tienen pequeños errores propios que aquí no aparecen.'],
      supports: [
        { name: 'España, ESO, Música, bloque C (Real Decreto 217/2022)', text: 'El sonido y la música en los medios audiovisuales y las tecnologías digitales.', url: ESO },
      ],
    },
  ],
};

export const TEACHERS: Record<Locale, TeachersText> = { en, es };

export type Part = string | { ui: string };
/** Splits a text into plain parts and names of controls, and keeps every number on the same line as its unit. */
export function parts(text: string, label: (key: string) => string): Part[] {
  return text.split(/\[\[([\w.]+)\]\]/).map((s, i) => (i % 2 ? { ui: label(s) } : s.replace(/(\d) (?=(?:Hz|kHz|m|dB|MB|bits|\d{3})(?![\p{L}\d]))/gu, '$1 ')))
    .filter((p) => p !== '');
}
