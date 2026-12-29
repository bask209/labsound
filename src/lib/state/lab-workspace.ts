import type { LoudnessReport } from '../../contracts';
import type { FileAudio } from '../audio/decode';

export interface LabItem {
  key: string;
  name: string;
  status: 'decoding' | 'ready' | 'error';
  audio?: FileAudio;
  loud?: LoudnessReport | null;
  loudError?: string;
  error?: string;
  errorParams?: Record<string, string | number>;
  builtin?: boolean;
  referenceEligible?: boolean;
  from?: string;
  made?: string;
  /** The user's file, kept while it is too long to open whole, so part of it can be opened instead. */
  file?: File;
  /** The item this one was cut from. */
  excerptOf?: string;
}

/** `held` keeps the current pair while listening; it ends when another item is selected. */
export interface LabPicks { a: string; b: string; held?: boolean }

export interface LabWorkspace { items: LabItem[]; selected: string | null }

export type LabAnalysisStatus = 'pending' | 'complete' | 'failed' | 'unavailable';

export function labAnalysisStatus(value: unknown, error?: string): LabAnalysisStatus {
  if (error) return 'failed';
  if (value === undefined) return 'pending';
  return value === null ? 'unavailable' : 'complete';
}

export function retainedLabPcmBytes(items: LabItem[], extra: ArrayBufferView[] = []): number {
  const buffers = new Set(extra.map(channel => channel.buffer));
  for (const { audio } of items) {
    if (!audio) continue;
    for (const channel of [...audio.float, ...(audio.int ?? [])]) buffers.add(channel.buffer);
  }
  let bytes = 0;
  for (const buffer of buffers) bytes += buffer.byteLength;
  return bytes;
}

export function currentLabItem({ items, selected }: LabWorkspace): LabItem | undefined {
  return items.find((item) => item.key === selected) ?? items.find((item) => item.status === 'ready');
}

export function encodeSource(workspace: LabWorkspace): LabItem | undefined {
  const current = currentLabItem(workspace);
  const source = current?.from ? workspace.items.find((item) => item.key === current.from) : current;
  return source?.status === 'ready' && !source.builtin ? source : undefined;
}

export function addLabVersion(workspace: LabWorkspace, sourceId: string, version: LabItem): LabWorkspace {
  if (encodeSource(workspace)?.key !== sourceId) return workspace;
  return { items: [...workspace.items, { ...version, from: sourceId }], selected: version.key };
}

export const labVersionLabel = (sourceLabel: string, format: string) => `${sourceLabel} → ${format}`;

export function labItemLabel(item: LabItem, items: LabItem[], showNames: boolean): string {
  const named = (entry: LabItem) => showNames || entry.builtin ? entry.name : `#${items.indexOf(entry) + 1}`;
  if (item.from && item.made) {
    const source = items.find((entry) => entry.key === item.from);
    return source ? labVersionLabel(named(source), item.made) : item.made;
  }
  return named(item);
}

export function labComparisonPair(current: LabItem | undefined, ready: LabItem[]): [LabItem, LabItem] | null {
  if (current?.status === 'ready') {
    if (current.from) {
      const source = ready.find((item) => item.key === current.from);
      if (source && source.referenceEligible !== false) return [source, current];
    } else {
      const latest = ready.findLast((item) => item.from === current.key);
      if (latest && current.referenceEligible !== false) return [current, latest];
    }
  }
  return ready.length === 2 && ready[0].referenceEligible !== false ? [ready[0], ready[1]] : null;
}

/** The pair under comparison: the visitor's choice, else the usual pair, else the first and the last of several files. */
export function labPair(current: LabItem | undefined, ready: LabItem[], picks: LabPicks | null): [LabItem, LabItem] | null {
  const find = (key?: string) => ready.find((item) => item.key === key);
  const a = find(picks?.a), b = find(picks?.b);
  if (a && b && a !== b && a.referenceEligible !== false) return [a, b];
  // A recording and its own excerpt are not two versions.
  const versions = (x: LabItem, y: LabItem) => {
    const origin = find(y.from) ?? y;
    return x.excerptOf !== y.key && origin.excerptOf !== x.key && x !== y;
  };
  const usual = labComparisonPair(current, ready);
  if (usual) return versions(...usual) ? usual : null;
  if (ready.length < 3) return null;
  const first = ready.find((item) => item.referenceEligible !== false);
  const last = first && ready.findLast((item) => versions(first, item));
  return first && last ? [first, last] : null;
}

export function labComparisonError(code: string): string {
  switch (code) {
    case 'E_TOO_LARGE': return 'lab.compareTooLarge';
    case 'E_CANCELLED': return 'lab.compareCancelled';
    case 'E_ALIGNMENT_UNCERTAIN': return 'lab.compareUncertain';
    case 'E_UNSUPPORTED_LAYOUT': return 'lab.compareLayout';
    default: return 'lab.compareFailed';
  }
}
