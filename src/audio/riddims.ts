import { Noise, OnePole, Svf } from '../engine/dsp.ts';
import { LOOP_BPM, LOOP_NAMES, renderTestLoop } from './testloop.ts';

/**
 * The ready-made riddims. All are original tunes, synthesised on the spot so the site stays small.
 * Saved projects refer to them by id and hold moves timed against them, so a published riddim must
 * never change: write a new one instead.
 */
export interface Riddim {
  id: string; name: string; style: string; bpm: number; stems: string[];
  /** Starting settings. echo is the echo time in beats. */
  mix: Record<string, number>; echo: number;
  /** One stem at a time, so the page can breathe in between. */
  render: (fs: number) => Generator<Float32Array>;
}

const TAU = 2 * Math.PI;
const hz = (note: number) => 440 * Math.pow(2, (note - 69) / 12);

/** Band-limited sawtooth and pulse. */
class Osc {
  private p: number;
  constructor(phase = 0) { this.p = phase; }
  private blep(t: number, d: number) { if (t < d) { t /= d; return t + t - t * t - 1; } if (t > 1 - d) { t = (t - 1) / d; return t * t + t + t + 1; } return 0; }
  saw(d: number) { this.p += d; if (this.p >= 1) this.p -= 1; return 2 * this.p - 1 - this.blep(this.p, d); }
  pulse(d: number, w = 0.5) { this.p += d; if (this.p >= 1) this.p -= 1; return (this.p < w ? 1 : -1) + this.blep(this.p, d) - this.blep((this.p + 1 - w) % 1, d); }
}

/** Everything the band shares: the bar grid, and a drawer of instruments. */
class Band {
  readonly fs: number; readonly step: number; readonly len: number; readonly noise: Noise;
  private swing: number;
  constructor(fs: number, bpm: number, bars: number, swing: number, seed: number) {
    this.fs = fs; this.step = (60 / bpm / 4) * fs; this.len = Math.round(this.step * 16 * bars); this.swing = swing; this.noise = new Noise(seed);
  }
  track() { return new Float32Array(this.len); }
  at(bar: number, s: number, late = 0) { return Math.round((bar * 16 + s + (s % 2 === 1 ? this.swing : 0) + late) * this.step); }
  secs(steps: number) { return (steps * this.step) / this.fs; }
  /** Mix a sound in. Anything ringing past the end wraps to the start, so the loop has no seam. */
  add(b: Float32Array, start: number, secs: number, gain: number, f: (t: number) => number) {
    const n = Math.round(secs * this.fs), fade = Math.round(0.005 * this.fs);
    for (let i = 0; i < n; i++) b[(start + i) % this.len] += f(i / this.fs) * gain * Math.min(1, (n - i) / fade);
  }
  /** x and X are hits, X louder, o a ghost note. One character per sixteenth. */
  hits(pattern: string, f: (s: number, g: number) => void) { [...pattern].forEach((c, s) => { const g = { X: 1, x: 0.75, o: 0.35 }[c]; if (g) f(s, g); }); }
  finish(b: Float32Array, peak: number) { let top = 1e-9; for (const x of b) top = Math.max(top, Math.abs(x)); for (let i = 0; i < b.length; i++) b[i] *= peak / top; return b; }
  /** Small spread in level, the way hands play. */
  human(g: number) { return g * (1 + 0.1 * this.noise.next()); }

  // ---- Drums
  drum(b: Float32Array, at: number, g: number, o: { f: number; bend: number; fall: number; decay: number; click?: number }) {
    this.add(b, at, 5 / o.decay, g, (t) => Math.sin(TAU * (o.f * t + o.bend * (1 - Math.exp(-t * o.fall)))) * Math.exp(-t * o.decay) + (o.click ?? 0) * this.noise.next() * Math.exp(-t * 450));
  }
  snare(b: Float32Array, at: number, g: number, o: { f: number; tone: number; snap: number; decay: number; hp: number }) {
    const h = new OnePole(), l = new Svf(); h.set(o.hp, this.fs); l.set(8500, 0.7, this.fs);
    this.add(b, at, 6 / o.decay, g, (t) => { l.tick(h.hp(this.noise.next())); return l.low * o.snap * Math.exp(-t * o.decay) + Math.sin(TAU * (o.f * t + 0.5 * (1 - Math.exp(-t * 70)))) * o.tone * Math.exp(-t * o.decay * 1.3); });
  }
  rim(b: Float32Array, at: number, g: number, f = 1700) {
    const s = new Svf(); s.set(f, 7, this.fs);
    this.add(b, at, 0.11, g, (t) => { s.tick(this.noise.next() * Math.exp(-t * 330)); return s.low * 1.4 + Math.sin(TAU * f * 0.49 * t) * Math.exp(-t * 105) * 0.55; });
  }
  /** Cymbals: six clashing squares and noise, high-passed. */
  hat(b: Float32Array, at: number, g: number, decay: number, dull = 1) {
    const h = new Svf(), h2 = new OnePole(), l = new OnePole(); h.set(7200 * dull, 0.8, this.fs); h2.set(5200 * dull, this.fs); l.set(13500, this.fs);
    const F = [2110, 3170, 3910, 5230, 5870, 7340];
    this.add(b, at, Math.min(1.2, 6 / decay), g, (t) => { let x = this.noise.next() * 2.2; for (const f of F) x += Math.sin(TAU * f * dull * t + 2 * Math.sin(TAU * f * 1.41 * t)) * 0.5; h.tick(x); return l.lp(h2.hp(h.high)) * Math.exp(-t * decay) * Math.min(1, t * 3000); });
  }
  shaker(b: Float32Array, at: number, g: number) { const h = new Svf(); h.set(6100, 1.6, this.fs); this.add(b, at, 0.09, g, (t) => { h.tick(this.noise.next()); return (h.high * 0.5 + h.low * 0.12) * Math.min(1, t * 55) * Math.exp(-t * 48); }); }

  // ---- Strings and keys
  /** A plucked string: a burst of noise going round a short, slightly leaky loop. */
  pluck(b: Float32Array, at: number, note: number, secs: number, g: number, o: { bright: number; ring: number; pick?: number }) {
    const per = this.fs / hz(note), n = Math.floor(per - 0.48), mix = Math.min(1, Math.max(0, n + 1.48 - per)), line = new Float32Array(n + 1), soft = new OnePole(); soft.set(o.bright, this.fs);
    for (let i = 0; i <= n; i++) line[i] = soft.lp(this.noise.next());
    const pick = Math.max(1, Math.round(n * (o.pick ?? 0.18))), src = line.slice(); for (let i = 0; i <= n; i++) line[i] = src[i] - src[(i + pick) % (n + 1)]; // where the string is struck
    let p = 0, prev = 0; const keep = Math.pow(0.001, 1 / (o.ring * hz(note)));
    this.add(b, at, secs, g, () => { const a = line[p], c = line[(p + 1) % (n + 1)], x = a + (c - a) * mix, y = (x * 0.52 + prev * 0.48) * keep; prev = x; line[p] = y; p = (p + 1) % (n + 1); return a; });
  }
  /** A chord chopped short, strings a hair apart. */
  chop(b: Float32Array, at: number, notes: readonly number[], secs: number, g: number, bright = 5200, up = false) {
    const own = new Float32Array(Math.round((secs + 0.06) * this.fs)), order = up ? [...notes].reverse() : notes;
    order.forEach((n, k) => { this.string(own, Math.round(k * 0.0045 * this.fs), n, bright); });
    const h = new OnePole(); h.set(300, this.fs);
    this.add(b, at, secs, g, (t) => h.hp(own[Math.min(own.length - 1, Math.round(t * this.fs))]) * Math.exp(-Math.max(0, t - secs * 0.45) * 34));
  }
  private string(own: Float32Array, start: number, note: number, bright: number) {
    const per = this.fs / hz(note), n = Math.floor(per - 0.45), mix = Math.min(1, Math.max(0, n + 1.45 - per)), line = new Float32Array(n + 1), soft = new OnePole(); soft.set(bright, this.fs);
    for (let i = 0; i <= n; i++) line[i] = soft.lp(this.noise.next());
    let prev = 0; for (let i = start, p = 0; i < own.length; i++) { const a = line[p], x = a + (line[(p + 1) % (n + 1)] - a) * mix; own[i] += a; line[p] = (x * 0.55 + prev * 0.45) * 0.995; prev = x; p = (p + 1) % (n + 1); }
  }
  piano(b: Float32Array, at: number, notes: readonly number[], secs: number, g: number) {
    this.add(b, at, secs, g, (t) => { let x = 0; for (const n of notes) { const f = hz(n); for (let k = 1; k <= 7; k++) x += Math.sin(TAU * f * k * Math.sqrt(1 + 0.0004 * k * k) * t) * Math.exp(-t * (3 + k * 2.6)) / Math.pow(k, 1.15); } return (x + this.noise.next() * 0.5 * Math.exp(-t * 260)) * Math.min(1, t * 900); });
  }
  organ(b: Float32Array, at: number, notes: readonly number[], secs: number, g: number, bars: readonly number[] = [1, 0.7, 0.35, 0.18]) {
    this.add(b, at, secs, g, (t) => { let x = 0; for (const n of notes) { const f = hz(n) * (1 + 0.0025 * Math.sin(TAU * 6.3 * t)); bars.forEach((a, k) => { x += a * Math.sin(TAU * f * (k + 1) * t); }); } return x * Math.min(1, t * 320) * (1 + 0.14 * Math.sin(TAU * 6.3 * t + 1)); });
  }
  /** Bright, funky and percussive. */
  clav(b: Float32Array, at: number, note: number, secs: number, g: number) {
    const o = new Osc(), l = new Svf(), h = new OnePole(); h.set(260, this.fs); const d = hz(note) / this.fs;
    this.add(b, at, secs, g, (t) => { l.set(700 + 4200 * Math.exp(-t * 16), 2.2, this.fs); l.tick(o.pulse(d, 0.22)); return h.hp(l.low) * Math.exp(-t * 7) * Math.min(1, t * 1200); });
  }
  // ---- Bass
  bass(b: Float32Array, at: number, note: number, secs: number, g: number, o: { edge: number; drive: number; from?: number }) {
    const f = hz(note), f0 = o.from ? hz(o.from) : f * 0.985; let ph = 0;
    this.add(b, at, secs, g, (t) => { ph += (f + (f0 - f) * Math.exp(-t * (o.from ? 28 : 60))) / this.fs; const p = TAU * ph; return Math.tanh(o.drive * (Math.sin(p) + o.edge * Math.sin(2 * p) * Math.exp(-t * 4) + o.edge * 0.45 * Math.sin(3 * p) * Math.exp(-t * 8))) * Math.min(1, t * 160) * (0.78 + 0.22 * Math.exp(-t * 6)) * Math.min(1, (secs - t) * 60); });
  }
  /** The cheap-keyboard bass of the mid-eighties. */
  digibass(b: Float32Array, at: number, note: number, secs: number, g: number) {
    const o = new Osc(), l = new Svf(), d = hz(note) / this.fs, f = hz(note);
    this.add(b, at, secs, g, (t) => { l.set(240 + 1500 * Math.exp(-t * 13), 1.5, this.fs); l.tick(o.pulse(d, 0.5) * 0.7); return (l.low + 0.75 * Math.sin(TAU * f * t)) * Math.min(1, t * 500) * (0.7 + 0.3 * Math.exp(-t * 9)) * Math.min(1, (secs - t) * 90); });
  }
  // ---- Leads
  horns(b: Float32Array, at: number, notes: readonly number[], secs: number, g: number) {
    for (const [i, n] of notes.entries()) for (const det of [1, 1.005]) {
      const o = new Osc(0.3 * i), l = new Svf(), d = hz(n) * det / this.fs, late = 0.008 * i;
      this.add(b, at, secs, g, (t) => { l.set(420 + hz(n) * 4.2 * Math.min(1, t * 20) * (0.6 + 0.4 * Math.exp(-t * 6)), 0.9, this.fs); l.tick(o.saw(d * (1 - 0.018 * Math.exp(-t * 24) + 0.003 * Math.sin(TAU * 5 * t) * Math.min(1, t * 2)))); return t < late ? 0 : l.low * Math.min(1, (t - late) * 55) * Math.min(1, (secs - t) * 30); });
    }
  }
  reed(b: Float32Array, at: number, note: number, secs: number, g: number, from?: number) {
    const o = new Osc(), q = new Osc(0.4), l = new Svf(), f = hz(note), f0 = from ? hz(from) : f * 0.985; l.set(Math.min(5000, f * 5), 0.9, this.fs);
    this.add(b, at, secs, g, (t) => { const d = (f + (f0 - f) * Math.exp(-t * 26)) * (1 + 0.007 * Math.min(1, t * 2.2) * Math.sin(TAU * 5.1 * t)) / this.fs; l.tick(0.6 * o.saw(d) + 0.4 * q.pulse(d * 1.003, 0.4) + 0.05 * this.noise.next()); return l.low * Math.min(1, t * 38) * Math.min(1, (secs - t) * 24) * (0.9 + 0.1 * Math.sin(TAU * 5.1 * t)); });
  }
  flute(b: Float32Array, at: number, note: number, secs: number, g: number) {
    const f = hz(note), breath = new Svf(); let ph = 0; breath.set(f * 2, 3, this.fs);
    this.add(b, at, secs, g, (t) => { ph += f * (1 + 0.009 * Math.min(1, t * 1.8) * Math.sin(TAU * 4.8 * t) - 0.02 * Math.exp(-t * 30)) / this.fs; breath.tick(this.noise.next()); const p = TAU * ph; return (Math.sin(p) + 0.28 * Math.sin(2 * p) + 0.1 * Math.sin(3 * p) + breath.low * (0.12 + 0.5 * Math.exp(-t * 30))) * Math.min(1, t * 24) * Math.min(1, (secs - t) * 16); });
  }
  /** Square-wave lead with a glide. */
  chip(b: Float32Array, at: number, note: number, secs: number, g: number, from?: number) {
    const o = new Osc(), l = new Svf(), f = hz(note), f0 = from ? hz(from) : f; l.set(4200, 0.8, this.fs);
    this.add(b, at, secs, g, (t) => { l.tick(o.pulse((f + (f0 - f) * Math.exp(-t * 35)) * (1 + 0.006 * Math.min(1, t * 3) * Math.sin(TAU * 6 * t)) / this.fs, 0.35)); return l.low * Math.min(1, t * 300) * (0.55 + 0.45 * Math.exp(-t * 7)) * Math.min(1, (secs - t) * 45); });
  }
  stab(b: Float32Array, at: number, notes: readonly number[], secs: number, g: number, cut = 3800, decay = 12) {
    for (const n of notes) for (const det of [0.994, 1, 1.006]) {
      const o = new Osc((n * det * 7.31) % 1), l = new Svf(), h = new OnePole(), d = hz(n) * det / this.fs; h.set(220, this.fs);
      this.add(b, at, secs, g / 3, (t) => { l.set(300 + cut * Math.exp(-t * decay), 1.3, this.fs); l.tick(o.saw(d)); return h.hp(l.low) * Math.min(1, t * 700) * Math.exp(-t * decay * 0.55); });
    }
  }
  pad(b: Float32Array, at: number, notes: readonly number[], secs: number, g: number) {
    for (const n of notes) for (const det of [0.995, 1.005]) {
      const o = new Osc((n * det * 3.77) % 1), a = new Svf(), c = new Svf(), d = hz(n) * det / this.fs; a.set(640, 3.2, this.fs); c.set(1180, 4, this.fs);
      this.add(b, at, secs, g, (t) => { const x = o.saw(d * (1 + 0.003 * Math.sin(TAU * 4.6 * t + n))); a.tick(x); c.tick(x); return (a.low * 0.5 + (c.low - a.low * 0.2) * 0.35) * Math.min(1, t * 1.6) * Math.min(1, (secs - t) * 2.2); });
    }
  }
}

