/**
 * Where on-device engagement sensing may run at all, and what each page can offer.
 *
 * Only public reading and museum pages. Never the ABX test or other challenges, the Audio Lab, results, hearing,
 * quality pages, or the two museum rooms with personal listening experiments (Perception and the Loudness Illusion):
 * nothing is observed there, so it cannot influence a test. Those pages may still be suggested from museum pages.
 */
import type { SiteRouteId } from '../i18n/routes';

export type ChallengeTarget = 'abx' | 'pitch';

export interface EngageRoute {
  /** Hint copy key for the "try it" pointer, or null when the page has no single main interactive. */
  tryKey: TryKey | null;
  /** CSS selector of the page's main interactive. */
  main: string | null;
  /** Which challenge an idle-after-engaging visitor is offered, if any. */
  challenge: ChallengeTarget | null;
}

export type TryKey = 'home' | 'waves' | 'fourier' | 'frequency' | 'microscope' | 'lossless' | 'lossy' | 'dsd' | 'stereo' | 'mastering' | 'hardware';

/** The first interactive section of a room is its main interactive. */
const ROOM_MAIN = '.room-body > .room-section';
const room = (tryKey: TryKey, challenge: ChallengeTarget): EngageRoute => ({ tryKey, main: ROOM_MAIN, challenge });

const ROUTES: Partial<Record<SiteRouteId, EngageRoute>> = {
  home: { tryKey: 'home', main: '.hero .pad', challenge: 'pitch' },
  museum: { tryKey: null, main: null, challenge: null },
  'exhibit.waves': room('waves', 'pitch'),
  'exhibit.fourier': room('fourier', 'pitch'),
  'exhibit.frequency': room('frequency', 'pitch'),
  'exhibit.microscope': room('microscope', 'abx'),
  'exhibit.lossless': room('lossless', 'abx'),
  'exhibit.lossy': room('lossy', 'abx'),
  'exhibit.dsd': room('dsd', 'abx'),
  'exhibit.stereo': room('stereo', 'pitch'),
  'exhibit.mastering': room('mastering', 'abx'),
  'exhibit.hardware': room('hardware', 'abx'),
  // Deliberately absent: exhibit.perception, exhibit.loudness, challenge.*, lab, results, hearing, quality*, guides.
};

export function engageRoute(id: SiteRouteId): EngageRoute | null {
  return ROUTES[id] ?? null;
}

/** Routes that must never run sensing, whatever the table above says (defence in depth, unit-tested). */
export const NEVER_ROUTES: readonly SiteRouteId[] = ['challenge.abx', 'exhibit.perception', 'exhibit.loudness', 'lab', 'results', 'hearing'];
