import { describe, expect, it } from 'vitest';
import { roomPlace, STATIONS } from '../../src/lib/atlas';
import { EXHIBIT_ORDER, LIVE_ROUTES, ROOM_KEY } from '../../src/lib/i18n/routes';
import en from '../../src/lib/i18n/en';
import es from '../../src/lib/i18n/es';

describe('room-to-room wayfinding (ADR-009)', () => {
  it('places every room in tour order with its neighbours', () => {
    expect(roomPlace('exhibit.waves')).toEqual({ index: 0, total: 12, prev: null, next: 'exhibit.fourier' });
    expect(roomPlace('exhibit.fourier')).toEqual({ index: 1, total: 12, prev: 'exhibit.waves', next: 'exhibit.frequency' });
    expect(roomPlace('exhibit.hardware')).toEqual({ index: 11, total: 12, prev: 'exhibit.mastering', next: null });
  });

  it('walking next from the first room visits every room exactly once', () => {
    const seen: string[] = [];
    for (let r: string | null = EXHIBIT_ORDER[0]; r; r = roomPlace(r)!.next) seen.push(r);
    expect(seen).toEqual([...EXHIBIT_ORDER]);
  });

  it('is null outside the museum rooms', () => {
    for (const r of ['home', 'museum', 'challenge.abx', 'lab', 'nope']) expect(roomPlace(r)).toBeNull();
  });

  it('respects a filtered tour (only live rooms)', () => {
    const tour = EXHIBIT_ORDER.filter((id) => id !== 'exhibit.fourier');
    expect(roomPlace('exhibit.waves', tour)?.next).toBe('exhibit.frequency');
    expect(roomPlace('exhibit.fourier', tour)).toBeNull();
  });

  it('every room in the tour is live, has an atlas station and a name in both languages', () => {
    for (const id of EXHIBIT_ORDER) {
      expect(LIVE_ROUTES.has(id)).toBe(true);
      expect(STATIONS.some((s) => s.route === id)).toBe(true);
      const key = ROOM_KEY[id] as keyof typeof en.museum.rooms;
      expect(en.museum.rooms[key].title).toBeTruthy();
      expect(es.museum.rooms[key].title).toBeTruthy();
    }
  });
});