/** Extra weight for the heavy end of the box. */
class HeavyBand extends Band {
  /** Sine kick driven hard into clipping, with a proper thump behind the click. */
  hardKick(b: Float32Array, at: number, g: number, o: { f: number; drive: number; decay: number }) {
    const l = new OnePole(); l.set(5200, this.fs);
    this.add(b, at, 0.36, g, (t) => l.lp(Math.tanh(o.drive * (Math.sin(TAU * (o.f * t + 3.3 * (1 - Math.exp(-t * 46)) + 0.5 * (1 - Math.exp(-t * 260)))) * Math.exp(-t * o.decay) + 0.35 * this.noise.next() * Math.exp(-t * 380)))) * Math.min(1, (0.36 - t) * 40));
  }
  sub(b: Float32Array, at: number, note: number, secs: number, g: number, from?: number) {
    const f = hz(note), f0 = from ? hz(from) : f; let ph = 0;
    this.add(b, at, secs, g, (t) => { ph += (f + (f0 - f) * Math.exp(-t * 22)) / this.fs; return Math.tanh(1.25 * Math.sin(TAU * ph)) * Math.min(1, t * 130) * Math.min(1, (secs - t) * 70); });
  }
  /** Two detuned saws and a square, filtered, crushed, filtered again. wob: filter sweeps per second. */
  grit(b: Float32Array, at: number, note: number, secs: number, g: number, o: { cut: number; open: number; drive: number; res?: number; wob?: number }) {
    const a = new Osc(0.1), c = new Osc(0.6), q = new Osc(), l = new Svf(), h = new OnePole(), post = new OnePole(), d = hz(note) / this.fs; h.set(95, this.fs); post.set(3400, this.fs);
    this.add(b, at, secs, g, (t) => {
      const m = o.wob ? 0.5 - 0.5 * Math.cos(TAU * o.wob * t) : Math.exp(-t * 9);
      l.set(o.cut + o.open * m * m, o.res ?? 1.6, this.fs); l.tick(a.saw(d * 1.006) * 0.5 + c.saw(d * 0.994) * 0.5 + q.pulse(d, 0.5) * 0.35);
      return post.lp(h.hp(Math.tanh(o.drive * l.low))) * Math.min(1, t * 240) * Math.min(1, (secs - t) * 80);
    });
  }
  /** Squelchy line: one oscillator, a very resonant filter, slides and accents. */
  acid(b: Float32Array, at: number, note: number, secs: number, g: number, accent: boolean, from?: number) {
    const o = new Osc(), l = new Svf(), l2 = new Svf(), h = new OnePole(), f = hz(note), f0 = from ? hz(from) : f; h.set(180, this.fs);
    this.add(b, at, secs, g * (accent ? 1.3 : 0.85), (t) => { const cut = 280 + (accent ? 3400 : 1700) * Math.exp(-t * (accent ? 13 : 19)); l.set(cut, 7, this.fs); l2.set(cut * 1.1, 0.8, this.fs); l.tick(o.saw((f + (f0 - f) * Math.exp(-t * 32)) / this.fs)); l2.tick(l.low); return h.hp(Math.tanh(1.2 * l2.low)) * Math.min(1, t * 700) * Math.min(1, (secs - t) * 90); });
  }
  /** Rave chord that drops into pitch. */
  rave(b: Float32Array, at: number, notes: readonly number[], secs: number, g: number) {
    for (const n of notes) for (const det of [0.992, 1, 1.008]) { const o = new Osc((n * det * 5.13) % 1), l = new Svf(), h = new OnePole(), d = hz(n) * det / this.fs; h.set(260, this.fs); this.add(b, at, secs, g / 3, (t) => { l.set(600 + 5200 * Math.exp(-t * 8), 1.1, this.fs); l.tick(o.saw(d * (1 + 0.12 * Math.exp(-t * 60)))); return Math.tanh(1.6 * h.hp(l.low)) * Math.exp(-t * 7) * Math.min(1, t * 900) * Math.min(1, (secs - t) * 60); }); }
  }
  /** Struck iron. */
  clang(b: Float32Array, at: number, g: number, f = 310) { const h = new OnePole(); h.set(400, this.fs); this.add(b, at, 0.7, g, (t) => h.hp(Math.sin(TAU * f * t + 3.1 * Math.exp(-t * 9) * Math.sin(TAU * f * 2.76 * t)) + 0.6 * Math.sin(TAU * f * 5.4 * t) * Math.exp(-t * 12)) * Math.exp(-t * 8)); }
  /** Two-tone alarm. */
  alarm(b: Float32Array, at: number, lo: number, hi: number, secs: number, g: number, rate: number) { const o = new Osc(), l = new OnePole(); l.set(3000, this.fs); this.add(b, at, secs, g, (t) => l.lp(o.pulse(hz((t * rate) % 1 < 0.5 ? hi : lo) / this.fs, 0.5)) * Math.min(1, t * 200) * Math.min(1, (secs - t) * 40)); }
  /** Hand drum: open tone in the middle of the skin, slap at the edge. */
  palm(b: Float32Array, at: number, g: number, slap: boolean, f = 98) { if (!slap) return this.drum(b, at, g, { f, bend: 0.5, fall: 34, decay: 9, click: 0.12 }); const l = new Svf(); l.set(1250, 1.8, this.fs); this.add(b, at, 0.16, g, (t) => { l.tick(this.noise.next()); return (l.low * 0.8 + Math.sin(TAU * f * 3.4 * t) * 0.55) * Math.exp(-t * 42); }); }
  /** A stick dragged over a notched gourd. */
  guiro(b: Float32Array, at: number, secs: number, g: number) { const l = new Svf(), h = new OnePole(); l.set(3300, 3, this.fs); h.set(1200, this.fs); this.add(b, at, secs, g, (t) => { const k = t / secs, p = (t * (62 + 50 * k)) % 1; l.tick(this.noise.next() * Math.exp(-p * 7)); return h.hp(l.low) * Math.min(1, t * 60) * (0.45 + 0.55 * k) * Math.min(1, (secs - t) * 60); }); }
  block(b: Float32Array, at: number, g: number, f: number) { this.add(b, at, 0.12, g, (t) => (Math.sin(TAU * f * t) + 0.45 * Math.sin(TAU * f * 2.42 * t)) * Math.exp(-t * 60)); }
  strum(b: Float32Array, at: number, notes: readonly number[], secs: number, g: number, o: { bright: number; ring: number; pick?: number }, gap = 0.014) { notes.forEach((n, k) => this.pluck(b, at + Math.round(k * gap * this.fs), n, secs, g * this.human(0.9), o)); }
  chime(b: Float32Array, at: number, note: number, g: number) { const f = hz(note); this.add(b, at, 1.6, g, (t) => (Math.sin(TAU * f * t + 1.4 * Math.exp(-t * 7) * Math.sin(TAU * f * 3.5 * t)) + 0.3 * Math.sin(TAU * f * 2.01 * t)) * Math.exp(-t * 3.6) * Math.min(1, t * 900)); }
  crash(b: Float32Array, at: number, g: number) { this.hat(b, at, g, 2.8, 0.55); }
  /** Make room for the kick on every beat: this is what makes it pump. */
  duck(b: Float32Array, amount: number, back = 13) { const beat = this.step * 4; for (let i = 0; i < b.length; i++) { const t = (i % beat) / this.fs; b[i] *= 1 - amount * Math.exp(-t * back) * Math.min(1, t * 300 + 0.6); } return b; }
}

