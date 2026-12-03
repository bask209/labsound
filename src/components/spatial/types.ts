import type { Camera, Object3D, Raycaster, Vector3 } from 'three';

export type Point3 = readonly [number, number, number];
export interface ViewPreset {
  direction: Point3;
  up?: Point3;
}
export interface SpatialModel {
  object: Object3D;
  radius: number;
  presets: readonly [ViewPreset, ViewPreset, ViewPreset];
  labels?: { at: Point3; text: string }[];
  pick: (ray: Raycaster, camera: Camera) => void;
  subscribe?: (invalidate: () => void) => () => void;
  update?: () => void;
}

export function disposeModel(model: SpatialModel) {
  model.object.traverse((object) => {
    const item = object as Object3D & {
      geometry?: { dispose(): void };
      material?: { dispose(): void };
    };
    item.geometry?.dispose();
    item.material?.dispose();
  });
}

export type LinePoints = readonly Vector3[];
