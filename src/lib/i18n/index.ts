import type { Locale } from '../../contracts';
import en, { type Dict } from './en';
import es from './es';

export { LOCALES, DEFAULT_LOCALE, ROUTES, LIVE_ROUTES, pathFor, routeFromPath, alternatePath, EXHIBIT_ORDER, ROOM_KEY } from './routes';
export type { Dict };

const DICTS: Record<Locale, Dict> = { en, es };
export function dict(locale: Locale): Dict { return DICTS[locale]; }

type Plural = { zero?: string; one: string; other: string; few?: string; many?: string };
type Params = Record<string, string | number>;

/** Resolve a dotted key path in a dictionary; throws in dev on missing keys. */
export function lookup(d: unknown, key: string): string | Plural {
  let cur: unknown = d;
  for (const part of key.split('.')) {
    if (cur && typeof cur === 'object' && part in (cur as object)) cur = (cur as Record<string, unknown>)[part];
    else throw new Error(`i18n: missing key "${key}"`);
  }
  if (typeof cur === 'string') return cur;
  if (cur && typeof cur === 'object' && 'other' in (cur as object)) return cur as Plural;
  throw new Error(`i18n: key "${key}" is not a message`);
}

const pluralRules = new Map<Locale, Intl.PluralRules>();
function rules(locale: Locale) {
  let r = pluralRules.get(locale);
  if (!r) { r = new Intl.PluralRules(locale); pluralRules.set(locale, r); }
  return r;
}

export function fill(template: string, params: Params, locale: Locale): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = params[k];
    if (v === undefined) return `{${k}}`;
    return typeof v === 'number' ? formatNumber(v, locale) : v;
  });
}

/** Legacy numeric DOMException codes that reach `errors.${e.code}` from native storage and file APIs. */
const NATIVE_ERROR_CODES: Record<string, string> = {
  '22': 'E_STORAGE', // QuotaExceededError
  '18': 'E_STORAGE', // SecurityError (storage blocked)
  '11': 'E_STORAGE', // InvalidStateError (database closed)
  '8': 'E_DECODE_FAILED', // NotFoundError (file gone)
  '20': 'E_CANCELLED', // AbortError
};

/**
 * Error codes come from our own LabSoundError codes but also from native exceptions, whose `.code` can be a number
 * or a name we have no message for. Rendering an error must never throw (Astra 6.3 audit N15): unknown codes get a
 * mapped or generic message.
 */
export function errorKey(locale: Locale, code: unknown): string {
  const c = String(code ?? '');
  const errors = (DICTS[locale] as unknown as { errors: Record<string, unknown> }).errors;
  if (/^E_[A-Z0-9_]+$/.test(c) && Object.hasOwn(errors, c) && typeof errors[c] === 'string') return `errors.${c}`;
  if (c === 'QuotaExceededError' || c === 'SecurityError') return 'errors.E_STORAGE';
  if (c === 'AbortError') return 'errors.E_CANCELLED';
  return `errors.${Object.hasOwn(NATIVE_ERROR_CODES, c) ? NATIVE_ERROR_CODES[c] : 'E_INTERNAL'}`;
}

/** Translate. For plural messages pass params.count. */
export function translate(locale: Locale, key: string, params: Params = {}): string {
  if (key.startsWith('errors.')) key = errorKey(locale, key.slice('errors.'.length));
  const msg = lookup(DICTS[locale], key);
  if (typeof msg === 'string') return fill(msg, params, locale);
  const count = Number(params.count ?? 0);
  const cat = count === 0 && msg.zero ? 'zero' : rules(locale).select(count);
  const tpl = (msg as Record<string, string | undefined>)[cat] ?? msg.other;
  return fill(tpl, params, locale);
}

export function useT(locale: Locale) {
  return (key: string, params?: Params) => translate(locale, key, params);
}

/** Locale-aware number formatting for display only (exports stay canonical). */
export function formatNumber(v: number, locale: Locale, opts: Intl.NumberFormatOptions = {}): string {
  if (!Number.isFinite(v)) return v > 0 ? '∞' : v < 0 ? '−∞' : '—';
  if (Object.is(v, -0)) v = 0;
  const s = new Intl.NumberFormat(locale === 'es' ? 'es' : 'en', { maximumFractionDigits: 6, ...opts }).format(v);
  // a value that rounds to zero must not print as "−0"
  return /^-0([.,]0*)?$/.test(s) ? s.slice(1) : s.replace(/^-/, '−');
}

export function formatFixed(v: number, digits: number, locale: Locale): string {
  return formatNumber(v, locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** e.g. 48000 -> "48 kHz", 44100 -> "44.1 kHz" (localized decimal). */
export function formatRate(hz: number, locale: Locale): string {
  if (hz >= 1e6) return `${formatNumber(hz / 1e6, locale, { maximumFractionDigits: 4 })} MHz`;
  if (hz >= 1000) return `${formatNumber(hz / 1000, locale, { maximumFractionDigits: 3 })} kHz`;
  return `${formatNumber(hz, locale)} Hz`;
}

/** Bytes with binary prefixes (MiB). Bits are never abbreviated as bytes. */
export function formatBytes(bytes: number, locale: Locale): string {
  const units = ['B', 'KiB', 'MiB', 'GiB'];
  let v = bytes, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${formatNumber(v, locale, { maximumFractionDigits: i ? 1 : 0 })} ${units[i]}`;
}

/** `signed` adds '+' for positive gains/differences; magnitudes (ranges, crest factor) pass signed=false. */
export function formatDb(v: number | null, unit: 'dB' | 'dBFS' | 'dBTP' | 'LUFS' | 'LU', locale: Locale, digits = 1, signed = true): string {
  if (v === null || !Number.isFinite(v)) return '—';
  const sign = signed && v > 0 && (unit === 'dB' || unit === 'LU') ? '+' : '';
  return `${sign}${formatFixed(v, digits, locale)} ${unit}`;
}
