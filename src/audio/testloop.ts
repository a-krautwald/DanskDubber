import { Noise, OnePole, Svf } from '../engine/dsp.ts';

/** An original eight-bar one-drop, synthesised on the spot so the desk has something to dub. */
export const LOOP_BPM = 72;
const BARS = 8;
export const LOOP_NAMES = ['Kick', 'Snare', 'Hats', 'Bass', 'Skank', 'Organ', 'Horns', 'Melodica'];

const hz = (note: number) => 440 * Math.pow(2, (note - 69) / 12);
// Root and chord notes (MIDI numbers), one per bar: Am G Am G Dm Am Em Am
const ROOT = [33, 31, 33, 31, 38, 33, 28, 33];
const CHORD = [[57, 60, 64], [55, 59, 62], [57, 60, 64], [55, 59, 62], [57, 62, 65], [57, 60, 64], [55, 59, 64], [57, 60, 64]];

export function renderTestLoop(fs: number): Float32Array[] {
  const step = (60 / LOOP_BPM / 4) * fs, len = Math.round(step * 16 * BARS);
  // Off-beat sixteenths sit slightly late, for the lilt.
  const at = (bar: number, s: number) => Math.round((bar * 16 + s + (s % 2 === 1 ? 0.22 : 0)) * step);
  const make = () => new Float32Array(len);
  const add = (b: Float32Array, start: number, secs: number, f: (t: number) => number, gain = 1) => {
    const n = Math.round(secs * fs), fade = Math.round(0.004 * fs);
    for (let i = 0; i < n; i++) b[(start + i) % len] += f(i / fs) * gain * Math.min(1, (n - i) / fade);
  };
  const noise = new Noise(4242);
  const TAU = 2 * Math.PI;

  const kicks = make(), snares = make(), hats = make();
  const kick = (s: number, g = 1) => add(kicks, s, 0.4, (t) => Math.sin(TAU * (47 * t + 2.6 * (1 - Math.exp(-t * 42)))) * Math.exp(-t * 9) + 0.25 * noise.next() * Math.exp(-t * 400), 0.75 * g);
  const rim = (s: number, g = 1) => { const f = new Svf(); f.set(1750, 5, fs); add(snares, s, 0.12, (t) => { f.tick(noise.next() * Math.exp(-t * 260)); return (f.low - 0.1 * f.high) * 1.3 + Math.sin(TAU * 830 * t) * Math.exp(-t * 95) * 0.6; }, 0.6 * g); };
  const snare = (s: number, g = 1) => { const f = new OnePole(); f.set(1100, fs); add(snares, s, 0.28, (t) => f.hp(noise.next()) * Math.exp(-t * 19) * 0.55 + Math.sin(TAU * (195 * t + 0.6 * (1 - Math.exp(-t * 60)))) * Math.exp(-t * 22) * 0.7, 0.62 * g); };
  const hat = (s: number, g = 1, open = false) => { const f = new OnePole(), h = new OnePole(); f.set(7500, fs); h.set(6000, fs); add(hats, s, open ? 0.32 : 0.07, (t) => h.hp(f.hp(noise.next())) * Math.exp(-t * (open ? 11 : 65)), 0.3 * g); };
  const tom = (s: number, f0: number, g = 1) => add(kicks, s, 0.4, (t) => Math.sin(TAU * (f0 * t + 1.1 * (1 - Math.exp(-t * 28)))) * Math.exp(-t * 10), 0.55 * g);
  for (let b = 0; b < BARS; b++) {
    for (const s of [4, 12]) { kick(at(b, s)); (b % 2 === 1 && s === 12 ? snare : rim)(at(b, s)); }
    for (let s = 0; s < 16; s += 2) hat(at(b, s), s % 4 === 2 ? 1 : 0.6, s === 14 && b % 4 === 1);
    for (const s of [3, 11]) hat(at(b, s), 0.35);
    if (b % 4 === 2) rim(at(b, 7), 0.6);
    if (b === 3) { tom(at(b, 13), 190, 0.8); tom(at(b, 14), 150); }
    if (b === 7) { snare(at(b, 9), 0.6); snare(at(b, 10), 0.8); tom(at(b, 13), 210); tom(at(b, 14), 165); tom(at(b, 15), 125); }
  }

  const bass = make();
  const LINE: [number, number, number][] = [[0, 0, 1.6], [3, 0, 0.9], [4, 7, 1.7], [6, 12, 1.6], [8, 0, 2.2], [11, 7, 0.9], [12, 10, 1.6], [14, 7, 1.6]];
  const LINE2: [number, number, number][] = [[2, 0, 1.6], [4, 0, 1.6], [6, 7, 1.6], [8, 12, 1.2], [10, 7, 1.6], [12, 0, 3]];
  for (let b = 0; b < BARS; b++) for (const [s, iv, l] of b % 2 ? LINE2 : LINE) {
    const f = hz(ROOT[b] + iv), dur = (l * step) / fs;
    add(bass, at(b, s), dur, (t) => Math.tanh(1.5 * (Math.sin(TAU * f * t) + 0.32 * Math.sin(2 * TAU * f * t) * Math.exp(-t * 5) + 0.1 * Math.sin(3 * TAU * f * t) * Math.exp(-t * 9))) * Math.min(1, t * 170) * (0.75 + 0.25 * Math.exp(-t * 6)), 0.5);
  }

  const saw = (ph: number) => 2 * (ph - Math.floor(ph + 0.5));
  const skank = make();
  const chop = (b: number, s: number, g: number) => {
    const lo = new Svf(), hi = new OnePole(); lo.set(3000, 1.1, fs); hi.set(420, fs);
    add(skank, at(b, s), 0.16, (t) => {
      let x = 0;
      CHORD[b].forEach((n, k) => { const d = t - k * 0.004; if (d > 0) x += saw(hz(n + 12) * d) + 0.6 * saw(hz(n + 12) * 1.004 * d); });
      lo.tick(x); return hi.hp(lo.low) * Math.exp(-t * 24) * Math.min(1, t * 900);
    }, 0.19 * g);
  };
  for (let b = 0; b < BARS; b++) { for (const s of [2, 6, 10, 14]) chop(b, s, 1); if (b % 4 === 3) chop(b, 15, 0.7); }

  const organ = make();
  const stab = (b: number, s: number, l: number, g: number) => add(organ, at(b, s), (l * step) / fs, (t) => {
    let x = 0;
    for (const n of CHORD[b]) { const f = hz(n); x += Math.sin(TAU * f * t) + 0.6 * Math.sin(2 * TAU * f * t) + 0.3 * Math.sin(3 * TAU * f * t) + 0.15 * Math.sin(8 * TAU * f * t); }
    return x * Math.min(1, t * 300) * (1 + 0.12 * Math.sin(TAU * 6.4 * t));
  }, 0.075 * g);
  for (let b = 0; b < BARS; b++) for (const q of [0, 4, 8, 12]) { stab(b, q + 1, 0.7, 0.6); stab(b, q + 2, 1, 1); stab(b, q + 3, 0.7, 0.6); }

  const horns = make();
  const HORN: [number, number, number, number][] = [[1, 10, 0, 1.6], [1, 12, 1, 3.4], [3, 4, 2, 1.6], [3, 6, 1, 1.4], [3, 8, 0, 4], [5, 10, 1, 1.6], [5, 12, 2, 3.4], [7, 0, 2, 1.6], [7, 2, 1, 1.6]];
  for (const [b, s, top, l] of HORN) for (const [k, det] of [[top, 1], [(top + 2) % 3, 1.003]] as const) {
    const lp = new Svf(), f = hz(CHORD[b][k] + 12) * det, dur = (l * step) / fs;
    add(horns, at(b, s), dur, (t) => {
      lp.set(500 + 3200 * Math.min(1, t * 22) * (0.55 + 0.45 * Math.exp(-t * 5)), 0.8, fs);
      lp.tick(saw(f * t) + 0.5 * saw(f * 1.006 * t));
      return lp.low * Math.min(1, t * 60) * Math.min(1, (dur - t) * 35);
    }, 0.2);
  }

  const melodica = make();
  // bar, step, note, length in sixteenths
  const TUNE: [number, number, number, number][] = [
    [0, 2, 76, 2], [0, 4, 74, 1.7], [0, 6, 72, 2], [0, 8, 69, 5], [1, 6, 67, 1.8], [1, 8, 71, 5],
    [2, 2, 76, 2], [2, 4, 79, 2], [2, 6, 76, 2], [2, 8, 72, 5], [4, 0, 77, 3], [4, 4, 74, 2], [4, 6, 77, 2], [4, 8, 81, 6],
    [5, 4, 76, 2], [5, 6, 72, 2], [5, 8, 69, 5], [6, 2, 71, 2], [6, 4, 67, 2], [6, 6, 64, 6], [7, 4, 69, 7],
  ];
  for (const [b, s, n, l] of TUNE) {
    const lp = new Svf(), f = hz(n), dur = (l * step) / fs; lp.set(Math.min(5200, f * 5), 0.9, fs);
    let ph = 0;
    add(melodica, at(b, s), dur, (t) => {
      ph += (f * (1 + 0.006 * Math.min(1, t * 2.5) * Math.sin(TAU * 5.2 * t) - 0.012 * Math.exp(-t * 28))) / fs;
      lp.tick(0.65 * saw(ph) + 0.4 * Math.sign(Math.sin(TAU * ph)) + 0.05 * noise.next());
      return lp.low * Math.min(1, t * 45) * Math.min(1, (dur - t) * 28);
    }, 0.26);
  }
  const stems = [kicks, snares, hats, bass, skank, organ, horns, melodica];
  [0.75, 0.55, 0.16, 0.62, 0.42, 0.26, 0.34, 0.4].forEach((want, i) => {
    let top = 0; for (const x of stems[i]) top = Math.max(top, Math.abs(x));
    for (let k = 0; k < len; k++) stems[i][k] *= want / top;
  });
  return stems;
}
