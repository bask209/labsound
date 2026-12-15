import { describe, expect, it } from 'vitest';
import { perceptionShortcut } from '../../src/components/perception/perception-keys';

/** Minimal element: `matches` lists the selectors it (or an ancestor) satisfies. */
const el = (matches: string[] = [], inside = true) => ({
  inside,
  closest(selector: string) { return selector.split(',').map((s) => s.trim()).some((s) => matches.includes(s)) ? this : null; },
});
const scope = { contains: (node: any) => !!node.inside };
const doc = (open = false) => ({ querySelector: () => (open ? ({} as Element) : null) }) as any;
const key = (k: string, target: unknown = el(), extra: Record<string, unknown> = {}) =>
  ({ key: k, altKey: false, ctrlKey: false, metaKey: false, repeat: false, defaultPrevented: false, target, ...extra });

describe('perception shortcuts (Astra UX review #7)', () => {
  it('maps arrows, 1/2, R and Space when focus is on the experiment or the page', () => {
    expect(perceptionShortcut(key('ArrowLeft'), scope, doc())).toEqual({ kind: 'answer', choice: 0 });
    expect(perceptionShortcut(key('1'), scope, doc())).toEqual({ kind: 'answer', choice: 0 });
    expect(perceptionShortcut(key('ArrowRight'), scope, doc())).toEqual({ kind: 'answer', choice: 1 });
    expect(perceptionShortcut(key('2'), scope, doc())).toEqual({ kind: 'answer', choice: 1 });
    expect(perceptionShortcut(key(' '), scope, doc())).toEqual({ kind: 'replay' });
    expect(perceptionShortcut(key('R'), scope, doc())).toEqual({ kind: 'replay' });
    expect(perceptionShortcut(key('q'), scope, doc())).toBeNull();
  });
  it('ignores consumed events, chords, auto-repeat and open dialogs', () => {
    expect(perceptionShortcut(key('1', el(), { defaultPrevented: true }), scope, doc())).toBeNull();
    expect(perceptionShortcut(key('1', el(), { ctrlKey: true }), scope, doc())).toBeNull();
    expect(perceptionShortcut(key(' ', el(), { repeat: true }), scope, doc())).toBeNull();
    expect(perceptionShortcut(key('1'), scope, doc(true))).toBeNull();
  });
  it('leaves fields and controls outside the experiment alone (e.g. Stop All, links)', () => {
    expect(perceptionShortcut(key('1', el(['input'])), scope, doc())).toBeNull();
    expect(perceptionShortcut(key(' ', el(['button'], false)), scope, doc())).toBeNull();
    expect(perceptionShortcut(key('ArrowLeft', el(['a[href]'], false)), scope, doc())).toBeNull();
  });
  it('never takes Space from a focused button inside the experiment, but still answers by arrow there', () => {
    expect(perceptionShortcut(key(' ', el(['button'])), scope, doc())).toBeNull();
    expect(perceptionShortcut(key('ArrowRight', el(['button'])), scope, doc())).toEqual({ kind: 'answer', choice: 1 });
  });
});
