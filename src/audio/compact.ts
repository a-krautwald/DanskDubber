import type { Samples } from '../engine/engine.ts';
import { Noise } from '../engine/dsp.ts';

export interface Stem { L: Samples; R: Samples | null; scale: number; seconds: number }

/** 16-bit storage halves the memory. Scaled to the stem's own peak and dithered, so quiet stems stay clean. */
export function compact(L: Float32Array, R: Float32Array | null, rate: number): Stem {
  let top = 1e-6, same = true;
  for (let i = 0; i < L.length; i++) {
    top = Math.max(top, Math.abs(L[i]), R ? Math.abs(R[i]) : 0);
    if (R && L[i] !== R[i]) same = false;
  }
  const noise = new Noise(5150), k = 32766 / top;
  const pack = (x: Float32Array) => { const o = new Int16Array(x.length); for (let i = 0; i < x.length; i++) if (x[i] !== 0) o[i] = Math.max(-32767, Math.min(32767, Math.round(x[i] * k + 0.5 * (noise.next() + noise.next())))); return o; };
  return { L: pack(L), R: R && !same ? pack(R) : null, scale: top / 32766, seconds: L.length / rate };
}

/** The lowest and highest point of every stretch of sound, for drawing it. Fractions of 127, relative to the stem's own peak. */
export interface Outline { step: number; data: Int8Array }
export function outline(s: Stem, step = 128): Outline {
  const n = Math.ceil(s.L.length / step), data = new Int8Array(n * 2), k = 127 / (s.L instanceof Int16Array ? 32767 : 1 / s.scale);
  for (let i = 0; i < n; i++) {
    let lo = Infinity, hi = -Infinity;
    for (const x of s.R ? [s.L, s.R] : [s.L]) for (let j = i * step, e = Math.min(x.length, j + step); j < e; j++) { if (x[j] < lo) lo = x[j]; if (x[j] > hi) hi = x[j]; }
    data[i * 2] = Math.max(-127, Math.round(lo * k)); data[i * 2 + 1] = Math.min(127, Math.round(hi * k));
  }
  return { step, data };
}
