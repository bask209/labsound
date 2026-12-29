import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { keepPrevious } from '../../scripts/deploy/keep-previous.mjs';

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const now = new Date('2026-12-29T12:00:00Z');
let dist: string;
beforeEach(() => { dist = mkdtempSync(join(tmpdir(), 'labsound-')); mkdirSync(join(dist, '_assets')); writeFileSync(join(dist, '_assets/Room.new.js'), 'new'); });
afterEach(() => rmSync(dist, { recursive: true }));
const site = (files: Record<string, unknown>, bodies: Record<string, string>) => async (input: URL | RequestInfo) => {
  const url = String(input);
  if (url.endsWith('/releases.json')) return new Response(JSON.stringify({ files }));
  const body = bodies[url.split('/_assets/')[1]];
  return body === undefined ? new Response('', { status: 404 }) : new Response(body);
};
const list = () => JSON.parse(readFileSync(join(dist, 'releases.json'), 'utf8')).files;

describe('files of earlier releases', () => {
  it('are kept with the day they were last current, so they expire', async () => {
    await keepPrevious({ dist, now, log: () => {}, get: site({ 'Room.live.js': { sha256: sha('live'), lastUsed: '2026-12-22' }, 'Room.old.js': { sha256: sha('old'), lastUsed: '2026-12-20' }, 'Room.older.js': { sha256: sha('older'), lastUsed: '2026-12-01' } }, { 'Room.live.js': 'live', 'Room.old.js': 'old', 'Room.older.js': 'older' }) });
    expect(readFileSync(join(dist, '_assets/Room.old.js'), 'utf8')).toBe('old');
    expect(existsSync(join(dist, '_assets/Room.older.js'))).toBe(false);
    expect(list()).toEqual({ 'Room.new.js': { sha256: sha('new'), lastUsed: '2026-12-29' }, 'Room.live.js': { sha256: sha('live'), lastUsed: '2026-12-29' }, 'Room.old.js': { sha256: sha('old'), lastUsed: '2026-12-20' } });
  });
  it('of the release that is live until now are kept, however long ago it was published', async () => {
    await keepPrevious({ dist, now, log: () => {}, get: site({ 'Room.live.js': { sha256: sha('live'), lastUsed: '2026-10-01' }, 'Room.old.js': { sha256: sha('old'), lastUsed: '2026-09-30' } }, { 'Room.live.js': 'live', 'Room.old.js': 'old' }) });
    expect(Object.keys(list())).toEqual(['Room.new.js', 'Room.live.js']);
  });
  it('are left out when missing, altered or oddly named, and never replace the new build', async () => {
    const entry = (text: string) => ({ sha256: sha(text), lastUsed: '2026-12-28' });
    const result = await keepPrevious({ dist, now, log: () => {}, get: site(
      { 'gone.js': entry('gone'), 'altered.js': entry('before'), '../en.html': entry('x'), 'Room.new.js': entry('other') },
      { 'altered.js': 'after', '../en.html': 'x', 'Room.new.js': 'other' }) });
    expect(result).toEqual({ kept: 0, lost: 2 });
    expect(Object.keys(list())).toEqual(['Room.new.js']);
    expect(readFileSync(join(dist, '_assets/Room.new.js'), 'utf8')).toBe('new');
  });
  it('do not block a deployment when the live site cannot be reached', async () => {
    await keepPrevious({ dist, now, log: () => {}, get: async () => { throw new TypeError('offline'); } });
    expect(Object.keys(list())).toEqual(['Room.new.js']);
  });
});
