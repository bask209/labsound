import {
  BufferAttribute, BufferGeometry, Color, Group, Line, LineBasicMaterial, LineSegments,
  Mesh, MeshBasicMaterial, SphereGeometry, Vector3,
} from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import type { RoomPositions } from '../spatial/useRoomLoop';
import type { SpatialModel } from '../spatial/types';
import { harmonicAngle, mixTime, type Harmonic } from './helixMath';

export function makeHelix(
  host: HTMLElement, partials: Harmonic[], f0: number, selection: number | undefined,
  positions: RoomPositions, labels: { time: string; real: string; imaginary: string },
  picked: (n: number) => void,
): SpatialModel {
  const group = new Group();
  const style = getComputedStyle(host);
  const ink = new Color('#f4f1ff');
  const accent = new Color(style.getPropertyValue('--room').trim()).lerp(ink, 0.42);
  const grid = accent.clone().multiplyScalar(0.42);
  const amplitude = Math.max(1.35, ...partials.map((p) => p.amp));
  const depth = 1.48;
  const curves: Line[] = [];
  const vectors = new Float32Array((partials.length + 1) * 6);
  const vectorAttribute = new BufferAttribute(vectors, 3);
  const vectorGeometry = new BufferGeometry().setAttribute('position', vectorAttribute);
  const phasors = new LineSegments(vectorGeometry, new LineBasicMaterial({ color: accent.clone().lerp(ink, 0.25) }));
  phasors.frustumCulled = false;
  group.add(phasors);
  const bead = new Mesh(new SphereGeometry(0.03, 12, 8), new MeshBasicMaterial({ color: ink }));
  group.add(bead);
  const composite = Array.from({ length: 769 }, (_, i) => new Vector3(0, 0, depth * (i / 384 - 1)));
  const fitPoints = [...composite];
  for (const p of partials) {
    const curve = composite.map((sum, i) => {
      const angle = harmonicAngle(p, f0, i / (384 * f0));
      const x = p.amp / amplitude * Math.cos(angle), y = p.amp / amplitude * Math.sin(angle);
      sum.x += x;
      sum.y += y;
      return new Vector3(x, y, sum.z);
    });
    const material = new LineBasicMaterial({
      color: p.n === selection ? new Color(style.getPropertyValue('--lemon').trim()) : accent,
      transparent: true, opacity: p.n === selection ? 0.85 : 0.32,
    });
    const line = new Line(new BufferGeometry().setFromPoints(curve), material);
    line.userData.harmonic = p.n;
    curves.push(line);
    group.add(line);
    for (let i = 0; i < curve.length; i += 4) fitPoints.push(curve[i]);
  }
  const sum = new Line2(new LineGeometry().setFromPoints(composite),
    new LineMaterial({ color: ink, linewidth: 3.5, depthTest: false, depthWrite: false }));
  sum.renderOrder = 2;
  group.add(sum);

  const axes = [
    new Vector3(0, 0, -depth), new Vector3(0, 0, depth),
    new Vector3(-1, 0, -depth), new Vector3(1, 0, -depth),
    new Vector3(0, -1, -depth), new Vector3(0, 1.23, -depth),
  ];
  for (const z of [-depth, 0, depth]) {
    const points = Array.from({ length: 65 }, (_, i) => {
      const a = i * Math.PI / 32;
      return new Vector3(Math.cos(a), Math.sin(a), z);
    });
    group.add(new Line(new BufferGeometry().setFromPoints(points), new LineBasicMaterial({ color: grid })));
  }
  group.add(new LineSegments(new BufferGeometry().setFromPoints(axes), new LineBasicMaterial({ color: grid })));
  return {
    object: group, fitPoints,
    presets: [{ direction: [3, 2.15, 3.9] }, { direction: [-1, 0, 0] }, { direction: [0, 0, 1] }],
    labels: [{ at: [0, 0, depth], text: labels.time, edge: 'bottom' },
      { at: [1, 0, -depth], text: labels.real, edge: 'top' },
      { at: [0, 1.23, -depth], text: labels.imaginary, edge: 'top' }],
    subscribe: positions.subscribe,
    update() {
      const position = positions.get();
      const contextRate = position?.contextRate || 48000;
      const frame = position?.positionFrames ?? 0;
      const seconds = mixTime(frame, contextRate);
      const z = depth * ((seconds * f0) % 2 - 1);
      let x = 0, y = 0;
      partials.forEach((p, i) => {
        const angle = harmonicAngle(p, f0, seconds);
        const dx = p.amp / amplitude * Math.cos(angle), dy = p.amp / amplitude * Math.sin(angle);
        // Same phasors, chained tip-to-tail in the plane of the playback cursor.
        vectors.set([x, y, z, x + dx, y + dy, z], i * 6);
        x += dx;
        y += dy;
      });
      vectors.set([0, 0, z, x, y, z], partials.length * 6);
      vectorAttribute.needsUpdate = true;
      bead.position.set(x, y, z);
      host.dataset.positionFrames = String(frame);
      if (position) host.dataset.underruns = String(position.underruns);
    },
    pick(ray) {
      const hit = ray.intersectObjects(curves).sort((a, b) => (a.distanceToRay ?? 0) - (b.distanceToRay ?? 0))[0];
      if (hit) picked(hit.object.userData.harmonic as number);
    },
  };
}
