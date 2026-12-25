import type { Order } from '../export/export.worker.ts';
import { prepareCover, type Cover } from '../export/cover.ts';
import type { Tags } from '../export/files.ts';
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
type Picture = Pick<Cover, 'blob' | 'type'>;
const GENRES = ['Dub', 'Reggae', 'Roots Reggae', 'Steppers', 'Digital Dub', 'Dubstep', 'Dancehall'];
/** Collects the options, then shows progress while `run` works. */
export function exportDialog(start: Tags, picture: Picture | null, bpm: number, details: (t: Tags, c: Picture | null) => Promise<void>, run: (o: ExportChoice, progress: (p: number) => void, cancelled: AbortSignal) => Promise<string>) {
  const { d, f } = dialog('Export the dub'), stop = new AbortController(); f.classList.add('wide01');
  const field = (label: string, input: HTMLElement) => { const l = el('label', 'field'); l.append(el('span', '', label), input); return l; };
  const text = (k: keyof Tags) => { const i = el('input'); i.value = start[k]; return i; };
  const title = text('title'), artist = text('artist'), album = text('album'), year = text('year'), genre = text('genre'), track = text('track'), comment = text('comment'), format = el('select'), tail = el('select');
  if (!artist.value) try { artist.value = localStorage.getItem('dd-artist') ?? ''; } catch { /* storage unavailable */ }
  year.inputMode = 'numeric'; year.maxLength = 4; year.placeholder = `Such as ${new Date().getFullYear()}`; track.placeholder = '3 or 3/8'; track.maxLength = 9; genre.placeholder = 'Such as Dub';
  const list = el('datalist'); list.id = 'genres'; list.append(...GENRES.map((x) => new Option(x))); genre.setAttribute('list', 'genres');
  for (const [v, t] of [['mp3-320', 'MP3, 320 kbps'], ['mp3-256', 'MP3, 256 kbps'], ['mp3-192', 'MP3, 192 kbps'], ['wav-0', 'WAV, 24-bit']]) format.add(new Option(t, v));
  for (const [v, t] of [['0', 'Stop dead at the end'], ['5', 'Up to 5 seconds'], ['15', 'Up to 15 seconds'], ['30', 'Up to 30 seconds'], ['60', 'Up to 1 minute']]) tail.add(new Option(t, v)); tail.value = '15';

  // The cover: click, or drop a picture on the sleeve
  let cover = picture, url = '';
  const side = el('div', 'coverside'), sleeve = el('button', 'sleeve'), img = el('img'), hint = el('span', '', 'Add a cover'), off = button('Remove cover', '', 'small'), about = el('p', 'fine'), file = el('input');
  sleeve.type = 'button'; img.alt = 'Cover'; file.type = 'file'; file.accept = 'image/*'; file.hidden = true; file.className = 'coverfile'; about.setAttribute('role', 'note'); sleeve.append(hint, img); side.append(sleeve, off, about, file);
  const showCover = (note = 'A square JPEG or PNG works best.') => { URL.revokeObjectURL(url); url = cover ? URL.createObjectURL(cover.blob) : ''; img.hidden = off.hidden = !cover; hint.hidden = !!cover; if (cover) img.src = url; else img.removeAttribute('src'); sleeve.setAttribute('aria-label', cover ? 'Change the cover' : 'Add a cover'); about.textContent = note; };
  const take = async (x: File | undefined) => {
    if (!x) return;
    try { const c = await prepareCover(x); cover = c; showCover(`${c.width} by ${c.height} pixels, ${Math.max(1, Math.round(c.blob.size / 1000))} kB.${Math.abs(c.width - c.height) > 2 ? ' It is not square, so players may add borders or trim it.' : ''}`); }
    catch (e) { about.textContent = (e as Error).message; }
  };
  sleeve.addEventListener('click', () => file.click()); file.addEventListener('change', () => { void take(file.files?.[0]); file.value = ''; }); off.addEventListener('click', () => { cover = null; showCover(); });
  for (const t of ['dragenter', 'dragover', 'dragleave', 'drop'] as const) d.addEventListener(t, (e) => { e.preventDefault(); e.stopPropagation(); sleeve.classList.toggle('over', t === 'dragover' || t === 'dragenter'); if (t === 'drop' && !form.inert && !side.inert) void take(e.dataTransfer?.files[0]); });
  showCover();

  const go = button('Export', '', 'play'), no = button('Cancel'), bar = el('progress'), say = el('p'), acts = el('div', 'acts'), form = el('div', 'exportform'), fields = el('div', 'fields'), more = el('div', 'fields'), pair = el('div', 'two'), out = el('div', 'fields');
  bar.max = 1; bar.hidden = true; say.setAttribute('role', 'status');
  pair.append(field('Year', year), field('Track', track)); more.append(field('Album', album), pair, field('Genre', genre), field('Comment', comment), list);
  out.append(field('Format', format), field('Echoes ring out', tail)); fields.append(field('Title', title), field('Artist', artist), more, out); form.append(fields, side);
  const fine = el('p', 'fine'), suit = () => { const wav = format.value.startsWith('wav'); more.inert = side.inert = wav; fine.textContent = wav ? 'WAV files carry no cover or details. Title and artist become the file name.' : `The BPM, ${Math.round(bpm)}, goes in too. MP3 encoding by the LAME project, lame.sourceforge.io`; };
  format.addEventListener('change', suit); suit();
  acts.append(no, go); f.append(form, bar, say, acts, fine);
  no.addEventListener('click', () => d.close()); d.addEventListener('close', () => { stop.abort(); URL.revokeObjectURL(url); });
  go.addEventListener('click', async () => {
    const [kind, rate] = format.value.split('-'), v = (i: HTMLInputElement) => i.value.trim();
    const tags: Tags = { title: v(title), artist: v(artist), album: v(album), year: v(year), genre: v(genre), track: v(track), comment: v(comment) };
    if (tags.year && !/^\d{4}$/.test(tags.year)) { say.textContent = 'Write the year with four digits, or leave it empty.'; year.focus(); return; }
    if (tags.track && !/^\d+(\/\d+)?$/.test(tags.track)) { say.textContent = 'Write the track as a number, such as 3 or 3/8, or leave it empty.'; track.focus(); return; }
    try { localStorage.setItem('dd-artist', tags.artist); } catch { /* storage unavailable */ }
    form.inert = true; go.disabled = true; bar.hidden = false; bar.value = 0; say.textContent = 'Getting the stems ready…';
    try {
      await details(tags, cover);
      say.textContent = await run({ format: kind as 'mp3' | 'wav', bitrate: (Number(rate) || 320) as 320, tags, bpm, cover: cover?.blob ?? null, tail: Number(tail.value) },
        (p) => { bar.value = p; say.textContent = `Mixing down, ${Math.round(p * 100)}%`; }, stop.signal);
      no.firstElementChild!.textContent = 'Close';
    } catch (e) { say.textContent = `The export did not finish. ${e instanceof Error ? e.message : ''}`; }
    form.inert = false; go.disabled = false; bar.hidden = true;
  });
  d.showModal();
}

