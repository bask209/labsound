import type { RouteId } from '../contracts';
import { EXHIBIT_ORDER, type ExhibitId } from './i18n/routes';

/** Museum atlas: rooms as stations, guided journeys as lines through them (spec/15 §5). Pure data + geometry. */
export type Zone = 'physics' | 'digital' | 'listening' | 'studio';
export type Side = 'n' | 's' | 'e' | 'w';
export interface Station { id: string; route: RouteId; x: number; y: number; label: Side; zone?: Zone; terminal?: boolean }
export interface Journey { id: string; color: string; stops: string[]; minutes: number }

export const STATIONS: Station[] = [
  { id: 'waves', route: 'exhibit.waves', x: 120, y: 120, label: 'n', zone: 'physics' },
  { id: 'fourier', route: 'exhibit.fourier', x: 320, y: 120, label: 'n', zone: 'physics' },
  { id: 'frequency', route: 'exhibit.frequency', x: 520, y: 120, label: 'n', zone: 'physics' },
  { id: 'perception', route: 'exhibit.perception', x: 920, y: 120, label: 'n', zone: 'listening' },
  { id: 'dsd', route: 'exhibit.dsd', x: 320, y: 320, label: 'w', zone: 'digital' },
  { id: 'microscope', route: 'exhibit.microscope', x: 520, y: 320, label: 'w', zone: 'digital' },
  { id: 'lossless', route: 'exhibit.lossless', x: 720, y: 320, label: 'n', zone: 'digital' },
  { id: 'loudness', route: 'exhibit.loudness', x: 920, y: 320, label: 'w', zone: 'listening' },
  { id: 'mastering', route: 'exhibit.mastering', x: 1100, y: 320, label: 'n', zone: 'studio' },
  { id: 'lossy', route: 'exhibit.lossy', x: 720, y: 440, label: 's', zone: 'digital' },
  { id: 'hardware', route: 'exhibit.hardware', x: 320, y: 540, label: 's', zone: 'studio' },
  { id: 'stereo', route: 'exhibit.stereo', x: 920, y: 540, label: 's', zone: 'listening' },
  { id: 'abx', route: 'challenge.abx', x: 1100, y: 120, label: 's', terminal: true },
  { id: 'spot', route: 'challenge.spot', x: 520, y: 440, label: 's', terminal: true },
  { id: 'quality', route: 'quality', x: 1100, y: 540, label: 's', terminal: true },
];

/** Colours meet 3:1 against the light wall (lines are graphics, WCAG 1.4.11). */
export const JOURNEYS: Journey[] = [
  { id: 'five', color: '#E0176E', stops: ['waves', 'fourier', 'frequency', 'perception'], minutes: 5 },
  { id: 'lossless', color: '#1677D4', stops: ['lossless', 'lossy', 'loudness', 'perception', 'abx'], minutes: 20 },
  { id: 'dsd', color: '#9A16C2', stops: ['microscope', 'frequency', 'dsd', 'hardware'], minutes: 15 },
  { id: 'listener', color: '#C24E00', stops: ['perception', 'loudness', 'mastering', 'stereo', 'lossy', 'spot'], minutes: 25 },
  { id: 'maths', color: '#5B2EFF', stops: ['waves', 'fourier', 'frequency', 'microscope', 'lossless'], minutes: 20 },
  { id: 'equipment', color: '#00756F', stops: ['hardware', 'stereo', 'loudness', 'quality'], minutes: 15 },
];

export const station = (id: string) => STATIONS.find((s) => s.id === id)!;
export const journeysThrough = (id: string) => JOURNEYS.filter((j) => j.stops.includes(id));

type Pt = [number, number];
const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Each journey's polyline, with lines that share a segment drawn side by side (offset along the segment normal). */
export function journeyPaths(gap = 9, portrait = false): Record<string, string> {
  const shared = new Map<string, string[]>();
  for (const j of JOURNEYS) for (let i = 1; i < j.stops.length; i++) {
    const k = key(j.stops[i - 1], j.stops[i]);
    shared.set(k, [...(shared.get(k) ?? []), j.id]);
  }
  const at = (id: string): Pt => { const s = station(id); return portrait ? [s.y, s.x] : [s.x, s.y]; };
  const out: Record<string, string> = {};
  for (const j of JOURNEYS) {
    const pts: Pt[] = [];
    for (let i = 1; i < j.stops.length; i++) {
      const [a, b] = [j.stops[i - 1], j.stops[i]];
      const users = shared.get(key(a, b))!;
      // canonical direction so both travellers of a segment agree on which side is which
      const [p, q] = a < b ? [at(a), at(b)] : [at(b), at(a)];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const n: Pt = [-(q[1] - p[1]) / len, (q[0] - p[0]) / len];
      const off = (users.indexOf(j.id) - (users.length - 1) / 2) * gap;
      const [s, e] = [at(a), at(b)];
      pts.push([s[0] + n[0] * off, s[1] + n[1] * off], [e[0] + n[0] * off, e[1] + n[1] * off]);
    }
    out[j.id] = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  }
  return out;
}

/** Label side after transposing the map for portrait screens (reflection across the diagonal). */
export const portraitSide: Record<Side, Side> = { n: 'w', s: 'e', e: 's', w: 'n' };

/** The journey a visitor chose in the atlas lives only in this tab (sessionStorage); it is not personal data. */
export const JOURNEY_KEY = 'labsound.journey';

/**
 * Room-to-room wayfinding (ADR-009): every room knows its place in the museum's tour order
 * and its neighbours, so a visitor always sees "room n of 12" plus a previous and a next door.
 * After the last room the next door is the blind ABX test.
 */
export interface RoomPlace { index: number; total: number; prev: ExhibitId | null; next: ExhibitId | null }
export function roomPlace(route: string, order: readonly ExhibitId[] = EXHIBIT_ORDER): RoomPlace | null {
  const index = order.indexOf(route as ExhibitId);
  if (index < 0) return null;
  return { index, total: order.length, prev: order[index - 1] ?? null, next: order[index + 1] ?? null };
}
