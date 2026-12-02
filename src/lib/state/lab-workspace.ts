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
  builtin?: boolean;
  from?: string;
  made?: string;
}

export interface LabWorkspace { items: LabItem[]; selected: string | null }

export function retainedLabPcmBytes(items: LabItem[]): number {
  const buffers = new Set<ArrayBufferLike>();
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
