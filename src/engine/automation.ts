import { PARAMS } from './params.ts';

/**
 * Recorded moves. Each control has a lane: the value it starts with, then "at this sample, go to this
 * value". Moves are stored at the moment they reached the sound, so playback repeats what was heard.
 * Lane arrays are never changed in place, which makes undo a matter of putting the old ones back.
 */
export interface Moves { readonly t: readonly number[]; readonly v: readonly number[] }
export type Mode = 'touch' | 'latch' | 'write';
export interface Pass { before: [number, Moves][]; after: [number, Moves][] }

export const NO_MOVES: Moves = { t: [], v: [] };
const COUNT = PARAMS.length;

/** Index of the first time at or after pos. */
function firstFrom(t: readonly number[], pos: number): number {
  let a = 0, b = t.length;
  while (a < b) { const m = (a + b) >> 1; if (t[m] < pos) a = m + 1; else b = m; }
  return a;
}
export function valueAt(m: Moves, base: number, pos: number): number {
  const i = firstFrom(m.t, pos + 1);
  return i ? m.v[i - 1] : base;
}
/** Later entries at the same time win, and moves that change nothing are dropped. */
function tidy(t: number[], v: number[], base: number, trigger: boolean): Moves {
  const T: number[] = [], V: number[] = [];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === t[i + 1]) continue;
    if (!trigger && v[i] === (V.length ? V[V.length - 1] : base)) continue;
    T.push(t[i]); V.push(v[i]);
  }
  return { t: T, v: V };
}
const same = (a: Moves, b: Moves) => a.t.length === b.t.length && a.t.every((x, i) => x === b.t[i] && a.v[i] === b.v[i]);

/** Remove the moves between two points; whatever came after carries on as it was. */
export function clearRange(i: number, m: Moves, base: number, from: number, to: number): Moves {
  const a = firstFrom(m.t, from), b = firstFrom(m.t, to), trigger = PARAMS[i].kind === 'trigger';
  const t = m.t.slice(0, a), v = m.v.slice(0, a);
  if (!trigger && a !== b && m.t[b] !== to) { t.push(to); v.push(valueAt(m, base, to)); }
  return tidy([...t, ...m.t.slice(b)], [...v, ...m.v.slice(b)], base, trigger);
}

interface Write { from: number; t: number[]; v: number[]; last: number; sticky: boolean; glideAt: number; glideFrom: number }

export class Automation {
  readonly lanes: Moves[] = new Array(COUNT).fill(NO_MOVES);
  readonly base = Float64Array.from(PARAMS, (p) => p.def);
  readonly writes = new Map<number, Write>();
  /** Controls moved by playback since the interface last asked. */
  readonly shown = new Set<number>();
  /** Controls whose plain setting changed since the interface last asked. */
  readonly rebased = new Set<number>();
  readonly passes: Pass[] = [];
  recording = false;
  mode: Mode = 'touch';
  playing = false;
  /** True while the engine is silently running up to the start point: play moves, record nothing. */
  rolling = false;
  /** The next sample at which there is anything to do. */
  wake = Infinity;

  private armed = new Uint8Array(COUNT).fill(1);
  private held = new Set<number>();
  private cursor = new Int32Array(COUNT);
  private next = Infinity;
  private punchFrom = -1; private punchTo = -1;
  private before = new Map<number, Moves>();
  private glide: number;
  private apply: (i: number, v: number) => void;
  private now: (i: number) => number;

  constructor(fs: number, apply: (i: number, v: number) => void, now: (i: number) => number) {
    this.glide = Math.round(0.15 * fs); this.apply = apply; this.now = now;
  }
  get any(): boolean { return this.lanes.some((l) => l.t.length > 0); }

