import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

/**
 * Every synthesized sound must reach the speakers through synthOutput(), so the starting-volume preference and
 * Stop All govern it (Astra 6.3 audit N3, UX review #1). Only the shared bus and the playback engine may connect
 * to the AudioContext destination directly.
 */
const ALLOWED = new Set(['src/lib/state/audio.ts', 'src/lib/playback/engine.ts']);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

it('no component or library connects sound straight to the destination', () => {
  const offenders = files('src').filter((path) => !ALLOWED.has(path.replaceAll('\\', '/')) &&
    /\.connect\(\s*[\w.]*destination\s*\)/.test(readFileSync(path, 'utf8')));
  expect(offenders).toEqual([]);
});
