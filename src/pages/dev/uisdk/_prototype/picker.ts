import type { ComponentType } from 'preact';

export type Option = { value: string; label: string };
export type PickerProps = {
  label: string;
  options: Option[];
  value: string;
  onChange(value: string): void;
};
export type Picker = ComponentType<PickerProps>;

export const devices = [
  { value: 'default', label: 'System default' },
  { value: 'usb', label: 'USB headphones' },
  { value: 'studio', label: 'Studio monitors' },
];
