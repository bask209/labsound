/** Keep successful loads and allow the next caller to try a failed load again. */
export function retryableLoad<T>(load: () => Promise<T>, onFailure: () => void) {
  let pending: Promise<T> | undefined;
  return () => pending ??= load().catch((error) => {
    pending = undefined;
    onFailure();
    throw error;
  });
}
