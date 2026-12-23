import { Engine } from './engine.ts';

// Minimal typings for the audio thread's global scope.
declare const sampleRate: number;
declare class AudioWorkletProcessor { readonly port: MessagePort; }
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

export type ToEngine =
  | { t: 'set'; i: number; v: number }
  | { t: 'stem'; ch: number; L: Float32Array | null; R: Float32Array | null }
  | { t: 'play'; on: boolean }
  | { t: 'seek'; pos: number }
  | { t: 'kick' }
  | { t: 'panic' };

class DeskProcessor extends AudioWorkletProcessor {
  private e = new Engine(sampleRate);
  private blocks = 0;
  constructor() {
    super();
    this.port.onmessage = (ev: MessageEvent<ToEngine>) => {
      const m = ev.data, e = this.e;
      switch (m.t) {
        case 'set': e.setIndex(m.i, m.v); break;
        case 'stem': e.setStem(m.ch, m.L, m.R); break;
        case 'play': e.playing = m.on; break;
        case 'seek': e.seek(m.pos); break;
        case 'kick': e.kickSpring(); break;
        case 'panic': e.panic(); break;
      }
    };
  }
  process(_in: Float32Array[][], out: Float32Array[][]): boolean {
    const [L, R] = out[0];
    this.e.process(L, R ?? new Float32Array(L.length));
    if (++this.blocks % 8 === 0) {
      this.port.postMessage({ meters: Array.from(this.e.meters), pos: this.e.pos, length: this.e.length });
      this.e.meters.fill(0);
    }
    return true;
  }
}
registerProcessor('danskdubber-desk', DeskProcessor);
