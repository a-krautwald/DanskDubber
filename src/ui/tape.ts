import type { Outline } from '../audio/compact.ts';
import { CHANNELS } from '../engine/params.ts';
import { el } from './controls.ts';
import type { View } from './timeline.ts';

const pt = (r: number, deg: number) => `${(50 + r * Math.cos(deg * Math.PI / 180)).toFixed(2)} ${(50 + r * Math.sin(deg * Math.PI / 180)).toFixed(2)}`;
/** A ten-and-a-half inch metal reel: tape showing through three windows in the flange. */
function reel(side: 'left' | 'right') {
  const node = el('div', `reel ${side}`); node.setAttribute('aria-hidden', 'true');
  const windows = [0, 120, 240].map((a) => `M${pt(23, a + 14)}A23 23 0 0 1 ${pt(23, a + 106)}L${pt(43, a + 101)}A43 43 0 0 0 ${pt(43, a + 19)}Z`).join('');
  node.innerHTML = `<svg viewBox="0 0 100 100"><defs><radialGradient id="pack-${side}" gradientUnits="userSpaceOnUse" cx="50" cy="50" r="1.6" spreadMethod="reflect"><stop stop-color="#3a2417"/><stop offset="1" stop-color="#50331f"/></radialGradient></defs>
    <circle cx="50" cy="50" r="49" fill="#0c0d0d"/><circle class="pack" cx="50" cy="50" r="40" fill="url(#pack-${side})"/>
    <path fill-rule="evenodd" fill="#b3b5b0" stroke="#6b6d69" stroke-width=".6" d="M50 1A49 49 0 1 1 49.99 1Z${windows}"/>
    <path d="M${pt(26, -7)}L${pt(42, -5)}L${pt(42, 5)}L${pt(26, 7)}Z" fill="#e9ddb8"/><path d="M${pt(29, -3)}L${pt(39, -1)}M${pt(29, 2)}L${pt(36, 3)}" stroke="#201d18" stroke-width="1.3"/>
    <circle cx="50" cy="50" r="17" fill="#8f918d" stroke="#5e605c"/><circle cx="50" cy="50" r="8.5" fill="#141616"/>${[30, 150, 270].map((a) => `<path d="M${pt(6, a)}L${pt(12, a)}" stroke="#141616" stroke-width="4"/>`).join('')}</svg>`;
  const svg = node.querySelector('svg')!, pack = node.querySelector('.pack')!; let turn = 0, r0 = 0;
  return { node, /** full: 0 to 1. seconds: how much tape went past. */ wind(full: number, seconds: number) {
    const r = Math.sqrt(19 * 19 + full * (44 * 44 - 19 * 19)); // the same length of tape adds less and less width
    if (Math.abs(r - r0) > 0.05) { r0 = r; pack.setAttribute('r', r.toFixed(2)); }
    if (seconds) { turn = (turn - seconds * 38 / (r * 0.27) * 180 / Math.PI) % 360; svg.style.transform = `rotate(${turn.toFixed(1)}deg)`; }
  } };
}

