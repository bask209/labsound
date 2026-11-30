// Site shell behaviour: theme, mobile menu, global stop, language switch state hand-off.
import { onActiveChange, stopAll, activeCount } from '../lib/state/audio';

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
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menuBtn?.getAttribute('aria-expanded') === 'true') { setMenu(false); menuBtn.focus(); } });
nav?.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('a')) setMenu(false); });

/* Global stop */
const stopBtn = document.querySelector<HTMLButtonElement>('[data-stop-all]');
stopBtn?.addEventListener('click', () => stopAll());
onActiveChange((n) => { if (stopBtn) stopBtn.hidden = n === 0; });
if (stopBtn) stopBtn.hidden = activeCount() === 0;

/* Language switch: stop sound (never carry playback across a navigation) and
   let islands persist their state in sessionStorage (they listen to this event). */
document.querySelector('[data-lang-switch]')?.addEventListener('click', () => {
  window.dispatchEvent(new CustomEvent('labsound:persist'));
  try { localStorage.setItem('labsound.locale', document.querySelector<HTMLAnchorElement>('[data-lang-switch]')!.hreflang); } catch { /* ignore */ }
});
