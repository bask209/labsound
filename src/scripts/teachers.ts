/** The two print buttons of each lesson on the page for teachers. What each sheet shows is in the page's print styles. */
const root = document.documentElement;

/** Without a pressed button, the browser's own Print gives the teacher sheets of all lessons. */
function clear() {
  delete root.dataset.sheet;
  document.querySelector('[data-printing]')?.removeAttribute('data-printing');
}
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-print]')) {
  button.addEventListener('click', () => {
    clear();
    root.dataset.sheet = button.dataset.print;
    button.closest('.lesson')!.setAttribute('data-printing', '');
    window.print();
  });
}
// Some phones return from print() before they draw the page, so the choice stays until the visitor does something else.
addEventListener('pointerdown', clear);
addEventListener('keydown', clear);

// Browsers that cannot show closed answers through styles get them opened for the time of printing.
let opened: HTMLDetailsElement[] = [];
addEventListener('beforeprint', () => {
  opened = [...document.querySelectorAll<HTMLDetailsElement>('.answers details:not([open])')];
  for (const details of opened) details.open = true;
});
addEventListener('afterprint', () => { for (const details of opened) details.open = false; });
