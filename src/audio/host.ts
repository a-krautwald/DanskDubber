import workletUrl from '../engine/worklet.ts?worker&url';
import type { ToEngine } from '../engine/worklet.ts';
import { PARAMS, PARAM_INDEX } from '../engine/params.ts';

export interface Report { meters: number[]; pos: number; length: number }

/** Talks to the audio thread, and is the single route by which any control changes. */
export class Desk {
  readonly ctx = new AudioContext({ latencyHint: 'interactive' });
  onReport: (r: Report) => void = () => {};
  playing = false;
  private node!: AudioWorkletNode;
  private values = PARAMS.map((p) => p.def);
  private watchers = new Map<string, ((v: number) => void)[]>();

  async start() {
    // The single-file build carries the audio code inside the page.
    const inline = (globalThis as { __DESK_WORKLET__?: string }).__DESK_WORKLET__;
    const url = inline ? `data:text/javascript;charset=utf-8,${encodeURIComponent(inline)}` : workletUrl;
    await this.ctx.audioWorklet.addModule(url);
    this.node = new AudioWorkletNode(this.ctx, 'danskdubber-desk', { numberOfInputs: 0, outputChannelCount: [2] });
    this.node.port.onmessage = (e: MessageEvent<Report>) => this.onReport(e.data);
    this.node.connect(this.ctx.destination);
  }
  private send(m: ToEngine, move: Transferable[] = []) { this.node.port.postMessage(m, move); }

  get(id: string): number { return this.values[PARAM_INDEX.get(id)!]; }
  set(id: string, v: number) {
    const i = PARAM_INDEX.get(id);
    if (i === undefined) return;
    const d = PARAMS[i], x = Math.min(d.max, Math.max(d.min, v));
    this.values[i] = x;
    this.send({ t: 'set', i, v: x });
    this.watchers.get(id)?.forEach((f) => f(x));
  }
  watch(id: string, f: (v: number) => void) {
    this.watchers.set(id, [...(this.watchers.get(id) ?? []), f]);
    f(this.get(id));
  }
  async play(on: boolean) { if (on) await this.ctx.resume(); this.playing = on; this.send({ t: 'play', on }); }
  async kick() { await this.ctx.resume(); this.send({ t: 'kick' }); }
  seek(pos: number) { this.send({ t: 'seek', pos }); }
  panic() { this.send({ t: 'panic' }); }
  stem(ch: number, L: Float32Array | null, R: Float32Array | null = null) {
    this.send({ t: 'stem', ch, L, R }, [L, R].filter((x) => x !== null).map((x) => x.buffer as ArrayBuffer));
  }
  async decode(f: File): Promise<{ L: Float32Array; R: Float32Array | null }> {
    const b = await this.ctx.decodeAudioData(await f.arrayBuffer());
    return { L: b.getChannelData(0).slice(), R: b.numberOfChannels > 1 ? b.getChannelData(1).slice() : null };
  }
}
