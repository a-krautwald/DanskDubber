import { PARAMS, PARAM_INDEX, type ParamDef } from '../engine/params.ts';

/** How a knob sends its movements. The three "endless" kinds send steps rather than positions. */
export type Style = 'absolute' | 'twos' | 'offset' | 'sign';
export const STYLES: [Style, string][] = [['absolute', 'Knob or fader'], ['twos', 'Endless knob, type 1'], ['offset', 'Endless knob, type 2'], ['sign', 'Endless knob, type 3']];

export interface Source { device: string; type: 'cc' | 'note' | 'bend'; channel: number; number: number }
/** target is a control id such as ch0.fader, or do:play and friends for the transport. */
export interface Mapping { source: Source; target: string; style: Style }

/** The part of the desk that MIDI needs. */
export interface Surface {
  get(id: string): number;
  set(id: string, v: number): void;
  brush(id: string, v: number): void;
  touch(id: string, on: boolean, sticky?: boolean): void;
  act(name: string): void;
}

export const keyOf = (s: Source) => `${s.device}|${s.type}|${s.channel}|${s.number}`;
export function sourceName(s: Source): string {
  return `${s.type === 'cc' ? `CC ${s.number}` : s.type === 'note' ? `Note ${s.number}` : 'Pitch bend'} · ch ${s.channel + 1}`;
}

/** Understand one MIDI message. value runs from 0 to 1; raw is the 7-bit number. */
export function readMessage(device: string, d: ArrayLike<number>): { source: Source; value: number; raw: number; press: boolean } | null {
  const kind = d[0] & 0xf0, channel = d[0] & 15;
  if (d[0] >= 0xf0 || d.length < 3) return null; // clock and other system traffic
  if (kind === 0xb0) return d[1] >= 120 ? null : { source: { device, type: 'cc', channel, number: d[1] }, value: d[2] / 127, raw: d[2], press: d[2] >= 64 };
  if (kind === 0x90 || kind === 0x80) { const on = kind === 0x90 && d[2] > 0; return { source: { device, type: 'note', channel, number: d[1] }, value: on ? d[2] / 127 : 0, raw: d[2], press: on }; }
  if (kind === 0xe0) { const v = (d[2] << 7) | d[1]; return { source: { device, type: 'bend', channel, number: 0 }, value: v / 16383, raw: d[2], press: v >= 8192 }; }
  return null;
}

/** Steps turned, positive to the right. */
export function steps(style: Style, raw: number): number {
  if (style === 'twos') return raw < 64 ? raw : raw - 128;
  if (style === 'offset') return raw - 64;
  if (style === 'sign') return raw < 64 ? raw : -(raw - 64);
  return 0;
}
/** An endless knob repeats the same small numbers, which a position never does. */
export function guessStyle(raws: number[]): Style {
  if (raws.length < 3 || !raws.some((r, i) => i > 0 && r === raws[i - 1])) return 'absolute';
  if (raws.every((r) => r >= 48 && r <= 80 && r !== 64)) return raws.every((r) => r > 64) && raws[0] > 64 && raws.some((r) => r > 72) ? 'sign' : 'offset';
  if (raws.every((r) => (r >= 1 && r <= 16) || r >= 112)) return 'twos';
  if (raws.every((r) => (r >= 1 && r <= 16) || (r >= 65 && r <= 80))) return 'sign';
  return 'absolute';
}

const LOG = new Set(['echo.time', 'echo.tone', 'phaser.rate', 'siren.pitch', 'siren.rate']);
export const toN = (d: ParamDef, v: number) => LOG.has(d.id) ? Math.log(v / d.min) / Math.log(d.max / d.min) : (v - d.min) / (d.max - d.min);
export const toV = (d: ParamDef, n: number) => { const x = Math.min(1, Math.max(0, n)); return LOG.has(d.id) ? d.min * Math.pow(d.max / d.min, x) : d.min + x * (d.max - d.min); };

interface State { sent: number; last: number; hooked: boolean; down: boolean; before: number }

export class MidiMap {
  readonly list = new Map<string, Mapping>();
  /** Wait until a knob passes the control's real position, instead of jumping to it. */
  pickup = true;
  private states = new Map<string, State>();
  private desk: Surface;
  constructor(desk: Surface) { this.desk = desk; }

