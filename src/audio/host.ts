import workletUrl from '../engine/worklet.ts?worker&url';
import type { Report, ToEngine } from '../engine/worklet.ts';
import { compact, type Stem } from './compact.ts';
import type { Mode, Moves } from '../engine/automation.ts';
import { PARAMS, PARAM_INDEX } from '../engine/params.ts';

/** Talks to the audio thread, and is the single route by which any control changes. */
export class Desk {
  readonly ctx = new AudioContext({ latencyHint: 'interactive' });
  onReport: (r: Report) => void = () => {};
  playing = false;
  /** Plain settings: what each control returns to where it has no moves. */
  readonly base = PARAMS.map((p) => p.def);
  readonly lanes = new Map<number, Moves>();
  private holding = new Map<number, ReturnType<typeof setTimeout> | null>();
  private node!: AudioWorkletNode;
  private values = PARAMS.map((p) => p.def);
  private watchers = new Map<string, ((v: number) => void)[]>();

  async start() {
    // The single-file build carries the audio code inside the page.
    const inline = (globalThis as { __DESK_WORKLET__?: string }).__DESK_WORKLET__;
    const url = inline ? `data:text/javascript;charset=utf-8,${encodeURIComponent(inline)}` : workletUrl;
    await this.ctx.audioWorklet.addModule(url);
    this.node = new AudioWorkletNode(this.ctx, 'danskdubber-desk', { numberOfInputs: 0, outputChannelCount: [2] });
    this.node.port.onmessage = (e: MessageEvent<Report>) => {
      for (const [i, v] of e.data.moved) if (!this.holding.has(i)) this.note(i, v);
      for (const [i, v] of e.data.rebased) this.base[i] = v;
      this.onReport(e.data);
    };
    this.node.connect(this.ctx.destination);
  }
  private send(m: ToEngine, move: Transferable[] = []) { this.node.port.postMessage(m, move); }

  get(id: string): number { return this.values[PARAM_INDEX.get(id)!]; }
  set(id: string, v: number) {
    const i = PARAM_INDEX.get(id);
    if (i === undefined) return;
    const d = PARAMS[i], x = Math.min(d.max, Math.max(d.min, v));
    this.send({ t: 'set', i, v: x });
    if (d.kind !== 'trigger') this.note(i, x);
  }
  private note(i: number, v: number) { this.values[i] = v; this.watchers.get(PARAMS[i].id)?.forEach((f) => f(v)); }
  /** Taking hold of a control, or letting go. */
  touch(id: string, on: boolean, sticky = false) {
    const i = PARAM_INDEX.get(id)!, timer = this.holding.get(i);
    if (timer) clearTimeout(timer);
    if (on) this.holding.set(i, null); else this.holding.delete(i);
    this.send({ t: 'touch', i, on, sticky });
  }
  /** For the wheel and arrow keys, which have no moment of letting go. */
  brush(id: string, v: number) {
    const i = PARAM_INDEX.get(id)!;
    if (PARAMS[i].kind !== 'dial') { this.set(id, v); return; }
    const timer = this.holding.get(i);
    if (timer) clearTimeout(timer); else if (!this.holding.has(i)) this.send({ t: 'touch', i, on: true, sticky: false });
    this.set(id, v);
    this.holding.set(i, setTimeout(() => this.touch(id, false), 450));
  }
  /** Jump to a value and stay there, whatever the recording mode. */
  tap(id: string, v: number) { this.touch(id, true, true); this.set(id, v); this.touch(id, false); }
  record(on: boolean, mode: Mode, armed: Set<string>) { this.send({ t: 'rec', on, mode, armed: Uint8Array.from(PARAMS, (p) => armed.has(p.group) ? 1 : 0) }); }
  section(from: number, to: number, loop: boolean, punch: boolean) { this.send({ t: 'section', from, to, loop, punch }); }
  putLanes(list: [number, Moves][]) { for (const [i, m] of list) this.lanes.set(i, m); this.send({ t: 'lanes', lanes: list }); }
  watch(id: string, f: (v: number) => void) {
    this.watchers.set(id, [...(this.watchers.get(id) ?? []), f]);
    f(this.get(id));
  }
  async play(on: boolean) { if (on) await this.ctx.resume(); this.playing = on; this.send({ t: 'play', on }); }
  async kick() { await this.ctx.resume(); this.set('spring.kick', 1); }
  loop(on: boolean) { this.send({ t: 'loop', on }); }
  seek(pos: number) { this.send({ t: 'seek', pos }); }
  panic() { this.send({ t: 'panic' }); }
  stem(ch: number, s: Stem | null) {
    const L = s?.L ?? null, R = s?.R ?? null;
    this.send({ t: 'stem', ch, L, R, scale: s?.scale ?? 1 }, [L, R].filter((x) => x !== null).map((x) => x.buffer as ArrayBuffer));
  }
  async decode(f: File): Promise<Stem> {
    const b = await this.ctx.decodeAudioData(await f.arrayBuffer());
    return compact(b.getChannelData(0), b.numberOfChannels > 1 ? b.getChannelData(1) : null, b.sampleRate);
  }
}