type Line = readonly (readonly [number, number, number])[]; // step, interval or note, length in sixteenths

// ---------------------------------------------------------------- 1976: rockers with flying cymbals
function* rockers(fs: number): Generator<Float32Array> {
  const B = new Band(fs, 76, 16, 0.2, 7601), bars = [...Array(16).keys()];
  const form = [0, 1, 0, 1, 0, 1, 0, 1, 2, 1, 0, 3, 2, 1, 0, 0], root = [38, 36, 34, 33]; // Dm C Bb Am
  const chord = [[62, 65, 69], [60, 64, 67], [58, 62, 65], [57, 60, 64]];
  const kick = B.track(), sn = B.track(), cym = B.track();
  for (const b of bars) {
    const last = b % 8 === 7;
    B.hits(b % 2 ? 'x...X.o.x..oX...' : 'x...X...x...X.o.', (s, g) => B.drum(kick, B.at(b, s), B.human(g), { f: 49, bend: 2.3, fall: 40, decay: 11, click: 0.22 }));
    B.hits(last ? '....X..o.x.xX.xX' : b % 4 === 3 ? '....X..o....X..x' : '....X.......X...', (s, g) => B.snare(sn, B.at(b, s), B.human(g), { f: 186, tone: 0.65, snap: 0.75, decay: 21, hp: 1300 }));
    B.hits('o.X.o.X.o.X.o.X.', (s, g) => B.hat(cym, B.at(b, s), B.human(g), s % 4 === 2 ? 9 : 48)); // the flying part: open on every off-beat
    if (b % 8 === 0) B.hat(cym, B.at(b, 0), 1.1, 3.4, 0.62);
    if (last) [[10, 200], [11, 200], [13, 150], [14, 118]].forEach(([s, f]) => B.drum(kick, B.at(b, s), 0.6, { f, bend: 0.9, fall: 26, decay: 11 }));
  }
  yield B.finish(kick, 0.75); yield B.finish(sn, 0.55); yield B.finish(cym, 0.27);

  const bass = B.track();
  const low: Line = [[0, 0, 2.2], [3, 0, 0.8], [4, 3, 1.6], [6, 5, 1.7], [8, 7, 2.6], [11, 5, 0.8], [12, 3, 1.7], [14, 0, 1.6]], mid: Line = [[2, 0, 1.6], [4, 0, 1.6], [6, 4, 1.6], [8, 7, 3], [12, 4, 1.6], [14, 2, 1.6]], walk: Line = [[0, 0, 3.4], [4, 7, 1.6], [6, 12, 1.6], [8, 7, 2.4], [12, 4, 1.6], [14, 5, 1.6]];
  for (const b of bars) for (const [s, iv, l] of form[b] === 0 ? low : form[b] === 2 ? walk : form[b] === 3 ? low : mid) B.bass(bass, B.at(b, s), root[form[b]] + iv, B.secs(l), 1, { edge: 0.34, drive: 1.5 });
  yield B.finish(bass, 0.42);

  const gtr = B.track();
  for (const b of bars) { for (const s of [2, 6, 10, 14]) B.chop(gtr, B.at(b, s), chord[form[b]].map((n) => n + 12), 0.13, B.human(1)); if (b % 4 === 1) B.chop(gtr, B.at(b, 15), chord[form[b]].map((n) => n + 12), 0.09, 0.6, 5200, true); }
  yield B.finish(gtr, 0.42);

  const clav = B.track();
  const lick: Line = [[0, 0, 0.9], [3, 0, 0.7], [4, 12, 0.7], [7, 10, 0.8], [9, 7, 0.7], [11, 5, 0.7], [12, 7, 1.4]];
  for (const b of bars) if (b % 4 !== 3) for (const [s, iv, l] of lick) B.clav(clav, B.at(b, s), root[form[b]] + 12 + (form[b] % 3 ? (iv === 10 ? 9 : iv) : iv), B.secs(l) + 0.05, B.human(1));
  yield B.finish(clav, 0.3);

  const org = B.track();
  for (const b of bars) for (const q of [0, 4, 8, 12]) for (const [s, l, g] of [[1, 0.7, 0.55], [2, 1, 1], [3, 0.7, 0.55]] as const) B.organ(org, B.at(b, q + s), chord[form[b]], B.secs(l), g);
  yield B.finish(org, 0.26);

  const brass = B.track();
  const calls: [number, number, number[], number][] = [[2, 4, [69, 65], 1.5], [2, 6, [72, 69], 1.5], [2, 8, [74, 69], 5], [3, 6, [72, 67], 1.5], [3, 8, [67, 64], 4], [6, 4, [69, 65], 1.5], [6, 6, [72, 69], 1.5], [6, 8, [77, 74], 3], [6, 12, [74, 69], 3], [7, 0, [72, 67], 6],
    [8, 0, [74, 70, 65], 6], [8, 8, [74, 70, 65], 1.4], [8, 10, [74, 70, 65], 1.4], [9, 0, [72, 67, 64], 6], [10, 0, [69, 65, 62], 10], [12, 0, [74, 70, 65], 6], [12, 8, [77, 74, 70], 4], [13, 0, [76, 72, 67], 6], [13, 8, [72, 67, 64], 4], [14, 0, [74, 69, 65], 12]];
  for (const [b, s, n, l] of calls) B.horns(brass, B.at(b, s), n, B.secs(l), 0.5);
  yield B.finish(brass, 0.4);
}

// ---------------------------------------------------------------- 1974: slow, minor and eastern, with hand drums
function* fareast(fs: number): Generator<Float32Array> {
  const B = new Band(fs, 68, 16, 0.24, 7402), bars = [...Array(16).keys()];
  const form = [0, 0, 1, 0, 2, 3, 1, 0, 0, 0, 1, 0, 2, 3, 0, 0], root = [28, 33, 36, 35]; // Em Am C Bm
  const chord = [[59, 64, 67], [57, 60, 64], [60, 64, 67], [59, 62, 66]];
  const kit = B.track();
  for (const b of bars) {
    B.hits('....X.......X...', (s, g) => { B.drum(kit, B.at(b, s), B.human(g), { f: 46, bend: 2.5, fall: 42, decay: 9, click: 0.2 }); B.rim(kit, B.at(b, s), 0.75 * g); });
    B.hits('x.X.x.Xox.X.x.Xo', (s, g) => B.hat(kit, B.at(b, s), 0.13 * B.human(g), 60));
    if (b % 8 === 7) [[8, 230], [9, 230], [11, 180], [13, 135], [14, 135]].forEach(([s, f]) => B.drum(kit, B.at(b, s), 0.55, { f, bend: 1, fall: 30, decay: 13, click: 0.1 }));
  }
  yield B.finish(kit, 0.75);

  const hand = B.track(); // the heartbeat, and a higher drum talking over it
  for (const b of bars) {
    B.hits('X.x.....X.x.....', (s, g) => B.drum(hand, B.at(b, s), B.human(g), { f: 82, bend: 0.7, fall: 30, decay: 9, click: 0.12 }));
    B.hits(['...x..xo...x.xx.', '...x..x....xo.x.', '..xo..x...x..xxo', '...x.xx.o.xxo.x.'][b % 4], (s, g) => B.drum(hand, B.at(b, s), 0.55 * B.human(g), { f: 205 + 35 * (s % 3), bend: 0.45, fall: 45, decay: 19, click: 0.35 }));
  }
  yield B.finish(hand, 0.42);

  const bass = B.track();
  const a: Line = [[0, 0, 3.2], [6, 12, 1.4], [8, 10, 1.6], [10, 7, 1.6], [12, 12, 2.8]], c: Line = [[2, 0, 1.7], [4, 0, 2.6], [8, 7, 1.7], [10, 5, 1.6], [12, 3, 1.6], [14, 2, 1.6]], d: Line = [[0, 0, 3], [4, 0, 1.6], [6, 4, 1.6], [8, 7, 4]], e: Line = [[0, 0, 3], [4, 0, 1.6], [6, 3, 1.6], [8, 7, 2.4], [12, 3, 1.6], [14, 1, 1.5]];
  for (const b of bars) for (const [s, iv, l] of form[b] === 2 ? d : form[b] === 3 ? e : b % 2 ? c : a) B.bass(bass, B.at(b, s), root[form[b]] + iv, B.secs(l), 1, { edge: 0.42, drive: 1.35 });
  yield B.finish(bass, 0.44);

  const pno = B.track();
  for (const b of bars) for (const s of [2, 6, 10, 14]) B.piano(pno, B.at(b, s), chord[form[b]], 0.2, B.human(s === 6 ? 0.85 : 1));
  yield B.finish(pno, 0.4);

  const pick = B.track(); // muted single notes, doubling the bass an octave or two up
  for (const b of bars) for (const [s, iv] of b % 2 ? [[2, 0], [4, 0], [6, 3], [8, 7], [10, 5], [12, 3]] : [[0, 0], [3, 7], [6, 12], [8, 10], [10, 7]]) B.pluck(pick, B.at(b, s), root[form[b]] + (root[form[b]] < 30 ? 24 : 12) + (form[b] === 2 ? (iv === 3 ? 4 : iv === 10 ? 9 : iv) : iv), 0.17, B.human(1), { bright: 2600, ring: 0.5, pick: 0.12 });
  yield B.finish(pick, 0.3);

  const org = B.track();
  for (const b of bars) B.organ(org, B.at(b, 0), chord[form[b]].map((n) => n - 12), B.secs(15.6), 0.6, [1, 0.35, 0.5, 0.08, 0.1]);
  yield B.finish(org, 0.17);

  const mel = B.track(); // E minor with a raised seventh now and then
  const tune: [number, number, number, number, number?][] = [[0, 4, 76, 3], [0, 8, 79, 1.7], [0, 10, 78, 1.7], [0, 12, 76, 5], [1, 4, 75, 1.7], [1, 6, 76, 1.7], [1, 8, 71, 6], [2, 4, 72, 3], [2, 8, 76, 1.7], [2, 10, 74, 1.7], [2, 12, 72, 1.8], [2, 14, 69, 1.8], [3, 0, 71, 8, 69],
    [4, 4, 79, 3], [4, 8, 76, 1.7], [4, 10, 79, 1.7], [4, 12, 84, 4, 83], [5, 2, 83, 2], [5, 4, 81, 1.8], [5, 6, 78, 1.8], [5, 8, 74, 5], [6, 4, 76, 1.8], [6, 6, 72, 1.8], [6, 8, 69, 3], [6, 12, 72, 1.8], [6, 14, 71, 1.8], [7, 0, 64, 9, 66],
    [9, 8, 71, 1.7], [9, 10, 76, 1.7], [9, 12, 78, 1.8], [9, 14, 79, 1.8], [10, 0, 81, 6], [10, 8, 79, 1.7], [10, 10, 76, 1.7], [10, 12, 72, 3], [11, 0, 76, 9, 75], [14, 4, 71, 1.7], [14, 6, 75, 1.7], [14, 8, 76, 10]];
  for (const [b, s, n, l, from] of tune) B.reed(mel, B.at(b, s), n, B.secs(l), 1, from);
  yield B.finish(mel, 0.42);

  const fl = B.track(); // answers in the gaps
  for (const [b, s, n, l] of [[3, 10, 83, 1.6], [3, 12, 86, 1.6], [3, 14, 88, 6], [7, 10, 88, 1.6], [7, 12, 87, 1.6], [7, 14, 83, 6], [8, 6, 79, 1.6], [8, 8, 83, 6], [11, 10, 83, 1.6], [11, 12, 79, 1.6], [11, 14, 76, 4], [12, 4, 88, 8], [13, 4, 86, 3], [13, 8, 83, 6], [15, 6, 83, 1.6], [15, 8, 79, 1.6], [15, 10, 76, 5]] as const) B.flute(fl, B.at(b, s), n, B.secs(l), 1);
  yield B.finish(fl, 0.32);
}

