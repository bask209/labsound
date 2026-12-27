/// <reference lib="webworker" />
/** Decodes one FLAC of the built-in library while it downloads: its first seconds early, then the whole file. */
import { decodeLibraryFlac, type FileAudio } from './decode';
import { decodeFlacPrefix, flacStreamInfo, type PcmPrefix } from './flac';
import { tag } from './pcm';

export type ToFlacWorker =
  | { type: 'init'; byteLength: number; detail: boolean }
  /** Ask for (at least) this many seconds before the whole file is here. */
  | { type: 'want'; seconds: number }
  | { type: 'chunk'; bytes: Uint8Array }
  | { type: 'end' };
export type FromFlacWorker =
  | { type: 'prefix'; pcm: PcmPrefix }
  | { type: 'full'; audio: FileAudio }
  /** Not a FLAC after all: the page decodes it. */
  | { type: 'other' }
  | { type: 'error'; code: string };

const RETRY_BYTES = 32 * 1024;
let file = new Uint8Array(0);
let received = 0;
let detail = false;
let wanted = 0;
let posted = 0;
let tryAt = 0;
let closed = false;

const send = (message: FromFlacWorker, buffers: ArrayBufferLike[] = []) => self.postMessage(message, buffers as ArrayBuffer[]);
const code = (error: unknown) => (error as { code?: string })?.code ?? 'E_DECODE_FAILED';

function append(bytes: Uint8Array) {
  if (received + bytes.length > file.length) {
    const grown = new Uint8Array(Math.max(received + bytes.length, file.length * 2));
    grown.set(file.subarray(0, received));
    file = grown;
  }
  file.set(bytes, received);
  received += bytes.length;
}

function decodePrefix() {
  if (wanted <= posted || received < tryAt) return;
  const bytes = file.subarray(0, received);
  const info = flacStreamInfo(bytes);
  if (!info) return;
  const frames = Math.ceil(wanted * info.sampleRate);
  if (info.frames && frames >= info.frames) return; // The whole file is what was asked for.
  if (!tryAt && info.frames) {
    // First attempt once the average number of bytes for this many seconds is here.
    tryAt = Math.ceil(1.03 * file.length * frames / info.frames);
    if (received < tryAt) return;
  }
  try {
    const pcm = decodeFlacPrefix(bytes, frames);
    posted = wanted;
    if (!detail) delete pcm.int;
    send({ type: 'prefix', pcm }, [...pcm.float, ...(pcm.int ?? [])].map((channel) => channel.buffer));
  } catch (error) {
    if (code(error) !== 'E_TRUNCATED') throw error;
    tryAt = received + RETRY_BYTES;
  }
}

async function decodeAll() {
  const audio = await decodeLibraryFlac(file.subarray(0, received), detail);
  send({ type: 'full', audio }, [...audio.float, ...(audio.int ?? [])].map((channel) => channel.buffer));
}

self.onmessage = async ({ data }: MessageEvent<ToFlacWorker>) => {
  if (closed) return;
  try {
    if (data.type === 'init') {
      file = new Uint8Array(data.byteLength);
      detail = data.detail;
    } else if (data.type === 'want') {
      if (data.seconds > wanted) { wanted = data.seconds; tryAt = 0; }
      decodePrefix();
    } else if (data.type === 'chunk') {
      append(data.bytes);
      if (received >= 4 && !tag(file, 0, 'fLaC')) { closed = true; send({ type: 'other' }); return; }
      decodePrefix();
    } else {
      closed = true;
      await decodeAll();
    }
  } catch (error) {
    closed = true;
    send({ type: 'error', code: code(error) });
  }
};
