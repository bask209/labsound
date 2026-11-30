/**
 * 3D spectrogram landscape (lazy chunk). X = time, Z = frequency (log or linear),
 * Y = level in dB mapped linearly between dbMin..dbMax, colour = same viridis
 * scale as the 2D view. Heights come straight from the STFT (decimated by
 * max-hold per vertex cell). Uses three.js WebGPURenderer, which falls back to a
 * WebGL2 backend automatically; we report which backend is active. This is a
 * qualitative view; quantitative reading happens in the 2D view.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Spectrogram } from '../../contracts';
import { colormap, type ThemeColors } from '../../lib/viz/plot2d';

interface Opts { log: boolean; dbMin: number; dbMax: number; fMin: number; colors: ThemeColors }

export async function createSpectro3D(host: HTMLElement, spec: Spectrogram, o: Opts) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGPURenderer({ antialias: true, alpha: true });
  await renderer.init();
  const backend = (renderer.backend as any).isWebGPUBackend ? 'WebGPU' : 'WebGL 2 (fallback)';
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const w = () => host.clientWidth, h = () => host.clientHeight;
  renderer.setSize(w(), h());
  host.prepend(renderer.domElement);
  renderer.domElement.setAttribute('aria-hidden', 'true');

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, w() / h(), 0.01, 100);
  const HOME = new THREE.Vector3(-1.25, 1.15, 1.6);
  camera.position.copy(HOME);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.1, 0);
  controls.enableDamping = !reduce;
  controls.maxDistance = 6; controls.minDistance = 0.5;

  // Grid resolution (vertex count) bounded for low-end devices.
  const NX = Math.min(spec.frames, 360), NZ = 220;
  const geo = new THREE.PlaneGeometry(2, 1.4, NX - 1, NZ - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const rgba = new Uint8ClampedArray(4);
  const nyq = spec.sampleRate / 2;
  const span = o.dbMax - o.dbMin;
  const binAt = (z: number) => {
    const fr = z; // 0..1 low..high
    const hz = o.log ? Math.pow(10, Math.log10(o.fMin) + fr * (Math.log10(nyq) - Math.log10(o.fMin))) : fr * nyq;
    return Math.max(o.log ? 1 : 0, Math.min(spec.bins - 1, Math.round((hz / nyq) * (spec.bins - 1))));
  };
  for (let iz = 0; iz < NZ; iz++) {
    const b0 = binAt(iz / NZ), b1 = Math.max(b0, binAt((iz + 1) / NZ));
    for (let ix = 0; ix < NX; ix++) {
      const f0 = Math.floor((ix / NX) * spec.frames), f1 = Math.max(f0 + 1, Math.floor(((ix + 1) / NX) * spec.frames));
      let m = -Infinity;
      for (let f = f0; f < f1; f++) for (let b = b0; b <= b1; b++) m = Math.max(m, spec.db[f * spec.bins + b]);
      const tt = Math.max(0, Math.min(1, (m - o.dbMin) / span));
      // PlaneGeometry rows run from +z (top) to -z; we want low freq at front (+z)
      const vi = (NZ - 1 - iz) * NX + ix;
      pos.setY(vi, tt * 0.6);
      colormap(tt, rgba, 0);
      col[vi * 3] = (rgba[0] / 255) ** 2.2; col[vi * 3 + 1] = (rgba[1] / 255) ** 2.2; col[vi * 3 + 2] = (rgba[2] / 255) ** 2.2;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  scene.add(mesh);

  // Axes frame (time along x, frequency along z, level along y)
  const axisMat = new THREE.LineBasicMaterial({ color: new THREE.Color(o.colors.axis) });
  const pts = [[-1, 0, 0.7], [1, 0, 0.7], [-1, 0, 0.7], [-1, 0, -0.7], [-1, 0, 0.7], [-1, 0.6, 0.7]];
  const axisGeo = new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(...(p as [number, number, number]))));
  const axes = new THREE.LineSegments(axisGeo, axisMat);
  scene.add(axes);

  let raf = 0, alive = true;
  const loop = () => { if (!alive) return; controls.update(); renderer.render(scene, camera); raf = requestAnimationFrame(loop); };
  loop();
  const ro = new ResizeObserver(() => { camera.aspect = w() / h(); camera.updateProjectionMatrix(); renderer.setSize(w(), h()); });
  ro.observe(host);

  return {
    backend,
    reset() { camera.position.copy(HOME); controls.target.set(0, 0.1, 0); controls.update(); },
    dispose() {
      alive = false; cancelAnimationFrame(raf); ro.disconnect(); controls.dispose();
      geo.dispose(); mat.dispose(); axisGeo.dispose(); axisMat.dispose(); renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
