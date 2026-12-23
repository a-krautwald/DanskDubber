import type { Mode, Moves, Pass } from './automation.ts';
import { CHANNELS } from './params.ts';
import { Engine, type Samples } from './engine.ts';

// Minimal typings for the audio thread's global scope.
declare const sampleRate: number;
declare class AudioWorkletProcessor { readonly port: MessagePort; }
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

export type ToEngine =
  | { t: 'set'; i: number; v: number }
  | { t: 'stem'; ch: number; L: Samples | null; R: Samples | null; scale: number }
  | { t: 'loop'; on: boolean }
  | { t: 'play'; on: boolean }
  | { t: 'seek'; pos: number }
  | { t: 'touch'; i: number; on: boolean; sticky: boolean }
  | { t: 'rec'; on: boolean; mode: Mode; armed: Uint8Array }
  | { t: 'section'; from: number; to: number; loop: boolean; punch: boolean }
  | { t: 'lanes'; lanes: [number, Moves][] }
  | { t: 'panic' }
  | { t: 'lend' };
export interface Lent { lent: number; stem: { L: Samples; R: Samples | null; scale: number } | null }

export interface Report {
  meters: number[]; pos: number; length: number; ended: boolean; load?: number;
  /** Controls moved by playback: index, value. */
  moved: [number, number][];
  /** New plain settings: index, value. */
  rebased: [number, number][];
  writing: number[]; passes: Pass[]; recording: boolean;
}

class DeskProcessor extends AudioWorkletProcessor {
  private e = new Engine(sampleRate);
  private blocks = 0;
  private busy = 0;
  private spare = new Float32Array(128);
  constructor() {
    super();
    this.port.onmessage = (ev: MessageEvent<ToEngine>) => {
      const m = ev.data, e = this.e;
      switch (m.t) {
        case 'set': e.setIndex(m.i, m.v); break;
        case 'stem': e.setStem(m.ch, m.L, m.R, m.scale); break;
        case 'play': e.play(m.on); break;
        case 'loop': e.loop = m.on; break;
        case 'seek': e.seek(m.pos); break;
        case 'touch': e.touch(m.i, m.on, m.sticky); break;
        case 'rec': e.auto.setRecording(m.on, m.mode, m.armed, e.pos); break;
        case 'section': e.setSection(m.from, m.to, m.loop, m.punch); break;
        case 'lanes': for (const [i, l] of m.lanes) e.setLane(i, l); break;
        case 'lend': for (let c = 0; c < CHANNELS; c++) this.port.postMessage({ lent: c, stem: e.getStem(c) } satisfies Lent); break;
        case 'panic': e.panic(); break;
      }
    };
  }
  process(_in: Float32Array[][], out: Float32Array[][]): boolean {
    const [L, R] = out[0];
    // The clock here only counts whole milliseconds, but averaged over a second it shows the load.
    const t0 = Date.now();
    this.e.render(L, R ?? this.spare, L.length);
    this.busy += Date.now() - t0;
    if (++this.blocks % 8 === 0) {
      let load: number | undefined;
      if (this.blocks >= 376) { load = this.busy / (this.blocks * L.length / sampleRate * 1000); this.blocks = this.busy = 0; }
      const ended = this.e.ended; this.e.ended = false;
      const a = this.e.auto;
      const report: Report = {
        load, ended, meters: Array.from(this.e.meters), pos: this.e.place, length: this.e.length,
        moved: Array.from(a.shown, (i) => [i, this.e.current(i)]), rebased: Array.from(a.rebased, (i) => [i, a.base[i]]), writing: [...a.writes.keys()], passes: a.passes.splice(0), recording: a.recording,
      };
      a.shown.clear(); a.rebased.clear();
      this.port.postMessage(report);
      this.e.meters.fill(0);
    }
    return true;
  }
}
registerProcessor('danskdubber-desk', DeskProcessor);
