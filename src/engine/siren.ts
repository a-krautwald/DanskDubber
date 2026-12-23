export const SWEEPS = ['Rise', 'Fall', 'Wobble', 'Two-tone'];
export const WAVES = ['Sine', 'Square', 'Saw'];

/** Dub siren: one oscillator, one sweep, one button. With depth at zero and a sine it is a test tone. */
export class Siren {
  private ph = 0; private lfo = 0; private env = 0; private bend = 0;
  private fs: number;
  private ka: number; private kr: number; private kb: number;
  constructor(fs: number) {
    this.fs = fs;
    const k = (ms: number) => 1 - Math.exp(-1 / (ms * 0.001 * fs));
    this.ka = k(2); this.kr = k(12); this.kb = k(1.5);
  }
  /** Rounds off the corners of square and saw so they do not alias. */
  private blep(t: number, dt: number): number {
    if (t < dt) { t /= dt; return t + t - t * t - 1; }
    if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
    return 0;
  }
  tick(on: number, pitch: number, rate: number, depth: number, sweep: number, wave: number): number {
    const want = on > 0.5 ? 1 : 0;
    if (want && this.env < 0.001) { this.lfo = 0; this.bend = sweep === 0 ? -1 : 1; }
    this.env += (want > this.env ? this.ka : this.kr) * (want - this.env);
    if (!want && this.env < 1e-5) { this.env = 0; return 0; }
    this.lfo += rate / this.fs; if (this.lfo >= 1) this.lfo -= 1;
    const p = this.lfo, m = sweep === 0 ? 2 * p - 1 : sweep === 1 ? 1 - 2 * p : sweep === 2 ? Math.cos(2 * Math.PI * p) : p < 0.5 ? 1 : -1;
    this.bend += this.kb * (m - this.bend);
    const dt = Math.min(0.2, pitch * Math.pow(2, this.bend * depth * 1.5) / this.fs);
    this.ph += dt; if (this.ph >= 1) this.ph -= 1;
    const t = this.ph;
    let y: number;
    if (wave === 0) y = Math.sin(2 * Math.PI * t) * 1.1;
    else if (wave === 1) y = ((t < 0.5 ? 1 : -1) + this.blep(t, dt) - this.blep((t + 0.5) % 1, dt)) * 0.55;
    else y = (2 * t - 1 - this.blep(t, dt)) * 0.7;
    return y * this.env;
  }
}
