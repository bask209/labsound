import type { Object3D, OrthographicCamera, Raycaster, Vector3 } from 'three';

export type Point3 = readonly [number, number, number];
export interface ViewPreset {
  direction: Point3;
  up?: Point3;
}
export interface SpatialLabel {
  at: Point3;
  text: string;
  edge: 'top' | 'bottom';
  wideOnly?: boolean;
}
export interface SpatialModel {
  object: Object3D;
  /** Samples of the visible data in world coordinates, excluding guides and labels. */
  fitPoints: Vector3[];
  presets: readonly [ViewPreset, ViewPreset, ViewPreset];
  labels?: SpatialLabel[];
  pick: (ray: Raycaster, camera: OrthographicCamera) => void;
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
