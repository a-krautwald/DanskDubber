import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/engine/engine.ts';
import { TapeEcho } from '../src/engine/echo.ts';
import { renderTestLoop } from '../src/audio/testloop.ts';

const FS = 48000;
const rms = (a: Float32Array, from = 0, to = a.length) => { let s = 0; for (let i = from; i < to; i++) s += a[i] * a[i]; return Math.sqrt(s / (to - from)); };
const peak = (a: Float32Array) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
const run = (e: Engine, secs: number, block = 128) => {
  const n = Math.round(secs * FS), L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i += block) e.process(L.subarray(i, i + block), R.subarray(i, i + block));
  return { L, R };
};
const tone = (hz: number, secs: number, g = 0.4) => Float32Array.from({ length: secs * FS }, (_, i) => g * Math.sin(2 * Math.PI * hz * i / FS));
const burst = (total: number) => { const b = new Float32Array(total * FS); b.set(tone(700, 0.05)); return b; };

test('echo repeats arrive at the set time', () => {
  const e = new TapeEcho(FS), out = new Float32Array(FS);
  for (let i = 0; i < FS; i++) out[i] = e.tick(i < 200 ? 0.5 : 0, 625, 0, 0);
  const first = out.findIndex((x) => Math.abs(x) > 0.05);
  assert.ok(Math.abs(first / FS - 0.625) < 0.002, `first repeat at ${first / FS}`);
});

test('high feedback keeps ringing but never runs away; moderate feedback dies', () => {
  for (const [fb, rings] of [[1.2, true], [0.5, false]] as const) {
    const e = new Engine(FS); e.setStem(0, burst(60)); e.set('ch0.echo', 1); e.set('echo.feedback', fb); e.set('echo.time', 200); e.set('echo.toSpring', 0);
    e.playing = true;
    const { L } = run(e, 25);
    assert.ok(peak(L) <= 0.98 && L.every(Number.isFinite));
    const tail = rms(L, 23 * FS);
    assert.equal(tail > 0.02, rings, `feedback ${fb} tail ${tail}`);
  }
});

test('echo and spring feeding each other at maximum stays bounded, and panic silences it', () => {
  const e = new Engine(FS); e.setStem(0, burst(60));
  for (const [k, v] of [['ch0.echo', 1], ['ch0.spring', 1], ['echo.feedback', 1.2], ['echo.toSpring', 1], ['spring.toEcho', 1], ['spring.decay', 1]] as const) e.set(k, v);
  e.playing = true;
  const { L } = run(e, 20); assert.ok(peak(L) <= 0.98 && L.every(Number.isFinite));
  e.playing = false; run(e, 0.1); e.panic();
  assert.ok(peak(run(e, 1).L.subarray(FS / 2)) < 1e-4);
});

test('a throw reaches the echo from a muted channel; a normal send does not', () => {
  const level = (id: string) => {
    const e = new Engine(FS); e.setStem(0, tone(700, 5)); e.set('ch0.mute', 1); e.set(id, 1); run(e, 0.1); e.playing = true;
    return rms(run(e, 2).L, FS);
  };
  assert.ok(level('ch0.echoThrow') > 0.05); assert.ok(level('ch0.springThrow') > 0.01); assert.ok(level('ch0.echo') < 1e-4);
});

test('Big Knob removes the bass and leaves the top', () => {
  const level = (hz: number, step: number) => {
    const e = new Engine(FS); e.setStem(0, tone(hz, 3, 0.1)); e.set('knob.step', step); e.playing = true; return rms(run(e, 1).L, FS / 2);
  };
  assert.ok(level(60, 6) < level(60, 0) * 0.01); assert.ok(level(6000, 6) > level(6000, 0) * 0.85);
});

test('EQ and mute do what they say', () => {
  const level = (id: string, v: number, hz: number) => { const e = new Engine(FS); e.setStem(0, tone(hz, 3, 0.05)); e.set(id, v); e.playing = true; return rms(run(e, 1).L, FS / 2); };
  const db = (a: number, b: number) => 20 * Math.log10(a / b);
  assert.ok(Math.abs(db(level('ch0.low', 12, 40), level('ch0.low', 0, 40)) - 12) < 1.5);
  assert.ok(Math.abs(db(level('ch0.high', -12, 12000), level('ch0.high', 0, 12000)) + 12) < 1.5);
  assert.ok(Math.abs(db(level('ch0.mid', 12, 900), level('ch0.mid', 0, 900)) - 12) < 1.5);
  assert.ok(level('ch0.mute', 1, 700) < 1e-5);
});

test('spring kick is audible and dies away', () => {
  const e = new Engine(FS); e.set('spring.toEcho', 0); run(e, 0.1); e.kickSpring(); const { L } = run(e, 8);
  assert.ok(peak(L.subarray(0, FS)) > 0.15, `kick ${peak(L.subarray(0, FS))}`); assert.ok(rms(L, 7 * FS) < 0.003);
});

test('the same performance gives the same audio whatever the block size', () => {
  const make = (block: number) => { const e = new Engine(FS); e.setStem(0, burst(3)); e.set('ch0.echo', 1); e.set('echo.wow', 1); e.playing = true; e.kickSpring(); return run(e, 3, block).L; };
  assert.deepEqual(make(128), make(4096));
});

test('runs comfortably faster than real time with the test loop', () => {
  const e = new Engine(FS); renderTestLoop(FS).forEach((s, i) => { assert.ok(peak(s) < 1.1 && peak(s) > 0.1, `stem ${i} peak ${peak(s)}`); e.setStem(i, s); e.set(`ch${i}.echo`, 0.4); e.set(`ch${i}.spring`, 0.4); });
  e.playing = true; const t = performance.now(); run(e, 10); const x = 10000 / (performance.now() - t);
  console.log(`speed: ${x.toFixed(1)}x real time`); assert.ok(x > 2);
});

test('tape wobble bends the pitch smoothly, without grain', () => {
  // Remove the tone and its slow wobble; what is left is grit. Measured on sample-to-sample curvature.
  const curve = (wow: number) => {
    const e = new TapeEcho(FS), w = 2 * Math.PI * 1000 / FS; let a = 0, b = 0, s = 0;
    for (let i = 0; i < FS * 3; i++) { const y = e.tick(0.05 * Math.sin(w * i), 400, 0, wow); if (i > FS * 2) s += (y - 2 * Math.cos(w) * b + a) ** 2; a = b; b = y; }
    return Math.sqrt(s / FS);
  };
  assert.ok(curve(0.3) < 5e-5, `grit ${curve(0.3)}`);
});
