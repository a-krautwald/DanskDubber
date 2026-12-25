import type { Desk } from '../audio/host.ts';
import { PARAMS, PARAM_INDEX } from '../engine/params.ts';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

interface Opts { label: string; name: string; colour?: string; size?: string; log?: boolean; steps?: number; format: (v: number) => string }

/** Shared behaviour for knobs and faders: drag, wheel, arrow keys, double-click to reset. */
function slider(desk: Desk, id: string, o: Opts, body: HTMLElement, travel: () => number, draw: (n: number, v: number) => void) {
  const d = PARAMS[PARAM_INDEX.get(id)!];
  const toN = (v: number) => o.log ? Math.log(v / d.min) / Math.log(d.max / d.min) : (v - d.min) / (d.max - d.min);
  const toV = (n: number) => { const x = clamp01(n), v = o.log ? d.min * Math.pow(d.max / d.min, x) : d.min + x * (d.max - d.min); return o.steps ? Math.round(v) : v; };
  body.tabIndex = 0;
  body.dataset.id = id;
  body.setAttribute('role', 'slider');
  body.setAttribute('aria-label', o.name);
  body.setAttribute('aria-valuemin', String(d.min));
  body.setAttribute('aria-valuemax', String(d.max));
  desk.watch(id, (v) => {
    draw(toN(v), v);
    body.setAttribute('aria-valuenow', String(+v.toFixed(3)));
    body.setAttribute('aria-valuetext', o.format(v));
  });
  let n = 0, y = 0;
  body.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    body.setPointerCapture(e.pointerId); n = toN(desk.get(id)); y = e.clientY; body.classList.add('held'); if (d.kind === 'dial') desk.touch(id, true); e.preventDefault();
    body.focus({ preventScroll: true });
  });
  body.addEventListener('pointermove', (e) => {
    if (!body.hasPointerCapture(e.pointerId)) return;
    n += (y - e.clientY) / travel() * (e.shiftKey ? 0.2 : 1); y = e.clientY;
    desk.set(id, toV(n));
  });
  const drop = () => { body.classList.remove('held'); if (d.kind === 'dial') desk.touch(id, false); };
  body.addEventListener('lostpointercapture', drop);
  body.addEventListener('dblclick', () => desk.brush(id, d.def));
  const nudge = (dir: number, fine: boolean) => desk.brush(id, o.steps ? desk.get(id) + dir : toV(toN(desk.get(id)) + dir * (fine ? 0.01 : 0.04)));
  let wheel = 0;
  body.addEventListener('wheel', (e) => {
    e.preventDefault(); wheel += e.deltaY;
    if (Math.abs(wheel) >= (o.steps ? 60 : 20)) { nudge(wheel > 0 ? -1 : 1, e.shiftKey); wheel = 0; }
  }, { passive: false });
  body.addEventListener('keydown', (e) => {
    const dir = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
    if (dir) { nudge(dir, e.shiftKey); e.preventDefault(); }
  });
}

export function knob(desk: Desk, id: string, o: Opts): HTMLElement {
  const w = el('div', `knob ${o.size ?? ''}`), cap = el('div', 'cap'), dial = el('div', 'dial'), read = el('output', 'read');
  if (o.colour) w.style.setProperty('--cap', o.colour);
  const sweep = o.steps ? 120 : 140;
  // Skirt and pointer turn; the metal top and the printed ticks stay put, so the light does too.
  if (!o.steps) dial.append(el('div', 'ring'));
  dial.append(cap, el('div', 'top'));
  w.append(dial, el('span', 'lab', o.label), read);
  slider(desk, id, o, dial, () => o.steps ? 260 : 170, (n, v) => { cap.style.rotate = `${-sweep + 2 * sweep * n}deg`; read.textContent = o.format(v); });
  return w;
}

