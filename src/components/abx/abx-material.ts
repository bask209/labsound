/**
 * The prepared material of one formal ABX run (audit H6). Preparation freezes a single object with the
 * audio identities, the compared range, the gain compensation and the selection it came from. Begin,
 * the stored record and any resume are all checked against this one object, never against live
 * form state. Read-only with respect to the protocol: it only compares values the protocol already holds.
 */
import type { ExperimentConfig, TimeRange } from '../../contracts';
import type { ResumeMeta } from '../../lib/experiments/abx-resume';

export interface PreparedMaterial {
  readonly source: 'library' | 'files';
  readonly clipId: string;
  readonly variantId: string;
  readonly n: number;
  /** SHA-256 of the two prepared inputs (file bytes, or the library asset hashes). */
  readonly hashes: readonly [string, string];
  readonly sourceA: string;
  readonly sourceB: string;
  readonly range: Readonly<TimeRange>;
  readonly gains: Readonly<{ ref: number; cand: number }>;
}

/** Source identifiers exactly as Begin records them in the run's config. */
export function sourcesFor(source: 'library' | 'files', clipId: string, variantId: string) {
  return source === 'files'
    ? { sourceA: 'user-file-A', sourceB: 'user-file-B' }
    : { sourceA: `${clipId}/flac`, sourceB: `${clipId}/${variantId}` };
}

export function freezeMaterial(m: Omit<PreparedMaterial, 'sourceA' | 'sourceB'>): PreparedMaterial {
  return Object.freeze({
    ...m, ...sourcesFor(m.source, m.clipId, m.variantId),
    hashes: Object.freeze([m.hashes[0], m.hashes[1]]) as readonly [string, string],
    range: Object.freeze({ ...m.range }), gains: Object.freeze({ ...m.gains }),
  });
}

/**
 * True only when a saved run was made from exactly this preparation: same source and selection,
 * same recorded sources, range and gains, and (for personal files) the same file hashes.
 */
export function matchesRun(p: PreparedMaterial, config: ExperimentConfig, meta: ResumeMeta): boolean {
  if (meta.source !== p.source || meta.n !== config.trials) return false;
  if (p.source === 'library' && (meta.clipId !== p.clipId || meta.variantId !== p.variantId)) return false;
  if (p.source === 'files' && !(meta.fileHashes && meta.fileHashes[0] === p.hashes[0] && meta.fileHashes[1] === p.hashes[1])) return false;
  if (config.sourceA !== p.sourceA || config.sourceB !== p.sourceB) return false;
  const r = config.range;
  if (r.start !== p.range.start || r.end !== p.range.end || r.sampleRate !== p.range.sampleRate) return false;
  const g = config.gainDecision?.gainsDb ?? {};
  return (g.ref ?? 0) === p.gains.ref && (g.cand ?? 0) === p.gains.cand;
}

/** A null run compares a version with itself: identical recorded sources, or identical file hashes (audit N5). */
export function isNullRun(config: Pick<ExperimentConfig, 'sourceA' | 'sourceB'>, fileHashes?: readonly [string, string] | null): boolean {
  if (config.sourceA === config.sourceB) return true;
  return !!fileHashes && fileHashes[0] === fileHashes[1];
}