// ---------------------------------------------------------------- 1986: digital
function* digital(fs: number): Generator<Float32Array> {
  const B = new Band(fs, 88, 16, 0, 8603), bars = [...Array(16).keys()];
  const form = [0, 0, 1, 0, 0, 0, 1, 0, 2, 1, 0, 0, 2, 1, 3, 0], root = [31, 29, 27, 26]; // Gm F Eb Dm
  const chord = [[62, 67, 70], [60, 65, 69], [63, 67, 70], [62, 65, 69]];
  const kick = B.track(), sn = B.track(), hh = B.track();
  for (const b of bars) {
    B.hits(b % 4 === 3 ? 'X.....x.X.....x.' : 'X.....x.X.......', (s, g) => B.drum(kick, B.at(b, s), g, { f: 52, bend: 1.7, fall: 55, decay: 12, click: 0.5 }));
    B.hits(b % 8 === 7 ? '....X.....x.Xxxx' : '....X.......X...', (s, g) => { B.snare(sn, B.at(b, s), g, { f: 232, tone: 0.5, snap: 0.95, decay: 17, hp: 900 }); });
    B.hits('...x..x....x..x.', (s, g) => B.rim(sn, B.at(b, s), 0.4 * g, 2300));
    B.hits('x.x.x.x.x.x.x.x.', (s, g) => B.hat(hh, B.at(b, s), s % 4 === 2 ? g : 0.6 * g, 70)); B.hits('..............X.', (s, g) => { if (b % 2) B.hat(hh, B.at(b, s), g, 14); });
  }
  yield B.finish(kick, 0.75); yield B.finish(sn, 0.55); yield B.finish(hh, 0.16);

  const bass = B.track();
  const one: Line = [[0, 0, 1.6], [3, 0, 0.8], [4, 12, 0.8], [6, 10, 1.4], [8, 7, 1.6], [11, 5, 0.8], [12, 7, 1.4], [14, 3, 1.4]], two: Line = [[0, 0, 1.6], [3, 0, 0.8], [6, 0, 1.4], [8, 7, 1.6], [10, 12, 1.4], [12, 7, 1.4], [14, 5, 1.4]];
  for (const b of bars) for (const [s, iv, l] of form[b] % 3 === 0 && b % 2 === 0 ? one : two) B.digibass(bass, B.at(b, s), root[form[b]] + (root[form[b]] < 29 ? 12 : 0) + iv, B.secs(l), 1);
  yield B.finish(bass, 0.44);

  const skank = B.track();
  for (const b of bars) { for (const s of [2, 6, 10, 14]) B.stab(skank, B.at(b, s), chord[form[b]], 0.16, 1, 5200, 26); if (b % 4 === 2) B.stab(skank, B.at(b, 15), chord[form[b]], 0.1, 0.6, 5200, 30); }
  yield B.finish(skank, 0.36);

  const bells = B.track(); // glassy two-operator chimes
  const chime = (b: number, s: number, n: number, l: number) => { const f = hz(n); B.add(bells, B.at(b, s), B.secs(l), 1, (t) => Math.sin(TAU * f * t + 2.4 * Math.exp(-t * 7) * Math.sin(TAU * f * 3.5 * t)) * Math.exp(-t * 3.4) * Math.min(1, t * 900)); };
  const home = [[0, 79], [3, 82], [6, 86], [10, 84], [12, 82], [16, 79], [19, 74], [22, 77], [26, 79]], away = [[0, 75], [3, 79], [6, 82], [10, 84], [12, 82], [16, 77], [19, 81], [22, 84], [26, 81]];
  for (const p of [0, 4, 8, 12]) for (const [s, n] of p < 8 ? home : away) chime(p, s, n, 5);
  yield B.finish(bells, 0.26);

  const lead = B.track();
  for (const [b, s, n, l, from] of [[2, 0, 72, 1.6], [2, 3, 72, 0.8], [2, 4, 74, 1.6], [2, 7, 72, 0.8], [2, 8, 69, 3], [3, 0, 70, 1.6], [3, 3, 67, 0.8], [3, 4, 67, 4], [6, 0, 77, 1.6], [6, 3, 77, 0.8], [6, 4, 74, 1.6], [6, 7, 72, 0.8], [6, 8, 74, 3], [7, 0, 70, 1.6], [7, 3, 72, 0.8], [7, 4, 67, 5, 72], [10, 0, 79, 3, 74], [10, 6, 77, 1.5], [10, 8, 74, 3], [11, 0, 70, 1.6], [11, 2, 72, 1.6], [11, 4, 74, 6], [14, 0, 74, 1.6], [14, 3, 77, 0.8], [14, 4, 81, 4, 77], [15, 0, 79, 8, 81]] as [number, number, number, number, number?][]) B.chip(lead, B.at(b, s), n, B.secs(l), 1, from);
  yield B.finish(lead, 0.3);

  const fx = B.track(); // synth toms and a laser zap, made for throwing
  for (const b of bars) {
    if (b % 4 === 3) [[9, 260], [10, 260], [12, 190], [13, 190], [14, 130]].forEach(([s, f]) => B.drum(fx, B.at(b, s), 0.8, { f, bend: 3.2, fall: 14, decay: 9 }));
    if (b % 8 === 1) { let p = 0; B.add(fx, B.at(b, 8), 0.5, 0.55, (t) => { p += (240 + 3400 * Math.exp(-t * 11)) / fs; return Math.sign(Math.sin(TAU * p)) * 0.6 * Math.exp(-t * 7); }); }
  }
  yield B.finish(fx, 0.42);
}

// ---------------------------------------------------------------- 1993: steppers, four to the floor
function* steppers(fs: number): Generator<Float32Array> {
  const B = new Band(fs, 140, 32, 0, 9304), bars = [...Array(32).keys()];
  const form = bars.map((b) => [0, 0, 0, 0, 1, 2, 0, 0, 0, 0, 0, 0, 1, 2, 3, 3][(b >> 1) % 16]), root = [36, 32, 34, 31]; // Cm Ab Bb Gm
  const chord = [[63, 67, 72], [63, 68, 72], [62, 65, 70], [62, 67, 70]];
  const kick = B.track(), sn = B.track(), hh = B.track();
  for (const b of bars) {
    B.hits('X...X...X...X...', (s, g) => B.drum(kick, B.at(b, s), g, { f: 46, bend: 2.9, fall: 48, decay: 10, click: 0.3 }));
    B.hits('........X.......', (s, g) => { B.snare(sn, B.at(b, s), g, { f: 205, tone: 0.45, snap: 0.8, decay: 15, hp: 1500 }); B.rim(sn, B.at(b, s), 0.5, 1500); });
    B.hits(b % 4 === 3 ? '...x..x......xox' : b % 2 ? '...x..x.....x...' : '...x..x.........', (s, g) => B.rim(sn, B.at(b, s), 0.42 * g, 2050));
    B.hits('..X...X...X...X.', (s, g) => B.hat(hh, B.at(b, s), g, 20)); B.hits('xoxoxoxoxoxoxoxo', (s, g) => B.shaker(hh, B.at(b, s), 0.75 * B.human(g)));
  }
  yield B.finish(kick, 0.78); yield B.finish(sn, 0.45); yield B.finish(hh, 0.17);

  const bass = B.track(); // two-bar phrases, very low
  const deep: Line = [[0, 0, 5], [6, 0, 1.8], [8, 3, 3.6], [12, 5, 3.4], [16, 7, 5.2], [22, 5, 1.8], [24, 3, 3.6], [28, -2, 3.4]], roll: Line = [[0, 0, 3.6], [4, 0, 1.8], [6, 0, 1.8], [10, 7, 1.8], [12, 7, 3.4], [16, 0, 3.6], [20, 0, 1.8], [22, 0, 1.8], [26, 4, 1.8], [28, 5, 3.4]];
  for (let b = 0; b < 32; b += 2) for (const [s, iv, l] of form[b] === 1 || form[b] === 2 ? roll : deep) B.bass(bass, B.at(b, s), root[form[b]] + iv, B.secs(l), 1, { edge: 0.2, drive: 1.7, from: iv === 7 ? root[form[b]] + 5 : undefined });
  yield B.finish(bass, 0.4);

  const skank = B.track(), bub = B.track();
  for (const b of bars) {
    for (const s of [4, 12]) { B.stab(skank, B.at(b, s), chord[form[b]], 0.24, 0.8, 3600, 17); B.chop(skank, B.at(b, s), chord[form[b]].map((n) => n + 12), 0.12, 0.5); }
    for (const q of [0, 8]) for (const [s, l, g] of [[2, 1.4, 0.6], [4, 2, 1], [6, 1.4, 0.6]] as const) B.organ(bub, B.at(b, q + s), chord[form[b]].map((n) => n - 12), B.secs(l), g, [1, 0.5, 0.4]);
  }
  yield B.finish(skank, 0.4); yield B.finish(bub, 0.26);

  const pad = B.track();
  for (let b = 0; b < 32; b += 2) B.pad(pad, B.at(b, 0), [...chord[form[b]], chord[form[b]][0] - 12], B.secs(32.5), 0.5);
  yield B.finish(pad, 0.2);

  const fl = B.track();
  for (const [b, s, n, l] of [[2, 0, 79, 6], [2, 8, 75, 3], [2, 12, 77, 3], [3, 0, 79, 10], [6, 0, 82, 6], [6, 8, 79, 3], [6, 12, 77, 3], [7, 0, 75, 5], [7, 8, 72, 7], [8, 0, 75, 6], [8, 8, 72, 6], [9, 0, 80, 10], [10, 0, 77, 6], [10, 8, 74, 6], [11, 0, 82, 10], [12, 4, 84, 11], [13, 4, 82, 3], [13, 8, 79, 7], [18, 0, 79, 3], [18, 4, 79, 3], [18, 8, 84, 7], [19, 4, 82, 3], [19, 8, 79, 7], [24, 0, 84, 10], [25, 0, 80, 10], [26, 0, 82, 10], [27, 0, 77, 10], [28, 0, 79, 6], [28, 8, 82, 6], [29, 0, 86, 14], [30, 8, 82, 3], [30, 12, 80, 3], [31, 0, 79, 9]] as const) B.flute(fl, B.at(b, s), n, B.secs(l), 1);
  yield B.finish(fl, 0.36);
}

