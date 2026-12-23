import test from 'node:test';
import assert from 'node:assert/strict';
import { guessStyle, MidiMap, readMessage, toN, toV, type Source, type Surface } from '../src/midi/midi.ts';
import { PARAMS, PARAM_INDEX } from '../src/engine/params.ts';

const make = () => {
  const v = new Map(PARAMS.map((p) => [p.id, p.def])), log: string[] = [];
  const s: Surface = { get: (id) => v.get(id)!, set: (id, x) => { v.set(id, x); log.push(`set ${id} ${+x.toFixed(2)}`); }, brush: (id, x) => { v.set(id, x); log.push(`brush ${id}`); }, touch: (id, on) => log.push(`touch ${id} ${on}`), act: (n) => log.push(`do ${n}`) };
  const map = new MidiMap(s), send = (...d: number[]) => map.handle(readMessage('X', d)!); return { v, log, map, send };
};
const cc = (n: number): Source => ({ device: 'X', type: 'cc', channel: 0, number: n }), note = (n: number): Source => ({ device: 'X', type: 'note', channel: 0, number: n });

test('messages are read, and clock and mode messages ignored', () => {
  assert.equal(readMessage('X', [0xf8]), null); assert.equal(readMessage('X', [0xb0, 123, 0]), null);
  assert.deepEqual(readMessage('X', [0xb2, 7, 127]), { source: { device: 'X', type: 'cc', channel: 2, number: 7 }, value: 1, raw: 127, press: true });
  assert.equal(readMessage('X', [0x90, 36, 0])!.press, false); assert.equal(readMessage('X', [0xe0, 127, 127])!.value, 1);
});
test('a fader waits to be picked up, then follows, and lets go when moved elsewhere', () => {
  const { v, map, send } = make(); map.assign(cc(1), 'ch0.fader');
  assert.equal(send(0xb0, 1, 10), 'ch0.fader'); assert.equal(v.get('ch0.fader'), 0.75); send(0xb0, 1, 60); assert.equal(v.get('ch0.fader'), 0.75);
  assert.equal(send(0xb0, 1, 100), null); assert.ok(Math.abs(v.get('ch0.fader')! - 100 / 127) < 1e-9); send(0xb0, 1, 20); assert.ok(v.get('ch0.fader')! < 0.2);
  v.set('ch0.fader', 0.9); send(0xb0, 1, 25); assert.equal(v.get('ch0.fader'), 0.9);
  map.pickup = false; send(0xb0, 1, 0); assert.equal(v.get('ch0.fader'), 0);
});
test('pads: mutes toggle, throws hold, kick hits, filter steps, transport acts', () => {
  const { v, log, map, send } = make();
  for (const [n, t] of [[1, 'ch0.mute'], [2, 'ch0.echoThrow'], [3, 'spring.kick'], [4, 'knob.step'], [5, 'do:play'], [6, 'echo.feedback']] as const) map.assign(note(n), t);
  send(0x90, 1, 90); send(0x80, 1, 0); assert.equal(v.get('ch0.mute'), 1); send(0x90, 1, 90); send(0x90, 1, 0); assert.equal(v.get('ch0.mute'), 0);
  log.length = 0; send(0x90, 2, 30); send(0x80, 2, 0); assert.deepEqual(log, ['touch ch0.echoThrow true', 'set ch0.echoThrow 1', 'set ch0.echoThrow 0', 'touch ch0.echoThrow false']);
  log.length = 0; send(0x90, 3, 9); send(0x80, 3, 0); send(0x90, 5, 9); send(0x80, 5, 0); assert.deepEqual(log, ['set spring.kick 1', 'do play']);
  send(0x90, 4, 9); assert.equal(v.get('knob.step'), 1); v.set('knob.step', 10); send(0x80, 4, 0); send(0x90, 4, 9); assert.equal(v.get('knob.step'), 0);
  send(0x90, 6, 9); assert.equal(v.get('echo.feedback'), 1.2); send(0x80, 6, 0); assert.equal(v.get('echo.feedback'), 0.5);
});
test('a button that sends CC works for switches', () => {
  const { v, map, send } = make(); map.assign(cc(9), 'ch1.solo'); send(0xb0, 9, 127); send(0xb0, 9, 0); assert.equal(v.get('ch1.solo'), 1); send(0xb0, 9, 127); assert.equal(v.get('ch1.solo'), 0);
});
test('endless knobs are recognised and turn both ways', () => {
  assert.equal(guessStyle([10, 11, 12, 13]), 'absolute'); assert.equal(guessStyle([1, 1, 1, 2]), 'twos'); assert.equal(guessStyle([127, 127, 126]), 'twos'); assert.equal(guessStyle([65, 65, 65]), 'offset'); assert.equal(guessStyle([63, 63, 62]), 'offset'); assert.equal(guessStyle([1, 1, 65, 65]), 'sign');
  for (const [st, up, down] of [['twos', 5, 123], ['offset', 69, 59], ['sign', 5, 69]] as const) { const { v, map, send } = make(); map.assign(cc(1), 'ch0.pan', st); send(0xb0, 1, up); assert.ok(Math.abs(v.get('ch0.pan')! - 0.1) < 1e-9); send(0xb0, 1, down); assert.ok(Math.abs(v.get('ch0.pan')!) < 1e-9); }
});
test('the filter follows a knob in steps, and log controls round-trip', () => {
  const { v, map, send } = make(); map.assign(cc(1), 'knob.step'); for (let i = 0; i <= 127; i++) send(0xb0, 1, i); assert.equal(v.get('knob.step'), 10); for (let i = 127; i >= 60; i--) send(0xb0, 1, i); assert.equal(v.get('knob.step'), 5);
  const d = PARAMS[PARAM_INDEX.get('echo.time')!]; assert.ok(Math.abs(toV(d, toN(d, 400)) - 400) < 1e-6);
});
test('one pairing per control and per knob; maps survive saving, and junk is dropped', () => {
  const { map } = make(); map.assign(cc(1), 'ch0.fader'); map.assign(cc(2), 'ch0.fader'); map.assign(cc(2), 'ch1.fader'); assert.equal(map.list.size, 1); map.assign(note(3), 'do:play');
  const b = make().map; b.load(JSON.parse(JSON.stringify(map))); assert.deepEqual([...b.list.values()], [...map.list.values()]);
  b.load({ list: [{ source: { device: 'X', type: 'cc', channel: 0, number: 1 }, target: 'nope' }, null, 5] }); assert.equal(b.list.size, 0); b.load(null); assert.equal(b.pickup, true);
});
