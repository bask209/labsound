import { WebPicker } from './WebPicker';
import { createParts } from '@ui-sdk/web';
import { h, type ComponentChildren } from 'preact';
import { splitter } from './core-splitter';
import { spectrogramViewport } from './core-viewport';
import { Lab } from './Lab';
import type { Side } from './workspace';

createParts(splitter, { root: { tag: 'lab-splitter', display: 'block' } });
createParts(spectrogramViewport, { root: { tag: 'lab-viewport', display: 'block' } });

function WebSplitter({ side }: { side: Side }) {
  return h('lab-splitter', { side, class: 'splitter' });
}

function WebSurface({ children }: { children: ComponentChildren }) {
  return h('lab-viewport', { class: 'plot-frame' }, children);
}

export default function VariantB() {
  return <Lab Pick={WebPicker} Splitter={WebSplitter} Surface={WebSurface} />;
}
