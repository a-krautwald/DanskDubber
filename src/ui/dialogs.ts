import type { Order } from '../export/export.worker.ts';
import { button, el } from './controls.ts';

function dialog(title: string) {
  const d = el('dialog'), f = el('div', 'dlg'); f.append(el('h2', '', title)); d.append(f); document.body.append(d);
  d.addEventListener('keydown', (e) => e.stopPropagation());
  d.addEventListener('close', () => d.remove());
  return { d, f };
}
/** Returns the label of the button chosen, or null if the box was closed. */
export function ask(title: string, text: string, ...choices: string[]): Promise<string | null> {
  const { d, f } = dialog(title), r = el('div', 'acts'); let pick: string | null = null;
  f.append(el('p', '', text), r);
  for (const c of choices) { const b = button(c); b.addEventListener('click', () => { pick = c; d.close(); }); r.append(b); }
  return new Promise((ok) => { d.addEventListener('close', () => ok(pick)); d.showModal(); });
}

export type ExportChoice = Omit<Order, 'job'> & { tail: number };
/** Collects the options, then shows progress while `run` works. */
export function exportDialog(name: string, run: (o: ExportChoice, progress: (p: number) => void, cancelled: AbortSignal) => Promise<string>) {
  const { d, f } = dialog('Export the dub'), stop = new AbortController();
  const field = (label: string, input: HTMLElement) => { const l = el('label', 'field'); l.append(el('span', '', label), input); return l; };
  const title = el('input'), artist = el('input'), format = el('select'), tail = el('select');
  title.value = name; try { artist.value = localStorage.getItem('dd-artist') ?? ''; } catch { /* storage unavailable */ }
  for (const [v, t] of [['mp3-320', 'MP3, 320 kbps'], ['mp3-256', 'MP3, 256 kbps'], ['mp3-192', 'MP3, 192 kbps'], ['wav-0', 'WAV, 24-bit']]) format.add(new Option(t, v));
  for (const [v, t] of [['0', 'Stop dead at the end'], ['5', 'Up to 5 seconds'], ['15', 'Up to 15 seconds'], ['30', 'Up to 30 seconds'], ['60', 'Up to 1 minute']]) tail.add(new Option(t, v)); tail.value = '15';
  const go = button('Export', '', 'play'), no = button('Cancel'), bar = el('progress'), say = el('p'), acts = el('div', 'acts'), form = el('div', 'fields');
  bar.max = 1; bar.hidden = true; say.setAttribute('role', 'status');
  form.append(field('Title', title), field('Artist', artist), field('Format', format), field('Echoes ring out', tail));
  acts.append(no, go); f.append(form, bar, say, acts, el('p', 'fine', 'MP3 encoding by the LAME project, lame.sourceforge.io'));
  no.addEventListener('click', () => d.close()); d.addEventListener('close', () => stop.abort());
  go.addEventListener('click', async () => {
    const [kind, rate] = format.value.split('-');
    try { localStorage.setItem('dd-artist', artist.value); } catch { /* storage unavailable */ }
    form.inert = true; go.disabled = true; bar.hidden = false; bar.value = 0; say.textContent = 'Getting the stems ready…';
    try {
      say.textContent = await run({ format: kind as 'mp3' | 'wav', bitrate: (Number(rate) || 320) as 320, title: title.value.trim(), artist: artist.value.trim(), tail: Number(tail.value) },
        (p) => { bar.value = p; say.textContent = `Mixing down, ${Math.round(p * 100)}%`; }, stop.signal);
      no.firstElementChild!.textContent = 'Close';
    } catch (e) { say.textContent = `The export did not finish. ${e instanceof Error ? e.message : ''}`; }
    form.inert = false; go.disabled = false; bar.hidden = true;
  });
  d.showModal();
}
