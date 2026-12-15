/**
 * Keyboard map for a running perception experiment, scoped like the ABX trial shortcuts (Astra UX review #7):
 * ← / 1 answer "first", → / 2 answer "second", Space or R replay. Keys owned by anything else (open dialogs,
 * consumed events, editable fields, controls outside the experiment) are left alone, and Space never replaces the
 * native activation of a focused button or link.
 */
import { shortcutContext, type KeyLike, type ScopeLike } from '../../lib/ui/shortcuts';

export type PerceptionKeyAction = { kind: 'answer'; choice: 0 | 1 } | { kind: 'replay' };

export function perceptionShortcut(e: KeyLike, scope: ScopeLike | null, doc: Pick<Document, 'querySelector'> = document): PerceptionKeyAction | null {
  const ctx = shortcutContext(e, scope, doc);
  if (!ctx) return null;
  const k = e.key;
  if (k === 'ArrowLeft' || k === '1') return { kind: 'answer', choice: 0 };
  if (k === 'ArrowRight' || k === '2') return { kind: 'answer', choice: 1 };
  if (k === 'r' || k === 'R') return { kind: 'replay' };
  if (k === ' ' && !ctx.interactive) return { kind: 'replay' };
  return null;
}
