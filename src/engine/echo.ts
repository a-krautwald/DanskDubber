import { Noise, OnePole, SoftClip, Svf, TINY } from './dsp.ts';

const BIAS = Math.tanh(0.12);

/** Single-head tape echo. The tape saturation inside the loop is what keeps runaway feedback bounded. */
export class TapeEcho {
  private buf: Float32Array;
  private mask: number;
  private w = 0;
  private delay: number; // samples, glides towards the target
  private phase1 = 0; private phase2 = 0;
  private noise = new Noise(77123);
  // Three filters in a row: the drift must be slow and perfectly smooth. Any leftover jitter is heard as grain.
  private drift = [new OnePole(), new OnePole(), new OnePole()];
  private clip = new SoftClip(0.12);
  private hp = new Svf();
  private lp1 = new OnePole(); private lp2 = new OnePole();
  private last = 0;
  private fs: number;
  private glide: number;

  constructor(fs: number) {
    this.fs = fs;
    let n = 1; while (n < fs * 2) n <<= 1;
    this.buf = new Float32Array(n);
    this.mask = n - 1;
    this.delay = fs * 0.625;
    this.glide = 1 - Math.exp(-1 / (0.12 * fs));
    for (const d of this.drift) d.set(1.5, fs);
    this.hp.set(130, 0.7, fs);
    this.tone(4500);
  }
  tone(hz: number) { this.lp1.set(hz * 1.3, this.fs); this.lp2.set(hz * 1.9, this.fs); }

  tick(x: number, timeMs: number, feedback: number, wow: number): number {
    const fs = this.fs;
    // The motor has inertia: moving the time knob bends the pitch of what is already on the tape.
    let step = (timeMs * 0.001 * fs - this.delay) * this.glide;
    if (step > 0.65) step = 0.65; else if (step < -1.2) step = -1.2;
    this.delay += step;

    this.phase1 += 0.63 / fs; if (this.phase1 > 1) this.phase1 -= 1;
    this.phase2 += 6.1 / fs; if (this.phase2 > 1) this.phase2 -= 1;
    let drift = this.noise.next(); for (const p of this.drift) drift = p.lp(drift);
    const wobble = wow * fs * (0.0022 * Math.sin(2 * Math.PI * this.phase1)
      + 0.00009 * Math.sin(2 * Math.PI * this.phase2) + 0.1 * drift);

    let d = this.delay + wobble;
    if (d < 8) d = 8; else if (d > this.mask - 8) d = this.mask - 8;
    const pos = this.w - d, i = Math.floor(pos), f = pos - i, b = this.buf, m = this.mask;
    const y0 = b[(i - 1) & m], y1 = b[i & m], y2 = b[(i + 1) & m], y3 = b[(i + 2) & m];
    const c1 = 0.5 * (y2 - y0), c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3, c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
    const out = this.lp2.lp(this.lp1.lp(((c3 * f + c2) * f + c1) * f + y1)) * 1.06;

    this.hp.tick(x + out * feedback + TINY * this.noise.next());
    const v = this.hp.high * 1.15;
    // Slightly lopsided, like tape bias: adds a little second harmonic.
    b[this.w] = (this.clip.tick(v + 0.12) - BIAS) / 1.15;
    this.w = (this.w + 1) & m;
    return (this.last = out);
  }
  get output() { return this.last; }
  clear() { this.buf.fill(0); this.hp.reset(); this.clip.reset(); this.lp1.reset(); this.lp2.reset(); this.last = 0; }
}
