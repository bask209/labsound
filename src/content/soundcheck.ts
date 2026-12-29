/** Words of the speaker and headphone check. Kept out of the shared dictionary: no other page needs them in the browser. */
import type { Locale } from '../contracts';
import type { BassUse, Next, Polarity, Setup, Sides, StereoUse } from '../lib/soundcheck/result';

/** What was found, in one line, and why in a few. */
type Finding = [title: string, why: string];
export interface CheckText {
  title: string; metaTitle: string; description: string; lede: string;
  setupAsk: string; setups: Record<Setup, string>; volume: string;
  count: string; play: string; stop: string; again: string; next: string; repeat: string; toEnd: string;
  playFirst: string; listening: string; error: string; changed: string; restart: string; muted: string;
  left: string; right: string; leftLetter: string; rightLetter: string;
  sides: { ask: string; more: string; middle: string; none: string; picture: string; found: Record<Sides, Finding> };
  polarity: {
    ask: string; hint: Record<Setup, string>; sound: string; one: string; unsure: string; more: string;
    found: Record<Exclude<Polarity, 'fine' | 'reversed'>, Finding>; fine: string; reversed: string;
    why: Record<'fine' | 'reversed', { near: string; air: string }>;
    inStep: string; upside: string; sum: string; picture: string;
  };
  tones: { hz: string; khz: string; none: string; heard: string };
  bass: { ask: string; hint: string; mark: string; to: string; all: string; nothing: string; why: string; window: string };
  treble: { ask: string; hint: string; mark: string; to: string; all: string; nothing: string; why: string; window: string; cut: string; link: string };
  delay: {
    ask: string; hint: string; together: string; late: string; unsure: string;
    found: Record<'together' | 'late' | 'unsure', Finding>; reported: string; notReported: string; move: string; moved: string; moveHint: string;
  };
  end: {
    title: string; sides: Record<Sides, string>; polarity: Record<'reversed' | 'vanishes', string>;
    low: string; lowNone: string; high: string; highNone: string; both: string;
    together: string; late: string; lateBy: string; lateOpen: string; picture: string;
    means: string; stereoTitle: string; stereo: Record<StereoUse, string>; bassTitle: string; bass: Record<BassUse, string>;
    abxTitle: string; abx: string; abxLate: string; abxMono: string; abxHalf: string;
    next: Record<Next, string>; again: string; kept: string;
  };
  help: { title: string; items: { h: string; p: string }[] };
  /** The way in from other pages. */
  door: { title: string; body: string };
}