// ---------------------------------------------------------------- Heavyweight steppers, one: brass and pressure
function* shaker(fs: number, bpm: number): Generator<Float32Array> {
  const B = new HeavyBand(fs, bpm, 32, 0, 1481), bars = [...Array(32).keys()];
  const form = bars.map((b) => [0, 0, 1, 2, 0, 0, 1, 0][b >> 2]), root = [29, 37, 39]; // Fm Db Eb
  const chord = [[60, 65, 68], [61, 65, 68], [58, 63, 67]];
  const kick = B.track(), sn = B.track(), hh = B.track();
  for (const b of bars) {
    B.hits(b % 16 === 15 ? 'X...X...X.......' : 'X...X...X...X...', (s, g) => B.hardKick(kick, B.at(b, s), g, { f: 47, drive: 2.8, decay: 8.5 }));
    B.hits(b % 8 === 7 ? '........X.x.XxXX' : '........X.......', (s, g) => { B.snare(sn, B.at(b, s), g, { f: 196, tone: 0.6, snap: 1, decay: 13, hp: 1100 }); });
    B.hits(b % 2 ? '...o..o......o..' : '...o..o...o.....', (s, g) => B.rim(sn, B.at(b, s), g, 1900));
    B.hits('..X...X...X...X.', (s, g) => B.hat(hh, B.at(b, s), g, 13)); B.hits('xoxoxoxoxoxoxoxo', (s, g) => B.hat(hh, B.at(b, s), 0.4 * B.human(g), 75));
    if (b % 16 === 0) B.crash(hh, B.at(b, 0), 1.2);
  }
  yield B.finish(kick, 0.78); yield B.finish(sn, 0.5); yield B.finish(hh, 0.2);

  const sub = B.track(), mid = B.track();
  const low: Line = [[0, 0, 2.6], [3, 0, 2.2], [6, 3, 1.7], [8, 5, 3.2], [12, 3, 3], [16, 0, 2.6], [19, 0, 2.2], [22, 7, 1.7], [24, 5, 3.2], [28, 3, 3]], up: Line = [[0, 0, 2.6], [3, 0, 2.2], [6, 0, 1.7], [8, -5, 3.2], [12, 0, 3], [16, 0, 2.6], [19, 0, 2.2], [22, 0, 1.7], [24, -5, 3.2], [28, -3, 3]];
  for (let b = 0; b < 32; b += 2) for (const [s, iv, l] of form[b] ? up : low) { const n = root[form[b]] + iv; B.sub(sub, B.at(b, s), n < 28 ? n + 12 : n, B.secs(l), 1); B.grit(mid, B.at(b, s), n + 12, B.secs(l * 0.85), 1, { cut: 260, open: 1500, drive: 3 }); }
  yield B.finish(B.duck(sub, 0.75), 0.46); yield B.finish(B.duck(mid, 0.6), 0.36);

  const sk = B.track();
  for (const b of bars) { for (const s of [4, 12]) B.stab(sk, B.at(b, s), chord[form[b]].map((n) => n + 12), 0.2, 1, 5200, 19); if (b % 4 === 3) B.rave(sk, B.at(b, 14), chord[form[b]], 0.3, 0.7); }
  yield B.finish(sk, 0.38);

  const br = B.track(); // fanfare in thirds, then space for the echo
  for (const [b, s, n, l] of [[4, 0, [72, 68], 3], [4, 4, [72, 68], 1.6], [4, 6, [75, 72], 1.6], [4, 8, [77, 72], 6.5], [5, 0, [75, 72], 3], [5, 4, [72, 68], 3], [5, 8, [68, 65], 3], [5, 12, [70, 67], 3], [6, 0, [72, 68, 65], 10], [8, 0, [77, 73, 68], 6], [8, 8, [77, 73, 68], 1.6], [8, 10, [77, 73, 68], 1.6], [10, 0, [80, 77, 73], 6], [12, 0, [79, 75, 70], 6], [12, 8, [79, 75, 70], 1.6], [12, 10, [79, 75, 70], 1.6], [14, 0, [82, 79, 75], 6], [14, 8, [79, 75, 70], 6],
    [20, 0, [77, 72], 3], [20, 4, [77, 72], 1.6], [20, 6, [80, 77], 1.6], [20, 8, [84, 80], 6.5], [21, 0, [82, 77], 3], [21, 4, [80, 77], 3], [21, 8, [77, 72], 3], [21, 12, [75, 72], 3], [22, 0, [77, 72, 68], 10], [24, 0, [80, 77, 73], 6], [24, 8, [80, 77, 73], 1.6], [24, 10, [80, 77, 73], 1.6], [26, 0, [77, 73, 68], 10], [28, 0, [77, 72, 68], 1.6], [28, 3, [77, 72, 68], 1.6], [28, 6, [77, 72, 68], 1.6], [30, 0, [80, 77, 72], 10]] as [number, number, number[], number][]) B.horns(br, B.at(b, s), n, B.secs(l), 1);
  yield B.finish(br, 0.44);

  const fx = B.track();
  for (const b of bars) { if (b % 8 === 3) B.alarm(fx, B.at(b, 0), 72, 77, B.secs(15), 0.55, bpm / 60); if (b % 4 === 1) B.clang(fx, B.at(b, 10), 0.8); if (b % 8 === 6) for (const [s, f] of [[8, 240], [10, 200], [11, 200], [13, 150], [14, 110]]) B.drum(fx, B.at(b, s), 0.8, { f, bend: 2.2, fall: 16, decay: 9 }); }
  yield B.finish(fx, 0.4);
}

// ---------------------------------------------------------------- Two: dark, minimal, wobbling
function* chamber(fs: number, bpm: number): Generator<Float32Array> {
  const B = new HeavyBand(fs, bpm, 32, 0, 1422), bars = [...Array(32).keys()], beat = bpm / 60;
  const form = bars.map((b) => [0, 0, 0, 1, 0, 0, 2, 1][b >> 2]), root = [38, 34, 31]; // Dm Bb Gm
  const chord = [[62, 65, 69], [62, 65, 70], [62, 67, 70]];
  const kick = B.track(), sn = B.track(), pc = B.track();
  for (const b of bars) {
    B.hits('X...X...X...X...', (s, g) => B.hardKick(kick, B.at(b, s), g, { f: 44, drive: 3.6, decay: 7.5 }));
    B.hits(b % 8 === 7 ? '........X.....Xx' : '........X.......', (s, g) => { B.snare(sn, B.at(b, s), g, { f: 172, tone: 0.8, snap: 0.7, decay: 11, hp: 800 }); B.clang(sn, B.at(b, s), 0.16 * g, 520); });
    B.hits('..X...X...X...X.', (s, g) => B.hat(pc, B.at(b, s), g, 24)); B.hits(['..o.xo.o..o.xo.x', '..o.xo.o.xo..o.x'][b % 2], (s, g) => B.shaker(pc, B.at(b, s), 0.8 * B.human(g))); B.hits(b % 4 === 2 ? '...x..x..x..x.x.' : '...x..x.........', (s, g) => B.rim(pc, B.at(b, s), 0.35 * g, 2600));
  }
  yield B.finish(kick, 0.78); yield B.finish(sn, 0.48); yield B.finish(pc, 0.2);

  const sub = B.track(), wob = B.track();
  const line: Line = [[0, 0, 7], [8, 0, 3.4], [12, 3, 3.4], [16, 0, 7], [24, -2, 3.4], [28, -5, 3.4]], maj: Line = [[0, 0, 7], [8, 0, 3.4], [12, 4, 3.4], [16, 0, 7], [24, 0, 3.4], [28, 2, 3.4]], sol: Line = [[0, 0, 7], [8, 0, 3.4], [12, 3, 3.4], [16, 0, 7], [24, 7, 3.4], [28, 3, 3.4]];
  for (let b = 0; b < 32; b += 2) (form[b] === 1 ? maj : form[b] === 2 ? sol : line).forEach(([s, iv, l], i) => { const n = root[form[b]] + iv; B.sub(sub, B.at(b, s), n, B.secs(l), 1); B.grit(wob, B.at(b, s), n + (n < 36 ? 12 : 0), B.secs(l), 1, { cut: 170, open: 2300, drive: 3.4, res: 2.6, wob: beat * [1.5, 1, 3, 1.5, 2, 3][(i + (b >> 1) % 3) % 6] }); }); // the sweep keeps changing speed
  yield B.finish(B.duck(sub, 0.8), 0.46); yield B.finish(B.duck(wob, 0.55), 0.36);

  const sk = B.track();
  for (const b of bars) for (const s of [4, 12]) if (b % 8 !== 7) { B.stab(sk, B.at(b, s), chord[form[b]], 0.17, 1, 3000, 24); B.organ(sk, B.at(b, s), chord[form[b]], 0.09, 0.12); }
  yield B.finish(sk, 0.36);

  const ac = B.track(); // arrives in the second half of each sixteen bars
  const riff: [number, number, boolean][] = [[0, 0, true], [2, 0, false], [3, 12, false], [5, 0, false], [6, 3, true], [8, 0, false], [10, 10, true], [11, 12, false], [13, 7, false], [14, 3, false]];
  for (const b of bars) if (b % 16 >= 8 || b % 4 === 3) { let was = 0; for (const [s, iv, acc] of riff) { const n = (form[b] ? root[form[b]] + 24 : 50) + (form[b] === 1 ? { 3: 4, 10: 9 }[iv] ?? iv : iv); B.acid(ac, B.at(b, s), n, B.secs(s === 3 || s === 11 ? 1.9 : 0.9), 1, acc, s === 3 || s === 11 ? was : undefined); was = n; } }
  yield B.finish(ac, 0.32);

  const fx = B.track();
  for (const b of bars) {
    if (b % 8 === 0) B.clang(fx, B.at(b, 0), 1, 190); if (b % 4 === 2) B.clang(fx, B.at(b, 6), 0.6, 415);
    if (b % 16 === 6) B.alarm(fx, B.at(b, 0), 69, 74, B.secs(30), 0.5, beat / 2);
    if (b % 16 === 14) { const h = new Svf(); B.add(fx, B.at(b, 0), B.secs(31), 0.7, (t) => { const k = t / B.secs(31); h.set(300 + 6500 * k * k, 2, fs); h.tick(B.noise.next()); return (h.low - 0.5 * h.high) * 0.25 * k; }); } // wind before the drop
  }
  yield B.finish(fx, 0.4);
}

