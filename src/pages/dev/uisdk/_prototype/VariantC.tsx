import { ReactPicker } from './ReactPicker';
import { createParts } from '@ui-sdk/react/primitive';
import type { ComponentChildren } from 'preact';
import { splitter } from './core-splitter';
import { spectrogramViewport } from './core-viewport';
import { Lab } from './Lab';
import type { Side } from './workspace';

const { Root: Splitter } = createParts(splitter, { root: 'div' });
const { Root: Viewport } = createParts(spectrogramViewport, { root: 'div' });

function ReactSplitter({ side }: { side: Side }) {
  return <Splitter side={side} className="splitter" />;
}

function ReactSurface({ children }: { children: ComponentChildren }) {
  return <Viewport className="plot-frame">{children}</Viewport>;
}

export default function VariantC() {
  return <Lab Pick={ReactPicker} Splitter={ReactSplitter} Surface={ReactSurface} />;
}
