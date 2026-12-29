import type { Locale, RouteId } from '../../contracts';

export const LOCALES: readonly Locale[] = ['en', 'es'] as const;
export const DEFAULT_LOCALE: Locale = 'en';

export type ModelCardRoute = 'science.matchingV2' | 'science.provenanceV2';
export type SiteRouteId = RouteId | 'quality.gpuDiagnostic' | 'sampleCredits' | 'soundCheck' | 'challenge.daily' | 'challenge.tricks' | ModelCardRoute;

/** Stable route id -> localized path (without locale prefix, no leading slash). */
export const ROUTES: Record<SiteRouteId, Record<Locale, string>> = {
  home: { en: '', es: '' },
  museum: { en: 'museum', es: 'museo' },
  challenges: { en: 'challenges', es: 'retos' },
  lab: { en: 'lab', es: 'laboratorio' },
  hearing: { en: 'your-hearing', es: 'tu-audicion' },
  soundCheck: { en: 'headphone-speaker-test', es: 'prueba-audifonos-altavoces' },
  results: { en: 'my-results', es: 'mis-resultados' },
  quality: { en: 'audio-quality', es: 'calidad-de-audio' },
  'quality.gpuDiagnostic': { en: 'audio-quality/gpu-diagnostic', es: 'calidad-de-audio/diagnostico-gpu' },
  science: { en: 'open-science', es: 'ciencia-abierta' },
  'science.matchingV2': { en: 'open-science/matching-v2', es: 'ciencia-abierta/alineacion-v2' },
  'science.provenanceV2': { en: 'open-science/provenance-v2', es: 'ciencia-abierta/procedencia-v2' },
  sampleCredits: { en: 'sample-credits', es: 'creditos-de-audio' },
  glossary: { en: 'glossary', es: 'glosario' },
  privacy: { en: 'privacy', es: 'privacidad' },
  'exhibit.waves': { en: 'museum/waves', es: 'museo/ondas' },
  'exhibit.fourier': { en: 'museum/fourier', es: 'museo/fourier' },
  'exhibit.frequency': { en: 'museum/frequency-universe', es: 'museo/universo-de-frecuencias' },
  'exhibit.microscope': { en: 'museum/digital-microscope', es: 'museo/microscopio-digital' },
  'exhibit.lossless': { en: 'museum/lossless', es: 'museo/sin-perdida' },
  'exhibit.lossy': { en: 'museum/lossy', es: 'museo/con-perdida' },
  'exhibit.dsd': { en: 'museum/dsd', es: 'museo/dsd' },
  'exhibit.loudness': { en: 'museum/loudness-illusion', es: 'museo/ilusion-de-sonoridad' },
  'exhibit.perception': { en: 'museum/perception', es: 'museo/percepcion' },
  'exhibit.stereo': { en: 'museum/stereo', es: 'museo/estereo' },
  'exhibit.mastering': { en: 'museum/mastering', es: 'museo/masterizacion' },
  'exhibit.hardware': { en: 'museum/hardware', es: 'museo/equipos' },
  'challenge.abx': { en: 'challenges/abx', es: 'retos/abx' },
  'challenge.spot': { en: 'challenges/spot-the-compressed', es: 'retos/encuentra-la-comprimida' },
  'challenge.codec': { en: 'challenges/guess-the-codec', es: 'retos/adivina-el-codec' },
  'challenge.pitch': { en: 'challenges/frequency-hunter', es: 'retos/cazador-de-frecuencias' },
  'challenge.memory': { en: 'challenges/audio-memory', es: 'retos/memoria-auditiva' },
  'challenge.volume': { en: 'challenges/volume-illusion', es: 'retos/ilusion-de-volumen' },
  'challenge.stereo': { en: 'challenges/stereo-detective', es: 'retos/detective-estereo' },
  'challenge.beyondcd': { en: 'challenges/beyond-cd', es: 'retos/mas-alla-del-cd' },
  'challenge.daily': { en: 'challenges/sound-of-the-day', es: 'retos/sonido-del-dia' },
  'challenge.tricks': { en: 'challenges/ear-tricks', es: 'retos/trampas-para-el-oido' },
  'challenge.detective': { en: 'challenges/codec-detective', es: 'retos/detective-de-codecs' },
  teachers: { en: 'for-teachers', es: 'para-docentes' },
  guides: { en: 'guides', es: 'guias' },
  'guide.flacmp3': { en: 'guides/flac-vs-mp3', es: 'guias/flac-vs-mp3' },
  'guide.hires': { en: 'guides/hi-res-vs-cd', es: 'guias/alta-resolucion-vs-cd' },
  'guide.lufs': { en: 'guides/what-is-lufs', es: 'guias/que-son-los-lufs' },
  'guide.fakeflac': { en: 'guides/fake-flac', es: 'guias/flac-falso' },
  'guide.abx': { en: 'guides/blind-abx-test', es: 'guias/prueba-abx-a-ciegas' },
  'guide.spectrogram': { en: 'guides/what-is-a-spectrogram', es: 'guias/que-es-un-espectrograma' },
};

