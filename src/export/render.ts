import type { Moves } from '../engine/automation.ts';
import { Engine, type Samples } from '../engine/engine.ts';

export interface Job {
  rate: number;
  stems: ({ L: Samples; R: Samples | null; scale: number } | null)[];
  /** Plain settings and moves, by control index. */
  base: number[]; lanes: [number, Moves][];
  /** Longest the echoes may ring on after the song, in seconds. */
  tail: number;
}
const BLOCK = 4096;

/** Perform the whole song through the same engine as the desk. Yields finished audio and how far it has got. */
export function* renderSong(job: Job): Generator<{ L: Float32Array; R: Float32Array; done: number }> {
  const e = new Engine(job.rate), fs = job.rate;
  job.stems.forEach((s, c) => { if (s) e.setStem(c, s.L, s.R, s.scale); });
  job.base.forEach((v, i) => e.setIndex(i, v));
  e.loop = false;
  // Let every control settle on its setting before the first note.
  for (let i = 0; i < 4; i++) e.process(new Float32Array(BLOCK), new Float32Array(BLOCK));
  e.panic();
  for (const [i, m] of job.lanes) e.setLane(i, m);
  if (!e.length) return;
  const song = e.length, most = song + Math.round(job.tail * fs), fade = Math.min(Math.round(1.5 * fs), most - song);
  e.play(true);
  for (let at = 0, quiet = 0; at < most;) {
    const n = Math.min(BLOCK, most - at), L = new Float32Array(n), R = new Float32Array(n);
    e.process(L, R, n);
    let top = 0;
    for (let i = 0; i < n; i++) {
      const left = most - at - i;
      if (left < fade) { L[i] *= left / fade; R[i] *= left / fade; } // still ringing at the limit: fade, don't chop
      top = Math.max(top, Math.abs(L[i]), Math.abs(R[i]));
    }
    at += n;
    quiet = at > song && top < 0.0004 ? quiet + n : 0;
    yield { L, R, done: Math.min(1, at / most) };
    if (quiet > fs * 0.4) return;
  }
}
