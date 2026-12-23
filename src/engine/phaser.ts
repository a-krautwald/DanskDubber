/** Six-stage phaser with feedback and a slow triangle-ish sweep. Left and right sweep slightly apart. */
export class Phaser {
  l = 0; r = 0;
  private z = [new Float64Array(6), new Float64Array(6)];
  private back = [0, 0];
  private a = [0, 0]; private da = [0, 0];
  private phase = 0; private n = 0;
  private fs: number;
  constructor(fs: number) { this.fs = fs; }

  private side(x: number, s: 0 | 1, fb: number, mix: number): number {
    const z = this.z[s], a = (this.a[s] += this.da[s]);
    let v = Math.tanh(x * (1 - 0.35 * fb) + this.back[s] * fb);
    for (let k = 0; k < 6; k++) { const y = a * v + z[k]; z[k] = v - a * y; v = y; }
    this.back[s] = v;
    return x + mix * (0.5 * (x + v) * 1.25 - x);
  }
  /** mix: 0 is out, 1 is fully on. */
  tick(l: number, r: number, rate: number, depth: number, fb: number, mix: number) {
    if ((this.n++ & 15) === 0) {
      this.phase += (16 * rate) / this.fs; this.phase -= Math.floor(this.phase);
      for (let s = 0; s < 2; s++) {
        const p = 0.5 - 0.5 * Math.cos(2 * Math.PI * (this.phase + s * 0.12));
        const hz = 700 * Math.pow(2, (p - 0.5) * 5 * depth), t = Math.tan(Math.PI * hz / this.fs);
        this.da[s] = ((t - 1) / (t + 1) - this.a[s]) / 16;
      }
    }
    this.l = this.side(l, 0, fb, mix); this.r = this.side(r, 1, fb, mix);
  }
  clear() { for (const z of this.z) z.fill(0); this.back.fill(0); }
  /** Start the sweep from the top, so a song sounds the same each time it is played from the start. */
  rewind() { this.phase = 0; }
}