// ---------------------------------------------------------------- Three: marching, melodic, relentless
function* marching(fs: number, bpm: number): Generator<Float32Array> {
  const B = new HeavyBand(fs, bpm, 32, 0, 1503), bars = [...Array(32).keys()];
  const form = bars.map((b) => [0, 1, 2, 0, 0, 1, 2, 3, 1, 2, 0, 0, 1, 2, 3, 0][b >> 1]), root = [31, 39, 41, 38]; // Gm Eb F Dm
  const chord = [[62, 67, 70], [63, 67, 70], [60, 65, 69], [62, 65, 69]];
  const kick = B.track(), sn = B.track(), hh = B.track();
  for (const b of bars) {
    B.hits(b % 8 === 7 ? 'X...X...X.X.X.X.' : 'X...X...X...X...', (s, g) => B.hardKick(kick, B.at(b, s), g, { f: 49, drive: 2.4, decay: 9.5 }));
    B.hits(['..oo..o.X.o.oo.o', '..oo..o.X.o.x.oo', '..oo..o.X.o.oo.o', 'o.ooxoo.X.ooxxxX'][b % 4], (s, g) => B.snare(sn, B.at(b, s), B.human(g), { f: 214, tone: 0.45, snap: 0.95, decay: g > 0.9 ? 15 : 27, hp: 1500 })); // the parade ground
    B.hits('..X...X...X...X.', (s, g) => B.hat(hh, B.at(b, s), g, 11)); B.hits('x.x.x.x.x.x.x.x.', (s, g) => B.shaker(hh, B.at(b, s), 0.7 * B.human(g))); if (b % 8 === 0) B.crash(hh, B.at(b, 0), 1);
  }
  yield B.finish(kick, 0.78); yield B.finish(sn, 0.48); yield B.finish(hh, 0.19);

  const sub = B.track(), mid = B.track();
  const roll: Line = [[0, 0, 1.7], [2, 0, 1.7], [6, 0, 1.7], [8, 3, 1.7], [10, 5, 1.7], [12, 7, 3.4], [16, 0, 1.7], [18, 0, 1.7], [22, 0, 1.7], [24, 7, 1.7], [26, 5, 1.7], [28, 3, 3.4]], rise: Line = [[0, 0, 1.7], [2, 0, 1.7], [6, 0, 1.7], [8, -5, 1.7], [10, -5, 1.7], [12, 0, 3.4], [16, 0, 1.7], [18, 0, 1.7], [22, 0, 1.7], [24, -5, 1.7], [26, -5, 1.7], [28, 0, 3.4]];
  for (let b = 0; b < 32; b += 2) for (const [s, iv, l] of form[b] === 0 ? roll : rise) { const n = root[form[b]] + iv; B.sub(sub, B.at(b, s), n, B.secs(l), 1); B.grit(mid, B.at(b, s), n + (n < 36 ? 12 : 0), B.secs(l * 0.9), 1, { cut: 330, open: 900, drive: 2.5, res: 1.2 }); }
  yield B.finish(B.duck(sub, 0.7), 0.46); yield B.finish(B.duck(mid, 0.6), 0.34);

  const sk = B.track();
  for (const b of bars) for (const s of [4, 12]) { B.chop(sk, B.at(b, s), chord[form[b]].map((n) => n + 12), 0.13, 1); B.stab(sk, B.at(b, s), chord[form[b]], 0.16, 0.5, 4200, 22); }
  yield B.finish(sk, 0.4);

  const tp = B.track(); // a tune to march to, in octaves
  for (const [b, s, n, l] of [[0, 0, 67, 5], [0, 6, 70, 1.6], [0, 8, 74, 6], [1, 0, 72, 3], [1, 4, 70, 3], [1, 8, 67, 6.5], [2, 0, 75, 5], [2, 6, 74, 1.6], [2, 8, 70, 6], [3, 0, 67, 11], [4, 0, 69, 5], [4, 6, 72, 1.6], [4, 8, 77, 6], [5, 0, 76, 3], [5, 4, 72, 3], [5, 8, 69, 6], [6, 0, 70, 5], [6, 6, 69, 1.6], [6, 8, 67, 14], [16, 0, 79, 5], [16, 6, 77, 1.6], [16, 8, 75, 6], [17, 0, 74, 3], [17, 4, 75, 3], [17, 8, 79, 6], [18, 0, 77, 5], [18, 6, 75, 1.6], [18, 8, 72, 6], [19, 0, 69, 11], [20, 0, 70, 5], [20, 6, 72, 1.6], [20, 8, 74, 6], [21, 0, 79, 11], [28, 0, 77, 3], [28, 4, 77, 1.6], [28, 6, 76, 1.6], [28, 8, 74, 6], [29, 0, 69, 11], [30, 0, 70, 5], [30, 6, 69, 1.6], [30, 8, 67, 14]] as const) B.horns(tp, B.at(b, s), [n, n - 12], B.secs(l), 1);
  yield B.finish(tp, 0.42);

  const ch = B.track();
  for (let b = 0; b < 32; b += 2) B.pad(ch, B.at(b, 0), [...chord[form[b]], chord[form[b]][0] - 12], B.secs(32.5), 0.5);
  yield B.finish(ch, 0.22);
}

type Tune = readonly (readonly [bar: number, step: number, note: number, len: number])[];

// ---------------------------------------------------------------- Acoustic roots steppers: nylon guitar and hand percussion
function* sierra(fs: number): Generator<Float32Array> {
  const B = new HeavyBand(fs, 130, 32, 0, 1301), bars = [...Array(32).keys()];
  const form = bars.map((b) => (b >> 3 === 2 ? [4, 0, 2, 3] : [0, 1, 2, 3])[(b >> 1) % 4]), root = [33, 31, 29, 28, 38]; // Am G F E Dm
  const gtr = [[57, 60, 64, 69], [55, 59, 62, 67], [53, 57, 60, 65], [52, 56, 59, 64], [50, 57, 62, 65]], keys = [[60, 64, 69], [59, 62, 67], [60, 65, 69], [59, 64, 68], [62, 65, 69]];
  const kick = B.track(), rim = B.track(), hand = B.track(), wood = B.track();
  for (const b of bars) {
    B.hits(b % 16 === 15 ? 'X...X...X.......' : 'X...X...X...X...', (s, g) => B.drum(kick, B.at(b, s), g, { f: 47, bend: 2.2, fall: 38, decay: 9.5, click: 0.16 }));
    B.hits(b % 8 === 7 ? '........X..x.xXx' : '........X.......', (s, g) => { B.rim(rim, B.at(b, s), g, 1650); B.snare(rim, B.at(b, s), 0.45 * g, { f: 190, tone: 0.5, snap: 0.6, decay: 17, hp: 1600 }); });
    B.hits(['X..o..X...x.X.o.', 'X..o..X.o.x.X.xx'][b % 2], (s, g) => B.palm(hand, B.at(b, s), B.human(g), s === 6 || s === 12 || s === 15, s === 10 ? 124 : 98)); // open, slap, open, slap
    B.hits('..o...o.o.o...oo', (s, g) => B.palm(hand, B.at(b, s), B.human(g), s % 4 === 2, 150));
    B.guiro(wood, B.at(b, 4), B.secs(1.7), 0.8); B.guiro(wood, B.at(b, 12), B.secs(1.7), 0.7); B.guiro(wood, B.at(b, 14), B.secs(0.8), 0.4);
    B.hits(b % 4 === 3 ? 'x..x..x...x.x...' : 'x..x..x.........', (s, g) => B.block(wood, B.at(b, s), 0.6 * g, s % 6 === 0 ? 860 : 1120));
  }
  yield B.finish(kick, 0.74); yield B.finish(rim, 0.46); yield B.finish(hand, 0.46); yield B.finish(wood, 0.26);

  const bass = B.track(); // even, patient notes, and air after them
  for (const b of bars) { const n = root[form[b]]; for (const [s, iv, l] of (b % 2 ? [[0, 0, 1.6], [2, 0, 1.6], [4, 0, 1.6], [6, 0, 1.6], [12, 7, 1.6], [14, 7, 1.6]] : [[0, 0, 1.6], [2, 0, 1.6], [4, 0, 1.6], [6, 0, 1.6], [10, 7, 1.6], [12, 12, 3]])) B.bass(bass, B.at(b, s), n + iv, B.secs(l), 1, { edge: 0.42, drive: 1.5 }); }
  yield B.finish(B.duck(bass, 0.45), 0.46);

  const sk = B.track();
  for (const b of bars) for (const s of [4, 12]) { B.piano(sk, B.at(b, s), keys[form[b]], 0.22, 0.6); B.chop(sk, B.at(b, s), keys[form[b]].map((n) => n + 12), 0.1, 0.8); }
  yield B.finish(sk, 0.38);

  const g = B.track(), nylon = { bright: 2900, ring: 1.5, pick: 0.24 };
  for (const b of bars) {
    const c = gtr[form[b]];
    if (b % 8 === 7) { [64, 65, 68, 71, 72, 71, 68, 65, 64, 62, 60, 59, 56].forEach((n, i) => B.pluck(g, B.at(b, i), n, 0.7, i % 4 ? 0.8 : 1, nylon)); continue; } // the run home
    if (b % 4 === 0) { B.strum(g, B.at(b, 0), c, 1.4, 0.6, nylon, 0.02); for (const [s, v] of [[6, 0.3], [7, 0.35], [8, 0.55]]) B.strum(g, B.at(b, s), s === 7 ? [...c].reverse() : c, 0.8, v, nylon, 0.006); }
    [[0, 0], [2, 2], [3, 3], [5, 1], [6, 2], [8, 3], [10, 2], [11, 1], [13, 2], [14, 3]].forEach(([s, k]) => { if (b % 4 || s > 8) B.pluck(g, B.at(b, s), c[k] + (b % 2 && k === 3 ? 12 : 0), 1, B.human(s ? 0.7 : 0.95), nylon); });
  }
  B.finish(g, 1.7); for (let i = 0; i < g.length; i++) g[i] = Math.tanh(g[i]); // evens out the picking
  yield B.finish(g, 0.46);

  const mel = B.track(); // sits out the first eight bars
  for (const [b, s, n, l] of [[8, 0, 76, 5.5], [8, 6, 74, 1.7], [8, 8, 72, 7], [9, 0, 69, 11], [10, 0, 71, 5.5], [10, 6, 72, 1.7], [10, 8, 74, 7], [11, 0, 71, 11], [12, 0, 72, 5.5], [12, 6, 71, 1.7], [12, 8, 69, 7], [13, 0, 65, 11], [14, 0, 68, 5.5], [14, 6, 71, 1.7], [14, 8, 76, 14],
    [18, 0, 72, 3], [18, 4, 74, 3], [18, 8, 76, 14], [22, 0, 71, 3], [22, 4, 72, 3], [22, 8, 71, 14],
    [24, 0, 81, 5.5], [24, 6, 79, 1.7], [24, 8, 76, 7], [25, 0, 72, 11], [26, 0, 79, 5.5], [26, 6, 76, 1.7], [26, 8, 74, 7], [27, 0, 71, 11], [28, 0, 77, 5.5], [28, 6, 76, 1.7], [28, 8, 72, 7], [29, 0, 69, 11], [30, 0, 76, 5.5], [30, 6, 77, 1.7], [30, 8, 80, 7], [31, 0, 76, 13]] as Tune) B.reed(mel, B.at(b, s), n, B.secs(l), 1);
  yield B.finish(mel, 0.36);
}

