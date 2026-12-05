import { useEffect, useState } from 'preact/hooks';
import type { AdapterFailure } from './display';
import type { BackendEvidence, DisplayPreference } from './select';

const key = 'labsound.gpu-display';
const failureKey = 'labsound.gpu-adapter-failure';
const eventName = 'labsound:gpu-display';

function readPreference(): DisplayPreference {
  try { return localStorage.getItem(key) === 'cpu' ? 'cpu' : 'auto'; } catch { return 'auto'; }
}

let preference: DisplayPreference | undefined;
let failure: AdapterFailure | undefined;

export function setDisplayPreference(value: DisplayPreference): void {
  preference = value;
  try { localStorage.setItem(key, value); } catch { /* storage may be disabled */ }
  window.dispatchEvent(new Event(eventName));
}

export function useDisplayPreference(): DisplayPreference {
  const [value, setValue] = useState<DisplayPreference>('auto');
  useEffect(() => {
    const update = () => setValue(preference ??= readPreference());
    const storage = (event: StorageEvent) => {
      if (event.key !== key && event.key !== null) return;
      preference = readPreference();
      update();
    };
    update();
    window.addEventListener(eventName, update);
    window.addEventListener('storage', storage);
    return () => {
      window.removeEventListener(eventName, update);
      window.removeEventListener('storage', storage);
    };
  }, []);
  return value;
}

export function cachedAdapterFailure(): AdapterFailure | undefined {
  if (failure) return failure;
  try {
    const value = sessionStorage.getItem(failureKey);
    if (value === 'software' || value === 'unavailable' || value === 'limits') return failure = value;
  } catch { /* storage may be disabled */ }
}

export function rememberAdapterFailure({ reason }: BackendEvidence): void {
  if (reason !== 'software' && reason !== 'unavailable' && reason !== 'limits') return;
  failure = reason;
  try { sessionStorage.setItem(failureKey, reason); } catch { /* storage may be disabled */ }
}
