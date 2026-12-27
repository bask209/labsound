/**
 * On-device adaptive hints (ux/engage). Loaded only on pages that render [data-engage] (see lib/engagement/routes.ts).
 *
 * Privacy: every signal lives in this module's memory for the current page view and is pruned to a 20-second window.
 * Nothing is sent, nothing about behaviour is stored; the only storage is the visitor's own on/off and debug choices
 * (lib/engagement/prefs.ts). No network APIs are used here.
 */
import { prune, extractFeatures, classify, type Signal, type EngageState, type Features } from '../lib/engagement/classifier';
import { decide, advance, emptyTally, type HintId, type Decision, type Tally } from '../lib/engagement/policy';
import { hintsEnabled, setHintsEnabled, debugEnabled, ENGAGE_EVENT } from '../lib/engagement/prefs';
import { activeCount } from '../lib/state/audio';

const TICK_MS = 1000;
const SCROLL_SAMPLE_MS = 100;
const MOVE_SAMPLE_MS = 1000;
/** A text hint leaves on its own after this long unless it has focus or the pointer is over it (not a dismissal). */
const HINT_LIFETIME_MS = 40_000;
const SPOT_MS = 2600;
const BECKON_MS = 12_000;
/** Below this height (small landscape phones, high zoom) a floating hint would hide too much of the page. */
const MIN_HINT_HEIGHT = 480;

interface Words {
  states: Record<EngageState, string>; reasons: Record<string, string>; hints: Record<HintId, string>;
  yes: string; no: string; none: string; seconds: string; speedUnit: string; turnedOff: string;
}

const root = document.querySelector<HTMLElement>('[data-engage]');
if (root) start(root);

