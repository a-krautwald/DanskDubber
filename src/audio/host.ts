import workletUrl from '../engine/worklet.ts?worker&url';
import exportUrl from '../export/export.worker.ts?worker&url';
import type { FromExport, Order } from '../export/export.worker.ts';
import type { Lent, Report, ToEngine } from '../engine/worklet.ts';
import { compact, outline, type Outline, type Stem } from './compact.ts';
import type { Mode, Moves } from '../engine/automation.ts';
import { CHANNELS, PARAMS, PARAM_INDEX } from '../engine/params.ts';

/** Talks to the audio thread, and is the single route by which any control changes. */
export class Desk {
  // A fixed rate, so a project sounds and lines up the same on every computer.
  readonly ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
  onReport: (r: Report) => void = () => {};
  playing = false;
  /** Plain settings: what each control returns to where it has no moves. */
  readonly base = PARAMS.map((p) => p.def);
  readonly lanes = new Map<number, Moves>();
  /** Called when the user changes any setting. */
  onEdit: () => void = () => {};
  private lengths: number[] = [];
  /** What each stem looks like. */
  readonly outlines: (Outline | null)[] = new Array(CHANNELS).fill(null);
  onOutline: () => void = () => {};
  /** Song length in samples, known here even while the audio is still asleep. */
  get length(): number { return Math.max(0, ...this.lengths); }
  private recording = false;
  private lent: ((m: Lent) => void) | null = null;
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
    this.node.port.onmessage = (e: MessageEvent<Report | Lent>) => {
      if ('lent' in e.data) { this.lent?.(e.data); return; }
      for (const [i, v] of e.data.moved) if (!this.holding.has(i)) this.note(i, v);
      for (const [i, v] of e.data.rebased) this.base[i] = v;
      this.onReport(e.data);
    };
    this.node.connect(this.ctx.destination);
    // Chrome keeps audio asleep until the first click or key press.
    for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => void this.ctx.resume(), { once: true, capture: true });
  }
  private send(m: ToEngine, move: Transferable[] = []) { this.node.port.postMessage(m, move); }

  get(id: string): number { return this.values[PARAM_INDEX.get(id)!]; }
  set(id: string, v: number) {
    const i = PARAM_INDEX.get(id);
    if (i === undefined) return;
    const d = PARAMS[i], x = Math.min(d.max, Math.max(d.min, v));
    this.send({ t: 'set', i, v: x });
    // The engine has the last word on plain settings, but it is silent until audio first starts.
    if (!(this.recording && this.playing) && d.kind !== 'trigger' && !this.lanes.get(i)?.t.length) this.base[i] = x;
    if (d.kind !== 'trigger') this.note(i, x);
    this.onEdit();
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
  record(on: boolean, mode: Mode, armed: Set<string>) { this.recording = on; this.send({ t: 'rec', on, mode, armed: Uint8Array.from(PARAMS, (p) => armed.has(p.group) ? 1 : 0) }); }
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
    this.lengths[ch] = s?.L.length ?? 0; this.outlines[ch] = s ? outline(s) : null; this.onOutline();
    const L = s?.L ?? null, R = s?.R ?? null;
    this.send({ t: 'stem', ch, L, R, scale: s?.scale ?? 1 }, [L, R].filter((x) => x !== null).map((x) => x.buffer as ArrayBuffer));
  }
  /** Copies of the audio on the desk. */
  lend() { return new Promise<Order['job']['stems']>((ok) => { const got: Order['job']['stems'] = []; this.lent = (m) => { got[m.lent] = m.stem; if (m.lent === CHANNELS - 1) { this.lent = null; ok(got); } }; this.send({ t: 'lend' }); }); }
  /** Mix the whole song down in the background, with the same engine as the desk. */
  async export(o: Omit<Order, 'job'> & { tail: number }, progress: (p: number) => void, cancelled: AbortSignal): Promise<{ blob: Blob; seconds: number }> {
    await this.ctx.resume();
    const stems = await this.lend();
    const inline = (globalThis as { __DESK_EXPORT__?: string }).__DESK_EXPORT__;
    const w = new Worker(inline ? `data:text/javascript;charset=utf-8,${encodeURIComponent(inline)}` : exportUrl, { type: 'module' });
    try {
      return await new Promise((ok, no) => {
        cancelled.addEventListener('abort', () => no(new Error('Cancelled.')));
        w.onerror = (e) => no(new Error(e.message || 'The export could not start.'));
        w.onmessage = (e: MessageEvent<FromExport>) => { const m = e.data; if ('done' in m) progress(m.done); else if ('error' in m) no(new Error(m.error)); else ok(m); };
        const { tail, ...rest } = o, order: Order = { ...rest, job: { rate: this.ctx.sampleRate, stems, base: this.base, lanes: [...this.lanes].filter(([, m]) => m.t.length), tail } };
        w.postMessage(order, stems.flatMap((s) => s ? [s.L, s.R].filter((x) => x !== null).map((x) => x.buffer as ArrayBuffer) : []));
      });
    } finally { w.terminate(); }
  }
  async decode(f: Blob): Promise<Stem> {
    const b = await this.ctx.decodeAudioData(await f.arrayBuffer());
    return compact(b.getChannelData(0), b.numberOfChannels > 1 ? b.getChannelData(1) : null, b.sampleRate);
  }
}
