import { el } from './controls.ts';

export interface Section { from: number; to: number }
export interface View {
  length: number; pos: number; rate: number; bpm: number; barOne: number;
  section: Section | null; recording: boolean; loop: boolean; punch: boolean;
  /** Times of all recorded moves. */
  marks: number[];
}

/** Bars, playhead and section. Click to jump, drag to select whole bars, Shift-drag for a free selection. */
export function timeline(view: View, seek: (s: number) => void, select: (s: Section | null) => void) {
  const node = el('div', 'time'), c = el('canvas'), g = c.getContext('2d')!;
  node.append(c);
  node.tabIndex = 0; node.setAttribute('role', 'slider'); node.setAttribute('aria-label', 'Position in the song');
  const bar = () => 240 / view.bpm * view.rate;
  const snap = (s: number, f: (x: number) => number) => Math.min(view.length, Math.max(0, Math.round(view.barOne + f((s - view.barOne) / bar()) * bar())));
  const x2s = (e: PointerEvent) => { const r = node.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * view.length; };
  let down = -1, drag = false, x0 = 0;
  node.addEventListener('pointerdown', (e) => { if (e.button || !view.length) return; node.setPointerCapture(e.pointerId); down = x2s(e); x0 = e.clientX; drag = false; });
  node.addEventListener('pointermove', (e) => {
    if (down < 0 || !node.hasPointerCapture(e.pointerId)) return;
    if (!drag && Math.abs(e.clientX - x0) < 6) return;
    drag = true;
    const s = x2s(e), a = Math.min(down, s), b = Math.max(down, s);
    const from = e.shiftKey ? Math.round(a) : snap(a, Math.floor), to = e.shiftKey ? Math.round(b) : snap(b, Math.ceil);
    if (to > from) select({ from, to });
  });
  node.addEventListener('lostpointercapture', () => { if (down >= 0 && !drag) seek(down); down = -1; });
  node.addEventListener('dblclick', () => select(null));
  node.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d) return;
    e.preventDefault(); seek(Math.min(view.length - 1, Math.max(0, view.pos + d * bar() / (e.shiftKey ? 4 : 1))));
  });
  const draw = () => {
    const w = node.clientWidth, h = node.clientHeight, k = devicePixelRatio || 1;
    if (c.width !== Math.round(w * k) || c.height !== Math.round(h * k)) { c.width = Math.round(w * k); c.height = Math.round(h * k); }
    g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h);
    if (!view.length) return;
    const X = (s: number) => s / view.length * w;
    if (view.section) {
      const { from, to } = view.section, a = X(from), b = X(to);
      g.fillStyle = view.punch ? '#b3261e88' : view.loop ? '#d98e1f66' : '#ffffff2b'; g.fillRect(a, 0, b - a, h);
      g.fillStyle = view.punch ? '#ff9a8f' : '#f0a93a'; g.fillRect(a, 0, 2, h); g.fillRect(b - 2, 0, 2, h);
    }
    const wide = X(bar()); let every = 1; while (wide * every < 34) every *= 2;
    g.font = "700 12px 'Barlow Condensed', sans-serif"; g.fillStyle = '#cfc7ae'; g.textBaseline = 'top';
    for (let n = Math.ceil(-view.barOne / bar()); ; n++) {
      const s = view.barOne + n * bar(); if (s >= view.length) break;
      if (n % every) continue;
      const x = X(s); g.globalAlpha = .45; g.fillRect(x, 0, 1, h); g.globalAlpha = 1; g.fillText(String(n < 0 ? n : n + 1), x + 4, 3);
    }
    g.fillStyle = '#8fd07a'; let last = -9;
    for (const t of view.marks) { const x = Math.round(X(t)); if (x > last + 1) { g.fillRect(x, h - 8, 2, 6); last = x; } }
    g.fillStyle = view.recording ? '#ff5a4d' : '#fff'; g.fillRect(X(view.pos) - 1, 0, 2, h);
    const s = view.pos / view.rate; node.setAttribute('aria-valuenow', s.toFixed(1)); node.setAttribute('aria-valuetext', `Bar ${Math.floor((view.pos - view.barOne) / bar()) + 1}`);
    node.setAttribute('aria-valuemin', '0'); node.setAttribute('aria-valuemax', (view.length / view.rate).toFixed(1));
  };
  return { node, draw };
}
