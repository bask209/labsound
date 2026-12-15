/**
 * Frequency Universe explorer scene (lazy chunk). One three.js landscape that is both the
 * 2D heatmap and the 3D terrain: "2D" is the same mesh flattened (height scale → 0) and seen
 * from straight above, so switching views morphs instead of cutting.
 *
 * World axes: x = time (−1 … 1), z = frequency (+0.7 low/front … −0.7 high/back),
 * y = level (0 … H at dbMax). Heights and colours come straight from the STFT (max-hold
 * decimation, src/components/spectro/landmarks.ts). Rendered with three.js on WebGL 2 (the same
 * stack as the spatial scenes), with context-loss reporting.
 */
import * as THREE from 'three';
import { colormap } from '../../lib/viz/plot2d';

export const W = 2, D = 1.4, H = 0.5;
export interface Pose { az: number; pol: number; dist: number; tx: number; ty: number; tz: number; morph: number }
export interface Region { t0: number; t1: number; u0: number; u1: number; /** Height of the box as a fraction of full scale (default 1). */ h?: number }
export interface Hit { u: number; s: number; level: number }

const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export function pose2d(aspect: number): Pose {
  const fov = (34 * Math.PI) / 180, half = Math.tan(fov / 2);
  const dist = Math.max((D / 2 + 0.3) / half, (W / 2 + 0.24) / (half * Math.max(0.3, aspect)));
  return { az: 0, pol: 0.0008, dist, tx: 0.04, ty: 0, tz: 0.1, morph: 0 };
}
/** Portrait stages need the camera further back to keep the whole landscape in view. */
export const narrowScale = (aspect: number) => (aspect < 0.9 ? 1.6 / Math.max(0.4, aspect) : 1); // includes the 1.3× view-offset crop below
export function pose3d(aspect: number): Pose {
  return { az: -0.62, pol: 1.02, dist: narrowScale(aspect) * 3.35, tx: 0, ty: 0.12, tz: 0, morph: 1 };
}

export interface ExplorerOpts {
  grid: Float32Array; nx: number; nz: number;
  reduce: boolean;
  onLost?: () => void;
  ink: string; accent: string; highlight: string;
}

