/** How overheated one strip is, from 0 to 1. Jumps up with every overload and cools over a few seconds. */
export class Heat {
  value = 0;
  private wait = 0;
  private limit: number;
  constructor(limit: number) { this.limit = limit; }
  /** Feed the latest peak. Returns the size of the puff to let out now, 0 for none. */
  feed(peak: number, seconds: number): number {
    this.value *= Math.exp(-seconds / 1.8);
    if (this.value < 0.01) this.value = 0;
    this.wait -= seconds;
    if (peak <= this.limit || this.wait > 0) return 0;
    this.wait = 0.16;
    const over = Math.min(1, (peak / this.limit - 1) * 1.6);
    this.value = Math.min(1, this.value + 0.1 + 0.25 * over);
    return 0.35 * this.value + 0.65 * over;
  }
}