// ---------------------------------------------------------------- Sound-system steppers: one bass line, round and round
function* temple(fs: number): Generator<Float32Array> {
  const B = new HeavyBand(fs, 124, 32, 0.05, 1241), bars = [...Array(32).keys()];
  const form = bars.map((b) => (b % 8 >= 6 ? 1 : 0)), chord = [[64, 67, 71], [64, 69, 72]]; // Em, Am
  const kick = B.track(), sn = B.track(), hh = B.track();
  for (const b of bars) {
    B.hits('X...X...X...X...', (s, g) => B.hardKick(kick, B.at(b, s), g, { f: 45, drive: 1.7, decay: 8 }));
    B.hits(b % 8 === 7 ? '........X..x..xx' : b % 4 === 3 ? '........X.....o.' : '........X.......', (s, g) => { B.snare(sn, B.at(b, s), g, { f: 182, tone: 0.7, snap: 0.75, decay: 12, hp: 1000 }); B.rim(sn, B.at(b, s), 0.4 * g, 1500); });
    B.hits('..X...X...X...X.', (s, g) => B.hat(hh, B.at(b, s), g, 15)); B.hits('x.ox.ox.x.ox.oxo', (s, g) => B.shaker(hh, B.at(b, s), 0.9 * B.human(g)));
  }
  yield B.finish(kick, 0.76); yield B.finish(sn, 0.48); yield B.finish(hh, 0.18);

  const bass = B.track();
  for (let b = 0; b < 32; b += 2) for (const [s, iv, l] of [[0, 0, 3.4], [4, 0, 1.6], [6, 0, 1.6], [8, 3, 3.4], [12, 5, 1.6], [14, 3, 1.6], [16, 0, 6], [24, 7, 3.4], [28, 5, 1.6], [30, 3, 1.6]]) { const n = 28 + (form[b] ? 5 : 0) + iv; B.sub(bass, B.at(b, s), n, B.secs(l), 0.8); B.bass(bass, B.at(b, s), n, B.secs(l), 0.35, { edge: 0.8, drive: 2 }); }
  yield B.finish(B.duck(bass, 0.6), 0.48);

  const sk = B.track(), bub = B.track();
  for (const b of bars) {
    for (const s of [4, 12]) { B.piano(sk, B.at(b, s), chord[form[b]], 0.2, 0.7); B.stab(sk, B.at(b, s), chord[form[b]].map((n) => n + 12), 0.14, 0.8, 3600, 24); }
    for (const s of [2, 3, 6, 10, 11, 14]) B.organ(bub, B.at(b, s), chord[form[b]].map((n) => n - 12), 0.085, s % 4 === 3 ? 0.6 : 1);
  }
  yield B.finish(sk, 0.38); yield B.finish(bub, 0.24);

  const mel = B.track(), call: Tune = [[0, 0, 71, 5.5], [0, 6, 72, 1.7], [0, 8, 71, 7], [1, 0, 67, 3.5], [1, 4, 66, 3.5], [1, 8, 64, 7], [4, 0, 71, 3.5], [4, 4, 75, 3.5], [4, 8, 76, 7], [5, 0, 72, 3.5], [5, 4, 71, 11], [6, 0, 69, 5.5], [6, 6, 72, 1.7], [6, 8, 76, 7], [7, 0, 72, 3.5], [7, 4, 69, 8]], reply: Tune = [[0, 0, 76, 5.5], [0, 6, 78, 1.7], [0, 8, 79, 7], [1, 0, 78, 3.5], [1, 4, 75, 3.5], [1, 8, 76, 7], [3, 8, 71, 1.7], [3, 10, 72, 1.7], [3, 12, 75, 3.5], [4, 0, 76, 12], [6, 0, 81, 5.5], [6, 6, 79, 1.7], [6, 8, 76, 7], [7, 0, 72, 3.5], [7, 4, 69, 8]];
  for (const [from, t] of [[0, call], [8, call], [16, reply], [24, call]] as const) for (const [b, s, n, l] of t) B.reed(mel, B.at(from + b, s), n, B.secs(l), 1);
  yield B.finish(mel, 0.36);

  const tom = B.track(); // heartbeat drum, and falling toms to throw
  for (const b of bars) {
    B.hits('X..X....X..X....', (s, g) => B.drum(tom, B.at(b, s), 0.5 * (s % 8 ? 0.6 : 1) * g, { f: 74, bend: 0.6, fall: 25, decay: 8 })); if (b % 2) B.hits('.....x.x....o.xx', (s, g) => B.palm(tom, B.at(b, s), 0.5 * B.human(g), true, 170));
    if (b % 8 === 3) for (const [s, f] of [[8, 260], [11, 205], [14, 150]]) B.drum(tom, B.at(b, s), 0.9, { f, bend: 3, fall: 11, decay: 7 });
  }
  yield B.finish(tom, 0.44);
}

// ---------------------------------------------------------------- Melodic digital steppers: plucked strings over a growling bass
function* lantern(fs: number): Generator<Float32Array> {
  const B = new HeavyBand(fs, 128, 32, 0, 1282), bars = [...Array(32).keys()], beat = 128 / 60;
  const form = bars.map((b) => [0, 1, 0, 2][(b >> 1) % 4]), root = [38, 34, 36], chord = [[62, 65, 69], [62, 65, 70], [60, 64, 67]]; // Dm Bb C
  const kick = B.track(), sn = B.track(), hh = B.track();
  for (const b of bars) {
    B.hits(b % 16 === 15 ? 'X...X...........' : 'X...X...X...X...', (s, g) => B.hardKick(kick, B.at(b, s), g, { f: 48, drive: 2.2, decay: 9.5 }));
    B.hits(b % 8 === 7 ? '........X...x.xx' : '........X.......', (s, g) => { for (const late of [0, 0.011, 0.021]) B.snare(sn, B.at(b, s) + Math.round(late * fs), 0.6 * g, { f: 230, tone: 0.3, snap: 1, decay: late ? 17 : 60, hp: 1300 }); }); // a clap
    B.hits('..X...X...X...X.', (s, g) => B.hat(hh, B.at(b, s), g, 18)); B.hits(['x.oox.oxx.oox.oo', 'x.oox.oxx.ooxoxo'][b % 2], (s, g) => B.hat(hh, B.at(b, s), 0.4 * B.human(g), 80));
  }
  yield B.finish(kick, 0.76); yield B.finish(sn, 0.44); yield B.finish(hh, 0.19);

  const sub = B.track(), wob = B.track();
  for (let b = 0; b < 32; b += 2) [[0, 0, 5.5], [6, 0, 1.6], [8, 0, 3.4], [12, 7, 3.4], [16, 0, 5.5], [22, 0, 1.6], [24, 7, 1.6], [26, 5, 1.6], [28, form[b] ? 4 : 3, 3.4]].forEach(([s, iv, l], i) => { const n = root[form[b]] + iv; B.sub(sub, B.at(b, s), n, B.secs(l), 1); if (b % 16 >= 4) B.grit(wob, B.at(b, s), n + 12, B.secs(l), 1, { cut: 210, open: 1700, drive: 2.6, res: 2.2, wob: beat * [1.5, 2, 3, 1.5, 1, 2, 3, 3, 1.5][i] }); });
  yield B.finish(B.duck(sub, 0.7), 0.46); yield B.finish(B.duck(wob, 0.5), 0.32);

  const sk = B.track();
  for (const b of bars) for (const s of [4, 12]) B.stab(sk, B.at(b, s), chord[form[b]].map((n) => n + 12), 0.18, 1, 4600, 20);
  yield B.finish(sk, 0.36);

  const ko = B.track(), string = { bright: 7500, ring: 1.3, pick: 0.1 };
  const riff: Tune = [[0, 0, 74, 0], [0, 3, 77, 0], [0, 6, 76, 0], [0, 8, 74, 0], [0, 11, 69, 0], [0, 14, 70, 0], [1, 0, 69, 0], [1, 6, 65, 0], [1, 8, 69, 0], [1, 12, 70, 0], [1, 14, 69, 0]], up: Tune = [[0, 0, 81, 0], [0, 3, 82, 0], [0, 6, 81, 0], [0, 8, 77, 0], [0, 11, 76, 0], [0, 14, 77, 0], [1, 0, 74, 0], [1, 6, 76, 0], [1, 8, 77, 0], [1, 11, 76, 0], [1, 14, 74, 0]], cad: Tune = [[0, 0, 72, 0], [0, 3, 76, 0], [0, 6, 79, 0], [0, 8, 76, 0], [0, 11, 72, 0], [0, 14, 74, 0], [1, 0, 76, 0], [1, 6, 72, 0], [1, 8, 67, 0], [1, 12, 72, 0]];
  for (let b = 0; b < 32; b += 2) for (const [bb, s, n] of form[b] === 2 ? cad : b % 16 >= 8 ? up : riff) { B.pluck(ko, B.at(b + bb, s), n, 1.3, s ? 0.8 : 1, string); if (s === 0 || s === 8) B.pluck(ko, B.at(b + bb, s), n - 12, 1.3, 0.5, string); }
  B.finish(ko, 3); for (let i = 0; i < ko.length; i++) ko[i] = Math.tanh(ko[i]);
  yield B.finish(ko, 0.4);

  const air = B.track(); // long flute notes, and chimes far away
  for (const [b, s, n, l] of [[8, 0, 81, 14], [9, 0, 77, 14], [10, 0, 74, 28], [12, 0, 81, 7], [12, 8, 82, 7], [13, 0, 81, 14], [14, 0, 79, 28], [20, 0, 77, 14], [21, 0, 76, 7], [21, 8, 74, 7], [22, 0, 72, 28], [24, 0, 86, 14], [25, 0, 81, 14], [26, 0, 82, 28], [28, 0, 81, 7], [28, 8, 77, 7], [29, 0, 74, 14], [30, 0, 76, 26]] as Tune) B.flute(air, B.at(b, s), n, B.secs(l), 0.8);
  for (const b of bars) if (b % 4 === 2) chord[form[b]].forEach((n, i) => B.chime(air, B.at(b, 4 + i * 3), n + 24, 0.45));
  yield B.finish(air, 0.34);
}

