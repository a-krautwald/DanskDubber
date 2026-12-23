import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/engine/engine.ts';
import { clearRange, valueAt, type Mode, type Moves } from '../src/engine/automation.ts';
import { PARAMS, PARAM_INDEX } from '../src/engine/params.ts';

const FS = 48000, B = 128;
const ix = (id: string) => PARAM_INDEX.get(id)!;
const stem = (hz: number, secs: number) => Float32Array.from({ length: secs * FS }, (_, i) => 0.3 * Math.sin(2 * Math.PI * hz * i / FS) * (i % 24000 < 6000 ? 1 : 0.1));
const desk = (secs = 6) => { const e = new Engine(FS); e.setStem(0, stem(330, secs)); e.setStem(1, stem(500, secs)); e.loop = false; return e; };
const rec = (e: Engine, mode: Mode = 'touch', groups?: string[]) => e.auto.setRecording(true, mode, PARAMS.map((p) => !groups || groups.includes(p.group) ? 1 : 0), e.pos);
const off = (e: Engine) => e.auto.setRecording(false, e.auto.mode, PARAMS.map(() => 1), e.pos);
type Act = [number, (e: Engine) => void];
/** Run for some seconds, performing actions at given times counted from now. */
const run = (e: Engine, secs: number, acts: Act[] = []) => {
  const n = Math.ceil(secs * FS / B) * B, L = new Float32Array(n), R = new Float32Array(n), todo = [...acts];
  for (let i = 0; i < n; i += B) { while (todo.length && todo[0][0] * FS <= i) todo.shift()![1](e); e.render(L.subarray(i, i + B), R.subarray(i, i + B)); }
  return L;
};
const at = (e: Engine, id: string, secs: number) => valueAt(e.auto.lanes[ix(id)], e.auto.base[ix(id)], Math.round(secs * FS));
const near = (a: number, b: number, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const hold = (id: string, from: number, to: number): Act[] => [[from, (e) => { e.touch(ix(id), true); e.set(id, 1); }], [to, (e) => { e.set(id, 0); e.touch(ix(id), false); }]];

test('playback repeats the performance exactly, sample for sample', () => {
  const live = desk(); rec(live, 'latch'); live.play(true);
  const a = run(live, 5, [...hold('ch0.echoThrow', 0.5, 0.9), [1, (e) => { e.touch(ix('ch0.fader'), true); }], [1.1, (e) => e.set('ch0.fader', 0.4)], [1.2, (e) => e.set('ch0.fader', 0.6)], [1.3, (e) => e.touch(ix('ch0.fader'), false)],
    [2, (e) => e.set('ch1.mute', 1)], [2.5, (e) => e.kickSpring()], [3, (e) => e.set('knob.step', 6)], [3.5, (e) => e.set('knob.step', 0)]]);
  live.play(false);
  const again = desk(); again.auto.lanes.forEach((_, i) => again.setLane(i, live.auto.lanes[i])); again.play(true);
  assert.deepEqual(run(again, 5), a);
});

test('overdubbing one channel leaves the others alone, and a pass can be undone', () => {
  const e = desk(); rec(e, 'latch', ['ch0']); e.play(true); run(e, 3, [[1, (x) => x.set('ch0.mute', 1)], [2, (x) => x.set('ch0.mute', 0)]]); e.play(false);
  const drums = e.auto.lanes[ix('ch0.mute')]; assert.equal(drums.t.length, 2);
  e.seek(0); rec(e, 'latch', ['ch1']); e.play(true);
  run(e, 3, [[0.5, (x) => x.set('ch1.mute', 1)], [1.5, (x) => x.set('ch1.mute', 0)]]); e.play(false);
  assert.equal(e.auto.lanes[ix('ch0.mute')], drums); near(at(e, 'ch1.mute', 1), 1);
  assert.equal(e.auto.passes.length, 2);
  for (const [i, m] of e.auto.passes[1].before) e.setLane(i, m);
  assert.equal(e.auto.lanes[ix('ch1.mute')].t.length, 0); assert.equal(e.auto.lanes[ix('ch0.mute')], drums);
});

test('Touch: a fader glides back when released, a mute stays put, a throw ends', () => {
  const e = desk(); rec(e); e.play(true);
  run(e, 4, [[0.5, (x) => { x.touch(ix('ch0.fader'), true); x.set('ch0.fader', 0.3); }], [1, (x) => x.touch(ix('ch0.fader'), false)], [1.5, (x) => x.set('ch0.mute', 1)], ...hold('ch1.springThrow', 2, 2.5)]); e.play(false);
  near(at(e, 'ch0.fader', 0.2), 0.75); near(at(e, 'ch0.fader', 0.9), 0.3); near(at(e, 'ch0.fader', 1.08), 0.52, 0.08); near(at(e, 'ch0.fader', 1.5), 0.75, 0);
  near(at(e, 'ch0.mute', 1.4), 0); near(at(e, 'ch0.mute', 5.9), 1); near(at(e, 'ch1.springThrow', 2.2), 1); near(at(e, 'ch1.springThrow', 2.6), 0);
});

test('redoing part of a mute track keeps what comes after the stop', () => {
  const e = desk(); rec(e); e.play(true); run(e, 5, [[1, (x) => x.set('ch0.mute', 1)], [2, (x) => x.set('ch0.mute', 0)], [4, (x) => x.set('ch0.mute', 1)]]); e.play(false);
  e.seek(0); e.play(true); run(e, 3, [[0.5, (x) => x.set('ch0.mute', 1)], [1.5, (x) => x.set('ch0.mute', 0)]]); e.play(false);
  for (const [s, v] of [[0.3, 0], [0.7, 1], [1.7, 0], [3.5, 0], [4.5, 1]]) near(at(e, 'ch0.mute', s), v);
});

test('Write replaces everything on the armed channel and nothing else', () => {
  const e = desk(); rec(e, 'latch'); e.play(true); run(e, 4, [[1, (x) => { x.set('ch0.mute', 1); x.set('ch1.mute', 1); }], [2, (x) => { x.set('ch0.mute', 0); x.set('ch1.mute', 0); }]]); e.play(false);
  e.seek(0); rec(e, 'write', ['ch0']); e.play(true); run(e, 5); e.play(false);
  assert.equal(e.auto.lanes[ix('ch0.mute')].t.length, 0); near(at(e, 'ch1.mute', 1.5), 1);
  assert.equal(e.auto.lanes.filter((l) => l.t.length).length, 1, 'untouched controls get no lane');
});

test('Punch records only inside the section and comes back afterwards', () => {
  const e = desk(); e.setSection(FS, 2 * FS, false, true); rec(e, 'latch'); e.play(true);
  run(e, 4, [[0.5, (x) => { x.touch(ix('ch0.fader'), true); x.set('ch0.fader', 0.5); }], [1.5, (x) => x.set('ch0.fader', 0.2)], [3, (x) => x.set('ch0.fader', 0.9)], [3.5, (x) => x.touch(ix('ch0.fader'), false)]]); e.play(false);
  const l = e.auto.lanes[ix('ch0.fader')]; assert.ok(l.t.every((t) => t >= FS && t <= 2 * FS));
  near(at(e, 'ch0.fader', 1.2), 0.5); near(at(e, 'ch0.fader', 1.8), 0.2); near(at(e, 'ch0.fader', 2.5), e.auto.base[ix('ch0.fader')]);
});

test('looping a section goes round, and each round is its own pass', () => {
  const e = desk(); e.loop = true; e.setSection(FS, 2 * FS, true, false); e.seek(FS); rec(e); e.play(true);
  run(e, 2.5, [[0.5, (x) => x.set('ch0.mute', 1)], [1.2, (x) => x.set('ch0.mute', 0)], [1.8, (x) => x.set('ch0.mute', 1)]]);
  assert.ok(e.pos >= FS && e.pos < 2 * FS); assert.equal(e.auto.passes.length, 2); e.play(false); near(at(e, 'ch0.mute', 3), 0);
});

test('an unarmed control can be tried out, then recorded moves take over again', () => {
  const e = desk(); rec(e, 'latch'); e.play(true); run(e, 3, [[0.5, (x) => x.set('ch0.fader', 0.5)]]); e.play(false); off(e);
  const lane = e.auto.lanes[ix('ch0.fader')]; e.seek(0); e.play(true);
  run(e, 2, [[1, (x) => { x.touch(ix('ch0.fader'), true); x.set('ch0.fader', 0.1); }], [1.5, (x) => x.touch(ix('ch0.fader'), false)]]);
  assert.equal(e.auto.lanes[ix('ch0.fader')], lane); near(e.current(ix('ch0.fader')), 0.5, 0);
});

test('spring kicks add up across passes', () => {
  const e = desk(); rec(e); e.play(true); run(e, 3, [[1, (x) => x.kickSpring()], [2, (x) => x.kickSpring()]]); e.play(false);
  e.seek(0); e.play(true); run(e, 3, [[1.5, (x) => x.kickSpring()]]); e.play(false);
  assert.equal(e.auto.lanes[ix('spring.kick')].t.length, 3);
});

test('starting mid-song brings the echoes that were already in the air', () => {
  const make = () => { const e = desk(8); e.set('echo.wow', 0); rec(e); return e; };
  const e = make(); e.play(true); run(e, 6, [...hold('ch0.echoThrow', 2, 2.4), [2.5, (x) => { x.set('ch0.mute', 1); x.set('ch1.mute', 1); }]]); e.play(false); off(e);
  e.panic(); e.seek(4 * FS); e.play(true); assert.equal(e.place, 4 * FS);
  let wait = 0; const L = new Float32Array(B), R = new Float32Array(B);
  do { e.render(L, R); wait++; } while (e.place !== e.pos || e.pos < 4 * FS);
  assert.ok(wait * B / FS < 0.8, `waited ${wait * B / FS}s`);
  const heard = run(e, 1); let s = 0; for (const x of heard) s += x * x; assert.ok(Math.sqrt(s / heard.length) > 0.005);
});

test('clearing a section removes its moves only', () => {
  const m: Moves = { t: [10, 20, 30, 40], v: [1, 0, 1, 0] }, i = ix('ch0.mute');
  const c = clearRange(i, m, 0, 15, 35); assert.deepEqual([5, 12, 25, 36, 45].map((x) => valueAt(c, 0, x)), [0, 1, 1, 1, 0]);
  assert.equal(clearRange(i, m, 0, 0, 100).t.length <= 1, true); assert.equal(valueAt(clearRange(i, m, 0, 0, 100), 0, 50), 0);
});
