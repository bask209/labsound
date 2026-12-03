import { NativePicker } from './NativePicker';
import { Lab } from './Lab';
import { NativeSplitter } from './NativeSplitter';
import { NativeSurface } from './NativeSurface';

export default function VariantD() {
  return <Lab Pick={NativePicker} Splitter={NativeSplitter} Surface={NativeSurface} />;
}
