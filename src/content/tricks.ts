/** Words of the Ear Tricks deck. Kept out of the shared dictionary: no other page needs them in the browser. */
import type { Locale } from '../contracts';
import type { SiteRouteId } from '../lib/i18n/routes';
import type { TrickId } from '../lib/tricks/sounds';

export interface TrickText {
  /** One question, two answers. */
  ask: string; answers: [string, string];
  /** What really happened, in one line, and why in two or three. */
  truth: string; why: string;
  /** What the picture shows, for people who cannot see it. */
  picture: string;
  /** What it shows after that action. The circle keeps its description. */
  apart?: string;
  /** The one action after the reveal. */
  action: string;
  /** A line about the picture's scale or the recording, where honesty needs one. */
  note?: string;
}
interface DeckText {
  title: string; lede: string; description: string;
  count: string; play: string; stop: string; again: string; playFirst: string; listening: string; choose: string; unsure: string;
  fooled: string; notFooled: string; either: string;
  high: string; low: string; leftEar: string; rightEar: string; tone: string; together: string;
  next: string; room: string; share: string; shared: string; resume: string;
  headphones: string; testLeft: string; testRight: string;
  error: string; offline: string;
  sets: { title: string; body: string; go: string }[];
  finish: string; replay: string; unopened: string;
  /** The way in from other pages. */
  door: { kicker: string; title: string; body: string; go: string };
  tricks: Record<TrickId, TrickText>;
}

/** Which answer (0 or 1) means the trick worked. Missing where both answers are equally right. */
export const FOOLED: Partial<Record<TrickId, 0 | 1>> = { hole: 1, reverse: 1, beats: 0, endless: 0, masking: 0, missing: 1, scale: 0 };
/** The room that goes further. */
export const TRICK_ROOM: Record<TrickId, SiteRouteId> = {
  clicks: 'exhibit.waves', hole: 'exhibit.perception', smile: 'exhibit.frequency', reverse: 'exhibit.frequency', beats: 'exhibit.waves', endless: 'exhibit.fourier',
  masking: 'exhibit.lossy', missing: 'exhibit.fourier', gallop: 'exhibit.perception', tritone: 'exhibit.perception', ears: 'exhibit.stereo', scale: 'exhibit.stereo',
};

