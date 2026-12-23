import type { Moves } from '../engine/automation.ts';
import { PARAMS } from '../engine/params.ts';
import { button, el } from './controls.ts';
import type { View } from './timeline.ts';

const WORDS: Record<string, string> = {
  gain: 'Gain', filter: 'Filter', low: 'Low', mid: 'Mid', high: 'High', echo: 'Echo send', spring: 'Spring send', echoThrow: 'Echo throw', springThrow: 'Spring throw',
  pre: 'Pre', pan: 'Pan', mute: 'Mute', solo: 'Solo', fader: 'Fader', time: 'Time', feedback: 'Feedback', push: 'Run away', tone: 'Tone', wow: 'Wow', level: 'Level',
  toSpring: 'Into spring', toEcho: 'Into echo', decay: 'Decay', kick: 'Tank kick', step: 'Frequency', res: 'Resonance', assign: 'Filter on', drive: 'Tape drive',
  rate: 'Rate', depth: 'Depth', on: 'In or out', sound: 'Button', pitch: 'Pitch', sweep: 'Sweep', wave: 'Sound', comp: 'Compressor',
};
export function moveName(i: number, channels: string[]): string {
  const p = PARAMS[i], ch = /^ch(\d)$/.exec(p.group), word = p.id === 'master.fader' ? 'Volume' : p.id === 'phaser.assign' ? 'Placed on' : WORDS[p.id.split('.')[1]];
  return `${ch ? channels[Number(ch[1])] : { echo: 'Echo', spring: 'Spring', knob: 'Hi pass filter', phaser: 'Phaser', siren: 'Siren', master: 'Master' }[p.group]}: ${word}`;
}

/** One row per control that has recorded moves, drawn against the same time axis as the timeline. */
export function movesPanel(view: View, clear: (i: number) => void) {
  const node = el('section', 'moves'), rows = el('div', 'rows'), head = el('div', 'line');
  node.setAttribute('aria-label', 'Recorded moves'); node.hidden = true;
  node.append(el('h2', '', 'Recorded moves'), rows, head);
  let kept: [number, Moves, number, HTMLCanvasElement][] = [];
  const paint = ([i, m, base, c]: (typeof kept)[number]) => {
    const w = c.clientWidth, h = c.clientHeight, k = devicePixelRatio || 1, p = PARAMS[i], g = c.getContext('2d')!;
    if (!w || view.end <= view.start) return;
    c.width = w * k; c.height = h * k; g.scale(k, k);
    const X = (s: number) => (s - view.start) / (view.end - view.start) * w, Y = (v: number) => h - 3 - (h - 6) * (v - p.min) / (p.max - p.min);
    if (view.section) { g.fillStyle = '#ffffff1f'; g.fillRect(X(view.section.from), 0, X(view.section.to) - X(view.section.from), h); }
    g.fillStyle = g.strokeStyle = '#8fd07a';
    if (p.kind === 'trigger') { for (const t of m.t) g.fillRect(X(t) - 1, 3, 3, h - 6); return; }
    if (p.kind === 'switch' && p.max === 1 || p.kind === 'hold') {
      let from = view.start, v = base;
      const block = (to: number) => { if (v > 0.5 && X(to) > 0 && X(from) < w) g.fillRect(X(from), 4, Math.max(2, X(to) - X(from)), h - 8); };
      m.t.forEach((t, n) => { block(t); from = t; v = m.v[n]; }); block(view.end); return;
    }
    g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, Y(base)); let y = Y(base);
    m.t.forEach((t, n) => { g.lineTo(X(t), y); y = Y(m.v[n]); g.lineTo(X(t), y); }); g.lineTo(w, y); g.stroke();
  };
  const repaint = () => kept.forEach(paint);
  addEventListener('resize', repaint);
  return {
    node, repaint,
    show(lanes: Map<number, Moves>, base: (i: number) => number, channels: string[]) {
      const list = [...lanes].filter(([, m]) => m.t.length).sort((a, b) => a[0] - b[0]);
      node.hidden = !list.length;
      kept = [];
      rows.replaceChildren(...list.map(([i, m]) => {
        const r = el('div', 'lane'), c = el('canvas'), name = moveName(i, channels), x = button('Clear', '', 'small');
        x.setAttribute('aria-label', `Clear ${name}`); x.title = 'Clears the selected section, or the whole song if none is selected';
        x.addEventListener('click', () => clear(i));
        r.append(el('span', 'name', name), c, x); kept.push([i, m, base(i), c]); return r;
      }));
      repaint();
    },
    playhead() {
      const c = kept[0]?.[3]; if (!c || !view.length) return;
      const f = (view.pos - view.start) / (view.end - view.start);
      head.hidden = f < 0 || f > 1; head.style.transform = `translateX(${c.offsetLeft + f * c.clientWidth}px)`;
    },
  };
}
