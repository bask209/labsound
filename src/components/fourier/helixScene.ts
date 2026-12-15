import {
  BufferAttribute, BufferGeometry, Color, Group, Line, LineBasicMaterial, LineSegments,
  Points, PointsMaterial, Vector3,
} from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import type { SpatialModel } from '../spatial/types';
import type { RoomPositions } from '../spatial/useRoomLoop';
import type { FourierClock } from './clock';
import { angleAtPeriods, type Harmonic } from './helixMath';

export interface HelixState { partials: Harmonic[]; focus: number | undefined; selected: number | undefined }

const MAX_H = 24;
const K = 192;        // samples per harmonic helix
const KS = 384;       // samples of the sum helix
const SPAN = 2;       // periods of history along the time axis
const DEPTH = 1.6;    // half-length of the time axis (world units)
const WALL = 1.32;    // x of the wall that receives the waveform's shadow
const RING = 48;      // segments per orbit circle

/**
 * Animated 3D phasors. Time runs along z: the phasor chain turns in the "now" plane at the front
 * (z = +DEPTH), and each harmonic leaves a helix behind it. The bright helix is the sum; its shadow
 * on the side wall is the waveform you hear, and seen end-on the helices become the 2D circles.
 * Everything reads the shared clock, so it moves with the 2D view and pauses with it.
 */
