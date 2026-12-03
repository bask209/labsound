import type { PickerProps } from './picker';

export function NativePicker({ label, options, value, onChange }: PickerProps) {
  return <label class="picker">
    <span>{label}</span>
    <select value={value} onChange={(event) => onChange(event.currentTarget.value)}>
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </label>;
}
