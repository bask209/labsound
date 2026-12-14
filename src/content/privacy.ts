import type { ProseDoc } from './prose';

export const PRIVACY: Record<'en' | 'es', ProseDoc> = {
  en: {
    title: 'Privacy',
    lede: 'LabSound processes your audio on your device. It has no upload service, no server-side processing and no database for your files.',
    sections: [
      { h: 'What happens to files you open', p: [
        'Files you open or drop are read by this browser tab, decoded and analyzed with code that runs on your device. LabSound has no upload endpoint, no server-side processing and no database. Your audio, its file name, its metadata and the analyses computed from it (spectra, fingerprints, loudness, alignment and model results) are held in this tab’s memory; the only things kept beyond that are listed in the next section.',
        'When you close the tab, or remove or clear a file (which also stops it if it is playing), LabSound releases its decoded data for the browser to reclaim. Your audio is never written to storage; files you make in the Audio Lab are only saved if you download them.',
      ] },
      { h: 'What is stored on your device', p: [
        'A few preferences (language, theme, detail level) are kept in your browser’s local storage. Results of listening tests (scores, the conditions you confirmed and the output layout your browser reported; never your audio or file names) are stored locally so you can review them in My Results; you can export or delete them at any time. While a blind test is in progress, it is kept in your browser’s local database on this device so you can resume it, even after closing the tab: progress and finished trials, the full SHA-256 fingerprints of the two files when you test your own files, and the answers not yet revealed, encrypted with a key the page cannot export. This tab keeps only a pointer to the test in session storage. When the test finishes or becomes invalid, the fingerprints, answers and encrypted assignments are deleted and only a note that it ended remains. An unfinished test left idle for more than 48 hours is removed on a later visit, and Delete all results in My Results removes it at once. Clearing your browser’s site data removes everything.',
      ] },
      { h: 'What the network sees', p: [
        'Like any website, the pages, code and sample recordings are delivered by a hosting provider (Cloudflare). That provider necessarily processes ordinary request information such as your IP address and the pages requested.',
      ] },
      { h: 'Website analytics', p: [
        'LabSound uses Cloudflare Web Analytics to learn, in aggregate, which public pages are visited and how fast they load: the home page, most museum rooms, the guides, the glossary and similar reading pages. The Audio Lab, the listening tests and challenges, My Results, Your Hearing, the Audio Quality Center and the two museum rooms with personal listening exercises (Perception and the Loudness Illusion) are excluded: their security policy tells your browser to refuse the analytics script, so it never runs there. When a public page loads, a small script from Cloudflare (static.cloudflareinsights.com) reports to labsound.org/cdn-cgi/rum: the page address, the referring page, a random identifier for that page view, your browser type and the device memory it reports, the script’s version and LabSound’s site token, and loading-time measurements such as when content first appeared (fields as observed in our check of 30 November 2026; Cloudflare may change its script).',
        'It does not use cookies or local storage, does not build a profile of you across sites, and is not used for advertising. LabSound never puts your audio, file names, metadata, analysis results, listening-test answers, results or equipment profiles in a page address or title, and our checks of what the script sends have found only the kinds of fields listed above.',
        'Be aware of one technical limit: on the public pages where it runs, the analytics script has the same access as the page itself. Those pages show none of your audio or results, but because every LabSound page shares one website address, a script running there could in principle read what LabSound keeps in your browser’s storage, such as saved results and preferences. LabSound’s security policy only allows pages, this script included, to open connections to labsound.org, but we cannot technically prevent an allowed script from reading the site’s own storage. If you prefer not to rely on Cloudflare for this, block the script with your browser or a content blocker: everything in LabSound keeps working without it.',
      ] },
      { h: 'Permissions', p: [
        'LabSound never asks for your microphone or camera. Choosing an output device, where your browser supports it, uses the browser’s own device picker.',
      ] },
      { h: 'Open source', p: [
        'All of this can be checked: the complete source code is public under the Apache 2.0 license, and our automated tests record every network request made while analyzing a file to confirm that LabSound’s own code sends nothing private.',
      ] },
    ],
  },
  es: {
    title: 'Privacidad',
    lede: 'LabSound procesa tu audio en tu dispositivo. No tiene ningún servicio para subir archivos, ni procesamiento en un servidor, ni base de datos para tus archivos.',
    sections: [
      { h: 'Qué pasa con los archivos que abres', p: [
        'Los archivos que abres o arrastras los lee esta pestaña del navegador, y se decodifican y analizan con código que se ejecuta en tu dispositivo. LabSound no tiene ningún servicio para recibir archivos subidos, ni procesamiento en un servidor, ni base de datos. Tu audio, el nombre del archivo, sus metadatos y los análisis que se calculan a partir de él (espectros, huellas acústicas, sonoridad, alineación y resultados de modelos) se mantienen en la memoria de esta pestaña; lo único que se conserva más allá se indica en la sección siguiente.',
        'Cuando cierras la pestaña, o quitas o borras un archivo (lo que también lo detiene si está sonando), LabSound libera sus datos decodificados para que el navegador recupere esa memoria. Tu audio nunca se guarda en el almacenamiento; los archivos que creas en el Laboratorio de audio solo se guardan si los descargas.',
      ] },
      { h: 'Qué se guarda en tu dispositivo', p: [
        'Algunas preferencias (idioma, tema, nivel de detalle) se guardan en el almacenamiento local del navegador. Los resultados de las pruebas de escucha (puntuaciones, las condiciones que confirmaste y la configuración de salida que informó tu navegador; nunca tu audio ni los nombres de archivo) se guardan localmente para que puedas revisarlos en Mis resultados; puedes exportarlos o borrarlos cuando quieras. Mientras una prueba ciega está en curso, se conserva en la base de datos local de tu navegador en este dispositivo para que puedas retomarla, incluso después de cerrar la pestaña: el progreso y los ensayos terminados, las huellas SHA-256 completas de los dos archivos cuando pruebas tus propios archivos, y las respuestas aún no reveladas, cifradas con una clave que la página no puede exportar. Esta pestaña solo guarda en el almacenamiento de sesión una referencia a la prueba. Cuando la prueba termina o deja de ser válida, se borran las huellas, las respuestas y las asignaciones cifradas, y solo queda una nota de que terminó. Una prueba sin terminar que pase más de 48 horas inactiva se elimina en una visita posterior, y «Borrar todos los resultados» en Mis resultados la elimina de inmediato. Si borras los datos del sitio en tu navegador, se elimina todo.',
      ] },
      { h: 'Qué ve la red', p: [
        'Como en cualquier sitio web, las páginas, el código y las grabaciones de ejemplo los entrega un proveedor de alojamiento (Cloudflare). Ese proveedor procesa necesariamente información habitual de las solicitudes, como tu dirección IP y las páginas solicitadas.',
      ] },
      { h: 'Analítica del sitio web', p: [
        'LabSound usa Cloudflare Web Analytics para saber, de forma agregada, qué páginas públicas se visitan y qué tan rápido cargan: la página de inicio, la mayoría de las salas del museo, las guías, el glosario y otras páginas de lectura. El Laboratorio de audio, las pruebas de escucha y los retos, Mis resultados, Tu audición, el Centro de calidad de audio y las dos salas del museo con ejercicios de escucha personales (Percepción y la Ilusión de sonoridad) quedan excluidos: su política de seguridad le indica a tu navegador que rechace el script de analítica, así que nunca se ejecuta ahí. Al cargar una página pública, un pequeño script de Cloudflare (static.cloudflareinsights.com) envía a labsound.org/cdn-cgi/rum: la dirección de la página, la página de procedencia, un identificador aleatorio de esa visita a la página, el tipo de navegador y la memoria del dispositivo que informa, la versión del script y el identificador de sitio de LabSound, y mediciones de tiempo de carga, como el momento en que apareció el contenido (datos observados en nuestra comprobación del 30 de noviembre de 2026; Cloudflare puede cambiar su script).',
        'No usa cookies ni almacenamiento local, no crea un perfil tuyo entre sitios y no se usa para publicidad. LabSound nunca pone tu audio, nombres de archivo, metadatos, resultados de análisis, respuestas de pruebas de escucha, resultados ni perfiles de equipo en la dirección de una página ni en su título, y nuestras comprobaciones de lo que envía el script solo han encontrado los tipos de datos indicados arriba.',
        'Ten en cuenta un límite técnico: en las páginas públicas donde se ejecuta, el script de analítica tiene el mismo acceso que la propia página. Esas páginas no muestran tu audio ni tus resultados, pero como todas las páginas de LabSound comparten una misma dirección web, un script que se ejecute ahí podría en principio leer lo que LabSound guarda en el almacenamiento de tu navegador, como resultados guardados y preferencias. La política de seguridad de LabSound solo permite que las páginas, incluido este script, abran conexiones con labsound.org, pero no podemos impedir técnicamente que un script permitido lea el almacenamiento del propio sitio. Si prefieres no depender de Cloudflare para esto, bloquea el script con tu navegador o un bloqueador de contenido: todo en LabSound sigue funcionando sin él.',
      ] },
      { h: 'Permisos', p: [
        'LabSound nunca pide acceso a tu micrófono ni a tu cámara. Para elegir un dispositivo de salida, cuando tu navegador lo permite, se usa el selector de dispositivos del propio navegador.',
      ] },
      { h: 'Código abierto', p: [
        'Todo esto se puede comprobar: el código fuente completo es público con licencia Apache 2.0, y nuestras pruebas automáticas registran cada solicitud de red hecha mientras se analiza un archivo para confirmar que el propio código de LabSound no envía nada privado.',
      ] },
    ],
  },
};