export function makeHelix(
  host: HTMLElement, read: () => HelixState, clock: FourierClock, positions: RoomPositions,
  labels: { time: string; real: string; imaginary: string; wave: string },
  picked: (n: number) => void, changes: (fn: () => void) => () => void,
): SpatialModel {
  const group = new Group();
  const style = getComputedStyle(host);
  const ink = new Color('#f4f1ff');
  const room = new Color(style.getPropertyValue('--room').trim() || '#5B2EFF');
  const accent = room.clone().lerp(ink, 0.45);
  const grid = room.clone().lerp(ink, 0.3).multiplyScalar(0.5);
  const hot = new Color(style.getPropertyValue('--pink').trim() || '#FF3D8B');
  const lemon = new Color(style.getPropertyValue('--lemon').trim() || '#FFE14D');
  const sky = new Color(style.getPropertyValue('--mint').trim() || '#14E0B0');
  const tint = new Color();

  // Static guides: time axis, front and back rings, the waveform wall's frame.
  const guide = new LineBasicMaterial({ color: grid, transparent: true, opacity: 0.8 });
  const ringPts = (z: number, r = 1) => Array.from({ length: 65 }, (_, i) => new Vector3(r * Math.cos(i * Math.PI / 32), r * Math.sin(i * Math.PI / 32), z));
  for (const z of [-DEPTH, DEPTH]) group.add(new Line(new BufferGeometry().setFromPoints(ringPts(z)), guide));
  group.add(new LineSegments(new BufferGeometry().setFromPoints([
    new Vector3(0, 0, -DEPTH), new Vector3(0, 0, DEPTH + 0.25),
    new Vector3(-1.1, 0, DEPTH), new Vector3(1.1, 0, DEPTH), new Vector3(0, -1.1, DEPTH), new Vector3(0, 1.1, DEPTH),
    new Vector3(WALL, -1.1, -DEPTH), new Vector3(WALL, -1.1, DEPTH), new Vector3(WALL, 1.1, -DEPTH), new Vector3(WALL, 1.1, DEPTH),
    new Vector3(WALL, 0, -DEPTH), new Vector3(WALL, 0, DEPTH),
    new Vector3(WALL, -1.1, -DEPTH), new Vector3(WALL, 1.1, -DEPTH), new Vector3(WALL, -1.1, DEPTH), new Vector3(WALL, 1.1, DEPTH),
  ]), guide));

  // One helix per harmonic slot (fixed buffers; hidden slots draw nothing).
  const helices: Line[] = [];
  for (let i = 0; i < MAX_H; i++) {
    const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array((K + 1) * 3), 3));
    const line = new Line(geometry, new LineBasicMaterial({ color: accent, transparent: true, opacity: 0.38 }));
    line.frustumCulled = false;
    line.visible = false;
    helices.push(line);
    group.add(line);
  }

  // The sum: a thick line, plus its shadow on the wall.
  const sumPositions = new Float32Array((KS + 1) * 3);
  const sumGeometry = new LineGeometry();
  sumGeometry.setPositions(sumPositions);
  const sum = new Line2(sumGeometry, new LineMaterial({ color: ink, linewidth: 3.2, depthTest: false, depthWrite: false }));
  sum.frustumCulled = false;
  sum.renderOrder = 3;
  group.add(sum);
  const wallGeometry = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array((KS + 1) * 3), 3));
  const wall = new Line(wallGeometry, new LineBasicMaterial({ color: lemon, transparent: true, opacity: 0.9 }));
  wall.frustumCulled = false;
  group.add(wall);

  // The phasor chain in the "now" plane, its orbit circles, joints and the link to the wall.
  const armGeometry = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array((MAX_H + 1) * 6), 3));
  const arms = new LineSegments(armGeometry, new LineBasicMaterial({ color: ink }));
  arms.frustumCulled = false; arms.renderOrder = 4;
  const ringGeometry = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(MAX_H * RING * 6), 3));
  const rings = new LineSegments(ringGeometry, new LineBasicMaterial({ color: accent, transparent: true, opacity: 0.5 }));
  rings.frustumCulled = false;
  const focusRingGeometry = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(RING * 6), 3));
  const focusRing = new LineSegments(focusRingGeometry, new LineBasicMaterial({ color: hot }));
  focusRing.frustumCulled = false; focusRing.renderOrder = 5;
  const jointGeometry = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array((MAX_H + 2) * 3), 3));
  const joints = new Points(jointGeometry, new PointsMaterial({ color: ink, size: 4.5, sizeAttenuation: false, depthTest: false }));
  joints.frustumCulled = false; joints.renderOrder = 6;
  const linkGeometry = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(6), 3));
  const link = new LineSegments(linkGeometry, new LineBasicMaterial({ color: lemon, transparent: true, opacity: 0.7 }));
  link.frustumCulled = false;
  group.add(rings, focusRing, arms, joints, link);

  const fitPoints: Vector3[] = [];
  for (const z of [-DEPTH, 0, DEPTH]) for (let i = 0; i < 16; i++) fitPoints.push(new Vector3(Math.cos(i * Math.PI / 8), Math.sin(i * Math.PI / 8), z));
  fitPoints.push(new Vector3(WALL, 1.1, -DEPTH), new Vector3(WALL, -1.1, DEPTH), new Vector3(WALL, 1.1, DEPTH), new Vector3(WALL, -1.1, -DEPTH));

  const zAt = (tau: number) => DEPTH - (2 * DEPTH * tau) / SPAN;

  function update() {
    const { partials, focus, selected } = read();
    const t = clock.t;
    const total = partials.reduce((s, p) => s + p.amp, 0);
    const scale = 1 / Math.max(1.15, total);

    // Helices.
    helices.forEach((line, i) => {
      const p = partials[i];
      line.visible = Boolean(p);
      if (!p) return;
      const arr = (line.geometry.getAttribute('position') as BufferAttribute).array as Float32Array;
      const r = p.amp * scale;
      for (let k = 0; k <= K; k++) {
        const tau = (k / K) * SPAN, a = angleAtPeriods(p, t - tau);
        arr[k * 3] = r * Math.cos(a); arr[k * 3 + 1] = r * Math.sin(a); arr[k * 3 + 2] = zAt(tau);
      }
      line.geometry.getAttribute('position').needsUpdate = true;
      const material = line.material as LineBasicMaterial;
      const on = p.n === focus, sel = p.n === selected;
      // Low harmonics in the room's violet, high ones drifting toward mint, so neighbours stay distinguishable.
      tint.copy(accent).lerp(sky, Math.min(1, (p.n - 1) / 12) * 0.75);
      material.color.copy(on ? hot : sel ? lemon : tint);
      material.opacity = on || sel ? 0.95 : 0.5;
      line.renderOrder = on ? 2 : 1;
      line.userData.harmonic = p.n;
    });

    // Sum helix and its shadow on the wall.
    const wallArr = (wallGeometry.getAttribute('position') as BufferAttribute).array as Float32Array;
    for (let k = 0; k <= KS; k++) {
      const tau = (k / KS) * SPAN;
      let x = 0, y = 0;
      for (const p of partials) { const a = angleAtPeriods(p, t - tau); x += p.amp * Math.cos(a); y += p.amp * Math.sin(a); }
      sumPositions[k * 3] = x * scale; sumPositions[k * 3 + 1] = y * scale; sumPositions[k * 3 + 2] = zAt(tau);
      wallArr[k * 3] = WALL; wallArr[k * 3 + 1] = y * scale; wallArr[k * 3 + 2] = zAt(tau);
    }
    // LineGeometry stores segments as interleaved start/end pairs; refill in place (no per-frame allocation).
    const start = sumGeometry.getAttribute('instanceStart') as unknown as { data: { array: Float32Array; needsUpdate: boolean } };
    const seg = start.data.array;
    for (let k = 0; k < KS; k++) {
      seg.set(sumPositions.subarray(k * 3, k * 3 + 6), k * 6);
    }
    start.data.needsUpdate = true;
    wallGeometry.getAttribute('position').needsUpdate = true;

    // Phasor chain, orbit circles and joints at the front plane.
    const armArr = (armGeometry.getAttribute('position') as BufferAttribute).array as Float32Array;
    const ringArr = (ringGeometry.getAttribute('position') as BufferAttribute).array as Float32Array;
    const jointArr = (jointGeometry.getAttribute('position') as BufferAttribute).array as Float32Array;
    const focusArr = (focusRingGeometry.getAttribute('position') as BufferAttribute).array as Float32Array;
    let x = 0, y = 0;
    jointArr.set([0, 0, DEPTH], 0);
    let focusShown = false;
    partials.forEach((p, i) => {
      const a = angleAtPeriods(p, t), r = p.amp * scale;
      const nx = x + r * Math.cos(a), ny = y + r * Math.sin(a);
      armArr.set([x, y, DEPTH, nx, ny, DEPTH], i * 6);
      const target = p.n === focus ? focusArr : ringArr;
      const offset = p.n === focus ? 0 : i * RING * 6;
      for (let s = 0; s < RING; s++) {
        const a0 = (s / RING) * 2 * Math.PI, a1 = ((s + 1) / RING) * 2 * Math.PI;
        target.set([x + r * Math.cos(a0), y + r * Math.sin(a0), DEPTH, x + r * Math.cos(a1), y + r * Math.sin(a1), DEPTH], offset + s * 6);
      }
      if (p.n === focus) { focusShown = true; ringArr.fill(0, i * RING * 6, (i + 1) * RING * 6); }
      x = nx; y = ny;
      jointArr.set([x, y, DEPTH], (i + 1) * 3);
    });
    armGeometry.setDrawRange(0, partials.length * 2);
    ringGeometry.setDrawRange(0, partials.length * RING * 2);
    jointGeometry.setDrawRange(0, partials.length + 1);
    focusRing.visible = focusShown;
    (linkGeometry.getAttribute('position') as BufferAttribute).array.set([x, y, DEPTH, WALL, y, DEPTH]);
    for (const g of [armGeometry, ringGeometry, jointGeometry, focusRingGeometry, linkGeometry]) g.getAttribute('position').needsUpdate = true;

    const position = positions.get();
    if (position) {
      host.dataset.positionFrames = String(position.positionFrames);
      host.dataset.underruns = String(position.underruns);
    }
  }

  return {
    object: group, fitPoints,
    presets: [{ direction: [-3.2, 2.1, 3.6] }, { direction: [-1, 0, 0] }, { direction: [0, 0, 1] }],
    labels: [
      { at: [0, 0, -DEPTH], text: labels.time, edge: 'bottom' },
      { at: [1, 0, DEPTH], text: labels.real, edge: 'top' },
      { at: [0, 1, DEPTH], text: labels.imaginary, edge: 'top' },
      { at: [WALL, 1.1, 0], text: labels.wave, edge: 'top', wideOnly: true },
    ],
    subscribe(invalidate) {
      const offs = [clock.subscribe(invalidate), positions.subscribe(invalidate), changes(invalidate)];
      return () => { for (const off of offs) off(); };
    },
    update,
    pick(ray) {
      for (const line of helices) if (line.visible) line.geometry.computeBoundingSphere();
      const hit = ray.intersectObjects(helices.filter((l) => l.visible))
        .sort((a, b) => (a.distanceToRay ?? 0) - (b.distanceToRay ?? 0))[0];
      if (hit) picked(hit.object.userData.harmonic as number);
    },
  };
}