const en: CheckText = {
  title: 'Headphone and speaker test', metaTitle: 'Headphone and speaker test: left, right, bass and delay | LabSound',
  description: 'Free two-minute test for headphones and speakers: left and right, swapped wires, bass, treble and Bluetooth delay. No ads, no microphone, nothing saved.',
  lede: 'Two minutes, five short steps. Find out what your setup lets through, and what you can trust it with.',
  setupAsk: 'What are you listening with?', setups: { headphones: 'Headphones', speakers: 'Speakers', device: 'Phone or laptop' },
  volume: 'Set the volume low and leave it there. Nothing sounds until you press play.',
  count: '{n} of {total}', play: 'Play', stop: 'Stop', again: 'Hear it again', next: 'Next', repeat: 'Repeat this step', toEnd: 'See what it means',
  playFirst: 'Press play, then answer.', listening: 'Listen…', error: 'The sound could not start. Press play to try again.',
  changed: 'A device was plugged in or removed. If your sound moved to it, start again.', restart: 'Start again',
  muted: 'LabSound is muted. Unmute it with the speaker button at the top, then play again.',
  left: 'Left', right: 'Right', leftLetter: 'L', rightLetter: 'R',
  sides: {
    ask: 'Where does the sound come from?', more: 'Now one more.', middle: 'Both, or the middle', none: 'I heard nothing',
    picture: 'You, seen from above, between the left and the right side.',
    found: {
      fine: ['Both sides work, and each is in its place.', 'One sound went only to the left and the other only to the right, and that is where you heard them.'],
      swapped: ['Left and right are swapped.', 'Turn your headphones around: look for a small L and R. With speakers, swap the two plugs or wires. Everything still sounds, only mirrored.'],
      mono: ['Both sides come out as one.', 'Each sound went to one side only, but your setup mixes them. That is normal for a single speaker, for many phones held upright, and when Mono Audio is on in the accessibility settings.'],
      onePlace: ['Everything comes from one side.', 'Each sound went to a different side, but you heard both in the same place. Maybe only one speaker or earbud is playing, with left and right mixed into it.'],
      leftSilent: ['The left sound did not arrive.', 'Push the plug all the way in, look at the balance setting, and try the same headphones or speakers on another device. If that sound is missing there too, the fault is in them or their cable.'],
      rightSilent: ['The right sound did not arrive.', 'Push the plug all the way in, look at the balance setting, and try the same headphones or speakers on another device. If that sound is missing there too, the fault is in them or their cable.'],
      silent: ['No sound arrived at all.', 'Check that the device is not muted and that the sound goes to the right headphones or speakers. Then play again, with the volume low.'],
      unclear: ['The two answers do not fit together.', 'Each sound went to one side only. Sit in the middle, or check that both earbuds are in place, and repeat this step.'],
    },
  },
  polarity: {
    ask: 'Which one sits in the middle?', sound: 'Sound {n}', one: 'I heard only one', unsure: 'I can’t tell', more: 'Once more, to be sure. They may have changed places.',
    hint: { headphones: 'Play both. One has a clear place in the middle, the other is hard to place.', speakers: 'Sit between the speakers and play both. One is full and has a clear place, the other is thin.', device: 'Hold the screen in front of you and play both. One is fuller, the other is thin.' },
    fine: 'Both sides push together.', reversed: 'One side may be upside down.',
    why: {
      fine: {
        near: 'In the other sound, the right side was upside down: when the left one pushed, the right one pulled. In headphones each ear still hears its own side, but the brain finds no single place for the two.',
        air: 'In the other sound, the right side was upside down: when the left one pushed the air, the right one pulled it. The deep tones partly cancel, so it turns thin. A swapped speaker wire does this to all your music.',
      },
      reversed: {
        near: 'Twice you chose the sound whose right side we had turned upside down. If your setup turns one side over too, the two undo each other. In headphones this is rare: suspect an adapter or a repair.',
        air: 'Twice you chose the sound whose right side we had turned upside down. If your setup turns one side over too, the two undo each other. Look behind the speakers: + and − may be swapped on one of them.',
      },
    },
    found: {
      vanishes: ['The other one erased itself.', 'Its right side was the left side upside down. Where a device adds both sides into one, the two cancel and almost nothing is left. One speaker does that, and so does Mono Audio. Nothing is broken.'],
      unsure: ['This one stays open.', 'One of the two had its right side upside down. On small speakers, or away from the middle, that can be hard to notice. The other steps still count.'],
    },
    inStep: 'in step', upside: 'right side upside down', sum: 'Added up',
    picture: 'The waves of both sounds. In step, left and right match and add up to a bigger wave. Upside down, they mirror each other and add up to nothing.',
  },
  tones: { hz: '{n}\u00a0Hz', khz: '{n}\u00a0kHz', none: 'None of them', heard: 'last one heard' },
  bass: {
    ask: 'What is the lowest tone you hear?', hint: '{n} tones, each deeper than the last. Leave the volume alone.', mark: 'Choose the last one you heard as a tone. A buzz or a rattle does not count.',
    to: 'Heard down to {tone}.', all: 'Heard all the way down to {tone}.', nothing: 'No deep tone came through.',
    why: 'This is your equipment and your ears together, not one of them alone. Small speakers move too little air for deep tones. And ears are weak down there: to be noticed at all, a 30\u00a0Hz tone needs some 30,000 times the power of a 200\u00a0Hz one.',
    window: 'Each column shows 1/25 of a second.',
  },
  treble: {
    ask: 'What is the highest tone you hear?', hint: '{n} tones, each higher than the last. Leave the volume alone.', mark: 'Choose the last one you heard.',
    to: 'Heard up to {tone}.', all: 'Heard all the way up to {tone}.', nothing: 'No high tone came through.',
    why: 'Again, equipment and ears together. The highest tones fade with age, and many adults do not hear 16 kHz. Most of what makes up music lies far below that.',
    window: 'Each column shows 1/1000 of a second.', cut: 'Your sound output runs at {rate}, so nothing higher can come out of it. Wireless headphones do this while their microphone is in use, for example in a call.',
    link: 'Explore your hearing',
  },
  delay: {
    ask: 'Does the click come with the flash?', hint: 'Watch the circle for a few clicks.', together: 'Together', late: 'The click is late', unsure: 'I can’t tell',
    found: {
      together: ['Your sound is on time.', 'Or so close that you do not notice: below about a tenth of a second, most people don’t.'],
      late: ['Your sound arrives late.', 'The usual reason is a wireless link: the sound is packed, sent and unpacked, and that takes time. It bothers you in games and sometimes in videos. In a listening test it does no harm: both versions are equally late.'],
      unsure: ['Then it hardly matters.', 'A big delay is easy to notice. A small one does no harm in listening tests, because both versions arrive equally late.'],
    },
    reported: 'Your browser reports a delay of about {ms} ms. It cannot see the wireless codec.', notReported: 'Your browser does not report a delay, and it cannot see the wireless codec.',
    move: 'Move the flash until it meets the click', moved: '{ms} ms later', moveHint: 'Press play, then slide. A rough idea, by eye and ear.',
  },
  end: {
    title: 'What you heard here',
    sides: {
      fine: 'Both sides work and are in their place.', swapped: 'Both sides work, but left and right are swapped.', mono: 'Left and right come out as one.', onePlace: 'Everything comes from one side.',
      leftSilent: 'The left sound does not arrive.', rightSilent: 'The right sound does not arrive.', silent: 'No sound arrived.', unclear: 'Left and right are not clear yet.',
    },
    polarity: { reversed: 'One side may be upside down.', vanishes: 'Opposite sides cancel out.' },
    low: 'Low tones down to {low}', lowNone: 'No deep tones', high: 'high tones up to {high}', highNone: 'no high tones', both: '{low}, {high}, at this low level.',
    together: 'Sound arrives on time.', late: 'Sound arrives late.', lateBy: 'Sound arrives about {ms} ms late.', lateOpen: 'No clear delay.',
    picture: 'The tones you heard are bright, the others are dim.',
    means: 'What you can trust it with',
    stereoTitle: 'Stereo games', stereo: {
      fine: 'Good to go. Left, right and the space between will reach you.', swapped: 'Fix the sides first, or every left will be a right.', reversed: 'Check the wires first: the space between the sides will be wrong.',
      mono: 'Leave them for another setup. With both sides mixed into one, there is no space to hear.', half: 'Leave them until both sides work. Half of each recording is missing.', unclear: 'Repeat the check of the sides first.',
    },
    bassTitle: 'Bass in the museum', bass: {
      deep: 'Even the deep notes should reach you.', some: 'You will hear most bass, but not the deepest notes.', little: 'Deep notes will be faint or missing. If a change in the bass seems to do nothing, this may be why.',
    },
    abxTitle: 'Blind ABX test', abx: 'Fair on any setup, because both versions go through the same one. The result holds for this setup.',
    abxLate: 'Fair, because both versions arrive equally late. If the link is wireless, the sound is usually compressed once more on the way, and that can hide small differences. A cable avoids it.',
    abxMono: 'Fair, but differences between left and right are lost here. Headphones show more.', abxHalf: 'Wait until both sides work: you would be judging half of the music.',
    next: { repair: 'Fixed it? Check again', abx: 'Take the blind ABX test', stereo: 'Play Stereo Detective', tricks: 'Try the ear tricks' },
    again: 'Check another setup', kept: 'This is what you heard, not a measurement of your equipment. Nothing was saved.',
  },
  help: {
    title: 'When something is off',
    items: [
      { h: 'Left and right are swapped', p: 'Headphones carry a small L and R, often inside the band or next to the hinge. If they are on correctly, swap the two plugs behind the speakers, or look for a “swap channels” option in your sound settings.' },
      { h: 'Everything comes from the middle', p: 'Phones, smart speakers and small wireless speakers often play one mixed sound. On a computer or phone with headphones, look for “Mono audio” in the accessibility settings: it mixes both sides on purpose, so people who hear with one ear miss nothing.' },
      { h: 'One side is silent', p: 'Try the same headphones on another device. If the same side stays silent, it is the headphones or the cable. If it comes back, look at the plug, the balance setting and the wireless connection of the first device.' },
      { h: 'What a web page cannot check', p: 'How loud the sound is at your ears, which wireless codec is in use, or how good your equipment is. This page uses your ears instead of a microphone, and it never asks for yours.' },
    ],
  },
  door: { title: 'Check your headphones or speakers', body: 'Two minutes: left and right, bass, treble and delay. Know what your setup lets through before you test your ears.' },
};