/** Eight tracks of tape, printed with what is on them. Shares the timeline's zoom, so the two always line up. */
export function tapeDeck(view: View, wire: (box: HTMLElement) => void, track: (c: number) => { outline: Outline | null; name: string; heard: boolean }) {
  const node = el('section', 'deck'); node.setAttribute('aria-label', 'Tape');
  const left = reel('left'), right = reel('right'), box = el('div', 'oxide'), c = el('canvas'), g = c.getContext('2d')!;
  box.append(c); node.append(left.node, box, right.node); wire(box);
  const print = document.createElement('canvas'), pg = print.getContext('2d')!, light = new Array<number>(CHANNELS).fill(1), calm = matchMedia('(prefers-reduced-motion: reduce)');
  let printed = '', shown = '', last = 0, version = 0;
  document.fonts?.addEventListener('loadingdone', () => { shown = ''; });

  const ink = (W: number, H: number) => { // the slow part, only when something has changed
    print.width = W; print.height = H; pg.fillStyle = '#dcb681';
    const row = H / CHANNELS, per = (view.end - view.start) / W;
    for (let t = 0; t < CHANNELS; t++) {
      const o = track(t).outline; if (!o) continue;
      const n = o.data.length / 2, mid = (t + 0.5) * row, amp = row * 0.46 / 127; const peaks = new Path2D(), body = new Path2D();
      for (let x = 0; x < W; x++) {
        const a = Math.floor((view.start + x * per) / o.step), b = Math.min(n, Math.max(a + 1, Math.floor((view.start + (x + 1) * per) / o.step))); if (a >= n) break;
        let lo = 127, hi = -127, sl = 0, sh = 0; for (let i = a; i < b; i++) { sl += o.data[i * 2]; sh += o.data[i * 2 + 1]; if (o.data[i * 2] < lo) lo = o.data[i * 2]; if (o.data[i * 2 + 1] > hi) hi = o.data[i * 2 + 1]; }
        sl /= b - a; sh /= b - a; peaks.rect(x, mid - hi * amp - 0.5, 1, (hi - lo) * amp + 1); body.rect(x, mid - sh * amp - 0.5, 1, (sh - sl) * amp + 1);
      }
      pg.globalAlpha = 0.42; pg.fill(peaks); pg.globalAlpha = 1; pg.fill(body); // peaks faint, the average over them: a dense song keeps its shape
    }
  };
  return { node, /** The stems have changed. */ renew: () => { version++; }, draw() {
    const gone = (view.pos - last) / view.rate; last = view.pos;
    if (node.hidden) return;
    const f = view.length ? view.pos / view.length : 0, by = calm.matches ? 0 : Math.max(-0.12, Math.min(0.12, gone));
    left.wind(1 - f, by); right.wind(f, by);
    const w = box.clientWidth, h = box.clientHeight, k = devicePixelRatio || 1, W = Math.round(w * k), H = Math.round(h * k); if (!W || !H) return;
    const tracks = Array.from({ length: CHANNELS }, (_, t) => track(t));
    let moving = false; tracks.forEach((t, i) => { const to = t.heard ? 1 : 0.22, d = to - light[i]; light[i] = Math.abs(d) < 0.02 ? to : light[i] + d * 0.3; if (light[i] !== to) moving = true; });
    const page = [view.start, view.end, view.length, W, H, version].join(), s = view.section, now = [page, view.pos, s?.from, s?.to, view.recording, light.join(), tracks.map((t) => t.name).join('|')].join();
    if (now === shown && !moving) return; shown = now;
    if (page !== printed) { printed = page; ink(W, H); }
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
    const row = h / CHANNELS; g.fillStyle = '#0000003d'; g.setTransform(k, 0, 0, k, 0, 0); for (let t = 1; t < CHANNELS; t++) g.fillRect(0, t * row - 0.5, w, 1);
    if (!view.length) return;
    const X = (p: number) => (p - view.start) / (view.end - view.start) * w;
    if (s) { g.fillStyle = '#f3d9a01f'; g.fillRect(X(s.from), 0, X(s.to) - X(s.from), h); }
    g.setTransform(1, 0, 0, 1, 0, 0);
    for (let t = 0; t < CHANNELS; t++) { const y = Math.round(t * H / CHANNELS), e = Math.round((t + 1) * H / CHANNELS) - y; g.globalAlpha = light[t]; g.drawImage(print, 0, y, W, e, 0, y, W, e); }
    g.globalAlpha = 1; g.setTransform(k, 0, 0, k, 0, 0);
    // Where a section starts and ends, the tape has been cut and spliced
    if (s) for (const p of [s.from, s.to]) { const x = X(p); g.fillStyle = '#f2ead6d9'; g.beginPath(); g.moveTo(x - 1, 0); g.lineTo(x + 5, 0); g.lineTo(x + 1, h); g.lineTo(x - 5, h); g.fill(); g.strokeStyle = '#2a180d'; g.lineWidth = 1; g.beginPath(); g.moveTo(x + 2, 0); g.lineTo(x - 2, h); g.stroke(); }
    g.font = `400 ${Math.min(13, row * 0.8)}px 'Permanent Marker', cursive`; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 4;
    tracks.forEach((t, i) => { if (!t.outline) return; g.globalAlpha = t.heard ? 1 : 0.6; g.strokeStyle = '#22130a'; g.strokeText(t.name, 7, (i + 0.54) * row); g.fillStyle = '#fff6de'; g.fillText(t.name, 7, (i + 0.54) * row); }); g.globalAlpha = 1;
    g.fillStyle = view.recording ? '#ff5a4d' : '#fff'; g.fillRect(X(view.pos) - 1, 0, 2.5, h);
  } };
}
