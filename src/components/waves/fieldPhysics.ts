/** Pure physics of the Wave Room interference field (ideal two-point-source model, see InterferenceField). */
export const C_AIR = 343; // m/s at 20 °C
export const W = 8, H = 5; // metres shown
export const R0 = 0.15; // near-field clamp (m)
export const QUIET_DB = -15; // at least 15 dB below the nearer speaker alone (about 5.6x quieter): clearly audible, reachable by a slow drag
export type Pt = { x: number; y: number };

export function fieldAt(p: Pt, s1: Pt, s2: Pt, f: number, a: [number, number], ph: [number, number]): { re: number; im: number } {
  const k = (2 * Math.PI * f) / C_AIR;
  let re = 0, im = 0;
  for (const [s, A, P] of [[s1, a[0], ph[0]], [s2, a[1], ph[1]]] as const) {
    const r = Math.max(R0, Math.hypot(p.x - s.x, p.y - s.y));
    const th = P - k * r;
    re += (A * Math.cos(th)) / r; im += (A * Math.sin(th)) / r;
  }
  return { re, im };
}

/** Level at p in dB re one source at 1 m. */
export function levelAt(p: Pt, s1: Pt, s2: Pt, f: number, a: [number, number], ph: [number, number]): number {
  const c = fieldAt(p, s1, s2, f, a, ph);
  return 20 * Math.log10(Math.max(1e-6, Math.hypot(c.re, c.im)));
}

/** Level at p relative to the nearer speaker alone (negative = quieter). Same definition the room shows. */
export function dipAt(p: Pt, s1: Pt, s2: Pt, f: number, a: [number, number], ph: [number, number]): number {
  const r = Math.max(R0, Math.min(Math.hypot(p.x - s1.x, p.y - s1.y), Math.hypot(p.x - s2.x, p.y - s2.y)));
  return levelAt(p, s1, s2, f, a, ph) - 20 * Math.log10(1 / r);
}

const KEEP_OUT = 0.5; // metres kept clear around each speaker
const MARGIN = 0.1; // same limits as the drag handles

/**
 * Nearest reachable quiet point to `from`: coarse search over the stage away from the speakers, then a local
 * refinement of the nearest candidates. Returns null when no point reaches QUIET_DB.
 */
export function findQuietSpot(from: Pt, s1: Pt, s2: Pt, f: number, a: [number, number], ph: [number, number], width = W): { point: Pt; dip: number } | null {
  const dip = (p: Pt) => dipAt(p, s1, s2, f, a, ph);
  const free = (p: Pt) => Math.hypot(p.x - s1.x, p.y - s1.y) >= KEEP_OUT && Math.hypot(p.x - s2.x, p.y - s2.y) >= KEEP_OUT;
  const inside = (p: Pt) => p.x >= MARGIN && p.x <= width - MARGIN && p.y >= MARGIN && p.y <= H - MARGIN;
  const here = dip(from);
  if (here <= QUIET_DB && free(from)) return { point: from, dip: here };
  const step = 0.05;
  const cands: { p: Pt; d: number; dist: number }[] = [];
  for (let y = MARGIN; y <= H - MARGIN + 1e-9; y += step) {
    for (let x = MARGIN; x <= width - MARGIN + 1e-9; x += step) {
      const p = { x, y };
      if (!free(p)) continue;
      const d = dip(p);
      if (d <= QUIET_DB + 8) cands.push({ p, d, dist: Math.hypot(x - from.x, y - from.y) });
    }
  }
  cands.sort((u, v) => u.dist - v.dist);
  const seen: Pt[] = [];
  let tried = 0;
  for (const c of cands) {
    if (tried >= 80) break;
    if (seen.some((q) => Math.hypot(q.x - c.p.x, q.y - c.p.y) < 0.1)) continue;
    seen.push(c.p); tried++;
    let p = c.p, d = c.d, h = step;
    while (h > 0.002) {
      let moved = false;
      for (const [dx, dy] of [[h, 0], [-h, 0], [0, h], [0, -h], [h, h], [-h, -h], [h, -h], [-h, h]]) {
        const q = { x: p.x + dx, y: p.y + dy };
        if (!inside(q) || !free(q)) continue;
        const e = dip(q);
        if (e < d) { p = q; d = e; moved = true; }
      }
      if (!moved) h /= 2;
    }
    if (d <= QUIET_DB) return { point: p, dip: d };
  }
  return null;
}