const es: CheckText = {
  title: 'Prueba de audífonos y parlantes', metaTitle: 'Prueba de audífonos y altavoces: izquierda, derecha, graves y retraso | LabSound',
  description: 'Prueba gratis de dos minutos para audífonos, parlantes o altavoces: izquierda y derecha, cables invertidos, graves, agudos y retraso del Bluetooth. Sin anuncios ni micrófono.',
  lede: 'Dos minutos y cinco pasos cortos. Descubre qué deja pasar tu equipo y para qué puedes confiar en él.',
  setupAsk: '¿Con qué estás escuchando?', setups: { headphones: 'Audífonos', speakers: 'Parlantes', device: 'Celular o laptop' },
  volume: 'Pon el volumen bajo y no lo muevas. Nada suena hasta que presiones reproducir.',
  count: '{n} de {total}', play: 'Reproducir', stop: 'Detener', again: 'Oírlo otra vez', next: 'Siguiente', repeat: 'Repetir este paso', toEnd: 'Ver qué significa',
  playFirst: 'Presiona reproducir y luego responde.', listening: 'Escucha…', error: 'El sonido no pudo empezar. Presiona reproducir para intentarlo otra vez.',
  changed: 'Se conectó o se quitó un dispositivo. Si el sonido pasó a ese equipo, empieza de nuevo.', restart: 'Empezar de nuevo',
  muted: 'LabSound está en silencio. Actívalo con el botón del parlante, arriba, y vuelve a reproducir.',
  left: 'Izquierda', right: 'Derecha', leftLetter: 'I', rightLetter: 'D',
  sides: {
    ask: '¿De dónde viene el sonido?', more: 'Ahora, uno más.', middle: 'De ambos o del centro', none: 'No oí nada',
    picture: 'Tú, desde arriba, entre el lado izquierdo y el derecho.',
    found: {
      fine: ['Los dos lados funcionan y están en su lugar.', 'Un sonido salió solo por la izquierda y el otro solo por la derecha, y ahí los oíste.'],
      swapped: ['Izquierda y derecha están al revés.', 'Da vuelta los audífonos: busca una L (izquierda) y una R (derecha) pequeñas. Con parlantes, intercambia los dos conectores o cables. Todo suena, pero como en un espejo.'],
      mono: ['Los dos lados salen como uno solo.', 'Cada sonido iba a un solo lado, pero tu equipo los mezcla. Es normal si hay un solo parlante, en muchos celulares en posición vertical y cuando el audio mono está activado en los ajustes de accesibilidad.'],
      onePlace: ['Todo viene de un solo lado.', 'Cada sonido iba a un lado distinto, pero oíste los dos en el mismo lugar. Quizá suena un solo parlante o audífono, con ambos lados mezclados.'],
      leftSilent: ['El sonido izquierdo no llegó.', 'Empuja bien el conector, revisa el ajuste de balance y prueba los mismos audífonos o parlantes en otro dispositivo. Si ahí también falta ese sonido, la falla está en ellos o en su cable.'],
      rightSilent: ['El sonido derecho no llegó.', 'Empuja bien el conector, revisa el ajuste de balance y prueba los mismos audífonos o parlantes en otro dispositivo. Si ahí también falta ese sonido, la falla está en ellos o en su cable.'],
      silent: ['No llegó ningún sonido.', 'Revisa que el dispositivo no esté en silencio y que el sonido salga por los audífonos o parlantes correctos. Luego vuelve a reproducir, con el volumen bajo.'],
      unclear: ['Las dos respuestas no encajan.', 'Cada sonido iba a un solo lado. Siéntate en el centro, o revisa que tengas bien puestos los dos audífonos, y repite este paso.'],
    },
  },
  polarity: {
    ask: '¿Cuál suena en el centro?', sound: 'Sonido {n}', one: 'Solo oí uno', unsure: 'No sabría decir', more: 'Una vez más, para estar seguros. Pueden haber cambiado de lugar.',
    hint: { headphones: 'Reproduce los dos. Uno tiene un lugar claro en el centro; el otro es difícil de ubicar.', speakers: 'Siéntate entre los parlantes y reproduce los dos. Uno suena lleno y en un lugar claro; el otro, delgado.', device: 'Pon la pantalla frente a ti y reproduce los dos. Uno suena más lleno; el otro, delgado.' },
    fine: 'Los dos lados empujan juntos.', reversed: 'Quizá un lado está invertido.',
    why: {
      fine: {
        near: 'En el otro sonido, el lado derecho estaba invertido: cuando el izquierdo empujaba, el derecho jalaba. Con audífonos cada oído sigue oyendo su lado, pero el cerebro no encuentra un solo lugar para los dos.',
        air: 'En el otro sonido, el lado derecho estaba invertido: cuando el izquierdo empujaba el aire, el derecho lo jalaba. Los graves se cancelan en parte y todo suena delgado. Un cable de parlante mal conectado le hace eso a toda tu música.',
      },
      reversed: {
        near: 'Dos veces elegiste el sonido al que le invertimos el lado derecho. Si tu equipo también invierte un lado, las dos vueltas se anulan. En audífonos es raro: sospecha de un adaptador o de una reparación.',
        air: 'Dos veces elegiste el sonido al que le invertimos el lado derecho. Si tu equipo también invierte un lado, las dos vueltas se anulan. Mira detrás de los parlantes: quizá + y − están cambiados en uno de ellos.',
      },
    },
    found: {
      vanishes: ['El otro se borró solo.', 'Su lado derecho era el izquierdo, pero invertido. Si un dispositivo suma los dos lados en uno, se cancelan y casi no queda nada. Pasa con un solo parlante y con el audio mono. No hay nada dañado.'],
      unsure: ['Este paso queda abierto.', 'Uno de los dos tenía el lado derecho invertido. En parlantes pequeños, o lejos del centro, cuesta notarlo. Los demás pasos siguen valiendo.'],
    },
    inStep: 'iguales', upside: 'lado derecho invertido', sum: 'Sumados',
    picture: 'Las ondas de los dos sonidos. Cuando son iguales, izquierda y derecha se suman en una onda más grande. Cuando un lado está invertido, son un espejo y la suma es cero.',
  },
  tones: { hz: '{n}\u00a0Hz', khz: '{n}\u00a0kHz', none: 'Ninguno', heard: 'el último que oíste' },
  bass: {
    ask: '¿Cuál es el tono más grave que oyes?', hint: '{n} tonos, cada uno más grave que el anterior. No muevas el volumen.', mark: 'Elige el último que oíste como tono. Un zumbido o un traqueteo no cuenta.',
    to: 'Oíste hasta {tone}.', all: 'Oíste todos, hasta {tone}.', nothing: 'No llegó ningún tono grave.',
    why: 'Aquí actúan juntos tu equipo y tus oídos, no uno solo. Los parlantes pequeños mueven muy poco aire para los graves. Y el oído es débil ahí abajo: para que apenas se note, un tono de 30\u00a0Hz necesita unas 30.000 veces la potencia de uno de 200\u00a0Hz.',
    window: 'Cada columna muestra 1/25 de segundo.',
  },
  treble: {
    ask: '¿Cuál es el tono más agudo que oyes?', hint: '{n} tonos, cada uno más agudo que el anterior. No muevas el volumen.', mark: 'Elige el último que oíste.',
    to: 'Oíste hasta {tone}.', all: 'Oíste todos, hasta {tone}.', nothing: 'No llegó ningún tono agudo.',
    why: 'Otra vez, equipo y oídos juntos. Los tonos más agudos se pierden con la edad, y muchos adultos no oyen 16 kHz. Casi todo lo que forma la música está mucho más abajo.',
    window: 'Cada columna muestra 1/1000 de segundo.', cut: 'Tu salida de sonido funciona a {rate}, así que nada más agudo puede salir por ella. Los audífonos inalámbricos hacen esto mientras usan su micrófono, por ejemplo en una llamada.',
    link: 'Explora tu audición',
  },
  delay: {
    ask: '¿El clic llega junto con el destello?', hint: 'Mira el círculo durante unos clics.', together: 'Juntos', late: 'El clic llega tarde', unsure: 'No sabría decir',
    found: {
      together: ['Tu sonido llega a tiempo.', 'O casi, tanto que no lo notas: por debajo de una décima de segundo, la mayoría no se da cuenta.'],
      late: ['Tu sonido llega tarde.', 'Lo normal es que sea por una conexión inalámbrica: el sonido se empaqueta, se envía y se desempaqueta, y eso toma tiempo. Molesta en los juegos y a veces en los videos. En una prueba de escucha no hace daño: las dos versiones llegan igual de tarde.'],
      unsure: ['Entonces casi no importa.', 'Un retraso grande se nota fácil. Uno pequeño no hace daño en las pruebas de escucha, porque las dos versiones llegan igual de tarde.'],
    },
    reported: 'Tu navegador informa un retraso de unos {ms} ms. No puede ver el códec inalámbrico.', notReported: 'Tu navegador no informa ningún retraso, y no puede ver el códec inalámbrico.',
    move: 'Mueve el destello hasta que coincida con el clic', moved: '{ms} ms después', moveHint: 'Presiona reproducir y desliza. Una idea aproximada, a ojo y oído.',
  },
  end: {
    title: 'Lo que oíste aquí',
    sides: {
      fine: 'Los dos lados funcionan y están en su lugar.', swapped: 'Los dos lados funcionan, pero están al revés.', mono: 'Izquierda y derecha salen como una sola.', onePlace: 'Todo viene de un solo lado.',
      leftSilent: 'El sonido izquierdo no llega.', rightSilent: 'El sonido derecho no llega.', silent: 'No llegó ningún sonido.', unclear: 'Izquierda y derecha aún no están claras.',
    },
    polarity: { reversed: 'Quizá un lado está invertido.', vanishes: 'Los lados opuestos se cancelan.' },
    low: 'Tonos graves hasta {low}', lowNone: 'Ningún tono grave', high: 'agudos hasta {high}', highNone: 'ningún agudo', both: '{low}, {high}, a este nivel bajo.',
    together: 'El sonido llega a tiempo.', late: 'El sonido llega tarde.', lateBy: 'El sonido llega unos {ms} ms tarde.', lateOpen: 'Sin un retraso claro.',
    picture: 'Los tonos que oíste brillan; los demás están apagados.',
    means: 'Para qué puedes confiar en él',
    stereoTitle: 'Juegos de estéreo', stereo: {
      fine: 'Todo listo. Te llegarán la izquierda, la derecha y el espacio entre ellas.', swapped: 'Primero corrige los lados, o cada izquierda será una derecha.', reversed: 'Primero revisa los cables: el espacio entre los lados sonará mal.',
      mono: 'Déjalos para otro equipo. Con los dos lados mezclados en uno, no hay espacio que oír.', half: 'Déjalos hasta que suenen los dos lados. Falta la mitad de cada grabación.', unclear: 'Primero repite la prueba de los lados.',
    },
    bassTitle: 'Graves en el museo', bass: {
      deep: 'Hasta las notas más graves deberían llegarte.', some: 'Oirás casi todos los graves, pero no las notas más profundas.', little: 'Las notas graves sonarán débiles o no sonarán. Si un cambio en los graves parece no hacer nada, puede ser por esto.',
    },
    abxTitle: 'Prueba ABX a ciegas', abx: 'Es justa en cualquier equipo, porque las dos versiones pasan por el mismo. El resultado vale para este equipo.',
    abxLate: 'Es justa, porque las dos versiones llegan igual de tarde. Si la conexión es inalámbrica, el sonido casi siempre se comprime otra vez en el camino, y eso puede ocultar diferencias pequeñas. Con un cable lo evitas.',
    abxMono: 'Es justa, pero aquí se pierden las diferencias entre izquierda y derecha. Con audífonos se nota más.', abxHalf: 'Espera a que suenen los dos lados: estarías juzgando la mitad de la música.',
    next: { repair: '¿Ya lo corregiste? Prueba otra vez', abx: 'Haz la prueba ABX a ciegas', stereo: 'Juega al detective estéreo', tricks: 'Prueba las trampas para el oído' },
    again: 'Probar otro equipo', kept: 'Esto es lo que oíste, no una medición de tu equipo. No se guardó nada.',
  },
  help: {
    title: 'Cuando algo no está bien',
    items: [
      { h: 'Izquierda y derecha están al revés', p: 'Los audífonos llevan una L (izquierda) y una R (derecha) pequeñas, casi siempre dentro de la diadema o junto a la bisagra. Si los tienes bien puestos, intercambia los dos conectores detrás de los parlantes o busca una opción para intercambiar canales en los ajustes de sonido.' },
      { h: 'Todo viene del centro', p: 'Los celulares, los parlantes inteligentes y los inalámbricos pequeños suelen dar un solo sonido mezclado. Si usas audífonos, busca “Audio mono” en los ajustes de accesibilidad: mezcla los dos lados a propósito, para que quien oye con un solo oído no se pierda nada.' },
      { h: 'Un lado no suena', p: 'Prueba los mismos audífonos en otro dispositivo. Si el mismo lado sigue sin sonar, el problema está en los audífonos o en el cable. Si vuelve a sonar, revisa el conector, el balance y la conexión inalámbrica del primer dispositivo.' },
      { h: 'Lo que una página web no puede revisar', p: 'Qué tan fuerte llega el sonido a tus oídos, qué códec inalámbrico se usa o qué tan bueno es tu equipo. Esta página usa tus oídos en lugar de un micrófono, y nunca te pide el tuyo.' },
    ],
  },
  door: { title: 'Prueba tus audífonos o parlantes', body: 'Dos minutos: izquierda y derecha, graves, agudos y retraso. Averigua qué deja pasar tu equipo antes de poner a prueba tu oído.' },
};

export const CHECK_TEXT: Record<Locale, CheckText> = { en, es };
