import { Noise, OnePole, SoftClip, Svf, TINY } from './dsp.ts';

const STAGES = 110;

/**
 * One spring: a loop holding a long chain of stretched all-pass filters. High notes travel along a
 * spring slower than low ones, and the chain copies that, which is where the "drip" comes from.
 */
class Spring {
  private k: number;
  private ap: Float32Array;
  private ki = 0;
  private line: Float32Array;
  private i = 0;
  private damp = new OnePole();
  private dc = new OnePole();
  private spread: number;
  constructor(fs: number, ms: number, spread: number) {
    this.spread = spread;
    this.k = Math.max(2, Math.round(fs / 12000));
    this.ap = new Float32Array(STAGES * this.k);
    this.line = new Float32Array(Math.round(ms * 0.001 * fs));
    this.dc.set(90, fs);
  }
  tone(hz: number, fs: number) { this.damp.set(hz, fs); }
  tick(x: number, fb: number): number {
    const out = this.line[this.i];
    let v = x - fb * this.damp.lp(this.dc.hp(out));
    const ap = this.ap, k = this.k, g = this.spread;
    for (let j = this.ki, e = ap.length; j < e; j += k) {
      const d = ap[j], w = v - g * d;
      ap[j] = w;
      v = g * w + d;
    }
    if (++this.ki === k) this.ki = 0;
    this.line[this.i] = v;
    if (++this.i === this.line.length) this.i = 0;
    return out;
  }
  clear() { this.ap.fill(0); this.line.fill(0); this.damp.reset(); this.dc.reset(); }
}

/** Short all-pass that smears the gaps between reflections, so the tail is smooth rather than fluttery. */
class Smear {
  private b: Float32Array; private i = 0;
  constructor(fs: number, ms: number) { this.b = new Float32Array(Math.round(ms * 0.001 * fs)); }
  tick(x: number): number {
    const d = this.b[this.i], w = x + 0.3 * d;
    this.b[this.i] = w;
    if (++this.i === this.b.length) this.i = 0;
    return d - 0.3 * w;
  }
  clear() { this.b.fill(0); }
}

export class SpringReverb {
  private smearL: Smear[]; private smearR: Smear[];
  private clip = new SoftClip();
  outL = 0; outR = 0;
  private s: Spring[];
  private inHp = new Svf();
  private lpL = [new Svf(), new Svf()];
  private lpR = [new Svf(), new Svf()];
  private noise = new Noise(90211);
  private rumble = new OnePole();
  private kickEnv = 0; private kickPhase = 0; private kickDecay: number;
  private fs: number;
  private fb = 0.7;

  constructor(fs: number) {
    this.fs = fs;
    this.s = [new Spring(fs, 33.1, 0.62), new Spring(fs, 40.7, 0.59), new Spring(fs, 47.9, 0.65)];
    this.smearL = [3.7].map((ms) => new Smear(fs, ms));
    this.smearR = [4.3].map((ms) => new Smear(fs, ms));
    this.inHp.set(160, 0.7, fs);
    this.rumble.set(1100, fs);
    this.kickDecay = Math.exp(-1 / (0.035 * fs));
    this.set(0.55, 0.6);
  }
  set(decay: number, tone: number) {
    this.fb = 0.45 + 0.47 * decay;
    for (const s of this.s) s.tone(2600 + 8500 * tone, this.fs);
    const hz = 2300 + 5000 * tone;
    for (const f of [this.lpL, this.lpR]) { f[0].set(hz, 0.54, this.fs); f[1].set(hz, 1.31, this.fs); }
  }
  /** Thump the tank. */
  kick() { this.kickEnv = 1; this.kickPhase = 0; }

  tick(x: number) {
    this.inHp.tick(x);
    let v = this.inHp.high + TINY * this.noise.next();
    if (this.kickEnv > 1e-4) {
      this.kickPhase += 62 / this.fs;
      v += this.kickEnv * (5 * this.rumble.lp(this.noise.next()) + 0.9 * Math.sin(2 * Math.PI * this.kickPhase));
      this.kickEnv *= this.kickDecay;
    }
    v = this.clip.tick(v * 1.4);
    const a = this.s[0].tick(v, this.fb), b = this.s[1].tick(v, this.fb * 0.985), c = this.s[2].tick(v, this.fb * 0.97);
    const L = this.lpL, R = this.lpR;
    L[0].tick(a + 0.7 * b - 0.35 * c); L[1].tick(L[0].low);
    R[0].tick(-0.35 * a + 0.7 * b + c); R[1].tick(R[0].low);
    let l = L[1].low, r = R[1].low;
    for (const s of this.smearL) l = s.tick(l);
    for (const s of this.smearR) r = s.tick(r);
    this.outL = l * 0.75;
    this.outR = r * 0.75;
  }
  clear() {
    for (const s of [...this.s, ...this.smearL, ...this.smearR]) s.clear();
    this.clip.reset();
    for (const f of [...this.lpL, ...this.lpR, this.inHp]) f.reset();
    this.kickEnv = this.outL = this.outR = 0;
  }
}