const en: DeckText = {
  title: 'Ear Tricks', lede: 'Twelve short sounds that fool your ears. Press play, trust yourself, then see what really happened.',
  description: 'Twelve sound illusions to play in your browser: a pitch that climbs forever, a tone that is not there, a face hidden in a whistle. Hear it, answer, then see the proof.',
  count: '{n} of {total}', play: 'Play', stop: 'Stop', again: 'Hear it again', playFirst: 'Press play, then answer.', listening: 'Listen…', choose: 'Now choose your answer.', unsure: 'Not sure',
  fooled: 'The trick worked on you.', notFooled: 'It did not fool you.', either: 'You said: {answer}.',
  high: 'high', low: 'low', leftEar: 'left ear', rightEar: 'right ear', tone: '{hz} Hz', together: 'together',
  next: 'Next trick', room: 'Go deeper: {room}', share: 'Try it on a friend', shared: 'Link copied', resume: 'Continue where you left off',
  headphones: 'Needs headphones', testLeft: 'Test left', testRight: 'Test right',
  error: 'The sound could not be made. Press play to try again.', offline: 'The connection was lost, so the recording could not load. Press play to try again.',
  sets: [
    { title: 'Three down.', body: 'Being fooled is a normal part of hearing: the brain fills in, groups and guesses. The next three pulse, climb and swell.', go: 'Three more' },
    { title: 'Six down.', body: 'Next, sounds that vanish while they are still playing.', go: 'Three more' },
    { title: 'Nine down.', body: 'One more to argue about: two people can hear the same two notes and disagree completely.', go: 'Start an argument' },
    { title: 'That was the last one for speakers.', body: 'The last two need headphones, because each ear gets its own sound.', go: 'I have headphones' },
    { title: 'All twelve.', body: 'You have heard your ears count, guess, group and fill in gaps. Now see how much they can really tell apart.', go: 'Test your ears' },
  ],
  finish: 'Finish here', replay: 'Back to: {trick}', unopened: 'not opened yet',
  door: { kicker: 'About 45 seconds', title: 'Three sounds that fool your ears', body: 'Press play, say what you heard, then see what really happened.', go: 'Try three ear tricks' },
  tricks: {
    clicks: { ask: 'Did the clicks become a note?', answers: ['Yes, a note', 'Still clicks'], truth: 'They never stopped being clicks.',
      why: 'The clicks only get closer together, and softer, so the whole is not louder. Somewhere above 20 to 40 clicks a second, most people stop hearing separate clicks and start hearing a pitch.',
      picture: 'Separate vertical lines, one per click, crowd together and turn into level stripes: a steady note.',
      apart: 'The same picture backwards: the stripes come apart into separate lines, one per click.', action: 'Slow it down' },
    hole: { ask: 'Did the whistle ever stop?', answers: ['It stopped', 'It kept going'], truth: 'It stopped six times.',
      why: 'Yellow is the whistle. It has a gap behind every burst of noise. A real whistle behind that noise would sound almost the same, so the brain often fills it in.',
      picture: 'A yellow line, the whistle, broken by six gaps. Each gap is covered by a block of noise.',
      apart: 'Only the yellow line, with six empty gaps.', action: 'Remove the noise' },
    smile: { ask: 'Which way did the whistle bend?', answers: ['Down, then up', 'Up, then down'], truth: 'You just heard a smile.',
      why: 'Draw the sound with time from left to right and pitch from low to high, and a face appears. The whistle went down, then up: it is the mouth.',
      picture: 'A smiling face: two eyes, a round outline, and a yellow mouth that dips and rises.',
      apart: 'Only the yellow mouth, dipping and rising.', action: 'Play only the smile' },
    reverse: { ask: 'What is playing?', answers: ['A piano', 'An accordion'], truth: 'A piano, backwards.',
      why: 'A piano note starts with a hammer blow and fades away. Backwards, it swells and stops short, and the piano is hard to recognise. How a note begins says a lot about what made it.',
      picture: 'The wave of the recording: every note grows slowly and ends suddenly.',
      apart: 'The wave of the recording: every note starts suddenly and fades away.', action: 'Play it forwards', note: 'Bach, The Art of Fugue. Kimiko Ishizaka, piano (CC0).' },
    beats: { ask: 'How many steady tones made that pulse?', answers: ['One', 'Two'], truth: 'Two, and neither one pulses.',
      why: 'One tone is 440 Hz, the other 444. Four times a second they fall into step and add up, then out of step and cancel. Musicians tune by listening for this.',
      picture: 'Two waves of constant height. Below them their sum, in yellow, swells and shrinks.',
      apart: 'One wave of constant height. The second is flat, and the sum no longer swells.', action: 'Mute one tone' },
    endless: { ask: 'Did the pitch ever stop climbing?', answers: ['It kept climbing', 'It started over'], truth: 'It climbs and climbs, and gets nowhere.',
      why: 'Every line climbs. As one fades out at the top, another fades in at the bottom, so the sound as a whole never gets higher.',
      picture: 'Many slanted lines, all rising. They are faint at the top and bottom and strong in the middle. One is yellow.',
      apart: 'One yellow line that climbs all the way.', action: 'Follow the yellow line' },
    masking: { ask: 'Did the quiet beeps stop?', answers: ['They stopped', 'Still there'], truth: 'They never stopped.',
      why: 'The yellow beeps run from start to end at the same level. Louder noise at nearby pitches covers them. MP3 relies on this to leave out what you would not hear.',
      picture: 'A row of yellow beeps from start to end. In the middle, a block of noise lies over them.',
      apart: 'The row of yellow beeps, now in the clear, with the block of noise far below it.', action: 'Move the noise lower', note: 'The beeps are drawn brighter than they are.' },
    missing: { ask: 'Second time, was the tune higher?', answers: ['Higher', 'The same tune'], truth: 'Its lowest tones were gone.',
      why: 'Yellow marks the two lowest tones of each note. The second time they are missing. Many people still hear the same tune, because the spacing of the other tones points to it. Others hear it jump up.',
      picture: 'Four notes, twice. The first time each note has two yellow tones at the bottom. The second time that space is empty.',
      apart: 'Only the two yellow tones of each note, and only the first time.', action: 'Play the missing tones' },
    gallop: { ask: 'At the end, how many rhythms?', answers: ['One gallop', 'Two rhythms'], truth: 'The rhythm never changed.',
      why: 'It is low, high, low, rest all the way through. Only the high tone moves. Once it is far enough away, many people hear two separate patterns, and it can flip back and forth.',
      picture: 'A row of low tones, and yellow high tones that climb away from them step by step.',
      apart: 'A row of low tones with yellow high tones that stay just above them.', action: 'Keep the tones close' },
    tritone: { ask: 'Did the second note go up or down?', answers: ['Up', 'Down'], truth: 'Both. There is no right answer.',
      why: 'These notes are built only from octaves, so they sit on a circle. The second is exactly half a turn from the first: just as far up as down. People disagree, and each one feels sure.',
      picture: 'A circle of twelve notes. The two notes played sit exactly opposite each other, with an arrow each way.', action: 'Try another pair' },
    ears: { ask: 'Which way did the sound travel?', answers: ['Left to right', 'Right to left'], truth: 'Only the timing moved.',
      why: 'Both ears get the same knock at the same loudness. One ear gets it a little earlier, at most 0.64 thousandths of a second, and that is enough to place it.',
      picture: 'The same wave for each ear. The right ear’s copy starts a little later.',
      apart: 'The same wave for each ear. Now the left ear’s copy starts a little later.', action: 'Swap the ears', note: 'The first knock, 6 thousandths of a second of it.' },
    scale: { ask: 'What did the notes do?', answers: ['Moved smoothly', 'Jumped around'], truth: 'Each ear got big jumps.',
      why: 'Purple is the left ear, yellow the right. Many people hear one smooth line in each ear instead: the brain tends to group notes that are close in pitch, not by the ear they came from.',
      picture: 'Notes that form a falling and a rising scale. Their colours show that neighbouring notes went to opposite ears.',
      apart: 'Only the notes sent to the left ear, jumping far up and down.', action: 'Play the left ear only' },
  },
};

