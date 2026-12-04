import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Line, LineBasicMaterial, LineSegments,
  Mesh, MeshBasicMaterial, SphereGeometry, Vector3,
} from 'three';
import type { SpatialModel } from '../spatial/types';
import { DSD_AUDIBLE, DSD_HIGH, DSD_LOW, PSD_CEILING, PSD_FLOOR, type NoiseLandscapeData } from '../../lib/dsd/noiseLandscape';

const halfWidth = 1.55, height = 1.3, orderStep = 0.43;
const xAt = (frequency: number) => halfWidth * (2 * Math.log(frequency / DSD_LOW) / Math.log(DSD_HIGH / DSD_LOW) - 1);
const yAt = (row: number) => (row - 2) * orderStep;
const zAt = (value: number) => height * (value - PSD_FLOOR) / (PSD_CEILING - PSD_FLOOR) - height / 2;

export function makeNoiseScene(
  host: HTMLElement, data: NoiseLandscapeData, selected: readonly [number, number] | null,
  text: { order: string; level: string; audible: string },
  select: (value: [number, number]) => void,
): SpatialModel {
  const group = new Group();
  // The data uses (log frequency, order, PSD). Place PSD vertically in the Y-up renderer.
  group.rotation.x = -Math.PI / 2;
  const css = getComputedStyle(host);
  const accent = new Color(css.getPropertyValue('--room').trim()).lerp(new Color('#f4f1ff'), 0.32);
  const yellow = new Color(css.getPropertyValue('--lemon').trim());
  const grid = accent.clone().multiplyScalar(0.42);
  const count = data.frequency.length;
  const points: Vector3[] = [];
  const colors = new Float32Array(data.levels.length * count * 3);
  const indices: number[] = [];

  data.levels.forEach((line, order) => {
    const row = Array.from(line, (level, i) => new Vector3(xAt(data.frequency[i]), yAt(order), zAt(level)));
    row.forEach((point, i) => {
      const index = order * count + i;
      const fraction = (point.z + height / 2) / height;
      accent.clone().multiplyScalar(0.29 + 0.68 * fraction).lerp(yellow, 0.29 * fraction ** 2).toArray(colors, index * 3);
      if (order && i) indices.push(index, index - 1, index - count, index - 1, index - count - 1, index - count);
    });
    points.push(...row);
    group.add(new Line(new BufferGeometry().setFromPoints(row), new LineBasicMaterial({ color: accent })));
  });
  const geometry = new BufferGeometry().setFromPoints(points).setIndex(indices)
    .setAttribute('color', new BufferAttribute(colors, 3));
  const surface = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, polygonOffset: true,
    polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
  group.add(surface);

  const bottom = -height / 2 - 0.02, near = yAt(0) - 0.08, far = yAt(4) + 0.08;
  const edge = xAt(DSD_AUDIBLE);
  const landmarks = [DSD_LOW, 200, 2000, DSD_AUDIBLE, 200000, DSD_HIGH];
  const floor: Vector3[] = [];
  for (const frequency of landmarks) floor.push(new Vector3(xAt(frequency), near, bottom), new Vector3(xAt(frequency), far, bottom));
  for (const order of [near, ...data.levels.map((_, i) => yAt(i)), far]) {
    floor.push(new Vector3(-halfWidth, order, bottom), new Vector3(halfWidth, order, bottom));
  }
  floor.push(new Vector3(-halfWidth, far, bottom), new Vector3(-halfWidth, far, height / 2));
  group.add(new LineSegments(new BufferGeometry().setFromPoints(floor), new LineBasicMaterial({ color: grid })));
  const audible = new BufferGeometry().setFromPoints([
    new Vector3(-halfWidth, near, bottom - 0.015), new Vector3(edge, near, bottom - 0.015),
    new Vector3(-halfWidth, far, bottom - 0.015), new Vector3(edge, far, bottom - 0.015),
  ]).setIndex([0, 1, 2, 1, 3, 2]);
  group.add(new Mesh(audible, new MeshBasicMaterial({ color: yellow, side: DoubleSide, opacity: 0.16, transparent: true })));
  const marker = new Mesh(new SphereGeometry(0.035, 12, 8), new MeshBasicMaterial({ color: yellow, depthTest: false }));
  if (selected) marker.position.copy(points[selected[0] * count + selected[1]]);
  marker.visible = Boolean(selected);
  marker.renderOrder = 2;
  group.add(marker);
  return {
    object: group,
    fitPoints: [...points, ...floor].map((point) => new Vector3(point.x, point.z, -point.y)),
    presets: [{ direction: [2.7, 2, 4] }, { direction: [0, 0, 1] }, { direction: [0, 1, 0.001], up: [0, 0, -1] }],
    labels: [
      { at: [-halfWidth, bottom, -near], text: '20 Hz', edge: 'bottom' },
      { at: [edge, bottom, -near], text: '20 kHz', edge: 'bottom', wideOnly: true },
      { at: [halfWidth, bottom, -near], text: '1.41 MHz', edge: 'bottom' },
      { at: [-halfWidth, height / 2, -far], text: text.level, edge: 'top', wideOnly: true },
      { at: [halfWidth, bottom, -far], text: text.order, edge: 'top', wideOnly: true },
      { at: [(edge - halfWidth) / 2, bottom, -far], text: text.audible, edge: 'top' },
    ],
    pick(ray) {
      const hit = ray.intersectObject(surface)[0];
      if (!hit) return;
      const point = group.worldToLocal(hit.point);
      const order = Math.max(0, Math.min(4, Math.round(2 + point.y / orderStep)));
      let band = 0;
      while (band < count - 1 && point.x > (points[band].x + points[band + 1].x) / 2) band++;
      select([order, band]);
    },
  };
}
