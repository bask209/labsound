import { createParts } from '@ui-sdk/react/primitive';
import { splitter } from './core-splitter';
import { Workspace } from './Workspace';
import type { Side } from './workspace';

const { Root } = createParts(splitter, { root: 'div' });

function ReactSplitter({ side }: { side: Side }) {
  return <Root side={side} className="splitter" />;
}

export default function VariantC() {
  return <Workspace Splitter={ReactSplitter} />;
}
