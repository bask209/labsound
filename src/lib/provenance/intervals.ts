/** Sample up to seven four-second intervals, including the first and last. */
export function provenanceStarts(frames: number, rate: number): number[] {
  const size = 4 * rate;
  if (frames < size) return [];
  const count = Math.min(7, Math.floor(frames / size));
  if (count === 1) return [Math.floor((frames - size) / 2)];
  return Array.from({ length: count }, (_, i) => Math.floor(i * (frames - size) / (count - 1)));
}
