import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/engine/engine.ts';
import { Heat } from '../src/engine/heat.ts';
import { TapeEcho } from '../src/engine/echo.ts';
import { compact } from '../src/audio/compact.ts';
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

test('runs comfortably faster than real time with eight stereo stems and everything on', () => {
  const e = new Engine(FS); renderTestLoop(FS).forEach((s, i) => { assert.ok(peak(s) < 1 && peak(s) > 0.1, `stem ${i} peak ${peak(s)}`); const p = compact(s, s.map((x) => x * 0.9), FS); e.setStem(i, p.L, p.R, p.scale); for (const k of ['echo', 'spring', 'filter']) e.set(`ch${i}.${k}`, 0.4); });
  e.set('knob.step', 3); e.set('phaser.on', 1); e.set('siren.sound', 1); e.set('master.comp', 0.5); e.playing = true; const t = performance.now(); run(e, 10); const x = 10000 / (performance.now() - t);
  console.log(`speed: ${x.toFixed(1)}x real time`); assert.ok(x > 2);
});

test('compact stems sound the same as full ones, and twin channels are kept once', () => {
  const a = tone(700, 1, 0.01), p = compact(a, a.slice(), FS);
  assert.equal(p.R, null);
  let err = 0; a.forEach((x, i) => { err = Math.max(err, Math.abs(x - p.L[i] * p.scale)); }); assert.ok(err < 1e-6, `error ${err}`);
});

test('without looping, the song stops at the end and the echo rings on', () => {
  const e = new Engine(FS); e.setStem(0, tone(700, 1)); e.set('ch0.echo', 1); e.loop = false; run(e, 0.05); e.playing = true;
  const { L } = run(e, 3);
  assert.equal(e.playing, false); assert.equal(e.ended, true); assert.equal(e.pos, 0); assert.ok(rms(L, 1.2 * FS, 1.6 * FS) > 0.02);
});

test('channel filter cuts the top to the left and the bottom to the right; gain and solo work', () => {
  const level = (hz: number, set: [string, number][]) => { const e = new Engine(FS); e.setStem(0, tone(hz, 3, 0.05)); for (const [k, v] of set) e.set(k, v); e.playing = true; return rms(run(e, 1).L, FS / 2); };
  assert.ok(level(6000, [['ch0.filter', -0.8]]) < level(6000, []) * 0.05); assert.ok(level(60, [['ch0.filter', -0.8]]) > level(60, []) * 0.9);
  assert.ok(level(60, [['ch0.filter', 0.8]]) < level(60, []) * 0.05); assert.ok(level(6000, [['ch0.filter', 0.8]]) > level(6000, []) * 0.8);
  assert.ok(Math.abs(20 * Math.log10(level(700, [['ch0.gain', 6]]) / level(700, [])) - 6) < 0.5);
  assert.ok(level(700, [['ch1.solo', 1]]) < 1e-5); assert.ok(level(700, [['ch0.solo', 1]]) > 0.01);
});