const KEYS: [string, [string, string][]][] = [
  ['Play', [['Space', 'Play or stop'], ['Home', 'Back to the start'], ['L', 'Loop'], ['Esc', 'Kill all ringing sound']]],
  ['Channels', [['1 to 8', 'Mute'], ['Q to I', 'Hold: throw into the echo'], ['A to K', 'Hold: throw into the spring']]],
  ['Effects', [['9, 0', 'Mute echo, spring return'], ['Z', 'Hold: echo runs away'], ['X', 'Kick the spring tank'], ['C', 'Hold: siren'], ['V', 'Phaser in or out'], [', and .', 'Step the hi pass filter']]],
  ['Recording', [['P', 'Record moves'], ['N, M', 'Section starts, ends here'], ['O', 'Punch: record only in the section'], ['Ctrl Z, Ctrl Y', 'Undo, redo a pass']]],
  ['Project', [['Ctrl S', 'Save'], ['Ctrl O', 'Open'], ['B', 'Map a MIDI controller'], ['?', 'This list']]],
  ['Mouse', [['Drag', 'Turn a knob, up and down'], ['Shift-drag', 'Finer'], ['Double-click', 'Back to normal'], ['Shift-click', 'On a red arm button: only that one']]],
];
export function keysDialog() {
  if (document.querySelector('dialog')) return;
  const { d, f } = dialog('Keys'), grid = el('div', 'keys'), close = button('Close'), acts = el('div', 'acts');
  f.classList.add('big');
  for (const [name, list] of KEYS) {
    const g = el('section'), dl = el('dl'); g.append(el('h3', '', name), dl); grid.append(g);
    for (const [k, t] of list) dl.append(el('dt', '', k), el('dd', '', t));
  }
  close.addEventListener('click', () => d.close()); acts.append(close); f.append(grid, acts); d.showModal();
}
