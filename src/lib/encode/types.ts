import type { Container, ErrorCode } from '../../contracts';

export type EncodeCodec = 'mp3' | 'vorbis' | 'opus' | 'aac' | 'flac';

export interface EncodeInput {
  channels: Float32Array[];
  sampleRate: number;
}

export interface EncodeSpec {
  codec: EncodeCodec;
  bitrateKbps?: number;
  vbrQuality?: number;
  mode?: 'cbr' | 'vbr' | '16-bit' | '24-bit';
}

export interface EncodeOptions {
  signal?: AbortSignal;
  /** Fraction of the input accepted, with 1 reserved for a finished file. */
  onProgress?: (fraction: number) => void;
}

export interface EncodedVariant {
  bytes: Uint8Array;
  mime: string;
  container: Container;
  encoder: {
    name: string;
    version: string;
    settings: Record<string, string | number>;
  };
  /** Native decoded frames (48 kHz for Opus). */
  expectedDelay?: number;
  padding?: number;
}

export interface CodecCapability {
  codec: EncodeCodec;
  supported: boolean;
  backend: 'wasm' | 'webcodecs' | 'typescript';
  reason?: 'worker-unavailable' | 'webcodecs-unavailable' | 'config-unsupported' | 'probe-failed';
}

export interface EncodeSession {
  push(channels: Float32Array[]): void | Promise<void>;
  finish(): EncodedVariant | Promise<EncodedVariant>;
}

export interface EncodeFormat {
  sampleRate: number;
  channels: number;
  frames: number;
}

export type WorkerRequest =
  | { kind: 'start'; format: EncodeFormat; spec: EncodeSpec }
  | { kind: 'chunk'; channels: Float32Array[] }
  | { kind: 'finish' }
  | { kind: 'probe' };

export type WorkerReply =
  | { kind: 'ready' }
  | { kind: 'done'; result: EncodedVariant }
  | { kind: 'error'; code: ErrorCode; params: Record<string, string | number> }
  | { kind: 'capabilities'; codecs: CodecCapability[] };
