/**
 * Shared scoping for page-level keyboard shortcuts (ABX audit M10, Astra UX review #7). A key press belongs to
 * a shortcut only when nothing else owns it: not consumed already, no modifier chord or auto-repeat, no open
 * modal dialog, not typed into an editable control or slider, and not aimed at a control outside the scope.
 */
export const EDITABLE = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"], [role="combobox"], [role="spinbutton"]';
export const INTERACTIVE = 'button, a[href], summary, label, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="switch"], [role="slider"]';

export type KeyLike = Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'repeat' | 'defaultPrevented'> & { target: unknown };
type ElementLike = { closest(selector: string): ElementLike | null };
export type ScopeLike = { contains(node: any): boolean };

/**
 * Null when the key belongs to someone else. Otherwise `{ interactive }`: true when focus is on a control inside
 * the scope. Callers must leave Space to a focused control (`interactive`), so native activation is never stolen.
 */
export function shortcutContext(e: KeyLike, scope: ScopeLike | null, doc: Pick<Document, 'querySelector'> = document): { interactive: boolean } | null {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.repeat) return null;
  if (doc.querySelector('dialog[open], [aria-modal="true"]')) return null;
  const t = e.target as Partial<ElementLike> | null;
  const target = t && typeof t.closest === 'function' ? t as ElementLike : null;
  if (target?.closest(EDITABLE)) return null;
  const interactive = target?.closest(INTERACTIVE) ?? null;
  // Focus on a control outside the scope: its keys are its own.
  if (interactive && !(scope && scope.contains(interactive))) return null;
  return { interactive: !!interactive };
}
