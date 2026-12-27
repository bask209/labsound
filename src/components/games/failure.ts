export const CONNECTION = 'E_CONNECTION';

/** Browsers word a failed fetch or module load differently; none of these mean the audio itself is bad. */
const NETWORK = /failed to fetch|networkerror|network error|load failed|error loading|importing a module|body stream/i;

/** Error code for a round that could not be prepared, telling a lost connection from a real decode error. */
export function failureCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  const message = error instanceof Error ? error.message : '';
  const vague = typeof code !== 'string' || code === 'E_DECODE_FAILED';
  if (vague && (globalThis.navigator?.onLine === false || NETWORK.test(message) || /^(fetch \d+|manifest)$/.test(message))) return CONNECTION;
  return typeof code === 'string' ? code : 'E_DECODE_FAILED';
}
