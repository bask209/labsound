import { h } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import '@ui-sdk/web/select';
import type { Option, PickerProps } from './picker';

type SelectElement = HTMLElement & { items: Option[]; value: string | null };

export function WebPicker({ label, options, value, onChange }: PickerProps) {
  const select = useRef<SelectElement>(null);
  useLayoutEffect(() => {
    const el = select.current!;
    const change = (event: Event) => {
      const next = (event as CustomEvent<{ value: string | null }>).detail.value;
      if (next !== null) onChange(next);
    };
    el.addEventListener('valuechange', change);
    return () => el.removeEventListener('valuechange', change);
  }, [onChange]);
  useLayoutEffect(() => {
    select.current!.items = options;
    select.current!.value = value;
  }, [options, value]);
  return h('ui-select', { class: 'picker', ref: select },
    h('ui-select-label', null, label),
    h('ui-select-trigger', null, h('button', { type: 'button' }, h('ui-select-value', null))),
    h('ui-select-content', { class: 'picker-content' },
      options.map((option) => h('ui-select-item', { key: option.value, value: option.value }, option.label))));
}
