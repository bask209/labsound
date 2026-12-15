/** Keeps <html data-depth> in sync with the stored detail level on pages without a hydrated DepthSwitch. */
import { applyDepthToDocument, DEPTHS, type Depth } from '../lib/state/depth';

applyDepthToDocument();
window.addEventListener('labsound:depth', (e) => {
  const d = (e as CustomEvent<Depth>).detail;
  if (DEPTHS.includes(d)) applyDepthToDocument(d);
});
