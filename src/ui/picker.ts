import type { Riddim } from '../audio/riddims.ts';
import type { Recent } from '../project/recent.ts';
import { button, el } from './controls.ts';

/** The drop-down behind the project name: ready-made riddims on the left, the user's own projects on the right. */
export function riddimPicker(riddims: readonly Riddim[], load: (r: Riddim) => void, own: { list(): Promise<Recent[]>; open(r: Recent): void; forget(r: Recent): Promise<void> }) {
  const toggle = button('', '', 'proj'), menu = el('div', 'picker'), label = toggle.firstElementChild!;
  toggle.append(el('i', 'caret')); toggle.setAttribute('aria-haspopup', 'menu'); toggle.setAttribute('aria-expanded', 'false');
  menu.popover = 'auto'; menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', 'Riddims and projects'); document.body.append(menu);
  let current = '';
  const item = (name: string, note: string, on: boolean, f: () => void) => {
    const b = el('button', 'pick'); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.append(el('b', '', name), el('span', '', note)); b.classList.toggle('on', on);
    b.addEventListener('click', () => { menu.hidePopover(); f(); }); return b;
  };
  const fill = async () => {
    const saved = await own.list();
    const left = el('div'), right = el('div'); menu.replaceChildren(left, right);
    left.append(el('h3', '', 'Riddims to play with'), ...riddims.map((r) => item(r.name, `${r.style} · ${r.bpm} BPM`, r.name === current, () => load(r)))); right.append(el('h3', '', 'Your saved projects'));
    if (!saved.length) right.append(el('p', '', 'Projects you save or open appear here.'));
    for (const s of saved) {
      const r = el('div', 'own'), x = el('button', 'drop01', '×'); x.type = 'button'; x.setAttribute('aria-label', `Take ${s.name} off this list`); x.title = 'Take off this list. The file itself is not deleted';
      x.addEventListener('click', () => void own.forget(s).then(fill));
      r.append(item(s.name, new Date(s.when).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }), s.name === current, () => own.open(s)), x); right.append(r);
    }
  };
  toggle.addEventListener('click', async () => {
    if (menu.matches(':popover-open')) { menu.hidePopover(); return; }
    await fill();
    const r = toggle.getBoundingClientRect(); menu.style.top = `${r.bottom + 4}px`; menu.style.left = `${Math.max(8, Math.min(innerWidth - 628, r.right - 620))}px`; menu.style.maxHeight = `${innerHeight - r.bottom - 16}px`;
    menu.showPopover(); (menu.querySelector<HTMLElement>('.on') ?? menu.querySelector<HTMLElement>('.pick'))?.focus();
  });
  // Closing on an outside click happens on pointerdown, before the button's own click would open it again
  let shut = 0;
  menu.addEventListener('toggle', (e) => { const on = (e as ToggleEvent).newState === 'open'; toggle.setAttribute('aria-expanded', String(on)); });
  menu.addEventListener('beforetoggle', (e) => { if ((e as ToggleEvent).newState === 'closed') shut = performance.now(); });
  toggle.addEventListener('click', (e) => { if (performance.now() - shut < 250) e.stopImmediatePropagation(); }, true);
  menu.addEventListener('keydown', (e) => {
    const all = [...menu.querySelectorAll<HTMLElement>('.pick')], d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (d) { e.preventDefault(); all[(all.indexOf(document.activeElement as HTMLElement) + d + all.length) % all.length]?.focus(); }
    if (e.key !== 'Tab') e.stopPropagation(); // the desk's keys rest while the list is open
  });
  return { toggle, name(text: string, unsaved: boolean) { current = text; label.textContent = `${text}${unsaved ? ' (not saved)' : ''}`; toggle.title = `${text}. Choose a riddim or one of your projects`; } };
}
