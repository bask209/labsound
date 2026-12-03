import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, LineBasicMaterial, LineSegments,
  Mesh, MeshBasicMaterial, SphereGeometry, Vector3,
} from 'three';
import type { DecodedAudio } from '../../contracts';
import type { SpatialModel } from '../spatial/types';
import type { RoomPositions } from '../spatial/useRoomLoop';
import { TRAIL_SIZE, readSample, trailStart, wrapFrame, type StereoSample } from './stereoTrail';

export function makeStereoScene(
  host: HTMLElement, audio: DecodedAudio, positions: RoomPositions, time: string, pickSample: (sample: StereoSample) => void,
): SpatialModel {
  const css = getComputedStyle(host);
  const color = new Color(css.getPropertyValue('--room').trim());
  const ink = new Color('#f4f1ff');
  const grid = color.clone().lerp(ink, 0.25).multiplyScalar(0.39);
  const group = new Group();
  const depth = 1.23, scale = 1.47, sides = 5, tubeRadius = 0.011;
  const count = Math.min(audio.frames, TRAIL_SIZE);
  const xyz = new Float32Array(count * sides * 3), rgb = new Float32Array(xyz.length);
  const center = Array.from({ length: count }, () => new Vector3());
  const ring = Array.from({ length: sides }, (_, i) => {
    const angle = i * 2 * Math.PI / sides;
    return [tubeRadius * Math.cos(angle), tubeRadius * Math.sin(angle)];
  });
  const indices: number[] = [];
  for (let i = 0; i < count; i++) {
    const age = i / Math.max(1, count - 1);
    const gradient = color.clone().multiplyScalar(0.42 + age * 0.6).lerp(ink, age ** 4 * 0.62);
    for (let side = 0; side < sides; side++) {
      const index = i * sides + side;
      gradient.toArray(rgb, index * 3);
      if (i) {
        const next = i * sides + (side + 1) % sides;
        indices.push(index - sides, index, next, index - sides, next, next - sides);
      }
    }
  }
  const position = new BufferAttribute(xyz, 3).setUsage(DynamicDrawUsage);
  const geometry = new BufferGeometry().setAttribute('position', position)
    .setAttribute('color', new BufferAttribute(rgb, 3)).setIndex(indices);
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }));
  mesh.frustumCulled = false;
  group.add(mesh);

  const axes: Vector3[] = [];
  const add = (a: [number, number, number], b: [number, number, number]) => axes.push(new Vector3(...a), new Vector3(...b));
  for (const z of [-depth, 0, depth]) {
    add([-1, 0, z], [1, 0, z]); add([0, -1, z], [0, 1, z]);
    add([-0.71, -0.71, z], [0.71, 0.71, z]); add([-0.71, 0.71, z], [0.71, -0.71, z]);
  }
  add([0, 0, -depth], [0, 0, depth]);
  group.add(new LineSegments(new BufferGeometry().setFromPoints(axes), new LineBasicMaterial({ color: grid })));
  const tip = new Mesh(new SphereGeometry(0.029, 12, 8), new MeshBasicMaterial({ color: ink }));
  const marker = new Mesh(new SphereGeometry(0.036, 12, 8), new MeshBasicMaterial({ color, depthTest: false }));
  marker.visible = false;
  marker.renderOrder = 2;
  group.add(tip, marker);

  let displayedStart = -1;
  let selectedFrame = -1;
  let displayedAudio: DecodedAudio | undefined;
  return {
    object: group, radius: 1.68,
    presets: [{ direction: [3.3, 2.5, 3.7] }, { direction: [0, 0, 1], up: [1, 1, 0] }, { direction: [0, 0, 1] }],
    labels: [{ at: [1.1, 0, -depth], text: 'L' }, { at: [0, 1.1, -depth], text: 'R' }, { at: [0.07, -0.23, depth], text: time }],
    subscribe: positions.subscribe,
    update() {
      const transport = positions.get();
      const clip = positions.getAudio() ?? audio;
      const start = trailStart(clip, transport);
      host.dataset.positionFrames = String(transport?.positionFrames ?? 0);
      if (transport) host.dataset.underruns = String(transport.underruns);
      if (start === displayedStart && clip === displayedAudio) return;
      displayedStart = start;
      displayedAudio = clip;
      marker.visible = false;
      for (let i = 0; i < count; i++) {
        const frame = wrapFrame(start + i, clip.frames);
        const x = clip.float[0][frame] * scale, y = clip.float[1][frame] * scale;
        const z = depth * (2 * i / Math.max(1, count - 1) - 1);
        center[i].set(x, y, z);
        for (let side = 0; side < sides; side++) {
          const j = (i * sides + side) * 3;
          xyz[j] = x + ring[side][0];
          xyz[j + 1] = y + ring[side][1];
          xyz[j + 2] = z;
        }
        if (frame === selectedFrame) { marker.position.copy(center[i]); marker.visible = true; }
      }
      tip.position.copy(center[count - 1]);
      position.needsUpdate = true;
    },
    pick(ray, camera) {
      if (!displayedAudio) return;
      let best = -1, nearest = (0.085 / camera.zoom) ** 2;
      for (let i = 0; i < count; i++) {
        const distance = ray.ray.distanceSqToPoint(center[i]);
        if (distance < nearest) { best = i; nearest = distance; }
      }
      if (best < 0) return;
      selectedFrame = wrapFrame(displayedStart + best, displayedAudio.frames);
      marker.position.copy(center[best]);
      marker.visible = true;
      pickSample(readSample(displayedAudio, selectedFrame));
    },
  };
}
