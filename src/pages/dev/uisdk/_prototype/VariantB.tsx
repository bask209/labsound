import { createParts } from '@ui-sdk/web';
import { h } from 'preact';
import { splitter } from './core-splitter';
import { Workspace } from './Workspace';
import type { Side } from './workspace';

createParts(splitter, { root: { tag: 'lab-splitter', display: 'block' } });

function WebSplitter({ side }: { side: Side }) {
  return h('lab-splitter', { side, class: 'splitter' });
}

export default function VariantB() {
  return <Workspace Splitter={WebSplitter} />;
}