  private can(i: number, pos: number): boolean {
    return this.recording && this.playing && !this.rolling && this.armed[i] === 1
      && (this.punchTo < 0 || (pos >= this.punchFrom && pos < this.punchTo));
  }
  private show(i: number, v: number) { this.apply(i, v); this.shown.add(i); }
  private rewind(i: number, pos: number) { this.cursor[i] = firstFrom(this.lanes[i].t, pos + 1); }
  private plan(pos: number) {
    let n = Infinity;
    for (let i = 0; i < COUNT; i++) { const t = this.lanes[i].t, c = this.cursor[i]; if (c < t.length && t[c] < n) n = t[c]; }
    this.next = n;
    if (this.punchFrom > pos) n = Math.min(n, this.punchFrom);
    if (this.punchTo > pos) n = Math.min(n, this.punchTo);
    for (const w of this.writes.values()) if (w.glideAt >= 0) n = Math.min(n, pos + 240);
    this.wake = n;
  }

  /** Playback starts, or jumps, here: put every automated control where it belongs. */
  start(pos: number) {
    this.playing = true;
    for (let i = 0; i < COUNT; i++) {
      const l = this.lanes[i];
      this.cursor[i] = firstFrom(l.t, pos);
      if (l.t.length && PARAMS[i].kind !== 'trigger' && !this.held.has(i)) this.show(i, valueAt(l, this.base[i], pos));
    }
    this.enter(pos);
    this.plan(pos - 1);
  }
  /** Stopped, and the song position moved: show what the moves say here. */
  look(pos: number) {
    for (let i = 0; i < COUNT; i++) if (this.lanes[i].t.length && PARAMS[i].kind !== 'trigger') this.show(i, valueAt(this.lanes[i], this.base[i], pos));
  }
  /** Recording has just become possible: pick up what is being held, or everything in Write. */
  private enter(pos: number) {
    for (let i = 0; i < COUNT; i++) if ((this.mode === 'write' || this.held.has(i)) && this.can(i, pos)) this.begin(i, pos, false);
  }
  /** The run-up is over and the real start point has been reached. */
  arrive(pos: number) { this.rolling = false; this.enter(pos); this.plan(pos - 1); }

  stop(pos: number) { this.endAll(pos, false); this.closePass(); this.playing = false; this.rolling = false; this.wake = Infinity; }
  /** The loop is about to go round. Each time round is a pass of its own. */
  wrap(end: number, to: number, section: boolean) {
    this.endAll(end, section); this.closePass();
    if (this.mode === 'write') this.recording = false; // or it would wipe what was just written
    this.start(to);
  }

  tick(pos: number) {
    if (pos === this.punchTo) this.endAll(pos, true);
    else if (pos === this.punchFrom) this.enter(pos);
    if (pos >= this.next) {
      for (let i = 0; i < COUNT; i++) {
        const l = this.lanes[i];
        while (this.cursor[i] < l.t.length && l.t[this.cursor[i]] <= pos) {
          const v = l.v[this.cursor[i]++];
          if (this.writes.has(i)) continue;
          if (PARAMS[i].kind === 'trigger' || !this.held.has(i)) this.show(i, v);
        }
      }
    }
    for (const [i, w] of this.writes) {
      if (w.glideAt < 0) continue;
      const k = (pos - w.glideAt) / this.glide;
      if (k >= 1) this.end(i, pos, true);
      else { const v = w.glideFrom + (valueAt(this.lanes[i], this.base[i], pos) - w.glideFrom) * k; this.put(w, pos, v); this.show(i, v); }
    }
    this.plan(pos);
  }

  /** The user moved a control. */
  set(i: number, v: number, pos: number) {
    const kind = PARAMS[i].kind, l = this.lanes[i];
    this.apply(i, v);
    let w = this.writes.get(i);
    if (!w && this.can(i, pos)) w = this.begin(i, pos, kind === 'switch');
    if (w) { w.glideAt = -1; this.put(w, pos, v); if (kind === 'trigger' && this.mode !== 'write') this.end(i, pos + 1, false); return; }
    // Not recording: this is the control's plain setting, unless recorded moves are in charge here.
    if (kind !== 'trigger' && (!l.t.length || pos < l.t[0])) { this.base[i] = v; this.rebased.add(i); }
  }
  /** The user took hold of a control or let go. sticky: stays where it is put, even in Touch. */
  touch(i: number, on: boolean, pos: number, sticky = false) {
    if (on) {
      this.held.add(i);
      const w = this.writes.get(i) ?? (this.can(i, pos) ? this.begin(i, pos, sticky) : undefined);
      if (w) { w.glideAt = -1; w.sticky ||= sticky; }
      return;
    }
    this.held.delete(i);
    const w = this.writes.get(i);
    if (w) {
      if (this.mode !== 'touch' || w.sticky) return;
      if (PARAMS[i].kind === 'dial') { w.glideAt = pos; w.glideFrom = w.last; this.plan(pos); } else this.end(i, pos, true);
    } else if (this.playing && this.lanes[i].t.length) this.show(i, valueAt(this.lanes[i], this.base[i], pos));
  }

