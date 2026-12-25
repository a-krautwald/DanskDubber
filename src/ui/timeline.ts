import { button, el } from './controls.ts';

export interface Section { from: number; to: number }
export interface View {
  length: number; pos: number; rate: number; bpm: number; barOne: number;
  /** The stretch of song on screen. */
  start: number; end: number;
  section: Section | null; recording: boolean; playing: boolean; loop: boolean; punch: boolean;
  /** Times of all recorded moves. */
  marks: number[];
}
const beatLength = (v: View) => 60 / v.bpm * v.rate;
/** Bar and beat at a position, counting from 1. Before bar 1 the bars run 0, -1 and so on. */
function barBeat(v: View, pos: number): [number, number] {
  const n = Math.floor((pos - v.barOne) / beatLength(v) + 1e-6);
  return [Math.floor(n / 4) + 1, ((n % 4) + 4) % 4 + 1];
}
const FONT = "'Barlow Condensed', sans-serif", OVER = 16;

/**
 * Bars and beats, playhead and section. Click to jump, drag to select bars (Shift: beats), wheel to zoom.
 * The strip along the bottom is always the whole song.
 */
export function timeline(view: View, seek: (s: number) => void, select: (s: Section | null) => void, scrolled: () => void) {
  const node = el('section', 'transport'); node.setAttribute('aria-label', 'Timeline');
  const box = el('div', 'time'), c = el('canvas'), g = c.getContext('2d')!;
  const read = el('div', 'readout'), big = el('output', 'big01', '1.1'), clock = el('output', 'clock', '0:00');
  read.append(el('span', 'cap2', 'Bar and beat'), big, clock);
  const zoom = el('div', 'zoom'), inB = button('+', '', 'small'), outB = button('−', '', 'small'), allB = button('Whole song', '', 'small');
  inB.setAttribute('aria-label', 'Zoom in'); outB.setAttribute('aria-label', 'Zoom out');
  const pm = el('div', 'pm'); pm.append(outB, inB); const tools = el('div', 'pm tools'); tools.append(allB); zoom.append(pm, tools);
  box.append(c); node.append(read, box, zoom);
  box.tabIndex = 0; box.setAttribute('role', 'slider'); box.setAttribute('aria-label', 'Position in the song');

  const show = (start: number, span: number) => {
    span = Math.min(view.length, Math.max(beatLength(view) * 4, span));
    view.start = Math.max(0, Math.min(view.length - span, start)); view.end = view.start + span;
    scrolled();
  };
  const zoomBy = (k: number, around: number) => { const span = view.end - view.start, f = (around - view.start) / span, n = Math.min(view.length, Math.max(beatLength(view) * 4, span * k)); show(around - f * n, n); };
  /** Wide enough to read the beats, or the whole song when that already is. */
  const fit = () => show(0, Math.min(view.length, beatLength(view) * Math.max(16, Math.floor((box.clientWidth || 1200) / 22))));
  const middle = () => view.pos >= view.start && view.pos <= view.end ? view.pos : (view.start + view.end) / 2;
  inB.addEventListener('click', () => zoomBy(0.5, middle())); outB.addEventListener('click', () => zoomBy(2, middle())); allB.addEventListener('click', () => show(0, view.length));

  const snap = (s: number, grid: number, f: (x: number) => number) => Math.min(view.length, Math.max(0, Math.round(view.barOne + f((s - view.barOne) / grid) * grid)));
  let held = false;
  /** Click to jump, drag to select, wheel to zoom. whole: has the whole song along its bottom edge. */
  const wire = (box: HTMLElement, whole = false) => {
    const at = (e: MouseEvent, song: boolean) => { const r = box.getBoundingClientRect(), f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); return song ? f * view.length : view.start + f * (view.end - view.start); };
    let down = -1, drag = false, x0 = 0, over = false; const free = () => { down = -1; held = false; };
    box.addEventListener('pointerdown', (e) => {
      if (e.button || !view.length) return;
      box.setPointerCapture(e.pointerId); over = whole && e.clientY > box.getBoundingClientRect().bottom - OVER; held = true; down = at(e, over); x0 = e.clientX; drag = false;
      if (over) show(down - (view.end - view.start) / 2, view.end - view.start);
    });
    box.addEventListener('pointermove', (e) => {
      if (down < 0 || !box.hasPointerCapture(e.pointerId)) return;
      if (over) { down = at(e, true); show(down - (view.end - view.start) / 2, view.end - view.start); return; }
      if (!drag && Math.abs(e.clientX - x0) < 6) return;
      drag = true;
      const s = at(e, false), grid = beatLength(view) * (e.shiftKey ? 1 : 4), from = snap(Math.min(down, s), grid, Math.floor), to = snap(Math.max(down, s), grid, Math.ceil);
      if (to > from) select({ from, to });
    });
    box.addEventListener('lostpointercapture', () => { if (down >= 0 && !drag) seek(Math.min(view.length - 1, Math.floor(down))); free(); });
    box.addEventListener('dblclick', () => select(null));
    box.addEventListener('wheel', (e) => {
      if (!view.length) return; e.preventDefault();
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) show(view.start + (e.deltaX || e.deltaY) / box.clientWidth * (view.end - view.start), view.end - view.start);
      else zoomBy(Math.pow(1.0018, e.deltaY), at(e, false));
    }, { passive: false });
  };
  wire(box, true);
  box.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d) return;
    e.preventDefault(); const b = beatLength(view) * (e.shiftKey ? 1 : 4);
    seek(Math.min(view.length - 1, Math.max(0, Math.round(view.barOne + (Math.round((view.pos - view.barOne) / b) + d) * b))));
  });

  // Everything but the playhead is drawn once and kept, until something on it changes
  const page = document.createElement('canvas'), p = page.getContext('2d')!;
  const print = (w: number, H: number, k: number) => {
    page.width = c.width; page.height = c.height; p.setTransform(k, 0, 0, k, 0, 0);
    const h = H - OVER, X = (s: number) => (s - view.start) / (view.end - view.start) * w, beat = beatLength(view), px = beat / (view.end - view.start) * w;
    const first = Math.floor((view.start - view.barOne) / beat), last = Math.ceil((view.end - view.barOne) / beat);
    let every = 1; while (px * 4 * every < 38) every *= 2;
    for (let n = Math.floor(first / 4); n * 4 <= last; n++) { if (n % 2) continue; const x = X(view.barOne + n * 4 * beat); p.fillStyle = '#ffffff0c'; p.fillRect(x, 0, px * 4, h); }
    if (view.section) {
      const a = X(view.section.from), b = X(view.section.to);
      p.fillStyle = view.punch ? '#b3261e88' : view.loop ? '#d98e1f66' : '#ffffff2b'; p.fillRect(a, 0, b - a, h);
      p.fillStyle = view.punch ? '#ff9a8f' : '#f0a93a'; p.fillRect(a, 0, 3, h); p.fillRect(b - 3, 0, 3, h);
    }
    p.textBaseline = 'top';
    for (let n = first; n <= last; n++) {
      const x = X(view.barOne + n * beat), down1 = ((n % 4) + 4) % 4 === 0, m = Math.floor(n / 4);
      if (down1) {
        if (((m % every) + every) % every) continue;
        p.fillStyle = '#e9dfc4'; p.fillRect(x, 0, 1.5, h); p.font = `700 ${h > 60 ? 19 : 16}px ${FONT}`; p.fillText(String(m + 1), x + 6, 5);
        if (px >= 30) { p.fillStyle = '#b9b199'; p.font = `500 13px ${FONT}`; p.fillText('1', x + 6, h * 0.62); }
      } else if (px >= 6) {
        p.fillStyle = '#7f8c84'; p.fillRect(x, h * 0.5, 1, h * 0.5);
        if (px >= 30) { p.fillStyle = '#b9b199'; p.font = `500 13px ${FONT}`; p.fillText(String(((n % 4) + 4) % 4 + 1), x + 6, h * 0.62); }
      }
    }
    p.fillStyle = '#8fd07a'; let lastX = -9;
    for (const t of view.marks) { if (t < view.start || t > view.end) continue; const x = Math.round(X(t)); if (x > lastX + 1) { p.fillRect(x, h - 6, 2, 5); lastX = x; } }
    // Whole song
    const O = (s: number) => s / view.length * w;
    p.fillStyle = '#1f2e28'; p.fillRect(0, h, w, OVER); p.fillStyle = '#5f7a6d'; p.fillRect(O(view.start), h + 2, Math.max(4, O(view.end) - O(view.start)), OVER - 4);
    if (view.section) { p.fillStyle = view.punch ? '#ff9a8f' : '#f0a93a'; p.fillRect(O(view.section.from), h + 2, Math.max(2, O(view.section.to) - O(view.section.from)), 3); }
    p.fillStyle = '#8fd07a'; lastX = -9; for (const t of view.marks) { const x = Math.round(O(t)); if (x > lastX + 1) { p.fillRect(x, h + 9, 2, 4); lastX = x; } }
  };
  let shown = '', lastPos = 0, printed = '', marks: number[] | null = null, was = '';
  document.fonts?.addEventListener('loadingdone', () => { printed = ''; });
  const draw = () => {
    const w = box.clientWidth, H = box.clientHeight, k = devicePixelRatio || 1;
    // Turn the page when the playhead leaves the screen, or jumps
    const span = view.end - view.start;
    if (view.length && !held && view.pos !== lastPos && (view.pos < view.start || view.pos > view.end) && span < view.length) show(view.pos - span * 0.04, span);
    lastPos = view.pos;
    const s1 = view.section, key = [w, H, k, view.start, view.end, view.length, view.bpm, view.barOne, s1?.from, s1?.to, view.punch, view.loop].join(), now = `${view.pos} ${view.recording}`;
    const same = key === printed && marks === view.marks; if (same && now === was) return;
    was = now;
    if (c.width !== Math.round(w * k) || c.height !== Math.round(H * k)) { c.width = Math.round(w * k); c.height = Math.round(H * k); }
    if (!same) { printed = key; marks = view.marks; if (view.length) print(w, H, k); }
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
    if (!view.length || !c.width || !c.height) return;
    g.drawImage(page, 0, 0); g.setTransform(k, 0, 0, k, 0, 0);
    const h = H - OVER, X = (s: number) => (s - view.start) / (view.end - view.start) * w, O = (s: number) => s / view.length * w, beat = beatLength(view), px = beat / (view.end - view.start) * w, [bar, bt] = barBeat(view, view.pos);
    if (px >= 10) { g.fillStyle = view.recording ? '#ff5a4d44' : '#ffffff2e'; g.fillRect(X(view.barOne + ((bar - 1) * 4 + bt - 1) * beat), h * 0.5, px, h * 0.5); } // the beat being played
    g.fillStyle = view.recording ? '#ff5a4d' : '#fff'; g.fillRect(X(view.pos) - 1, 0, 2.5, h); g.fillRect(O(view.pos) - 1, h, 2, OVER);

    const text = `${bar}.${bt}`, s = view.pos / view.rate;
    if (text !== shown) { shown = text; big.textContent = text; box.setAttribute('aria-valuetext', `Bar ${bar}, beat ${bt}`); }
    clock.textContent = `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    box.setAttribute('aria-valuenow', s.toFixed(1)); box.setAttribute('aria-valuemin', '0'); box.setAttribute('aria-valuemax', (view.length / view.rate).toFixed(1));
  };
  return { node, draw, fit, wire, tools };
}