test('riding a fader is smooth, not stepped', () => {
  const e = new Engine(FS); e.setStem(0, tone(100, 3, 0.3)); e.playing = true; run(e, 1);
  e.set('ch0.fader', 0.2); const { L } = run(e, 0.1); let jag = 0;
  for (let i = 2; i < L.length; i++) jag = Math.max(jag, Math.abs(L[i] - 2 * L[i - 1] + L[i - 2]));
  assert.ok(jag < 0.002, `jag ${jag}`);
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

/** Strength of one frequency. */
const bin = (a: Float32Array, hz: number, from = 0, to = a.length) => { let c = 0, s = 0; for (let i = from; i < to; i++) { const p = 2 * Math.PI * hz * i / FS; c += a[i] * Math.cos(p); s += a[i] * Math.sin(p); } return 2 * Math.hypot(c, s) / (to - from); };

test('phaser sweeps notches on the chosen channel only, and is silent-safe at full feedback', () => {
  const spread = (on: number, at: number) => {
    const e = new Engine(FS); e.setStem(0, tone(700, 6, 0.1)); for (const [k, v] of [['phaser.on', on], ['phaser.assign', at], ['phaser.rate', 1]] as const) e.set(k, v); e.playing = true;
    const { L } = run(e, 5); let lo = 9, hi = 0; for (let i = 40; i < 190; i++) { const v = bin(L, 700, i * 1200, i * 1200 + 1200); lo = Math.min(lo, v); hi = Math.max(hi, v); } return hi / lo;
  };
  console.log('phaser depth', spread(1, 0).toFixed(1)); assert.ok(spread(1, 0) > 3 && spread(0, 0) < 1.1, `${spread(1, 0)} ${spread(0, 0)}`); assert.equal(spread(1, 1), spread(0, 0));
  const e = new Engine(FS); e.setStem(0, burst(4)); for (const [k, v] of [['phaser.on', 1], ['phaser.assign', 8], ['phaser.feedback', 0.92]] as const) e.set(k, v); e.playing = true;
  const { L } = run(e, 4); assert.ok(L.every(Number.isFinite) && peak(L) < 0.98 && rms(L, 3.5 * FS) < 1e-4);
});

test('siren sounds only while held, at its pitch, and throws into the echo', () => {
  const e = new Engine(FS); for (const [k, v] of [['siren.depth', 0], ['siren.wave', 0], ['siren.pitch', 600], ['siren.echo', 1], ['echo.time', 800], ['echo.wow', 0]] as const) e.set(k, v); run(e, 0.2);
  assert.ok(peak(run(e, 0.3).L) < 1e-4); e.set('siren.sound', 1); const a = run(e, 0.4).L; assert.ok(bin(a, 600, 4800) > 0.03);
  e.set('siren.sound', 0); run(e, 0.1); assert.ok(peak(run(e, 0.2).L) < 0.003); assert.ok(rms(run(e, 0.4).L) > 0.005);
});

test('siren square wave has no gritty false notes', () => {
  const e = new Engine(FS); for (const [k, v] of [['siren.depth', 0], ['siren.wave', 1], ['siren.pitch', 2310], ['siren.echo', 0], ['siren.level', 0.3], ['master.drive', 0]] as const) e.set(k, v); e.set('siren.sound', 1); run(e, 0.5);
  const { L } = run(e, 1); const main = bin(L, 2310); for (const hz of [FS - 21 * 2310 + 0, 25 * 2310 - FS, 1000, 3300]) assert.ok(bin(L, Math.abs(hz)) < main * 0.01, `${hz}`);
});

test('compressor evens out loud and quiet, and does nothing at zero', () => {
  const ratio = (c: number) => { const a = tone(300, 4, 0.7); for (let i = 2 * FS; i < a.length; i++) a[i] *= 0.15; const e = new Engine(FS); e.setStem(0, a); e.set('master.comp', c); e.set('master.drive', 0); e.playing = true; const { L } = run(e, 4); return rms(L, FS, 1.9 * FS) / rms(L, 3 * FS, 3.9 * FS); };
  assert.ok(ratio(0) > 5); assert.ok(ratio(0.7) < ratio(0) * 0.6, `${ratio(0.7)} ${ratio(0)}`);
});

test('smoke only when overloaded, more the harder it is pushed, and it cools down', () => {
  const total = (peak: number) => { const h = new Heat(1); let s = 0; for (let i = 0; i < 100; i++) s += h.feed(peak, 0.021); return s; };
  assert.equal(total(0.99), 0); assert.ok(total(1.05) > 0); assert.ok(total(2) > total(1.05) * 1.5);
  const h = new Heat(1); h.feed(2, 0.02); const hot = h.value; for (let i = 0; i < 500; i++) h.feed(0.5, 0.021); assert.ok(hot > 0.2 && h.value === 0);
});