const es: DeckText = {
  title: 'Trampas para el oído', lede: 'Doce sonidos cortos que engañan al oído. Escucha, confía en ti y mira qué pasó de verdad.',
  description: 'Doce ilusiones sonoras para probar en tu navegador: un tono que sube sin fin, una nota que no está, una cara escondida en un silbido. Escucha, responde y mira la prueba.',
  count: '{n} de {total}', play: 'Reproducir', stop: 'Detener', again: 'Oírlo otra vez', playFirst: 'Primero escucha, luego responde.', listening: 'Escucha…', choose: 'Ahora elige tu respuesta.', unsure: 'No lo sé',
  fooled: 'La trampa funcionó contigo.', notFooled: 'No te engañó.', either: 'Dijiste: {answer}.',
  high: 'agudo', low: 'grave', leftEar: 'oído izquierdo', rightEar: 'oído derecho', tone: '{hz} Hz', together: 'juntos',
  next: 'Siguiente trampa', room: 'Para saber más: {room}', share: 'Pruébalo con alguien', shared: 'Enlace copiado', resume: 'Sigue donde lo dejaste',
  headphones: 'Necesita audífonos', testLeft: 'Probar izquierda', testRight: 'Probar derecha',
  error: 'No se pudo crear el sonido. Púlsalo otra vez para reintentarlo.', offline: 'Se perdió la conexión y la grabación no cargó. Pulsa otra vez para reintentarlo.',
  sets: [
    { title: 'Van tres.', body: 'Dejarse engañar es parte normal de oír: el cerebro completa, agrupa y adivina. Las tres siguientes laten, suben y crecen.', go: 'Tres más' },
    { title: 'Van seis.', body: 'Ahora, sonidos que desaparecen mientras siguen sonando.', go: 'Tres más' },
    { title: 'Van nueve.', body: 'Una más para discutir: dos personas pueden oír las mismas dos notas y no ponerse de acuerdo.', go: 'Empezar la discusión' },
    { title: 'Esa fue la última para parlantes.', body: 'Las dos que quedan necesitan audífonos, porque cada oído recibe su propio sonido.', go: 'Tengo audífonos' },
    { title: 'Las doce.', body: 'Oíste a tu oído contar, adivinar, agrupar y rellenar huecos. Ahora descubre cuánto puede distinguir de verdad.', go: 'Pon a prueba tu oído' },
  ],
  finish: 'Terminar aquí', replay: 'Volver a: {trick}', unopened: 'sin abrir',
  door: { kicker: 'Unos 45 segundos', title: 'Tres sonidos que engañan al oído', body: 'Escucha, di qué oíste y mira qué pasó de verdad.', go: 'Prueba tres trampas' },
  tricks: {
    clicks: { ask: '¿Los clics se volvieron una nota?', answers: ['Sí, una nota', 'Siguen siendo clics'], truth: 'Nunca dejaron de ser clics.',
      why: 'Los clics solo se juntan, y se hacen más suaves para que el total no suene más fuerte. En algún punto por encima de 20 a 40 clics por segundo, la mayoría deja de oír clics separados y empieza a oír un tono.',
      picture: 'Líneas verticales separadas, una por clic, se juntan hasta volverse franjas horizontales: una nota estable.',
      apart: 'La misma imagen al revés: las franjas se separan en líneas sueltas, una por clic.', action: 'Hacerlo más lento' },
    hole: { ask: '¿El silbido se detuvo alguna vez?', answers: ['Se detuvo', 'Siguió sonando'], truth: 'Se detuvo seis veces.',
      why: 'El silbido es lo amarillo. Tiene un hueco detrás de cada ráfaga de ruido. Un silbido real detrás de ese ruido sonaría casi igual, así que el cerebro suele rellenarlo.',
      picture: 'Una línea amarilla, el silbido, cortada por seis huecos. Cada hueco está tapado por un bloque de ruido.',
      apart: 'Solo la línea amarilla, con seis huecos vacíos.', action: 'Quitar el ruido' },
    smile: { ask: '¿Hacia dónde se curvó el silbido?', answers: ['Bajó y subió', 'Subió y bajó'], truth: 'Acabas de oír una sonrisa.',
      why: 'Dibuja el sonido con el tiempo de izquierda a derecha y el tono de grave a agudo, y aparece una cara. El silbido bajó y luego subió: es la boca.',
      picture: 'Una cara sonriente: dos ojos, un contorno redondo y una boca amarilla que baja y sube.',
      apart: 'Solo la boca amarilla, que baja y sube.', action: 'Oír solo la sonrisa' },
    reverse: { ask: '¿Qué está sonando?', answers: ['Un piano', 'Un acordeón'], truth: 'Un piano al revés.',
      why: 'Una nota de piano empieza con un golpe y se apaga. Al revés, crece y se corta de repente, y cuesta reconocer el piano. El comienzo de una nota dice mucho sobre qué la produjo.',
      picture: 'La onda de la grabación: cada nota crece despacio y termina de golpe.',
      apart: 'La onda de la grabación: cada nota empieza de golpe y se apaga.', action: 'Oírlo al derecho', note: 'Bach, El arte de la fuga. Kimiko Ishizaka, piano (CC0).' },
    beats: { ask: '¿Cuántos tonos fijos formaron ese latido?', answers: ['Uno', 'Dos'], truth: 'Dos, y ninguno late.',
      why: 'Un tono es de 440 Hz y el otro de 444. Cuatro veces por segundo coinciden y se suman, y luego se oponen y se cancelan. Así se afinan muchos instrumentos: escuchando este latido.',
      picture: 'Dos ondas de altura constante. Debajo, su suma, en amarillo, crece y se encoge.',
      apart: 'Una onda de altura constante. La segunda está plana y la suma ya no crece ni se encoge.', action: 'Silenciar un tono' },
    endless: { ask: '¿El tono dejó de subir en algún momento?', answers: ['Siguió subiendo', 'Volvió a empezar'], truth: 'Sube y sube, y no llega a ninguna parte.',
      why: 'Todas las líneas suben. Cuando una se apaga arriba, otra aparece abajo, así que el sonido completo nunca se hace más agudo.',
      picture: 'Muchas líneas inclinadas que suben. Son tenues arriba y abajo, y fuertes en el centro. Una es amarilla.',
      apart: 'Una sola línea amarilla que sube todo el tiempo.', action: 'Seguir la línea amarilla' },
    masking: { ask: '¿Los pitidos suaves se detuvieron?', answers: ['Se detuvieron', 'Siguen ahí'], truth: 'Nunca se detuvieron.',
      why: 'Los pitidos amarillos suenan de principio a fin con el mismo nivel. Un ruido más fuerte de tono parecido los tapa. El MP3 se apoya en esto para quitar lo que no oirías.',
      picture: 'Una fila de pitidos amarillos de principio a fin. En el medio, un bloque de ruido los cubre.',
      apart: 'La fila de pitidos amarillos, ahora despejada, con el bloque de ruido mucho más abajo.', action: 'Bajar el tono del ruido', note: 'Los pitidos se dibujan más brillantes de lo que son.' },
    missing: { ask: 'La segunda vez, ¿la melodía sonó más aguda?', answers: ['Más aguda', 'La misma'], truth: 'Le faltaban los tonos más graves.',
      why: 'Lo amarillo son los dos tonos más graves de cada nota. La segunda vez no están. Muchas personas oyen la misma melodía, porque la separación entre los otros tonos la señala. Otras la oyen saltar hacia arriba.',
      picture: 'Cuatro notas, dos veces. La primera vez, cada nota tiene dos tonos amarillos abajo. La segunda, ese espacio está vacío.',
      apart: 'Solo los dos tonos amarillos de cada nota, y solo la primera vez.', action: 'Oír los tonos que faltan' },
    gallop: { ask: 'Al final, ¿cuántos ritmos oíste?', answers: ['Un galope', 'Dos ritmos'], truth: 'El ritmo nunca cambió.',
      why: 'Es grave, agudo, grave, pausa, todo el tiempo. Solo se mueve el tono agudo. Cuando se aleja lo suficiente, muchas personas oyen dos patrones separados, y puede ir y volver.',
      picture: 'Una fila de tonos graves y tonos agudos amarillos que se alejan de ellos paso a paso.',
      apart: 'Una fila de tonos graves y tonos agudos amarillos que se quedan justo encima.', action: 'Mantenerlos cerca' },
    tritone: { ask: '¿La segunda nota subió o bajó?', answers: ['Subió', 'Bajó'], truth: 'Las dos cosas. No hay respuesta correcta.',
      why: 'Estas notas están hechas solo de octavas, así que forman un círculo. La segunda está justo a media vuelta de la primera: igual de lejos hacia arriba que hacia abajo. La gente no se pone de acuerdo, y cada quien está seguro.',
      picture: 'Un círculo de doce notas. Las dos que sonaron están justo enfrente una de la otra, con una flecha hacia cada lado.', action: 'Probar otro par' },
    ears: { ask: '¿Hacia dónde viajó el sonido?', answers: ['De izquierda a derecha', 'De derecha a izquierda'], truth: 'Solo cambió el momento.',
      why: 'Los dos oídos reciben el mismo golpe con la misma intensidad. A uno le llega un poco antes, como mucho 0,64 milésimas de segundo, y eso basta para ubicarlo.',
      picture: 'La misma onda para cada oído. La copia del oído derecho empieza un poco después.',
      apart: 'La misma onda para cada oído. Ahora la copia del oído izquierdo empieza un poco después.', action: 'Intercambiar los oídos', note: 'El primer golpe: 6 milésimas de segundo.' },
    scale: { ask: '¿Qué hicieron las notas?', answers: ['Avanzaron con suavidad', 'Fueron a saltos'], truth: 'Cada oído recibió grandes saltos.',
      why: 'Lo morado es el oído izquierdo y lo amarillo el derecho. Muchas personas oyen una línea suave en cada oído: el cerebro suele agrupar las notas de tono parecido, no las que llegan por el mismo oído.',
      picture: 'Notas que forman una escala que baja y otra que sube. Los colores muestran que las notas vecinas fueron a oídos opuestos.',
      apart: 'Solo las notas que llegan al oído izquierdo, con grandes saltos.', action: 'Oír solo el oído izquierdo' },
  },
};

export const TRICK_TEXT: Record<Locale, DeckText> = { en, es };
