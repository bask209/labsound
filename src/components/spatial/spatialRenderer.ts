import {
  Box3, MathUtils, OrthographicCamera, Raycaster, Scene, Sphere, Spherical, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { disposeModel, type SpatialLabel, type SpatialModel } from './types';

export function createSpatialRenderer(host: HTMLElement, onPreset: (index: number) => void, onContextChange: (lost: boolean) => void) {
  const canvas = document.createElement('canvas');
  // Use the capped device pixel ratio for edge detail. Multisampling can crash CPU-only Chromium's WebGL process.
  const context = canvas.getContext('webgl2', { alpha: true, antialias: false });
  if (!context) throw new Error('WebGL 2 unavailable');
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ canvas, context, alpha: true });
  } catch (error) {
    context.getExtension('WEBGL_lose_context')?.loseContext();
    throw error;
  }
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
  const sphere = new Sphere();
  const bounds = new Box3();
  const offset = new Vector3();
  const angles = new Spherical();
  let frame = 0, visible = false, disposed = false, lost = false, chosen = 0;
  let width = 0, height = 0, pixelRatio = 1;
  let down: { x: number; y: number } | undefined;
  let model: SpatialModel | undefined;
  let unsubscribe: (() => void) | undefined;
  let layoutDirty = true;
  let labels: { element: HTMLElement; leader: HTMLElement; point: Vector3; edge: SpatialLabel['edge']; wideOnly?: boolean }[] = [];

  function layoutLabels() {
    if (!model) return;
    let top = height, bottom = 0;
    for (const point of model.fitPoints) {
      const y = (1 - projection.copy(point).project(camera).y) * height / 2;
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    for (const edge of ['top', 'bottom'] as const) {
      const y = edge === 'top' ? top - 13 : bottom + 13;
      const row = labels.filter((label) => label.edge === edge).flatMap((label) => {
        const { element, leader, point, wideOnly } = label;
        element.hidden = leader.hidden = y < 9 || y > height - 9 || Boolean(wideOnly && width < 460);
        if (element.hidden) return [];
        projection.copy(point).project(camera);
        const anchorX = (projection.x + 1) * width / 2;
        const anchorY = (1 - projection.y) * height / 2;
        return [{ element, leader, anchorX, anchorY, half: element.offsetWidth / 2, x: anchorX }];
      }).sort((a, b) => a.x - b.x);
      const gap = 7;
      let left = gap;
      for (const item of row) {
        item.x = Math.max(item.x, left + item.half);
        left = item.x + item.half + gap;
      }
      let right = width - gap;
      for (const { element, leader, anchorX, anchorY, half, x } of row.reverse()) {
        const center = Math.min(x, right - half);
        right = center - half - gap;
        element.style.left = `${center}px`;
        element.style.top = `${y}px`;
        const lineY = y + (edge === 'top' ? 7 : -7);
        leader.style.left = `${center}px`;
        leader.style.top = `${lineY}px`;
        leader.style.width = `${Math.hypot(anchorX - center, anchorY - lineY)}px`;
        leader.style.transform = `rotate(${Math.atan2(anchorY - lineY, anchorX - center)}rad)`;
      }
    }
  }

  function render() {
    frame = 0;
    if (!model || lost || document.hidden || !visible) return;
    model.update?.();
    renderer.render(scene, camera);
    if (layoutDirty) {
      layoutLabels();
      layoutDirty = false;
    }
  }

  function invalidate() {
    if (!disposed && !lost && visible && !document.hidden && !frame) frame = requestAnimationFrame(render);
  }

  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    if (lost || !w || !h) return;
    const aspect = w / h;
    camera.updateMatrixWorld();
    bounds.makeEmpty();
    for (const point of model?.fitPoints ?? []) bounds.expandByPoint(projection.copy(point).applyMatrix4(camera.matrixWorldInverse));
    const centerX = model ? (bounds.min.x + bounds.max.x) / 2 : 0;
    const centerY = model ? (bounds.min.y + bounds.max.y) / 2 : 0;
    // Tighten the sphere's fit to its projected data so thin side and end views also fill the frame.
    const extent = model ? Math.max(bounds.max.x - bounds.min.x, (bounds.max.y - bounds.min.y) * aspect) : 2;
    const halfWidth = Math.max(sphere.radius * 0.2, extent) / (2 * 0.76);
    const halfHeight = halfWidth / aspect;
    camera.left = centerX - halfWidth;
    camera.right = centerX + halfWidth;
    camera.top = centerY + halfHeight;
    camera.bottom = centerY - halfHeight;
    camera.updateProjectionMatrix();
    const ratio = Math.min(devicePixelRatio || 1, 1.5);
    if (w !== width || h !== height || ratio !== pixelRatio) {
      width = w;
      height = h;
      pixelRatio = ratio;
      renderer.setDrawingBufferSize(w, h, ratio);
    }
    change();
  }

  function preset(index: number) {
    if (!model) return;
    const view = model.presets[index];
    camera.up.set(...(view.up ?? [0, 1, 0]));
    controls.target.copy(sphere.center);
    camera.position.set(...view.direction).setLength(Math.max(8, sphere.radius * 3)).add(controls.target);
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    camera.lookAt(controls.target);
    // OrbitControls constructs its orbit basis from camera.up at connection time.
    // Right/left and drag still orbit around world Y after a rolled front projection.
    controls.update();
    chosen = index;
    onPreset(index);
    resize();
  }

  function change() {
    ray.params.Line!.threshold = (camera.right - camera.left) * 7 / Math.max(1, width) / camera.zoom;
    layoutDirty = true;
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
    lost = true;
    cancelAnimationFrame(frame);
    frame = 0;
    onContextChange(true);
  }

  function contextRestored() {
    // Three has rebuilt its WebGL state before this listener runs.
    lost = false;
    width = 0;
    onContextChange(false);
    resize();
  }

  function clearModel() {
    unsubscribe?.();
    unsubscribe = undefined;
    for (const { element, leader } of labels) {
      element.remove();
      leader.remove();
    }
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
  canvas.addEventListener('webglcontextrestored', contextRestored);
  return {
    setModel(next: SpatialModel) {
      const first = !model;
      clearModel();
      model = next;
      sphere.setFromPoints(next.fitPoints);
      const previousTarget = offset.copy(controls.target);
      controls.target.copy(sphere.center);
      camera.position.add(controls.target).sub(previousTarget);
      camera.lookAt(controls.target);
      scene.add(next.object);
      labels = (next.labels ?? []).map(({ at, text, edge, wideOnly }) => {
        const element = document.createElement('span');
        const leader = document.createElement('span');
        leader.className = 'spatial__leader';
        leader.setAttribute('aria-hidden', 'true');
        element.className = 'spatial__axis';
        element.textContent = text;
        element.setAttribute('aria-hidden', 'true');
        host.append(leader, element);
        return { element, leader, edge, wideOnly, point: new Vector3(...at) };
      });
      unsubscribe = next.subscribe?.(invalidate);
      if (first) preset(chosen);
      else resize();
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
      canvas.removeEventListener('webglcontextrestored', contextRestored);
      renderer.dispose();
      if (!context.isContextLost()) context.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
    },
  };
}