/** First published at these speeds in 1.6.0. No longer in the list, but dubs made on them still open. */
export const RETIRED: readonly Riddim[] = [
  { id: 'shaker-148', name: 'Foundation Shaker', style: 'Heavyweight steppers', bpm: 148, stems: ['Kick', 'Snare', 'Hats', 'Sub', 'Grind', 'Skank', 'Brass', 'Alarm'], echo: 1.5, render: (fs) => shaker(fs, 148),
    mix: { 'ch1.echo': 0.12, 'ch1.spring': 0.18, 'ch2.pan': 0.1, 'ch5.echo': 0.28, 'ch5.pan': 0.12, 'ch6.echo': 0.32, 'ch6.spring': 0.3, 'ch7.echo': 0.4, 'ch7.spring': 0.35, 'ch7.pan': -0.2, 'echo.feedback': 0.62, 'echo.tone': 4800, 'echo.toSpring': 0.25, 'spring.decay': 0.72, 'phaser.assign': 2, 'phaser.rate': 0.1, 'siren.pitch': 760, 'siren.rate': 5.5, 'siren.sweep': 0, 'siren.depth': 0.75, 'siren.echo': 0.8, 'master.comp': 0.5, 'master.drive': 0.42 } },
  { id: 'chamber-142', name: 'Pressure Chamber', style: 'Dark steppers, wobble and acid', bpm: 142, stems: ['Kick', 'Snare', 'Percussion', 'Sub', 'Wobble', 'Skank', 'Acid', 'Iron and alarm'], echo: 1.5, render: (fs) => chamber(fs, 142),
    mix: { 'ch1.spring': 0.28, 'ch1.echo': 0.1, 'ch2.pan': -0.12, 'ch5.echo': 0.35, 'ch5.pan': 0.2, 'ch6.echo': 0.22, 'ch6.pan': -0.2, 'ch7.echo': 0.45, 'ch7.spring': 0.45, 'echo.feedback': 0.66, 'echo.tone': 3600, 'echo.wow': 0.4, 'echo.toSpring': 0.3, 'spring.decay': 0.8, 'spring.tone': 0.5, 'phaser.assign': 6, 'phaser.on': 1, 'phaser.rate': 0.07, 'phaser.depth': 1, 'siren.pitch': 420, 'siren.rate': 9, 'siren.sweep': 3, 'siren.depth': 0.4, 'siren.echo': 0.8, 'master.comp': 0.5, 'master.drive': 0.45 } },
  { id: 'marching-150', name: 'Marching Lion', style: 'Militant steppers', bpm: 150, stems: ['Kick', 'March snare', 'Hats', 'Sub', 'Bass', 'Skank', 'Trumpets', 'Choir'], echo: 1.5, render: (fs) => marching(fs, 150),
    mix: { 'ch1.spring': 0.14, 'ch2.pan': 0.12, 'ch5.echo': 0.22, 'ch5.pan': -0.15, 'ch6.echo': 0.36, 'ch6.spring': 0.32, 'ch7.spring': 0.35, 'echo.feedback': 0.58, 'echo.tone': 5000, 'spring.decay': 0.7, 'phaser.assign': 7, 'phaser.on': 1, 'phaser.rate': 0.09, 'phaser.depth': 0.9, 'siren.pitch': 980, 'siren.rate': 2.4, 'siren.sweep': 1, 'siren.depth': 0.9, 'siren.echo': 0.8, 'master.comp': 0.5, 'master.drive': 0.38 } },
];
const [shaker148, chamber142, marching150] = RETIRED;

export const RIDDIMS: readonly Riddim[] = [
  { id: 'one-drop', name: 'Yard One Drop', style: 'Roots, 1970s', bpm: LOOP_BPM, stems: LOOP_NAMES, echo: 0.75, render: function* (fs) { yield* renderTestLoop(fs); },
    mix: { 'ch1.spring': 0.1, 'ch4.echo': 0.18, 'ch4.spring': 0.2, 'ch6.spring': 0.2, 'ch7.echo': 0.35, 'ch7.spring': 0.25, 'ch2.pan': 0.2, 'ch4.pan': 0.3, 'ch5.pan': -0.35, 'ch6.pan': -0.15, 'master.comp': 0.3 } },
  { id: 'rockers-76', name: 'Flying Cymbal', style: 'Rockers, 1976', bpm: 76, stems: ['Kick', 'Snare', 'Cymbals', 'Bass', 'Guitar', 'Clavinet', 'Organ', 'Horns'], echo: 0.75, render: rockers,
    mix: { 'ch1.spring': 0.16, 'ch2.pan': 0.15, 'ch4.pan': 0.35, 'ch4.spring': 0.15, 'ch5.pan': -0.4, 'ch5.echo': 0.12, 'ch6.pan': -0.2, 'ch7.echo': 0.25, 'ch7.spring': 0.3, 'echo.tone': 3800, 'echo.feedback': 0.48, 'phaser.assign': 5, 'phaser.on': 1, 'phaser.rate': 0.22, 'phaser.depth': 0.7, 'master.comp': 0.35, 'master.drive': 0.32 } },
  { id: 'far-east-74', name: 'Eastern Gate', style: 'Minor roots, 1974', bpm: 68, stems: ['Drums', 'Hand drums', 'Bass', 'Piano', 'Pick guitar', 'Organ', 'Melodica', 'Flute'], echo: 0.75, render: fareast,
    mix: { 'ch0.spring': 0.08, 'ch1.spring': 0.22, 'ch1.pan': -0.2, 'ch3.pan': 0.3, 'ch3.spring': 0.15, 'ch4.pan': -0.35, 'ch4.echo': 0.15, 'ch6.echo': 0.38, 'ch6.spring': 0.3, 'ch7.echo': 0.42, 'ch7.spring': 0.35, 'ch7.pan': 0.2, 'echo.feedback': 0.55, 'echo.tone': 3200, 'echo.wow': 0.45, 'spring.decay': 0.68, 'phaser.assign': 5, 'master.comp': 0.3 } },
  { id: 'digi-86', name: 'Computer Yard', style: 'Digi dub, 1986', bpm: 88, stems: ['Kick', 'Snare', 'Hats', 'Bass', 'Skank', 'Chimes', 'Lead', 'Toms and zap'], echo: 0.75, render: digital,
    mix: { 'ch1.spring': 0.1, 'ch2.pan': 0.15, 'ch4.echo': 0.15, 'ch4.pan': 0.2, 'ch5.echo': 0.3, 'ch5.pan': -0.35, 'ch6.echo': 0.3, 'ch7.echo': 0.35, 'ch7.spring': 0.3, 'echo.tone': 6500, 'echo.wow': 0.08, 'echo.feedback': 0.45, 'spring.tone': 0.75, 'phaser.assign': 4, 'siren.pitch': 900, 'siren.rate': 7, 'siren.sweep': 1, 'master.comp': 0.35, 'master.drive': 0.15 } },
  { id: 'steppers-93', name: 'Warrior Step', style: 'Steppers, 1990s', bpm: 140, stems: ['Kick', 'Snare', 'Hats', 'Bass', 'Skank', 'Bubble', 'Choir', 'Flute'], echo: 1.5, render: steppers,
    mix: { 'ch1.echo': 0.12, 'ch1.spring': 0.15, 'ch2.pan': 0.12, 'ch4.echo': 0.25, 'ch4.pan': 0.15, 'ch5.pan': -0.3, 'ch6.spring': 0.3, 'ch7.echo': 0.45, 'ch7.spring': 0.3, 'echo.feedback': 0.6, 'echo.tone': 4200, 'spring.decay': 0.7, 'phaser.assign': 6, 'phaser.on': 1, 'phaser.rate': 0.08, 'phaser.depth': 0.9, 'siren.pitch': 620, 'siren.rate': 1.2, 'siren.sweep': 2, 'siren.depth': 0.8, 'master.comp': 0.45, 'master.drive': 0.3 } },
  { ...shaker148, id: 'shaker-138', bpm: 138, render: (fs) => shaker(fs, 138) },
  { ...chamber142, id: 'chamber-132', bpm: 132, render: (fs) => chamber(fs, 132) },
  { ...marching150, id: 'marching-135', bpm: 135, render: (fs) => marching(fs, 135) },
  { id: 'sierra-130', name: 'Sierra Step', style: 'Acoustic roots steppers', bpm: 130, stems: ['Kick', 'Rim', 'Hand drums', 'Guiro and wood', 'Bass', 'Skank', 'Nylon guitar', 'Melodica'], echo: 1.5, render: sierra,
    mix: { 'ch1.echo': 0.18, 'ch1.spring': 0.25, 'ch2.pan': -0.2, 'ch2.spring': 0.12, 'ch3.pan': 0.35, 'ch3.echo': 0.15, 'ch5.echo': 0.3, 'ch5.spring': 0.25, 'ch6.spring': 0.28, 'ch6.echo': 0.12, 'ch6.pan': -0.15, 'ch7.echo': 0.4, 'ch7.spring': 0.3, 'ch7.pan': 0.12, 'echo.feedback': 0.55, 'echo.tone': 3800, 'echo.wow': 0.35, 'spring.decay': 0.7, 'phaser.assign': 6, 'phaser.rate': 0.1, 'siren.pitch': 660, 'siren.rate': 2, 'siren.depth': 0.7, 'siren.echo': 0.8, 'master.comp': 0.42, 'master.drive': 0.3 } },
  { id: 'temple-124', name: 'Temple Warrior', style: 'UK sound-system steppers', bpm: 124, stems: ['Kick', 'Snare', 'Hats', 'Bass', 'Skank', 'Bubble', 'Melodica', 'Toms'], echo: 1.5, render: temple,
    mix: { 'ch1.echo': 0.15, 'ch1.spring': 0.25, 'ch2.pan': 0.15, 'ch4.echo': 0.32, 'ch4.spring': 0.25, 'ch5.pan': -0.3, 'ch6.echo': 0.48, 'ch6.spring': 0.38, 'ch7.pan': 0.2, 'ch7.spring': 0.2, 'echo.feedback': 0.64, 'echo.tone': 3400, 'echo.wow': 0.4, 'echo.toSpring': 0.25, 'spring.decay': 0.78, 'phaser.assign': 5, 'phaser.on': 1, 'phaser.rate': 0.08, 'phaser.depth': 0.85, 'siren.pitch': 540, 'siren.rate': 6, 'siren.depth': 0.8, 'siren.echo': 0.8, 'master.comp': 0.48, 'master.drive': 0.38 } },
  { id: 'lantern-128', name: 'Paper Lantern', style: 'Melodic digital steppers', bpm: 128, stems: ['Kick', 'Clap', 'Hats', 'Sub', 'Wobble', 'Skank', 'Plucked strings', 'Flute and chimes'], echo: 0.75, render: lantern,
    mix: { 'ch1.spring': 0.25, 'ch1.pan': 0.08, 'ch4.pan': -0.12, 'ch4.echo': 0.18, 'ch5.echo': 0.3, 'ch5.pan': 0.2, 'ch6.echo': 0.32, 'ch6.spring': 0.22, 'ch6.pan': -0.15, 'ch7.echo': 0.4, 'ch7.spring': 0.42, 'echo.feedback': 0.6, 'echo.tone': 5200, 'spring.decay': 0.78, 'phaser.assign': 5, 'phaser.rate': 0.12, 'siren.pitch': 880, 'siren.rate': 3, 'siren.depth': 0.6, 'siren.echo': 0.8, 'master.comp': 0.45, 'master.drive': 0.3 } },
];
export const riddim = (id: string | null) => [...RIDDIMS, ...RETIRED].find((r) => r.id === id);
