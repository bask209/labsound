// Site shell behaviour: theme, mobile menu, global stop, language switch state hand-off.
import { onActiveChange, stopAll, activeCount, DEFAULT_VOLUME_DB, MUTED_VOLUME_DB } from '../lib/state/audio';
import { hintsEnabled, setHintsEnabled, debugEnabled, setDebugEnabled } from '../lib/engagement/prefs';

const root = document.documentElement;

/* Theme: system -> light -> dark -> system */
const themeBtn = document.querySelector<HTMLButtonElement>('[data-theme-toggle]');
function currentTheme(): 'system' | 'light' | 'dark' {
  const t = root.dataset.theme;
  return t === 'light' || t === 'dark' ? t : 'system';
}
function labelTheme() {
  if (!themeBtn) return;
  const t = currentTheme();
  const label = themeBtn.dataset[`l${t[0].toUpperCase()}${t.slice(1)}` as 'lLight'] ?? t;
  themeBtn.setAttribute('aria-label', `${themeBtn.getAttribute('aria-label')?.split(':')[0]}: ${label}`);
  themeBtn.title = label;
}
themeBtn?.addEventListener('click', () => {
  const next = { system: 'light', light: 'dark', dark: 'system' }[currentTheme()] as 'system' | 'light' | 'dark';
  if (next === 'system') delete root.dataset.theme; else root.dataset.theme = next;
  try { if (next === 'system') localStorage.removeItem('labsound.theme'); else localStorage.setItem('labsound.theme', next); } catch { /* storage may be blocked */ }
  labelTheme();
  window.dispatchEvent(new CustomEvent('labsound:theme'));
});
labelTheme();

/* Mobile menu */
const menuBtn = document.querySelector<HTMLButtonElement>('[data-menu-toggle]');
const nav = document.getElementById('primary-nav');
function setMenu(open: boolean) {
  if (!menuBtn || !nav) return;
  menuBtn.setAttribute('aria-expanded', String(open));
  nav.classList.toggle('is-open', open);
  const label = menuBtn.querySelector('.menu-toggle__label');
  if (label) label.textContent = (open ? menuBtn.dataset.lClose : menuBtn.dataset.lOpen) ?? '';
  document.body.classList.toggle('menu-open', open);
}
menuBtn?.addEventListener('click', () => setMenu(menuBtn.getAttribute('aria-expanded') !== 'true'));
/* A native modal dialog (Settings) owns the keyboard while open: the menu's Escape and Tab handlers stand down. */
function modalOpen(): boolean {
  try { return document.querySelector('dialog:modal') !== null; } catch { return document.querySelector('dialog[open]') !== null; }
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modalOpen() && menuBtn?.getAttribute('aria-expanded') === 'true') { setMenu(false); menuBtn.focus(); } });
nav?.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('a')) setMenu(false); });
/* N22: the menu panel comes BEFORE the toggle in the DOM (it is the inline nav on desktop), so plain Tab from the
   open toggle would skip the menu and land in the page hidden behind it. While open, Tab moves toggle -> menu
   links -> back to toggle (Shift+Tab reverses), matching the visual order and keeping focus inside the overlay. */
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || e.defaultPrevented || !menuBtn || !nav || menuBtn.getAttribute('aria-expanded') !== 'true' || modalOpen()) return;
  const links = [...nav.querySelectorAll<HTMLAnchorElement>('a[href]')].filter((a) => a.getClientRects().length > 0);
  if (!links.length) return;
  const [first, last] = [links[0], links[links.length - 1]];
  const at = document.activeElement;
  const go = (el: HTMLElement) => { e.preventDefault(); el.focus(); };
  if (at === menuBtn) go(e.shiftKey ? last : first);
  else if (!e.shiftKey && at === last) go(menuBtn);
  else if (e.shiftKey && at === first) go(menuBtn);
  else if (!nav.contains(at)) go(first);
});
// Growing the window past the menu breakpoint (shell.css, 1080 px) shows the inline nav: never leave the page scroll-locked.
matchMedia('(min-width: 1200px)').addEventListener('change', (e) => { if (e.matches) setMenu(false); });

/* Global stop */
const stopBtn = document.querySelector<HTMLButtonElement>('[data-stop-all]');
if (stopBtn) {
  const updateStop = (count: number) => stopBtn.toggleAttribute('data-playing', count > 0);
  stopBtn.addEventListener('click', stopAll);
  onActiveChange(updateStop);
  updateStop(activeCount());
}

/* Language switch: stop sound (never carry playback across a navigation) and
   let islands persist their state in sessionStorage (they listen to this event). */
document.querySelector('[data-lang-switch]')?.addEventListener('click', () => {
  window.dispatchEvent(new CustomEvent('labsound:persist'));
  try { localStorage.setItem('labsound.locale', document.querySelector<HTMLAnchorElement>('[data-lang-switch]')!.hreflang); } catch { /* ignore */ }
});

/* Header sound level and the Settings slider share the same preference. */
const soundLevel = document.querySelector<HTMLElement>('[data-sound-level]');
const soundToggle = soundLevel?.querySelector<HTMLButtonElement>('.sound-level__toggle');
const soundPanel = soundLevel?.querySelector<HTMLElement>('.sound-level__panel');
const soundRange = soundPanel?.querySelector<HTMLInputElement>('input');
const soundReadout = soundPanel?.querySelector<HTMLOutputElement>('[data-sound-readout]');
const mute = soundPanel?.querySelector<HTMLButtonElement>('[data-sound-mute]');

