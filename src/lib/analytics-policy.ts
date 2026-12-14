import type { RouteId } from '../contracts';

/** Cloudflare Web Analytics beacon path prefix (ADR-006). */
export const BEACON_SOURCE = 'https://static.cloudflareinsights.com/beacon.min.js/';

/**
 * Routes where personal audio, listening answers, results, hearing or equipment data can be on the page.
 * The beacon is refused by CSP on every one of them (ADR-007). Anything not listed as public is private:
 * a new route stays analytics-free until someone deliberately adds it here.
 */
const PUBLIC_ROUTES: ReadonlySet<RouteId> = new Set<RouteId>([
  'home', 'museum', 'challenges', 'science', 'glossary', 'privacy', 'guides', 'guide.flacmp3', 'guide.abx', 'guide.spectrogram',
  'exhibit.waves', 'exhibit.fourier', 'exhibit.frequency', 'exhibit.microscope', 'exhibit.lossless', 'exhibit.lossy',
  // Perception and Loudness Illusion are NOT here: they show a visitor's own thresholds, equipment notes and choices (A7).
  // Hardware is NOT here either: it shows the visitor's saved equipment profile (Astra 6.3 audit H1).
  'exhibit.dsd', 'exhibit.stereo', 'exhibit.mastering',
]);

export const analyticsAllowed = (route: RouteId): boolean => PUBLIC_ROUTES.has(route);
