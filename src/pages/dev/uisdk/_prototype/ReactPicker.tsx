import { Select, SelectContent, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@ui-sdk/react/select';
import type { PickerProps } from './picker';

export function ReactPicker({ label, options, value, onChange }: PickerProps) {
  return <Select items={options} value={value} onValueChange={(next) => {
    if (next !== null) onChange(next);
  }}>
    <div class="picker">
      <SelectLabel>{label}</SelectLabel>
      <SelectTrigger><SelectValue /></SelectTrigger>
      <SelectContent className="picker-content">
        {options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
      </SelectContent>
    </div>
  </Select>;
}
