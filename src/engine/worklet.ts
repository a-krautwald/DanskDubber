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
  | { t: 'kick' }
  | { t: 'panic' };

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
        case 'play': e.playing = m.on; break;
        case 'loop': e.loop = m.on; break;
        case 'seek': e.seek(m.pos); break;
        case 'kick': e.kickSpring(); break;
        case 'panic': e.panic(); break;
      }
    };
  }
  process(_in: Float32Array[][], out: Float32Array[][]): boolean {
    const [L, R] = out[0];
    // The clock here only counts whole milliseconds, but averaged over a second it shows the load.
    const t0 = Date.now();
    this.e.process(L, R ?? this.spare, L.length);
    this.busy += Date.now() - t0;
    if (++this.blocks % 8 === 0) {
      let load: number | undefined;
      if (this.blocks >= 376) { load = this.busy / (this.blocks * L.length / sampleRate * 1000); this.blocks = this.busy = 0; }
      const ended = this.e.ended; this.e.ended = false;
      this.port.postMessage({ load, ended, meters: Array.from(this.e.meters), pos: this.e.pos, length: this.e.length });
      this.e.meters.fill(0);
    }
    return true;
  }
}
registerProcessor('danskdubber-desk', DeskProcessor);