  private begin(i: number, pos: number, sticky: boolean): Write {
    const old = this.writes.get(i);
    if (old) return old;
    const w: Write = { from: pos, t: [], v: [], last: this.now(i), sticky, glideAt: -1, glideFrom: 0 };
    if (PARAMS[i].kind !== 'trigger') this.put(w, pos, w.last);
    this.writes.set(i, w);
    return w;
  }
  private put(w: Write, pos: number, v: number) { w.t.push(pos); w.v.push(v); w.last = v; }

  /**
   * Fold a write into its lane. Afterwards the older moves carry on. If there were none later on,
   * the new value holds to the end of the song, unless `back` insists on returning.
   */
  private end(i: number, pos: number, back: boolean) {
    const w = this.writes.get(i)!, old = this.lanes[i], trigger = PARAMS[i].kind === 'trigger';
    this.writes.delete(i);
    const a = firstFrom(old.t, w.from), b = firstFrom(old.t, pos);
    const t = [...old.t.slice(0, a), ...w.t], v = [...old.v.slice(0, a), ...w.v];
    const restore = !trigger && (back || old.t.length > a + (old.t[a] === w.from ? 1 : 0) || (this.mode === 'touch' && !w.sticky));
    const under = valueAt(old, this.base[i], pos);
    if (restore && old.t[b] !== pos) { t.push(pos); v.push(under); }
    this.change(i, tidy([...t, ...old.t.slice(b)], [...v, ...old.v.slice(b)], this.base[i], trigger));
    this.rewind(i, pos - 1);
    if (restore && !this.held.has(i)) this.show(i, under);
    this.plan(pos - 1);
  }
  private endAll(pos: number, back: boolean) { for (const i of [...this.writes.keys()]) this.end(i, pos, back); }
  private change(i: number, m: Moves) {
    if (same(m, this.lanes[i])) return;
    if (!this.before.has(i)) this.before.set(i, this.lanes[i]);
    this.lanes[i] = m;
  }
  private closePass() {
    const before = [...this.before].filter(([i, m]) => !same(m, this.lanes[i]));
    this.before.clear();
    if (before.length) this.passes.push({ before, after: before.map(([i]) => [i, this.lanes[i]]) });
  }

  setRecording(on: boolean, mode: Mode, armed: ArrayLike<number>, pos: number) {
    if (mode !== this.mode) this.endAll(pos, false);
    this.mode = mode; this.recording = on; this.armed.set(armed);
    for (const i of [...this.writes.keys()]) if (!this.can(i, pos)) this.end(i, pos, false);
    if (!on) this.closePass();
    this.enter(pos);
    if (this.playing) this.plan(pos - 1);
  }
  setPunch(from: number, to: number, pos: number) {
    this.punchFrom = to > from ? from : -1; this.punchTo = to > from ? to : -1;
    for (const i of [...this.writes.keys()]) if (!this.can(i, pos)) this.end(i, pos, false);
    if (this.playing) { this.enter(pos); this.plan(pos - 1); }
  }
  /** Undo, redo, clear and (later) project loading. */
  setLane(i: number, m: Moves, pos: number) {
    this.writes.delete(i);
    this.lanes[i] = m;
    this.rewind(i, pos);
    if (PARAMS[i].kind !== 'trigger') this.show(i, valueAt(m, this.base[i], pos));
    if (this.playing) this.plan(pos);
  }
}
