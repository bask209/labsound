import type { ProseDoc } from './prose';

export const PRIVACY: Record<'en' | 'es', ProseDoc> = {
  en: {
    title: 'Privacy',
    lede: 'LabSound processes your audio on your device. It has no upload service, no server-side processing and no database for your files.',
    sections: [
      { h: 'What happens to files you open', p: [
        'Files you open or drop are read by this browser tab, decoded and analyzed with code that runs on your device. LabSound has no upload endpoint, no server-side processing and no database. Your audio, its file name, its metadata and everything computed from it (spectra, fingerprints, loudness, alignment and model results) stay in this tab’s memory.',
        'When you close the tab or remove a file, LabSound releases the decoded data. Your audio is never written to storage; files you make in the Audio Lab are only saved if you download them.',
      ] },
      { h: 'What is stored on your device', p: [
        'A few preferences (language, theme, detail level) are kept in your browser’s local storage. Results of listening tests are stored locally so you can review them in My Results; you can export or delete them at any time. If you switch language during a blind test, the test in progress is kept for this tab in session storage so it can continue: progress and finished trials, short fingerprints (hashes) of the two files, and the answers not yet revealed, which are encrypted with a key the page cannot export. Clearing your browser’s site data removes everything.',
      ] },
      { h: 'What the network sees', p: [
        'Like any website, the pages, code and sample recordings are delivered by a hosting provider (Cloudflare). That provider necessarily processes ordinary request information such as your IP address and the pages requested.',
      ] },
      { h: 'Website analytics', p: [
        'LabSound uses Cloudflare Web Analytics to learn, in aggregate, which pages are visited and how fast they load. When a page loads, a small script from Cloudflare (static.cloudflareinsights.com) reports to labsound.org/cdn-cgi/rum: the page address, the referring page, your browser type, and loading-time measurements such as when content first appeared.',
        'It does not use cookies or local storage, does not build a profile of you across sites, and is not used for advertising. LabSound never puts your audio, file names, metadata, analysis results, listening-test answers, results or equipment profiles in a page address or title, and our checks of what the script sends have found only the fields listed above.',
        'Be aware of one technical limit: like any script on a page, the analytics script runs with the same access as the page itself, so it could in principle read what the page shows or stores. LabSound’s security policy only allows it to send data to labsound.org, but we cannot technically prevent a script allowed on the page from seeing the page. If you prefer not to rely on Cloudflare for this, block the script with your browser or a content blocker: everything in LabSound keeps working without it.',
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
        'Los archivos que abres o arrastras los lee esta pestaña del navegador, y se decodifican y analizan con código que se ejecuta en tu dispositivo. LabSound no tiene ningún servicio para recibir archivos subidos, ni procesamiento en un servidor, ni base de datos. Tu audio, el nombre del archivo, sus metadatos y todo lo que se calcula a partir de él (espectros, huellas acústicas, sonoridad, alineación y resultados de modelos) se quedan en la memoria de esta pestaña.',
        'Cuando cierras la pestaña o quitas un archivo, LabSound libera los datos decodificados. Tu audio nunca se guarda en el almacenamiento; los archivos que creas en el Laboratorio de audio solo se guardan si los descargas.',
      ] },
      { h: 'Qué se guarda en tu dispositivo', p: [
        'Algunas preferencias (idioma, tema, nivel de detalle) se guardan en el almacenamiento local del navegador. Los resultados de las pruebas de escucha se guardan localmente para que puedas revisarlos en Mis resultados; puedes exportarlos o borrarlos cuando quieras. Si cambias de idioma durante una prueba ciega, la prueba en curso se conserva para esta pestaña en el almacenamiento de sesión para poder continuarla: el progreso y los ensayos terminados, huellas breves (hashes) de los dos archivos y las respuestas aún no reveladas, que se cifran con una clave que la página no puede exportar. Si borras los datos del sitio en tu navegador, se elimina todo.',
      ] },
      { h: 'Qué ve la red', p: [
        'Como en cualquier sitio web, las páginas, el código y las grabaciones de ejemplo los entrega un proveedor de alojamiento (Cloudflare). Ese proveedor procesa necesariamente información habitual de las solicitudes, como tu dirección IP y las páginas solicitadas.',
      ] },
      { h: 'Analítica del sitio web', p: [
        'LabSound usa Cloudflare Web Analytics para saber, de forma agregada, qué páginas se visitan y qué tan rápido cargan. Al cargar una página, un pequeño script de Cloudflare (static.cloudflareinsights.com) envía a labsound.org/cdn-cgi/rum: la dirección de la página, la página de procedencia, el tipo de navegador y mediciones de tiempo de carga, como el momento en que apareció el contenido.',
        'No usa cookies ni almacenamiento local, no crea un perfil tuyo entre sitios y no se usa para publicidad. LabSound nunca pone tu audio, nombres de archivo, metadatos, resultados de análisis, respuestas de pruebas de escucha, resultados ni perfiles de equipo en la dirección de una página ni en su título, y nuestras comprobaciones de lo que envía el script solo han encontrado los datos indicados arriba.',
        'Ten en cuenta un límite técnico: como cualquier script de una página, el de analítica funciona con el mismo acceso que la propia página, así que en principio podría leer lo que la página muestra o guarda. La política de seguridad de LabSound solo le permite enviar datos a labsound.org, pero no podemos impedir técnicamente que un script permitido en la página vea la página. Si prefieres no depender de Cloudflare para esto, bloquea el script con tu navegador o un bloqueador de contenido: todo en LabSound sigue funcionando sin él.',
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