function start(root: HTMLElement) {
  const words = JSON.parse(root.dataset.words ?? '{}') as Words;
  const dock = root.querySelector<HTMLElement>('[data-engage-dock]')!;
  const mainSel = root.dataset.main;
  const mainEl = () => (mainSel ? document.querySelector<HTMLElement>(mainSel) : null);
  const html = document.documentElement;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fill = (s: string, n: string | number) => s.replace('{n}', String(n));
  const now = () => performance.now();

  let enabled = hintsEnabled();
  let debug = debugEnabled();
  const sensing = () => enabled || debug;

  let sigs: Signal[] = [];
  let skim = 0;
  let tally: Tally = emptyTally();
  const startedAt = now();
  let lastTick = now();
  let textInView = false;
  let endSeen = false;
  let open: { id: HintId; el: HTMLElement; at: number } | null = null;
  let lastDecision: Decision = { hint: null, reason: 'waiting' };
  let lastFeatures: Features | null = null;
  let lastState: EngageState = 'browsing';

  const push = (s: Signal) => { if (sensing()) sigs.push(s); };

  /* ---- signals (all passive listeners; none of them change what the page does) ---- */
  let lastScroll = 0, scrollTimer = 0;
  const recordScroll = () => { lastScroll = now(); push({ t: lastScroll, k: 'scroll', y: window.scrollY }); };
  addEventListener('scroll', () => {
    if (now() - lastScroll >= SCROLL_SAMPLE_MS) recordScroll();
    clearTimeout(scrollTimer);
    scrollTimer = window.setTimeout(recordScroll, SCROLL_SAMPLE_MS); // trailing sample: the final resting position
  }, { passive: true });
  let lastMove = 0;
  addEventListener('pointermove', () => { const t = now(); if (t - lastMove >= MOVE_SAMPLE_MS) { lastMove = t; push({ t, k: 'move' }); } }, { passive: true });
  /** Hands-on input: only inside interactive islands or form controls of the page body, never our own hint UI or Settings. */
  const onInput = (e: Event) => {
    const el = e.target instanceof Element ? e.target : null;
    if (!el || root.contains(el) || el.closest('dialog, .site-header')) return;
    if (!el.closest('astro-island, input, select, textarea, canvas, [role="slider"]')) return;
    const main = mainEl();
    const inMain = !!main && main.contains(el);
    if (inMain && sensing()) tally = { ...tally, mainInputs: tally.mainInputs + 1 };
    push({ t: now(), k: 'input', main: inMain });
    if (inMain && open?.id === 'try') closeHint(false);
  };
  for (const type of ['pointerdown', 'keydown', 'input'] as const) document.addEventListener(type, onInput, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => push({ t: now(), k: 'vis', visible: !document.hidden }));

  /* ---- what is on screen: prose in the middle band of the viewport, and the end of the room ---- */
  const inBand = new Set<Element>();
  const proseIO = new IntersectionObserver((entries) => {
    for (const en of entries) en.isIntersecting ? inBand.add(en.target) : inBand.delete(en.target);
    textInView = inBand.size > 0;
  }, { rootMargin: '-35% 0px -35% 0px' });
  document.querySelectorAll('#main p, #main li, #main h2, #main h3').forEach((el) => {
    if (!el.closest('astro-island, nav, .engage') && (el.textContent ?? '').trim().length > 40) proseIO.observe(el);
  });
  const endIO = new IntersectionObserver((entries) => { if (entries.some((en) => en.isIntersecting)) endSeen = true; }, { threshold: 0.2 });
  document.querySelectorAll('.room-close, .nextroom').forEach((el) => endIO.observe(el));

  /* ---- quiet moments: never show anything over a dialog, the phone menu, a running test or while typing ---- */
  function quiet(): boolean {
    let modal = false;
    try { modal = document.querySelector('dialog:modal') !== null; } catch { modal = document.querySelector('dialog[open]') !== null; }
    const a = document.activeElement;
    const typing = !!a && a.matches('input:not([type="range"]):not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable="true"]');
    return innerHeight < MIN_HINT_HEIGHT || modal || typing || document.body.classList.contains('menu-open') || document.querySelector('[data-engage-quiet]') !== null;
  }

  /* ---- hints ---- */
  function showHint(id: HintId) {
    tally = { ...tally, shown: [...tally.shown, id] };
    if (id === 'next') { beckon(); return; }
    const tpl = root.querySelector<HTMLTemplateElement>(`template[data-engage-hint="${id}"]`);
    if (!tpl) return;
    const el = (tpl.content.firstElementChild as HTMLElement).cloneNode(true) as HTMLElement;
    el.querySelector('[data-engage-close]')?.addEventListener('click', () => closeHint(true));
    el.querySelector('[data-engage-off]')?.addEventListener('click', () => {
      setHintsEnabled(false);
    });
    if (id === 'try') el.querySelector('[data-engage-go]')?.addEventListener('click', () => { closeHint(false); spotlight(); });
    dock.replaceChildren(el);
    open = { id, el, at: now() };
    clearFocus();
    if (!open) return;
    if (!reduced()) el.classList.add('is-entering');
  }
  function closeHint(dismissed: boolean, keepText?: string) {
    if (!open) return;
    const hadFocus = open.el.contains(document.activeElement);
    if (dismissed) tally = { ...tally, dismissed: tally.dismissed + 1 };
    open = null;
    if (keepText) {
      const p = document.createElement('p');
      p.className = 'engage-note';
      p.textContent = keepText;
      dock.replaceChildren(p);
      window.setTimeout(() => { if (!open) dock.replaceChildren(); }, 5000);
    } else dock.replaceChildren();
    if (hadFocus) document.getElementById('main')?.focus({ preventScroll: true });
  }
  /** A hint never sits on top of the control that has keyboard focus: it leaves instead. */
  function clearFocus() {
    const a = document.activeElement;
    if (!open || !a || a === document.body || a.id === 'main' || root.contains(a)) return;
    const f = a.getBoundingClientRect(), h = open.el.getBoundingClientRect();
    if (f.right > h.left && f.left < h.right && f.bottom > h.top && f.top < h.bottom) closeHint(false);
  }
  document.addEventListener('focusin', () => requestAnimationFrame(clearFocus));
  addEventListener('scroll', clearFocus, { passive: true });
  addEventListener('resize', () => { if (innerHeight < MIN_HINT_HEIGHT) closeHint(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && open && !e.defaultPrevented && !document.querySelector('dialog[open]') && !document.body.classList.contains('menu-open')) closeHint(true);
  });
  function spotlight() {
    const main = mainEl();
    if (!main) return;
    // Ring the first card of the interactive (not the whole section) and bring it fully into view.
    const card = main.querySelector<HTMLElement>('astro-island > *:not(style):not(script)') ?? main;
    const fits = card.getBoundingClientRect().height < window.innerHeight * 0.75;
    card.scrollIntoView({ block: fits ? 'center' : 'start', behavior: reduced() ? 'auto' : 'smooth' });
    const target = card.querySelector<HTMLElement>('[role="slider"], canvas[tabindex], [tabindex="0"], button, input, select, [href]');
    target?.focus({ preventScroll: true });
    card.classList.add('engage-spot');
    window.setTimeout(() => card.classList.remove('engage-spot'), SPOT_MS);
  }
  function beckon() {
    const door = document.querySelector<HTMLElement>('.nextroom__door');
    if (!door) return;
    door.classList.add('engage-beckon');
    // The nudge plays when the door is actually on screen; the ring then rests and leaves after BECKON_MS.
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((en) => en.isIntersecting)) return;
      io.disconnect();
      door.classList.add('is-nudging');
      window.setTimeout(() => door.classList.remove('engage-beckon', 'is-nudging'), BECKON_MS);
    }, { threshold: 0.5 });
    io.observe(door);
  }

  /* ---- settings ---- */
  window.addEventListener(ENGAGE_EVENT, () => {
    const wasEnabled = enabled;
    enabled = hintsEnabled();
    debug = debugEnabled();
    if (wasEnabled && !enabled) {
      closeHint(false, open ? words.turnedOff : undefined);
      document.querySelector('.nextroom__door.engage-beckon')?.classList.remove('engage-beckon', 'is-nudging');
    }
    if (!sensing()) { sigs = []; skim = 0; }
    renderDebug();
    html.dataset.engage = enabled ? 'on' : 'off';
  });

  /* ---- the loop ---- */
  function tick() {
    const t = now();
    const dt = Math.min(t - lastTick, 5 * TICK_MS);
    lastTick = t;
    if (!sensing()) { html.dataset.engageState = 'off'; return; }
    sigs = prune(sigs, t);
    const f = extractFeatures(sigs, t, window.innerHeight, textInView, !document.hidden);
    const c = classify(f, skim, t - startedAt);
    skim = c.skim;
    tally = advance(tally, c.state, dt);
    if (endSeen && !tally.endReached) tally = { ...tally, endReached: true };
    lastFeatures = f;
    lastState = c.state;
    // A hint leaves when it has done its job or overstayed; leaving is never counted as a dismissal.
    if (open) {
      const held = open.el.matches(':hover') || open.el.contains(document.activeElement);
      if (!held && t - open.at > HINT_LIFETIME_MS) closeHint(false);
    }
    lastDecision = decide({
      enabled, audioPlaying: activeCount() > 0, quiet: quiet(), state: c.state, sinceInputMs: f.sinceInput, tally,
      hasMain: !!mainEl(), hasNextDoor: !!document.querySelector('.nextroom__door'),
      hasChallenge: !!root.querySelector('template[data-engage-hint="challenge"]'), open: !!open,
    });
    if (lastDecision.hint) showHint(lastDecision.hint);
    html.dataset.engageState = c.state;
    renderDebug();
  }

  /* ---- "show what the page senses" (owner/debug view; local only) ---- */
  let panel: HTMLElement | null = null;
  function renderDebug() {
    if (!debug) { panel?.remove(); panel = null; return; }
    if (!panel) {
      const tpl = root.querySelector<HTMLTemplateElement>('template[data-engage-debug]');
      if (!tpl) return;
      panel = (tpl.content.firstElementChild as HTMLElement).cloneNode(true) as HTMLElement;
      root.append(panel);
    }
    const f = lastFeatures;
    const secs = (ms: number) => (Number.isFinite(ms) ? fill(words.seconds, Math.round(ms / 1000)) : '—');
    const set = (k: string, v: string) => { const dd = panel!.querySelector(`[data-k="${k}"]`); if (dd && dd.textContent !== v) dd.textContent = v; };
    set('state', words.states[lastState]);
    panel.dataset.state = lastState;
    set('skim', skim.toFixed(2));
    set('speed', f ? fill(words.speedUnit, f.speed.toFixed(2)) : '—');
    set('reversals', f ? String(f.reversals) : '—');
    set('inputs', f ? String(f.inputs) : '—');
    set('sinceInput', f ? secs(f.sinceInput) : '—');
    set('textInView', f?.textInView ? words.yes : words.no);
    set('reading', secs(tally.readingMs));
    set('engaged', secs(tally.engagedMs));
    set('shown', tally.shown.length ? tally.shown.map((h) => words.hints[h]).join(', ') : words.none);
    set('reason', words.reasons[lastDecision.reason] ?? lastDecision.reason);
  }

  push({ t: now(), k: 'vis', visible: !document.hidden });
  if (window.scrollY > 0) recordScroll();
  html.dataset.engage = enabled ? 'on' : 'off';
  window.setInterval(tick, TICK_MS);
  renderDebug();
}