let volume = DEFAULT_VOLUME_DB;
try {
  const stored = Number(localStorage.getItem('labsound.volumeDb') ?? DEFAULT_VOLUME_DB);
  if (Number.isFinite(stored)) volume = stored;
} catch { /* storage unavailable */ }
let unmutedVolume = volume === MUTED_VOLUME_DB ? DEFAULT_VOLUME_DB : volume;
const volumeLabel = (db: number) => `${db < 0 ? '−' : ''}${Math.abs(db)} dB`;

function syncSoundLevel() {
  const isMuted = volume === MUTED_VOLUME_DB;
  const label = isMuted ? (mute?.dataset.mutedCopy ?? '') : volumeLabel(volume);
  soundLevel?.toggleAttribute('data-muted', isMuted);
  mute?.setAttribute('aria-pressed', String(isMuted));
  if (soundRange) {
    soundRange.value = String(unmutedVolume);
    soundRange.setAttribute('aria-valuetext', label);
  }
  if (soundReadout) soundReadout.value = label;
}

function changeVolume(db: number) {
  if (db === volume) return;
  try { localStorage.setItem('labsound.volumeDb', String(db)); } catch { /* storage unavailable */ }
  window.dispatchEvent(new CustomEvent('labsound:volume', { detail: db }));
}

window.addEventListener('labsound:volume', (event) => {
  const db = (event as CustomEvent<number>).detail;
  if (!Number.isFinite(db)) return;
  volume = db;
  if (volume !== MUTED_VOLUME_DB) unmutedVolume = volume;
  syncSoundLevel();
  if (dlg?.open) syncSettings();
});
soundRange?.addEventListener('input', () => changeVolume(soundRange.valueAsNumber));
mute?.addEventListener('click', () => changeVolume(volume === MUTED_VOLUME_DB ? unmutedVolume : MUTED_VOLUME_DB));
soundPanel?.addEventListener('beforetoggle', (event) => {
  if ((event as ToggleEvent).newState === 'open') setMenu(false);
});
soundPanel?.addEventListener('toggle', () => {
  soundToggle?.setAttribute('aria-expanded', String(soundPanel.matches(':popover-open')));
});
soundPanel?.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopPropagation();
  soundPanel.hidePopover();
  soundToggle?.focus();
});
syncSoundLevel();

/* Settings dialog */
const dlg = document.querySelector<HTMLDialogElement>('[data-settings]');
// Close the mobile menu first: its overlay and Tab handler must not compete with the modal for focus (review #8).
document.querySelector('[data-settings-open]')?.addEventListener('click', () => { setMenu(false); syncSettings(); dlg?.showModal(); });
function syncSettings() {
  const theme = currentTheme();
  dlg?.querySelectorAll<HTMLButtonElement>('[data-settings-theme] button').forEach((b) => b.setAttribute('aria-pressed', String(b.value === theme)));
  let depth = 'explore'; try { depth = localStorage.getItem('labsound.depth') || 'explore'; } catch { /* ignore */ }
  dlg?.querySelectorAll<HTMLButtonElement>('[data-settings-depth] button').forEach((b) => b.setAttribute('aria-pressed', String(b.value === depth)));
  const r = dlg?.querySelector<HTMLInputElement>('[data-settings-vol]'), o = dlg?.querySelector('[data-settings-vol-out]');
  if (r) r.value = String(unmutedVolume);
  if (o) o.textContent = volume === MUTED_VOLUME_DB ? (mute?.dataset.mutedCopy ?? '') : volumeLabel(volume);
  // ux/engage: adaptive hints on/off and the "show what the page senses" panel
  const hints = hintsEnabled() ? 'on' : 'off';
  dlg?.querySelectorAll<HTMLButtonElement>('[data-settings-engage] button').forEach((b) => b.setAttribute('aria-pressed', String(b.value === hints)));
  const dbg = dlg?.querySelector<HTMLInputElement>('[data-settings-engage-debug]');
  if (dbg) dbg.checked = debugEnabled();
}
dlg?.querySelectorAll<HTMLButtonElement>('[data-settings-theme] button').forEach((b) => b.addEventListener('click', () => {
  if (b.value === 'system') delete root.dataset.theme; else root.dataset.theme = b.value;
  try { if (b.value === 'system') localStorage.removeItem('labsound.theme'); else localStorage.setItem('labsound.theme', b.value); } catch { /* ignore */ }
  labelTheme(); window.dispatchEvent(new CustomEvent('labsound:theme')); syncSettings();
}));
dlg?.querySelectorAll<HTMLButtonElement>('[data-settings-depth] button').forEach((b) => b.addEventListener('click', () => {
  try { localStorage.setItem('labsound.depth', b.value); } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent('labsound:depth', { detail: b.value })); syncSettings();
}));
dlg?.querySelector<HTMLInputElement>('[data-settings-vol]')?.addEventListener('input', (e) => {
  changeVolume((e.target as HTMLInputElement).valueAsNumber);
});
dlg?.querySelectorAll('[data-lang-switch-alt]').forEach((a) => a.addEventListener('click', () => window.dispatchEvent(new CustomEvent('labsound:persist'))));

/* ux/engage: adaptive hints setting; the on-device sensing script loads only on pages that offer hints. */
dlg?.querySelectorAll<HTMLButtonElement>('[data-settings-engage] button').forEach((b) => b.addEventListener('click', () => { setHintsEnabled(b.value === 'on'); syncSettings(); }));
dlg?.querySelector<HTMLInputElement>('[data-settings-engage-debug]')?.addEventListener('change', (e) => setDebugEnabled((e.target as HTMLInputElement).checked));
if (document.querySelector('[data-engage]')) void import('./engage');