export async function createExplorer(host: HTMLElement, o: ExplorerOpts) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2', { alpha: true, antialias: false });
  if (!context) throw new Error('WebGL 2 unavailable');
  let renderer: THREE.WebGLRenderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true }); }
  catch (error) { context.getExtension('WEBGL_lose_context')?.loseContext(); throw error; }
  const backend = 'WebGL 2';
  const lost = (ev: Event) => { ev.preventDefault(); alive = false; cancelAnimationFrame(raf); o.onLost?.(); };
  canvas.addEventListener('webglcontextlost', lost);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const size = () => ({ w: Math.max(1, host.clientWidth), h: Math.max(1, host.clientHeight) });
  renderer.setSize(size().w, size().h);
  canvas.setAttribute('aria-hidden', 'true');
  canvas.classList.add('sx__gl');
  host.prepend(canvas);

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(34, size().w / size().h, 0.01, 100);

  /* ---- terrain ---- */
  const { nx, nz, grid } = o;
  const geo = new THREE.PlaneGeometry(W, D, nx - 1, nz - 1);
  geo.rotateX(-Math.PI / 2); // rows now run from z = −D/2 (first) to +D/2 (last)
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const rgba = new Uint8ClampedArray(4);
  for (let iz = 0; iz < nz; iz++) {
    const row = (nz - 1 - iz) * nx; // iz = 0 (lowest frequency) is the front row (+z)
    for (let ix = 0; ix < nx; ix++) {
      const v = grid[iz * nx + ix], vi = row + ix;
      pos.setY(vi, v * H);
      colormap(v, rgba, 0);
      col[vi * 3] = (rgba[0] / 255) ** 2.2; col[vi * 3 + 1] = (rgba[1] / 255) ** 2.2; col[vi * 3 + 2] = (rgba[2] / 255) ** 2.2;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const terrain = new THREE.Mesh(geo, mat);
  scene.add(terrain);
  // Lighting chosen so an upward-facing (flat, 2D) surface shows the colour map unchanged,
  // while slopes in 3D get gentle shading that reveals the relief.
  // (Physically based units: an intensity of π reproduces the base colour.)
  scene.add(new THREE.AmbientLight(0xffffff, Math.PI * 0.56));
  const sun = new THREE.DirectionalLight(0xffffff, Math.PI * 0.48);
  sun.position.set(-0.3, 1, 0.35);
  scene.add(sun);

  /* ---- frame: floor outline + level axis ---- */
  const inkColor = new THREE.Color(o.ink);
  const frameMat = new THREE.LineBasicMaterial({ color: inkColor, transparent: true, opacity: 0.7 });
  const fx = W / 2, fz = D / 2;
  const frameGeo = new THREE.BufferGeometry().setFromPoints([
    [-fx, 0, fz], [fx, 0, fz], [fx, 0, fz], [fx, 0, -fz], [fx, 0, -fz], [-fx, 0, -fz], [-fx, 0, -fz], [-fx, 0, fz],
  ].map((p) => new THREE.Vector3(...(p as [number, number, number]))));
  scene.add(new THREE.LineSegments(frameGeo, frameMat));
  const levelGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-fx, 0, fz), new THREE.Vector3(-fx, H, fz),
    new THREE.Vector3(-fx, H, fz), new THREE.Vector3(-fx + 0.04, H, fz), new THREE.Vector3(-fx, H / 2, fz), new THREE.Vector3(-fx + 0.03, H / 2, fz)]);
  const levelMat = new THREE.LineBasicMaterial({ color: inkColor, transparent: true, opacity: 0 });
  const levelAxis = new THREE.LineSegments(levelGeo, levelMat);
  scene.add(levelAxis);

  /* ---- playhead: a lemon cross-section (the spectrum right now) + its outline + a floor line ---- */
  const accent = new THREE.Color(o.accent);
  const secPos = new Float32Array(nz * 2 * 3);
  const secIdx: number[] = [];
  for (let iz = 0; iz < nz; iz++) {
    const z = fz - (iz / (nz - 1)) * D;
    secPos[iz * 6 + 2] = z; secPos[iz * 6 + 5] = z;
    if (iz < nz - 1) { const a = iz * 2; secIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const secGeo = new THREE.BufferGeometry();
  secGeo.setAttribute('position', new THREE.BufferAttribute(secPos, 3));
  secGeo.setIndex(secIdx);
  const section = new THREE.Mesh(secGeo, new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
  const sliceGeo = new THREE.BufferGeometry();
  const slicePos = new Float32Array(nz * 3);
  for (let iz = 0; iz < nz; iz++) slicePos[iz * 3 + 2] = fz - (iz / (nz - 1)) * D;
  sliceGeo.setAttribute('position', new THREE.BufferAttribute(slicePos, 3));
  const slice = new THREE.Line(sliceGeo, new THREE.LineBasicMaterial({ color: accent }));
  const floorLine = new THREE.Mesh(new THREE.PlaneGeometry(0.012, D), new THREE.MeshBasicMaterial({ color: accent, side: THREE.DoubleSide, depthTest: false, transparent: true }));
  floorLine.rotation.x = -Math.PI / 2;
  floorLine.renderOrder = 5;
  const playhead = new THREE.Group();
  playhead.add(floorLine);
  playhead.visible = false;
  scene.add(playhead, section, slice);
  slice.visible = section.visible = false;

  /* ---- probe marker + highlight region ---- */
  const probe = new THREE.Mesh(new THREE.SphereGeometry(0.022, 16, 12), new THREE.MeshBasicMaterial({ color: accent, depthTest: false, transparent: true }));
  probe.renderOrder = 6;
  const stemGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const stem = new THREE.Line(stemGeo, new THREE.LineBasicMaterial({ color: accent, depthTest: false, transparent: true }));
  stem.renderOrder = 6;
  probe.visible = stem.visible = false;
  scene.add(probe, stem);
  const hiMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(o.highlight), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const hiBox = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), hiMat);
  const hiEdges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: new THREE.Color(o.highlight), transparent: true, opacity: 0 }));
  const hi = new THREE.Group(); hi.add(hiBox, hiEdges); hi.visible = false;
  scene.add(hi);

  /* ---- camera state & tweens ---- */
  const aspect = () => size().w / size().h;
  const cur: Pose = { ...pose3d(aspect()) };
  let tween: { from: Pose; to: Pose; t0: number; ms: number } | null = null;
  let drift: { rate: number } | null = null;
  let dirty = true, alive = true, raf = 0, visible = true, disposed = false;
  let heightNow = -1;
  let playSec = -1, playFrac = 0;
  const frameListeners = new Set<() => void>();

  function applyPose() {
    const p = cur;
    const sp = Math.sin(p.pol), cp = Math.cos(p.pol);
    camera.position.set(p.tx + p.dist * sp * Math.sin(p.az), p.ty + p.dist * cp, p.tz + p.dist * sp * Math.cos(p.az));
    camera.up.set(0, 1, 0);
    camera.lookAt(p.tx, p.ty, p.tz);
    const m = Math.max(0.0005, p.morph);
    if (m !== heightNow) {
      heightNow = m;
      terrain.scale.y = m;
      levelMat.opacity = 0.7 * Math.min(1, Math.max(0, (p.morph - 0.25) / 0.5));
      levelAxis.visible = levelMat.opacity > 0.01;
      updateSlice();
      if (region) placeHighlight(region);
      if (lastHit) placeProbe(lastHit);
    }
  }
  let region: Region | null = null;
  let lastHit: Hit | null = null;
  function placeHighlight(r: Region) {
    const x0 = -fx + r.t0 * W, x1 = -fx + r.t1 * W, z0 = fz - r.u0 * D, z1 = fz - r.u1 * D;
    const hgt = H * Math.min(1.08, (r.h ?? 1) + 0.06) * Math.max(0.02, cur.morph);
    hi.position.set((x0 + x1) / 2, hgt / 2, (z0 + z1) / 2);
    hi.scale.set(Math.max(0.01, Math.abs(x1 - x0)), hgt, Math.max(0.01, Math.abs(z1 - z0)));
  }
  function placeProbe(hit: Hit) {
    const x = -fx + hit.s * W, z = fz - hit.u * D, y = hit.level * H * Math.max(0.0005, cur.morph);
    probe.position.set(x, y, z);
    const sp = stemGeo.attributes.position as THREE.BufferAttribute;
    sp.setXYZ(0, x, 0, z); sp.setXYZ(1, x, y, z); sp.needsUpdate = true;
  }
  const sliceHeights = new Float32Array(nz);
  function updateSlice() {
    if (playSec < 0) { slice.visible = section.visible = false; playhead.visible = false; return; }
    const x = -fx + playFrac * W;
    playhead.visible = true;
    playhead.position.x = x;
    const ix = Math.max(0, Math.min(nx - 1, Math.round(playFrac * (nx - 1))));
    for (let iz = 0; iz < nz; iz++) sliceHeights[iz] = grid[iz * nx + ix];
    const k = H * Math.max(0.0005, cur.morph);
    for (let iz = 0; iz < nz; iz++) {
      const y = sliceHeights[iz] * k + 0.006;
      slicePos[iz * 3] = x; slicePos[iz * 3 + 1] = y;
      secPos[iz * 6] = x; secPos[iz * 6 + 1] = 0; secPos[iz * 6 + 3] = x; secPos[iz * 6 + 4] = y;
    }
    (sliceGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (secGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    sliceGeo.computeBoundingSphere(); secGeo.computeBoundingSphere();
    slice.visible = section.visible = cur.morph > 0.05;
  }

  function step(now: number) {
    if (tween) {
      const k = Math.min(1, (now - tween.t0) / tween.ms), e = easeInOut(k);
      for (const key of Object.keys(cur) as (keyof Pose)[]) cur[key] = lerp(tween.from[key], tween.to[key], e);
      if (k >= 1) tween = null;
      dirty = true;
    } else if (drift) {
      cur.az += drift.rate / 60; dirty = true;
    }
  }
  const loop = (now: number) => {
    if (!alive) return;
    raf = requestAnimationFrame(loop);
    if (!visible) return;
    step(now);
    if (!dirty) return;
    dirty = false;
    applyPose();
    renderer.render(scene, camera);
    for (const l of frameListeners) l();
  };
  applyPose();
  raf = requestAnimationFrame(loop);

  // On portrait stages the tour card sits at the bottom, so draw the landscape in the upper part.
  const frame = () => {
    const { w, h } = size();
    camera.aspect = w / h;
    if (w / h < 0.9) camera.setViewOffset(w, h * 1.3, 0, h * 0.3, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    return { w, h };
  };
  frame();
  const ro = new ResizeObserver(() => {
    const { w, h } = frame(); renderer.setSize(w, h);
    dirty = true;
  });
  ro.observe(host);
  const io = typeof IntersectionObserver !== 'undefined'
    ? new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) dirty = true; }) : null;
  io?.observe(host);

  /* ---- picking: march the ray through the height field ---- */
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const heightAt = (x: number, z: number) => {
    const u = (fz - z) / D, s = (x + fx) / W;
    if (u < 0 || u > 1 || s < 0 || s > 1) return -1;
    const gx = s * (nx - 1), gz = u * (nz - 1);
    const x0 = Math.floor(gx), z0 = Math.floor(gz), x1 = Math.min(nx - 1, x0 + 1), z1 = Math.min(nz - 1, z0 + 1);
    const ax = gx - x0, az = gz - z0;
    const v = (grid[z0 * nx + x0] * (1 - ax) + grid[z0 * nx + x1] * ax) * (1 - az) + (grid[z1 * nx + x0] * (1 - ax) + grid[z1 * nx + x1] * ax) * az;
    return v;
  };
  function pick(clientX: number, clientY: number): Hit | null {
    const r = canvas.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const { origin, direction } = ray.ray;
    const scaleY = H * Math.max(0.0005, cur.morph);
    const top = scaleY + 0.001;
    // Enter the slab y ∈ [0, top].
    let tA = 0, tB = 0;
    if (Math.abs(direction.y) < 1e-9) return null;
    const tTop = (top - origin.y) / direction.y, tBot = (0 - origin.y) / direction.y;
    tA = Math.max(0, Math.min(tTop, tBot)); tB = Math.max(tTop, tBot);
    if (tB <= 0) return null;
    const N = cur.morph < 0.02 ? 1 : 320;
    const p = new THREE.Vector3();
    let prev = tA;
    for (let i = 0; i <= N; i++) {
      const t = N === 1 ? tB : lerp(tA, tB, i / N);
      p.copy(origin).addScaledVector(direction, t);
      const h = heightAt(p.x, p.z);
      if (h >= 0 && p.y <= h * scaleY + 1e-4) {
        let lo = prev, hiT = t; // refine
        for (let k = 0; k < 12; k++) {
          const mid = (lo + hiT) / 2; p.copy(origin).addScaledVector(direction, mid);
          const hm = heightAt(p.x, p.z);
          if (hm >= 0 && p.y <= hm * scaleY) hiT = mid; else lo = mid;
        }
        p.copy(origin).addScaledVector(direction, hiT);
        const u = (fz - p.z) / D, s = (p.x + fx) / W;
        if (u < 0 || u > 1 || s < 0 || s > 1) return null;
        return { u, s, level: heightAt(p.x, p.z) };
      }
      prev = t;
    }
    return null;
  }

  const v3 = new THREE.Vector3();
  /** Screen position (CSS px inside host) of a data point: s = time 0…1, u = frequency 0…1, level 0…1. */
  function project(s: number, u: number, level: number): { x: number; y: number; ok: boolean } {
    v3.set(-fx + s * W, level * H * Math.max(0.0005, cur.morph), fz - u * D).project(camera);
    const { w, h } = size();
    return { x: (v3.x + 1) / 2 * w, y: (1 - v3.y) / 2 * h, ok: v3.z > -1 && v3.z < 1 };
  }

  return {
    backend,
    get pose(): Pose { return { ...cur }; },
    get aspect() { return aspect(); },
    project, pick,
    onFrame(cb: () => void) { frameListeners.add(cb); return () => frameListeners.delete(cb); },
    /** Animate to a pose (instantly when reduced motion is requested or ms = 0). */
    go(to: Partial<Pose>, ms = 1400) {
      const target = { ...cur, ...to };
      drift = null;
      if (o.reduce || ms <= 0) { Object.assign(cur, target); tween = null; dirty = true; return; }
      tween = { from: { ...cur }, to: target, t0: performance.now(), ms }; dirty = true;
    },
    busy() { return Boolean(tween); },
    setDrift(rate: number | null) { drift = rate && !o.reduce ? { rate } : null; },
    stop() { tween = null; drift = null; },
    orbit(dAz: number, dPol: number) {
      tween = null; drift = null;
      cur.az += dAz;
      cur.pol = Math.max(cur.morph < 0.5 ? 0.0008 : 0.12, Math.min(1.45, cur.pol + dPol));
      dirty = true;
    },
    zoom(factor: number) { tween = null; cur.dist = Math.max(1.2, Math.min(18, cur.dist * factor)); dirty = true; },
    setPlayhead(fraction: number | null) {
      playSec = fraction == null ? -1 : 1; playFrac = Math.max(0, Math.min(1, fraction ?? 0));
      updateSlice(); dirty = true;
    },
    setProbe(hit: Hit | null) {
      probe.visible = stem.visible = Boolean(hit);
      lastHit = hit;
      if (hit) placeProbe(hit);
      dirty = true;
    },
    /** Highlight a time × frequency region (fractions); null hides it. */
    setHighlight(r: Region | null) {
      region = r;
      if (!r) { hiMat.opacity = 0; (hiEdges.material as THREE.LineBasicMaterial).opacity = 0; hi.visible = false; dirty = true; return; }
      placeHighlight(r);
      hiMat.opacity = 0.16; (hiEdges.material as THREE.LineBasicMaterial).opacity = 0.95; hi.visible = true; dirty = true;
    },
    invalidate() { dirty = true; },
    dispose() {
      if (disposed) return;
      disposed = true;
      alive = false; cancelAnimationFrame(raf); ro.disconnect(); io?.disconnect(); frameListeners.clear();
      scene.traverse((obj) => {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose?.();
        const mm = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mm)) mm.forEach((x) => x.dispose()); else mm?.dispose?.();
      });
      canvas.removeEventListener('webglcontextlost', lost);
      renderer.dispose(); canvas.remove();
    },
  };
}
export type Explorer = Awaited<ReturnType<typeof createExplorer>>;
