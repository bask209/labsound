import { describe, expect, it } from 'vitest';
import { translate } from '../../src/lib/i18n';

/** Astra 6.3 audit N15: rendering an error must never throw, whatever `.code` a native exception carries. */
describe('error messages', () => {
  it.each(['en', 'es'] as const)('%s maps native and unknown codes to real messages', (locale) => {
    const storage = translate(locale, 'errors.E_STORAGE');
    expect(translate(locale, 'errors.22')).toBe(storage);
    expect(translate(locale, 'errors.QuotaExceededError')).toBe(storage);
    expect(translate(locale, 'errors.20')).toBe(translate(locale, 'errors.E_CANCELLED'));
    for (const odd of ['999', 'undefined', 'E_NOT_A_CODE', '__proto__', 'constructor']) {
      expect(translate(locale, `errors.${odd}`)).toBe(translate(locale, 'errors.E_INTERNAL'));
    }
    expect(translate(locale, 'errors.E_TRUNCATED')).not.toBe(translate(locale, 'errors.E_INTERNAL'));
  });
});