/**
 * Which routes are built and advertised. A route that is not listed here is
 * NOT generated and must not be linked as available (spec 01 / 12: never
 * advertise unimplemented features).
 */
export const LIVE_ROUTES = new Set<SiteRouteId>([
  'home', 'museum', 'challenges', 'lab', 'results', 'quality', 'quality.gpuDiagnostic', 'science', 'sampleCredits', 'glossary', 'privacy',
  'science.matchingV2', 'science.provenanceV2',
  'exhibit.waves', 'exhibit.fourier', 'exhibit.frequency', 'exhibit.microscope', 'exhibit.stereo', 'exhibit.lossless', 'exhibit.lossy', 'exhibit.dsd', 'exhibit.loudness', 'exhibit.hardware', 'exhibit.perception', 'exhibit.mastering', 'hearing', 'soundCheck', 'challenge.abx', 'challenge.spot', 'challenge.codec', 'challenge.pitch', 'challenge.memory', 'challenge.volume', 'challenge.stereo', 'challenge.beyondcd', 'challenge.detective', 'challenge.daily', 'challenge.tricks', 'teachers', 'guides', 'guide.flacmp3', 'guide.hires', 'guide.lufs', 'guide.fakeflac', 'guide.abx', 'guide.spectrogram',
]);

export function pathFor(id: SiteRouteId, locale: Locale): string {
  const p = ROUTES[id][locale];
  return `/${locale}${p ? '/' + p : ''}`;
}

export function routeFromPath(locale: Locale, rest: string): SiteRouteId | undefined {
  const clean = rest.replace(/^\/+|\/+$/g, '');
  return (Object.keys(ROUTES) as SiteRouteId[]).find((id) => ROUTES[id][locale] === clean);
}

/** For language switching: same route in the other locale. */
export function alternatePath(id: SiteRouteId, to: Locale): string {
  return pathFor(id, to);
}

export const EXHIBIT_ORDER = [
  'exhibit.waves', 'exhibit.fourier', 'exhibit.frequency', 'exhibit.microscope',
  'exhibit.lossless', 'exhibit.lossy', 'exhibit.dsd', 'exhibit.loudness',
  'exhibit.perception', 'exhibit.stereo', 'exhibit.mastering', 'exhibit.hardware',
] as const satisfies readonly RouteId[];

export type ExhibitId = (typeof EXHIBIT_ORDER)[number];
export const ROOM_KEY: Record<ExhibitId, string> = {
  'exhibit.waves': 'waves', 'exhibit.fourier': 'fourier', 'exhibit.frequency': 'frequency',
  'exhibit.microscope': 'microscope', 'exhibit.lossless': 'lossless', 'exhibit.lossy': 'lossy',
  'exhibit.dsd': 'dsd', 'exhibit.loudness': 'loudness', 'exhibit.perception': 'perception',
  'exhibit.stereo': 'stereo', 'exhibit.mastering': 'mastering', 'exhibit.hardware': 'hardware',
};