  /** One movement, one control: a new pairing replaces whatever either side had before. */
  assign(source: Source, target: string, style: Style = 'absolute'): Mapping {
    this.remove(target);
    const m: Mapping = { source, target, style };
    this.list.set(keyOf(source), m); this.states.delete(keyOf(source));
    return m;
  }
  remove(target: string) { for (const [k, m] of this.list) if (m.target === target) { this.list.delete(k); this.states.delete(k); } }
  forTarget(target: string): Mapping | undefined { for (const m of this.list.values()) if (m.target === target) return m; return undefined; }

  /** Returns the control's id when a knob is still waiting to catch up, for a hint on screen. */
  handle(msg: NonNullable<ReturnType<typeof readMessage>>): string | null {
    const k = keyOf(msg.source), m = this.list.get(k);
    if (!m) return null;
    let s = this.states.get(k);
    if (!s) this.states.set(k, s = { sent: NaN, last: NaN, hooked: false, down: false, before: 0 });
    const pressed = msg.press && !s.down, released = !msg.press && s.down;
    s.down = msg.press;

    if (m.target.startsWith('do:')) { if (pressed) this.desk.act(m.target.slice(3)); return null; }
    const d = PARAMS[PARAM_INDEX.get(m.target) ?? -1];
    if (!d) return null;
    const id = d.id, cur = this.desk.get(id), button = msg.source.type === 'note';

    if (d.kind === 'trigger') { if (pressed) this.desk.set(id, 1); return null; }
    if (d.kind === 'hold') {
      if (pressed) { this.desk.touch(id, true); this.desk.set(id, 1); } else if (released) { this.desk.set(id, 0); this.desk.touch(id, false); }
      return null;
    }
    if (d.kind === 'switch' && d.max === 1) { if (pressed) this.desk.set(id, cur > 0.5 ? 0 : 1); return null; }
    if (button) {
      if (d.kind === 'switch') { if (pressed) this.desk.set(id, cur >= d.max ? d.min : cur + 1); } // a pad steps through the positions
      else if (pressed) { s.before = cur; this.desk.touch(id, true); this.desk.set(id, d.max); } // a pad on a knob: full while held
      else if (released) { this.desk.set(id, s.before); this.desk.touch(id, false); }
      return null;
    }
    const move = (v: number) => { if (d.kind === 'switch') { v = Math.round(v); if (v !== cur) this.desk.set(id, v); } else this.desk.brush(id, v); };
    if (m.style !== 'absolute') {
      const n = steps(m.style, msg.raw);
      if (d.kind === 'switch') move(Math.min(d.max, Math.max(d.min, cur + Math.sign(n)))); else move(toV(d, toN(d, cur) + n / 100));
      return null;
    }
    const at = toN(d, cur), n = msg.value;
    if (this.pickup) {
      const loose = d.kind === 'switch' ? 0.6 / (d.max - d.min) : 0.02;
      if (s.hooked && Math.abs(at - s.sent) > loose) s.hooked = false; // moved by hand or by a recorded move
      if (!s.hooked) {
        s.hooked = Math.abs(n - at) <= loose + 0.012 || (!Number.isNaN(s.last) && (s.last - at) * (n - at) <= 0);
        s.last = n;
        if (!s.hooked) return id;
      }
    }
    s.last = n;
    move(toV(d, n));
    s.sent = toN(d, this.desk.get(id));
    return null;
  }

  toJSON() { return { pickup: this.pickup, list: [...this.list.values()] }; }
  load(x: unknown) {
    const o = x as { pickup?: unknown; list?: unknown };
    this.pickup = o?.pickup !== false; this.list.clear(); this.states.clear();
    for (const m of Array.isArray(o?.list) ? o.list as Mapping[] : []) {
      const s = m?.source;
      if (!s || typeof s.device !== 'string' || !['cc', 'note', 'bend'].includes(s.type) || !Number.isInteger(s.channel) || !Number.isInteger(s.number) || typeof m.target !== 'string') continue;
      if (!m.target.startsWith('do:') && !PARAM_INDEX.has(m.target)) continue;
      this.assign({ device: s.device, type: s.type, channel: s.channel, number: s.number }, m.target, STYLES.some(([t]) => t === m.style) ? m.style : 'absolute');
    }
  }
}
