import {
  MathUtils, OrthographicCamera, Raycaster, Scene, Spherical, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { disposeModel, type SpatialModel } from './types';

export function createSpatialRenderer(host: HTMLElement, onPreset: (index: number) => void, fallback: () => void) {
  const canvas = document.createElement('canvas');
  // Use the capped device pixel ratio for edge detail. Multisampling can crash CPU-only Chromium's WebGL process.
  const context = canvas.getContext('webgl2', { alpha: true, antialias: false });
  if (!context) throw new Error('WebGL 2 unavailable');
  const renderer = new WebGLRenderer({ canvas, context, alpha: true });
  canvas.setAttribute('aria-hidden', 'true');
  host.prepend(canvas);
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 100);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.minZoom = 0.65;
  controls.maxZoom = 3;
  controls.minPolarAngle = 0.001;
  controls.maxPolarAngle = Math.PI - 0.001;
  const ray = new Raycaster();
  const cursor = new Vector2();
  const projection = new Vector3();
  const offset = new Vector3();
  const angles = new Spherical();
  let frame = 0, visible = false, disposed = false, chosen = 0;
  let width = 0, height = 0, pixelRatio = 1;
  let down: { x: number; y: number } | undefined;
  let model: SpatialModel | undefined;
  let unsubscribe: (() => void) | undefined;
  let labels: { element: HTMLElement; point: Vector3 }[] = [];

  function render() {
    frame = 0;
    if (!model || document.hidden || !visible) return;
    model.update?.();
    renderer.render(scene, camera);
    for (const { element, point } of labels) {
      projection.copy(point).project(camera);
      element.hidden = Math.abs(projection.x) > 0.95 || Math.abs(projection.y) > 0.9;
      element.style.left = `${(projection.x + 1) * 50}%`;
      element.style.top = `${(1 - projection.y) * 50}%`;
    }
  }

  function invalidate() {
    if (!disposed && visible && !document.hidden && !frame) frame = requestAnimationFrame(render);
  }

  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    const aspect = w / h;
    const extent = (model?.radius ?? 1) * 1.16;
    const halfHeight = extent / Math.min(1, aspect);
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.updateProjectionMatrix();
    ray.params.Line!.threshold = extent * 0.035 / camera.zoom;
    const ratio = Math.min(devicePixelRatio || 1, 1.5);
    if (w !== width || h !== height || ratio !== pixelRatio) {
      width = w;
      height = h;
      pixelRatio = ratio;
      renderer.setDrawingBufferSize(w, h, ratio);
    }
    invalidate();
  }

  function preset(index: number) {
    if (!model) return;
    const view = model.presets[index];
    camera.up.set(...(view.up ?? [0, 1, 0]));
    camera.position.set(...view.direction).normalize().multiplyScalar(8);
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    camera.lookAt(controls.target);
    // OrbitControls constructs its orbit basis from camera.up at connection time.
    // Right/left and drag still orbit around world Y after a rolled front projection.
    controls.update();
    chosen = index;
    onPreset(index);
    invalidate();
  }

  function change() {
    ray.params.Line!.threshold = (model?.radius ?? 1) * 0.04 / camera.zoom;
    invalidate();
  }

  function key(event: KeyboardEvent) {
    if (event.target !== host) return;
    const { key } = event;
    if (key === '1' || key === '2' || key === '3' || key === 'Home') {
      preset(key === 'Home' ? 0 : Number(key) - 1);
    } else if (key === '+' || key === '=' || key === '-' || key === '_') {
      camera.zoom = MathUtils.clamp(camera.zoom * (key === '-' || key === '_' ? 1 / 1.15 : 1.15), controls.minZoom, controls.maxZoom);
      camera.updateProjectionMatrix();
      change();
    } else if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown') {
      angles.setFromVector3(offset.copy(camera.position).sub(controls.target));
      if (key === 'ArrowLeft') angles.theta -= 0.13;
      if (key === 'ArrowRight') angles.theta += 0.13;
      if (key === 'ArrowUp') angles.phi -= 0.13;
      if (key === 'ArrowDown') angles.phi += 0.13;
      angles.phi = MathUtils.clamp(angles.phi, controls.minPolarAngle, controls.maxPolarAngle);
      camera.position.copy(offset.setFromSpherical(angles).add(controls.target));
      controls.update();
      change();
    } else return;
    event.preventDefault();
  }

  function pointerDown(event: PointerEvent) {
    down = event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY } : undefined;
  }

  function pointerUp(event: PointerEvent) {
    const start = down;
    down = undefined;
    if (!start || !event.isPrimary || Math.hypot(start.x - event.clientX, start.y - event.clientY) > 5) return;
    const rect = canvas.getBoundingClientRect();
    cursor.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
    camera.updateMatrixWorld();
    ray.setFromCamera(cursor, camera);
    model?.pick(ray, camera);
    invalidate();
  }

  function contextLost(event: Event) {
    event.preventDefault();
    fallback();
  }

  function clearModel() {
    unsubscribe?.();
    unsubscribe = undefined;
    for (const { element } of labels) element.remove();
    labels = [];
    if (model) {
      scene.remove(model.object);
      disposeModel(model);
    }
  }

  const size = new ResizeObserver(resize);
  size.observe(host);
  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    invalidate();
  });
  intersection.observe(host);
  controls.addEventListener('change', change);
  document.addEventListener('visibilitychange', invalidate);
  host.addEventListener('keydown', key);
  canvas.addEventListener('pointerdown', pointerDown);
  canvas.addEventListener('pointerup', pointerUp);
  canvas.addEventListener('webglcontextlost', contextLost);
  return {
    setModel(next: SpatialModel) {
      const first = !model;
      clearModel();
      model = next;
      scene.add(next.object);
      labels = (next.labels ?? []).map(({ at, text }) => {
        const element = document.createElement('span');
        element.className = 'spatial__axis';
        element.textContent = text;
        element.setAttribute('aria-hidden', 'true');
        host.append(element);
        return { element, point: new Vector3(...at) };
      });
      unsubscribe = next.subscribe?.(invalidate);
      resize();
      if (first) preset(chosen);
      invalidate();
    },
    preset,
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      clearModel();
      size.disconnect();
      intersection.disconnect();
      controls.dispose();
      document.removeEventListener('visibilitychange', invalidate);
      host.removeEventListener('keydown', key);
      canvas.removeEventListener('pointerdown', pointerDown);
      canvas.removeEventListener('pointerup', pointerUp);
      canvas.removeEventListener('webglcontextlost', contextLost);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