export function fader(desk: Desk, id: string, name: string): HTMLElement {
  const slot = el('div', 'fader'), cap = el('div', 'fcap');
  for (const [at, t] of [[1, '10'], [0.75, '0'], [0.5, '15'], [0.25, '30'], [0, '∞']] as const) {
    const m = el('i', 'mark', t); m.style.setProperty('--at', String(at)); slot.append(m);
  }
  slot.append(el('div', 'slot'), cap);
  slider(desk, id, { label: '', name, format: (v) => `${Math.round(v * 100)}%` }, slot, () => slot.clientHeight - 28, (n) => slot.style.setProperty('--at', String(n)));
  return slot;
}

export function button(text: string, key = '', cls = ''): HTMLButtonElement {
  const b = el('button', `btn ${cls}`); b.type = 'button';
  b.append(el('span', '', text));
  if (key) b.append(el('kbd', '', key));
  return b;
}
export function toggle(desk: Desk, id: string, text: string, name: string, key = '', cls = '') {
  const b = button(text, key, cls);
  b.setAttribute('aria-label', name); b.dataset.id = id;
  b.addEventListener('click', () => desk.set(id, desk.get(id) > 0.5 ? 0 : 1));
  desk.watch(id, (v) => { b.classList.toggle('on', v > 0.5); b.setAttribute('aria-pressed', String(v > 0.5)); });
  return b;
}
/** Active only while held. */
export function momentary(desk: Desk, id: string, text: string, name: string, key = '', cls = '') {
  const b = button(text, key, cls);
  b.setAttribute('aria-label', name); b.dataset.id = id;
  const press = () => { desk.touch(id, true); desk.set(id, 1); }, release = () => { desk.set(id, 0); desk.touch(id, false); };
  b.addEventListener('pointerdown', (e) => { if (e.button) return; b.setPointerCapture(e.pointerId); press(); });
  b.addEventListener('lostpointercapture', release);
  b.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.repeat) press(); });
  b.addEventListener('keyup', (e) => { if (e.key === 'Enter') release(); });
  desk.watch(id, (v) => b.classList.toggle('on', v > 0.5));
  return b;
}

/** Needle meter. Returns the element and a function that takes a peak level. */
export function vu(name: string): { node: HTMLElement; feed: (peak: number) => void; tick: () => void } {
  const node = el('div', 'vu');
  node.setAttribute('role', 'img'); node.setAttribute('aria-label', `${name} level meter`);
  node.innerHTML = `<svg viewBox="0 0 100 50" aria-hidden="true"><path class="arc" d="M12 34 A54 54 0 0 1 70 20.5"/><path class="hot" d="M70 20.5 A54 54 0 0 1 88 34"/>
  <g class="ticks">${[-20, -10, -5, -3, 0, 3].map((d, i) => { const a = (-44 + [0, 24, 42, 52, 66, 88][i]) * Math.PI / 180, x = 50 + 56 * Math.sin(a), y = 72 - 56 * Math.cos(a), x2 = 50 + 61 * Math.sin(a), y2 = 72 - 61 * Math.cos(a); return `<line x1="${x}" y1="${y}" x2="${x2}" y2="${y2}"/><text x="${50 + 65 * Math.sin(a)}" y="${74 - 65 * Math.cos(a)}">${Math.abs(d)}</text>`; }).join('')}</g>
  <line class="needle" x1="50" y1="72" x2="50" y2="18"/></svg>`;
  const needle = node.querySelector<SVGLineElement>('.needle')!;
  let level = 0, shown = 0, was = '';
  return {
    node,
    feed: (p) => { level = Math.max(level, p); },
    tick: () => {
      shown += (level - shown) * (level > shown ? 0.3 : 0.1); level *= 0.88;
      const db = 20 * Math.log10(shown + 1e-5) + 6; // peak to roughly VU
      const deg = -46 + 92 * clamp01(Math.pow(10, db / 40) / 1.19);
      const turn = deg.toFixed(1); if (turn !== was) { was = turn; needle.setAttribute('transform', `rotate(${turn} 50 72)`); }
    },
  };
}
