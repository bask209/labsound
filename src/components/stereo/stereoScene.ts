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
  const grid = new Color('#b5a8ce');
  const group = new Group();
  const depth = 1.23, scale = 1.47, sides = 5, tubeRadius = 0.011;
  const channelScale = scale * Math.SQRT1_2;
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
    const gradient = color.clone().multiplyScalar(0.45 + age * 0.55).lerp(ink, age ** 2 * 0.76);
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

  function placeSample(point: Vector3, clip: DecodedAudio, frame: number, i: number) {
    const left = clip.float[0][frame], right = clip.float[1][frame];
    return point.set((left - right) * channelScale, (left + right) * channelScale,
      depth * (2 * i / Math.max(1, count - 1) - 1));
  }

  const referenceStart = trailStart(audio);
  const fitPoints = center.map((_, i) => placeSample(new Vector3(), audio, referenceStart + i, i));
  const guide = Math.max(0.19, ...fitPoints.map(({ x, y }) => Math.max(Math.abs(x), Math.abs(y)) * Math.SQRT1_2));
  const axes = [new Vector3(-guide, -guide, 0), new Vector3(guide, guide, 0),
    new Vector3(guide, -guide, 0), new Vector3(-guide, guide, 0)];
  group.add(new LineSegments(new BufferGeometry().setFromPoints(axes),
    new LineBasicMaterial({ color: grid, transparent: true, opacity: 0.28, depthWrite: false })));
  const tip = new Mesh(new SphereGeometry(0.029, 12, 8), new MeshBasicMaterial({ color: ink }));
  const marker = new Mesh(new SphereGeometry(0.036, 12, 8), new MeshBasicMaterial({ color, depthTest: false }));
  marker.visible = false;
  marker.renderOrder = 2;
  group.add(tip, marker);

  let displayedStart = -1;
  let selectedFrame = -1;
  let displayedAudio: DecodedAudio | undefined;
  return {
    object: group, fitPoints,
    presets: [{ direction: [3.3, 2.5, 3.7] }, { direction: [0, 0, 1] }, { direction: [0, 0, 1], up: [-1, 1, 0] }],
    labels: [{ at: [guide, guide, 0], text: 'L', edge: 'top' },
      { at: [-guide, guide, 0], text: 'R', edge: 'top' }, { at: [0, 0, depth], text: time, edge: 'bottom' }],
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
        const { x, y, z } = placeSample(center[i], clip, frame, i);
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
    pick(ray) {
      if (!displayedAudio) return;
      let best = -1, nearest = ray.params.Line!.threshold ** 2;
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
