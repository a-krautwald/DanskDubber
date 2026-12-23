/** Repeatable noise, so an export can match what was heard. */
export class Noise {
  private s: number;
  constructor(seed = 0x2f6e2b1) { this.s = seed; }
  next(): number {
    let x = this.s;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.s = x;
    return x / 2147483648;
  }
}

export class OnePole {
  z = 0;
  private a = 1;
  set(hz: number, fs: number) { this.a = 1 - Math.exp((-2 * Math.PI * hz) / fs); }
  lp(x: number): number { return (this.z += this.a * (x - this.z)); }
  hp(x: number): number { return x - this.lp(x); }
  reset() { this.z = 0; }
}

/** State-variable filter that stays stable while its frequency is being moved. */
export class Svf {
  private a = 0; private b = 0; private c = 0; private k = 1;
  private s1 = 0; private s2 = 0;
  low = 0; high = 0;
  set(hz: number, q: number, fs: number) {
    const g = Math.tan(Math.PI * Math.min(hz, fs * 0.45) / fs);
    this.k = 1 / q;
    this.a = 1 / (1 + g * (g + this.k));
    this.b = g * this.a;
    this.c = g * this.b;
  }
  tick(x: number) {
    const v3 = x - this.s2;
    const v1 = this.a * this.s1 + this.b * v3;
    const v2 = this.s2 + this.b * this.s1 + this.c * v3;
    this.s1 = 2 * v1 - this.s1;
    this.s2 = 2 * v2 - this.s2;
    this.low = v2;
    this.high = x - this.k * v1 - v2;
  }
  reset() { this.s1 = this.s2 = 0; }
}

export class Biquad {
  private b0 = 1; private b1 = 0; private b2 = 0; private a1 = 0; private a2 = 0;
  private z1 = 0; private z2 = 0;
  shape(kind: 'low' | 'peak' | 'high', hz: number, db: number, fs: number) {
    const A = Math.pow(10, db / 40), w = (2 * Math.PI * hz) / fs, cs = Math.cos(w), sn = Math.sin(w);
    let b0, b1, b2, a0, a1, a2;
    if (kind === 'peak') {
      const al = sn / (2 * 0.7);
      b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A;
      a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A;
    } else {
      const s = kind === 'low' ? 1 : -1, r = 2 * Math.sqrt(A) * sn * Math.SQRT1_2;
      b0 = A * (A + 1 - s * (A - 1) * cs + r);
      b1 = s * 2 * A * (A - 1 - s * (A + 1) * cs);
      b2 = A * (A + 1 - s * (A - 1) * cs - r);
      a0 = A + 1 + s * (A - 1) * cs + r;
      a1 = -s * 2 * (A - 1 + s * (A + 1) * cs);
      a2 = A + 1 + s * (A - 1) * cs - r;
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
  }
  tick(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
  reset() { this.z1 = this.z2 = 0; }
}

const logCosh = (x: number) => { const a = Math.abs(x); return a + Math.log1p(Math.exp(-2 * a)) - Math.LN2; };

/** tanh saturation that averages between samples, so its overtones do not fold back as gritty false notes. */
export class SoftClip {
  private x = 0; private f = 0; private rest: number;
  /** rest: the input level at silence. Starting anywhere else would print a click. */
  constructor(rest = 0) { this.rest = rest; this.reset(); }
  tick(x: number): number {
    const f = logCosh(x), d = x - this.x;
    const y = Math.abs(d) > 1e-4 ? (f - this.f) / d : Math.tanh((x + this.x) * 0.5);
    this.x = x; this.f = f;
    return y;
  }
  reset() { this.x = this.rest; this.f = logCosh(this.rest); }
}

/** Keeps idle feedback loops away from very slow denormal numbers. */
export const TINY = 1e-12;
